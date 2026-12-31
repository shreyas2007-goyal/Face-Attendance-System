import type {
  AttendanceRecord,
  AttendanceStatus,
  BackupPayload,
  ClassSession,
  FaceSample,
  Student,
} from "@/types/attendance";
import {
  computeEntryDeltaMinutes,
  formatDateDMY,
  formatTimeHMS,
  getLastNDatesDMY,
  isValidHHMM,
} from "@/lib/date";

const DB_NAME = "face_attendance_recognizer_db";
const DB_VERSION = 2;

const STORE_CLASSES = "classes";
const STORE_STUDENTS = "students";
const STORE_SAMPLES = "face_samples";
const STORE_ATTENDANCE = "attendance";

const MAX_IMPORT_BYTES = 25 * 1024 * 1024;
const MAX_IMPORT_CLASSES = 500;
const MAX_IMPORT_STUDENTS = 5000;
const MAX_IMPORT_SAMPLES = 25000;
const MAX_IMPORT_ATTENDANCE = 50000;

export const GENERAL_CLASS_ID = "general";
export const GENERAL_CLASS_NAME = "General";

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

    request.onupgradeneeded = (event) => {
      const db = request.result;
      const tx = request.transaction!;

      if (!db.objectStoreNames.contains(STORE_CLASSES)) {
        db.createObjectStore(STORE_CLASSES, { keyPath: "id" });
      }

      if (!db.objectStoreNames.contains(STORE_STUDENTS)) {
        const studentStore = db.createObjectStore(STORE_STUDENTS, { keyPath: "id" });
        studentStore.createIndex("registration", "registration", { unique: true });
      } else if (event.oldVersion < 2) {
        const studentStore = tx.objectStore(STORE_STUDENTS);
        const cursorReq = studentStore.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) return;
          const val = cursor.value as Student;
          if (!Array.isArray(val.classIds)) {
            cursor.update({ ...val, classIds: [] });
          }
          cursor.continue();
        };
      }

      if (!db.objectStoreNames.contains(STORE_SAMPLES)) {
        const sampleStore = db.createObjectStore(STORE_SAMPLES, { keyPath: "id" });
        sampleStore.createIndex("studentId", "studentId", { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_ATTENDANCE)) {
        const attStore = db.createObjectStore(STORE_ATTENDANCE, { keyPath: "id" });
        attStore.createIndex("student_date_class", ["studentName", "attendanceDate", "classId"], {
          unique: true,
        });
      } else if (event.oldVersion < 2) {
        const attStore = tx.objectStore(STORE_ATTENDANCE);
        if (attStore.indexNames.contains("studentName_date")) {
          attStore.deleteIndex("studentName_date");
        }
        // Backfill classId & className on legacy v1 rows before enforcing compound index
        const cursorReq = attStore.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) {
            if (!attStore.indexNames.contains("student_date_class")) {
              attStore.createIndex(
                "student_date_class",
                ["studentName", "attendanceDate", "classId"],
                { unique: true }
              );
            }
            return;
          }
          const val = cursor.value as Partial<AttendanceRecord>;
          if (!val.classId || !val.className) {
            cursor.update({
              ...val,
              classId: val.classId || GENERAL_CLASS_ID,
              className: val.className || GENERAL_CLASS_NAME,
            });
          }
          cursor.continue();
        };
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

function dmyToSortKey(dateDMY: string, timeHMS: string): string {
  const parts = dateDMY.split("-");
  const isoDate = parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : dateDMY;
  return `${isoDate}T${timeHMS}`;
}

// =====================================
// CLASSES
// =====================================

export async function getAllClasses(): Promise<ClassSession[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_CLASSES, "readonly");
  const rows = await wrapRequest<ClassSession[]>(tx.objectStore(STORE_CLASSES).getAll());
  return rows.sort((a, b) => a.entryTime.localeCompare(b.entryTime));
}

