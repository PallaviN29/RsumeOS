import React, { useRef, useState } from 'react';
import { Laptop, Play, RotateCcw, Smartphone, Sparkles } from 'lucide-react';
import { useStore } from '../store/useStore';

const GUIDED_STEPS = [
  '1. Resetting workspace & signing into Laptop A and Tablet B as Alice...',
  '2. Editing on Laptop A: advancing to Review stage, setting What-If growth to 34%, and pushing snapshot...',
  '3. Taking Laptop A OFFLINE and editing KPI title offline...',
  '4. Opening Tablet B online — Resume Card appears with exact Laptop A state!',
  '5. Resuming exact state on Tablet B & making a conflicting KPI title edit online...',
  '6. Reconnecting Laptop A — Conflict Resolver modal surfaces side-by-side!',
];

export const DemoModePage: React.FC = () => {
  const resetDemo = useStore((s) => s.resetDemo);
  const laptopRef = useRef<HTMLIFrameElement>(null);
  const tabletRef = useRef<HTMLIFrameElement>(null);

  const [guidedStep, setGuidedStep] = useState<number>(-1);
  const [running, setRunning] = useState(false);

  const sendToFrame = (frame: HTMLIFrameElement | null, msg: any) => {
    frame?.contentWindow?.postMessage({ source: 'resumeos-demo-host', ...msg }, '*');
  };

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const runGuidedDemo = async () => {
    if (running) return;
    setRunning(true);
    try {
      setGuidedStep(0);
      await resetDemo();
      sendToFrame(laptopRef.current, { type: 'DEMO_LOGIN', userId: 'alice', deviceName: 'Laptop A' });
      await sleep(1200);

      setGuidedStep(1);
      sendToFrame(laptopRef.current, {
        type: 'DEMO_BATCH_OPS',
        ops: [
          { path: 'workflow.currentStage', type: 'set', value: 'review' },
          { path: 'ui.openPanels.calculator', type: 'set', value: true },
          { path: 'calculator.growthRatePct', type: 'set', value: 34 },
          { path: 'drafts.reviewNotesDraft', type: 'set', value: 'Verified Q3 upside with Finance' },
        ],
      });
      await sleep(1500);

      setGuidedStep(2);
      sendToFrame(laptopRef.current, { type: 'DEMO_SET_OFFLINE', offline: true });
      await sleep(400);
      sendToFrame(laptopRef.current, {
        type: 'DEMO_BATCH_OPS',
        ops: [{ path: 'widgets.w-kpi-arr.title', type: 'set', value: 'Net ARR (Laptop A Offline Edit)' }],
      });
      await sleep(1100);

      setGuidedStep(3);
      sendToFrame(tabletRef.current, { type: 'DEMO_LOGIN', userId: 'alice', deviceName: 'Tablet B' });
      await sleep(1400);

      setGuidedStep(4);
      sendToFrame(tabletRef.current, { type: 'DEMO_ACCEPT_RESUME' });
      await sleep(800);
      sendToFrame(tabletRef.current, {
        type: 'DEMO_BATCH_OPS',
        ops: [{ path: 'widgets.w-kpi-arr.title', type: 'set', value: 'Net ARR (Tablet B Live Edit)' }],
      });
      await sleep(1200);

      setGuidedStep(5);
      sendToFrame(laptopRef.current, { type: 'DEMO_SET_OFFLINE', offline: false });
      await sleep(1000);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-surface-950 p-3 gap-3">
      {/* Guided Demo Top Bar */}
      <div className="rounded-xl border border-indigo-500/40 bg-surface-900 px-4 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <Sparkles className="w-4 h-4 text-indigo-400 shrink-0" />
          <div>
            <div className="text-xs font-semibold text-white">
              Split-Screen Multi-Device Demo Mode (Independent IndexedDB + WebSockets)
            </div>
            <div data-testid="guided-demo-caption" className="text-[11px] text-cyan-300 mt-0.5">
              {guidedStep >= 0
                ? GUIDED_STEPS[guidedStep]
                : 'Click "Run Guided Demo" to watch Laptop A -> Offline -> Tablet B Resume -> Conflict Resolution.'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            data-testid="run-guided-demo-btn"
            disabled={running}
            onClick={() => void runGuidedDemo()}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold shadow-lg shadow-indigo-600/25"
          >
            <Play className="w-3.5 h-3.5" />
            {running ? 'Running Story...' : 'Run Guided Demo'}
          </button>
          <button
            onClick={() => {
              setGuidedStep(-1);
              void resetDemo();
              sendToFrame(laptopRef.current, { type: 'DEMO_LOGOUT' });
              sendToFrame(tabletRef.current, { type: 'DEMO_LOGOUT' });
            }}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-850 border border-slate-700 text-xs text-slate-300 hover:text-white"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Both
          </button>
        </div>
      </div>

      {/* Dual Device Iframes */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-3 min-h-0">
        <div className="rounded-xl border border-slate-800 bg-surface-900 flex flex-col overflow-hidden min-h-0">
          <div className="px-3 py-1.5 bg-surface-850 border-b border-slate-800 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-indigo-300">
              <Laptop className="w-3.5 h-3.5" />
              Virtual Device 1 · Laptop A
            </span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => sendToFrame(laptopRef.current, { type: 'DEMO_SET_OFFLINE', offline: true })}
                className="px-2 py-0.5 rounded bg-rose-600/20 border border-rose-500/40 text-[10px] text-rose-200"
              >
                Force Offline
              </button>
              <button
                onClick={() => sendToFrame(laptopRef.current, { type: 'DEMO_SET_OFFLINE', offline: false })}
                className="px-2 py-0.5 rounded bg-emerald-600/20 border border-emerald-500/40 text-[10px] text-emerald-200"
              >
                Reconnect
              </button>
            </div>
          </div>
          <iframe
            ref={laptopRef}
            title="Laptop A"
            src="/?device=laptop-a&embed=1"
            className="w-full flex-1 border-0 bg-surface-950"
          />
        </div>

        <div className="rounded-xl border border-slate-800 bg-surface-900 flex flex-col overflow-hidden min-h-0">
          <div className="px-3 py-1.5 bg-surface-850 border-b border-slate-800 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-cyan-300">
              <Smartphone className="w-3.5 h-3.5" />
              Virtual Device 2 · Tablet B
            </span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => sendToFrame(tabletRef.current, { type: 'DEMO_SET_OFFLINE', offline: true })}
                className="px-2 py-0.5 rounded bg-rose-600/20 border border-rose-500/40 text-[10px] text-rose-200"
              >
                Force Offline
              </button>
              <button
                onClick={() => sendToFrame(tabletRef.current, { type: 'DEMO_SET_OFFLINE', offline: false })}
                className="px-2 py-0.5 rounded bg-emerald-600/20 border border-emerald-500/40 text-[10px] text-emerald-200"
              >
                Reconnect
              </button>
            </div>
          </div>
          <iframe
            ref={tabletRef}
            title="Tablet B"
            src="/?device=tablet-b&embed=1"
            className="w-full flex-1 border-0 bg-surface-950"
          />
        </div>
      </div>
    </div>
  );
};
