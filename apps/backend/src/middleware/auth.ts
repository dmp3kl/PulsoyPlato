import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.ts';
import { queryOne, type UserRecord } from '../db/database.ts';

export interface AuthenticatedRequest extends Request {
  user?: UserRecord;
}

interface JwtPayload {
  sub: string;
  email: string;
}

export function signSessionToken(user: Pick<UserRecord, 'id' | 'email'>): string {
  return jwt.sign({ sub: user.id, email: user.email }, config.jwtSecret, {
    expiresIn: '30d',
  });
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesión no autorizada. Inicia sesión con Google.' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  try {
    const decoded = jwt.verify(token, config.jwtSecret) as JwtPayload;
    const user = queryOne<UserRecord>(
      'SELECT id, google_sub, email, name, avatar_url, created_at FROM users WHERE id = ?',
      decoded.sub,
    );

    if (!user) {
      res.status(401).json({ error: 'Usuario no encontrado.' });
      return;
    }

    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Token inválido o expirado.' });
  }
}
