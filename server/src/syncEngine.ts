import { v4 as uuidv4 } from 'uuid';
import {
  applyOperationInPlace,
  createHLC,
  evaluateOperationMerge,
  isOperationPermitted,
  mergeConflictValues,
  receiveHLC,
  tickHLC,
  type AuditEvent,
  type ConflictRecord,
  type DemoUser,
  type HLC,
  type Operation,
  type QuarantinedOp,
  type ResumableAction,
  type WorkingState,
} from '@resumeos/shared';
import {
  addAuditEvent,
  getAuthoritativeState,
  getConflicts,
  getLatestServerSeq,
  getOperationById,
  getOperations,
  insertOperation,
  listDevices,
  resolveConflictInDb,
  saveConflict,
  saveQuarantinedOp,
  upsertDevice,
  upsertPendingAction,
} from './db.js';

let serverHlc: HLC = createHLC('server');

export function getServerHlc(): HLC {
  return serverHlc;
}

function describeOpForAudit(op: Operation, userName: string, deviceName: string): string | null {
  if (op.path.startsWith('ui.scrollOffsets') || op.path === 'selection.dragGhost') {
    return null; // Avoid spamming audit timeline with scroll/drag frames
  }
  if (op.path.startsWith('widgets.') && op.path.endsWith('.title')) {
    return `${userName} renamed widget to "${String(op.value)}" on ${deviceName}`;
  }
  if (op.path.startsWith('widgets.') && op.path.endsWith('.layout')) {
    return `${userName} moved/resized widget on ${deviceName}`;
  }
  if (op.path.startsWith('widgets.') && op.type === 'insert') {
    const title = (op.value as any)?.title || 'new widget';
    return `${userName} added widget "${title}" on ${deviceName}`;
  }
  if (op.path.startsWith('widgets.') && (op.type === 'delete' || op.path.endsWith('.deleted'))) {
    return `${userName} deleted widget on ${deviceName}`;
  }
  if (op.path === 'workflow.currentStage') {
    return `${userName} moved workflow to stage "${String(op.value)}" on ${deviceName}`;
  }
  if (op.path === 'dashboardMeta.title') {
    return `${userName} renamed dashboard to "${String(op.value)}" on ${deviceName}`;
  }
  if (op.path.startsWith('calculator.')) {
    return `${userName} updated What-If Calculator (${op.path.split('.')[1]}) on ${deviceName}`;
  }
  if (op.path.startsWith('pendingActions.')) {
    const act = op.value as ResumableAction | undefined;
    if (act?.label) {
      return `${userName} queued "${act.label}" on ${deviceName}`;
    }
  }
  return null;
}

export interface ProcessOpsResult {
  appliedOps: Operation[];
  acknowledgedIds: string[];
  quarantined: QuarantinedOp[];
  conflicts: ConflictRecord[];
  actionUpdates: ResumableAction[];
  serverSeq: number;
  serverHlc: HLC;
}

