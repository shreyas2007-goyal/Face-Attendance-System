export type AppTab =
  | "overview"
  | "recognize"
  | "classes"
  | "students"
  | "attendance"
  | "settings";

export type AttendanceStatus = "Present" | "Late";

export type DetectorBackend = "tiny" | "ssd";

export type TinyInputSize = 320 | 416;

export type TimeFormat = "12h" | "24h";

export interface ClassSession {
  id: string;
  name: string;
  code: string;
  department: string;
  section: string;
  room: string;
  entryTime: string; // HH:MM scheduled start
  closingTime: string; // HH:MM cutoff for Present vs Late
  createdAt: string;
  isSample?: boolean;
}

export interface Student {
  id: string;
  name: string;
  registration: string;
  department: string;
  branch: string;
  section: string;
  batch: string;
  roll: string;
  classIds: string[];
  createdAt: string;
  isSample?: boolean;
}

export interface FaceSample {
  id: string;
  studentId: string;
  descriptor: number[];
  thumbnail: string;
  poseLabel: string;
  capturedAt: string;
}

export interface AttendanceRecord {
  id: string;
  studentId?: string;
  studentName: string;
  classId: string;
  className: string;
  attendanceDate: string; // DD-MM-YYYY
  attendanceTime: string; // HH:MM:SS exact entry time
  scheduledEntryTime?: string; // HH:MM class start
  closingTime?: string; // HH:MM class cutoff
  deltaMinutes?: number; // actual entry minus scheduledEntryTime
  status: AttendanceStatus;
  confidence?: number;
  source: "webcam" | "photo" | "manual" | "sample";
  isSample?: boolean;
  createdAt: number;
}

export interface RecognitionSettings {
  closingTime: string; // fallback cutoff when no class is selected
  entryTime: string; // fallback entry time when no class is selected
  timeZone: string; // IANA timezone, default "Asia/Kolkata" (IST) or "local"
  timeFormat: TimeFormat; // "12h" AM/PM or "24h"
  activeClassId: string; // "" = General window
  matchOnlyActiveClass: boolean;
  distanceThreshold: number;
  detector: DetectorBackend;
  tinyInputSize: TinyInputSize;
  showLandmarks: boolean;
  autoMarkAttendance: boolean;
  soundEnabled: boolean;
  hideUnknownInProjector: boolean;
  kioskPinHash: string; // SHA-256 hex digest of optional 4-digit PIN
  captureTarget: 10 | 25 | 50;
  theme: "dark" | "light";
}

export interface EnrolledProfile {
  student: Student;
  samples: FaceSample[];
  centroid: Float32Array;
}

export interface DetectedFaceBox {
  x: number;
  y: number;
  width: number;
  height: number;
  score: number;
  landmarks: Array<{ x: number; y: number }>;
  descriptor: Float32Array;
}

export interface MatchResult {
  matched: boolean;
  student: Student | null;
  distance: number;
  confidence: number;
  label: string;
}

export interface SessionEvent {
  id: string;
  studentName: string;
  registration?: string;
  className: string;
  status: AttendanceStatus | "Already marked" | "Recognized" | "Unknown";
  confidence: number;
  distance: number;
  timestamp: string;
  deltaMinutes?: number;
  source: "webcam" | "photo";
}

export interface BackupPayload {
  schemaVersion: 2;
  exportedAt: string;
  classes: ClassSession[];
  students: Student[];
  faceSamples: FaceSample[];
  attendance: AttendanceRecord[];
}
