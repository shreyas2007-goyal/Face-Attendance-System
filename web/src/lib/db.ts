import type {
  AttendanceRecord,
  AttendanceStatus,
  BackupPayload,
  FaceSample,
  Student,
} from "@/types/attendance";
import { formatDateDMY, formatTimeHMS, getLastNDatesDMY } from "@/lib/date";

const DB_NAME = "face_attendance_recognizer_db";
const DB_VERSION = 1;

const STORE_STUDENTS = "students";
const STORE_SAMPLES = "face_samples";
const STORE_ATTENDANCE = "attendance";

const MAX_IMPORT_BYTES = 25 * 1024 * 1024;
const MAX_IMPORT_STUDENTS = 5000;
const MAX_IMPORT_SAMPLES = 25000;
const MAX_IMPORT_ATTENDANCE = 50000;

let dbPromise: Promise<IDBDatabase> | null = null;

function createId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function openDb(): Promise<IDBDatabase> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.reject(new Error("IndexedDB is unavailable in this environment."));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_STUDENTS)) {
        const studentStore = db.createObjectStore(STORE_STUDENTS, { keyPath: "id" });
        studentStore.createIndex("registration", "registration", { unique: true });
      }
      if (!db.objectStoreNames.contains(STORE_SAMPLES)) {
        const sampleStore = db.createObjectStore(STORE_SAMPLES, { keyPath: "id" });
        sampleStore.createIndex("studentId", "studentId", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_ATTENDANCE)) {
        const attStore = db.createObjectStore(STORE_ATTENDANCE, { keyPath: "id" });
        attStore.createIndex("studentName_date", ["studentName", "attendanceDate"], {
          unique: true,
        });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error("Failed to open local database."));
    };
  });

  return dbPromise;
}

function wrapRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Database operation failed."));
  });
}

function wrapTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Database transaction failed."));
    tx.onabort = () => reject(tx.error ?? new Error("Database transaction aborted."));
  });
}

export async function getAllStudents(): Promise<Student[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_STUDENTS, "readonly");
  const rows = await wrapRequest<Student[]>(tx.objectStore(STORE_STUDENTS).getAll());
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function addStudent(
  input: Omit<Student, "id" | "createdAt">
): Promise<Student> {
  const db = await openDb();
  const cleanName = input.name.trim();
  const cleanReg = input.registration.trim();
  const cleanRoll = input.roll.trim();

  if (!cleanName || !cleanReg || !cleanRoll) {
    throw new Error("Name, registration number, and roll number are required.");
  }

  const record: Student = {
    id: createId(),
    name: cleanName.slice(0, 120),
    registration: cleanReg.slice(0, 64),
    department: input.department.trim().slice(0, 80),
    branch: input.branch.trim().slice(0, 80),
    section: input.section.trim().slice(0, 32),
    batch: input.batch.trim().slice(0, 32),
    roll: cleanRoll.slice(0, 48),
    createdAt: new Date().toISOString(),
    isSample: Boolean(input.isSample),
  };

  const tx = db.transaction(STORE_STUDENTS, "readwrite");
  try {
    tx.objectStore(STORE_STUDENTS).add(record);
    await wrapTransaction(tx);
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "ConstraintError") {
      throw new Error("Registration number already exists.");
    }
    throw err;
  }

  return record;
}

export async function updateStudent(student: Student): Promise<Student> {
  const db = await openDb();
  const clean: Student = {
    ...student,
    name: student.name.trim().slice(0, 120),
    registration: student.registration.trim().slice(0, 64),
    department: student.department.trim().slice(0, 80),
    branch: student.branch.trim().slice(0, 80),
    section: student.section.trim().slice(0, 32),
    batch: student.batch.trim().slice(0, 32),
    roll: student.roll.trim().slice(0, 48),
  };
  if (!clean.name || !clean.registration || !clean.roll) {
    throw new Error("Name, registration number, and roll number are required.");
  }
  const tx = db.transaction(STORE_STUDENTS, "readwrite");
  try {
    tx.objectStore(STORE_STUDENTS).put(clean);
    await wrapTransaction(tx);
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "ConstraintError") {
      throw new Error("Registration number already exists.");
    }
    throw err;
  }
  return clean;
}

