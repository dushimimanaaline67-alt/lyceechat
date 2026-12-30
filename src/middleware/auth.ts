import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';

export const ADMIN_EMAIL = 'kwitondaapacifique@gmail.com';

export interface AuthenticatedRequest extends Request {
  user?: DecodedIdToken;
}

export function isAdminDecodedToken(decoded?: DecodedIdToken | null): boolean {
  if (!decoded) return false;
  return Boolean(
    decoded.email_verified === true &&
      decoded.email &&
      decoded.email.trim().toLowerCase() === ADMIN_EMAIL
  );
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = header.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired sign-in session. Please sign in again.' });
  }
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!isAdminDecodedToken(req.user)) {
    res.status(403).json({
      error: 'Admin sign-in with verified email is required for this action.',
    });
    return;
  }
  next();
}
