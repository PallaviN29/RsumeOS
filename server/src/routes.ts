import { Router } from 'express';
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import {
  DEFAULT_DASHBOARD_ID,
  getPermissionFlags,
  reduceOps,
  summarizeWorkingState,
  type Role,
  type SnapshotRecord,
  type WorkingState,
} from '@resumeos/shared';
import { requireAuth, signToken, verifyToken, type AuthenticatedRequest } from './auth.js';
import {
  addAuditEvent,
  db,
  dismissQuarantinedOp,
  getAuditLog,
  getAuthoritativeState,
  getConflicts,
  getLatestServerSeq,
  getLatestSnapshot,
  getOperations,
  getPermVersion,
  getQuarantinedOps,
  getUserById,
  getUsers,
  listDevices,
  saveSnapshot,
  seedDatabase,
  updateUserRole,
  upsertDevice,
} from './db.js';
import { broadcastToAll, getOnlineDeviceIds, sendToUser } from './wsServer.js';
import { getServerHlc, processIncomingOps, resolveConflictAction } from './syncEngine.js';

export const apiRouter = Router();

apiRouter.get('/health', (_req, res) => {
  res.json({ ok: true, serverSeq: getLatestServerSeq(), serverHlc: getServerHlc() });
});

apiRouter.get('/auth/users', (_req, res) => {
  res.json({ users: getUsers() });
});

apiRouter.post('/auth/demo-login', (req, res) => {
  const { userId, deviceId, deviceName } = req.body as {
    userId?: string;
    deviceId?: string;
    deviceName?: string;
  };
  const user = getUserById(userId || 'alice');
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  const finalDeviceId = deviceId || `dev-${uuidv4().slice(0, 8)}`;
  const finalDeviceName = deviceName || 'Laptop A';
  const token = signToken({ userId: user.id, deviceId: finalDeviceId, issuedAt: Date.now() });

  upsertDevice({
    deviceId: finalDeviceId,
    deviceName: finalDeviceName,
    userId: user.id,
    lastActiveAt: Date.now(),
    lastServerSeq: getLatestServerSeq(),
  });

  addAuditEvent({
    id: uuidv4(),
    dashboardId: DEFAULT_DASHBOARD_ID,
    userId: user.id,
    userName: user.name,
    deviceId: finalDeviceId,
    deviceName: finalDeviceName,
    action: 'device_connected',
    summary: `${user.name} signed in on ${finalDeviceName}`,
    createdAt: Date.now(),
  });

  res.json({
    token,
    user,
    deviceId: finalDeviceId,
    deviceName: finalDeviceName,
    permissions: {
      role: user.role,
      flags: getPermissionFlags(user.role),
      permVersion: getPermVersion(),
    },
    serverSeq: getLatestServerSeq(),
  });
});

apiRouter.get('/resume', requireAuth, (req: AuthenticatedRequest, res) => {
  const dashboardId = (req.query.dashboardId as string) || DEFAULT_DASHBOARD_ID;
  const targetDeviceId = req.query.deviceId as string | undefined;
  const snapshot = getLatestSnapshot(dashboardId, targetDeviceId);
  const sinceSeq = snapshot ? snapshot.serverSeq : 0;
  const opsSince = getOperations(dashboardId, sinceSeq);
  const currentState = snapshot ? reduceOps(snapshot.state, opsSince) : getAuthoritativeState(dashboardId);
  const openConflicts = getConflicts(dashboardId).filter((c) => c.status === 'open');
  const quarantinedOps = getQuarantinedOps(req.auth!.user.id);

  res.json({
    snapshot: snapshot || null,
    opsSince,
    summary: snapshot ? summarizeWorkingState(currentState) : 'Fresh workspace ready',
    serverSeq: getLatestServerSeq(),
    openConflicts,
    quarantinedOps,
    currentState,
  });
});

