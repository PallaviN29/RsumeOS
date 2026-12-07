import React, { useEffect } from 'react';
import { Header } from './components/Header';
import { ResumeCard } from './components/ResumeCard';
import { ConflictModal } from './components/ConflictModal';
import { NeedsAttention } from './components/NeedsAttention';
import { LoginPage } from './pages/LoginPage';
import { WorkspacePage } from './pages/WorkspacePage';
import { DevicesPage } from './pages/DevicesPage';
import { SyncInspectorPage } from './pages/SyncInspectorPage';
import { ReplayPage } from './pages/ReplayPage';
import { TimelinePage } from './pages/TimelinePage';
import { DemoModePage } from './pages/DemoModePage';
import { useStore } from './store/useStore';

export const App: React.FC = () => {
  const initialized = useStore((s) => s.initialized);
  const session = useStore((s) => s.session);
  const workingState = useStore((s) => s.workingState);
  const toastMessage = useStore((s) => s.toastMessage);
  const init = useStore((s) => s.init);
  const clearToast = useStore((s) => s.clearToast);

  useEffect(() => {
    void init();
  }, [init]);

  // Listen to host commands when running inside Split-Screen Demo Mode iframes
  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      if (ev.data?.source !== 'resumeos-demo-host') return;
      const store = useStore.getState();
      if (ev.data.type === 'DEMO_LOGIN') {
        void store.loginDemo(ev.data.userId || 'alice', ev.data.deviceName || 'Device');
      } else if (ev.data.type === 'DEMO_LOGOUT') {
        void store.logout();
      } else if (ev.data.type === 'DEMO_SET_OFFLINE') {
        void store.setSimulatedOffline(Boolean(ev.data.offline));
      } else if (ev.data.type === 'DEMO_BATCH_OPS') {
        void store.emitBatchOps(ev.data.ops || []);
      } else if (ev.data.type === 'DEMO_ACCEPT_RESUME') {
        void store.acceptResume();
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  if (!initialized) {
    return (
      <div className="min-h-screen bg-surface-950 flex items-center justify-center text-sm text-slate-400">
        Hydrating StateSync engine from IndexedDB...
      </div>
    );
  }

  if (!session) {
    return <LoginPage />;
  }

  const route = workingState.navigation.route || '/designer';

  const renderPage = () => {
    switch (route) {
      case '/devices':
        return <DevicesPage />;
      case '/inspector':
        return <SyncInspectorPage />;
      case '/replay':
        return <ReplayPage />;
      case '/timeline':
        return <TimelinePage />;
      case '/demo':
        return <DemoModePage />;
      case '/designer':
      default:
        return <WorkspacePage />;
    }
  };

  return (
    <div className="h-screen flex flex-col bg-surface-950 text-slate-100 overflow-hidden">
      <Header />
      <ResumeCard />
      <NeedsAttention />
      {renderPage()}
      <ConflictModal />

      {toastMessage && (
        <div
          data-testid="toast-banner"
          onClick={clearToast}
          className={`fixed bottom-4 right-4 z-50 px-4 py-2.5 rounded-xl border text-xs font-medium shadow-2xl cursor-pointer transition ${
            toastMessage.tone === 'success'
              ? 'bg-emerald-950/95 border-emerald-500/50 text-emerald-200'
              : toastMessage.tone === 'warning'
              ? 'bg-amber-950/95 border-amber-500/50 text-amber-200'
              : toastMessage.tone === 'error'
              ? 'bg-rose-950/95 border-rose-500/50 text-rose-200'
              : 'bg-surface-900/95 border-indigo-500/50 text-indigo-200'
          }`}
        >
          {toastMessage.text}
        </div>
      )}
    </div>
  );
};

export default App;
