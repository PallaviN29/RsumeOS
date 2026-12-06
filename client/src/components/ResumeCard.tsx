import React, { useState } from 'react';
import { ArrowRight, Calculator, Eye, FileEdit, Layers, Play, Sparkles, X } from 'lucide-react';
import { countUnsavedChanges } from '@resumeos/shared';
import { useStore } from '../store/useStore';

function formatRelative(ts: number): string {
  const diffSec = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec} second${diffSec === 1 ? '' : 's'} ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} minute${diffMin === 1 ? '' : 's'} ago`;
  const diffHr = Math.round(diffMin / 60);
  return `${diffHr} hour${diffHr === 1 ? '' : 's'} ago`;
}

export const ResumeCard: React.FC = () => {
  const resumeCandidate = useStore((s) => s.resumeCandidate);
  const workingState = useStore((s) => s.workingState);
  const acceptResume = useStore((s) => s.acceptResume);
  const dismissResume = useStore((s) => s.dismissResume);
  const startFresh = useStore((s) => s.startFresh);

  const [showDiff, setShowDiff] = useState(false);

  if (!resumeCandidate) return null;

  const { snapshot, reconstructedState, summary } = resumeCandidate;
  const unsaved = countUnsavedChanges(reconstructedState);
  const pendingCount = Object.values(reconstructedState.pendingActions).filter(
    (a) => a.status === 'pending' || a.status === 'in-progress'
  ).length;

  return (
    <>
      <div
        data-testid="resume-card"
        className="mx-4 mt-3 rounded-xl border border-indigo-500/40 bg-gradient-to-r from-indigo-950/70 via-surface-850 to-cyan-950/40 p-4 shadow-xl shadow-indigo-950/30 animate-fadeIn"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center text-indigo-300 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                  Resume where you left off
                </span>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-surface-900/90 border border-slate-700 text-slate-300">
                  From {snapshot.deviceName} · {formatRelative(snapshot.createdAt)}
                </span>
              </div>
              <p data-testid="resume-summary" className="text-sm text-slate-100 mt-1 font-medium">
                You were {summary.charAt(0).toLowerCase() + summary.slice(1)}.
              </p>
              <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-slate-300">
                <span className="flex items-center gap-1">
                  <Layers className="w-3.5 h-3.5 text-cyan-400" />
                  Stage: <strong className="text-white capitalize">{reconstructedState.workflow.currentStage}</strong>
                </span>
                <span className="flex items-center gap-1">
                  <FileEdit className="w-3.5 h-3.5 text-amber-400" />
                  Unsaved drafts: <strong className="text-white">{unsaved}</strong>
                </span>
                <span className="flex items-center gap-1">
                  <Calculator className="w-3.5 h-3.5 text-emerald-400" />
                  What-If growth: <strong className="text-white">{reconstructedState.calculator.growthRatePct}%</strong>
                </span>
                {pendingCount > 0 && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                    {pendingCount} pending action
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              data-testid="resume-exact-btn"
              onClick={() => void acceptResume()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-lg shadow-indigo-600/30 transition"
            >
              <Play className="w-3.5 h-3.5" />
              Resume exact state
            </button>
            <button
              data-testid="resume-preview-diff-btn"
              onClick={() => setShowDiff(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface-800 hover:bg-surface-700 border border-slate-700 text-slate-200 text-xs font-medium transition"
            >
              <Eye className="w-3.5 h-3.5" />
              Preview diff
            </button>
            <button
              data-testid="resume-start-fresh-btn"
              onClick={() => void startFresh()}
              className="px-3 py-2 rounded-lg bg-surface-900 hover:bg-surface-800 border border-slate-800 text-slate-400 hover:text-slate-200 text-xs font-medium transition"
            >
              Start fresh
            </button>
            <button
              onClick={dismissResume}
              className="p-1.5 text-slate-400 hover:text-slate-200"
              title="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Diff Preview Modal */}
      {showDiff && (
        <div
          data-testid="resume-diff-modal"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-surface-900 border border-slate-700 rounded-2xl max-w-2xl w-full p-5 shadow-2xl max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div>
                <h3 className="text-base font-semibold text-white">What Will Be Restored</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Comparing current device state against snapshot from {snapshot.deviceName}
                </p>
              </div>
              <button onClick={() => setShowDiff(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto py-4 space-y-2.5 text-xs">
              {[
                {
                  label: 'Route & Navigation',
                  current: workingState.navigation.route,
                  restored: reconstructedState.navigation.route,
                },
                {
                  label: 'Workflow Stage',
                  current: workingState.workflow.currentStage,
                  restored: reconstructedState.workflow.currentStage,
                },
                {
                  label: 'Selected Widget',
                  current: workingState.selection.selectedWidgetIds.join(', ') || 'None',
                  restored: reconstructedState.selection.selectedWidgetIds.join(', ') || 'None',
                },
                {
                  label: 'Scroll Position (Canvas)',
                  current: `x:${workingState.ui.scrollOffsets.canvas?.x || 0}, y:${workingState.ui.scrollOffsets.canvas?.y || 0}`,
                  restored: `x:${reconstructedState.ui.scrollOffsets.canvas?.x || 0}, y:${reconstructedState.ui.scrollOffsets.canvas?.y || 0}`,
                },
                {
                  label: 'Open Panels',
                  current: Object.entries(workingState.ui.openPanels)
                    .filter(([, v]) => v === true)
                    .map(([k]) => k)
                    .join(', '),
                  restored: Object.entries(reconstructedState.ui.openPanels)
                    .filter(([, v]) => v === true)
                    .map(([k]) => k)
                    .join(', '),
                },
                {
                  label: 'What-If Calculator',
                  current: `${workingState.calculator.growthRatePct}% growth (${workingState.calculator.scenarioName})`,
                  restored: `${reconstructedState.calculator.growthRatePct}% growth (${reconstructedState.calculator.scenarioName})`,
                },
                {
                  label: 'Unsaved Drafts',
                  current: `Title draft: "${workingState.drafts.dashboardTitleDraft}", Invite: "${workingState.drafts.inviteFormDraft.email || 'empty'}"`,
                  restored: `Title draft: "${reconstructedState.drafts.dashboardTitleDraft}", Invite: "${reconstructedState.drafts.inviteFormDraft.email || 'empty'}"`,
                },
                {
                  label: 'Pending / Resumable Actions',
                  current: `${Object.keys(workingState.pendingActions).length} action(s)`,
                  restored:
                    Object.values(reconstructedState.pendingActions)
                      .map((a) => `${a.label} (${a.status})`)
                      .join(', ') || 'None',
                },
                {
                  label: 'Mid-Drag Ghost',
                  current: workingState.selection.dragGhost?.active ? 'Active' : 'None',
                  restored: reconstructedState.selection.dragGhost?.active
                    ? `Widget ${reconstructedState.selection.dragGhost.widgetId} at (${reconstructedState.selection.dragGhost.x}, ${reconstructedState.selection.dragGhost.y})`
                    : 'None',
                },
              ].map((row) => {
                const changed = row.current !== row.restored;
                return (
                  <div
                    key={row.label}
                    className={`p-3 rounded-lg border ${
                      changed ? 'border-indigo-500/40 bg-indigo-950/20' : 'border-slate-800 bg-surface-850'
                    }`}
                  >
                    <div className="font-semibold text-slate-200 mb-1 flex items-center justify-between">
                      <span>{row.label}</span>
                      {changed && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300">
                          Will Restore
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-slate-400">
                      <div className="truncate bg-surface-950/60 px-2 py-1 rounded">{row.current}</div>
                      <ArrowRight className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      <div className="truncate bg-surface-950/90 px-2 py-1 rounded text-emerald-300 font-medium">
                        {row.restored}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-800 flex justify-end gap-2">
              <button
                onClick={() => setShowDiff(false)}
                className="px-3 py-1.5 rounded-lg bg-surface-800 text-slate-300 text-xs font-medium"
              >
                Close
              </button>
              <button
                onClick={() => {
                  setShowDiff(false);
                  void acceptResume();
                }}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
              >
                Resume exact state
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