apiRouter.get('/dashboards', requireAuth, (_req, res) => {
  const dashboards = db.prepare('SELECT * FROM dashboards ORDER BY updatedAt DESC').all();
  res.json({ dashboards, currentState: getAuthoritativeState(DEFAULT_DASHBOARD_ID) });
});

apiRouter.post('/dashboards', requireAuth, (req: AuthenticatedRequest, res) => {
  const { id, title } = req.body as { id?: string; title?: string };
  const dashId = id || `dash-${uuidv4().slice(0, 8)}`;
  const now = Date.now();
  db.prepare('INSERT INTO dashboards (id, title, ownerId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
    dashId,
    title || 'Untitled Dashboard',
    req.auth!.user.id,
    now,
    now
  );
  res.json({ id: dashId, title: title || 'Untitled Dashboard', ownerId: req.auth!.user.id, createdAt: now });
});

apiRouter.get('/devices', requireAuth, (_req, res) => {
  res.json({ devices: listDevices(getOnlineDeviceIds()) });
});

apiRouter.post('/snapshots', requireAuth, (req: AuthenticatedRequest, res) => {
  const { dashboardId, deviceId, deviceName, state, summary, serverSeq } = req.body as {
    dashboardId?: string;
    deviceId: string;
    deviceName: string;
    state: WorkingState;
    summary?: string;
    serverSeq?: number;
  };
  if (!state) {
    res.status(400).json({ error: 'Missing state' });
    return;
  }

  const snap: SnapshotRecord = {
    id: uuidv4(),
    dashboardId: dashboardId || DEFAULT_DASHBOARD_ID,
    deviceId: deviceId || req.auth!.payload.deviceId,
    deviceName: deviceName || 'Unknown Device',
    userId: req.auth!.user.id,
    userName: req.auth!.user.name,
    state,
    summary: summary || summarizeWorkingState(state),
    serverSeq: serverSeq ?? getLatestServerSeq(),
    createdAt: Date.now(),
  };

  saveSnapshot(snap);
  const { state: _omit, ...meta } = snap;
  broadcastToAll({ type: 'snapshot_saved', snapshot: meta });
  res.json({ ok: true, snapshot: meta });
});

// sendBeacon sends text/plain or application/json without Authorization header
apiRouter.post('/snapshots/beacon', express.text({ type: '*/*' }), (req, res) => {
  try {
    const raw = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const verified = verifyToken(raw?.token);
    if (!verified || !raw?.state) {
      res.status(400).json({ error: 'Invalid beacon payload' });
      return;
    }
    const snap: SnapshotRecord = {
      id: uuidv4(),
      dashboardId: raw.dashboardId || DEFAULT_DASHBOARD_ID,
      deviceId: raw.deviceId || verified.payload.deviceId,
      deviceName: raw.deviceName || 'Device',
      userId: verified.user.id,
      userName: verified.user.name,
      state: raw.state,
      summary: raw.summary || summarizeWorkingState(raw.state),
      serverSeq: raw.serverSeq ?? getLatestServerSeq(),
      createdAt: Date.now(),
    };
    saveSnapshot(snap);
    const { state: _omit, ...meta } = snap;
    broadcastToAll({ type: 'snapshot_saved', snapshot: meta });
    res.status(204).end();
  } catch {
    res.status(400).end();
  }
});

apiRouter.post('/ops/sync', requireAuth, (req: AuthenticatedRequest, res) => {
  const { ops, deviceId, deviceName, dashboardId } = req.body as {
    ops: any[];
    deviceId: string;
    deviceName: string;
    dashboardId?: string;
  };
  const result = processIncomingOps(
    ops || [],
    req.auth!.user,
    deviceId || req.auth!.payload.deviceId,
    deviceName || 'Device',
    dashboardId || DEFAULT_DASHBOARD_ID
  );
  if (result.appliedOps.length > 0) {
    broadcastToAll(
      {
        type: 'broadcast_ops',
        ops: result.appliedOps,
        serverSeq: result.serverSeq,
        serverHlc: result.serverHlc,
      },
      deviceId
    );
  }
  res.json(result);
});

