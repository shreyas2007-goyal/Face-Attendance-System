import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/server/auth";
import { getSql } from "@/lib/server/db";

const schema = z.object({
  studentId: z.string().min(1).max(80),
  classId: z.string().min(1).max(80),
});

export async function POST(req: NextRequest) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  if (
    session.role === "student" &&
    parsed.data.studentId !== session.linkedStudentId
  ) {
    return NextResponse.json({ error: "Permission denied" }, { status: 403 });
  }

  const sql = getSql();
  const clsRows = await sql`SELECT id FROM classes WHERE id = ${parsed.data.classId} LIMIT 1`;
  if (clsRows.length === 0) {
    return NextResponse.json({ error: "Class not found" }, { status: 404 });
  }

  await sql`
    UPDATE students
    SET class_ids = CASE
      WHEN ${parsed.data.classId} = ANY(class_ids) THEN class_ids
      ELSE array_append(class_ids, ${parsed.data.classId})
    END
    WHERE id = ${parsed.data.studentId}
  `;

  return NextResponse.json({ ok: true });
}
