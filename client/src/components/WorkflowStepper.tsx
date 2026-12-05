import React from 'react';
import { v4 as uuidv4 } from 'uuid';
import { CheckCircle2, Circle, Clock, Rocket, ShieldAlert } from 'lucide-react';
import type { ResumableAction, WorkflowStageId } from '@resumeos/shared';
import { useStore } from '../store/useStore';

const STAGES: Array<{ id: WorkflowStageId; num: number; label: string; desc: string }> = [
  { id: 'design', num: 1, label: 'Design', desc: 'Layout & widgets' },
  { id: 'connect', num: 2, label: 'Connect Data', desc: 'Warehouse & cadence' },
  { id: 'review', num: 3, label: 'Review', desc: 'Verify & sign-off' },
  { id: 'publish', num: 4, label: 'Publish', desc: 'Release & share' },
];

export const WorkflowStepper: React.FC = () => {
  const workingState = useStore((s) => s.workingState);
  const simulatedOffline = useStore((s) => s.simulatedOffline);
  const emitOp = useStore((s) => s.emitOp);
  const queuePendingAction = useStore((s) => s.queuePendingAction);

  const currentStage = workingState.workflow.currentStage;
  const activeWidgetsCount = Object.values(workingState.widgets).filter((w) => !w.deleted).length;

  const isStageValid = (id: WorkflowStageId): boolean => {
    if (id === 'design') {
      return activeWidgetsCount >= 3 && workingState.dashboardMeta.title.trim().length >= 3;
    }
    if (id === 'connect') {
      return Boolean(workingState.dashboardMeta.dataSource && workingState.dashboardMeta.refreshInterval);
    }
    if (id === 'review') {
      const ch = workingState.workflow.stages.review.checklist;
      return Boolean(ch.numbersVerified);
    }
    return Boolean(workingState.dashboardMeta.publishedAt);
  };

  const handleStageSelect = (id: WorkflowStageId) => {
    void emitOp('workflow.currentStage', 'set', id);
  };

  const toggleChecklist = (stageId: WorkflowStageId, key: string, currentVal: boolean) => {
    void emitOp(`workflow.stages.${stageId}.checklist.${key}`, 'set', !currentVal);
  };

  const handlePublish = () => {
    const now = Date.now();
    const action: ResumableAction = {
      id: `pub-${uuidv4().slice(0, 8)}`,
      type: 'publish_dashboard',
      label: `Publish '${workingState.dashboardMeta.title}'`,
      status: 'pending',
      payload: {
        dashboardId: workingState.dashboardId,
        version: (workingState.dashboardMeta.publishedVersion || 0) + 1,
      },
      createdAt: now,
      updatedAt: now,
      timeline: [
        {
          at: now,
          message: simulatedOffline || !navigator.onLine ? 'Queued offline in IndexedDB outbox' : 'Dispatched to server',
          status: 'pending',
        },
      ],
    };
    void queuePendingAction(action);
  };

  const publishActions = Object.values(workingState.pendingActions)
    .filter((a) => a.type === 'publish_dashboard')
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const latestPublish = publishActions[0];

  const currentStageObj = workingState.workflow.stages[currentStage];

  return (
    <div className="border-b border-slate-800/90 bg-surface-900/70 px-4 py-2.5 shrink-0">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {/* Stepper Pills */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {STAGES.map((st, idx) => {
            const active = st.id === currentStage;
            const valid = isStageValid(st.id);
            const stageState = workingState.workflow.stages[st.id];
            return (
              <React.Fragment key={st.id}>
                <button
                  data-testid={`stage-btn-${st.id}`}
                  onClick={() => handleStageSelect(st.id)}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-left transition shrink-0 ${
                    active
                      ? 'bg-indigo-600/20 border-indigo-500 text-white shadow-sm'
                      : 'bg-surface-850 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {valid || stageState?.completed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <span
                      className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center ${
                        active ? 'bg-indigo-600 text-white' : 'bg-surface-800 text-slate-400'
                      }`}
                    >
                      {st.num}
                    </span>
                  )}
                  <div>
                    <div className="text-xs font-semibold leading-none">{st.label}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">{st.desc}</div>
                  </div>
                </button>
                {idx < STAGES.length - 1 && <div className="w-4 h-[1px] bg-slate-700 shrink-0" />}
              </React.Fragment>
            );
          })}
        </div>

        {/* Stage Checklist + Publish Action */}
        <div className="flex items-center gap-3 flex-wrap">
          {currentStageObj && (
            <div className="flex items-center gap-2 text-xs">
              {Object.entries(currentStageObj.checklist).map(([key, val]) => (
                <label
                  key={key}
                  className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-surface-850 border border-slate-800 text-slate-300 cursor-pointer hover:border-slate-700"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(val)}
                    onChange={() => toggleChecklist(currentStage, key, Boolean(val))}
                    className="rounded border-slate-600 bg-surface-900 text-indigo-500"
                  />
                  <span className="capitalize text-[11px]">{key.replace(/([A-Z])/g, ' $1')}</span>
                </label>
              ))}
            </div>
          )}

          <button
            data-testid="publish-dashboard-btn"
            onClick={handlePublish}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-lg shadow-emerald-600/20 transition"
          >
            <Rocket className="w-3.5 h-3.5" />
            {workingState.dashboardMeta.publishedVersion > 0
              ? `Publish v${workingState.dashboardMeta.publishedVersion + 1}`
              : 'Publish Dashboard'}
          </button>

          {latestPublish && (
            <div
              data-testid="publish-action-status"
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border ${
                latestPublish.status === 'done'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : latestPublish.status === 'quarantined'
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                  : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
              }`}
            >
              {latestPublish.status === 'done' ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : latestPublish.status === 'quarantined' ? (
                <ShieldAlert className="w-3.5 h-3.5" />
              ) : latestPublish.status === 'pending' ? (
                <Clock className="w-3.5 h-3.5" />
              ) : (
                <Circle className="w-3.5 h-3.5" />
              )}
              <span className="capitalize font-medium">Publish: {latestPublish.status}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
