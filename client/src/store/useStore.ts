import { create } from 'zustand';
import { v4 as uuidv4 } from 'uuid';
import {
  applyOperationInPlace,
  cloneWorkingState,
  createHLC,
  createSeedWorkingState,
  getPermissionFlags,
  receiveHLC,
  reduceOps,
  summarizeWorkingState,
  tickHLC,
  type AuditEvent,
  type ConflictRecord,
  type DemoUser,
  type DeviceRecord,
  type DragGhost,
  type HLC,
  type Operation,
  type OpType,
  type QuarantinedOp,
  type ResumableAction,
  type Role,
  type SnapshotRecord,
  type WorkingState,
  type WSServerMessage,
} from '@resumeos/shared';
import {
  idbClearAll,
  idbClearOutbox,
  idbEnqueueOutbox,
  idbGetHlc,
  idbGetLocalOps,
  idbGetOutbox,
  idbGetSession,
  idbGetSimulatedOffline,
  idbGetWorkingState,
  idbRemoveFromOutbox,
  idbSaveHlc,
  idbSaveLocalSnapshot,
  idbSaveSession,
  idbSaveSimulatedOffline,
  idbSaveWorkingState,
  type StoredSession,
} from '../db/idb';
import { SyncClient, type ConnectionState } from '../sync/syncClient';

export interface ResumeCandidate {
  snapshot: SnapshotRecord;
  opsSince: Operation[];
  reconstructedState: WorkingState;
  summary: string;
}

interface StoreState {
  initialized: boolean;
  session: StoredSession | null;
  workingState: WorkingState;
  hlc: HLC;
  outbox: Operation[];
  localOps: Operation[];
  serverOps: Operation[];
  connectionState: ConnectionState;
  simulatedOffline: boolean;
  lastSyncLatencyMs: number | null;
  lastSnapshotSavedAt: number | null;
  serverSeq: number;
  serverHlc: HLC | null;
  conflictsResolvedCount: number;
  openConflicts: ConflictRecord[];
  quarantinedOps: QuarantinedOp[];
  devices: DeviceRecord[];
  auditEvents: AuditEvent[];
  users: DemoUser[];
  resumeCandidate: ResumeCandidate | null;
  justResumedAt: number | null;
  opTimestamps: number[];
  toastMessage: { text: string; tone: 'info' | 'success' | 'warning' | 'error' } | null;

