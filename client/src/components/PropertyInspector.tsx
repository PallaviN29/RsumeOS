import React, { useEffect, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Database, Lock, Send, Sliders, Trash2, UserPlus, X } from 'lucide-react';
import type { ResumableAction, Role } from '@resumeos/shared';
import { useStore } from '../store/useStore';

export const PropertyInspector: React.FC = () => {
  const workingState = useStore((s) => s.workingState);
  const users = useStore((s) => s.users);
  const emitOp = useStore((s) => s.emitOp);
  const emitBatchOps = useStore((s) => s.emitBatchOps);
  const changeUserRole = useStore((s) => s.changeUserRole);
  const queuePendingAction = useStore((s) => s.queuePendingAction);

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      const offset = detail?.inspector;
      if (scrollRef.current && offset) {
        scrollRef.current.scrollTo({ left: offset.x || 0, top: offset.y || 0, behavior: 'smooth' });
      }
    };
    window.addEventListener('resumeos:restore-scroll', handler);
    return () => window.removeEventListener('resumeos:restore-scroll', handler);
  }, []);

  if (!workingState.ui.openPanels.inspector) return null;

  const activeTab = workingState.ui.openPanels.activeInspectorTab || 'properties';
  const selectedId = workingState.selection.selectedWidgetIds[0];
  const selectedWidget = selectedId ? workingState.widgets[selectedId] : undefined;
  const canEdit = workingState.permissions.flags.canEditLayout;

  const handleScroll = () => {
    if (!scrollRef.current) return;
    void emitOp('ui.scrollOffsets.inspector', 'set', {
      x: scrollRef.current.scrollLeft,
      y: scrollRef.current.scrollTop,
    });
  };

  const commitDashboardTitle = () => {
    const draft = workingState.drafts.dashboardTitleDraft;
    if (!draft.trim()) return;
    void emitOp('dashboardMeta.title', 'set', draft.trim());
  };

  const handleQueueInvite = () => {
    const invite = workingState.drafts.inviteFormDraft;
    if (!invite.email.trim()) return;
    const now = Date.now();
    const action: ResumableAction = {
      id: `inv-${uuidv4().slice(0, 8)}`,
      type: 'invite_collaborator',
      label: `Invite ${invite.email} (${invite.role})`,
      status: 'pending',
      payload: { ...invite },
      createdAt: now,
      updatedAt: now,
      timeline: [{ at: now, message: 'Invite action queued', status: 'pending' }],
    };
    void queuePendingAction(action);
  };

  return (
    <aside
      data-testid="property-inspector"
      className="w-80 border-l border-slate-800 bg-surface-900/95 flex flex-col shrink-0 h-full"
    >
      {/* Header + Tabs */}
      <div className="p-3 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-1 bg-surface-950 p-1 rounded-lg border border-slate-800">
          {[
            { id: 'properties' as const, label: 'Properties', icon: Sliders },
            { id: 'data' as const, label: 'Data & Drafts', icon: Database },
            { id: 'permissions' as const, label: 'Access', icon: Lock },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                data-testid={`inspector-tab-${tab.id}`}
                onClick={() => void emitOp('ui.openPanels.activeInspectorTab', 'set', tab.id)}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition ${
                  active ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3 h-3" />
                {tab.label}
              </button>
            );
          })}
        </div>
        <button
          onClick={() => void emitOp('ui.openPanels.inspector', 'set', false)}
          className="text-slate-400 hover:text-white p-1"
          title="Close Inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        {activeTab === 'properties' && (
          <>
            {/* Dashboard Meta & Unsaved Title Draft */}
            <div className="rounded-xl border border-slate-800 bg-surface-850 p-3 space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Dashboard Title (Unsaved Draft)
              </div>
              <input
                data-testid="dashboard-title-draft-input"
                type="text"
                disabled={!canEdit}
                value={workingState.drafts.dashboardTitleDraft}
                onChange={(e) => void emitOp('drafts.dashboardTitleDraft', 'set', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-surface-950 border border-slate-700 text-slate-100 outline-none focus:border-indigo-500 disabled:opacity-50"
              />
              {workingState.drafts.dashboardTitleDraft !== workingState.dashboardMeta.title && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-amber-300">Uncommitted draft</span>
                  <button
                    data-testid="commit-dashboard-title-btn"
                    onClick={commitDashboardTitle}
                    className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-medium"
                  >
                    Commit Title
                  </button>
                </div>
              )}
            </div>

            {/* Selected Widget Inspector */}
            {selectedWidget && !selectedWidget.deleted ? (
              <div className="rounded-xl border border-indigo-500/30 bg-surface-850 p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                    Selected Widget · {selectedWidget.type.toUpperCase()}
                  </span>
                  {workingState.permissions.flags.canDelete && (
                    <button
                      data-testid="delete-widget-btn"
                      onClick={() => void emitOp(`widgets.${selectedWidget.id}`, 'delete', true)}
                      className="text-rose-400 hover:text-rose-300 p-1"
                      title="Delete widget"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Widget Title</label>
                  <input
                    data-testid="widget-title-input"
                    type="text"
                    disabled={!canEdit}
                    value={selectedWidget.title}
                    onChange={(e) =>
                      void emitOp(`widgets.${selectedWidget.id}.title`, 'set', e.target.value)
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-surface-950 border border-slate-700 text-slate-100 outline-none focus:border-indigo-500 disabled:opacity-50"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Subtitle</label>
                  <input
                    data-testid="widget-subtitle-input"
                    type="text"
                    disabled={!canEdit}
                    value={selectedWidget.subtitle}
                    onChange={(e) =>
                      void emitOp(`widgets.${selectedWidget.id}.subtitle`, 'set', e.target.value)
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-surface-950 border border-slate-700 text-slate-100 outline-none focus:border-indigo-500 disabled:opacity-50"
                  />
                </div>

                {selectedWidget.type === 'note' && (
                  <div>
                    <label className="block text-slate-400 mb-1">Note Content</label>
                    <textarea
                      rows={4}
                      disabled={!canEdit}
                      value={selectedWidget.noteContent || ''}
                      onChange={(e) =>
                        void emitOp(`widgets.${selectedWidget.id}.noteContent`, 'set', e.target.value)
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-surface-950 border border-slate-700 text-slate-100 outline-none focus:border-indigo-500 disabled:opacity-50"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-slate-400 mb-1">Accent Color</label>
                  <div className="flex items-center gap-2">
                    {['#6366f1', '#06b6d4', '#10b981', '#f59e0b', '#ec4899'].map((col) => (
                      <button
                        key={col}
                        disabled={!canEdit}
                        onClick={() => void emitOp(`widgets.${selectedWidget.id}.accentColor`, 'set', col)}
                        className={`w-6 h-6 rounded-full border-2 transition ${
                          selectedWidget.accentColor === col ? 'border-white scale-110' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: col }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-800 p-4 text-center text-slate-400">
                Select any widget on the canvas to inspect or edit its properties.
              </div>
            )}

            {/* Review Notes Draft */}
            <div className="rounded-xl border border-slate-800 bg-surface-850 p-3 space-y-2">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Review Sign-off Notes (Draft)
              </label>
              <textarea
                data-testid="review-notes-draft"
                rows={3}
                placeholder="Add reviewer notes (persisted live across devices)..."
                value={workingState.drafts.reviewNotesDraft}
                onChange={(e) => void emitOp('drafts.reviewNotesDraft', 'set', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-surface-950 border border-slate-700 text-slate-100 outline-none focus:border-indigo-500"
              />
            </div>
          </>
        )}

        {activeTab === 'data' && (
          <>
            <div className="rounded-xl border border-slate-800 bg-surface-850 p-3 space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Data Connection & Filter Drafts
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Warehouse Source</label>
                <select
                  disabled={!canEdit}
                  value={workingState.dashboardMeta.dataSource}
                  onChange={(e) => void emitOp('dashboardMeta.dataSource', 'set', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-surface-950 border border-slate-700 text-slate-100"
                >
                  <option value="Snowflake Prod Warehouse">Snowflake Prod Warehouse</option>
                  <option value="BigQuery Revenue Mart">BigQuery Revenue Mart</option>
                  <option value="Postgres Read Replica">Postgres Read Replica</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Refresh Cadence</label>
                <select
                  disabled={!canEdit}
                  value={workingState.dashboardMeta.refreshInterval}
                  onChange={(e) => void emitOp('dashboardMeta.refreshInterval', 'set', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-surface-950 border border-slate-700 text-slate-100"
                >
                  <option value="5m">Every 5 minutes</option>
                  <option value="15m">Every 15 minutes</option>
                  <option value="1h">Hourly</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Region Filter Draft</label>
                <select
                  value={workingState.drafts.filterDraft.region}
                  onChange={(e) => void emitOp('drafts.filterDraft.region', 'set', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-surface-950 border border-slate-700 text-slate-100"
                >
                  <option value="All Regions">All Regions</option>
                  <option value="North America">North America</option>
                  <option value="EMEA">EMEA</option>
                  <option value="APAC">APAC</option>
                </select>
              </div>
            </div>

            {/* Half-filled Invite Collaborator Form Draft */}
            <div className="rounded-xl border border-slate-800 bg-surface-850 p-3 space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                <UserPlus className="w-3.5 h-3.5" />
                Invite Collaborator (Resumable Draft)
              </div>
              <input
                data-testid="invite-email-draft"
                type="email"
                placeholder="teammate@company.com"
                value={workingState.drafts.inviteFormDraft.email}
                onChange={(e) => void emitOp('drafts.inviteFormDraft.email', 'set', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-surface-950 border border-slate-700 text-slate-100 outline-none focus:border-cyan-500"
              />
              <select
                value={workingState.drafts.inviteFormDraft.role}
                onChange={(e) => void emitOp('drafts.inviteFormDraft.role', 'set', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-surface-950 border border-slate-700 text-slate-100"
              >
                <option value="editor">Editor</option>
                <option value="viewer">Viewer</option>
              </select>
              <textarea
                rows={2}
                placeholder="Optional note..."
                value={workingState.drafts.inviteFormDraft.message}
                onChange={(e) => void emitOp('drafts.inviteFormDraft.message', 'set', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-surface-950 border border-slate-700 text-slate-100"
              />
              <button
                onClick={handleQueueInvite}
                disabled={!workingState.drafts.inviteFormDraft.email.trim()}
                className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white font-semibold"
              >
                <Send className="w-3.5 h-3.5" />
                Send / Queue Invite
              </button>
            </div>
          </>
        )}

        {activeTab === 'permissions' && (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-800 bg-surface-850 p-3 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Your Active Permissions
              </div>
              <div className="text-sm font-bold text-indigo-300 capitalize">
                Role: {workingState.permissions.role}
              </div>
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                {Object.entries(workingState.permissions.flags).map(([flag, allowed]) => (
                  <div
                    key={flag}
                    className={`px-2 py-1 rounded text-[11px] border ${
                      allowed
                        ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-300'
                        : 'border-slate-800 bg-surface-950 text-slate-500'
                    }`}
                  >
                    {allowed ? '✓' : '✕'} {flag.replace('can', '')}
                  </div>
                ))}
              </div>
            </div>

            {/* Demo Role Controls (simulate permission downgrade while another device is offline) */}
            <div className="rounded-xl border border-amber-500/30 bg-amber-950/10 p-3 space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                Workspace Role Controls (Demo)
              </div>
              <p className="text-[11px] text-slate-400">
                Downgrade a collaborator while they are offline to test Permission Quarantine on reconnect.
              </p>
              <div className="space-y-2">
                {users.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-2 bg-surface-900 p-2 rounded-lg border border-slate-800"
                  >
                    <div>
                      <div className="font-medium text-slate-200">{u.name}</div>
                      <div className="text-[10px] text-slate-400">{u.title}</div>
                    </div>
                    <select
                      data-testid={`role-select-${u.id}`}
                      value={u.role}
                      onChange={(e) => void changeUserRole(u.id, e.target.value as Role)}
                      className="px-2 py-1 rounded bg-surface-950 border border-slate-700 text-slate-100 text-[11px]"
                    >
                      <option value="owner">owner</option>
                      <option value="editor">editor</option>
                      <option value="viewer">viewer</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Quick Commit / Discard */}
      {Object.keys(workingState.drafts.widgetEdits || {}).length > 0 && (
        <div className="p-3 border-t border-slate-800 bg-surface-950 flex items-center justify-between text-xs">
          <span className="text-amber-300">Draft edits saved</span>
          <button
            onClick={() => void emitBatchOps([{ path: 'drafts.widgetEdits', type: 'set', value: {} }])}
            className="text-slate-400 hover:text-white underline"
          >
            Clear draft markers
          </button>
        </div>
      )}
    </aside>
  );
};