export async function addClassSession(
  input: Omit<ClassSession, "id" | "createdAt">
): Promise<ClassSession> {
  const name = input.name.trim();
  if (!name) {
    throw new Error("Class name is required");
  }
  const entryTime = isValidHHMM(input.entryTime) ? input.entryTime : "09:00";
  const closingTime = isValidHHMM(input.closingTime) ? input.closingTime : "09:15";
  if (closingTime < entryTime) {
    throw new Error("Closing cutoff must be at or after entry time");
  }

  const record: ClassSession = {
    id: createId(),
    name: name.slice(0, 80),
    code: input.code.trim().slice(0, 24),
    department: input.department.trim().slice(0, 80),
    section: input.section.trim().slice(0, 24),
    room: input.room.trim().slice(0, 40),
    entryTime,
    closingTime,
    createdAt: new Date().toISOString(),
    isSample: Boolean(input.isSample),
  };

  const db = await openDb();
  const tx = db.transaction(STORE_CLASSES, "readwrite");
  tx.objectStore(STORE_CLASSES).add(record);
  await wrapTransaction(tx);
  return record;
}

export async function updateClassSession(cls: ClassSession): Promise<ClassSession> {
  const name = cls.name.trim();
  if (!name) {
    throw new Error("Class name is required");
  }
  const entryTime = isValidHHMM(cls.entryTime) ? cls.entryTime : "09:00";
  const closingTime = isValidHHMM(cls.closingTime) ? cls.closingTime : "09:15";
  if (closingTime < entryTime) {
    throw new Error("Closing cutoff must be at or after entry time");
  }
  const clean: ClassSession = {
    ...cls,
    name: name.slice(0, 80),
    code: cls.code.trim().slice(0, 24),
    department: cls.department.trim().slice(0, 80),
    section: cls.section.trim().slice(0, 24),
    room: cls.room.trim().slice(0, 40),
    entryTime,
    closingTime,
  };
  const db = await openDb();
  const tx = db.transaction(STORE_CLASSES, "readwrite");
  tx.objectStore(STORE_CLASSES).put(clean);
  await wrapTransaction(tx);
  return clean;
}

export async function deleteClassSession(classId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_CLASSES, STORE_STUDENTS], "readwrite");
  tx.objectStore(STORE_CLASSES).delete(classId);
  const studentStore = tx.objectStore(STORE_STUDENTS);
  const allStudents = await wrapRequest<Student[]>(studentStore.getAll());
  for (const s of allStudents) {
    if (Array.isArray(s.classIds) && s.classIds.includes(classId)) {
      studentStore.put({ ...s, classIds: s.classIds.filter((id) => id !== classId) });
    }
  }
  await wrapTransaction(tx);
}

// =====================================
// STUDENTS
// =====================================

