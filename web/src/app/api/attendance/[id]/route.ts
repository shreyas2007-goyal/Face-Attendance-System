import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/server/auth";
import { getSql } from "@/lib/server/db";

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

  const existing = await sql`SELECT teacher_id FROM attendance WHERE id = ${id} LIMIT 1`;
  if (existing.length === 0) {
    return NextResponse.json({ error: "Attendance record not found" }, { status: 404 });
  }
  if (session.role === "teacher" && String(existing[0].teacher_id ?? "") !== session.id) {
    return NextResponse.json({ error: "Permission denied" }, { status: 403 });
  }

  await sql`DELETE FROM attendance WHERE id = ${id}`;
  return NextResponse.json({ ok: true });
}
