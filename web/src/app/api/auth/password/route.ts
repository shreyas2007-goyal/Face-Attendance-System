import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  buildSessionCookieOptions,
  createDbSession,
  generateSaltHex,
  getServerSession,
  hashPasswordServer,
  recordServerAudit,
  revokeUserSessions,
  SESSION_COOKIE_NAME,
} from "@/lib/server/auth";
import { getSql } from "@/lib/server/db";
import { loadGlobalSettings } from "@/lib/server/queries";

const schema = z.object({
  newPassword: z.string().trim().min(6, "Password must be at least 6 characters").max(200),
});

export async function POST(req: NextRequest) {
  const user = await getServerSession();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid password" },
      { status: 400 }
    );
  }

  const salt = generateSaltHex();
  const passwordHash = await hashPasswordServer(parsed.data.newPassword, salt);
  const sql = getSql();
  await sql`
    UPDATE users
    SET salt = ${salt},
        password_hash = ${passwordHash},
        must_change_password = FALSE
    WHERE id = ${user.id}
  `;

  // Revoke all old sessions, then issue a fresh one for the caller
  await revokeUserSessions(user.id);
  const { rawToken, maxAgeSec } = await createDbSession(user);

  const settings = await loadGlobalSettings().catch(() => null);
  await recordServerAudit({
    actorName: user.displayName,
    actorRole: user.role,
    action: "password_changed",
    details: `Updated account password (@${user.username})`,
    timeZone: settings?.timeZone ?? "Asia/Kolkata",
  }).catch(() => {});

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, rawToken, buildSessionCookieOptions(maxAgeSec));
  return res;
}