export async function getAllStudents(): Promise<Student[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_STUDENTS, "readonly");
  const rows = await wrapRequest<Student[]>(tx.objectStore(STORE_STUDENTS).getAll());
  return rows
    .map((s) => ({ ...s, classIds: Array.isArray(s.classIds) ? s.classIds : [] }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function addStudent(
  input: Omit<Student, "id" | "createdAt">
): Promise<Student> {
  const db = await openDb();
  const cleanName = input.name.trim();
  const cleanReg = input.registration.trim();
  const cleanRoll = input.roll.trim();

  if (!cleanName || !cleanReg || !cleanRoll) {
    throw new Error("Name, registration number, and roll number are required");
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
    classIds: Array.isArray(input.classIds) ? Array.from(new Set(input.classIds)) : [],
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
      throw new Error("Registration number already exists");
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
    classIds: Array.isArray(student.classIds) ? Array.from(new Set(student.classIds)) : [],
  };
  if (!clean.name || !clean.registration || !clean.roll) {
    throw new Error("Name, registration number, and roll number are required");
  }
  const tx = db.transaction(STORE_STUDENTS, "readwrite");
  try {
    tx.objectStore(STORE_STUDENTS).put(clean);
    await wrapTransaction(tx);
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "ConstraintError") {
      throw new Error("Registration number already exists");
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

// =====================================
// FACE SAMPLES
// =====================================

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

// =====================================
// ATTENDANCE
// =====================================

export async function getAllAttendance(): Promise<AttendanceRecord[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_ATTENDANCE, "readonly");
  const rows = await wrapRequest<AttendanceRecord[]>(tx.objectStore(STORE_ATTENDANCE).getAll());
  return rows
    .map((r) => ({
      ...r,
      classId: r.classId || GENERAL_CLASS_ID,
      className: r.className || GENERAL_CLASS_NAME,
    }))
    .sort((a, b) => {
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

export async function markAttendance(input: {
  studentId?: string;
  studentName: string;
  classId?: string;
  className?: string;
  status: AttendanceStatus;
  date?: string;
  time?: string;
  timeZone?: string;
  scheduledEntryTime?: string;
  closingTime?: string;
  confidence?: number;
  source: "webcam" | "photo" | "manual" | "sample";
  isSample?: boolean;
}): Promise<MarkAttendanceResult> {
  const db = await openDb();
  const tz = input.timeZone ?? "Asia/Kolkata";
  const attendanceDate = input.date ?? formatDateDMY(new Date(), tz);
  const attendanceTime = input.time ?? formatTimeHMS(new Date(), tz);
  const studentName = input.studentName.trim().slice(0, 120);
  const classId = (input.classId || GENERAL_CLASS_ID).slice(0, 80);
  const className = (input.className || GENERAL_CLASS_NAME).slice(0, 80);
  const deltaMinutes = input.scheduledEntryTime
    ? computeEntryDeltaMinutes(attendanceTime, input.scheduledEntryTime)
    : undefined;

  const tx = db.transaction(STORE_ATTENDANCE, "readwrite");
  const store = tx.objectStore(STORE_ATTENDANCE);
  const idx = store.index("student_date_class");
  const existing = await wrapRequest<AttendanceRecord | undefined>(
    idx.get([studentName, attendanceDate, classId])
  );

  if (existing) {
    await wrapTransaction(tx);
    return { created: false, record: existing };
  }

  const record: AttendanceRecord = {
    id: createId(),
    studentId: input.studentId,
    studentName,
    classId,
    className,
    attendanceDate,
    attendanceTime,
    scheduledEntryTime: input.scheduledEntryTime,
    closingTime: input.closingTime,
    deltaMinutes,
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
  const tx = db.transaction(
    [STORE_CLASSES, STORE_STUDENTS, STORE_SAMPLES, STORE_ATTENDANCE],
    "readwrite"
  );
  tx.objectStore(STORE_CLASSES).clear();
  tx.objectStore(STORE_STUDENTS).clear();
  tx.objectStore(STORE_SAMPLES).clear();
  tx.objectStore(STORE_ATTENDANCE).clear();
  await wrapTransaction(tx);
}

// =====================================
// BACKUP & RESTORE (v1 & v2 compatible)
// =====================================

export async function exportBackup(): Promise<BackupPayload> {
  const [classes, students, faceSamples, attendance] = await Promise.all([
    getAllClasses(),
    getAllStudents(),
    getAllFaceSamples(),
    getAllAttendance(),
  ]);
  return {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    classes,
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
  classes: number;
  students: number;
  faceSamples: number;
  attendance: number;
}> {
  if (rawJson.length > MAX_IMPORT_BYTES) {
    throw new Error("Backup file exceeds the 25 MB limit");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Invalid JSON backup file");
  }

  if (
    !isRecordObject(parsed) ||
    (parsed.schemaVersion !== 1 && parsed.schemaVersion !== 2)
  ) {
    throw new Error("Unsupported backup format or schema version");
  }

  const rawClasses = Array.isArray(parsed.classes) ? parsed.classes : [];
  const rawStudents = Array.isArray(parsed.students) ? parsed.students : [];
  const rawSamples = Array.isArray(parsed.faceSamples) ? parsed.faceSamples : [];
  const rawAttendance = Array.isArray(parsed.attendance) ? parsed.attendance : [];

  if (
    rawClasses.length > MAX_IMPORT_CLASSES ||
    rawStudents.length > MAX_IMPORT_STUDENTS ||
    rawSamples.length > MAX_IMPORT_SAMPLES ||
    rawAttendance.length > MAX_IMPORT_ATTENDANCE
  ) {
    throw new Error("Backup exceeds maximum allowed record limits");
  }

  const validClasses: ClassSession[] = [];
  for (const item of rawClasses) {
    if (!isRecordObject(item)) continue;
    if (typeof item.id !== "string" || typeof item.name !== "string") continue;
    validClasses.push({
      id: item.id.slice(0, 80),
      name: item.name.trim().slice(0, 80),
      code: typeof item.code === "string" ? item.code.slice(0, 24) : "",
      department: typeof item.department === "string" ? item.department.slice(0, 80) : "",
      section: typeof item.section === "string" ? item.section.slice(0, 24) : "",
      room: typeof item.room === "string" ? item.room.slice(0, 40) : "",
      entryTime: isValidHHMM(item.entryTime) ? item.entryTime : "09:00",
      closingTime: isValidHHMM(item.closingTime) ? item.closingTime : "09:15",
      createdAt:
        typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
      isSample: Boolean(item.isSample),
    });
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
      classIds: Array.isArray(item.classIds)
        ? item.classIds.filter((x): x is string => typeof x === "string").slice(0, 100)
        : [],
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
    if (
      !item.thumbnail.startsWith("data:image/jpeg;base64,") &&
      !item.thumbnail.startsWith("data:image/png;base64,")
    ) {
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
      classId:
        typeof item.classId === "string" && item.classId
          ? item.classId.slice(0, 80)
          : GENERAL_CLASS_ID,
      className:
        typeof item.className === "string" && item.className
          ? item.className.slice(0, 80)
          : GENERAL_CLASS_NAME,
      attendanceDate: item.attendanceDate.slice(0, 16),
      attendanceTime: item.attendanceTime.slice(0, 16),
      scheduledEntryTime: isValidHHMM(item.scheduledEntryTime)
        ? item.scheduledEntryTime
        : undefined,
      closingTime: isValidHHMM(item.closingTime) ? item.closingTime : undefined,
      deltaMinutes:
        typeof item.deltaMinutes === "number" && Number.isFinite(item.deltaMinutes)
          ? item.deltaMinutes
          : undefined,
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
  const tx = db.transaction(
    [STORE_CLASSES, STORE_STUDENTS, STORE_SAMPLES, STORE_ATTENDANCE],
    "readwrite"
  );
  const classStore = tx.objectStore(STORE_CLASSES);
  const studentStore = tx.objectStore(STORE_STUDENTS);
  const sampleStore = tx.objectStore(STORE_SAMPLES);
  const attStore = tx.objectStore(STORE_ATTENDANCE);

  for (const c of validClasses) {
    classStore.put(c);
  }

  const existingStudents = await wrapRequest<Student[]>(studentStore.getAll());
  const regToId = new Map<string, string>(
    existingStudents.map((s) => [s.registration, s.id])
  );
  const importedIdToCanonical = new Map<string, string>();
  let studentsImported = 0;

  for (const s of validStudents) {
    const existingIdByReg = regToId.get(s.registration);
    if (existingIdByReg && existingIdByReg !== s.id) {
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
    existingAtt.map((a) => `${a.studentName}\0${a.attendanceDate}\0${a.classId || GENERAL_CLASS_ID}`)
  );
  let attendanceImported = 0;

  for (const a of validAttendance) {
    const key = `${a.studentName}\0${a.attendanceDate}\0${a.classId}`;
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
    classes: validClasses.length,
    students: studentsImported,
    faceSamples: validSamples.length,
    attendance: attendanceImported,
  };
}

// =====================================
// SAMPLE COHORT (Classes + Students + Entry Times)
// =====================================

export async function loadSampleCohort(): Promise<{ firstClassId: string }> {
  const sampleClasses: Array<Omit<ClassSession, "id" | "createdAt">> = [
    {
      name: "AI & ML",
      code: "CS301",
      department: "Computer Science",
      section: "A",
      room: "Lab 204",
      entryTime: "09:00",
      closingTime: "09:15",
      isSample: true,
    },
    {
      name: "Data Structures",
      code: "CS204",
      department: "Computer Science",
      section: "A",
      room: "Room 308",
      entryTime: "10:15",
      closingTime: "10:30",
      isSample: true,
    },
    {
      name: "Embedded Systems",
      code: "EC212",
      department: "Electronics",
      section: "B",
      room: "Lab 112",
      entryTime: "11:30",
      closingTime: "11:45",
      isSample: true,
    },
  ];

  const existingClasses = await getAllClasses();
  const classByCode = new Map(existingClasses.map((c) => [c.code, c]));
  for (const sc of sampleClasses) {
    if (!classByCode.has(sc.code)) {
      const created = await addClassSession(sc);
      classByCode.set(created.code, created);
    }
  }

  const aiClass = classByCode.get("CS301")!;
  const dsClass = classByCode.get("CS204")!;
  const ecClass = classByCode.get("EC212")!;

  const sampleStudents: Array<Omit<Student, "id" | "createdAt">> = [
    {
      name: "Aarav Sharma",
      registration: "DEMO-CSE-2026-001",
      department: "Computer Science",
      branch: "AI & ML",
      section: "A",
      batch: "2024-28",
      roll: "01",
      classIds: [aiClass.id, dsClass.id],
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
      classIds: [aiClass.id, dsClass.id],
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
      classIds: [aiClass.id, dsClass.id],
      isSample: true,
    },
    {
      name: "Meera Nair",
      registration: "DEMO-CSE-2026-004",
      department: "Computer Science",
      branch: "Data Science",
      section: "A",
      batch: "2024-28",
      roll: "14",
      classIds: [aiClass.id, ecClass.id],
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
      classIds: [dsClass.id, ecClass.id],
      isSample: true,
    },
    {
      name: "Diya Patel",
      registration: "DEMO-ECE-2026-006",
      department: "Electronics",
      branch: "Embedded Systems",
      section: "B",
      batch: "2024-28",
      roll: "09",
      classIds: [ecClass.id],
      isSample: true,
    },
  ];

  const existingStudents = await getAllStudents();
  const studentMap = new Map(existingStudents.map((s) => [s.registration, s]));

  for (const sample of sampleStudents) {
    if (!studentMap.has(sample.registration)) {
      const created = await addStudent(sample);
      studentMap.set(created.registration, created);
    } else {
      const existing = studentMap.get(sample.registration)!;
      if (existing.isSample && (!existing.classIds || existing.classIds.length === 0)) {
        const updated = await updateStudent({ ...existing, classIds: sample.classIds });
        studentMap.set(updated.registration, updated);
      }
    }
  }

  const dates = getLastNDatesDMY(7);
  const aiSchedule: Array<Array<{ reg: string; time: string; status: AttendanceStatus }>> = [
    [
      { reg: "DEMO-CSE-2026-001", time: "08:57:14", status: "Present" },
      { reg: "DEMO-CSE-2026-002", time: "09:04:32", status: "Present" },
      { reg: "DEMO-CSE-2026-003", time: "09:11:18", status: "Present" },
      { reg: "DEMO-CSE-2026-004", time: "09:24:19", status: "Late" },
    ],
    [
      { reg: "DEMO-CSE-2026-001", time: "08:59:42", status: "Present" },
      { reg: "DEMO-CSE-2026-002", time: "09:06:27", status: "Present" },
      { reg: "DEMO-CSE-2026-004", time: "09:12:08", status: "Present" },
    ],
    [
      { reg: "DEMO-CSE-2026-001", time: "09:02:18", status: "Present" },
      { reg: "DEMO-CSE-2026-002", time: "09:05:03", status: "Present" },
      { reg: "DEMO-CSE-2026-003", time: "09:09:55", status: "Present" },
      { reg: "DEMO-CSE-2026-004", time: "09:14:40", status: "Present" },
    ],
    [
      { reg: "DEMO-CSE-2026-001", time: "08:56:30", status: "Present" },
      { reg: "DEMO-CSE-2026-003", time: "09:21:21", status: "Late" },
      { reg: "DEMO-CSE-2026-004", time: "09:08:49", status: "Present" },
    ],
    [
      { reg: "DEMO-CSE-2026-001", time: "09:01:26", status: "Present" },
      { reg: "DEMO-CSE-2026-002", time: "09:07:08", status: "Present" },
      { reg: "DEMO-CSE-2026-003", time: "09:13:19", status: "Present" },
    ],
    [
      { reg: "DEMO-CSE-2026-002", time: "09:03:05", status: "Present" },
      { reg: "DEMO-CSE-2026-003", time: "09:10:48", status: "Present" },
      { reg: "DEMO-CSE-2026-004", time: "09:22:17", status: "Late" },
    ],
    [
      { reg: "DEMO-CSE-2026-001", time: "08:58:22", status: "Present" },
      { reg: "DEMO-CSE-2026-002", time: "09:04:40", status: "Present" },
      { reg: "DEMO-CSE-2026-003", time: "09:12:05", status: "Present" },
      { reg: "DEMO-CSE-2026-004", time: "09:23:11", status: "Late" },
    ],
  ];

  const todayDMY = dates[dates.length - 1];
  for (let i = 0; i < dates.length; i++) {
    const dayDate = dates[i];
    for (const entry of aiSchedule[i] ?? []) {
      const student = studentMap.get(entry.reg);
      if (!student) continue;
      await markAttendance({
        studentId: student.id,
        studentName: student.name,
        classId: aiClass.id,
        className: `${aiClass.name} (${aiClass.section})`,
        date: dayDate,
        time: entry.time,
        scheduledEntryTime: aiClass.entryTime,
        closingTime: aiClass.closingTime,
        status: entry.status,
        source: "sample",
        isSample: true,
      });
    }
  }

  // Add today's entries for Data Structures and Embedded Systems so class-wise switching is immediately rich
  const extraToday: Array<{
    cls: ClassSession;
    reg: string;
    time: string;
    status: AttendanceStatus;
  }> = [
    { cls: dsClass, reg: "DEMO-CSE-2026-001", time: "10:14:08", status: "Present" },
    { cls: dsClass, reg: "DEMO-CSE-2026-002", time: "10:19:45", status: "Present" },
    { cls: dsClass, reg: "DEMO-CSE-2026-005", time: "10:37:12", status: "Late" },
    { cls: ecClass, reg: "DEMO-CSE-2026-004", time: "11:28:51", status: "Present" },
    { cls: ecClass, reg: "DEMO-ECE-2026-006", time: "11:36:19", status: "Present" },
  ];

  for (const item of extraToday) {
    const student = studentMap.get(item.reg);
    if (!student) continue;
    await markAttendance({
      studentId: student.id,
      studentName: student.name,
      classId: item.cls.id,
      className: `${item.cls.name} (${item.cls.section})`,
      date: todayDMY,
      time: item.time,
      scheduledEntryTime: item.cls.entryTime,
      closingTime: item.cls.closingTime,
      status: item.status,
      source: "sample",
      isSample: true,
    });
  }

  return { firstClassId: aiClass.id };
}

export async function clearSampleCohort(): Promise<void> {
  const [classes, students, attendance] = await Promise.all([
    getAllClasses(),
    getAllStudents(),
    getAllAttendance(),
  ]);
  const sampleClassIds = new Set(classes.filter((c) => c.isSample).map((c) => c.id));
  const sampleStudentIds = new Set(students.filter((s) => s.isSample).map((s) => s.id));

  const db = await openDb();
  const tx = db.transaction(
    [STORE_CLASSES, STORE_STUDENTS, STORE_SAMPLES, STORE_ATTENDANCE],
    "readwrite"
  );
  const classStore = tx.objectStore(STORE_CLASSES);
  const studentStore = tx.objectStore(STORE_STUDENTS);
  const sampleStore = tx.objectStore(STORE_SAMPLES);
  const attStore = tx.objectStore(STORE_ATTENDANCE);

  for (const id of sampleClassIds) classStore.delete(id);
  for (const id of sampleStudentIds) {
    studentStore.delete(id);
    const keys = await wrapRequest<IDBValidKey[]>(
      sampleStore.index("studentId").getAllKeys(id)
    );
    for (const k of keys) sampleStore.delete(k);
  }
  for (const rec of attendance) {
    if (
      rec.isSample ||
      (rec.studentId && sampleStudentIds.has(rec.studentId)) ||
      sampleClassIds.has(rec.classId)
    ) {
      attStore.delete(rec.id);
    }
  }
  await wrapTransaction(tx);
}
