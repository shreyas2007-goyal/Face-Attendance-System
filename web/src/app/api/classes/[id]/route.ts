import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isValidHHMM } from "@/lib/date";
import { getServerSession, recordServerAudit } from "@/lib/server/auth";
import { getSql } from "@/lib/server/db";
import { loadGlobalSettings, mapClassRow } from "@/lib/server/queries";

const patchSchema = z.object({
  name: z.string().trim().min(1).max(80),
  code: z.string().trim().max(24).optional().default(""),
  department: z.string().trim().max(80).optional().default(""),
  section: z.string().trim().max(24).optional().default(""),
  room: z.string().trim().max(40).optional().default(""),
  entryTime: z.string().optional().default("09:00"),
  closingTime: z.string().optional().default("09:15"),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession();
  if (!session || session.role === "student") {
    return NextResponse.json({ error: "Permission denied" }, { status: 403 });
  }
  const { id } = await context.params;
  const sql = getSql();
  const existingRows = await sql`SELECT teacher_id FROM classes WHERE id = ${id} LIMIT 1`;
  if (existingRows.length === 0) {
    return NextResponse.json({ error: "Class not found" }, { status: 404 });
  }
  if (session.role === "teacher" && String(existingRows[0].teacher_id) !== session.id) {
    return NextResponse.json({ error: "You can only edit your own classes" }, { status: 403 });
  }

  const parsed = patchSchema.safeParse(await req.json());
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

  const rows = await sql`
    UPDATE classes
    SET name = ${parsed.data.name},
        code = ${parsed.data.code},
        department = ${parsed.data.department},
        section = ${parsed.data.section},
        room = ${parsed.data.room},
        entry_time = ${entryTime},
        closing_time = ${closingTime}
    WHERE id = ${id}
    RETURNING *
  `;
  const updated = mapClassRow(rows[0] as Record<string, unknown>);
  const settings = await loadGlobalSettings().catch(() => null);
  await recordServerAudit({
    actorName: session.displayName,
    actorRole: session.role,
    action: "class_updated",
    targetName: updated.name,
    details: `Updated window ${entryTime} → ${closingTime} · Room ${updated.room || "—"}`,
    timeZone: settings?.timeZone ?? "Asia/Kolkata",
  }).catch(() => {});

  return NextResponse.json({ classSession: updated });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession();
  if (!session || session.role === "student") {
    return NextResponse.json({ error: "Permission denied" }, { status: 403 });
  }
  const { id } = await context.params;
  const sql = getSql();
  const existingRows = await sql`SELECT name, teacher_id FROM classes WHERE id = ${id} LIMIT 1`;
  if (existingRows.length === 0) {
    return NextResponse.json({ error: "Class not found" }, { status: 404 });
  }
  if (session.role === "teacher" && String(existingRows[0].teacher_id) !== session.id) {
    return NextResponse.json({ error: "Cannot delete another faculty's class" }, { status: 403 });
  }

  await sql`DELETE FROM classes WHERE id = ${id}`;
  await sql`UPDATE students SET class_ids = array_remove(class_ids, ${id}) WHERE ${id} = ANY(class_ids)`;

  const settings = await loadGlobalSettings().catch(() => null);
  await recordServerAudit({
    actorName: session.displayName,
    actorRole: session.role,
    action: "class_deleted",
    targetName: String(existingRows[0].name),
    details: `Deleted class ${String(existingRows[0].name)}`,
    timeZone: settings?.timeZone ?? "Asia/Kolkata",
  }).catch(() => {});

  return NextResponse.json({ ok: true });
}
