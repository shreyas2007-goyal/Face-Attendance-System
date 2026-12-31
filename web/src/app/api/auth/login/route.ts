import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  buildSessionCookieOptions,
  checkLoginLockout,
  clearLoginLockout,
  createDbSession,
  mapUserRow,
  recordFailedLogin,
  recordServerAudit,
  SESSION_COOKIE_NAME,
  verifyPasswordServer,
} from "@/lib/server/auth";
import { getSql } from "@/lib/server/db";
import { loadGlobalSettings } from "@/lib/server/queries";

const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(200),
  portalRole: z.enum(["admin", "teacher", "student"]),
});

export async function POST(req: NextRequest) {
  try {
    const raw = await req.json();
    const parsed = loginSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Enter both user ID and password" },
        { status: 400 }
      );
    }

    const cleanUser = parsed.data.username.toLowerCase();
    const { password, portalRole } = parsed.data;
    const lockKey = `${portalRole}:${cleanUser}`;

    const lockedSec = await checkLoginLockout(lockKey);
    if (lockedSec > 0) {
      return NextResponse.json(
        {
          error: `Too many failed attempts. Wait ${lockedSec}s before trying again.`,
          lockSeconds: lockedSec,
        },
        { status: 429 }
      );
    }

    const sql = getSql();
    let rows = await sql`
      SELECT * FROM users WHERE LOWER(username) = ${cleanUser} LIMIT 1
    `;

    // Allow students to sign in with Roll Number if Registration/Username didn't match directly
    if (rows.length === 0 && portalRole === "student") {
      const byRoll = await sql`
        SELECT u.*
        FROM users u
        JOIN students s ON s.id = u.linked_student_id
        WHERE u.role = 'student'
          AND LOWER(s.roll) = ${cleanUser}
        LIMIT 2
      `;
      if (byRoll.length === 1) {
        rows = byRoll;
      }
    }

    if (rows.length === 0) {
      const rem = await recordFailedLogin(lockKey);
      return NextResponse.json(
        {
          error:
            rem > 0
              ? `Too many failed attempts. Sign-in paused for ${rem}s.`
              : "Invalid user ID or password",
          lockSeconds: rem || undefined,
        },
        { status: rem > 0 ? 429 : 401 }
      );
    }

    const row = rows[0] as Record<string, unknown>;
    const ok = await verifyPasswordServer(
      password,
      String(row.salt),
      String(row.password_hash)
    );
    if (!ok || row.role !== portalRole) {
      const rem = await recordFailedLogin(lockKey);
      return NextResponse.json(
        {
          error:
            rem > 0
              ? `Too many failed attempts. Sign-in paused for ${rem}s.`
              : row.role !== portalRole && ok
                ? `This account is not authorized for the ${portalRole} portal`
                : "Invalid user ID or password",
          lockSeconds: rem || undefined,
        },
        { status: rem > 0 ? 429 : 401 }
      );
    }

    await clearLoginLockout(lockKey);
    const user = mapUserRow(row);
    const { rawToken, maxAgeSec } = await createDbSession(user);

    const settings = await loadGlobalSettings().catch(() => null);
    await recordServerAudit({
      actorName: user.displayName,
      actorRole: user.role,
      action: "login",
      details: `Signed into /${portalRole} portal (@${user.username})`,
      timeZone: settings?.timeZone ?? "Asia/Kolkata",
    }).catch(() => {});

    const res = NextResponse.json({ user });
    res.cookies.set(
      SESSION_COOKIE_NAME,
      rawToken,
      buildSessionCookieOptions(maxAgeSec)
    );
    return res;
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json(
      { error: "Unable to sign in right now" },
      { status: 500 }
    );
  }
}
