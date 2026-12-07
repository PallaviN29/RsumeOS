import React, { useEffect } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Laptop, RefreshCw, ShieldAlert } from 'lucide-react';
import { useStore } from '../store/useStore';

export const TimelinePage: React.FC = () => {
  const auditEvents = useStore((s) => s.auditEvents);
  const fetchInspectorData = useStore((s) => s.fetchInspectorData);

  useEffect(() => {
    void fetchInspectorData();
  }, []);

  const iconForAction = (action: string) => {
    if (action.includes('conflict')) return <AlertTriangle className="w-4 h-4 text-amber-400" />;
    if (action.includes('quarantined')) return <ShieldAlert className="w-4 h-4 text-rose-400" />;
    if (action.includes('published') || action.includes('resolved')) {
      return <CheckCircle2 className="w-4 h-4 text-emerald-400" />;
    }
    return <Activity className="w-4 h-4 text-indigo-400" />;
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 max-w-4xl mx-auto w-full space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-white">Activity Timeline</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Human-readable audit stream across devices, offline syncs, conflicts, and permissions.
          </p>
        </div>
        <button
          onClick={() => void fetchInspectorData()}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-850 border border-slate-700 text-xs text-slate-200"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      <div className="space-y-2.5">
        {auditEvents.map((ev) => (
          <div
            key={ev.id}
            data-testid="audit-event-row"
            className="rounded-xl border border-slate-800 bg-surface-900/90 p-3.5 flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-surface-850 border border-slate-800 flex items-center justify-center shrink-0 mt-0.5">
                {iconForAction(ev.action)}
              </div>
              <div>
                <div className="text-xs font-medium text-slate-100">{ev.summary}</div>
                <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-400">
                  <span className="flex items-center gap-1">
                    <Laptop className="w-3 h-3 text-cyan-400" />
                    {ev.deviceName}
                  </span>
                  <span>·</span>
                  <span>{ev.userName}</span>
                  <span>·</span>
                  <span className="font-mono text-[10px] text-slate-500">{ev.action}</span>
                </div>
              </div>
            </div>
            <div className="text-[11px] text-slate-500 shrink-0 font-mono">
              {new Date(ev.createdAt).toLocaleTimeString()}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
