import type { AttendanceStatus } from "@/types/attendance";

export function formatDateDMY(date: Date = new Date()): string {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  return `${day}-${month}-${year}`;
}

export function formatTimeHMS(date: Date = new Date()): string {
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const seconds = String(date.getSeconds()).padStart(2, "0");
  return `${hours}:${minutes}:${seconds}`;
}

export function formatTimeHM(date: Date = new Date()): string {
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

export function formatDateISO(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isoToDMY(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

export function dmyToShortLabel(dmy: string): string {
  const parts = dmy.split("-");
  if (parts.length !== 3) return dmy;
  const day = Number(parts[0]);
  const month = Number(parts[1]) - 1;
  const year = Number(parts[2]);
  const date = new Date(year, month, day);
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

export function evaluateAttendanceStatus(
  closingTime: string,
  now: Date = new Date()
): AttendanceStatus {
  const currentHM = formatTimeHM(now);
  const safeClosing = /^\d{2}:\d{2}$/.test(closingTime) ? closingTime : "09:30";
  // Matches Python attendance.py: if current_time_str <= closing_time -> "Present" else "Late"
  return currentHM <= safeClosing ? "Present" : "Late";
}

export function getLastNDatesDMY(days: number): string[] {
  const list: string[] = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    list.push(formatDateDMY(d));
  }
  return list;
}

export function getInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return "ST";
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}
