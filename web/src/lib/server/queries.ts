import type {
  AttendanceRecord,
  AttendanceStatus,
  AuditLogEntry,
  ClassSession,
  FaceSample,
  RecognitionSettings,
  SafeUser,
  Student,
} from "@/types/attendance";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { mapUserRow } from "@/lib/server/auth";
import { getSql } from "@/lib/server/db";

function toIso(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  return String(val ?? new Date().toISOString());
}

export function mapClassRow(row: Record<string, unknown>): ClassSession {
  return {
    id: String(row.id),
    name: String(row.name),
    code: String(row.code ?? ""),
    department: String(row.department ?? ""),
    section: String(row.section ?? ""),
    room: String(row.room ?? ""),
    teacherId: String(row.teacher_id),
    teacherName: String(row.teacher_name),
    entryTime: String(row.entry_time),
    closingTime: String(row.closing_time),
    createdAt: toIso(row.created_at),
  };
}

export function mapStudentRow(row: Record<string, unknown>): Student {
  return {
    id: String(row.id),
    name: String(row.name),
    registration: String(row.registration),
    department: String(row.department ?? ""),
    branch: String(row.branch ?? ""),
    section: String(row.section ?? ""),
    batch: String(row.batch ?? ""),
    roll: String(row.roll),
    classIds: Array.isArray(row.class_ids) ? row.class_ids.map(String) : [],
    registeredByName: String(row.registered_by_name),
    registeredByRole: row.registered_by_role as Student["registeredByRole"],
    registeredById: row.registered_by_id ? String(row.registered_by_id) : undefined,
    createdAt: toIso(row.created_at),
  };
}

export function mapSampleRow(row: Record<string, unknown>): FaceSample {
  return {
    id: String(row.id),
    studentId: String(row.student_id),
    descriptor: Array.isArray(row.descriptor) ? row.descriptor.map(Number) : [],
    thumbnail: String(row.thumbnail),
    poseLabel: String(row.pose_label ?? "Front"),
    capturedAt: toIso(row.captured_at),
  };
}

export function mapAttendanceRow(row: Record<string, unknown>): AttendanceRecord {
  return {
    id: String(row.id),
    studentId: row.student_id ? String(row.student_id) : undefined,
    studentName: String(row.student_name),
    classId: String(row.class_id),
    className: String(row.class_name),
    teacherId: row.teacher_id ? String(row.teacher_id) : undefined,
    teacherName: row.teacher_name ? String(row.teacher_name) : undefined,
    attendanceDate: String(row.attendance_date),
    attendanceTime: String(row.attendance_time),
    scheduledEntryTime: row.scheduled_entry_time ? String(row.scheduled_entry_time) : undefined,
    closingTime: row.closing_time ? String(row.closing_time) : undefined,
    deltaMinutes:
      row.delta_minutes !== null && row.delta_minutes !== undefined
        ? Number(row.delta_minutes)
        : undefined,
    status: row.status as AttendanceStatus,
    confidence:
      row.confidence !== null && row.confidence !== undefined
        ? Number(row.confidence)
        : undefined,
    source: row.source as AttendanceRecord["source"],
    createdAt: Number(row.created_at),
  };
}

export function mapAuditRow(row: Record<string, unknown>): AuditLogEntry {
  return {
    id: String(row.id),
    actorName: String(row.actor_name),
    actorRole: row.actor_role as AuditLogEntry["actorRole"],
    action: row.action as AuditLogEntry["action"],
    targetName: row.target_name ? String(row.target_name) : undefined,
    details: String(row.details),
    date: String(row.date),
    time: String(row.time),
    createdAt: Number(row.created_at),
  };
}

export async function loadGlobalSettings(): Promise<RecognitionSettings> {
  const sql = getSql();
  const rows = await sql`SELECT data FROM app_settings WHERE id = 'global' LIMIT 1`;
  if (rows.length === 0 || !rows[0].data) return { ...DEFAULT_SETTINGS };
  const raw = rows[0].data as Partial<RecognitionSettings>;
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    theme: raw.theme === "dark" ? "dark" : "light",
  };
}

function dmyToSortKey(dateDMY: string, timeHMS: string): string {
  const parts = dateDMY.split("-");
  const isoDate = parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : dateDMY;
  return `${isoDate}T${timeHMS}`;
}

export interface BootstrapPayload {
  user: SafeUser;
  users: SafeUser[];
  classes: ClassSession[];
  students: Student[];
  faceSamples: FaceSample[];
  attendance: AttendanceRecord[];
  auditLogs: AuditLogEntry[];
  settings: RecognitionSettings;
}

