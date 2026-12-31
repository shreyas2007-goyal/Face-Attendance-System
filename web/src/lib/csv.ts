import type {
  AttendanceRecord,
  ClassSession,
  Student,
  TimeFormat,
} from "@/types/attendance";
import { formatDisplayTime, formatEntryDelta } from "@/lib/date";

/**
 * Prevents spreadsheet formula injection (CWE-1236) when exported CSVs are opened
 * in Excel, LibreOffice Calc, or Google Sheets.
 */
function sanitizeCsvCell(value: string | number | undefined | null): string {
  const raw = String(value ?? "");
  const trimmedStart = raw.trimStart();
  const neutralized =
    trimmedStart.startsWith("=") ||
    trimmedStart.startsWith("+") ||
    trimmedStart.startsWith("-") ||
    trimmedStart.startsWith("@") ||
    raw.startsWith("\t") ||
    raw.startsWith("\r")
      ? `'${raw}`
      : raw;

  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportAttendanceCsv(
  records: AttendanceRecord[],
  options: {
    filename?: string;
    timeFormat?: TimeFormat;
    timeZoneLabel?: string;
  } = {}
) {
  const filename = options.filename ?? "attendance_records.csv";
  const timeFormat = options.timeFormat ?? "12h";
  const tzSuffix = options.timeZoneLabel ? ` ${options.timeZoneLabel}` : "";
  const header = [
    "Student Name",
    "Class",
    "Date",
    "Entry Time",
    "Class Window",
    "Delta",
    "Status",
  ];
  const rows = records.map((r) => [
    sanitizeCsvCell(r.studentName),
    sanitizeCsvCell(r.className || "General"),
    sanitizeCsvCell(r.attendanceDate),
    sanitizeCsvCell(`${formatDisplayTime(r.attendanceTime, timeFormat, true)}${tzSuffix}`),
    sanitizeCsvCell(
      r.scheduledEntryTime && r.closingTime
        ? `${formatDisplayTime(r.scheduledEntryTime, timeFormat, false)} - ${formatDisplayTime(r.closingTime, timeFormat, false)}`
        : r.closingTime
          ? `Cutoff ${formatDisplayTime(r.closingTime, timeFormat, false)}`
          : "—"
    ),
    sanitizeCsvCell(formatEntryDelta(r.deltaMinutes)),
    sanitizeCsvCell(r.status),
  ]);
  const csv = [header.join(","), ...rows.map((row) => row.join(","))].join("\r\n");
  triggerDownload(`\uFEFF${csv}`, filename, "text/csv;charset=utf-8;");
}

export function exportStudentsCsv(
  students: Student[],
  classes: ClassSession[],
  sampleCountMap: Map<string, number>,
  filename = "registered_students.csv"
) {
  const classMap = new Map(classes.map((c) => [c.id, `${c.name} (${c.section || c.code})`]));
  const header = [
    "Name",
    "Registration No",
    "Roll Number",
    "Department",
    "Branch",
    "Section",
    "Batch",
    "Classes",
    "Face Samples",
  ];
  const rows = students.map((s) => [
    sanitizeCsvCell(s.name),
    sanitizeCsvCell(s.registration),
    sanitizeCsvCell(s.roll),
    sanitizeCsvCell(s.department),
    sanitizeCsvCell(s.branch),
    sanitizeCsvCell(s.section),
    sanitizeCsvCell(s.batch),
    sanitizeCsvCell(
      (s.classIds ?? [])
        .map((id) => classMap.get(id))
        .filter(Boolean)
        .join("; ")
    ),
    sanitizeCsvCell(sampleCountMap.get(s.id) ?? 0),
  ]);
  const csv = [header.join(","), ...rows.map((row) => row.join(","))].join("\r\n");
  triggerDownload(`\uFEFF${csv}`, filename, "text/csv;charset=utf-8;");
}

export function downloadJson(data: unknown, filename: string) {
  triggerDownload(JSON.stringify(data, null, 2), filename, "application/json;charset=utf-8;");
}
