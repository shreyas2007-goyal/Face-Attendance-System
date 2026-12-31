import type { AttendanceStatus, TimeFormat } from "@/types/attendance";

export const TIMEZONE_OPTIONS: Array<{
  value: string;
  label: string;
  short: string;
}> = [
  { value: "Asia/Kolkata", label: "India Standard Time (IST · UTC+05:30)", short: "IST" },
  { value: "local", label: "Device local time", short: "Local" },
  { value: "UTC", label: "Coordinated Universal Time (UTC)", short: "UTC" },
  { value: "Asia/Dubai", label: "Gulf Standard Time (GST · UTC+04:00)", short: "GST" },
  { value: "Asia/Singapore", label: "Singapore Time (SGT · UTC+08:00)", short: "SGT" },
  { value: "Europe/London", label: "London (GMT/BST)", short: "UK" },
  { value: "America/New_York", label: "Eastern Time (US)", short: "ET" },
];

export function getTimeZoneShortLabel(timeZone: string = "Asia/Kolkata"): string {
  const found = TIMEZONE_OPTIONS.find((opt) => opt.value === timeZone);
  return found ? found.short : timeZone;
}

export interface ZonedDateParts {
  dmy: string; // DD-MM-YYYY
  iso: string; // YYYY-MM-DD
  hm: string; // HH:MM (24h)
  hms: string; // HH:MM:SS (24h)
  minutes: number;
}

export function getZonedDateParts(
  timeZone: string = "Asia/Kolkata",
  date: Date = new Date()
): ZonedDateParts {
  const resolvedTz =
    !timeZone || timeZone === "local"
      ? undefined
      : timeZone;

  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: resolvedTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes, fallback: string) =>
    parts.find((p) => p.type === type)?.value ?? fallback;

  const day = pick("day", "01");
  const month = pick("month", "01");
  const year = pick("year", "2026");
  const rawHour = pick("hour", "00");
  const hour = rawHour === "24" ? "00" : rawHour;
  const minute = pick("minute", "00");
  const second = pick("second", "00");

  return {
    dmy: `${day}-${month}-${year}`,
    iso: `${year}-${month}-${day}`,
    hm: `${hour}:${minute}`,
    hms: `${hour}:${minute}:${second}`,
    minutes: Number(hour) * 60 + Number(minute),
  };
}

export function formatDateDMY(
  date: Date = new Date(),
  timeZone: string = "Asia/Kolkata"
): string {
  return getZonedDateParts(timeZone, date).dmy;
}

export function formatTimeHMS(
  date: Date = new Date(),
  timeZone: string = "Asia/Kolkata"
): string {
  return getZonedDateParts(timeZone, date).hms;
}

export function formatTimeHM(
  date: Date = new Date(),
  timeZone: string = "Asia/Kolkata"
): string {
  return getZonedDateParts(timeZone, date).hm;
}

export function formatDateISO(
  date: Date = new Date(),
  timeZone: string = "Asia/Kolkata"
): string {
  return getZonedDateParts(timeZone, date).iso;
}

/**
 * Formats canonical 24h "HH:MM" or "HH:MM:SS" strings into either
 * standard 12-hour AM/PM ("09:00 AM", "09:14:22 AM") or 24-hour ("09:00", "09:14:22").
 */
export function formatDisplayTime(
  time24: string,
  timeFormat: TimeFormat = "12h",
  includeSeconds?: boolean
): string {
  if (!time24 || !/^\d{2}:\d{2}(:\d{2})?$/.test(time24)) return time24;
  const [hStr, mStr, sStr] = time24.split(":");
  const h24 = Number(hStr);
  const showSec = includeSeconds ?? sStr !== undefined;
  const secPart = showSec && sStr !== undefined ? `:${sStr}` : "";

  if (timeFormat === "24h") {
    return `${hStr}:${mStr}${secPart}`;
  }

  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const h12Str = String(h12).padStart(2, "0");
  return `${h12Str}:${mStr}${secPart} ${period}`;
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
  timeHM?: string,
  timeZone: string = "Asia/Kolkata"
): AttendanceStatus {
  const currentHM = timeHM && isValidHHMM(timeHM) ? timeHM : formatTimeHM(new Date(), timeZone);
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
  timeZone: string = "Asia/Kolkata",
  now: Date = new Date()
): ClassWindowInfo {
  const safeEntry = isValidHHMM(entryTime) ? entryTime : "09:00";
  const safeClosing = isValidHHMM(closingTime) ? closingTime : "09:15";
  const nowMin = getZonedDateParts(timeZone, now).minutes;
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

export function getLastNDatesDMY(
  days: number,
  timeZone: string = "Asia/Kolkata"
): string[] {
  const list: string[] = [];
  const base = Date.now();
  for (let i = days - 1; i >= 0; i--) {
    list.push(getZonedDateParts(timeZone, new Date(base - i * 86_400_000)).dmy);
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
