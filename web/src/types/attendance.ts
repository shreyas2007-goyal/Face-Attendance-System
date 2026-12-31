export type UserRole = "admin" | "teacher" | "student";

export type PortalMode = "admin" | "teacher" | "student";

export type AppTab =
  | "overview"
  | "recognize"
  | "classes"
  | "students"
  | "attendance"
  | "teachers"
  | "audit"
  | "settings";

export type AttendanceStatus = "Present" | "Late";

export type DetectorBackend = "tiny" | "ssd";

export type TinyInputSize = 320 | 416;

export type TimeFormat = "12h" | "24h";

export interface UserAccount {
  id: string;
  username: string;
  role: UserRole;
  displayName: string;
  department: string;
  linkedStudentId?: string;
  defaultEntryTime?: string; // HH:MM (for teachers)
  defaultClosingTime?: string; // HH:MM (for teachers)
  salt: string; // hex random 16-byte salt
  passwordHash: string; // PBKDF2-SHA256 hex digest
  createdAt: string;
  isDemo?: boolean;
}

export interface SafeUser {
  id: string;
  username: string;
  role: UserRole;
  displayName: string;
  department: string;
  linkedStudentId?: string;
  defaultEntryTime?: string;
  defaultClosingTime?: string;
  mustChangePassword?: boolean;
  createdAt: string;
  isDemo?: boolean;
}

export interface AuthSession {
  userId: string;
  role: UserRole;
  username: string;
  displayName: string;
  linkedStudentId?: string;
  issuedAt: number;
}

export interface AuditLogEntry {
  id: string;
  actorName: string;
  actorRole: UserRole | "system";
  action:
    | "student_registered"
    | "student_updated"
    | "student_deleted"
    | "face_enrolled"
    | "teacher_created"
    | "teacher_updated"
    | "teacher_deleted"
    | "class_created"
    | "class_updated"
    | "class_deleted"
    | "attendance_marked"
    | "login"
    | "password_changed";
  targetName?: string;
  details: string;
  date: string; // DD-MM-YYYY
  time: string; // HH:MM:SS
  createdAt: number;
}

export interface ClassSession {
  id: string;
  name: string;
  code: string;
  department: string;
  section: string;
  room: string;
  teacherId: string;
  teacherName: string;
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
  registeredByName: string;
  registeredByRole: UserRole | "self";
  registeredById?: string;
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
  teacherId?: string;
  teacherName?: string;
  attendanceDate: string; // DD-MM-YYYY
  attendanceTime: string; // HH:MM:SS exact entry time
  scheduledEntryTime?: string; // HH:MM class start
  closingTime?: string; // HH:MM class cutoff
  deltaMinutes?: number; // actual entry minus scheduledEntryTime
  status: AttendanceStatus;
  confidence?: number;
  source: "webcam" | "photo" | "manual" | "sample" | "student_portal";
  isSample?: boolean;
  createdAt: number;
}

export interface RecognitionSettings {
  closingTime: string;
  entryTime: string;
  timeZone: string;
  timeFormat: TimeFormat;
  activeClassId: string;
  matchOnlyActiveClass: boolean;
  distanceThreshold: number;
  detector: DetectorBackend;
  tinyInputSize: TinyInputSize;
  showLandmarks: boolean;
  autoMarkAttendance: boolean;
  soundEnabled: boolean;
  hideUnknownInProjector: boolean;
  kioskPinHash: string;
  captureTarget: 20 | 35 | 50;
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
  schemaVersion: 3;
  exportedAt: string;
  users: SafeUser[];
  classes: ClassSession[];
  students: Student[];
  faceSamples: FaceSample[];
  attendance: AttendanceRecord[];
  auditLogs: AuditLogEntry[];
}
