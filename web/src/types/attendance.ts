export type AppTab =
  | "overview"
  | "recognize"
  | "students"
  | "attendance"
  | "settings";

export type AttendanceStatus = "Present" | "Late";

export type DetectorBackend = "tiny" | "ssd";

export interface Student {
  id: string;
  name: string;
  registration: string;
  department: string;
  branch: string;
  section: string;
  batch: string;
  roll: string;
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
  attendanceDate: string; // DD-MM-YYYY (matches database.py)
  attendanceTime: string; // HH:MM:SS (matches database.py)
  status: AttendanceStatus;
  confidence?: number;
  source: "webcam" | "photo" | "manual" | "sample";
  isSample?: boolean;
  createdAt: number;
}

export interface RecognitionSettings {
  closingTime: string; // HH:MM, e.g. 09:30
  distanceThreshold: number; // Euclidean distance, default 0.52
  detector: DetectorBackend;
  showLandmarks: boolean;
  autoMarkAttendance: boolean;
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
  confidence: number; // 0-100
  label: string;
}

export interface SessionEvent {
  id: string;
  studentName: string;
  registration?: string;
  status: AttendanceStatus | "Already marked" | "Recognized" | "Unknown";
  confidence: number;
  distance: number;
  timestamp: string;
  source: "webcam" | "photo";
}

export interface BackupPayload {
  schemaVersion: 1;
  exportedAt: string;
  students: Student[];
  faceSamples: FaceSample[];
  attendance: AttendanceRecord[];
}
