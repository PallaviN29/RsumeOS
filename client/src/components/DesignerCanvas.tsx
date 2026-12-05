import React, { useEffect, useMemo, useRef, useState } from 'react';
import GridLayout, { type Layout } from 'react-grid-layout';
import { v4 as uuidv4 } from 'uuid';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Calculator,
  Move,
  PanelRight,
  Plus,
  ZoomIn,
  ZoomOut,
  Check,
  X,
} from 'lucide-react';
import { generateKeyBetween, type WidgetItem, type WidgetType } from '@resumeos/shared';
import { useStore } from '../store/useStore';

export const DesignerCanvas: React.FC = () => {
  const workingState = useStore((s) => s.workingState);
  const justResumedAt = useStore((s) => s.justResumedAt);
  const emitOp = useStore((s) => s.emitOp);
  const emitBatchOps = useStore((s) => s.emitBatchOps);
  const setDragGhost = useStore((s) => s.setDragGhost);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const gridWrapperRef = useRef<HTMLDivElement>(null);
  const [canvasWidth, setCanvasWidth] = useState(960);
  const lastDragEmitRef = useRef(0);
  const scrollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const el = gridWrapperRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 100) {
          setCanvasWidth(Math.floor(entry.contentRect.width));
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Restore exact scroll position on Resume or initial hydration
  useEffect(() => {
    const applyScroll = (offsets?: Record<string, { x: number; y: number }>) => {
      const target = offsets?.canvas || workingState.ui.scrollOffsets.canvas;
      if (scrollContainerRef.current && target) {
        scrollContainerRef.current.scrollTo({
          left: target.x || 0,
          top: target.y || 0,
          behavior: 'smooth',
        });
      }
    };

    applyScroll();
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      applyScroll(detail);
    };
    window.addEventListener('resumeos:restore-scroll', handler);
    return () => window.removeEventListener('resumeos:restore-scroll', handler);
  }, [justResumedAt]);

  const handleCanvasScroll = () => {
    if (!scrollContainerRef.current) return;
    const x = scrollContainerRef.current.scrollLeft;
    const y = scrollContainerRef.current.scrollTop;
    if (scrollTimerRef.current !== null) window.clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = window.setTimeout(() => {
      void emitOp('ui.scrollOffsets.canvas', 'set', { x, y });
    }, 120);
  };

  const activeWidgets = useMemo(() => {
    return Object.values(workingState.widgets)
      .filter((w) => !w.deleted)
      .sort((a, b) => (a.orderKey < b.orderKey ? -1 : a.orderKey > b.orderKey ? 1 : 0));
  }, [workingState.widgets]);

  const layout: Layout[] = activeWidgets.map((w) => ({
    i: w.id,
    x: w.layout.x,
    y: w.layout.y,
    w: w.layout.w,
    h: w.layout.h,
    minW: 2,
    minH: 2,
  }));

  const canEdit = workingState.permissions.flags.canEditLayout;
  const calc = workingState.calculator;
  const growthMultiplier = calc.applyToCharts ? 1 + (calc.growthRatePct - calc.churnOffsetPct) / 100 : 1;
  const selectedIds = workingState.selection.selectedWidgetIds;
  const dragGhost = workingState.selection.dragGhost;
  const isResumedRecently = justResumedAt !== null && Date.now() - justResumedAt < 5000;

  const handleAddWidget = (type: WidgetType) => {
    if (!canEdit) return;
    const lastKey = activeWidgets[activeWidgets.length - 1]?.orderKey ?? null;
    const orderKey = generateKeyBetween(lastKey, null);
    const id = `w-${type}-${uuidv4().slice(0, 6)}`;
    const maxY = activeWidgets.reduce((acc, w) => Math.max(acc, w.layout.y + w.layout.h), 0);

    const newWidget: WidgetItem = {
      id,
      type,
      title:
        type === 'kpi'
          ? 'New KPI Metric'
          : type === 'line'
          ? 'Forecast Trend'
          : type === 'bar'
          ? 'Segment Breakdown'
          : type === 'table'
          ? 'Pipeline Table'
          : 'Team Note',
      subtitle: 'Added on canvas',
      layout: { x: 0, y: maxY, w: type === 'kpi' || type === 'note' ? 4 : 6, h: 3 },
      orderKey,
      accentColor: '#6366f1',
      kpiValue: type === 'kpi' ? 1240000 : undefined,
      kpiUnit: type === 'kpi' ? '$' : undefined,
      kpiDelta: type === 'kpi' ? 11.2 : undefined,
      noteContent: type === 'note' ? 'Capture key dashboard assumptions here...' : undefined,
      data:
        type === 'line'
          ? [
              { month: 'Jul', actual: 210, forecast: 230 },
              { month: 'Aug', actual: 245, forecast: 270 },
              { month: 'Sep', actual: 280, forecast: 310 },
            ]
          : type === 'bar'
          ? [
              { region: 'Direct', pipeline: 820, closed: 510 },
              { region: 'Partner', pipeline: 490, closed: 320 },
            ]
          : type === 'table'
          ? [{ account: 'Nova Corp', stage: 'Commit', arr: 120000, owner: 'Alice' }]
          : undefined,
    };

    void emitBatchOps([
      { path: `widgets.${id}`, type: 'insert', value: newWidget },
      { path: 'selection.selectedWidgetIds', type: 'set', value: [id] },
    ]);
  };

  const handleLayoutCommit = (nextLayout: Layout[]) => {
    const ops: Array<{ path: string; type: 'move'; value: unknown }> = [];
    for (const item of nextLayout) {
      const existing = workingState.widgets[item.i];
      if (!existing) continue;
      if (
        existing.layout.x !== item.x ||
        existing.layout.y !== item.y ||
        existing.layout.w !== item.w ||
        existing.layout.h !== item.h
      ) {
        ops.push({
          path: `widgets.${item.i}.layout`,
          type: 'move',
          value: { x: item.x, y: item.y, w: item.w, h: item.h },
        });
      }
    }
    if (ops.length > 0) {
      void emitBatchOps(ops);
    }
  };

  const renderWidgetBody = (w: WidgetItem) => {
    if (w.type === 'kpi') {
      const baseVal = w.kpiValue ?? 4820000;
      const adjusted = w.metricKey === 'arr' && calc.applyToCharts
        ? calc.intermediateResults.projectedArr
        : Math.round(baseVal * growthMultiplier);
      return (
        <div className="flex flex-col justify-between h-full">
          <div>
            <div className="text-2xl lg:text-3xl font-bold text-white tracking-tight">
              {w.kpiUnit || '$'}
              {(adjusted / 1_000_000).toFixed(2)}M
            </div>
            <div className="text-xs text-emerald-400 font-medium mt-1">
              +{w.kpiDelta ?? 18.4}% YoY {calc.applyToCharts ? `· ${calc.scenarioName}` : ''}
            </div>
          </div>
          <div className="h-2 rounded-full bg-surface-950 overflow-hidden mt-2">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(20, 62 + calc.growthRatePct))}%`, backgroundColor: w.accentColor }}
            />
          </div>
        </div>
      );
    }

    if (w.type === 'line') {
      const rows = (w.data || []).map((d) => ({
        ...d,
        projected: Math.round(Number(d.forecast || d.actual || 0) * growthMultiplier),
      }));
      return (
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 6, right: 10, left: -18, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
            <XAxis dataKey="month" stroke="#94a3b8" fontSize={11} />
            <YAxis stroke="#94a3b8" fontSize={11} />
            <Tooltip
              contentStyle={{ backgroundColor: '#0d1017', borderColor: '#334155', fontSize: 12 }}
            />
            <Line type="monotone" dataKey="actual" stroke="#6366f1" strokeWidth={2.5} dot={{ r: 3 }} />
            <Line
              type="monotone"
              dataKey="projected"
              stroke={w.accentColor || '#06b6d4'}
              strokeWidth={2}
              strokeDasharray="5 4"
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      );
    }

    if (w.type === 'bar') {
      const rows = (w.data || []).map((d) => ({
        ...d,
        pipeline: Math.round(Number(d.pipeline || 0) * growthMultiplier),
      }));
      return (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 6, right: 10, left: -18, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
            <XAxis dataKey="region" stroke="#94a3b8" fontSize={11} />
            <YAxis stroke="#94a3b8" fontSize={11} />
            <Tooltip
              contentStyle={{ backgroundColor: '#0d1017', borderColor: '#334155', fontSize: 12 }}
            />
            <Bar dataKey="pipeline" fill={w.accentColor || '#10b981'} radius={[4, 4, 0, 0]} />
            <Bar dataKey="closed" fill="#6366f1" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      );
    }

    if (w.type === 'table') {
      return (
        <div className="overflow-auto h-full">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="text-slate-400 border-b border-slate-800">
                <th className="pb-1.5 font-medium">Account</th>
                <th className="pb-1.5 font-medium">Stage</th>
                <th className="pb-1.5 font-medium text-right">ARR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {(w.data || []).map((row, idx) => (
                <tr key={idx} className="text-slate-200">
                  <td className="py-1.5 font-medium">{String(row.account)}</td>
                  <td className="py-1.5 text-slate-400">{String(row.stage)}</td>
                  <td className="py-1.5 text-right font-mono text-emerald-300">
                    ${Number(row.arr || 0).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    return (
      <div className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed overflow-y-auto h-full">
        {w.noteContent}
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
      {/* Canvas Toolbar */}
      <div className="px-4 py-2 border-b border-slate-800/80 bg-surface-900/50 flex items-center justify-between gap-2 flex-wrap shrink-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
            Add Widget:
          </span>
          {(['kpi', 'line', 'bar', 'table', 'note'] as WidgetType[]).map((type) => (
            <button
              key={type}
              data-testid={`add-widget-${type}`}
              disabled={!canEdit}
              onClick={() => handleAddWidget(type)}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-surface-850 hover:bg-surface-800 border border-slate-700/80 text-xs text-slate-200 disabled:opacity-40 transition"
            >
              <Plus className="w-3 h-3 text-indigo-400" />
              <span className="capitalize">{type}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {/* Zoom Controls */}
          <div className="flex items-center gap-1 bg-surface-850 border border-slate-800 rounded-lg px-1.5 py-0.5 text-xs">
            <button
              onClick={() =>
                void emitOp('ui.zoomLevel', 'set', Math.max(0.75, Number((workingState.ui.zoomLevel - 0.1).toFixed(2))))
              }
              className="p-1 text-slate-400 hover:text-white"
              title="Zoom Out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="w-10 text-center text-[11px] text-slate-300 font-mono">
              {Math.round((workingState.ui.zoomLevel || 1) * 100)}%
            </span>
            <button
              onClick={() =>
                void emitOp('ui.zoomLevel', 'set', Math.min(1.25, Number((workingState.ui.zoomLevel + 0.1).toFixed(2))))
              }
              className="p-1 text-slate-400 hover:text-white"
              title="Zoom In"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            data-testid="toggle-calculator-btn"
            onClick={() =>
              void emitOp('ui.openPanels.calculator', 'set', !workingState.ui.openPanels.calculator)
            }
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition ${
              workingState.ui.openPanels.calculator
                ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300'
                : 'bg-surface-850 border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" />
            What-If
          </button>

          <button
            data-testid="toggle-inspector-btn"
            onClick={() =>
              void emitOp('ui.openPanels.inspector', 'set', !workingState.ui.openPanels.inspector)
            }
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition ${
              workingState.ui.openPanels.inspector
                ? 'bg-indigo-600/20 border-indigo-500/50 text-indigo-300'
                : 'bg-surface-850 border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            <PanelRight className="w-3.5 h-3.5" />
            Inspector
          </button>
        </div>
      </div>

      {/* Mid-drag crash recovery banner */}
      {dragGhost?.active && (
        <div
          data-testid="drag-ghost-recovered-banner"
          className="mx-4 mt-3 px-3 py-2 rounded-xl border border-cyan-500/50 bg-cyan-950/30 flex items-center justify-between text-xs text-cyan-200 shrink-0"
        >
          <div className="flex items-center gap-2">
            <Move className="w-4 h-4 text-cyan-400 animate-pulse" />
            <span>
              In-progress drag recovered for <strong>{dragGhost.widgetId}</strong> at grid (x:{dragGhost.x}, y:
              {dragGhost.y})
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              data-testid="commit-drag-ghost-btn"
              onClick={() => {
                void emitBatchOps([
                  {
                    path: `widgets.${dragGhost.widgetId}.layout`,
                    type: 'move',
                    value: { x: dragGhost.x, y: dragGhost.y, w: dragGhost.w, h: dragGhost.h },
                  },
                  { path: 'selection.dragGhost', type: 'set', value: null },
                ]);
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-semibold"
            >
              <Check className="w-3 h-3" />
              Drop Here
            </button>
            <button
              onClick={() => void setDragGhost(null)}
              className="flex items-center gap-1 px-2 py-1 rounded bg-surface-800 text-slate-300"
            >
              <X className="w-3 h-3" />
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Scrollable Grid Canvas */}
      <div
        ref={scrollContainerRef}
        data-testid="designer-scroll-container"
        onScroll={handleCanvasScroll}
        className="flex-1 overflow-auto p-4 relative"
      >
        <div
          ref={gridWrapperRef}
          style={{
            transform: `scale(${workingState.ui.zoomLevel || 1})`,
            transformOrigin: 'top left',
            minHeight: '950px',
          }}
        >
          <GridLayout
            className="layout"
            layout={layout}
            cols={12}
            rowHeight={56}
            width={canvasWidth}
            isDraggable={canEdit}
            isResizable={canEdit}
            draggableHandle=".widget-drag-handle"
            onDragStart={(_layout, _oldItem, newItem) => {
              void setDragGhost({
                widgetId: newItem.i,
                x: newItem.x,
                y: newItem.y,
                w: newItem.w,
                h: newItem.h,
                active: true,
              });
            }}
            onDrag={(_layout, _oldItem, newItem) => {
              const now = Date.now();
              if (now - lastDragEmitRef.current > 60) {
                lastDragEmitRef.current = now;
                void setDragGhost({
                  widgetId: newItem.i,
                  x: newItem.x,
                  y: newItem.y,
                  w: newItem.w,
                  h: newItem.h,
                  active: true,
                });
              }
            }}
            onDragStop={(nextLayout) => {
              void setDragGhost(null);
              handleLayoutCommit(nextLayout);
            }}
            onResizeStop={(nextLayout) => {
              handleLayoutCommit(nextLayout);
            }}
          >
            {activeWidgets.map((w) => {
              const isSelected = selectedIds.includes(w.id);
              const isGhostTarget = dragGhost?.active && dragGhost.widgetId === w.id;
              return (
                <div
                  key={w.id}
                  data-testid={`widget-card-${w.id}`}
                  onClick={() => {
                    if (!isSelected) {
                      void emitOp('selection.selectedWidgetIds', 'set', [w.id]);
                    }
                  }}
                  className={`rounded-xl border bg-surface-900/95 p-3.5 flex flex-col transition-shadow cursor-pointer ${
                    isSelected
                      ? `border-indigo-500 ring-2 ring-indigo-500/30 shadow-lg shadow-indigo-950/40 ${
                          isResumedRecently ? 'animate-pulse-glow' : ''
                        }`
                      : 'border-slate-800 hover:border-slate-700'
                  } ${isGhostTarget ? 'ring-2 ring-cyan-400 border-cyan-400' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2 mb-2 shrink-0">
                    <div className="min-w-0">
                      <div
                        data-testid={`widget-title-${w.id}`}
                        className="text-sm font-semibold text-slate-100 truncate"
                      >
                        {w.title}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">{w.subtitle}</div>
                    </div>
                    {canEdit && (
                      <div
                        className="widget-drag-handle p-1 rounded hover:bg-surface-800 text-slate-500 hover:text-slate-200 cursor-grab active:cursor-grabbing"
                        title="Drag widget"
                      >
                        <Move className="w-3.5 h-3.5" />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-h-0">{renderWidgetBody(w)}</div>
                </div>
              );
            })}
          </GridLayout>
        </div>
      </div>
    </div>
  );
};
