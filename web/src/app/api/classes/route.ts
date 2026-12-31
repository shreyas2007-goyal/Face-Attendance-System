import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isValidHHMM } from "@/lib/date";
import { getServerSession, recordServerAudit } from "@/lib/server/auth";
import { createId, getSql } from "@/lib/server/db";
import { loadGlobalSettings, mapClassRow } from "@/lib/server/queries";

const schema = z.object({
  name: z.string().trim().min(1).max(80),
  code: z.string().trim().max(24).optional().default(""),
  department: z.string().trim().max(80).optional().default(""),
  section: z.string().trim().max(24).optional().default(""),
  room: z.string().trim().max(40).optional().default(""),
  teacherId: z.string().trim().max(80).optional(),
  teacherName: z.string().trim().max(100).optional(),
  entryTime: z.string().optional().default("09:00"),
  closingTime: z.string().optional().default("09:15"),
});

export async function POST(req: NextRequest) {
  const session = await getServerSession();
  if (!session || session.role === "student") {
    return NextResponse.json({ error: "Permission denied" }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid class details" },
      { status: 400 }
    );
  }
  const entryTime = isValidHHMM(parsed.data.entryTime) ? parsed.data.entryTime : "09:00";
  const closingTime = isValidHHMM(parsed.data.closingTime) ? parsed.data.closingTime : "09:15";
  if (closingTime < entryTime) {
    return NextResponse.json(
      { error: "Closing cutoff must be at or after entry time" },
      { status: 400 }
    );
  }

  const sql = getSql();
  const ownerId = session.role === "teacher" ? session.id : parsed.data.teacherId || session.id;
  let ownerName = session.role === "teacher" ? session.displayName : parsed.data.teacherName || session.displayName;
  if (session.role === "admin" && ownerId !== session.id) {
    const tRows = await sql`SELECT display_name FROM users WHERE id = ${ownerId} LIMIT 1`;
    if (tRows.length > 0) ownerName = String(tRows[0].display_name);
  }

  const id = createId();
  const rows = await sql`
    INSERT INTO classes (id, name, code, department, section, room, teacher_id, teacher_name, entry_time, closing_time)
    VALUES (
      ${id},
      ${parsed.data.name},
      ${parsed.data.code},
      ${parsed.data.department},
      ${parsed.data.section},
      ${parsed.data.room},
      ${ownerId},
      ${ownerName},
      ${entryTime},
      ${closingTime}
    )
    RETURNING *
  `;
  const created = mapClassRow(rows[0] as Record<string, unknown>);
  const settings = await loadGlobalSettings().catch(() => null);
  await recordServerAudit({
    actorName: session.displayName,
    actorRole: session.role,
    action: "class_created",
    targetName: created.name,
    details: `${created.code || "Class"} · Sec ${created.section || "—"} · ${entryTime} → ${closingTime} · ${ownerName}`,
    timeZone: settings?.timeZone ?? "Asia/Kolkata",
  }).catch(() => {});

  return NextResponse.json({ classSession: created }, { status: 201 });
}
