import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { getUserById } from './db.js';
import type { DemoUser } from '@resumeos/shared';

const SECRET = 'resumeos-local-demo-secret-key';

export interface AuthTokenPayload {
  userId: string;
  deviceId: string;
  issuedAt: number;
}

export function signToken(payload: AuthTokenPayload): string {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyToken(token: string | undefined): { payload: AuthTokenPayload; user: DemoUser } | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
  if (sig !== expected) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as AuthTokenPayload;
    const user = getUserById(payload.userId);
    if (!user) return null;
    return { payload, user };
  } catch {
    return null;
  }
}

export interface AuthenticatedRequest extends Request {
  auth?: { payload: AuthTokenPayload; user: DemoUser };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : (req.query.token as string | undefined);
  const verified = verifyToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Invalid or missing auth token' });
    return;
  }
  req.auth = verified;
  next();
}