export function processIncomingOps(
  incomingOps: Operation[],
  user: DemoUser,
  deviceId: string,
  deviceName: string,
  dashboardId: string
): ProcessOpsResult {
  const authoritativeState: WorkingState = getAuthoritativeState(dashboardId);
  const committedOps = getOperations(dashboardId, 0);
  const devices = listDevices(new Set());
  const deviceNames: Record<string, string> = {};
  for (const d of devices) {
    deviceNames[d.deviceId] = d.deviceName;
  }
  deviceNames[deviceId] = deviceName;

  const appliedOps: Operation[] = [];
  const acknowledgedIds: string[] = [];
  const quarantined: QuarantinedOp[] = [];
  const conflicts: ConflictRecord[] = [];
  const actionUpdates: ResumableAction[] = [];

  for (const rawOp of incomingOps) {
    const op: Operation = {
      ...rawOp,
      userId: user.id,
      deviceId,
      deviceName,
      dashboardId: rawOp.dashboardId || dashboardId,
    };

    // Idempotency check
    const existing = getOperationById(op.id);
    if (existing) {
      acknowledgedIds.push(op.id);
      continue;
    }

    // 1. Permission validation (re-validated against authoritative user role!)
    const permCheck = isOperationPermitted(user.role, op.path, op.type);
    if (!permCheck.permitted) {
      const q: QuarantinedOp = {
        id: uuidv4(),
        operation: op,
        reason: permCheck.reason || `Insufficient permissions (${user.role})`,
        requiredRole: permCheck.requiredRole,
        actualRole: user.role,
        createdAt: Date.now(),
      };
      saveQuarantinedOp(q, op.dashboardId);
      quarantined.push(q);
      acknowledgedIds.push(op.id);

      // If this was a pending action (e.g. Publish), mark the action quarantined too
      if (op.path.startsWith('pendingActions.') && op.value && typeof op.value === 'object') {
        const act = op.value as ResumableAction;
        const quarantinedAction: ResumableAction = {
          ...act,
          status: 'quarantined',
          error: q.reason,
          updatedAt: Date.now(),
          timeline: [
            ...(act.timeline || []),
            {
              at: Date.now(),
              message: `Quarantined on reconnect: ${q.reason}`,
              status: 'quarantined',
            },
          ],
        };
        upsertPendingAction(quarantinedAction, op.dashboardId, user.id, deviceId);
        actionUpdates.push(quarantinedAction);
      }

      addAuditEvent({
        id: uuidv4(),
        dashboardId: op.dashboardId,
        userId: user.id,
        userName: user.name,
        deviceId,
        deviceName,
        action: 'op_quarantined',
        summary: `Quarantined ${op.path} from ${user.name} (${deviceName}): role is now ${user.role}`,
        createdAt: Date.now(),
      });
      continue;
    }

    // 2. Merge / Conflict evaluation
    const evalResult = evaluateOperationMerge(op, authoritativeState, committedOps, deviceNames);

    if (evalResult.kind === 'conflict' && evalResult.conflict) {
      const conflict: ConflictRecord = {
        ...evalResult.conflict,
        id: uuidv4(),
        createdAt: Date.now(),
      };
      saveConflict(conflict);
      conflicts.push(conflict);
      acknowledgedIds.push(op.id);

      addAuditEvent({
        id: uuidv4(),
        dashboardId: op.dashboardId,
        userId: user.id,
        userName: user.name,
        deviceId,
        deviceName,
        action: 'conflict_detected',
        summary: `Conflict on "${conflict.path}" between ${conflict.localDeviceName} and ${conflict.remoteDeviceName}`,
        createdAt: Date.now(),
      });
      continue;
    }

    if (evalResult.kind === 'skip_lww') {
      acknowledgedIds.push(op.id);
      continue;
    }

    // 3. Apply and persist operation
    serverHlc = receiveHLC(serverHlc, op.hlcTimestamp);
    const committed = insertOperation(op);
    committedOps.push(committed);
    applyOperationInPlace(authoritativeState, committed);
    appliedOps.push(committed);
    acknowledgedIds.push(op.id);

    const auditMsg = describeOpForAudit(committed, user.name, deviceName);
    if (auditMsg) {
      addAuditEvent({
        id: uuidv4(),
        dashboardId: op.dashboardId,
        userId: user.id,
        userName: user.name,
        deviceId,
        deviceName,
        action: 'operation_applied',
        summary: auditMsg,
        createdAt: Date.now(),
      });
    }

    // 4. Auto-execute pending actions if queued (e.g. Publish clicked offline)
    if (committed.path.startsWith('pendingActions.') && committed.value && typeof committed.value === 'object') {
      const act = committed.value as ResumableAction;
      if (act.status === 'pending' || act.status === 'in-progress') {
        const now = Date.now();
        const nextVersion = (authoritativeState.dashboardMeta.publishedVersion || 0) + 1;
        const doneAction: ResumableAction = {
          ...act,
          status: 'done',
          updatedAt: now,
          timeline: [
            ...(act.timeline || []),
            { at: now, message: `Permissions re-validated (${user.role})`, status: 'in-progress' },
            {
              at: now + 1,
              message:
                act.type === 'publish_dashboard'
                  ? `Published dashboard v${nextVersion} successfully`
                  : `Completed ${act.label}`,
              status: 'done',
            },
          ],
        };
        upsertPendingAction(doneAction, op.dashboardId, user.id, deviceId);
        actionUpdates.push(doneAction);

        serverHlc = tickHLC(serverHlc);
        const actionUpdateOp = insertOperation({
          id: uuidv4(),
          dashboardId: op.dashboardId,
          deviceId: 'server',
          deviceName: 'ResumeOS Server',
          userId: user.id,
          hlcTimestamp: serverHlc,
          path: committed.path,
          type: 'set',
          value: doneAction,
          baseVersion: committed.serverSeq ?? 0,
          createdAt: now,
        });
        committedOps.push(actionUpdateOp);
        applyOperationInPlace(authoritativeState, actionUpdateOp);
        appliedOps.push(actionUpdateOp);

        if (act.type === 'publish_dashboard') {
          serverHlc = tickHLC(serverHlc);
          const pubTimeOp = insertOperation({
            id: uuidv4(),
            dashboardId: op.dashboardId,
            deviceId: 'server',
            deviceName: 'ResumeOS Server',
            userId: user.id,
            hlcTimestamp: serverHlc,
            path: 'dashboardMeta.publishedAt',
            type: 'set',
            value: now,
            baseVersion: actionUpdateOp.serverSeq ?? 0,
            createdAt: now,
          });
          serverHlc = tickHLC(serverHlc);
          const pubVerOp = insertOperation({
            id: uuidv4(),
            dashboardId: op.dashboardId,
            deviceId: 'server',
            deviceName: 'ResumeOS Server',
            userId: user.id,
            hlcTimestamp: serverHlc,
            path: 'dashboardMeta.publishedVersion',
            type: 'set',
            value: nextVersion,
            baseVersion: pubTimeOp.serverSeq ?? 0,
            createdAt: now,
          });
          serverHlc = tickHLC(serverHlc);
          const pubCheckOp = insertOperation({
            id: uuidv4(),
            dashboardId: op.dashboardId,
            deviceId: 'server',
            deviceName: 'ResumeOS Server',
            userId: user.id,
            hlcTimestamp: serverHlc,
            path: 'workflow.stages.publish.checklist.published',
            type: 'set',
            value: true,
            baseVersion: pubVerOp.serverSeq ?? 0,
            createdAt: now,
          });
          for (const extra of [pubTimeOp, pubVerOp, pubCheckOp]) {
            committedOps.push(extra);
            applyOperationInPlace(authoritativeState, extra);
            appliedOps.push(extra);
          }

          addAuditEvent({
            id: uuidv4(),
            dashboardId: op.dashboardId,
            userId: user.id,
            userName: user.name,
            deviceId,
            deviceName,
            action: 'dashboard_published',
            summary: `${user.name} published dashboard v${nextVersion} (from ${deviceName})`,
            createdAt: now,
          });
        }
      }
    }
  }

  upsertDevice({
    deviceId,
    deviceName,
    userId: user.id,
    lastActiveAt: Date.now(),
    lastServerSeq: getLatestServerSeq(),
  });

  return {
    appliedOps,
    acknowledgedIds,
    quarantined,
    conflicts,
    actionUpdates,
    serverSeq: getLatestServerSeq(),
    serverHlc,
  };
}

