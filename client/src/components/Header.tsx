import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Clock,
  Cpu,
  Edit3,
  Laptop,
  LayoutDashboard,
  LogOut,
  MonitorSmartphone,
  RotateCcw,
  SplitSquareHorizontal,
  Wifi,
  WifiOff,
  RefreshCw,
} from 'lucide-react';
import { useStore } from '../store/useStore';

const NAV_ITEMS = [
  { route: '/designer', label: 'Designer', icon: LayoutDashboard },
  { route: '/devices', label: 'Devices', icon: MonitorSmartphone },
  { route: '/inspector', label: 'Sync Inspector', icon: Cpu },
  { route: '/replay', label: 'Replay', icon: Clock },
  { route: '/timeline', label: 'Timeline', icon: Activity },
  { route: '/demo', label: 'Split-Screen Demo', icon: SplitSquareHorizontal },
];

export const Header: React.FC = () => {
  const session = useStore((s) => s.session);
  const workingState = useStore((s) => s.workingState);
  const connectionState = useStore((s) => s.connectionState);
  const simulatedOffline = useStore((s) => s.simulatedOffline);
  const outbox = useStore((s) => s.outbox);
  const openConflicts = useStore((s) => s.openConflicts);
  const quarantinedOps = useStore((s) => s.quarantinedOps);

  const emitOp = useStore((s) => s.emitOp);
  const setSimulatedOffline = useStore((s) => s.setSimulatedOffline);
  const updateDeviceName = useStore((s) => s.updateDeviceName);
  const logout = useStore((s) => s.logout);
  const resetDemo = useStore((s) => s.resetDemo);

  const [editingDevice, setEditingDevice] = useState(false);
  const [deviceDraft, setDeviceDraft] = useState(session?.deviceName || '');

  const currentRoute = workingState.navigation.route || '/designer';

  const navigate = (route: string) => {
    const prev = workingState.navigation.backStack || [];
    void emitOp('navigation', 'set', {
      route,
      queryParams: workingState.navigation.queryParams || {},
      backStack: [...prev.slice(-9), route],
    });
  };

  const hasConflicts = openConflicts.length > 0;
  const statusColor = hasConflicts
    ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
    : connectionState === 'online'
    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
    : connectionState === 'syncing'
    ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
    : 'bg-rose-500/15 text-rose-300 border-rose-500/40';

  const statusLabel = hasConflicts
    ? `Conflicts (${openConflicts.length})`
    : connectionState === 'online'
    ? 'Online'
    : connectionState === 'syncing'
    ? 'Syncing...'
    : 'Offline';

  return (
    <header className="h-14 border-b border-slate-800/90 bg-surface-900/95 backdrop-blur px-3 lg:px-4 flex items-center justify-between gap-2 shrink-0 z-30">
      {/* Left: Brand & Nav */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400 font-bold text-sm">
            R
          </div>
          <div className="hidden sm:block">
            <div className="text-sm font-semibold tracking-tight text-slate-100 leading-none">
              ResumeOS
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[140px]">
              {workingState.dashboardMeta.title}
            </div>
          </div>
        </div>

        <nav className="flex items-center gap-1 overflow-x-auto no-scrollbar ml-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = currentRoute === item.route;
            return (
              <button
                key={item.route}
                data-testid={`nav-${item.route.replace('/', '')}`}
                onClick={() => navigate(item.route)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-surface-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden md:inline">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Right: Sync Status, Offline Toggle, Device, User */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Connectivity & Outbox Badge */}
        <div
          data-testid="connectivity-badge"
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium transition ${statusColor}`}
        >
          {hasConflicts ? (
            <AlertTriangle className="w-3.5 h-3.5" />
          ) : connectionState === 'online' ? (
            <Wifi className="w-3.5 h-3.5" />
          ) : connectionState === 'syncing' ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <WifiOff className="w-3.5 h-3.5" />
          )}
          <span>{statusLabel}</span>
          {outbox.length > 0 && (
            <span
              data-testid="outbox-count"
              className="ml-1 px-1.5 py-0.2 rounded-full bg-slate-950/60 text-[10px] font-semibold"
            >
              Outbox: {outbox.length}
            </span>
          )}
          {quarantinedOps.length > 0 && (
            <span className="ml-1 px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-semibold">
              ! {quarantinedOps.length}
            </span>
          )}
        </div>

        {/* Simulate Offline Toggle */}
        <button
          data-testid="simulate-offline-toggle"
          onClick={() => void setSimulatedOffline(!simulatedOffline)}
          title="Toggle Simulated Offline Mode"
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition ${
            simulatedOffline
              ? 'bg-rose-600/20 border-rose-500/50 text-rose-200'
              : 'bg-surface-800 border-slate-700 text-slate-300 hover:border-slate-500'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${simulatedOffline ? 'bg-rose-400' : 'bg-emerald-400'}`}
          />
          <span className="hidden lg:inline">
            {simulatedOffline ? 'Go Online' : 'Simulate Offline'}
          </span>
        </button>

        {/* Device Name Badge */}
        {session && (
          <div className="hidden sm:flex items-center gap-1 bg-surface-800 border border-slate-700/80 rounded-lg px-2 py-1 text-xs">
            <Laptop className="w-3.5 h-3.5 text-cyan-400" />
            {editingDevice ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (deviceDraft.trim()) {
                    void updateDeviceName(deviceDraft.trim());
                  }
                  setEditingDevice(false);
                }}
              >
                <input
                  autoFocus
                  value={deviceDraft}
                  onChange={(e) => setDeviceDraft(e.target.value)}
                  onBlur={() => setEditingDevice(false)}
                  className="bg-surface-950 text-slate-100 px-1.5 py-0.5 rounded w-24 text-xs outline-none border border-indigo-500"
                />
              </form>
            ) : (
              <button
                onClick={() => {
                  setDeviceDraft(session.deviceName);
                  setEditingDevice(true);
                }}
                className="flex items-center gap-1 text-slate-200 hover:text-white"
                title="Click to rename device"
              >
                <span data-testid="device-name-label">{session.deviceName}</span>
                <Edit3 className="w-3 h-3 text-slate-400" />
              </button>
            )}
          </div>
        )}

        {/* Reset Demo */}
        <button
          data-testid="reset-demo-btn"
          onClick={() => void resetDemo()}
          title="Reset Demo Dataset"
          className="p-1.5 rounded-lg bg-surface-800 border border-slate-700/80 text-slate-300 hover:text-white hover:border-slate-500 transition"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        {/* User Badge & Logout */}
        {session && (
          <div className="flex items-center gap-1.5 pl-1 border-l border-slate-800">
            <div
              className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold text-white"
              style={{ backgroundColor: session.avatarColor }}
              title={`${session.userName} (${session.userRole})`}
            >
              {session.userName.slice(0, 1)}
            </div>
            <div className="hidden xl:block text-left leading-tight">
              <div className="text-[11px] font-medium text-slate-200">{session.userName}</div>
              <div className="text-[10px] text-indigo-300 uppercase tracking-wider">
                {workingState.permissions.role}
              </div>
            </div>
            <button
              data-testid="logout-btn"
              onClick={() => void logout()}
              title="Switch user / sign out"
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-surface-800 transition"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
