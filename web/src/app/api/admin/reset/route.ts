import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/server/auth";
import { getSql } from "@/lib/server/db";

export async function POST() {
  const session = await getServerSession("admin");
  if (!session) {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  }
  const sql = getSql();
  // Clears operational records while preserving admin & faculty login accounts
  await sql`DELETE FROM attendance`;
  await sql`DELETE FROM face_samples`;
  await sql`DELETE FROM students`;
  await sql`DELETE FROM classes`;
  await sql`DELETE FROM audit_logs`;
  await sql`DELETE FROM users WHERE role = 'student'`;

  return NextResponse.json({ ok: true });
}
