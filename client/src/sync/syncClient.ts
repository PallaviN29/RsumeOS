import { summarizeWorkingState, type Operation, type WorkingState, type WSServerMessage } from '@resumeos/shared';
import type { StoredSession } from '../db/idb';

export type ConnectionState = 'online' | 'offline' | 'syncing';

export interface SyncCallbacks {
  getSession: () => StoredSession | null;
  getWorkingState: () => WorkingState;
  getOutbox: () => Promise<Operation[]>;
  isSimulatedOffline: () => boolean;
  onStatusChange: (status: ConnectionState) => void;
  onServerMessage: (msg: WSServerMessage) => void;
  onLatency: (ms: number) => void;
  onSnapshotSavedAt: (ts: number) => void;
}

export class SyncClient {
  private ws: WebSocket | null = null;
  private callbacks: SyncCallbacks;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private snapshotTimer: number | null = null;
  private backoffMs = 500;
  private destroyed = false;
  private lastPongAt = Date.now();
  private flushing = false;

  constructor(callbacks: SyncCallbacks) {
    this.callbacks = callbacks;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleBrowserOnline);
      window.addEventListener('offline', this.handleBrowserOffline);
      document.addEventListener('visibilitychange', this.handleVisibility);
      window.addEventListener('pagehide', this.handleUnload);
      window.addEventListener('beforeunload', this.handleUnload);
    }
  }

  private handleBrowserOnline = () => {
    if (!this.callbacks.isSimulatedOffline()) {
      this.connect();
    }
  };

  private handleBrowserOffline = () => {
    this.disconnectSocket();
    this.callbacks.onStatusChange('offline');
  };

  private handleVisibility = () => {
    if (document.visibilityState === 'hidden') {
      this.sendBeaconSnapshot();
    }
  };

  private handleUnload = () => {
    this.sendBeaconSnapshot();
  };

  public canGoOnline(): boolean {
    const browserOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    return browserOnline && !this.callbacks.isSimulatedOffline() && Boolean(this.callbacks.getSession());
  }

  public connect(): void {
    if (this.destroyed) return;
    if (!this.canGoOnline()) {
      this.disconnectSocket();
      this.callbacks.onStatusChange('offline');
      return;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const session = this.callbacks.getSession();
    if (!session) return;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    this.callbacks.onStatusChange('syncing');

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        if (this.callbacks.isSimulatedOffline() || this.ws !== ws) {
          ws.close();
          return;
        }
        this.backoffMs = 500;
        this.lastPongAt = Date.now();
        const st = this.callbacks.getWorkingState();
        ws.send(
          JSON.stringify({
            type: 'hello',
            token: session.token,
            deviceId: session.deviceId,
            deviceName: session.deviceName,
            dashboardId: st.dashboardId,
            lastSeq: st._meta.lastServerSeq || 0,
          })
        );
        this.startHeartbeat();
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as WSServerMessage;
          if (msg.type === 'pong') {
            this.lastPongAt = Date.now();
            this.callbacks.onLatency(Math.max(1, Date.now() - msg.sentAt));
          }
          this.callbacks.onServerMessage(msg);
          if (msg.type === 'hello_ack') {
            this.callbacks.onStatusChange('online');
            void this.flushOutbox();
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        this.stopHeartbeat();
        if (this.ws === ws) {
          this.ws = null;
        }
        if (!this.canGoOnline()) {
          this.callbacks.onStatusChange('offline');
          return;
        }
        this.callbacks.onStatusChange('offline');
        this.scheduleReconnect();
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      this.callbacks.onStatusChange('offline');
      this.scheduleReconnect();
    }
  }

  public disconnectSocket(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopHeartbeat();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed || !this.canGoOnline()) return;
    if (this.reconnectTimer !== null) return;
    const delay = this.backoffMs;
    this.backoffMs = Math.min(8000, this.backoffMs * 2);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      if (Date.now() - this.lastPongAt > 25000) {
        this.ws.close();
        return;
      }
      this.ws.send(JSON.stringify({ type: 'ping', sentAt: Date.now() }));
    }, 8000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  public async flushOutbox(): Promise<void> {
    if (this.flushing) return;
    if (!this.canGoOnline() || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    const ops = await this.callbacks.getOutbox();
    if (ops.length === 0) {
      this.callbacks.onStatusChange('online');
      return;
    }

    this.flushing = true;
    this.callbacks.onStatusChange('syncing');
    try {
      const st = this.callbacks.getWorkingState();
      this.ws.send(
        JSON.stringify({
          type: 'push_ops',
          dashboardId: st.dashboardId,
          ops,
        })
      );
    } finally {
      this.flushing = false;
    }
  }

  public scheduleSnapshot(): void {
    if (this.snapshotTimer !== null) {
      window.clearTimeout(this.snapshotTimer);
    }
    this.snapshotTimer = window.setTimeout(() => {
      this.snapshotTimer = null;
      void this.pushSnapshotNow();
    }, 1000);
  }

  public async pushSnapshotNow(): Promise<void> {
    if (!this.canGoOnline()) return;
    const session = this.callbacks.getSession();
    if (!session) return;
    const state = this.callbacks.getWorkingState();
    try {
      const res = await fetch('/api/snapshots', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          dashboardId: state.dashboardId,
          deviceId: session.deviceId,
          deviceName: session.deviceName,
          state,
          summary: summarizeWorkingState(state),
          serverSeq: state._meta.lastServerSeq,
        }),
      });
      if (res.ok) {
        this.callbacks.onSnapshotSavedAt(Date.now());
      }
    } catch {
      // ignore network failures while offline
    }
  }

  public sendBeaconSnapshot(): void {
    if (!this.canGoOnline()) return;
    const session = this.callbacks.getSession();
    if (!session || typeof navigator === 'undefined' || !navigator.sendBeacon) return;
    const state = this.callbacks.getWorkingState();
    const payload = JSON.stringify({
      token: session.token,
      dashboardId: state.dashboardId,
      deviceId: session.deviceId,
      deviceName: session.deviceName,
      state,
      summary: summarizeWorkingState(state),
      serverSeq: state._meta.lastServerSeq,
    });
    const blob = new Blob([payload], { type: 'text/plain;charset=UTF-8' });
    navigator.sendBeacon('/api/snapshots/beacon', blob);
  }

  public destroy(): void {
    this.destroyed = true;
    this.disconnectSocket();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleBrowserOnline);
      window.removeEventListener('offline', this.handleBrowserOffline);
      document.removeEventListener('visibilitychange', this.handleVisibility);
      window.removeEventListener('pagehide', this.handleUnload);
      window.removeEventListener('beforeunload', this.handleUnload);
    }
  }
}