export async function deleteStudent(studentId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_STUDENTS, STORE_SAMPLES], "readwrite");
  tx.objectStore(STORE_STUDENTS).delete(studentId);
  const index = tx.objectStore(STORE_SAMPLES).index("studentId");
  const keys = await wrapRequest<IDBValidKey[]>(index.getAllKeys(studentId));
  const sampleStore = tx.objectStore(STORE_SAMPLES);
  for (const key of keys) {
    sampleStore.delete(key);
  }
  await wrapTransaction(tx);
}

export async function getAllFaceSamples(): Promise<FaceSample[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_SAMPLES, "readonly");
  return wrapRequest<FaceSample[]>(tx.objectStore(STORE_SAMPLES).getAll());
}

export async function replaceStudentFaceSamples(
  studentId: string,
  newSamples: Array<{ descriptor: number[]; thumbnail: string; poseLabel: string }>
): Promise<FaceSample[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_SAMPLES, "readwrite");
  const store = tx.objectStore(STORE_SAMPLES);
  const index = store.index("studentId");
  const existingKeys = await wrapRequest<IDBValidKey[]>(index.getAllKeys(studentId));
  for (const key of existingKeys) {
    store.delete(key);
  }
  const now = new Date().toISOString();
  const created: FaceSample[] = newSamples.map((sample) => ({
    id: createId(),
    studentId,
    descriptor: sample.descriptor,
    thumbnail: sample.thumbnail,
    poseLabel: sample.poseLabel.slice(0, 40),
    capturedAt: now,
  }));
  for (const item of created) {
    store.add(item);
  }
  await wrapTransaction(tx);
  return created;
}

export async function appendStudentFaceSamples(
  studentId: string,
  newSamples: Array<{ descriptor: number[]; thumbnail: string; poseLabel: string }>
): Promise<FaceSample[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_SAMPLES, "readwrite");
  const store = tx.objectStore(STORE_SAMPLES);
  const now = new Date().toISOString();
  const created: FaceSample[] = newSamples.map((sample) => ({
    id: createId(),
    studentId,
    descriptor: sample.descriptor,
    thumbnail: sample.thumbnail,
    poseLabel: sample.poseLabel.slice(0, 40),
    capturedAt: now,
  }));
  for (const item of created) {
    store.add(item);
  }
  await wrapTransaction(tx);
  return created;
}

export async function clearStudentFaceSamples(studentId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_SAMPLES, "readwrite");
  const store = tx.objectStore(STORE_SAMPLES);
  const keys = await wrapRequest<IDBValidKey[]>(store.index("studentId").getAllKeys(studentId));
  for (const key of keys) {
    store.delete(key);
  }
  await wrapTransaction(tx);
}

function dmyToSortKey(dateDMY: string, timeHMS: string): string {
  const parts = dateDMY.split("-");
  const isoDate = parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : dateDMY;
  return `${isoDate}T${timeHMS}`;
}

export async function getAllAttendance(): Promise<AttendanceRecord[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_ATTENDANCE, "readonly");
  const rows = await wrapRequest<AttendanceRecord[]>(tx.objectStore(STORE_ATTENDANCE).getAll());
  return rows.sort((a, b) => {
    const ka = dmyToSortKey(a.attendanceDate, a.attendanceTime);
    const kb = dmyToSortKey(b.attendanceDate, b.attendanceTime);
    if (ka !== kb) return kb.localeCompare(ka);
    return b.createdAt - a.createdAt;
  });
}

export interface MarkAttendanceResult {
  created: boolean;
  record: AttendanceRecord;
}

/**
 * Mirrors Python database.py duplicate prevention:
 * Only one attendance record per (studentName, attendanceDate).
 */
