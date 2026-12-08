import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { v4 as uuidv4 } from 'uuid';
import {
  DEMO_USERS,
  DEFAULT_DASHBOARD_ID,
  createSeedWorkingState,
  reduceOps,
  summarizeWorkingState,
  type AuditEvent,
  type ConflictRecord,
  type DemoUser,
  type DeviceRecord,
  type Operation,
  type QuarantinedOp,
  type ResumableAction,
  type Role,
  type SnapshotRecord,
  type WorkingState,
} from '@resumeos/shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DATA_DIR = path.resolve(__dirname, '../data');
export const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : DEFAULT_DATA_DIR, 'resumeos.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db: Database.Database = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      role TEXT NOT NULL,
      avatarColor TEXT NOT NULL,
      title TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS devices (
      deviceId TEXT PRIMARY KEY,
      deviceName TEXT NOT NULL,
      userId TEXT NOT NULL,
      lastActiveAt INTEGER NOT NULL,
      lastSnapshotSummary TEXT NOT NULL DEFAULT '',
      lastServerSeq INTEGER NOT NULL DEFAULT 0,
      pendingCount INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS dashboards (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      ownerId TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS operations (
      serverSeq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT UNIQUE NOT NULL,
      dashboardId TEXT NOT NULL,
      deviceId TEXT NOT NULL,
      deviceName TEXT NOT NULL DEFAULT '',
      userId TEXT NOT NULL,
      hlc TEXT NOT NULL,
      path TEXT NOT NULL,
      type TEXT NOT NULL,
      value TEXT,
      baseVersion INTEGER NOT NULL,
      createdAt INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS snapshots (
      id TEXT PRIMARY KEY,
      dashboardId TEXT NOT NULL,
      deviceId TEXT NOT NULL,
      deviceName TEXT NOT NULL,
      userId TEXT NOT NULL,
      userName TEXT NOT NULL,
      state TEXT NOT NULL,
      summary TEXT NOT NULL,
      serverSeq INTEGER NOT NULL,
      createdAt INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pendingActions (
      id TEXT PRIMARY KEY,
      dashboardId TEXT NOT NULL,
      userId TEXT NOT NULL,
      deviceId TEXT NOT NULL,
      type TEXT NOT NULL,
      label TEXT NOT NULL,
      status TEXT NOT NULL,
      payload TEXT NOT NULL,
      error TEXT,
      timeline TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auditLog (
      id TEXT PRIMARY KEY,
      dashboardId TEXT NOT NULL,
      userId TEXT NOT NULL,
      userName TEXT NOT NULL,
      deviceId TEXT NOT NULL,
      deviceName TEXT NOT NULL,
      action TEXT NOT NULL,
      summary TEXT NOT NULL,
      createdAt INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conflicts (
      id TEXT PRIMARY KEY,
      dashboardId TEXT NOT NULL,
      path TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      localOp TEXT NOT NULL,
      remoteOp TEXT NOT NULL,
      localDeviceName TEXT NOT NULL,
      remoteDeviceName TEXT NOT NULL,
      localValue TEXT,
      remoteValue TEXT,
      optionsChosen TEXT,
      resolvedValue TEXT,
      createdAt INTEGER NOT NULL,
      resolvedAt INTEGER
    );

    CREATE TABLE IF NOT EXISTS quarantinedOps (
      id TEXT PRIMARY KEY,
      dashboardId TEXT NOT NULL,
      userId TEXT NOT NULL,
      deviceId TEXT NOT NULL,
      operation TEXT NOT NULL,
      reason TEXT NOT NULL,
      requiredRole TEXT NOT NULL,
      actualRole TEXT NOT NULL,
      dismissed INTEGER NOT NULL DEFAULT 0,
      createdAt INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}

export function seedDatabase(forceReset = false): void {
  initSchema();

  const existingUsers = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (existingUsers.cnt > 0 && !forceReset) {
    return;
  }

  const tx = db.transaction(() => {
    if (forceReset) {
      db.exec(`
        DELETE FROM users;
        DELETE FROM devices;
        DELETE FROM dashboards;
        DELETE FROM operations;
        DELETE FROM sqlite_sequence WHERE name='operations';
        DELETE FROM snapshots;
        DELETE FROM pendingActions;
        DELETE FROM auditLog;
        DELETE FROM conflicts;
        DELETE FROM quarantinedOps;
        DELETE FROM meta;
      `);
    }

    const insertUser = db.prepare(
      'INSERT INTO users (id, name, email, role, avatarColor, title) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const u of DEMO_USERS) {
      insertUser.run(u.id, u.name, u.email, u.role, u.avatarColor, u.title);
    }

    const now = Date.now();
    db.prepare(
      'INSERT INTO dashboards (id, title, ownerId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)'
    ).run(DEFAULT_DASHBOARD_ID, 'Q3 Revenue Dashboard', 'alice', now, now);

    const seedState = createSeedWorkingState('alice', 'owner');
    const summary = summarizeWorkingState(seedState);

    db.prepare(
      `INSERT INTO snapshots (id, dashboardId, deviceId, deviceName, userId, userName, state, summary, serverSeq, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      uuidv4(),
      DEFAULT_DASHBOARD_ID,
      'seed-device',
      'Workspace Seed',
      'alice',
      'Alice Chen',
      JSON.stringify(seedState),
      summary,
      0,
      now
    );

    db.prepare(
      `INSERT INTO auditLog (id, dashboardId, userId, userName, deviceId, deviceName, action, summary, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      uuidv4(),
      DEFAULT_DASHBOARD_ID,
      'alice',
      'Alice Chen',
      'seed-device',
      'Workspace Seed',
      'seed_initialized',
      "Initialized 'Q3 Revenue Dashboard' workspace with 5 widgets",
      now
    );

    db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('permVersion', '1');
  });

  tx();
}

export function getUsers(): DemoUser[] {
  return db.prepare('SELECT * FROM users').all() as DemoUser[];
}

export function getUserById(userId: string): DemoUser | undefined {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DemoUser | undefined;
}

export function updateUserRole(userId: string, role: Role): number {
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, userId);
  const row = db.prepare("SELECT value FROM meta WHERE key = 'permVersion'").get() as { value: string } | undefined;
  const nextVer = (row ? Number(row.value) : 1) + 1;
  db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('permVersion', ?)").run(String(nextVer));
  return nextVer;
}

export function getPermVersion(): number {
  const row = db.prepare("SELECT value FROM meta WHERE key = 'permVersion'").get() as { value: string } | undefined;
  return row ? Number(row.value) : 1;
}

export function getLatestServerSeq(): number {
  const row = db.prepare('SELECT MAX(serverSeq) as maxSeq FROM operations').get() as { maxSeq: number | null };
  return row?.maxSeq ?? 0;
}

export function getOperations(dashboardId = DEFAULT_DASHBOARD_ID, sinceSeq = 0): Operation[] {
  const rows = db
    .prepare('SELECT * FROM operations WHERE dashboardId = ? AND serverSeq > ? ORDER BY serverSeq ASC')
    .all(dashboardId, sinceSeq) as any[];
  return rows.map((r) => ({
    serverSeq: r.serverSeq,
    id: r.id,
    dashboardId: r.dashboardId,
    deviceId: r.deviceId,
    deviceName: r.deviceName,
    userId: r.userId,
    hlcTimestamp: JSON.parse(r.hlc),
    path: r.path,
    type: r.type,
    value: r.value !== null ? JSON.parse(r.value) : undefined,
    baseVersion: r.baseVersion,
    createdAt: r.createdAt,
  }));
}

export function getAuthoritativeState(dashboardId = DEFAULT_DASHBOARD_ID): WorkingState {
  const base = createSeedWorkingState('alice', 'owner');
  const ops = getOperations(dashboardId, 0);
  return reduceOps(base, ops);
}

export function insertOperation(op: Operation): Operation {
  const stmt = db.prepare(
    `INSERT INTO operations (id, dashboardId, deviceId, deviceName, userId, hlc, path, type, value, baseVersion, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const info = stmt.run(
    op.id,
    op.dashboardId,
    op.deviceId,
    op.deviceName || op.deviceId,
    op.userId,
    JSON.stringify(op.hlcTimestamp),
    op.path,
    op.type,
    op.value === undefined ? null : JSON.stringify(op.value),
    op.baseVersion,
    op.createdAt
  );
  const serverSeq = Number(info.lastInsertRowid);
  return { ...op, serverSeq };
}

export function getOperationById(id: string): Operation | undefined {
  const r = db.prepare('SELECT * FROM operations WHERE id = ?').get(id) as any;
  if (!r) return undefined;
  return {
    serverSeq: r.serverSeq,
    id: r.id,
    dashboardId: r.dashboardId,
    deviceId: r.deviceId,
    deviceName: r.deviceName,
    userId: r.userId,
    hlcTimestamp: JSON.parse(r.hlc),
    path: r.path,
    type: r.type,
    value: r.value !== null ? JSON.parse(r.value) : undefined,
    baseVersion: r.baseVersion,
    createdAt: r.createdAt,
  };
}

export function upsertDevice(device: {
  deviceId: string;
  deviceName: string;
  userId: string;
  lastActiveAt: number;
  lastSnapshotSummary?: string;
  lastServerSeq?: number;
  pendingCount?: number;
}): void {
  const existing = db.prepare('SELECT * FROM devices WHERE deviceId = ?').get(device.deviceId) as any;
  if (existing) {
    db.prepare(
      `UPDATE devices SET
         deviceName = ?,
         userId = ?,
         lastActiveAt = ?,
         lastSnapshotSummary = COALESCE(?, lastSnapshotSummary),
         lastServerSeq = COALESCE(?, lastServerSeq),
         pendingCount = COALESCE(?, pendingCount)
       WHERE deviceId = ?`
    ).run(
      device.deviceName,
      device.userId,
      device.lastActiveAt,
      device.lastSnapshotSummary ?? null,
      device.lastServerSeq ?? null,
      device.pendingCount ?? null,
      device.deviceId
    );
  } else {
    db.prepare(
      `INSERT INTO devices (deviceId, deviceName, userId, lastActiveAt, lastSnapshotSummary, lastServerSeq, pendingCount)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      device.deviceId,
      device.deviceName,
      device.userId,
      device.lastActiveAt,
      device.lastSnapshotSummary ?? 'Connected',
      device.lastServerSeq ?? 0,
      device.pendingCount ?? 0
    );
  }
}

export function listDevices(onlineSet: Set<string>): DeviceRecord[] {
  const rows = db
    .prepare(
      `SELECT d.*, u.name as userName FROM devices d LEFT JOIN users u ON d.userId = u.id ORDER BY d.lastActiveAt DESC`
    )
    .all() as any[];
  return rows.map((r) => ({
    deviceId: r.deviceId,
    deviceName: r.deviceName,
    userId: r.userId,
    userName: r.userName || r.userId,
    online: onlineSet.has(r.deviceId),
    lastActiveAt: r.lastActiveAt,
    lastSnapshotSummary: r.lastSnapshotSummary,
    lastServerSeq: r.lastServerSeq,
    pendingCount: r.pendingCount,
  }));
}

export function saveSnapshot(snap: SnapshotRecord): void {
  db.prepare(
    `INSERT INTO snapshots (id, dashboardId, deviceId, deviceName, userId, userName, state, summary, serverSeq, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    snap.id,
    snap.dashboardId,
    snap.deviceId,
    snap.deviceName,
    snap.userId,
    snap.userName,
    JSON.stringify(snap.state),
    snap.summary,
    snap.serverSeq,
    snap.createdAt
  );
  upsertDevice({
    deviceId: snap.deviceId,
    deviceName: snap.deviceName,
    userId: snap.userId,
    lastActiveAt: snap.createdAt,
    lastSnapshotSummary: snap.summary,
    lastServerSeq: snap.serverSeq,
  });
}

export function getLatestSnapshot(dashboardId = DEFAULT_DASHBOARD_ID, deviceId?: string): SnapshotRecord | undefined {
  const r = deviceId
    ? (db
        .prepare('SELECT * FROM snapshots WHERE dashboardId = ? AND deviceId = ? ORDER BY createdAt DESC LIMIT 1')
        .get(dashboardId, deviceId) as any)
    : (db
        .prepare(
          "SELECT * FROM snapshots WHERE dashboardId = ? AND deviceId != 'seed-device' ORDER BY createdAt DESC LIMIT 1"
        )
        .get(dashboardId) as any) ||
      (db.prepare('SELECT * FROM snapshots WHERE dashboardId = ? ORDER BY createdAt DESC LIMIT 1').get(dashboardId) as any);
  if (!r) return undefined;
  return {
    id: r.id,
    dashboardId: r.dashboardId,
    deviceId: r.deviceId,
    deviceName: r.deviceName,
    userId: r.userId,
    userName: r.userName,
    state: JSON.parse(r.state),
    summary: r.summary,
    serverSeq: r.serverSeq,
    createdAt: r.createdAt,
  };
}

export function saveConflict(conflict: ConflictRecord): void {
  db.prepare(
    `INSERT INTO conflicts (id, dashboardId, path, kind, status, localOp, remoteOp, localDeviceName, remoteDeviceName, localValue, remoteValue, optionsChosen, resolvedValue, createdAt, resolvedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    conflict.id,
    conflict.dashboardId,
    conflict.path,
    conflict.kind,
    conflict.status,
    JSON.stringify(conflict.localOp),
    JSON.stringify(conflict.remoteOp),
    conflict.localDeviceName,
    conflict.remoteDeviceName,
    JSON.stringify(conflict.localValue),
    JSON.stringify(conflict.remoteValue),
    conflict.optionsChosen ?? null,
    conflict.resolvedValue !== undefined ? JSON.stringify(conflict.resolvedValue) : null,
    conflict.createdAt,
    conflict.resolvedAt ?? null
  );
}

export function getConflicts(dashboardId = DEFAULT_DASHBOARD_ID): ConflictRecord[] {
  const rows = db
    .prepare('SELECT * FROM conflicts WHERE dashboardId = ? ORDER BY createdAt DESC')
    .all(dashboardId) as any[];
  return rows.map((r) => ({
    id: r.id,
    dashboardId: r.dashboardId,
    path: r.path,
    kind: r.kind,
    status: r.status,
    localOp: JSON.parse(r.localOp),
    remoteOp: JSON.parse(r.remoteOp),
    localDeviceName: r.localDeviceName,
    remoteDeviceName: r.remoteDeviceName,
    localValue: r.localValue !== null ? JSON.parse(r.localValue) : undefined,
    remoteValue: r.remoteValue !== null ? JSON.parse(r.remoteValue) : undefined,
    optionsChosen: r.optionsChosen ?? undefined,
    resolvedValue: r.resolvedValue !== null ? JSON.parse(r.resolvedValue) : undefined,
    createdAt: r.createdAt,
    resolvedAt: r.resolvedAt ?? undefined,
  }));
}

export function resolveConflictInDb(
  id: string,
  optionsChosen: ConflictRecord['optionsChosen'],
  resolvedValue: unknown
): ConflictRecord | undefined {
  const now = Date.now();
  db.prepare(
    `UPDATE conflicts SET status = 'resolved', optionsChosen = ?, resolvedValue = ?, resolvedAt = ? WHERE id = ?`
  ).run(optionsChosen ?? null, JSON.stringify(resolvedValue), now, id);
  const r = db.prepare('SELECT * FROM conflicts WHERE id = ?').get(id) as any;
  if (!r) return undefined;
  return {
    id: r.id,
    dashboardId: r.dashboardId,
    path: r.path,
    kind: r.kind,
    status: r.status,
    localOp: JSON.parse(r.localOp),
    remoteOp: JSON.parse(r.remoteOp),
    localDeviceName: r.localDeviceName,
    remoteDeviceName: r.remoteDeviceName,
    localValue: r.localValue !== null ? JSON.parse(r.localValue) : undefined,
    remoteValue: r.remoteValue !== null ? JSON.parse(r.remoteValue) : undefined,
    optionsChosen: r.optionsChosen ?? undefined,
    resolvedValue: r.resolvedValue !== null ? JSON.parse(r.resolvedValue) : undefined,
    createdAt: r.createdAt,
    resolvedAt: r.resolvedAt ?? undefined,
  };
}

export function saveQuarantinedOp(q: QuarantinedOp, dashboardId: string): void {
  db.prepare(
    `INSERT OR REPLACE INTO quarantinedOps (id, dashboardId, userId, deviceId, operation, reason, requiredRole, actualRole, dismissed, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    q.id,
    dashboardId,
    q.operation.userId,
    q.operation.deviceId,
    JSON.stringify(q.operation),
    q.reason,
    q.requiredRole,
    q.actualRole,
    q.dismissed ? 1 : 0,
    q.createdAt
  );
}

export function getQuarantinedOps(userId?: string): QuarantinedOp[] {
  const rows = userId
    ? (db
        .prepare('SELECT * FROM quarantinedOps WHERE userId = ? AND dismissed = 0 ORDER BY createdAt DESC')
        .all(userId) as any[])
    : (db.prepare('SELECT * FROM quarantinedOps WHERE dismissed = 0 ORDER BY createdAt DESC').all() as any[]);
  return rows.map((r) => ({
    id: r.id,
    operation: JSON.parse(r.operation),
    reason: r.reason,
    requiredRole: r.requiredRole,
    actualRole: r.actualRole,
    dismissed: Boolean(r.dismissed),
    createdAt: r.createdAt,
  }));
}

export function dismissQuarantinedOp(id: string): void {
  db.prepare('UPDATE quarantinedOps SET dismissed = 1 WHERE id = ?').run(id);
}

export function addAuditEvent(event: AuditEvent): void {
  db.prepare(
    `INSERT INTO auditLog (id, dashboardId, userId, userName, deviceId, deviceName, action, summary, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    event.id,
    event.dashboardId,
    event.userId,
    event.userName,
    event.deviceId,
    event.deviceName,
    event.action,
    event.summary,
    event.createdAt
  );
}

export function getAuditLog(dashboardId = DEFAULT_DASHBOARD_ID, limit = 100): AuditEvent[] {
  return db
    .prepare('SELECT * FROM auditLog WHERE dashboardId = ? ORDER BY createdAt DESC LIMIT ?')
    .all(dashboardId, limit) as AuditEvent[];
}

export function upsertPendingAction(action: ResumableAction, dashboardId: string, userId: string, deviceId: string): void {
  db.prepare(
    `INSERT OR REPLACE INTO pendingActions (id, dashboardId, userId, deviceId, type, label, status, payload, error, timeline, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    action.id,
    dashboardId,
    userId,
    deviceId,
    action.type,
    action.label,
    action.status,
    JSON.stringify(action.payload),
    action.error ?? null,
    JSON.stringify(action.timeline),
    action.createdAt,
    action.updatedAt
  );
}