export async function loadScopedBootstrap(user: SafeUser): Promise<BootstrapPayload> {
  const sql = getSql();
  const settings = await loadGlobalSettings();

  if (user.role === "admin") {
    const [uRows, cRows, sRows, fRows, aRows, lRows] = await Promise.all([
      sql`SELECT id, username, role, display_name, department, linked_student_id, default_entry_time, default_closing_time, must_change_password, created_at FROM users ORDER BY created_at ASC`,
      sql`SELECT * FROM classes ORDER BY entry_time ASC, created_at ASC`,
      sql`SELECT * FROM students ORDER BY created_at DESC`,
      sql`SELECT * FROM face_samples ORDER BY captured_at ASC`,
      sql`SELECT * FROM attendance ORDER BY created_at DESC`,
      sql`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 500`,
    ]);
    const attendance = (aRows as Record<string, unknown>[])
      .map(mapAttendanceRow)
      .sort((a, b) => {
        const ka = dmyToSortKey(a.attendanceDate, a.attendanceTime);
        const kb = dmyToSortKey(b.attendanceDate, b.attendanceTime);
        if (ka !== kb) return kb.localeCompare(ka);
        return b.createdAt - a.createdAt;
      });
    return {
      user,
      users: (uRows as Record<string, unknown>[]).map(mapUserRow),
      classes: (cRows as Record<string, unknown>[]).map(mapClassRow),
      students: (sRows as Record<string, unknown>[]).map(mapStudentRow),
      faceSamples: (fRows as Record<string, unknown>[]).map(mapSampleRow),
      attendance,
      auditLogs: (lRows as Record<string, unknown>[]).map(mapAuditRow),
      settings,
    };
  }

  if (user.role === "teacher") {
    const cRows = await sql`
      SELECT * FROM classes WHERE teacher_id = ${user.id} ORDER BY entry_time ASC, created_at ASC
    `;
    const classes = (cRows as Record<string, unknown>[]).map(mapClassRow);
    const classIds = classes.map((c) => c.id);

    const sRows =
      classIds.length > 0
        ? await sql`
            SELECT * FROM students
            WHERE registered_by_id = ${user.id}
               OR class_ids && ${classIds}::text[]
            ORDER BY created_at DESC
          `
        : await sql`
            SELECT * FROM students
            WHERE registered_by_id = ${user.id}
            ORDER BY created_at DESC
          `;
    const students = (sRows as Record<string, unknown>[]).map(mapStudentRow);
    const studentIds = students.map((s) => s.id);

    const [fRows, aRows] = await Promise.all([
      studentIds.length > 0
        ? sql`SELECT * FROM face_samples WHERE student_id = ANY(${studentIds}::text[]) ORDER BY captured_at ASC`
        : Promise.resolve([]),
      classIds.length > 0
        ? sql`SELECT * FROM attendance WHERE teacher_id = ${user.id} OR class_id = ANY(${classIds}::text[]) ORDER BY created_at DESC`
        : sql`SELECT * FROM attendance WHERE teacher_id = ${user.id} ORDER BY created_at DESC`,
    ]);

    const attendance = (aRows as Record<string, unknown>[])
      .map(mapAttendanceRow)
      .sort((a, b) => {
        const ka = dmyToSortKey(a.attendanceDate, a.attendanceTime);
        const kb = dmyToSortKey(b.attendanceDate, b.attendanceTime);
        if (ka !== kb) return kb.localeCompare(ka);
        return b.createdAt - a.createdAt;
      });

    return {
      user,
      users: [user],
      classes,
      students,
      faceSamples: (fRows as Record<string, unknown>[]).map(mapSampleRow),
      attendance,
      auditLogs: [],
      settings: {
        ...settings,
        kioskPinHash: settings.kioskPinHash,
        entryTime: user.defaultEntryTime || settings.entryTime,
        closingTime: user.defaultClosingTime || settings.closingTime,
      },
    };
  }

  // Student strictly scoped to self
  const [cRows, sRows] = await Promise.all([
    sql`SELECT * FROM classes ORDER BY entry_time ASC, created_at ASC`,
    user.linkedStudentId
      ? sql`SELECT * FROM students WHERE id = ${user.linkedStudentId} LIMIT 1`
      : Promise.resolve([]),
  ]);

  const students = (sRows as Record<string, unknown>[]).map(mapStudentRow);
  const myStudent = students[0];

  const [fRows, aRows] = myStudent
    ? await Promise.all([
        sql`SELECT * FROM face_samples WHERE student_id = ${myStudent.id} ORDER BY captured_at ASC`,
        sql`SELECT * FROM attendance WHERE student_id = ${myStudent.id} OR student_name = ${myStudent.name} ORDER BY created_at DESC`,
      ])
    : [[], []];

  const attendance = (aRows as Record<string, unknown>[])
    .map(mapAttendanceRow)
    .sort((a, b) => {
      const ka = dmyToSortKey(a.attendanceDate, a.attendanceTime);
      const kb = dmyToSortKey(b.attendanceDate, b.attendanceTime);
      if (ka !== kb) return kb.localeCompare(ka);
      return b.createdAt - a.createdAt;
    });

  return {
    user,
    users: [user],
    classes: (cRows as Record<string, unknown>[]).map(mapClassRow),
    students,
    faceSamples: (fRows as Record<string, unknown>[]).map(mapSampleRow),
    attendance,
    auditLogs: [],
    settings: {
      ...settings,
      kioskPinHash: "", // Never leak admin kiosk PIN hash to students
    },
  };
}
