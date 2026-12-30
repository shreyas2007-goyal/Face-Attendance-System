import type { RecognitionSettings } from "@/types/attendance";

const SETTINGS_KEY = "fasr_settings_v1";

export const DEFAULT_SETTINGS: RecognitionSettings = {
  closingTime: "09:30",
  distanceThreshold: 0.52,
  detector: "tiny",
  showLandmarks: false,
  autoMarkAttendance: true,
  captureTarget: 10,
  theme: "dark",
};

function isValidTime(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function loadSettings(): RecognitionSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<RecognitionSettings>;
    return {
      closingTime: isValidTime(parsed.closingTime)
        ? parsed.closingTime
        : DEFAULT_SETTINGS.closingTime,
      distanceThreshold:
        typeof parsed.distanceThreshold === "number" &&
        parsed.distanceThreshold >= 0.35 &&
        parsed.distanceThreshold <= 0.75
          ? parsed.distanceThreshold
          : DEFAULT_SETTINGS.distanceThreshold,
      detector: parsed.detector === "ssd" ? "ssd" : "tiny",
      showLandmarks: Boolean(parsed.showLandmarks),
      autoMarkAttendance:
        typeof parsed.autoMarkAttendance === "boolean"
          ? parsed.autoMarkAttendance
          : DEFAULT_SETTINGS.autoMarkAttendance,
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
