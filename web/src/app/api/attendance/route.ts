import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  computeEntryDeltaMinutes,
  evaluateAttendanceStatus,
  formatDateDMY,
  formatTimeHMS,
  isValidHHMM,
} from "@/lib/date";
import { getServerSession, recordServerAudit } from "@/lib/server/auth";
import { createId, getSql } from "@/lib/server/db";
import { loadGlobalSettings, mapAttendanceRow } from "@/lib/server/queries";

const schema = z.object({
  studentId: z.string().max(80).optional(),
  studentName: z.string().trim().min(1).max(120),
  classId: z.string().max(80).optional().default("general"),
  className: z.string().max(80).optional().default("General"),
  teacherId: z.string().max(80).optional(),
  teacherName: z.string().max(100).optional(),
  scheduledEntryTime: z.string().optional(),
  closingTime: z.string().optional(),
  date: z.string().regex(/^\d{2}-\d{2}-\d{4}$/).optional(),
  time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).optional(),
  status: z.enum(["Present", "Late", "Absent"]).optional(),
  upsert: z.boolean().optional(),
  confidence: z.number().min(0).max(100).optional(),
  source: z.enum(["webcam", "photo", "manual", "student_portal"]),
});

export async function POST(req: NextRequest) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid attendance payload" },
      { status: 400 }
    );
  }

  const sql = getSql();
  const settings = await loadGlobalSettings();
  const tz = settings.timeZone || "Asia/Kolkata";

  let studentId = parsed.data.studentId;
  let studentName = parsed.data.studentName;
  let source = parsed.data.source;

  if (session.role === "student") {
    if (!session.linkedStudentId) {
      return NextResponse.json({ error: "No linked student profile" }, { status: 403 });
    }
    const sRows = await sql`SELECT id, name FROM students WHERE id = ${session.linkedStudentId} LIMIT 1`;
    if (sRows.length === 0) {
      return NextResponse.json({ error: "Student profile missing" }, { status: 404 });
    }
    studentId = String(sRows[0].id);
    studentName = String(sRows[0].name);
    source = "student_portal";
  }

  let classId = parsed.data.classId || "general";
  let className = parsed.data.className || "General";
  let teacherId = parsed.data.teacherId ?? null;
  let teacherName = parsed.data.teacherName ?? null;
  let scheduledEntryTime = isValidHHMM(parsed.data.scheduledEntryTime)
    ? parsed.data.scheduledEntryTime
    : settings.entryTime;
  let closingTime = isValidHHMM(parsed.data.closingTime)
    ? parsed.data.closingTime
    : settings.closingTime;

  if (classId !== "general") {
    const clsRows = await sql`SELECT * FROM classes WHERE id = ${classId} LIMIT 1`;
    if (clsRows.length > 0) {
      const cls = clsRows[0] as Record<string, unknown>;
      if (session.role === "teacher" && String(cls.teacher_id) !== session.id) {
        return NextResponse.json(
          { error: "Cannot mark attendance for another teacher's class" },
          { status: 403 }
        );
      }
      classId = String(cls.id);
      className = `${String(cls.name)}${cls.section ? ` (${String(cls.section)})` : ""}`;
      teacherId = String(cls.teacher_id);
      teacherName = String(cls.teacher_name);
      scheduledEntryTime = String(cls.entry_time);
      closingTime = String(cls.closing_time);
    }
  }

  const now = new Date();
  const attendanceDate =
    session.role !== "student" && parsed.data.date
      ? parsed.data.date
      : formatDateDMY(now, tz);

  // Admin/Teacher marking a student Absent removes any Present/Late row for that date+class
  if (session.role !== "student" && parsed.data.status === "Absent") {
    await sql`
      DELETE FROM attendance
      WHERE student_name = ${studentName}
        AND attendance_date = ${attendanceDate}
        AND class_id = ${classId}
    `;
    await recordServerAudit({
      actorName: session.displayName,
      actorRole: session.role,
      action: "attendance_marked",
      targetName: studentName,
      details: `${className} · Marked Absent for ${attendanceDate} (${source})`,
      timeZone: tz,
    }).catch(() => {});
    return NextResponse.json({ created: false, absent: true });
  }

  // Students cannot spoof entry time; server uses authoritative clock.
  const attendanceTime =
    session.role !== "student" && source === "manual" && parsed.data.time
      ? parsed.data.time.length === 5
        ? `${parsed.data.time}:00`
        : parsed.data.time
      : formatTimeHMS(now, tz);

  const deltaMinutes = computeEntryDeltaMinutes(attendanceTime, scheduledEntryTime);
  const status =
    session.role !== "student" &&
    source === "manual" &&
    (parsed.data.status === "Present" || parsed.data.status === "Late")
      ? parsed.data.status
      : evaluateAttendanceStatus(closingTime, attendanceTime.slice(0, 5), tz);

  const existing = await sql`
    SELECT * FROM attendance
    WHERE student_name = ${studentName}
      AND attendance_date = ${attendanceDate}
      AND class_id = ${classId}
    LIMIT 1
  `;
  if (existing.length > 0) {
    if (session.role !== "student" && parsed.data.upsert) {
      const updated = await sql`
        UPDATE attendance
        SET status = ${status},
            attendance_time = ${attendanceTime},
            delta_minutes = ${deltaMinutes},
            source = ${source}
        WHERE id = ${String(existing[0].id)}
        RETURNING *
      `;
      const record = mapAttendanceRow(updated[0] as Record<string, unknown>);
      await recordServerAudit({
        actorName: session.displayName,
        actorRole: session.role,
        action: "attendance_marked",
        targetName: record.studentName,
        details: `${record.className} · Changed to ${record.status} for ${attendanceDate}`,
        timeZone: tz,
      }).catch(() => {});
      return NextResponse.json({ created: true, record });
    }
    return NextResponse.json({
      created: false,
      record: mapAttendanceRow(existing[0] as Record<string, unknown>),
    });
  }

  const id = createId();
  const inserted = await sql`
    INSERT INTO attendance (
      id, student_id, student_name, class_id, class_name, teacher_id, teacher_name,
      attendance_date, attendance_time, scheduled_entry_time, closing_time,
      delta_minutes, status, confidence, source, created_at
    )
    VALUES (
      ${id}, ${studentId ?? null}, ${studentName}, ${classId}, ${className},
      ${teacherId}, ${teacherName}, ${attendanceDate}, ${attendanceTime},
      ${scheduledEntryTime}, ${closingTime}, ${deltaMinutes}, ${status},
      ${parsed.data.confidence ?? null}, ${source}, ${Date.now()}
    )
    ON CONFLICT (student_name, attendance_date, class_id) DO NOTHING
    RETURNING *
  `;

  if (inserted.length === 0) {
    const reread = await sql`
      SELECT * FROM attendance
      WHERE student_name = ${studentName}
        AND attendance_date = ${attendanceDate}
        AND class_id = ${classId}
      LIMIT 1
    `;
    return NextResponse.json({
      created: false,
      record: mapAttendanceRow(reread[0] as Record<string, unknown>),
    });
  }

  const record = mapAttendanceRow(inserted[0] as Record<string, unknown>);
  await recordServerAudit({
    actorName: session.displayName,
    actorRole: session.role,
    action: "attendance_marked",
    targetName: record.studentName,
    details: `${record.className} · ${record.status} at ${record.attendanceTime} (${source})`,
    timeZone: tz,
  }).catch(() => {});

  return NextResponse.json({ created: true, record }, { status: 201 });
}