export function resolveConflictAction(params: {
  conflictId: string;
  choice: NonNullable<ConflictRecord['optionsChosen']>;
  customValue?: unknown;
  user: DemoUser;
  deviceId: string;
  deviceName: string;
  dashboardId: string;
}): { conflict: ConflictRecord; resolutionOps: Operation[] } | null {
  const conflicts = getConflicts(params.dashboardId);
  const conflict = conflicts.find((c) => c.id === params.conflictId);
  if (!conflict) return null;

  const latestSeq = getLatestServerSeq();
  const resolutionOps: Operation[] = [];
  let resolvedValue: unknown;

  if (conflict.kind === 'delete-vs-edit') {
    const widgetPath = conflict.path; // widgets.<id>
    if (params.choice === 'restore_widget') {
      serverHlc = tickHLC(serverHlc);
      const restoreOp = insertOperation({
        id: uuidv4(),
        dashboardId: conflict.dashboardId,
        deviceId: params.deviceId,
        deviceName: params.deviceName,
        userId: params.user.id,
        hlcTimestamp: serverHlc,
        path: `${widgetPath}.deleted`,
        type: 'set',
        value: false,
        baseVersion: latestSeq,
        createdAt: Date.now(),
      });
      resolutionOps.push(restoreOp);

      // Re-apply the edit value if one of the ops was an edit
      const editCandidate =
        conflict.localOp.path.startsWith(`${widgetPath}.`) && conflict.localOp.type !== 'delete'
          ? conflict.localOp
          : conflict.remoteOp.path.startsWith(`${widgetPath}.`) && conflict.remoteOp.type !== 'delete'
          ? conflict.remoteOp
          : null;
      if (editCandidate && editCandidate.path !== `${widgetPath}.deleted`) {
        serverHlc = tickHLC(serverHlc);
        const reapplyOp = insertOperation({
          id: uuidv4(),
          dashboardId: conflict.dashboardId,
          deviceId: params.deviceId,
          deviceName: params.deviceName,
          userId: params.user.id,
          hlcTimestamp: serverHlc,
          path: editCandidate.path,
          type: 'set',
          value: editCandidate.value,
          baseVersion: restoreOp.serverSeq ?? latestSeq,
          createdAt: Date.now(),
        });
        resolutionOps.push(reapplyOp);
      }
      resolvedValue = { restored: true };
    } else {
      serverHlc = tickHLC(serverHlc);
      const delOp = insertOperation({
        id: uuidv4(),
        dashboardId: conflict.dashboardId,
        deviceId: params.deviceId,
        deviceName: params.deviceName,
        userId: params.user.id,
        hlcTimestamp: serverHlc,
        path: `${widgetPath}.deleted`,
        type: 'set',
        value: true,
        baseVersion: latestSeq,
        createdAt: Date.now(),
      });
      resolutionOps.push(delOp);
      resolvedValue = { deleted: true };
    }
  } else {
    if (params.choice === 'keep_mine') {
      resolvedValue = conflict.localValue;
    } else if (params.choice === 'keep_theirs') {
      resolvedValue = conflict.remoteValue;
    } else {
      resolvedValue =
        params.customValue !== undefined
          ? params.customValue
          : mergeConflictValues(conflict.localValue, conflict.remoteValue);
    }

    serverHlc = tickHLC(serverHlc);
    const resOp = insertOperation({
      id: uuidv4(),
      dashboardId: conflict.dashboardId,
      deviceId: params.deviceId,
      deviceName: params.deviceName,
      userId: params.user.id,
      hlcTimestamp: serverHlc,
      path: conflict.path,
      type: 'set',
      value: resolvedValue,
      baseVersion: latestSeq,
      createdAt: Date.now(),
    });
    resolutionOps.push(resOp);
  }

  const updated = resolveConflictInDb(conflict.id, params.choice, resolvedValue);
  if (!updated) return null;

  addAuditEvent({
    id: uuidv4(),
    dashboardId: conflict.dashboardId,
    userId: params.user.id,
    userName: params.user.name,
    deviceId: params.deviceId,
    deviceName: params.deviceName,
    action: 'conflict_resolved',
    summary: `${params.user.name} resolved conflict on "${conflict.path}" (${params.choice.replace('_', ' ')})`,
    createdAt: Date.now(),
  });

  return { conflict: updated, resolutionOps };
}
