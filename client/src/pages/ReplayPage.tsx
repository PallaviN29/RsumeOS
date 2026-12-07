import React, { useEffect, useMemo, useState } from 'react';
import { FastForward, Pause, Play, Rewind, RotateCcw } from 'lucide-react';
import { createSeedWorkingState, formatHLC, reduceOps } from '@resumeos/shared';
import { useStore } from '../store/useStore';

export const ReplayPage: React.FC = () => {
  const serverOps = useStore((s) => s.serverOps);
  const fetchInspectorData = useStore((s) => s.fetchInspectorData);
  const restoreToSequence = useStore((s) => s.restoreToSequence);
  const emitOp = useStore((s) => s.emitOp);

  const [stepIndex, setStepIndex] = useState<number>(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    void fetchInspectorData();
  }, []);

  useEffect(() => {
    setStepIndex(serverOps.length);
  }, [serverOps.length]);

  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => {
      setStepIndex((prev) => {
        if (prev >= serverOps.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 450);
    return () => window.clearInterval(t);
  }, [playing, serverOps.length]);

  const replayedState = useMemo(() => {
    const seed = createSeedWorkingState('alice', 'owner');
    return reduceOps(seed, serverOps.slice(0, stepIndex));
  }, [serverOps, stepIndex]);

  const currentOp = stepIndex > 0 ? serverOps[stepIndex - 1] : null;
  const activeWidgets = Object.values(replayedState.widgets).filter((w) => !w.deleted);

  return (
    <div className="flex-1 overflow-y-auto p-6 max-w-6xl mx-auto w-full space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white">Time-Travel & Deterministic Replay</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Scrub across the event-sourced operation log to reconstruct WorkingState at any historical point.
          </p>
        </div>

        <button
          data-testid="replay-restore-btn"
          disabled={!currentOp}
          onClick={async () => {
            if (!currentOp?.serverSeq) return;
            await restoreToSequence(currentOp.serverSeq);
            await emitOp('navigation.route', 'set', '/designer');
          }}
          className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold shadow-lg shadow-indigo-600/20"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Restore to this point (#{currentOp?.serverSeq ?? 0})
        </button>
      </div>

      {/* Scrubber Controls */}
      <div className="rounded-xl border border-slate-800 bg-surface-900 p-4 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-mono text-indigo-300">
            Step {stepIndex} / {serverOps.length} {currentOp ? `(Seq #${currentOp.serverSeq})` : '(Initial Seed)'}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setStepIndex((s) => Math.max(0, s - 1))}
              className="p-1.5 rounded-lg bg-surface-850 border border-slate-700 text-slate-300 hover:text-white"
              title="Step Back"
            >
              <Rewind className="w-3.5 h-3.5" />
            </button>
            <button
              data-testid="replay-play-btn"
              onClick={() => {
                if (stepIndex >= serverOps.length) setStepIndex(0);
                setPlaying((p) => !p);
              }}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
            >
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {playing ? 'Pause' : 'Play'}
            </button>
            <button
              onClick={() => setStepIndex((s) => Math.min(serverOps.length, s + 1))}
              className="p-1.5 rounded-lg bg-surface-850 border border-slate-700 text-slate-300 hover:text-white"
              title="Step Forward"
            >
              <FastForward className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <input
          data-testid="replay-scrubber"
          type="range"
          min={0}
          max={serverOps.length}
          value={stepIndex}
          onChange={(e) => {
            setPlaying(false);
            setStepIndex(Number(e.target.value));
          }}
          className="w-full accent-indigo-500"
        />

        {currentOp && (
          <div className="p-3 rounded-lg bg-surface-950 border border-slate-800 text-xs flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-slate-400">Op:</span>{' '}
              <code className="text-amber-300">{currentOp.path}</code>{' '}
              <span className="text-slate-500">({currentOp.type})</span>{' '}
              <span className="text-slate-400">by</span>{' '}
              <strong className="text-slate-200">{currentOp.deviceName || currentOp.deviceId}</strong>
            </div>
            <div className="font-mono text-cyan-300 text-[11px]">
              HLC: {formatHLC(currentOp.hlcTimestamp)} · Value: {JSON.stringify(currentOp.value)}
            </div>
          </div>
        )}
      </div>

      {/* Reconstructed State Snapshot View */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-800 bg-surface-900 p-4 space-y-2.5 text-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Reconstructed WorkingState
          </div>
          <div className="flex justify-between py-1 border-b border-slate-800/70">
            <span className="text-slate-400">Dashboard Title</span>
            <span className="font-semibold text-white">{replayedState.dashboardMeta.title}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-slate-800/70">
            <span className="text-slate-400">Workflow Stage</span>
            <span className="font-semibold text-indigo-300 capitalize">{replayedState.workflow.currentStage}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-slate-800/70">
            <span className="text-slate-400">Selected Widget</span>
            <span className="font-mono text-cyan-300">
              {replayedState.selection.selectedWidgetIds.join(', ') || 'none'}
            </span>
          </div>
          <div className="flex justify-between py-1 border-b border-slate-800/70">
            <span className="text-slate-400">What-If Growth %</span>
            <span className="font-semibold text-emerald-300">{replayedState.calculator.growthRatePct}%</span>
          </div>
          <div className="flex justify-between py-1 border-b border-slate-800/70">
            <span className="text-slate-400">Projected ARR</span>
            <span className="font-mono text-white">
              ${(replayedState.calculator.intermediateResults.projectedArr / 1_000_000).toFixed(2)}M
            </span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-slate-400">Title Draft</span>
            <span className="text-amber-300 truncate max-w-[160px]">{replayedState.drafts.dashboardTitleDraft}</span>
          </div>
        </div>

        <div className="lg:col-span-2 rounded-xl border border-slate-800 bg-surface-900 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-3">
            Canvas Widgets at Step #{stepIndex} ({activeWidgets.length})
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {activeWidgets.map((w) => {
              const selected = replayedState.selection.selectedWidgetIds.includes(w.id);
              return (
                <div
                  key={w.id}
                  className={`p-3 rounded-lg border text-xs ${
                    selected
                      ? 'border-indigo-500 bg-indigo-950/25'
                      : 'border-slate-800 bg-surface-950/70'
                  }`}
                >
                  <div className="font-semibold text-white flex items-center justify-between">
                    <span>{w.title}</span>
                    <span className="text-[10px] uppercase text-slate-400">{w.type}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    Grid: ({w.layout.x}, {w.layout.y}) · {w.layout.w}×{w.layout.h}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