apiRouter.get('/ops', requireAuth, (req, res) => {
  const dashboardId = (req.query.dashboardId as string) || DEFAULT_DASHBOARD_ID;
  const sinceSeq = Number(req.query.sinceSeq || 0);
  res.json({
    ops: getOperations(dashboardId, sinceSeq),
    serverSeq: getLatestServerSeq(),
    serverHlc: getServerHlc(),
  });
});

apiRouter.get('/conflicts', requireAuth, (req, res) => {
  const dashboardId = (req.query.dashboardId as string) || DEFAULT_DASHBOARD_ID;
  res.json({ conflicts: getConflicts(dashboardId) });
});

apiRouter.post('/conflicts/:id/resolve', requireAuth, (req: AuthenticatedRequest, res) => {
  const { choice, customValue, deviceId, deviceName, dashboardId } = req.body as {
    choice: 'keep_mine' | 'keep_theirs' | 'merge_both' | 'restore_widget' | 'confirm_delete';
    customValue?: unknown;
    deviceId?: string;
    deviceName?: string;
    dashboardId?: string;
  };
  const result = resolveConflictAction({
    conflictId: String(req.params.id),
    choice,
    customValue,
    user: req.auth!.user,
    deviceId: deviceId || req.auth!.payload.deviceId,
    deviceName: deviceName || 'Device',
    dashboardId: dashboardId || DEFAULT_DASHBOARD_ID,
  });
  if (!result) {
    res.status(404).json({ error: 'Conflict not found' });
    return;
  }
  broadcastToAll({
    type: 'broadcast_ops',
    ops: result.resolutionOps,
    serverSeq: getLatestServerSeq(),
    serverHlc: getServerHlc(),
  });
  for (const op of result.resolutionOps) {
    broadcastToAll({
      type: 'conflict_resolved',
      conflict: result.conflict,
      resolutionOp: op,
    });
  }
  res.json(result);
});

apiRouter.get('/quarantined', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ quarantined: getQuarantinedOps(req.auth!.user.id) });
});

apiRouter.post('/quarantined/:id/dismiss', requireAuth, (req, res) => {
  dismissQuarantinedOp(String(req.params.id));
  res.json({ ok: true });
});

apiRouter.get('/audit', requireAuth, (req, res) => {
  const dashboardId = (req.query.dashboardId as string) || DEFAULT_DASHBOARD_ID;
  res.json({ events: getAuditLog(dashboardId, 150) });
});

apiRouter.post('/permissions', requireAuth, (req: AuthenticatedRequest, res) => {
  const { targetUserId, role, deviceId, deviceName } = req.body as {
    targetUserId: string;
    role: Role;
    deviceId?: string;
    deviceName?: string;
  };
  const target = getUserById(targetUserId);
  if (!target) {
    res.status(404).json({ error: 'Target user not found' });
    return;
  }
  const permVersion = updateUserRole(targetUserId, role);
  const flags = getPermissionFlags(role);

  addAuditEvent({
    id: uuidv4(),
    dashboardId: DEFAULT_DASHBOARD_ID,
    userId: req.auth!.user.id,
    userName: req.auth!.user.name,
    deviceId: deviceId || req.auth!.payload.deviceId,
    deviceName: deviceName || 'Console',
    action: 'permission_changed',
    summary: `${req.auth!.user.name} changed ${target.name}'s role from ${target.role} to ${role}`,
    createdAt: Date.now(),
  });

  sendToUser(targetUserId, {
    type: 'permissions_updated',
    userId: targetUserId,
    role,
    flags,
    permVersion,
  });

  res.json({ userId: targetUserId, role, flags, permVersion });
});

apiRouter.post('/demo/reset', (_req, res) => {
  seedDatabase(true);
  broadcastToAll({ type: 'demo_reset', serverSeq: 0 });
  res.json({ ok: true, serverSeq: 0 });
});