export async function markAttendance(input: {
  studentId?: string;
  studentName: string;
  status: AttendanceStatus;
  date?: string;
  time?: string;
  confidence?: number;
  source: "webcam" | "photo" | "manual" | "sample";
  isSample?: boolean;
}): Promise<MarkAttendanceResult> {
  const db = await openDb();
  const attendanceDate = input.date ?? formatDateDMY();
  const attendanceTime = input.time ?? formatTimeHMS();
  const studentName = input.studentName.trim().slice(0, 120);

  const tx = db.transaction(STORE_ATTENDANCE, "readwrite");
  const store = tx.objectStore(STORE_ATTENDANCE);
  const idx = store.index("studentName_date");
  const existing = await wrapRequest<AttendanceRecord | undefined>(
    idx.get([studentName, attendanceDate])
  );

  if (existing) {
    await wrapTransaction(tx);
    return { created: false, record: existing };
  }

  const record: AttendanceRecord = {
    id: createId(),
    studentId: input.studentId,
    studentName,
    attendanceDate,
    attendanceTime,
    status: input.status,
    confidence: input.confidence,
    source: input.source,
    isSample: Boolean(input.isSample),
    createdAt: Date.now(),
  };
  store.add(record);
  await wrapTransaction(tx);
  return { created: true, record };
}

export async function deleteAttendanceRecord(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_ATTENDANCE, "readwrite");
  tx.objectStore(STORE_ATTENDANCE).delete(id);
  await wrapTransaction(tx);
}

export async function clearAllData(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_STUDENTS, STORE_SAMPLES, STORE_ATTENDANCE], "readwrite");
  tx.objectStore(STORE_STUDENTS).clear();
  tx.objectStore(STORE_SAMPLES).clear();
  tx.objectStore(STORE_ATTENDANCE).clear();
  await wrapTransaction(tx);
}

export async function exportBackup(): Promise<BackupPayload> {
  const [students, faceSamples, attendance] = await Promise.all([
    getAllStudents(),
    getAllFaceSamples(),
    getAllAttendance(),
  ]);
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    students,
    faceSamples,
    attendance,
  };
}

function isRecordObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isValidDescriptor(v: unknown): v is number[] {
  return (
    Array.isArray(v) &&
    v.length === 128 &&
    v.every((n) => typeof n === "number" && Number.isFinite(n))
  );
}

