import { createHash, pbkdf2, randomBytes, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { cookies } from "next/headers";
import type { AuditLogEntry, SafeUser, UserRole } from "@/types/attendance";
import { formatDateDMY, formatTimeHMS } from "@/lib/date";
import { createId, getSql } from "@/lib/server/db";

const pbkdf2Async = promisify(pbkdf2);

export const SESSION_COOKIE_NAME = "fasr_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PBKDF2_ITERATIONS = 100_000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 30_000;

export function generateSaltHex(): string {
  return randomBytes(16).toString("hex");
}

export async function hashPasswordServer(password: string, saltHex: string): Promise<string> {
  const derived = await pbkdf2Async(
    password,
    Buffer.from(saltHex, "hex"),
    PBKDF2_ITERATIONS,
    32,
    "sha256"
  );
  return derived.toString("hex");
}

export async function verifyPasswordServer(
  password: string,
  saltHex: string,
  expectedHashHex: string
): Promise<boolean> {
  if (!password || !saltHex || !expectedHashHex) return false;
  try {
    const candidateHex = await hashPasswordServer(password, saltHex);
    const a = Buffer.from(candidateHex, "hex");
    const b = Buffer.from(expectedHashHex, "hex");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function hashSessionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function mapUserRow(row: Record<string, unknown>): SafeUser {
  return {
    id: String(row.id),
    username: String(row.username),
    role: row.role as UserRole,
    displayName: String(row.display_name),
    department: String(row.department ?? ""),
    linkedStudentId: row.linked_student_id ? String(row.linked_student_id) : undefined,
    defaultEntryTime: row.default_entry_time ? String(row.default_entry_time) : undefined,
    defaultClosingTime: row.default_closing_time ? String(row.default_closing_time) : undefined,
    mustChangePassword: Boolean(row.must_change_password),
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at ?? new Date().toISOString()),
  };
}

export function buildSessionCookieOptions(maxAgeSec: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSec,
  };
}

export async function createDbSession(user: SafeUser): Promise<{
  rawToken: string;
  maxAgeSec: number;
}> {
  const sql = getSql();
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await sql`
    INSERT INTO sessions (token_hash, user_id, role, expires_at)
    VALUES (${tokenHash}, ${user.id}, ${user.role}, ${expiresAt.toISOString()})
  `;

  return { rawToken, maxAgeSec: Math.floor(SESSION_TTL_MS / 1000) };
}

export async function getServerSession(requiredRole?: UserRole): Promise<SafeUser | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  const tokenHash = hashSessionToken(rawToken);
  const sql = getSql();

  const rows = await sql`
    SELECT u.id, u.username, u.role, u.display_name, u.department,
           u.linked_student_id, u.default_entry_time, u.default_closing_time,
           u.must_change_password, u.created_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${tokenHash}
      AND s.expires_at > NOW()
    LIMIT 1
  `;

  if (rows.length === 0) return null;
  const user = mapUserRow(rows[0] as Record<string, unknown>);
  if (requiredRole && user.role !== requiredRole) return null;
  return user;
}

export async function destroyCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return;
  const sql = getSql();
  const tokenHash = hashSessionToken(rawToken);
  await sql`DELETE FROM sessions WHERE token_hash = ${tokenHash}`;
}

export async function revokeUserSessions(userId: string): Promise<void> {
  const sql = getSql();
  await sql`DELETE FROM sessions WHERE user_id = ${userId}`;
}

export async function checkLoginLockout(key: string): Promise<number> {
  const sql = getSql();
  const rows = await sql`
    SELECT locked_until FROM login_attempts WHERE key = ${key} LIMIT 1
  `;
  if (rows.length === 0 || !rows[0].locked_until) return 0;
  const lockedUntil = new Date(String(rows[0].locked_until)).getTime();
  const remSec = Math.ceil((lockedUntil - Date.now()) / 1000);
  return remSec > 0 ? remSec : 0;
}

export async function recordFailedLogin(key: string): Promise<number> {
  const sql = getSql();
  const rows = await sql`
    SELECT attempts FROM login_attempts WHERE key = ${key} LIMIT 1
  `;
  const nextAttempts = (rows.length > 0 ? Number(rows[0].attempts) : 0) + 1;

  if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
    const lockedUntil = new Date(Date.now() + LOCKOUT_MS).toISOString();
    await sql`
      INSERT INTO login_attempts (key, attempts, locked_until, updated_at)
      VALUES (${key}, 0, ${lockedUntil}, NOW())
      ON CONFLICT (key)
      DO UPDATE SET attempts = 0, locked_until = ${lockedUntil}, updated_at = NOW()
    `;
    return Math.ceil(LOCKOUT_MS / 1000);
  }

  await sql`
    INSERT INTO login_attempts (key, attempts, locked_until, updated_at)
    VALUES (${key}, ${nextAttempts}, NULL, NOW())
    ON CONFLICT (key)
    DO UPDATE SET attempts = ${nextAttempts}, locked_until = NULL, updated_at = NOW()
  `;
  return 0;
}

export async function clearLoginLockout(key: string): Promise<void> {
  const sql = getSql();
  await sql`DELETE FROM login_attempts WHERE key = ${key}`;
}

export async function recordServerAudit(input: {
  actorName: string;
  actorRole: UserRole | "system";
  action: AuditLogEntry["action"];
  targetName?: string;
  details: string;
  timeZone?: string;
}): Promise<void> {
  const tz = input.timeZone ?? "Asia/Kolkata";
  const now = new Date();
  const sql = getSql();
  await sql`
    INSERT INTO audit_logs (id, actor_name, actor_role, action, target_name, details, date, time, created_at)
    VALUES (
      ${createId()},
      ${input.actorName.slice(0, 100)},
      ${input.actorRole},
      ${input.action},
      ${input.targetName ? input.targetName.slice(0, 120) : null},
      ${input.details.slice(0, 500)},
      ${formatDateDMY(now, tz)},
      ${formatTimeHMS(now, tz)},
      ${Date.now()}
    )
  `;
}
