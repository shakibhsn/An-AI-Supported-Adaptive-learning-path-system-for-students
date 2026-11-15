import { Request, Response } from 'express';
import { prisma } from '../prisma';
import { hashPassword, verifyPassword, signToken } from '../utils/auth.utils';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { planRegistration } from '../utils/registration';
import { getRole } from '../services/userRole.service';
import { currentTokenVersion, revokeAllTokens } from '../services/tokenRevocation.service';

export async function register(req: Request, res: Response) {
  // Public registration only creates student accounts. A role supplied by a
  // client is never trusted; reject privileged-role requests with a clear
  // message instead of silently creating a student account.
  const requestedRole = typeof req.body?.role === 'string' ? req.body.role.trim().toUpperCase() : '';
  if (requestedRole === 'DEVELOPER' || requestedRole === 'ADMIN') {
    return res.status(409).json({
      code: 'PRIVILEGED_ACCOUNT_EXISTS',
      error: 'A Developer/Admin account is already configured. Public sign-up is for student accounts only.',
    });
  }

  const plan = planRegistration(req.body);
  if (!plan.ok) return res.status(400).json({ error: plan.error });
  const { name, studentId, email } = plan;
  const { password } = req.body;

  const existing = await prisma.user.findFirst({
    where: { OR: studentId ? [{ email }, { studentId }] : [{ email }] },
  });
  if (existing) {
    return res.status(409).json({ error: 'An account with this email or student ID already exists.' });
  }

  const passwordHash = await hashPassword(password);
  let user;
  try {
    user = await prisma.user.create({
      // studentId is null only for an email on the (empty by default) staff list; the column is still required, so that case is answered below.
      data: { name, studentId: studentId as string, email, passwordHash },
    });
  } catch (e: any) {
    // A staff account without a Student ID needs the optional-Student-ID database change; until it is applied the column is still required.
    if (!studentId && (e?.code === 'P2011' || /null value|Null constraint|studentId/i.test(String(e?.message)))) {
      return res.status(503).json({ error: 'Registration without a Student ID is not available yet. Please contact the administrator.' });
    }
    throw e;
  }

  const token = signToken({ userId: user.id, email: user.email, tv: await currentTokenVersion(user.id) });
  return res.status(201).json({
    token,
    user: { id: user.id, name: user.name, studentId: user.studentId, email: user.email, role: await getRole(user.id) },
  });
}

export async function login(req: Request, res: Response) {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const token = signToken({ userId: user.id, email: user.email, tv: await currentTokenVersion(user.id) });
  return res.json({
    token,
    user: { id: user.id, name: user.name, studentId: user.studentId, email: user.email, role: await getRole(user.id) },
  });
}

export async function me(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const user = await prisma.user.findUnique({ where: { id: req.user.userId } });
  if (!user) return res.status(404).json({ error: 'User not found' });
  // role is read from the database on every call and is used by the page only to choose which interface to show; every protected route re-checks it on the server
  return res.json({ id: user.id, name: user.name, studentId: user.studentId, email: user.email, role: await getRole(user.id) });
}

export async function logout(req: AuthenticatedRequest, res: Response) {
  // The page discards its token; the server ALSO revokes this user's tokens (every device) once the UserTokenVersion table exists, so a copied or
  // leaked token stops working. Before that migration this is the previous behaviour (the response is the same either way).
  let revoked = false;
  if (req.user) { try { revoked = (await revokeAllTokens(req.user.userId)) !== null; } catch { /* logout must always succeed for the student */ } }
  return res.json({ message: 'Logged out.', revoked });
}

// Student Profile - change password. Reuses the exact same
// hashPassword/verifyPassword (bcrypt) used by register/login - no new
// auth mechanism. The current password hash is never sent to the frontend;
// this endpoint only ever returns a success/error message.
export async function changePassword(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const { currentPassword, newPassword, confirmNewPassword } = req.body;

  if (!currentPassword || !newPassword || !confirmNewPassword) {
    return res.status(400).json({ error: 'All fields are required.' });
  }
  if (newPassword !== confirmNewPassword) {
    return res.status(400).json({ error: 'New passwords do not match.' });
  }
  // Same rule as registration (auth.controller.register) - kept identical
  // deliberately so there is only one definition of "valid password" in the app.
  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'Password does not meet the required security rules (minimum 8 characters).' });
  }

  const user = await prisma.user.findUnique({ where: { id: req.user.userId } });
  if (!user) return res.status(404).json({ error: 'User not found' });

  const valid = await verifyPassword(currentPassword, user.passwordHash);
  if (!valid) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  const passwordHash = await hashPassword(newPassword);
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });

  return res.json({ message: 'Password changed successfully.' });
}

// Student Profile - edit name only. Email is intentionally NOT editable
// here: it's the unique login identifier the existing auth system keys on
// (see register's uniqueness check), and studentId/id are system-generated -
// changing either would need new verification/uniqueness flows outside this
// task's scope.
export async function updateProfile(req: AuthenticatedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  const { name } = req.body;
  if (typeof name !== 'string' || name.trim().length === 0) {
    return res.status(400).json({ error: 'Name is required.' });
  }
  if (name.trim().length > 100) {
    return res.status(400).json({ error: 'Name is too long.' });
  }

  const user = await prisma.user.update({
    where: { id: req.user.userId },
    data: { name: name.trim() },
  });
  return res.json({ id: user.id, name: user.name, studentId: user.studentId, email: user.email });
}
