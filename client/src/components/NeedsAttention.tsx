import React from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { useStore } from '../store/useStore';

export const NeedsAttention: React.FC = () => {
  const quarantinedOps = useStore((s) => s.quarantinedOps);
  const dismissQuarantined = useStore((s) => s.dismissQuarantined);

  if (quarantinedOps.length === 0) return null;

  return (
    <div
      data-testid="needs-attention-banner"
      className="mx-4 mt-3 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3.5 shadow-lg"
    >
      <div className="flex items-center gap-2 text-rose-300 text-xs font-semibold uppercase tracking-wider mb-2">
        <ShieldAlert className="w-4 h-4" />
        Needs Attention — Permission Quarantine ({quarantinedOps.length})
      </div>
      <div className="space-y-2">
        {quarantinedOps.map((q) => (
          <div
            key={q.id}
            data-testid="quarantined-item"
            className="flex items-start justify-between gap-3 bg-surface-900/90 border border-rose-500/30 rounded-lg p-2.5 text-xs"
          >
            <div>
              <div className="font-medium text-slate-100">
                Blocked offline operation on <code className="text-rose-300">{q.operation.path}</code>
              </div>
              <div className="text-slate-400 mt-0.5">{q.reason}</div>
            </div>
            <button
              onClick={() => void dismissQuarantined(q.id)}
              className="p-1 text-slate-400 hover:text-white shrink-0"
              title="Acknowledge & dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
