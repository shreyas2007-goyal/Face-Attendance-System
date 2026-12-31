import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession, recordServerAudit } from "@/lib/server/auth";
import { getSql } from "@/lib/server/db";
import { loadGlobalSettings, mapStudentRow } from "@/lib/server/queries";

const patchSchema = z.object({
  name: z.string().trim().min(1).max(120),
  registration: z.string().trim().min(1).max(64),
  roll: z.string().trim().min(1).max(48),
  department: z.string().trim().max(80).optional().default(""),
  branch: z.string().trim().max(80).optional().default(""),
  section: z.string().trim().max(32).optional().default(""),
  batch: z.string().trim().max(32).optional().default(""),
  classIds: z.array(z.string().max(80)).max(100).optional().default([]),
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
  const parsed = patchSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid student details" },
      { status: 400 }
    );
  }

  const sql = getSql();
  const classIds = Array.from(new Set(parsed.data.classIds));

  try {
    const rows = await sql`
      UPDATE students
      SET name = ${parsed.data.name},
          registration = ${parsed.data.registration},
          roll = ${parsed.data.roll},
          department = ${parsed.data.department},
          branch = ${parsed.data.branch},
          section = ${parsed.data.section},
          batch = ${parsed.data.batch},
          class_ids = ${classIds}::text[]
      WHERE id = ${id}
      RETURNING *
    `;
    if (rows.length === 0) {
      return NextResponse.json({ error: "Student not found" }, { status: 404 });
    }
    await sql`
      UPDATE users
      SET display_name = ${parsed.data.name},
          department = ${parsed.data.department}
      WHERE role = 'student' AND linked_student_id = ${id}
    `;
    const updated = mapStudentRow(rows[0] as Record<string, unknown>);
    const settings = await loadGlobalSettings().catch(() => null);
    await recordServerAudit({
      actorName: session.displayName,
      actorRole: session.role,
      action: "student_updated",
      targetName: updated.name,
      details: `Updated Reg ${updated.registration} · Roll ${updated.roll}`,
      timeZone: settings?.timeZone ?? "Asia/Kolkata",
    }).catch(() => {});

    return NextResponse.json({ student: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("unique") || msg.includes("duplicate")) {
      return NextResponse.json(
        { error: "Registration number already exists" },
        { status: 409 }
      );
    }
    console.error("Update student error:", err);
    return NextResponse.json({ error: "Failed to update student" }, { status: 500 });
  }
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
  const rows = await sql`
    DELETE FROM students WHERE id = ${id}
    RETURNING name, registration
  `;
  if (rows.length === 0) {
    return NextResponse.json({ error: "Student not found" }, { status: 404 });
  }

  const settings = await loadGlobalSettings().catch(() => null);
  await recordServerAudit({
    actorName: session.displayName,
    actorRole: session.role,
    action: "student_deleted",
    targetName: String(rows[0].name),
    details: `Deleted student ${String(rows[0].registration)}`,
    timeZone: settings?.timeZone ?? "Asia/Kolkata",
  }).catch(() => {});

  return NextResponse.json({ ok: true });
}
