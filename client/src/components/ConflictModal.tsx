import React, { useState } from 'react';
import { AlertTriangle, Check, GitMerge, RotateCcw, Trash2 } from 'lucide-react';
import { mergeConflictValues } from '@resumeos/shared';
import { useStore } from '../store/useStore';

export const ConflictModal: React.FC = () => {
  const openConflicts = useStore((s) => s.openConflicts);
  const resolveConflict = useStore((s) => s.resolveConflict);
  const [applyToAll, setApplyToAll] = useState(false);

  if (openConflicts.length === 0) return null;

  const conflict = openConflicts[0];
  const isDeleteVsEdit = conflict.kind === 'delete-vs-edit';
  const canMergeBoth =
    !isDeleteVsEdit &&
    ((typeof conflict.localValue === 'string' && typeof conflict.remoteValue === 'string') ||
      (Array.isArray(conflict.localValue) && Array.isArray(conflict.remoteValue)) ||
      (typeof conflict.localValue === 'object' && typeof conflict.remoteValue === 'object'));

  const mergedPreview = canMergeBoth
    ? mergeConflictValues(conflict.localValue, conflict.remoteValue)
    : null;

  const formatVal = (v: unknown) => {
    if (typeof v === 'string') return v;
    return JSON.stringify(v, null, 2);
  };

  return (
    <div
      data-testid="conflict-modal"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="bg-surface-900 border border-amber-500/50 rounded-2xl max-w-2xl w-full p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-300">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">
                {isDeleteVsEdit ? 'Delete vs. Edit Conflict Detected' : 'Concurrent Edit Conflict Detected'}
              </h3>
              <p className="text-xs text-slate-400">
                Property: <code className="text-amber-300">{conflict.path}</code> ·{' '}
                {openConflicts.length} open conflict{openConflicts.length === 1 ? '' : 's'}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 my-4">
          <div className="rounded-xl border border-indigo-500/40 bg-indigo-950/20 p-3">
            <div className="flex items-center justify-between text-xs font-semibold text-indigo-300 mb-2">
              <span>Mine ({conflict.localDeviceName})</span>
              <span className="text-[10px] text-slate-400">baseSeq #{conflict.localOp.baseVersion}</span>
            </div>
            <pre
              data-testid="conflict-local-value"
              className="text-xs text-slate-100 whitespace-pre-wrap break-words bg-surface-950/70 p-2.5 rounded-lg border border-slate-800 max-h-40 overflow-y-auto"
            >
              {formatVal(conflict.localValue)}
            </pre>
          </div>

          <div className="rounded-xl border border-cyan-500/40 bg-cyan-950/20 p-3">
            <div className="flex items-center justify-between text-xs font-semibold text-cyan-300 mb-2">
              <span>Theirs ({conflict.remoteDeviceName})</span>
              <span className="text-[10px] text-slate-400">seq #{conflict.remoteOp.serverSeq ?? '?'}</span>
            </div>
            <pre
              data-testid="conflict-remote-value"
              className="text-xs text-slate-100 whitespace-pre-wrap break-words bg-surface-950/70 p-2.5 rounded-lg border border-slate-800 max-h-40 overflow-y-auto"
            >
              {formatVal(conflict.remoteValue)}
            </pre>
          </div>
        </div>

        {canMergeBoth && mergedPreview !== null && (
          <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-3">
            <div className="text-[11px] font-semibold text-emerald-300 mb-1">
              Preview if Merged Both:
            </div>
            <div className="text-xs text-slate-200 font-mono break-words">
              {formatVal(mergedPreview)}
            </div>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-800">
          {openConflicts.length > 1 ? (
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={applyToAll}
                onChange={(e) => setApplyToAll(e.target.checked)}
                className="rounded border-slate-600 bg-surface-800 text-indigo-500"
              />
              Apply to all similar ({openConflicts.length})
            </label>
          ) : (
            <div className="text-[11px] text-slate-400">Resolution will be logged to the op-log.</div>
          )}

          <div className="flex items-center gap-2 flex-wrap">
            {isDeleteVsEdit ? (
              <>
                <button
                  data-testid="conflict-restore-widget"
                  onClick={() => void resolveConflict(conflict.id, 'restore_widget', undefined, applyToAll)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restore widget + edits
                </button>
                <button
                  data-testid="conflict-confirm-delete"
                  onClick={() => void resolveConflict(conflict.id, 'confirm_delete', undefined, applyToAll)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Confirm delete
                </button>
              </>
            ) : (
              <>
                <button
                  data-testid="conflict-keep-mine"
                  onClick={() => void resolveConflict(conflict.id, 'keep_mine', undefined, applyToAll)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
                >
                  <Check className="w-3.5 h-3.5" />
                  Keep mine
                </button>
                <button
                  data-testid="conflict-keep-theirs"
                  onClick={() => void resolveConflict(conflict.id, 'keep_theirs', undefined, applyToAll)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold"
                >
                  <Check className="w-3.5 h-3.5" />
                  Keep theirs
                </button>
                {canMergeBoth && (
                  <button
                    data-testid="conflict-merge-both"
                    onClick={() => void resolveConflict(conflict.id, 'merge_both', mergedPreview, applyToAll)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                  >
                    <GitMerge className="w-3.5 h-3.5" />
                    Merge both
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
