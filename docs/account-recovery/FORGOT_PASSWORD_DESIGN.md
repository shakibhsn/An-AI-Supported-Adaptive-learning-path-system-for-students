# Forgot Password / account recovery - decision and design (PLAN ONLY, nothing built)

## Decision
Option 2 (a real, token-based Forgot Password flow). Option 1 (an administrator resets a hash in the database) is not account recovery for students: it needs database access, someone sees or sets credentials by hand, and it does not scale. Option 2 is the standard, safer and more maintainable approach.

## What was inspected
- Auth routes: register, login, me, logout, change-password, profile. No reset flow exists.
- No mail library in `package.json`, no mail code in `src`, and no SMTP/API-key setting in `.env` (the only match is `UNIVERSITY_EMAIL_DOMAIN`). **Email infrastructure is missing**, so recovery cannot work today and must not be presented as working.
- Auth is stateless JWT (`signToken`/`requireAuth`); passwords are hashed (`hashPassword`/`verifyPassword`); `authLimiter` already rate-limits login and register.

## Design (meets each requirement)
| Requirement | Design |
|---|---|
| Single-use, expiring tokens | New table `PasswordResetToken(id, userId, tokenHash, expiresAt, usedAt, createdAt, requestIp)`. Token = 32 random bytes, URL-safe. Only the SHA-256 of the token is stored. Expires in 30 minutes. Used once (`usedAt` set in the same transaction as the password change). A new request invalidates earlier unused tokens. |
| Sent to the registered email | Link `<APP_URL>/reset-password?token=...` sent only to `User.email`. Never to an address supplied in the request. |
| No account enumeration | `POST /api/auth/forgot-password` always answers the same 202 message ("If that address belongs to an account, we sent a link") with the same timing class (work is queued after responding), for unknown and known emails alike. |
| Rate limiting | Per-IP and per-email limiter on forgot and on confirm (for example 5 per hour per email, 20 per hour per IP), added beside `authLimiter`. |
| Never exposed to Developers | Only the token hash is stored; the raw token exists only in the email. No endpoint, log line or developer tool returns it, a password or a hash. Request logs redact `token` and `password` fields. A test scans logs. |
| Audit logging | Log request, send result, success and failure with user id, time and IP, never the token. |
| Existing auth architecture | Same `hashPassword`, same 8-character rule as register and change-password (single definition), JWT unchanged. After a reset, a `passwordChangedAt` check should reject older tokens (small additive column; to be decided with the design review). |

## Missing configuration (blocker before it can work)
1. An email sender: SMTP credentials or an API key for a transactional email service (an external service; possibly paid). Needed: `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (or the provider key), `APP_URL`. Secrets only in `.env`, never in Git.
2. A mail library (for example nodemailer), a new dependency.
3. A decision on the sender address and domain (SPF/DKIM so the mail is delivered).

## Safe way to build and test without any external service
A provider-neutral `Mailer` interface with a **local test mailer** that writes the message to memory / a local file in development and test only. Production refuses to start the reset feature unless a real mailer is configured. All token, expiry, single-use, enumeration and rate-limit tests run against the local mailer.

## Approval boundary
Needs your approval before building: a new table (migration), a new dependency, and the choice of email provider/credentials. Not part of Phase 5. Existing behaviour noted for later: registration says "An account with this email or student ID already exists", which reveals whether an email is registered (separate from this feature).
