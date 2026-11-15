import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { passwordPool } from './passwordPool';

const SALT_ROUNDS = 12;
/**
 * Session (JWT) lifetime. Default 7 days. A pilot can shorten it without a schema change, e.g. JWT_EXPIRES_IN=12h. Logout revokes the user's tokens
 * server-side once the UserTokenVersion table exists (migration 20261114120000_token_revocation; see tokenRevocation.service); until then logout only
 * discards the token on the device, so a shorter lifetime is the only server-side limit. Accepted: a number of seconds or <n>m / <n>h / <n>d.
 */
export function jwtExpiresIn(): string | number {
  const v = (process.env.JWT_EXPIRES_IN || '').trim();
  if (/^\d+$/.test(v) && Number(v) >= 300) return Number(v);
  if (/^\d+[mhd]$/.test(v) && !/^0+[mhd]$/.test(v)) return v;
  return '7d';
}

export async function hashPassword(plain: string): Promise<string> {
  return passwordPool.run<string>('hash', plain, SALT_ROUNDS, () => bcrypt.hash(plain, SALT_ROUNDS));
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return passwordPool.run<boolean>('compare', plain, hash, () => bcrypt.compare(plain, hash));
}

export interface JwtPayload {
  userId: string;
  email: string;
  /** Token version the session was issued under (see tokenRevocation.service); missing = 0, so tokens issued before the feature stay valid until logout. */
  tv?: number;
}

export function signToken(payload: JwtPayload): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not set. Add it to your .env file.');
  }
  return jwt.sign(payload, secret, { expiresIn: jwtExpiresIn() as any });
}

export function verifyToken(token: string): JwtPayload {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not set. Add it to your .env file.');
  }
  return jwt.verify(token, secret) as JwtPayload;
}

// A university email is required per the spec (Section 6). UIU's domain is
// used as the default validation pattern since the seed data and demo
// account both use @bscse.uiu.ac.bd - change UNIVERSITY_EMAIL_DOMAIN in
// .env if your institution's domain differs.
export function isValidUniversityEmail(email: string): boolean {
  const domain = process.env.UNIVERSITY_EMAIL_DOMAIN || 'uiu.ac.bd';
  const basicShape = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return basicShape.test(email) && email.toLowerCase().endsWith(domain.toLowerCase());
}
