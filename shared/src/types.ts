export interface HLC {
  wallTime: number;
  counter: number;
  nodeId: string;
}

export type Role = 'owner' | 'editor' | 'viewer';

export interface PermissionFlags {
  canEditLayout: boolean;
  canEditData: boolean;
  canPublish: boolean;
  canInvite: boolean;
  canDelete: boolean;
}

export type WorkflowStageId = 'design' | 'connect' | 'review' | 'publish';

export type WidgetType = 'kpi' | 'line' | 'bar' | 'table' | 'note';

export interface WidgetLayout {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WidgetItem {
  id: string;
  type: WidgetType;
  title: string;
  subtitle: string;
  layout: WidgetLayout;
  orderKey: string;
  accentColor: string;
  metricKey?: string;
  kpiValue?: number;
  kpiUnit?: string;
  kpiDelta?: number;
  noteContent?: string;
  data?: Array<Record<string, string | number>>;
  deleted?: boolean;
}

export type ResumableActionType = 'publish_dashboard' | 'invite_collaborator' | 'export_snapshot';
export type ResumableActionStatus = 'pending' | 'in-progress' | 'failed' | 'quarantined' | 'done';

export interface ResumableAction {
  id: string;
  type: ResumableActionType;
  label: string;
  status: ResumableActionStatus;
  payload: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
  error?: string;
  timeline: Array<{ at: number; message: string; status: string }>;
}

export interface DragGhost {
  widgetId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  active: boolean;
}

export interface StageState {
  completed: boolean;
  progressPct: number;
  checklist: Record<string, boolean>;
}

export interface FieldClockMeta {
  hlc: HLC;
  serverSeq: number;
  deviceId: string;
  userId: string;
}

export interface WorkingState {
  dashboardId: string;
  navigation: {
    route: string;
    queryParams: Record<string, string>;
    backStack: string[];
  };
  ui: {
    scrollOffsets: Record<string, { x: number; y: number }>;
    openPanels: {
      inspector: boolean;
      calculator: boolean;
      stepperDrawer: boolean;
      activeInspectorTab: 'properties' | 'data' | 'permissions';
    };
    sidebarCollapsed: boolean;
    zoomLevel: number;
  };
  workflow: {
    currentStage: WorkflowStageId;
    stages: Record<WorkflowStageId, StageState>;
  };
  selection: {
    selectedWidgetIds: string[];
    activeTool: 'select' | 'pan' | 'add-widget' | 'comment';
    dragGhost: DragGhost | null;
  };
  dashboardMeta: {
    title: string;
    description: string;
    dataSource: string;
    refreshInterval: string;
    publishedAt: number | null;
    publishedVersion: number;
  };
  widgets: Record<string, WidgetItem>;
  drafts: {
    dashboardTitleDraft: string;
    widgetEdits: Record<string, { title?: string; subtitle?: string; noteContent?: string }>;
    filterDraft: {
      dateRange: string;
      region: string;
      segment: string;
    };
    inviteFormDraft: {
      email: string;
      role: 'editor' | 'viewer';
      message: string;
    };
    reviewNotesDraft: string;
  };
  calculator: {
    open: boolean;
    growthRatePct: number;
    churnOffsetPct: number;
    baseMultiplier: number;
    scenarioName: string;
    targetQuarter: string;
    applyToCharts: boolean;
    intermediateResults: {
      projectedArr: number;
      netDelta: number;
      confidenceLow: number;
      confidenceHigh: number;
    };
  };
  permissions: {
    userId: string;
    role: Role;
    flags: PermissionFlags;
    permVersion: number;
  };
  pendingActions: Record<string, ResumableAction>;
  _meta: {
    lastServerSeq: number;
    fieldClocks: Record<string, FieldClockMeta>;
  };
}

export type OpType = 'set' | 'insert' | 'delete' | 'move';

export interface Operation {
  id: string;
  dashboardId: string;
  deviceId: string;
  deviceName?: string;
  userId: string;
  hlcTimestamp: HLC;
  path: string;
  type: OpType;
  value: unknown;
  baseVersion: number;
  serverSeq?: number;
  createdAt: number;
}

export interface ConflictRecord {
  id: string;
  dashboardId: string;
  path: string;
  kind: 'value' | 'delete-vs-edit';
  status: 'open' | 'resolved';
  localOp: Operation;
  remoteOp: Operation;
  localDeviceName: string;
  remoteDeviceName: string;
  localValue: unknown;
  remoteValue: unknown;
  optionsChosen?: 'keep_mine' | 'keep_theirs' | 'merge_both' | 'restore_widget' | 'confirm_delete';
  resolvedValue?: unknown;
  createdAt: number;
  resolvedAt?: number;
}

export interface QuarantinedOp {
  id: string;
  operation: Operation;
  reason: string;
  requiredRole: string;
  actualRole: Role;
  createdAt: number;
  dismissed?: boolean;
}

export interface SnapshotRecord {
  id: string;
  dashboardId: string;
  deviceId: string;
  deviceName: string;
  userId: string;
  userName: string;
  state: WorkingState;
  summary: string;
  serverSeq: number;
  createdAt: number;
}

export interface DeviceRecord {
  deviceId: string;
  deviceName: string;
  userId: string;
  userName: string;
  online: boolean;
  lastActiveAt: number;
  lastSnapshotSummary: string;
  lastServerSeq: number;
  pendingCount: number;
}

export interface AuditEvent {
  id: string;
  dashboardId: string;
  userId: string;
  userName: string;
  deviceId: string;
  deviceName: string;
  action: string;
  summary: string;
  createdAt: number;
}

export interface DemoUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  avatarColor: string;
  title: string;
}

export type WSClientMessage =
  | { type: 'hello'; token: string; deviceId: string; deviceName: string; dashboardId: string; lastSeq: number }
  | { type: 'push_ops'; ops: Operation[]; dashboardId: string }
  | { type: 'ping'; sentAt: number }
  | { type: 'presence'; status: 'active' | 'idle'; route: string };

export type WSServerMessage =
  | {
      type: 'hello_ack';
      serverSeq: number;
      serverHlc: HLC;
      missedOps: Operation[];
      openConflicts: ConflictRecord[];
      permissions: { role: Role; flags: PermissionFlags; permVersion: number };
      devices: DeviceRecord[];
    }
  | {
      type: 'ack';
      opIds: string[];
      serverSeq: number;
      serverHlc: HLC;
      appliedOps: Operation[];
      quarantined: QuarantinedOp[];
      conflicts: ConflictRecord[];
      actionUpdates: ResumableAction[];
    }
  | { type: 'broadcast_ops'; ops: Operation[]; serverSeq: number; serverHlc: HLC }
  | { type: 'conflict_detected'; conflict: ConflictRecord }
  | { type: 'conflict_resolved'; conflict: ConflictRecord; resolutionOp: Operation }
  | { type: 'snapshot_saved'; snapshot: Omit<SnapshotRecord, 'state'> }
  | { type: 'presence'; devices: DeviceRecord[] }
  | { type: 'permissions_updated'; userId: string; role: Role; flags: PermissionFlags; permVersion: number }
  | { type: 'demo_reset'; serverSeq: number }
  | { type: 'pong'; sentAt: number; serverTime: number; serverHlc: HLC };
