/**
 * Sign-up policy (pure). Students must give a Student ID, exactly as before. A Student ID is optional ONLY for an email address that the
 * server operator has put on the staff sign-up list (env STAFF_SIGNUP_EMAILS, comma separated, empty by default). Sign-up itself never
 * grants a role and has no role field: a role is only ever assigned afterwards by scripts/bootstrapDeveloper.ts. No placeholder IDs are made up:
 * a staff account without one simply has no Student ID (null).
 */
import { isValidUniversityEmail } from './auth.utils';

export const staffSignupEmails = (env: Record<string, string | undefined> = process.env): string[] =>
  (env.STAFF_SIGNUP_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

export type RegistrationPlan =
  | { ok: true; name: string; studentId: string | null; email: string }
  | { ok: false; error: string };

export function planRegistration(body: any, env: Record<string, string | undefined> = process.env): RegistrationPlan {
  const b = body && typeof body === 'object' ? body : {};
  const { name, universityEmail, password, confirmPassword } = b;
  const rawId = b.studentId;
  if (rawId !== undefined && rawId !== null && typeof rawId !== 'string') return { ok: false, error: 'Student ID must be text.' };
  const studentId = typeof rawId === 'string' && rawId.trim() ? rawId : null;
  const staff = typeof universityEmail === 'string' && staffSignupEmails(env).includes(universityEmail.trim().toLowerCase());
  if (!name || !universityEmail || !password || !confirmPassword || (!studentId && !staff)) return { ok: false, error: 'All fields are required.' };
  if (password !== confirmPassword) return { ok: false, error: 'Passwords do not match.' };
  if (password.length < 8) return { ok: false, error: 'Password must be at least 8 characters.' };
  if (!isValidUniversityEmail(universityEmail)) return { ok: false, error: 'Please use a valid university email address.' };
  return { ok: true, name, studentId, email: universityEmail };
}
