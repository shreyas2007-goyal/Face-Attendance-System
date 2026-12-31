import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/server/auth";
import { loadScopedBootstrap } from "@/lib/server/queries";

export async function GET() {
  const session = await getServerSession("admin");
  if (!session) {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  }
  const data = await loadScopedBootstrap(session);
  return NextResponse.json({
    schemaVersion: 4,
    exportedAt: new Date().toISOString(),
    users: data.users,
    classes: data.classes,
    students: data.students,
    faceSamples: data.faceSamples,
    attendance: data.attendance,
    auditLogs: data.auditLogs,
  });
}