export async function importBackup(rawJson: string): Promise<{
  students: number;
  faceSamples: number;
  attendance: number;
}> {
  if (rawJson.length > MAX_IMPORT_BYTES) {
    throw new Error("Backup file exceeds the 25 MB limit.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Invalid JSON backup file.");
  }

  if (!isRecordObject(parsed) || parsed.schemaVersion !== 1) {
    throw new Error("Unsupported backup format or schema version.");
  }

  const rawStudents = Array.isArray(parsed.students) ? parsed.students : [];
  const rawSamples = Array.isArray(parsed.faceSamples) ? parsed.faceSamples : [];
  const rawAttendance = Array.isArray(parsed.attendance) ? parsed.attendance : [];

  if (
    rawStudents.length > MAX_IMPORT_STUDENTS ||
    rawSamples.length > MAX_IMPORT_SAMPLES ||
    rawAttendance.length > MAX_IMPORT_ATTENDANCE
  ) {
    throw new Error("Backup exceeds maximum allowed record limits.");
  }

  const validStudents: Student[] = [];
  for (const item of rawStudents) {
    if (!isRecordObject(item)) continue;
    if (
      typeof item.id !== "string" ||
      typeof item.name !== "string" ||
      typeof item.registration !== "string" ||
      typeof item.roll !== "string"
    ) {
      continue;
    }
    validStudents.push({
      id: item.id.slice(0, 80),
      name: item.name.trim().slice(0, 120),
      registration: item.registration.trim().slice(0, 64),
      department: typeof item.department === "string" ? item.department.slice(0, 80) : "",
      branch: typeof item.branch === "string" ? item.branch.slice(0, 80) : "",
      section: typeof item.section === "string" ? item.section.slice(0, 32) : "",
      batch: typeof item.batch === "string" ? item.batch.slice(0, 32) : "",
      roll: item.roll.trim().slice(0, 48),
      createdAt:
        typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
      isSample: Boolean(item.isSample),
    });
  }

  const validSamples: FaceSample[] = [];
  for (const item of rawSamples) {
    if (!isRecordObject(item)) continue;
    if (
      typeof item.id !== "string" ||
      typeof item.studentId !== "string" ||
      !isValidDescriptor(item.descriptor) ||
      typeof item.thumbnail !== "string"
    ) {
      continue;
    }
    if (!item.thumbnail.startsWith("data:image/jpeg;base64,") && !item.thumbnail.startsWith("data:image/png;base64,")) {
      continue;
    }
    validSamples.push({
      id: item.id.slice(0, 80),
      studentId: item.studentId.slice(0, 80),
      descriptor: item.descriptor,
      thumbnail: item.thumbnail.slice(0, 200_000),
      poseLabel: typeof item.poseLabel === "string" ? item.poseLabel.slice(0, 40) : "Front",
      capturedAt:
        typeof item.capturedAt === "string" ? item.capturedAt : new Date().toISOString(),
    });
  }

  const validAttendance: AttendanceRecord[] = [];
  for (const item of rawAttendance) {
    if (!isRecordObject(item)) continue;
    if (
      typeof item.id !== "string" ||
      typeof item.studentName !== "string" ||
      typeof item.attendanceDate !== "string" ||
      typeof item.attendanceTime !== "string" ||
      (item.status !== "Present" && item.status !== "Late")
    ) {
      continue;
    }
    validAttendance.push({
      id: item.id.slice(0, 80),
      studentId: typeof item.studentId === "string" ? item.studentId.slice(0, 80) : undefined,
      studentName: item.studentName.trim().slice(0, 120),
      attendanceDate: item.attendanceDate.slice(0, 16),
      attendanceTime: item.attendanceTime.slice(0, 16),
      status: item.status,
      confidence:
        typeof item.confidence === "number" && Number.isFinite(item.confidence)
          ? Math.max(0, Math.min(100, item.confidence))
          : undefined,
      source:
        item.source === "webcam" ||
        item.source === "photo" ||
        item.source === "manual" ||
        item.source === "sample"
          ? item.source
          : "manual",
      isSample: Boolean(item.isSample),
      createdAt:
        typeof item.createdAt === "number" && Number.isFinite(item.createdAt)
          ? item.createdAt
          : Date.now(),
    });
  }

  const db = await openDb();
  const tx = db.transaction([STORE_STUDENTS, STORE_SAMPLES, STORE_ATTENDANCE], "readwrite");
  const studentStore = tx.objectStore(STORE_STUDENTS);
  const sampleStore = tx.objectStore(STORE_SAMPLES);
  const attStore = tx.objectStore(STORE_ATTENDANCE);

  const existingStudents = await wrapRequest<Student[]>(studentStore.getAll());
  const regToId = new Map<string, string>(
    existingStudents.map((s) => [s.registration, s.id])
  );
  const importedIdToCanonical = new Map<string, string>();
  let studentsImported = 0;

  for (const s of validStudents) {
    const existingIdByReg = regToId.get(s.registration);
    if (existingIdByReg && existingIdByReg !== s.id) {
      // Preserve existing unique registration primary key to prevent ConstraintError
      importedIdToCanonical.set(s.id, existingIdByReg);
      studentStore.put({ ...s, id: existingIdByReg });
    } else {
      importedIdToCanonical.set(s.id, s.id);
      regToId.set(s.registration, s.id);
      studentStore.put(s);
    }
    studentsImported += 1;
  }

  for (const sample of validSamples) {
    const mappedStudentId = importedIdToCanonical.get(sample.studentId) ?? sample.studentId;
    sampleStore.put({ ...sample, studentId: mappedStudentId });
  }

  const existingAtt = await wrapRequest<AttendanceRecord[]>(attStore.getAll());
  const existingAttKeys = new Set(
    existingAtt.map((a) => `${a.studentName}\0${a.attendanceDate}`)
  );
  let attendanceImported = 0;

  for (const a of validAttendance) {
    const key = `${a.studentName}\0${a.attendanceDate}`;
    if (existingAttKeys.has(key)) continue;
    existingAttKeys.add(key);
    const mappedStudentId = a.studentId
      ? importedIdToCanonical.get(a.studentId) ?? a.studentId
      : undefined;
    attStore.put({ ...a, studentId: mappedStudentId });
    attendanceImported += 1;
  }
  await wrapTransaction(tx);

  return {
    students: studentsImported,
    faceSamples: validSamples.length,
    attendance: attendanceImported,
  };
}

