import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isValidHHMM } from "@/lib/date";
import {
  generateSaltHex,
  getServerSession,
  hashPasswordServer,
  mapUserRow,
  recordServerAudit,
} from "@/lib/server/auth";
import { createId, getSql } from "@/lib/server/db";
import { loadGlobalSettings } from "@/lib/server/queries";

const schema = z.object({
  username: z.string().trim().min(2).max(48),
  password: z.string().min(6, "Password must be at least 6 characters").max(200),
  displayName: z.string().trim().min(1).max(100),
  department: z.string().trim().max(80).optional().default(""),
  defaultEntryTime: z.string().optional().default("09:00"),
  defaultClosingTime: z.string().optional().default("09:15"),
});

export async function POST(req: NextRequest) {
  const session = await getServerSession("admin");
  if (!session) {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid teacher details" },
      { status: 400 }
    );
  }

  const cleanUser = parsed.data.username.toLowerCase();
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
  const salt = generateSaltHex();
  const passwordHash = await hashPasswordServer(parsed.data.password, salt);
  const id = createId();

  try {
    const rows = await sql`
      INSERT INTO users (id, username, role, display_name, department, default_entry_time, default_closing_time, salt, password_hash)
      VALUES (${id}, ${cleanUser}, 'teacher', ${parsed.data.displayName}, ${parsed.data.department}, ${entryTime}, ${closingTime}, ${salt}, ${passwordHash})
      RETURNING id, username, role, display_name, department, linked_student_id, default_entry_time, default_closing_time, created_at
    `;
    const created = mapUserRow(rows[0] as Record<string, unknown>);
    const settings = await loadGlobalSettings().catch(() => null);
    await recordServerAudit({
      actorName: session.displayName,
      actorRole: "admin",
      action: "teacher_created",
      targetName: created.displayName,
      details: `@${created.username} · Default ${entryTime} → ${closingTime}`,
      timeZone: settings?.timeZone ?? "Asia/Kolkata",
    }).catch(() => {});
    return NextResponse.json({ teacher: created }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("unique") || msg.includes("duplicate")) {
      return NextResponse.json({ error: "User ID already exists" }, { status: 409 });
    }
    console.error("Create teacher error:", err);
    return NextResponse.json({ error: "Failed to create teacher" }, { status: 500 });
  }
}
