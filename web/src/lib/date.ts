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

export function isValidHHMM(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function timeToMinutes(hhmmOrHms: string): number {
  const parts = hhmmOrHms.split(":");
  const h = Number(parts[0] ?? 0);
  const m = Number(parts[1] ?? 0);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

export function computeEntryDeltaMinutes(
  actualTime: string,
  scheduledEntryTime: string
): number {
  const safeEntry = isValidHHMM(scheduledEntryTime) ? scheduledEntryTime : "09:00";
  return timeToMinutes(actualTime) - timeToMinutes(safeEntry);
}

export function formatEntryDelta(deltaMinutes?: number): string {
  if (typeof deltaMinutes !== "number" || !Number.isFinite(deltaMinutes)) {
    return "—";
  }
  if (deltaMinutes === 0) return "On time";
  if (deltaMinutes < 0) return `${Math.abs(deltaMinutes)}m early`;
  return `+${deltaMinutes}m after entry`;
}

export function evaluateAttendanceStatus(
  closingTime: string,
  timeHM?: string
): AttendanceStatus {
  const currentHM = timeHM && isValidHHMM(timeHM) ? timeHM : formatTimeHM();
  const safeClosing = isValidHHMM(closingTime) ? closingTime : "09:30";
  return currentHM <= safeClosing ? "Present" : "Late";
}

export interface ClassWindowInfo {
  status: AttendanceStatus;
  phase: "early" | "open" | "late";
  deltaFromEntry: number;
  minutesToCutoff: number;
  label: string;
}

export function evaluateClassWindow(
  entryTime: string,
  closingTime: string,
  now: Date = new Date()
): ClassWindowInfo {
  const safeEntry = isValidHHMM(entryTime) ? entryTime : "09:00";
  const safeClosing = isValidHHMM(closingTime) ? closingTime : "09:15";
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const entryMin = timeToMinutes(safeEntry);
  const cutoffMin = timeToMinutes(safeClosing);

  const deltaFromEntry = nowMin - entryMin;
  const minutesToCutoff = cutoffMin - nowMin;

  if (nowMin < entryMin) {
    return {
      status: "Present",
      phase: "early",
      deltaFromEntry,
      minutesToCutoff,
      label: `Entry in ${entryMin - nowMin}m`,
    };
  }
  if (nowMin <= cutoffMin) {
    return {
      status: "Present",
      phase: "open",
      deltaFromEntry,
      minutesToCutoff,
      label: minutesToCutoff === 0 ? "Final minute" : `${minutesToCutoff}m left`,
    };
  }
  return {
    status: "Late",
    phase: "late",
    deltaFromEntry,
    minutesToCutoff,
    label: `+${nowMin - cutoffMin}m past cutoff`,
  };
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
