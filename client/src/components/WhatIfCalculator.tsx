import React from 'react';
import { Calculator, TrendingUp, X } from 'lucide-react';
import { useStore } from '../store/useStore';

export const WhatIfCalculator: React.FC = () => {
  const workingState = useStore((s) => s.workingState);
  const emitOp = useStore((s) => s.emitOp);

  const calc = workingState.calculator;
  const isOpen = workingState.ui.openPanels.calculator || calc.open;

  if (!isOpen) return null;

  const formatMoney = (val: number) =>
    `$${(val / 1_000_000).toFixed(2)}M`;

  return (
    <div
      data-testid="whatif-calculator-panel"
      className="w-80 border-l border-slate-800 bg-surface-900/95 flex flex-col shrink-0 h-full overflow-y-auto"
    >
      <div className="p-3.5 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Calculator className="w-4 h-4 text-emerald-400" />
          <h3 className="text-sm font-semibold text-white">What-If Calculator</h3>
        </div>
        <button
          onClick={() => void emitOp('ui.openPanels.calculator', 'set', false)}
          className="text-slate-400 hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 space-y-4 text-xs">
        <div>
          <label className="block text-slate-400 mb-1">Scenario Name</label>
          <input
            data-testid="calc-scenario-input"
            type="text"
            value={calc.scenarioName}
            onChange={(e) => void emitOp('calculator.scenarioName', 'set', e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-surface-850 border border-slate-700 text-slate-100 outline-none focus:border-emerald-500"
          />
        </div>

        <div>
          <label className="block text-slate-400 mb-1">Target Quarter</label>
          <select
            value={calc.targetQuarter}
            onChange={(e) => void emitOp('calculator.targetQuarter', 'set', e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-surface-850 border border-slate-700 text-slate-100 outline-none focus:border-emerald-500"
          >
            <option value="Q4 2026">Q4 2026</option>
            <option value="Q1 2027">Q1 2027</option>
            <option value="Q2 2027">Q2 2027</option>
          </select>
        </div>

        <div>
          <div className="flex justify-between mb-1">
            <span className="text-slate-400">Forecast Growth %</span>
            <span data-testid="calc-growth-value" className="font-semibold text-emerald-400">
              {calc.growthRatePct}%
            </span>
          </div>
          <input
            data-testid="calc-growth-slider"
            type="range"
            min={-20}
            max={100}
            step={1}
            value={calc.growthRatePct}
            onChange={(e) => void emitOp('calculator.growthRatePct', 'set', Number(e.target.value))}
            className="w-full accent-emerald-500"
          />
        </div>

        <div>
          <div className="flex justify-between mb-1">
            <span className="text-slate-400">Churn Offset %</span>
            <span className="font-semibold text-amber-400">{calc.churnOffsetPct}%</span>
          </div>
          <input
            data-testid="calc-churn-slider"
            type="range"
            min={0}
            max={15}
            step={0.5}
            value={calc.churnOffsetPct}
            onChange={(e) => void emitOp('calculator.churnOffsetPct', 'set', Number(e.target.value))}
            className="w-full accent-amber-500"
          />
        </div>

        <div>
          <div className="flex justify-between mb-1">
            <span className="text-slate-400">Base Multiplier</span>
            <span className="font-semibold text-cyan-400">{calc.baseMultiplier.toFixed(2)}x</span>
          </div>
          <input
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={calc.baseMultiplier}
            onChange={(e) => void emitOp('calculator.baseMultiplier', 'set', Number(e.target.value))}
            className="w-full accent-cyan-500"
          />
        </div>

        <label className="flex items-center gap-2 pt-1 cursor-pointer text-slate-200">
          <input
            type="checkbox"
            checked={calc.applyToCharts}
            onChange={(e) => void emitOp('calculator.applyToCharts', 'set', e.target.checked)}
            className="rounded border-slate-600 bg-surface-800 text-emerald-500"
          />
          Apply temporary forecast to charts
        </label>

        {/* Intermediate Computed Outputs */}
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-emerald-300 font-semibold">
            <TrendingUp className="w-3.5 h-3.5" />
            Intermediate Calculations
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Projected ARR</span>
            <span data-testid="calc-projected-arr" className="text-sm font-bold text-white">
              {formatMoney(calc.intermediateResults.projectedArr)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Net Delta</span>
            <span
              className={`font-semibold ${
                calc.intermediateResults.netDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {calc.intermediateResults.netDelta >= 0 ? '+' : ''}
              {formatMoney(calc.intermediateResults.netDelta)}
            </span>
          </div>
          <div className="flex justify-between text-[11px] text-slate-400 pt-1 border-t border-emerald-500/20">
            <span>Confidence Band</span>
            <span>
              {formatMoney(calc.intermediateResults.confidenceLow)} –{' '}
              {formatMoney(calc.intermediateResults.confidenceHigh)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