/**
 * Seeds clearly tagged sample students and 7 days of attendance records so visitors
 * can inspect analytics, filtering, and CSV export before enrolling real faces.
 */
export async function loadSampleCohort(): Promise<void> {
  const sampleStudents: Array<Omit<Student, "id" | "createdAt">> = [
    {
      name: "Aarav Sharma",
      registration: "DEMO-CSE-2026-001",
      department: "Computer Science",
      branch: "AI & ML",
      section: "A",
      batch: "2024-28",
      roll: "01",
      isSample: true,
    },
    {
      name: "Ananya Verma",
      registration: "DEMO-CSE-2026-002",
      department: "Computer Science",
      branch: "AI & ML",
      section: "A",
      batch: "2024-28",
      roll: "02",
      isSample: true,
    },
    {
      name: "Rohan Kulkarni",
      registration: "DEMO-CSE-2026-003",
      department: "Computer Science",
      branch: "AI & ML",
      section: "A",
      batch: "2024-28",
      roll: "03",
      isSample: true,
    },
    {
      name: "Meera Nair",
      registration: "DEMO-CSE-2026-004",
      department: "Computer Science",
      branch: "Data Science",
      section: "B",
      batch: "2024-28",
      roll: "14",
      isSample: true,
    },
    {
      name: "Kabir Malhotra",
      registration: "DEMO-CSE-2026-005",
      department: "Computer Science",
      branch: "Data Science",
      section: "B",
      batch: "2024-28",
      roll: "18",
      isSample: true,
    },
    {
      name: "Diya Patel",
      registration: "DEMO-ECE-2026-006",
      department: "Electronics",
      branch: "Embedded Systems",
      section: "A",
      batch: "2024-28",
      roll: "09",
      isSample: true,
    },
  ];

  const existing = await getAllStudents();
  const existingReg = new Set(existing.map((s) => s.registration));
  const studentMap = new Map<string, Student>();

  for (const s of existing) {
    studentMap.set(s.registration, s);
  }

  for (const sample of sampleStudents) {
    if (!existingReg.has(sample.registration)) {
      const created = await addStudent(sample);
      studentMap.set(created.registration, created);
    }
  }

  const dates = getLastNDatesDMY(7);
  // Deterministic weekly attendance pattern so the chart looks grounded and clear
  const pattern: Array<Array<{ reg: string; time: string; status: AttendanceStatus }>> = [
    [
      { reg: "DEMO-CSE-2026-001", time: "09:12:04", status: "Present" },
      { reg: "DEMO-CSE-2026-002", time: "09:18:32", status: "Present" },
      { reg: "DEMO-CSE-2026-003", time: "09:24:11", status: "Present" },
      { reg: "DEMO-CSE-2026-004", time: "09:41:19", status: "Late" },
      { reg: "DEMO-CSE-2026-006", time: "09:07:50", status: "Present" },
    ],
    [
      { reg: "DEMO-CSE-2026-001", time: "09:09:42", status: "Present" },
      { reg: "DEMO-CSE-2026-002", time: "09:14:27", status: "Present" },
      { reg: "DEMO-CSE-2026-004", time: "09:21:08", status: "Present" },
      { reg: "DEMO-CSE-2026-005", time: "09:38:44", status: "Late" },
    ],
    [
      { reg: "DEMO-CSE-2026-001", time: "09:15:18", status: "Present" },
      { reg: "DEMO-CSE-2026-002", time: "09:19:03", status: "Present" },
      { reg: "DEMO-CSE-2026-003", time: "09:22:55", status: "Present" },
      { reg: "DEMO-CSE-2026-004", time: "09:26:40", status: "Present" },
      { reg: "DEMO-CSE-2026-005", time: "09:29:12", status: "Present" },
      { reg: "DEMO-CSE-2026-006", time: "09:47:02", status: "Late" },
    ],
    [
      { reg: "DEMO-CSE-2026-001", time: "09:11:30", status: "Present" },
      { reg: "DEMO-CSE-2026-003", time: "09:35:21", status: "Late" },
      { reg: "DEMO-CSE-2026-004", time: "09:17:49", status: "Present" },
      { reg: "DEMO-CSE-2026-005", time: "09:20:09", status: "Present" },
      { reg: "DEMO-CSE-2026-006", time: "09:08:15", status: "Present" },
    ],
    [
      { reg: "DEMO-CSE-2026-001", time: "09:13:26", status: "Present" },
      { reg: "DEMO-CSE-2026-002", time: "09:16:08", status: "Present" },
      { reg: "DEMO-CSE-2026-003", time: "09:28:19", status: "Present" },
      { reg: "DEMO-CSE-2026-005", time: "09:44:52", status: "Late" },
      { reg: "DEMO-CSE-2026-006", time: "09:25:34", status: "Present" },
    ],
    [
      { reg: "DEMO-CSE-2026-002", time: "09:10:05", status: "Present" },
      { reg: "DEMO-CSE-2026-003", time: "09:19:48", status: "Present" },
      { reg: "DEMO-CSE-2026-004", time: "09:23:17", status: "Present" },
      { reg: "DEMO-CSE-2026-006", time: "09:42:03", status: "Late" },
    ],
    [
      { reg: "DEMO-CSE-2026-001", time: "09:14:22", status: "Present" },
      { reg: "DEMO-CSE-2026-002", time: "09:17:40", status: "Present" },
      { reg: "DEMO-CSE-2026-003", time: "09:26:05", status: "Present" },
      { reg: "DEMO-CSE-2026-004", time: "09:43:11", status: "Late" },
    ],
  ];

  for (let i = 0; i < dates.length; i++) {
    const dayDate = dates[i];
    const entries = pattern[i] ?? [];
    for (const entry of entries) {
      const student = studentMap.get(entry.reg);
      if (!student) continue;
      await markAttendance({
        studentId: student.id,
        studentName: student.name,
        date: dayDate,
        time: entry.time,
        status: entry.status,
        source: "sample",
        isSample: true,
      });
    }
  }
}

export async function clearSampleCohort(): Promise<void> {
  const [students, attendance] = await Promise.all([
    getAllStudents(),
    getAllAttendance(),
  ]);
  const sampleStudentIds = new Set(students.filter((s) => s.isSample).map((s) => s.id));

  const db = await openDb();
  const tx = db.transaction([STORE_STUDENTS, STORE_SAMPLES, STORE_ATTENDANCE], "readwrite");
  const studentStore = tx.objectStore(STORE_STUDENTS);
  const sampleStore = tx.objectStore(STORE_SAMPLES);
  const attStore = tx.objectStore(STORE_ATTENDANCE);

  for (const id of sampleStudentIds) {
    studentStore.delete(id);
    const keys = await wrapRequest<IDBValidKey[]>(
      sampleStore.index("studentId").getAllKeys(id)
    );
    for (const k of keys) sampleStore.delete(k);
  }
  for (const rec of attendance) {
    if (rec.isSample || (rec.studentId && sampleStudentIds.has(rec.studentId))) {
      attStore.delete(rec.id);
    }
  }
  await wrapTransaction(tx);
}
