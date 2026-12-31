import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isValidHHMM } from "@/lib/date";
import {
  generateSaltHex,
  getServerSession,
  hashPasswordServer,
  mapUserRow,
  recordServerAudit,
  revokeUserSessions,
} from "@/lib/server/auth";
import { getSql } from "@/lib/server/db";
import { loadGlobalSettings } from "@/lib/server/queries";

const patchSchema = z.object({
  displayName: z.string().trim().min(1).max(100),
  department: z.string().trim().max(80).optional().default(""),
  defaultEntryTime: z.string().optional().default("09:00"),
  defaultClosingTime: z.string().optional().default("09:15"),
  newPassword: z.string().max(200).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession("admin");
  if (!session) {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  }
  const { id } = await context.params;
  const parsed = patchSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid teacher data" },
      { status: 400 }
    );
  }
  const entryTime = isValidHHMM(parsed.data.defaultEntryTime)
    ? parsed.data.defaultEntryTime
    : "09:00";
  const closingTime = isValidHHMM(parsed.data.defaultClosingTime)
    ? parsed.data.defaultClosingTime
    : "09:15";
  if (closingTime < entryTime) {
    return NextResponse.json(
      { error: "Late cutoff must be at or after entry time" },
      { status: 400 }
    );
  }

  const sql = getSql();
  const existing = await sql`SELECT id FROM users WHERE id = ${id} AND role = 'teacher' LIMIT 1`;
  if (existing.length === 0) {
    return NextResponse.json({ error: "Faculty account not found" }, { status: 404 });
  }

  let rows;
  if (parsed.data.newPassword && parsed.data.newPassword.trim().length > 0) {
    if (parsed.data.newPassword.trim().length < 6) {
      return NextResponse.json(
        { error: "New password must be at least 6 characters" },
        { status: 400 }
      );
    }
    const salt = generateSaltHex();
    const passwordHash = await hashPasswordServer(parsed.data.newPassword.trim(), salt);
    rows = await sql`
      UPDATE users
      SET display_name = ${parsed.data.displayName},
          department = ${parsed.data.department},
          default_entry_time = ${entryTime},
          default_closing_time = ${closingTime},
          salt = ${salt},
          password_hash = ${passwordHash}
      WHERE id = ${id} AND role = 'teacher'
      RETURNING id, username, role, display_name, department, linked_student_id, default_entry_time, default_closing_time, created_at
    `;
    await revokeUserSessions(id);
  } else {
    rows = await sql`
      UPDATE users
      SET display_name = ${parsed.data.displayName},
          department = ${parsed.data.department},
          default_entry_time = ${entryTime},
          default_closing_time = ${closingTime}
      WHERE id = ${id} AND role = 'teacher'
      RETURNING id, username, role, display_name, department, linked_student_id, default_entry_time, default_closing_time, created_at
    `;
  }

  await sql`
    UPDATE classes SET teacher_name = ${parsed.data.displayName} WHERE teacher_id = ${id}
  `;

  const updated = mapUserRow(rows[0] as Record<string, unknown>);
  const settings = await loadGlobalSettings().catch(() => null);
  await recordServerAudit({
    actorName: session.displayName,
    actorRole: "admin",
    action: "teacher_updated",
    targetName: updated.displayName,
    details: `Schedule ${entryTime} → ${closingTime}`,
    timeZone: settings?.timeZone ?? "Asia/Kolkata",
  }).catch(() => {});

  return NextResponse.json({ teacher: updated });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession("admin");
  if (!session) {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  }
  const { id } = await context.params;
  const sql = getSql();
  const rows = await sql`
    DELETE FROM users WHERE id = ${id} AND role = 'teacher'
    RETURNING username, display_name
  `;
  if (rows.length === 0) {
    return NextResponse.json({ error: "Faculty account not found" }, { status: 404 });
  }

  const settings = await loadGlobalSettings().catch(() => null);
  await recordServerAudit({
    actorName: session.displayName,
    actorRole: "admin",
    action: "teacher_deleted",
    targetName: String(rows[0].display_name),
    details: `Removed faculty @${String(rows[0].username)}`,
    timeZone: settings?.timeZone ?? "Asia/Kolkata",
  }).catch(() => {});

  return NextResponse.json({ ok: true });
}
