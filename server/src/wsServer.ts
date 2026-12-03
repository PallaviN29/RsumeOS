import { WebSocketServer, WebSocket } from 'ws';
import type { Server as HttpServer } from 'node:http';
import {
  DEFAULT_DASHBOARD_ID,
  getPermissionFlags,
  type WSClientMessage,
  type WSServerMessage,
} from '@resumeos/shared';
import { verifyToken } from './auth.js';
import {
  getConflicts,
  getLatestServerSeq,
  getOperations,
  getPermVersion,
  listDevices,
  upsertDevice,
} from './db.js';
import { getServerHlc, processIncomingOps } from './syncEngine.js';

interface ClientConn {
  ws: WebSocket;
  deviceId: string;
  deviceName: string;
  userId: string;
  dashboardId: string;
}

const clients = new Map<WebSocket, ClientConn>();

export function getOnlineDeviceIds(): Set<string> {
  const set = new Set<string>();
  for (const c of clients.values()) {
    set.add(c.deviceId);
  }
  return set;
}

export function broadcastToAll(msg: WSServerMessage, excludeDeviceId?: string): void {
  const raw = JSON.stringify(msg);
  for (const conn of clients.values()) {
    if (excludeDeviceId && conn.deviceId === excludeDeviceId) continue;
    if (conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.send(raw);
    }
  }
}

export function sendToUser(userId: string, msg: WSServerMessage): void {
  const raw = JSON.stringify(msg);
  for (const conn of clients.values()) {
    if (conn.userId === userId && conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.send(raw);
    }
  }
}

export function attachWebSocketServer(server: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.on('message', (data) => {
      let msg: WSClientMessage;
      try {
        msg = JSON.parse(data.toString()) as WSClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'ping') {
        const pong: WSServerMessage = {
          type: 'pong',
          sentAt: msg.sentAt,
          serverTime: Date.now(),
          serverHlc: getServerHlc(),
        };
        ws.send(JSON.stringify(pong));
        return;
      }

      if (msg.type === 'hello') {
        const verified = verifyToken(msg.token);
        if (!verified) {
          ws.close(4001, 'Unauthorized');
          return;
        }
        const { user } = verified;
        const dashboardId = msg.dashboardId || DEFAULT_DASHBOARD_ID;

        clients.set(ws, {
          ws,
          deviceId: msg.deviceId,
          deviceName: msg.deviceName,
          userId: user.id,
          dashboardId,
        });

        upsertDevice({
          deviceId: msg.deviceId,
          deviceName: msg.deviceName,
          userId: user.id,
          lastActiveAt: Date.now(),
          lastServerSeq: msg.lastSeq,
        });

        const missedOps = getOperations(dashboardId, msg.lastSeq || 0);
        const openConflicts = getConflicts(dashboardId).filter((c) => c.status === 'open');
        const devices = listDevices(getOnlineDeviceIds());

        const ack: WSServerMessage = {
          type: 'hello_ack',
          serverSeq: getLatestServerSeq(),
          serverHlc: getServerHlc(),
          missedOps,
          openConflicts,
          permissions: {
            role: user.role,
            flags: getPermissionFlags(user.role),
            permVersion: getPermVersion(),
          },
          devices,
        };
        ws.send(JSON.stringify(ack));

        broadcastToAll({ type: 'presence', devices }, msg.deviceId);
        return;
      }

      const conn = clients.get(ws);
      if (!conn) return;

      const userVerified = verifyTokenFromConn(conn.userId);
      if (!userVerified) return;

      if (msg.type === 'push_ops') {
        const res = processIncomingOps(
          msg.ops,
          userVerified,
          conn.deviceId,
          conn.deviceName,
          msg.dashboardId || conn.dashboardId
        );

        const ackMsg: WSServerMessage = {
          type: 'ack',
          opIds: res.acknowledgedIds,
          serverSeq: res.serverSeq,
          serverHlc: res.serverHlc,
          appliedOps: res.appliedOps,
          quarantined: res.quarantined,
          conflicts: res.conflicts,
          actionUpdates: res.actionUpdates,
        };
        ws.send(JSON.stringify(ackMsg));

        if (res.appliedOps.length > 0) {
          broadcastToAll(
            {
              type: 'broadcast_ops',
              ops: res.appliedOps,
              serverSeq: res.serverSeq,
              serverHlc: res.serverHlc,
            },
            conn.deviceId
          );
        }

        for (const conflict of res.conflicts) {
          ws.send(JSON.stringify({ type: 'conflict_detected', conflict } satisfies WSServerMessage));
        }
        return;
      }

      if (msg.type === 'presence') {
        upsertDevice({
          deviceId: conn.deviceId,
          deviceName: conn.deviceName,
          userId: conn.userId,
          lastActiveAt: Date.now(),
        });
        broadcastToAll({
          type: 'presence',
          devices: listDevices(getOnlineDeviceIds()),
        });
      }
    });

    ws.on('close', () => {
      const conn = clients.get(ws);
      clients.delete(ws);
      if (conn) {
        broadcastToAll({
          type: 'presence',
          devices: listDevices(getOnlineDeviceIds()),
        });
      }
    });
  });

  return wss;
}

import { getUserById } from './db.js';
function verifyTokenFromConn(userId: string) {
  return getUserById(userId);
}
