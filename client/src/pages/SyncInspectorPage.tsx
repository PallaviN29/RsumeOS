import React, { useEffect } from 'react';
import { Activity, Clock, Cpu, Database, Layers, RefreshCw, ShieldAlert } from 'lucide-react';
import { formatHLC } from '@resumeos/shared';
import { useStore } from '../store/useStore';

export const SyncInspectorPage: React.FC = () => {
  const outbox = useStore((s) => s.outbox);
  const serverOps = useStore((s) => s.serverOps);
  const serverSeq = useStore((s) => s.serverSeq);
  const hlc = useStore((s) => s.hlc);
  const serverHlc = useStore((s) => s.serverHlc);
  const lastSyncLatencyMs = useStore((s) => s.lastSyncLatencyMs);
  const conflictsResolvedCount = useStore((s) => s.conflictsResolvedCount);
  const openConflicts = useStore((s) => s.openConflicts);
  const quarantinedOps = useStore((s) => s.quarantinedOps);
  const opTimestamps = useStore((s) => s.opTimestamps);
  const fetchInspectorData = useStore((s) => s.fetchInspectorData);

  useEffect(() => {
    void fetchInspectorData();
    const t = window.setInterval(() => {
      void fetchInspectorData();
    }, 3000);
    return () => window.clearInterval(t);
  }, []);

  const now = Date.now();
  const recentOps = opTimestamps.filter((ts) => now - ts <= 5000).length;
  const opsPerSec = (recentOps / 5).toFixed(1);

  return (
    <div className="flex-1 overflow-y-auto p-6 max-w-6xl mx-auto w-full space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-white">Sync Inspector</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Live telemetry of IndexedDB outbox, Hybrid Logical Clocks, server sequence, and conflict metrics.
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

      {/* Metrics Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {[
          { label: 'Outbox Queue', value: String(outbox.length), icon: Layers, testId: 'inspector-outbox-count' },
          { label: 'Server Seq', value: `#${serverSeq}`, icon: Database, testId: 'inspector-server-seq' },
          {
            label: 'Sync Latency',
            value: lastSyncLatencyMs !== null ? `${lastSyncLatencyMs} ms` : '—',
            icon: Activity,
            testId: 'inspector-latency',
          },
          { label: 'Ops / sec (5s)', value: opsPerSec, icon: Cpu, testId: 'inspector-ops-sec' },
          {
            label: 'Conflicts Resolved',
            value: `${conflictsResolvedCount} (${openConflicts.length} open)`,
            icon: ShieldAlert,
            testId: 'inspector-conflicts-count',
          },
          {
            label: 'Quarantined',
            value: String(quarantinedOps.length),
            icon: Clock,
            testId: 'inspector-quarantined-count',
          },
        ].map((m) => {
          const Icon = m.icon;
          return (
            <div key={m.label} className="rounded-xl border border-slate-800 bg-surface-900 p-3.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                <span>{m.label}</span>
                <Icon className="w-3.5 h-3.5 text-indigo-400" />
              </div>
              <div data-testid={m.testId} className="text-lg font-bold text-white font-mono">
                {m.value}
              </div>
            </div>
          );
        })}
      </div>

      {/* HLC Clocks */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-800 bg-surface-900 p-4">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
            Local Hybrid Logical Clock
          </div>
          <div data-testid="inspector-local-hlc" className="text-sm font-mono text-cyan-300">
            {formatHLC(hlc)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-surface-900 p-4">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
            Server Hybrid Logical Clock
          </div>
          <div className="text-sm font-mono text-emerald-300">
            {serverHlc ? formatHLC(serverHlc) : 'Waiting for sync...'}
          </div>
        </div>
      </div>

      {/* Outbox Table */}
      <div className="rounded-xl border border-slate-800 bg-surface-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 text-xs font-semibold uppercase tracking-wider text-slate-300">
          IndexedDB Outbox ({outbox.length} pending)
        </div>
        {outbox.length === 0 ? (
          <div className="p-4 text-xs text-slate-500">Outbox is empty — all local ops are synced.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-950 text-slate-400">
                <tr>
                  <th className="px-3 py-2">Path</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Base Seq</th>
                  <th className="px-3 py-2">HLC</th>
                  <th className="px-3 py-2">Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {outbox.map((op) => (
                  <tr key={op.id} className="text-slate-200">
                    <td className="px-3 py-2 font-mono text-amber-300">{op.path}</td>
                    <td className="px-3 py-2">{op.type}</td>
                    <td className="px-3 py-2 font-mono">#{op.baseVersion}</td>
                    <td className="px-3 py-2 font-mono text-cyan-300">{formatHLC(op.hlcTimestamp)}</td>
                    <td className="px-3 py-2 truncate max-w-xs font-mono text-slate-400">
                      {JSON.stringify(op.value)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Committed Server Op Log */}
      <div className="rounded-xl border border-slate-800 bg-surface-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 text-xs font-semibold uppercase tracking-wider text-slate-300">
          Committed Operation Log (Latest {Math.min(40, serverOps.length)} of {serverOps.length})
        </div>
        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-950 text-slate-400 sticky top-0">
              <tr>
                <th className="px-3 py-2">Seq</th>
                <th className="px-3 py-2">Device</th>
                <th className="px-3 py-2">Path</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">HLC</th>
                <th className="px-3 py-2">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {[...serverOps]
                .reverse()
                .slice(0, 40)
                .map((op) => (
                  <tr key={op.id} className="text-slate-300">
                    <td className="px-3 py-2 font-mono text-emerald-400">#{op.serverSeq}</td>
                    <td className="px-3 py-2">{op.deviceName || op.deviceId}</td>
                    <td className="px-3 py-2 font-mono text-indigo-300">{op.path}</td>
                    <td className="px-3 py-2">{op.type}</td>
                    <td className="px-3 py-2 font-mono text-slate-400">{formatHLC(op.hlcTimestamp)}</td>
                    <td className="px-3 py-2 truncate max-w-xs font-mono text-slate-400">
                      {JSON.stringify(op.value)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