  init: () => Promise<void>;
  loginDemo: (userId: string, deviceName: string, deviceIdOverride?: string) => Promise<void>;
  logout: () => Promise<void>;
  updateDeviceName: (deviceName: string) => Promise<void>;
  setSimulatedOffline: (offline: boolean) => Promise<void>;
  emitOp: (path: string, type: OpType, value: unknown) => Promise<void>;
  emitBatchOps: (items: Array<{ path: string; type: OpType; value: unknown }>) => Promise<void>;
  setDragGhost: (ghost: DragGhost | null) => Promise<void>;
  fetchResumeCandidate: (forceShow?: boolean) => Promise<void>;
  acceptResume: () => Promise<void>;
  dismissResume: () => void;
  startFresh: () => Promise<void>;
  continueFromSnapshot: (snapshot: SnapshotRecord) => Promise<void>;
  resolveConflict: (
    conflictId: string,
    choice: NonNullable<ConflictRecord['optionsChosen']>,
    customValue?: unknown,
    applyToAll?: boolean
  ) => Promise<void>;
  dismissQuarantined: (id: string) => Promise<void>;
  changeUserRole: (targetUserId: string, role: Role) => Promise<void>;
  queuePendingAction: (action: ResumableAction) => Promise<void>;
  restoreToSequence: (targetSeq: number) => Promise<void>;
  fetchInspectorData: () => Promise<void>;
  resetDemo: () => Promise<void>;
  showToast: (text: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
  clearToast: () => void;
}

let syncClientInstance: SyncClient | null = null;
let flushDebounce: number | null = null;
let wsMessageQueue: Promise<void> = Promise.resolve();

function getOrCreateSyncClient(get: () => StoreState, set: any): SyncClient {
  if (syncClientInstance) return syncClientInstance;

  syncClientInstance = new SyncClient({
    getSession: () => get().session,
    getWorkingState: () => get().workingState,
    getOutbox: () => idbGetOutbox(),
    isSimulatedOffline: () => get().simulatedOffline,
    onStatusChange: (status) => set({ connectionState: status }),
    onLatency: (ms) => set({ lastSyncLatencyMs: ms }),
    onSnapshotSavedAt: (ts) => set({ lastSnapshotSavedAt: ts }),
    onServerMessage: (msg: WSServerMessage) => {
      wsMessageQueue = wsMessageQueue.then(() => handleWsMessage(msg, get, set)).catch(() => {});
    },
  });
  return syncClientInstance;
}

async function handleWsMessage(msg: WSServerMessage, get: () => StoreState, set: any): Promise<void> {
  const st = get();

  if (msg.type === 'hello_ack') {
    let nextState = cloneWorkingState(st.workingState);
    if (msg.missedOps.length > 0) {
      nextState = reduceOps(nextState, msg.missedOps);
    }
    nextState.permissions = {
      ...nextState.permissions,
      role: msg.permissions.role,
      flags: msg.permissions.flags,
      permVersion: msg.permissions.permVersion,
    };
    nextState._meta.lastServerSeq = Math.max(nextState._meta.lastServerSeq, msg.serverSeq);
    const nextHlc = receiveHLC(st.hlc, msg.serverHlc);
    await idbSaveWorkingState(nextState);
    await idbSaveHlc(nextHlc);
    set({
      workingState: nextState,
      hlc: nextHlc,
      serverSeq: msg.serverSeq,
      serverHlc: msg.serverHlc,
      openConflicts: msg.openConflicts,
      devices: msg.devices,
    });
    if (st.session && st.session.userRole !== msg.permissions.role) {
      const updatedSession = { ...st.session, userRole: msg.permissions.role };
      await idbSaveSession(updatedSession);
      set({ session: updatedSession });
    }
    return;
  }

  if (msg.type === 'ack') {
    await idbRemoveFromOutbox(msg.opIds);
    const remainingOutbox = await idbGetOutbox();
    let nextState = cloneWorkingState(st.workingState);
    for (const op of msg.appliedOps) {
      applyOperationInPlace(nextState, op);
    }
    nextState._meta.lastServerSeq = Math.max(nextState._meta.lastServerSeq, msg.serverSeq);
    const nextHlc = receiveHLC(st.hlc, msg.serverHlc);
    await idbSaveWorkingState(nextState);
    await idbSaveHlc(nextHlc);

    const existingQuarantined = st.quarantinedOps;
    const newQ = [...msg.quarantined, ...existingQuarantined.filter((e) => !msg.quarantined.some((q) => q.id === e.id))];

    const existingConflicts = st.openConflicts;
    const newConflicts = [
      ...msg.conflicts,
      ...existingConflicts.filter((c) => !msg.conflicts.some((nc) => nc.id === c.id)),
    ];

    set({
      outbox: remainingOutbox,
      workingState: nextState,
      hlc: nextHlc,
      serverSeq: msg.serverSeq,
      serverHlc: msg.serverHlc,
      connectionState: 'online',
      quarantinedOps: newQ,
      openConflicts: newConflicts,
    });

    if (msg.quarantined.length > 0) {
      get().showToast(
        `${msg.quarantined.length} offline action(s) quarantined due to permission change`,
        'warning'
      );
    } else if (msg.actionUpdates.some((a) => a.status === 'done')) {
      get().showToast('Queued offline action executed after permission check!', 'success');
    }
    return;
  }

  if (msg.type === 'broadcast_ops') {
    let nextState = cloneWorkingState(st.workingState);
    let nextHlc = st.hlc;
    // Do not overwrite fields that currently have an unsynced op in outbox for same path
    const pendingPaths = new Set(st.outbox.map((o) => o.path));
    for (const op of msg.ops) {
      nextHlc = receiveHLC(nextHlc, op.hlcTimestamp);
      if (!pendingPaths.has(op.path)) {
        applyOperationInPlace(nextState, op);
      } else if (typeof op.serverSeq === 'number') {
        nextState._meta.lastServerSeq = Math.max(nextState._meta.lastServerSeq, op.serverSeq);
      }
    }
    await idbSaveWorkingState(nextState);
    await idbSaveHlc(nextHlc);
    set({
      workingState: nextState,
      hlc: nextHlc,
      serverSeq: msg.serverSeq,
      serverHlc: msg.serverHlc,
    });
    return;
  }

  if (msg.type === 'conflict_detected') {
    const exists = st.openConflicts.some((c) => c.id === msg.conflict.id);
    if (!exists) {
      set({ openConflicts: [msg.conflict, ...st.openConflicts] });
      get().showToast(`Conflict detected on ${msg.conflict.path}`, 'warning');
    }
    return;
  }

  if (msg.type === 'conflict_resolved') {
    let nextState = cloneWorkingState(st.workingState);
    applyOperationInPlace(nextState, msg.resolutionOp);
    await idbSaveWorkingState(nextState);
    set({
      workingState: nextState,
      openConflicts: st.openConflicts.filter((c) => c.id !== msg.conflict.id),
      conflictsResolvedCount: st.conflictsResolvedCount + 1,
    });
    return;
  }

  if (msg.type === 'presence') {
    set({ devices: msg.devices });
    return;
  }

  if (msg.type === 'permissions_updated') {
    if (st.session && st.session.userId === msg.userId) {
      const nextState = cloneWorkingState(st.workingState);
      nextState.permissions = {
        userId: msg.userId,
        role: msg.role,
        flags: msg.flags,
        permVersion: msg.permVersion,
      };
      const updatedSession = { ...st.session, userRole: msg.role };
      await idbSaveSession(updatedSession);
      await idbSaveWorkingState(nextState);
      set({ session: updatedSession, workingState: nextState });
      get().showToast(`Your role was updated to "${msg.role}"`, 'warning');
    }
    return;
  }

  if (msg.type === 'demo_reset') {
    const role = st.session?.userRole || 'owner';
    const userId = st.session?.userId || 'alice';
    const fresh = createSeedWorkingState(userId, role);
    if (st.workingState.navigation.route === '/demo') {
      fresh.navigation.route = '/demo';
    }
    await idbClearOutbox();
    await idbSaveWorkingState(fresh);
    set({
      workingState: fresh,
      outbox: [],
      openConflicts: [],
      quarantinedOps: [],
      serverSeq: 0,
      resumeCandidate: null,
    });
    get().showToast('Demo workspace reset to clean seed', 'info');
  }
}

export const useStore = create<StoreState>((set, get) => ({
  initialized: false,
  session: null,
  workingState: createSeedWorkingState('alice', 'owner'),
  hlc: createHLC('local'),
  outbox: [],
  localOps: [],
  serverOps: [],
  connectionState: 'offline',
  simulatedOffline: false,
  lastSyncLatencyMs: null,
  lastSnapshotSavedAt: null,
  serverSeq: 0,
  serverHlc: null,
  conflictsResolvedCount: 0,
  openConflicts: [],
  quarantinedOps: [],
  devices: [],
  auditEvents: [],
  users: [],
  resumeCandidate: null,
  justResumedAt: null,
  opTimestamps: [],
  toastMessage: null,

  init: async () => {
    if (get().initialized) return;
    const [session, savedState, outbox, localOps, savedHlc, simOffline] = await Promise.all([
      idbGetSession(),
      idbGetWorkingState(),
      idbGetOutbox(),
      idbGetLocalOps(),
      idbGetHlc(),
      idbGetSimulatedOffline(),
    ]);

    const hlc = savedHlc || createHLC(session?.deviceId || 'local');
    const workingState = savedState || createSeedWorkingState(session?.userId || 'alice', session?.userRole || 'owner');

    set({
      initialized: true,
      session,
      workingState,
      outbox,
      localOps,
      hlc,
      simulatedOffline: simOffline,
      connectionState: simOffline || !navigator.onLine ? 'offline' : 'syncing',
    });

    const client = getOrCreateSyncClient(get, set);
    if (session) {
      if (!simOffline && navigator.onLine) {
        client.connect();
        await get().fetchResumeCandidate(false);
        await get().fetchInspectorData();
      } else {
        set({ connectionState: 'offline' });
      }
    }

    // Fetch users list if online (non-blocking)
    if (!simOffline && navigator.onLine) {
      fetch('/api/auth/users')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.users) set({ users: d.users });
        })
        .catch(() => {});
    }
  },

