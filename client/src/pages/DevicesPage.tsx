import React, { useEffect, useState } from 'react';
import { ArrowRightCircle, Laptop, RefreshCw } from 'lucide-react';
import { useStore } from '../store/useStore';

export const DevicesPage: React.FC = () => {
  const session = useStore((s) => s.session);
  const devices = useStore((s) => s.devices);
  const workingState = useStore((s) => s.workingState);
  const fetchInspectorData = useStore((s) => s.fetchInspectorData);
  const continueFromSnapshot = useStore((s) => s.continueFromSnapshot);
  const emitOp = useStore((s) => s.emitOp);

  const [loadingId, setLoadingId] = useState<string | null>(null);

  useEffect(() => {
    void fetchInspectorData();
  }, []);

  const handleContinueDevice = async (deviceId: string) => {
    if (!session) return;
    setLoadingId(deviceId);
    try {
      const res = await fetch(
        `/api/resume?dashboardId=${workingState.dashboardId}&deviceId=${encodeURIComponent(deviceId)}`,
        { headers: { Authorization: `Bearer ${session.token}` } }
      );
      if (res.ok) {
        const data = await res.json();
        if (data.snapshot) {
          await continueFromSnapshot({
            ...data.snapshot,
            state: data.currentState || data.snapshot.state,
          });
          await emitOp('navigation.route', 'set', '/designer');
        }
      }
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 max-w-5xl mx-auto w-full">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-lg font-bold text-white">Devices & Active Sessions</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Every device continuously snapshots its complete WorkingState. Pick any device session to continue on this screen.
          </p>
        </div>
        <button
          onClick={() => void fetchInspectorData()}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-850 border border-slate-700 text-xs text-slate-200 hover:border-slate-500"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {devices.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">
          No devices recorded yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {devices.map((d) => {
            const isCurrent = d.deviceId === session?.deviceId;
            return (
              <div
                key={d.deviceId}
                data-testid={`device-card-${d.deviceId}`}
                className={`rounded-xl border p-4 bg-surface-900/90 flex flex-col justify-between gap-4 ${
                  isCurrent ? 'border-indigo-500/60 ring-1 ring-indigo-500/30' : 'border-slate-800'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-lg bg-surface-800 border border-slate-700 flex items-center justify-center text-cyan-400">
                        <Laptop className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-white flex items-center gap-2">
                          {d.deviceName}
                          {isCurrent && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                              This Device
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {d.userName} · seq #{d.lastServerSeq}
                        </div>
                      </div>
                    </div>

                    <div
                      className={`flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-full border ${
                        d.online
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-slate-800 border-slate-700 text-slate-400'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${d.online ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                      {d.online ? 'Online' : 'Offline'}
                    </div>
                  </div>

                  <div className="mt-3 p-2.5 rounded-lg bg-surface-950/70 border border-slate-800/80 text-xs text-slate-300">
                    {d.lastSnapshotSummary || 'Active session'}
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-slate-800/70">
                  <span>Last active: {new Date(d.lastActiveAt).toLocaleTimeString()}</span>
                  <button
                    data-testid={`continue-device-${d.deviceId}`}
                    disabled={loadingId === d.deviceId}
                    onClick={() => void handleContinueDevice(d.deviceId)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition"
                  >
                    <ArrowRightCircle className="w-3.5 h-3.5" />
                    {loadingId === d.deviceId ? 'Restoring...' : 'Continue on this device'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
