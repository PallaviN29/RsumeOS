import React, { useEffect, useState } from 'react';
import { Laptop, ShieldCheck, Smartphone, Sparkles } from 'lucide-react';
import { DEMO_USERS, type DemoUser } from '@resumeos/shared';
import { useStore } from '../store/useStore';
import { getDeviceSlot } from '../db/idb';

export const LoginPage: React.FC = () => {
  const loginDemo = useStore((s) => s.loginDemo);
  const slot = getDeviceSlot();
  const defaultDeviceName =
    slot === 'tablet-b' ? 'Tablet B' : slot === 'laptop-a' ? 'Laptop A' : 'Laptop A';

  const [selectedUser, setSelectedUser] = useState<string>('alice');
  const [deviceName, setDeviceName] = useState<string>(defaultDeviceName);
  const [users, setUsers] = useState<DemoUser[]>(DEMO_USERS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/auth/users')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.users) setUsers(d.users);
      })
      .catch(() => {});
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await loginDemo(selectedUser, deviceName.trim() || 'Laptop A');
    } catch (err: any) {
      setError(err?.message || 'Unable to connect to ResumeOS server');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-950 flex items-center justify-center p-4">
      <div className="max-w-xl w-full rounded-2xl border border-slate-800 bg-surface-900/95 p-6 sm:p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
            <Sparkles className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">ResumeOS</h1>
            <p className="text-xs text-slate-400">
              StateSync Web · Websites That Resume Themselves Across Devices
            </p>
          </div>
        </div>

        <form onSubmit={handleLogin} className="space-y-5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
              1. Choose Demo Persona (No Password)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {users.map((u) => {
                const active = selectedUser === u.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    data-testid={`login-user-${u.id}`}
                    onClick={() => setSelectedUser(u.id)}
                    className={`p-3 rounded-xl border text-left transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-600/15 ring-2 ring-indigo-500/30'
                        : 'border-slate-800 bg-surface-850 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1.5">
                      <div
                        className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white"
                        style={{ backgroundColor: u.avatarColor }}
                      >
                        {u.name.slice(0, 1)}
                      </div>
                      <span className="text-xs font-semibold text-white">{u.name.split(' ')[0]}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">{u.title}</div>
                    <div className="mt-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-950 text-[10px] font-semibold uppercase text-indigo-300 border border-slate-800">
                      <ShieldCheck className="w-3 h-3" />
                      {u.role}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
              2. Device Identity
            </label>
            <div className="flex gap-2 mb-2">
              {[
                { label: 'Laptop A', icon: Laptop },
                { label: 'Tablet B', icon: Smartphone },
              ].map((preset) => {
                const Icon = preset.icon;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    data-testid={`preset-device-${preset.label.toLowerCase().replace(' ', '-')}`}
                    onClick={() => setDeviceName(preset.label)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition ${
                      deviceName === preset.label
                        ? 'border-cyan-500 bg-cyan-500/15 text-cyan-200'
                        : 'border-slate-800 bg-surface-850 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <input
              data-testid="device-name-input"
              type="text"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              placeholder="e.g. Laptop A or Tablet B"
              className="w-full px-3 py-2 rounded-xl bg-surface-950 border border-slate-700 text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            data-testid="login-submit-btn"
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm shadow-lg shadow-indigo-600/30 transition"
          >
            {loading ? 'Connecting & Hydrating State...' : 'Enter Workspace'}
          </button>
        </form>
      </div>
    </div>
  );
};