  loginDemo: async (userId, deviceName, deviceIdOverride) => {
    const params = new URLSearchParams(window.location.search);
    const slot = params.get('device');
    const existingSession = await idbGetSession();
    const deviceId =
      deviceIdOverride ||
      existingSession?.deviceId ||
      (slot ? `dev-${slot}` : `dev-${uuidv4().slice(0, 8)}`);

    const res = await fetch('/api/auth/demo-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, deviceId, deviceName }),
    });
    if (!res.ok) throw new Error('Demo login failed');
    const data = await res.json();

    const session: StoredSession = {
      token: data.token,
      userId: data.user.id,
      userName: data.user.name,
      userRole: data.user.role,
      avatarColor: data.user.avatarColor,
      deviceId: data.deviceId,
      deviceName: data.deviceName,
    };

    const hlc = createHLC(session.deviceId);
    const baseState = createSeedWorkingState(session.userId, session.userRole);
    baseState._meta.lastServerSeq = data.serverSeq || 0;

    await idbSaveSession(session);
    await idbSaveHlc(hlc);
    await idbSaveWorkingState(baseState);
    await idbClearOutbox();

    set({
      session,
      hlc,
      workingState: baseState,
      outbox: [],
      serverSeq: data.serverSeq || 0,
    });

    const client = getOrCreateSyncClient(get, set);
    client.connect();
    await get().fetchResumeCandidate(true);
    await get().fetchInspectorData();
  },

  logout: async () => {
    syncClientInstance?.disconnectSocket();
    await idbClearAll();
    set({
      session: null,
      workingState: createSeedWorkingState('alice', 'owner'),
      outbox: [],
      localOps: [],
      openConflicts: [],
      quarantinedOps: [],
      resumeCandidate: null,
      connectionState: 'offline',
    });
  },

  updateDeviceName: async (deviceName) => {
    const s = get().session;
    if (!s) return;
    const updated = { ...s, deviceName };
    await idbSaveSession(updated);
    set({ session: updated });
    syncClientInstance?.disconnectSocket();
    syncClientInstance?.connect();
  },

  setSimulatedOffline: async (offline) => {
    await idbSaveSimulatedOffline(offline);
    set({ simulatedOffline: offline });
    const client = getOrCreateSyncClient(get, set);
    if (offline) {
      client.disconnectSocket();
      set({ connectionState: 'offline' });
      get().showToast('Simulated Offline enabled — edits queue in IndexedDB', 'info');
    } else {
      get().showToast('Back Online — syncing outbox & checking permissions...', 'info');
      client.connect();
      // Also trigger snapshot push once connected
      window.setTimeout(() => {
        void client.pushSnapshotNow();
        void get().fetchInspectorData();
      }, 600);
    }
  },

  emitOp: async (path, type, value) => {
    await get().emitBatchOps([{ path, type, value }]);
  },

  emitBatchOps: async (items) => {
    const st = get();
    const session = st.session;
    let nextHlc = st.hlc;
    const nextState = cloneWorkingState(st.workingState);
    const createdOps: Operation[] = [];
    const baseVersion = nextState._meta.lastServerSeq || 0;
    const now = Date.now();

    for (const item of items) {
      nextHlc = tickHLC(nextHlc);
      const op: Operation = {
        id: uuidv4(),
        dashboardId: nextState.dashboardId,
        deviceId: session?.deviceId || 'local',
        deviceName: session?.deviceName || 'Local Device',
        userId: session?.userId || 'alice',
        hlcTimestamp: nextHlc,
        path: item.path,
        type: item.type,
        value: item.value,
        baseVersion,
        createdAt: now,
      };
      applyOperationInPlace(nextState, op);
      await idbEnqueueOutbox(op);
      createdOps.push(op);
    }

    await idbSaveWorkingState(nextState);
    await idbSaveHlc(nextHlc);

    const cutoff = now - 5000;
    const recentTimestamps = [...st.opTimestamps.filter((t) => t > cutoff), ...createdOps.map(() => now)];

    set({
      workingState: nextState,
      hlc: nextHlc,
      outbox: [...st.outbox, ...createdOps],
      localOps: [...st.localOps, ...createdOps],
      opTimestamps: recentTimestamps,
    });

    const client = getOrCreateSyncClient(get, set);
    client.scheduleSnapshot();

    if (client.canGoOnline()) {
      if (flushDebounce !== null) window.clearTimeout(flushDebounce);
      flushDebounce = window.setTimeout(() => {
        flushDebounce = null;
        void client.flushOutbox();
      }, 80);
    }
  },

  setDragGhost: async (ghost) => {
    await get().emitOp('selection.dragGhost', 'set', ghost);
  },

  fetchResumeCandidate: async (forceShow = false) => {
    const st = get();
    if (!st.session || st.simulatedOffline || !navigator.onLine) return;
    try {
      const res = await fetch(`/api/resume?dashboardId=${st.workingState.dashboardId}`, {
        headers: { Authorization: `Bearer ${st.session.token}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      set({
        serverSeq: data.serverSeq ?? st.serverSeq,
        openConflicts: data.openConflicts || [],
        quarantinedOps: data.quarantinedOps || [],
      });

      const snap: SnapshotRecord | null = data.snapshot;
      if (!snap) return;

      // Show Resume Card when there is a meaningful remote or previous snapshot
      const isDifferentDevice = snap.deviceId !== st.session.deviceId;
      const isNonSeed = snap.deviceId !== 'seed-device';
      if (isNonSeed && (forceShow || isDifferentDevice)) {
        set({
          resumeCandidate: {
            snapshot: snap,
            opsSince: data.opsSince || [],
            reconstructedState: data.currentState || snap.state,
            summary: data.summary || snap.summary,
          },
        });
      }
    } catch {
      // ignore offline
    }
  },

  acceptResume: async () => {
    const st = get();
    const cand = st.resumeCandidate;
    if (!cand) return;

    // Re-validate permissions for the current logged-in user
    const resumed = cloneWorkingState(cand.reconstructedState);
    if (st.session) {
      resumed.permissions = {
        userId: st.session.userId,
        role: st.session.userRole,
        flags: getPermissionFlags(st.session.userRole),
        permVersion: resumed.permissions?.permVersion || 1,
      };
    }

    await idbSaveWorkingState(resumed);
    await idbSaveLocalSnapshot({
      id: uuidv4(),
      state: resumed,
      summary: summarizeWorkingState(resumed),
      createdAt: Date.now(),
    });

    set({
      workingState: resumed,
      resumeCandidate: null,
      justResumedAt: Date.now(),
    });

    window.dispatchEvent(new CustomEvent('resumeos:restore-scroll', { detail: resumed.ui.scrollOffsets }));
    get().showToast(`Resumed exact state from ${cand.snapshot.deviceName}`, 'success');
  },

  dismissResume: () => {
    set({ resumeCandidate: null });
  },

  startFresh: async () => {
    const st = get();
    const fresh = createSeedWorkingState(st.session?.userId || 'alice', st.session?.userRole || 'owner');
    fresh._meta.lastServerSeq = st.serverSeq;
    await idbSaveWorkingState(fresh);
    set({ workingState: fresh, resumeCandidate: null });
    get().showToast('Started fresh session', 'info');
  },

  continueFromSnapshot: async (snapshot) => {
    const st = get();
    const resumed = cloneWorkingState(snapshot.state);
    if (st.session) {
      resumed.permissions = {
        userId: st.session.userId,
        role: st.session.userRole,
        flags: getPermissionFlags(st.session.userRole),
        permVersion: resumed.permissions?.permVersion || 1,
      };
    }
    await idbSaveWorkingState(resumed);
    set({
      workingState: resumed,
      resumeCandidate: null,
      justResumedAt: Date.now(),
    });
    window.dispatchEvent(new CustomEvent('resumeos:restore-scroll', { detail: resumed.ui.scrollOffsets }));
    get().showToast(`Loaded session from ${snapshot.deviceName}`, 'success');
  },

  resolveConflict: async (conflictId, choice, customValue, applyToAll = false) => {
    const st = get();
    if (!st.session) return;
    const target = st.openConflicts.find((c) => c.id === conflictId);
    if (!target) return;

    const toResolve = applyToAll
      ? st.openConflicts.filter((c) => c.kind === target.kind)
      : [target];

    for (const conflict of toResolve) {
      const effectiveChoice =
        conflict.kind === 'delete-vs-edit' && (choice === 'keep_mine' || choice === 'keep_theirs')
          ? choice === 'keep_mine'
            ? 'restore_widget'
            : 'confirm_delete'
          : choice;

      const res = await fetch(`/api/conflicts/${conflict.id}/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${st.session.token}`,
        },
        body: JSON.stringify({
          choice: effectiveChoice,
          customValue: conflict.id === conflictId ? customValue : undefined,
          deviceId: st.session.deviceId,
          deviceName: st.session.deviceName,
          dashboardId: st.workingState.dashboardId,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const nextState = cloneWorkingState(get().workingState);
        for (const op of data.resolutionOps || []) {
          applyOperationInPlace(nextState, op);
        }
        await idbSaveWorkingState(nextState);
        set((prev) => ({
          workingState: nextState,
          openConflicts: prev.openConflicts.filter((c) => c.id !== conflict.id),
          conflictsResolvedCount: prev.conflictsResolvedCount + 1,
        }));
      }
    }
    get().showToast(`Resolved ${toResolve.length} conflict(s)`, 'success');
    await get().fetchInspectorData();
  },

  dismissQuarantined: async (id) => {
    const st = get();
    set({ quarantinedOps: st.quarantinedOps.filter((q) => q.id !== id) });
    if (st.session && !st.simulatedOffline && navigator.onLine) {
      await fetch(`/api/quarantined/${id}/dismiss`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${st.session.token}` },
      }).catch(() => {});
    }
  },

  changeUserRole: async (targetUserId, role) => {
    const st = get();
    if (!st.session) return;
    const res = await fetch('/api/permissions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${st.session.token}`,
      },
      body: JSON.stringify({
        targetUserId,
        role,
        deviceId: st.session.deviceId,
        deviceName: st.session.deviceName,
      }),
    });
    if (res.ok) {
      const usersRes = await fetch('/api/auth/users');
      if (usersRes.ok) {
        const uData = await usersRes.json();
        set({ users: uData.users });
      }
      get().showToast(`Updated ${targetUserId}'s role to ${role}`, 'info');
    }
  },

  queuePendingAction: async (action) => {
    await get().emitOp(`pendingActions.${action.id}`, 'set', action);
    if (get().simulatedOffline || !navigator.onLine) {
      get().showToast(`"${action.label}" queued offline — will run on reconnect`, 'info');
    }
  },

  restoreToSequence: async (targetSeq) => {
    const st = get();
    const opsToReplay = st.serverOps.filter((o) => (o.serverSeq ?? 0) <= targetSeq);
    const seed = createSeedWorkingState(st.session?.userId || 'alice', st.session?.userRole || 'owner');
    const restored = reduceOps(seed, opsToReplay);
    restored._meta.lastServerSeq = st.serverSeq;
    // Emit ops to restore key parts (widgets, dashboardMeta, workflow, calculator)
    await get().emitBatchOps([
      { path: 'widgets', type: 'set', value: restored.widgets },
      { path: 'dashboardMeta', type: 'set', value: restored.dashboardMeta },
      { path: 'workflow', type: 'set', value: restored.workflow },
      { path: 'calculator', type: 'set', value: restored.calculator },
      { path: 'navigation.route', type: 'set', value: '/designer' },
    ]);
    get().showToast(`Restored workspace to op #${targetSeq}`, 'success');
  },

  fetchInspectorData: async () => {
    const st = get();
    if (!st.session || st.simulatedOffline || !navigator.onLine) return;
    const headers = { Authorization: `Bearer ${st.session.token}` };
    try {
      const [opsRes, devRes, auditRes, conflictsRes, usersRes, qRes] = await Promise.all([
        fetch(`/api/ops?dashboardId=${st.workingState.dashboardId}`, { headers }),
        fetch('/api/devices', { headers }),
        fetch(`/api/audit?dashboardId=${st.workingState.dashboardId}`, { headers }),
        fetch(`/api/conflicts?dashboardId=${st.workingState.dashboardId}`, { headers }),
        fetch('/api/auth/users'),
        fetch('/api/quarantined', { headers }),
      ]);
      const [opsData, devData, auditData, conflictsData, usersData, qData] = await Promise.all([
        opsRes.ok ? opsRes.json() : null,
        devRes.ok ? devRes.json() : null,
        auditRes.ok ? auditRes.json() : null,
        conflictsRes.ok ? conflictsRes.json() : null,
        usersRes.ok ? usersRes.json() : null,
        qRes.ok ? qRes.json() : null,
      ]);
      const allConflicts = (conflictsData?.conflicts || []) as ConflictRecord[];
      set({
        serverOps: opsData?.ops || st.serverOps,
        serverSeq: opsData?.serverSeq ?? st.serverSeq,
        serverHlc: opsData?.serverHlc ?? st.serverHlc,
        devices: devData?.devices || st.devices,
        auditEvents: auditData?.events || st.auditEvents,
        openConflicts: allConflicts.filter((c) => c.status === 'open'),
        conflictsResolvedCount: allConflicts.filter((c) => c.status === 'resolved').length,
        users: usersData?.users || st.users,
        quarantinedOps: qData?.quarantined || st.quarantinedOps,
      });
    } catch {
      // ignore offline
    }
  },

  resetDemo: async () => {
    const st = get();
    const currentRoute = st.workingState.navigation.route;
    await fetch('/api/demo/reset', { method: 'POST' });
    const fresh = createSeedWorkingState(st.session?.userId || 'alice', st.session?.userRole || 'owner');
    if (currentRoute === '/demo') {
      fresh.navigation.route = '/demo';
    }
    await idbClearOutbox();
    await idbSaveWorkingState(fresh);
    set({
      workingState: fresh,
      outbox: [],
      serverOps: [],
      openConflicts: [],
      quarantinedOps: [],
      serverSeq: 0,
      conflictsResolvedCount: 0,
      resumeCandidate: null,
    });
    await get().fetchInspectorData();
    get().showToast('Demo dataset reset cleanly', 'success');
  },

  showToast: (text, tone = 'info') => {
    set({ toastMessage: { text, tone } });
    window.setTimeout(() => {
      if (get().toastMessage?.text === text) {
        set({ toastMessage: null });
      }
    }, 4500);
  },

  clearToast: () => set({ toastMessage: null }),
}));
