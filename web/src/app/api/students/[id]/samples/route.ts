import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession, recordServerAudit } from "@/lib/server/auth";
import { createId, getSql } from "@/lib/server/db";
import { loadGlobalSettings } from "@/lib/server/queries";

const sampleSchema = z.object({
  descriptor: z.array(z.number().finite()).length(128),
  thumbnail: z
    .string()
    .max(200_000)
    .refine(
      (s) =>
        s.startsWith("data:image/jpeg;base64,") ||
        s.startsWith("data:image/png;base64,"),
      "Thumbnail must be a JPEG or PNG data URL"
    ),
  poseLabel: z.string().max(40).optional().default("Front"),
});

const bodySchema = z.object({
  mode: z.enum(["replace", "append"]),
  samples: z.array(sampleSchema).min(1).max(60),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  if (
    session.role === "teacher" ||
    (session.role === "student" && id !== session.linkedStudentId)
  ) {
    return NextResponse.json({ error: "Permission denied" }, { status: 403 });
  }

  const parsed = bodySchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid face sample payload" },
      { status: 400 }
    );
  }

  const sql = getSql();
  const stuRows = await sql`SELECT name FROM students WHERE id = ${id} LIMIT 1`;
  if (stuRows.length === 0) {
    return NextResponse.json({ error: "Student not found" }, { status: 404 });
  }

  if (parsed.data.mode === "replace") {
    await sql`DELETE FROM face_samples WHERE student_id = ${id}`;
  }

  for (const s of parsed.data.samples) {
    await sql`
      INSERT INTO face_samples (id, student_id, descriptor, thumbnail, pose_label)
      VALUES (${createId()}, ${id}, ${s.descriptor}::real[], ${s.thumbnail}, ${s.poseLabel})
    `;
  }

  const settings = await loadGlobalSettings().catch(() => null);
  await recordServerAudit({
    actorName: session.displayName,
    actorRole: session.role,
    action: "face_enrolled",
    targetName: String(stuRows[0].name),
    details: `${parsed.data.mode === "replace" ? "Replaced" : "Appended"} ${parsed.data.samples.length} face crops (224×224)`,
    timeZone: settings?.timeZone ?? "Asia/Kolkata",
  }).catch(() => {});

  return NextResponse.json({ ok: true, count: parsed.data.samples.length });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  if (
    session.role === "teacher" ||
    (session.role === "student" && id !== session.linkedStudentId)
  ) {
    return NextResponse.json({ error: "Permission denied" }, { status: 403 });
  }
  const sql = getSql();
  await sql`DELETE FROM face_samples WHERE student_id = ${id}`;
  return NextResponse.json({ ok: true });
}
