import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  generateSaltHex,
  getServerSession,
  hashPasswordServer,
  recordServerAudit,
} from "@/lib/server/auth";
import { createId, getSql } from "@/lib/server/db";
import { loadGlobalSettings } from "@/lib/server/queries";

const rowSchema = z.object({
  name: z.string().trim().min(1).max(120),
  roll: z.string().trim().max(48).optional().default(""),
  registration: z.string().trim().max(64).optional().default(""),
  password: z.string().max(200).optional().default(""),
  department: z.string().trim().max(80).optional().default(""),
  branch: z.string().trim().max(80).optional().default(""),
  section: z.string().trim().max(32).optional().default(""),
  batch: z.string().trim().max(32).optional().default(""),
});

const bulkSchema = z.object({
  defaultPassword: z.string().min(6, "Default starter password must be at least 6 characters").max(200),
  classIds: z.array(z.string().max(80)).max(100).optional().default([]),
  rows: z.array(rowSchema).min(1, "Add at least one student row").max(500),
});

export async function POST(req: NextRequest) {
  const session = await getServerSession();
  if (!session || session.role === "student") {
    return NextResponse.json({ error: "Permission denied" }, { status: 403 });
  }

  const parsed = bulkSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid bulk import payload" },
      { status: 400 }
    );
  }

  const sql = getSql();
  const classIds = Array.from(new Set(parsed.data.classIds));

  const [existingStudents, existingUsers] = await Promise.all([
    sql`SELECT registration FROM students`,
    sql`SELECT LOWER(username) AS username FROM users`,
  ]);

  const seenRegs = new Set(
    existingStudents.map((r) => String(r.registration).toLowerCase())
  );
  const seenUsers = new Set(
    existingUsers.map((u) => String(u.username).toLowerCase())
  );

  // Cache hashed default password once if many rows share it (with unique per-user salt still recommended,
  // but computing 100k PBKDF2 per student is fast in Node: ~5ms/student; up to 500 = ~2.5s)
  let created = 0;
  let skipped = 0;
  const skippedReasons: string[] = [];

  for (const row of parsed.data.rows) {
    const cleanName = row.name.trim();
    const cleanReg = (row.registration.trim() || row.roll.trim()).slice(0, 64);
    const cleanRoll = (row.roll.trim() || row.registration.trim()).slice(0, 48);
    const rawPass = row.password.trim() || parsed.data.defaultPassword.trim();

    if (!cleanName || !cleanReg || !cleanRoll) {
      skipped += 1;
      skippedReasons.push(`${cleanName || "Row"}: missing name or roll/registration`);
      continue;
    }
    if (rawPass.length < 6) {
      skipped += 1;
      skippedReasons.push(`${cleanName}: password must be 6+ chars`);
      continue;
    }

    const regLower = cleanReg.toLowerCase();
    if (seenRegs.has(regLower) || seenUsers.has(regLower)) {
      skipped += 1;
      skippedReasons.push(`${cleanReg}: already exists`);
      continue;
    }

    const studentId = createId();
    const salt = generateSaltHex();
    const passwordHash = await hashPasswordServer(rawPass, salt);

    await sql`
      INSERT INTO students (
        id, name, registration, department, branch, section, batch, roll,
        class_ids, registered_by_name, registered_by_role, registered_by_id
      )
      VALUES (
        ${studentId},
        ${cleanName},
        ${cleanReg},
        ${row.department},
        ${row.branch},
        ${row.section},
        ${row.batch},
        ${cleanRoll},
        ${classIds}::text[],
        ${session.displayName},
        ${session.role},
        ${session.id}
      )
    `;

    await sql`
      INSERT INTO users (
        id, username, role, display_name, department, linked_student_id,
        must_change_password, salt, password_hash
      )
      VALUES (
        ${createId()},
        ${regLower},
        'student',
        ${cleanName},
        ${row.department},
        ${studentId},
        TRUE,
        ${salt},
        ${passwordHash}
      )
    `;

    seenRegs.add(regLower);
    seenUsers.add(regLower);
    created += 1;
  }

  const settings = await loadGlobalSettings().catch(() => null);
  await recordServerAudit({
    actorName: session.displayName,
    actorRole: session.role,
    action: "student_registered",
    targetName: `${created} students`,
    details: `Bulk CSV import: ${created} enrolled (${skipped} skipped) · Initial password change required`,
    timeZone: settings?.timeZone ?? "Asia/Kolkata",
  }).catch(() => {});

  return NextResponse.json(
    { created, skipped, skippedReasons: skippedReasons.slice(0, 10) },
    { status: 201 }
  );
}
