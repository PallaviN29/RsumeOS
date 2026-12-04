import { openDB, type IDBPDatabase } from 'idb';
import type { HLC, Operation, Role, WorkingState } from '@resumeos/shared';

export interface StoredSession {
  token: string;
  userId: string;
  userName: string;
  userRole: Role;
  avatarColor: string;
  deviceId: string;
  deviceName: string;
}

export interface LocalSnapshot {
  id: string;
  state: WorkingState;
  summary: string;
  createdAt: number;
}

export function getDeviceSlot(): string {
  if (typeof window === 'undefined') return 'default';
  const params = new URLSearchParams(window.location.search);
  return params.get('device') || 'default';
}

const dbPromiseCache = new Map<string, Promise<IDBPDatabase>>();

function getDb(): Promise<IDBPDatabase> {
  const slot = getDeviceSlot();
  const existing = dbPromiseCache.get(slot);
  if (existing) return existing;

  const p = openDB(`resumeos-store-${slot}`, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv');
      }
      if (!db.objectStoreNames.contains('outbox')) {
        db.createObjectStore('outbox', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('localOps')) {
        db.createObjectStore('localOps', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('snapshots')) {
        db.createObjectStore('snapshots', { keyPath: 'id' });
      }
    },
  });
  dbPromiseCache.set(slot, p);
  return p;
}

export async function idbGetSession(): Promise<StoredSession | null> {
  const db = await getDb();
  return (await db.get('kv', 'session')) || null;
}

export async function idbSaveSession(session: StoredSession | null): Promise<void> {
  const db = await getDb();
  if (!session) {
    await db.delete('kv', 'session');
  } else {
    await db.put('kv', session, 'session');
  }
}

export async function idbGetWorkingState(): Promise<WorkingState | null> {
  const db = await getDb();
  return (await db.get('kv', 'workingState')) || null;
}

export async function idbSaveWorkingState(state: WorkingState): Promise<void> {
  const db = await getDb();
  await db.put('kv', state, 'workingState');
}

export async function idbGetHlc(): Promise<HLC | null> {
  const db = await getDb();
  return (await db.get('kv', 'hlc')) || null;
}

export async function idbSaveHlc(hlc: HLC): Promise<void> {
  const db = await getDb();
  await db.put('kv', hlc, 'hlc');
}

export async function idbGetSimulatedOffline(): Promise<boolean> {
  const db = await getDb();
  return Boolean(await db.get('kv', 'simulatedOffline'));
}

export async function idbSaveSimulatedOffline(offline: boolean): Promise<void> {
  const db = await getDb();
  await db.put('kv', offline, 'simulatedOffline');
}

export async function idbGetOutbox(): Promise<Operation[]> {
  const db = await getDb();
  const ops = (await db.getAll('outbox')) as Operation[];
  return ops.sort((a, b) => a.createdAt - b.createdAt);
}

export async function idbEnqueueOutbox(op: Operation): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['outbox', 'localOps'], 'readwrite');
  await tx.objectStore('outbox').put(op);
  await tx.objectStore('localOps').put(op);
  await tx.done;
}

export async function idbRemoveFromOutbox(opIds: string[]): Promise<void> {
  if (opIds.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('outbox', 'readwrite');
  for (const id of opIds) {
    await tx.store.delete(id);
  }
  await tx.done;
}

export async function idbClearOutbox(): Promise<void> {
  const db = await getDb();
  await db.clear('outbox');
}

export async function idbGetLocalOps(): Promise<Operation[]> {
  const db = await getDb();
  const ops = (await db.getAll('localOps')) as Operation[];
  return ops.sort((a, b) => a.createdAt - b.createdAt);
}

export async function idbSaveLocalSnapshot(snap: LocalSnapshot): Promise<void> {
  const db = await getDb();
  await db.put('snapshots', snap);
}

export async function idbClearAll(): Promise<void> {
  const db = await getDb();
  await db.clear('kv');
  await db.clear('outbox');
  await db.clear('localOps');
  await db.clear('snapshots');
}
