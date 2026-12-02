import type { Operation, WorkingState, WorkflowStageId } from './types.js';
import { computeCalculatorResults } from './seed.js';
import { compareHLC } from './hlc.js';

export function cloneWorkingState(state: WorkingState): WorkingState {
  return JSON.parse(JSON.stringify(state)) as WorkingState;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function setByPath(root: Record<string, any>, path: string, value: unknown): void {
  const parts = path.split('.').filter(Boolean);
  if (parts.length === 0) return;

  let cur: Record<string, any> = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (FORBIDDEN_KEYS.has(key)) return;
    if (cur[key] === null || typeof cur[key] !== 'object') {
      cur[key] = {};
    }
    cur = cur[key];
  }
  const last = parts[parts.length - 1];
  if (FORBIDDEN_KEYS.has(last)) return;
  cur[last] = value;
}

function deleteByPath(root: Record<string, any>, path: string): void {
  const parts = path.split('.').filter(Boolean);
  if (parts.length === 0) return;

  // Soft-delete widgets so delete-vs-edit conflicts can inspect & restore
  if (parts.length === 2 && parts[0] === 'widgets') {
    const wid = parts[1];
    if (root.widgets && root.widgets[wid]) {
      root.widgets[wid].deleted = true;
    }
    return;
  }

  let cur: Record<string, any> = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (FORBIDDEN_KEYS.has(key)) return;
    if (!cur[key] || typeof cur[key] !== 'object') return;
    cur = cur[key];
  }
  const last = parts[parts.length - 1];
  if (FORBIDDEN_KEYS.has(last)) return;
  delete cur[last];
}

export function getByPath(root: Record<string, any>, path: string): unknown {
  const parts = path.split('.').filter(Boolean);
  let cur: any = root;
  for (const key of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = cur[key];
  }
  return cur;
}

export function applyOperationInPlace(state: WorkingState, op: Operation): WorkingState {
  if (op.type === 'delete') {
    deleteByPath(state as unknown as Record<string, any>, op.path);
  } else {
    setByPath(state as unknown as Record<string, any>, op.path, op.value);
  }

  // Keep calculator intermediateResults deterministic whenever calculator inputs change
  if (op.path.startsWith('calculator.')) {
    state.calculator.intermediateResults = computeCalculatorResults({
      growthRatePct: state.calculator.growthRatePct,
      churnOffsetPct: state.calculator.churnOffsetPct,
      baseMultiplier: state.calculator.baseMultiplier,
    });
    if (op.path === 'calculator.open') {
      state.ui.openPanels.calculator = Boolean(state.calculator.open);
    }
  }
  if (op.path === 'ui.openPanels.calculator') {
    state.calculator.open = Boolean(state.ui.openPanels.calculator);
  }

  // Keep stage progress synced if checklist changed
  if (op.path.startsWith('workflow.stages.')) {
    const stageId = op.path.split('.')[2] as WorkflowStageId | undefined;
    if (stageId && state.workflow.stages[stageId]) {
      const checks = Object.values(state.workflow.stages[stageId].checklist);
      if (checks.length > 0) {
        const doneCount = checks.filter(Boolean).length;
        state.workflow.stages[stageId].progressPct = Math.round((doneCount / checks.length) * 100);
        state.workflow.stages[stageId].completed = doneCount === checks.length;
      }
    }
  }

  // Update field clock metadata
  const existingClock = state._meta.fieldClocks[op.path];
  if (!existingClock || compareHLC(existingClock.hlc, op.hlcTimestamp) <= 0) {
    state._meta.fieldClocks[op.path] = {
      hlc: op.hlcTimestamp,
      serverSeq: op.serverSeq ?? state._meta.lastServerSeq,
      deviceId: op.deviceId,
      userId: op.userId,
    };
  }

  if (typeof op.serverSeq === 'number' && op.serverSeq > state._meta.lastServerSeq) {
    state._meta.lastServerSeq = op.serverSeq;
  }

  return state;
}

export function reduceOps(initialState: WorkingState, ops: Operation[]): WorkingState {
  const next = cloneWorkingState(initialState);
  for (const op of ops) {
    applyOperationInPlace(next, op);
  }
  return next;
}

export function countUnsavedChanges(state: WorkingState): number {
  let count = 0;
  if (state.drafts.dashboardTitleDraft && state.drafts.dashboardTitleDraft !== state.dashboardMeta.title) {
    count += 1;
  }
  count += Object.keys(state.drafts.widgetEdits || {}).length;
  if (state.drafts.inviteFormDraft.email.trim()) count += 1;
  if (state.drafts.reviewNotesDraft.trim()) count += 1;
  return count;
}

const STAGE_LABEL: Record<WorkflowStageId, string> = {
  design: 'Design (1/4)',
  connect: 'Connect Data (2/4)',
  review: 'Review (3/4)',
  publish: 'Publish (4/4)',
};

export function summarizeWorkingState(state: WorkingState): string {
  const title = state.dashboardMeta.title || 'Untitled Dashboard';
  const stage = STAGE_LABEL[state.workflow.currentStage] || 'Design (1/4)';
  const unsaved = countUnsavedChanges(state);
  const pending = Object.values(state.pendingActions).filter(
    (a) => a.status === 'pending' || a.status === 'in-progress'
  );
  const parts: string[] = [`at stage ${stage}`];
  if (unsaved > 0) {
    parts.push(`with ${unsaved} unsaved change${unsaved === 1 ? '' : 's'}`);
  }
  if (pending.length > 0) {
    parts.push(`and ${pending.length} pending ${pending[0].type === 'publish_dashboard' ? 'Publish' : 'action'}`);
  }
  if (state.selection.dragGhost?.active) {
    parts.push(`(mid-drag on widget)`);
  }
  return `Editing '${title}' ${parts.join(' ')}`;
}
