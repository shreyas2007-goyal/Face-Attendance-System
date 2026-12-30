import type { AttendanceRecord, Student } from "@/types/attendance";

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

/**
 * Matches Python attendance.py CSV export headers verbatim:
 * Student Name, Date, Time, Status
 */
export function exportAttendanceCsv(records: AttendanceRecord[], filename = "attendance_records.csv") {
  const header = ["Student Name", "Date", "Time", "Status"];
  const rows = records.map((r) => [
    sanitizeCsvCell(r.studentName),
    sanitizeCsvCell(r.attendanceDate),
    sanitizeCsvCell(r.attendanceTime),
    sanitizeCsvCell(r.status),
  ]);
  const csv = [header.join(","), ...rows.map((row) => row.join(","))].join("\r\n");
  triggerDownload(`\uFEFF${csv}`, filename, "text/csv;charset=utf-8;");
}

export function exportStudentsCsv(
  students: Student[],
  sampleCountMap: Map<string, number>,
  filename = "registered_students.csv"
) {
  const header = [
    "Name",
    "Registration No",
    "Roll Number",
    "Department",
    "Branch",
    "Section",
    "Batch",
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
    sanitizeCsvCell(sampleCountMap.get(s.id) ?? 0),
  ]);
  const csv = [header.join(","), ...rows.map((row) => row.join(","))].join("\r\n");
  triggerDownload(`\uFEFF${csv}`, filename, "text/csv;charset=utf-8;");
}

export function downloadJson(data: unknown, filename: string) {
  triggerDownload(JSON.stringify(data, null, 2), filename, "application/json;charset=utf-8;");
}
