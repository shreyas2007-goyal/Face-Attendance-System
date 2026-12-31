import type { RecognitionSettings } from "@/types/attendance";
import { isValidHHMM, TIMEZONE_OPTIONS } from "@/lib/date";

const SETTINGS_KEY = "fasr_settings_v1";
const ALLOWED_TIMEZONES = new Set(TIMEZONE_OPTIONS.map((o) => o.value));

export const DEFAULT_SETTINGS: RecognitionSettings = {
  entryTime: "09:00",
  closingTime: "09:30",
  timeZone: "Asia/Kolkata",
  timeFormat: "12h",
  activeClassId: "",
  matchOnlyActiveClass: false,
  distanceThreshold: 0.52,
  detector: "tiny",
  tinyInputSize: 320,
  showLandmarks: false,
  autoMarkAttendance: true,
  soundEnabled: true,
  hideUnknownInProjector: false,
  kioskPinHash: "",
  captureTarget: 10,
  theme: "dark",
};

export function loadSettings(): RecognitionSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<RecognitionSettings>;
    return {
      entryTime: isValidHHMM(parsed.entryTime)
        ? parsed.entryTime
        : DEFAULT_SETTINGS.entryTime,
      closingTime: isValidHHMM(parsed.closingTime)
        ? parsed.closingTime
        : DEFAULT_SETTINGS.closingTime,
      timeZone:
        typeof parsed.timeZone === "string" && ALLOWED_TIMEZONES.has(parsed.timeZone)
          ? parsed.timeZone
          : DEFAULT_SETTINGS.timeZone,
      timeFormat: parsed.timeFormat === "24h" ? "24h" : "12h",
      activeClassId:
        typeof parsed.activeClassId === "string"
          ? parsed.activeClassId.slice(0, 80)
          : "",
      matchOnlyActiveClass: Boolean(parsed.matchOnlyActiveClass),
      distanceThreshold:
        typeof parsed.distanceThreshold === "number" &&
        parsed.distanceThreshold >= 0.35 &&
        parsed.distanceThreshold <= 0.75
          ? parsed.distanceThreshold
          : DEFAULT_SETTINGS.distanceThreshold,
      detector: parsed.detector === "ssd" ? "ssd" : "tiny",
      tinyInputSize: parsed.tinyInputSize === 416 ? 416 : 320,
      showLandmarks: Boolean(parsed.showLandmarks),
      autoMarkAttendance:
        typeof parsed.autoMarkAttendance === "boolean"
          ? parsed.autoMarkAttendance
          : DEFAULT_SETTINGS.autoMarkAttendance,
      soundEnabled:
        typeof parsed.soundEnabled === "boolean"
          ? parsed.soundEnabled
          : DEFAULT_SETTINGS.soundEnabled,
      hideUnknownInProjector: Boolean(parsed.hideUnknownInProjector),
      kioskPinHash:
        typeof parsed.kioskPinHash === "string" && /^[a-f0-9]{64}$/.test(parsed.kioskPinHash)
          ? parsed.kioskPinHash
          : "",
      captureTarget:
        parsed.captureTarget === 25 || parsed.captureTarget === 50
          ? parsed.captureTarget
          : 10,
      theme: parsed.theme === "light" ? "light" : "dark",
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: RecognitionSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}
