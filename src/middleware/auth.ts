import { Request, Response, NextFunction } from 'express';
import { verifyAuthSessionToken } from '../db/repository.ts';
import { profiles } from '../db/schema.ts';
import { canAccessHrdEndpoint } from '../shared/geo-rules.ts';

export type ProfileRecord = typeof profiles.$inferSelect;

export interface AuthRequest extends Request {
  profile?: ProfileRecord;
  rawSessionToken?: string;
}

export const SESSION_COOKIE_NAME = 'geohadir_session';

export function extractSessionToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) return bearer;
  }

  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    const cookies = cookieHeader.split(';');
    for (const part of cookies) {
      const [rawKey, ...rawValParts] = part.trim().split('=');
      if (rawKey === SESSION_COOKIE_NAME) {
        const val = decodeURIComponent(rawValParts.join('=').trim());
        if (val) return val;
      }
    }
  }

  return null;
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const token = extractSessionToken(req);
  if (!token) {
    res.status(401).json({
      code: 'SESSION_MISSING',
      error: 'Sesi autentikasi tidak ditemukan. Silakan masuk terlebih dahulu.',
    });
    return;
  }

  try {
    const profile = await verifyAuthSessionToken(token);
    if (!profile) {
      res.status(401).json({
        code: 'SESSION_EXPIRED',
        error: 'Sesi Anda telah berakhir atau tidak valid. Silakan login kembali.',
      });
      return;
    }

    req.profile = profile;
    req.rawSessionToken = token;
    next();
  } catch (error) {
    console.error('Error verifying session token:', error);
    res.status(401).json({
      code: 'SESSION_EXPIRED',
      error: 'Sesi Anda telah berakhir atau tidak valid. Silakan login kembali.',
    });
  }
};

export const requireActiveEmployee = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.profile) {
    res.status(401).json({ code: 'UNAUTHORIZED', error: 'Sesi tidak terautentikasi.' });
    return;
  }

  if (req.profile.employmentStatus === 'inactive') {
    res.status(403).json({
      code: 'ACCOUNT_INACTIVE',
      error: 'Akun karyawan Anda saat ini berstatus nonaktif. Silakan hubungi tim HRD.',
    });
    return;
  }

  next();
};

export const requireHrd = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.profile) {
    res.status(401).json({ code: 'UNAUTHORIZED', error: 'Sesi tidak terautentikasi.' });
    return;
  }

  if (!canAccessHrdEndpoint(req.profile.role, req.profile.employmentStatus)) {
    res.status(403).json({
      code: 'FORBIDDEN_HRD_ONLY',
      error: 'Akses ditolak. Fitur ini hanya dapat diakses oleh pengguna dengan hak akses HRD aktif.',
    });
    return;
  }

  next();
};
