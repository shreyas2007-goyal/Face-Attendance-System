import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  generateSaltHex,
  getServerSession,
  hashPasswordServer,
  recordServerAudit,
} from "@/lib/server/auth";
import { createId, getSql } from "@/lib/server/db";
import { loadGlobalSettings, mapStudentRow } from "@/lib/server/queries";

const schema = z.object({
  name: z.string().trim().min(1).max(120),
  registration: z.string().trim().min(1).max(64),
  roll: z.string().trim().min(1).max(48),
  department: z.string().trim().max(80).optional().default(""),
  branch: z.string().trim().max(80).optional().default(""),
  section: z.string().trim().max(32).optional().default(""),
  batch: z.string().trim().max(32).optional().default(""),
  classIds: z.array(z.string().max(80)).max(100).optional().default([]),
  loginPassword: z.string().max(200).optional(),
});

export async function POST(req: NextRequest) {
  const session = await getServerSession();
  if (!session || session.role === "student") {
    return NextResponse.json({ error: "Permission denied" }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid student details" },
      { status: 400 }
    );
  }

  const cleanPass = parsed.data.loginPassword?.trim() ?? "";
  if (cleanPass && cleanPass.length < 6) {
    return NextResponse.json(
      { error: "Student login password must be at least 6 characters" },
      { status: 400 }
    );
  }

  const sql = getSql();
  const id = createId();
  const cleanReg = parsed.data.registration;
  const cleanUser = cleanReg.toLowerCase();

  try {
    if (cleanPass) {
      const existingUsers = await sql`
        SELECT id FROM users WHERE LOWER(username) = ${cleanUser} LIMIT 1
      `;
      if (existingUsers.length > 0) {
        return NextResponse.json(
          { error: "A login account already exists for this registration number" },
          { status: 409 }
        );
      }
    }

    const classIds = Array.from(new Set(parsed.data.classIds));
    const rows = await sql`
      INSERT INTO students (
        id, name, registration, department, branch, section, batch, roll,
        class_ids, registered_by_name, registered_by_role, registered_by_id
      )
      VALUES (
        ${id},
        ${parsed.data.name},
        ${cleanReg},
        ${parsed.data.department},
        ${parsed.data.branch},
        ${parsed.data.section},
        ${parsed.data.batch},
        ${parsed.data.roll},
        ${classIds}::text[],
        ${session.displayName},
        ${session.role},
        ${session.id}
      )
      RETURNING *
    `;

    if (cleanPass) {
      const salt = generateSaltHex();
      const passwordHash = await hashPasswordServer(cleanPass, salt);
      await sql`
        INSERT INTO users (id, username, role, display_name, department, linked_student_id, must_change_password, salt, password_hash)
        VALUES (${createId()}, ${cleanUser}, 'student', ${parsed.data.name}, ${parsed.data.department}, ${id}, TRUE, ${salt}, ${passwordHash})
      `;
    }

    const created = mapStudentRow(rows[0] as Record<string, unknown>);
    const settings = await loadGlobalSettings().catch(() => null);
    await recordServerAudit({
      actorName: session.displayName,
      actorRole: session.role,
      action: "student_registered",
      targetName: created.name,
      details: `Reg ${created.registration} · Roll ${created.roll}${created.department ? ` · ${created.department}` : ""}${created.branch ? ` · ${created.branch}` : ""}${created.section ? ` · Sec ${created.section}` : ""}${created.batch ? ` · ${created.batch}` : ""}${cleanPass ? " · Login issued" : ""}`,
      timeZone: settings?.timeZone ?? "Asia/Kolkata",
    }).catch(() => {});

    return NextResponse.json({ student: created }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("unique") || msg.includes("duplicate")) {
      return NextResponse.json(
        { error: "Registration number already exists" },
        { status: 409 }
      );
    }
    console.error("Add student error:", err);
    return NextResponse.json({ error: "Failed to add student" }, { status: 500 });
  }
}
