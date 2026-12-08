import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DB_PATH, getLatestServerSeq, seedDatabase } from './db.js';
import { apiRouter } from './routes.js';
import { getServerHlc } from './syncEngine.js';
import { attachWebSocketServer, broadcastToAll } from './wsServer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);
const AUTO_RESET_INTERVAL_MINUTES = Number(process.env.AUTO_RESET_INTERVAL_MINUTES ?? 60);
const CLIENT_DIST_DIR = process.env.CLIENT_DIST_DIR
  ? path.resolve(process.env.CLIENT_DIST_DIR)
  : path.resolve(__dirname, '../../client/dist');

seedDatabase(false);

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

// Root health check endpoint for container/platform probes
app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    status: 'healthy',
    uptimeSec: Math.round(process.uptime()),
    serverSeq: getLatestServerSeq(),
    serverHlc: getServerHlc(),
    dbPath: DB_PATH,
    clientDistServed: fs.existsSync(CLIENT_DIST_DIR),
    autoResetMinutes: AUTO_RESET_INTERVAL_MINUTES,
  });
});

app.use('/api', apiRouter);

// Single-service static serving of built Vite client
if (fs.existsSync(CLIENT_DIST_DIR)) {
  app.use(
    express.static(CLIENT_DIST_DIR, {
      maxAge: '1d',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        }
      },
    })
  );

  app.use((req, res, next) => {
    if (
      req.method !== 'GET' ||
      req.path.startsWith('/api') ||
      req.path.startsWith('/ws') ||
      req.path === '/health'
    ) {
      next();
      return;
    }
    res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
  });
}

const server = http.createServer(app);
attachWebSocketServer(server);

// Scheduled automatic demo reset (set AUTO_RESET_INTERVAL_MINUTES=0 to disable)
if (AUTO_RESET_INTERVAL_MINUTES > 0) {
  const intervalMs = AUTO_RESET_INTERVAL_MINUTES * 60 * 1000;
  const timer = setInterval(() => {
    seedDatabase(true);
    broadcastToAll({ type: 'demo_reset', serverSeq: 0 });
    console.log(`[ResumeOS] Scheduled demo auto-reset completed (every ${AUTO_RESET_INTERVAL_MINUTES}m).`);
  }, intervalMs);
  timer.unref();
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `[ResumeOS] Single-service server listening on http://0.0.0.0:${PORT} (WS at /ws, DB at ${DB_PATH})`
  );
  if (fs.existsSync(CLIENT_DIST_DIR)) {
    console.log(`[ResumeOS] Serving client dist from ${CLIENT_DIST_DIR}`);
  }
});
