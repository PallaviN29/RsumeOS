import express from 'express';
import cors from 'cors';
import http from 'node:http';
import { seedDatabase } from './db.js';
import { apiRouter } from './routes.js';
import { attachWebSocketServer } from './wsServer.js';

const PORT = Number(process.env.PORT || 4000);

seedDatabase(false);

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use('/api', apiRouter);

const server = http.createServer(app);
attachWebSocketServer(server);

server.listen(PORT, () => {
  console.log(`[ResumeOS Server] Listening on http://localhost:${PORT} (WS at ws://localhost:${PORT}/ws)`);
});
