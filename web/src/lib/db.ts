import type {
  AttendanceRecord,
  AttendanceStatus,
  AuditLogEntry,
  BackupPayload,
  ClassSession,
  FaceSample,
  SafeUser,
  Student,
  UserAccount,
  UserRole,
} from "@/types/attendance";
import {
  computeEntryDeltaMinutes,
  formatDateDMY,
  formatTimeHMS,
  getLastNDatesDMY,
  isValidHHMM,
} from "@/lib/date";
import { generateSaltHex, hashPassword, toSafeUser, verifyPassword } from "@/lib/auth";

const DB_NAME = "face_attendance_recognizer_db";
const DB_VERSION = 4;

const STORE_USERS = "users";
const STORE_CLASSES = "classes";
const STORE_STUDENTS = "students";
const STORE_SAMPLES = "face_samples";
const STORE_ATTENDANCE = "attendance";
const STORE_AUDIT = "audit_logs";

const MAX_IMPORT_BYTES = 25 * 1024 * 1024;
const MAX_IMPORT_CLASSES = 500;
const MAX_IMPORT_STUDENTS = 5000;
const MAX_IMPORT_SAMPLES = 25000;
const MAX_IMPORT_ATTENDANCE = 50000;

export const GENERAL_CLASS_ID = "general";
export const GENERAL_CLASS_NAME = "General";

// Precomputed salted PBKDF2-HMAC-SHA-256 (100,000 iterations, 256-bit) account seeds.
// Plaintext passwords are never shipped in client bundles or committed to source.
const SEED_ACCOUNT_HASHES = {
  admin: {
    id: "demo-admin",
    username: "shreyas.admin",
    salt: "023e1bb04b70b3c3f1db9527476ca436",
    passwordHash: "1958d0419a24840e1666df0b93d851facafc4e3b451f179807b9e75e8dfdb76e",
  },
  teacher1: {
    id: "demo-teacher-1",
    username: "anjali.faculty",
    salt: "d31a83f2b1e0d2744bf60c0f6b5fb2a1",
    passwordHash: "22a97b7eda9d576fe73eee294eeca21024aafa95d8e0bf2cc97ee1fc05f78d40",
  },
  teacher2: {
    id: "demo-teacher-2",
    username: "rajesh.faculty",
    salt: "d8a42b3ba2d4d0515ec310635cd9168d",
    passwordHash: "3a22da1df08c02bd7c70ba25038aa4309796ecc3cbb9f640dec4d4f76c5dec2e",
  },
  student1: {
    id: "demo-student-user-1",
    username: "24CSE001",
    salt: "bd953e9236a948c3dfd07aacf7e45aeb",
    passwordHash: "ee877eefe90c28e65af1b323428b29d4b6d518300f3465ceba345779442932cd",
  },
} as const;

const LEGACY_WEAK_USERNAMES = new Set(["admin", "teacher1", "teacher2"]);

let dbPromise: Promise<IDBDatabase> | null = null;
let seedPromise: Promise<void> | null = null;

function createId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function openDb(): Promise<IDBDatabase> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.reject(new Error("IndexedDB is unavailable in this environment"));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = request.result;
      const tx = request.transaction!;

      if (!db.objectStoreNames.contains(STORE_USERS)) {
        const userStore = db.createObjectStore(STORE_USERS, { keyPath: "id" });
        userStore.createIndex("username", "username", { unique: true });
      }

      if (!db.objectStoreNames.contains(STORE_AUDIT)) {
        db.createObjectStore(STORE_AUDIT, { keyPath: "id" });
      }

      if (!db.objectStoreNames.contains(STORE_CLASSES)) {
        db.createObjectStore(STORE_CLASSES, { keyPath: "id" });
      } else if (event.oldVersion < 3) {
        const classStore = tx.objectStore(STORE_CLASSES);
        const cur = classStore.openCursor();
        cur.onsuccess = () => {
          const cursor = cur.result;
          if (!cursor) return;
          const val = cursor.value as Partial<ClassSession>;
          if (!val.teacherId) {
            cursor.update({
              ...val,
              teacherId: "demo-teacher-1",
              teacherName: val.teacherName || "Prof. Anjali Verma",
            });
          }
          cursor.continue();
        };
      }

      if (!db.objectStoreNames.contains(STORE_STUDENTS)) {
        const studentStore = db.createObjectStore(STORE_STUDENTS, { keyPath: "id" });
        studentStore.createIndex("registration", "registration", { unique: true });
      } else if (event.oldVersion < 3) {
        const studentStore = tx.objectStore(STORE_STUDENTS);
        const cur = studentStore.openCursor();
        cur.onsuccess = () => {
          const cursor = cur.result;
          if (!cursor) return;
          const val = cursor.value as Partial<Student>;
          cursor.update({
            ...val,
            classIds: Array.isArray(val.classIds) ? val.classIds : [],
            registeredByName: val.registeredByName || "Admin",
            registeredByRole: val.registeredByRole || "admin",
          });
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
        const cur = attStore.openCursor();
        cur.onsuccess = () => {
          const cursor = cur.result;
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
      reject(request.error ?? new Error("Failed to open local database"));
    };
  });

  return dbPromise;
}

function wrapRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Database operation failed"));
  });
}

function wrapTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Database transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("Database transaction aborted"));
  });
}

function dmyToSortKey(dateDMY: string, timeHMS: string): string {
  const parts = dateDMY.split("-");
  const isoDate = parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : dateDMY;
  return `${isoDate}T${timeHMS}`;
}

// =====================================
// AUDIT LOG
// =====================================

export async function recordAuditLog(input: {
  actorName: string;
  actorRole: UserRole | "system";
  action: AuditLogEntry["action"];
  targetName?: string;
  details: string;
  timeZone?: string;
}): Promise<AuditLogEntry> {
  const tz = input.timeZone ?? "Asia/Kolkata";
  const now = new Date();
  const entry: AuditLogEntry = {
    id: createId(),
    actorName: input.actorName.slice(0, 100),
    actorRole: input.actorRole,
    action: input.action,
    targetName: input.targetName?.slice(0, 120),
    details: input.details.slice(0, 500),
    date: formatDateDMY(now, tz),
    time: formatTimeHMS(now, tz),
    createdAt: Date.now(),
  };
  const db = await openDb();
  const tx = db.transaction(STORE_AUDIT, "readwrite");
  tx.objectStore(STORE_AUDIT).add(entry);
  await wrapTransaction(tx);
  return entry;
}

export async function getAllAuditLogs(): Promise<AuditLogEntry[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_AUDIT, "readonly");
  const rows = await wrapRequest<AuditLogEntry[]>(tx.objectStore(STORE_AUDIT).getAll());
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

// =====================================
// BOOTSTRAP SEEDING (Initial accounts + class roster)
// =====================================

export async function ensureSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    const db = await openDb();
    const checkTx = db.transaction(STORE_USERS, "readonly");
    const existingUsers = await wrapRequest<UserAccount[]>(
      checkTx.objectStore(STORE_USERS).getAll()
    );

    const nowIso = new Date().toISOString();
    const adminUser: UserAccount = {
      id: SEED_ACCOUNT_HASHES.admin.id,
      username: SEED_ACCOUNT_HASHES.admin.username,
      role: "admin",
      displayName: "Dr. Shreyas Goyal",
      department: "Administration",
      salt: SEED_ACCOUNT_HASHES.admin.salt,
      passwordHash: SEED_ACCOUNT_HASHES.admin.passwordHash,
      createdAt: nowIso,
      isDemo: false,
    };

    const teacher1: UserAccount = {
      id: SEED_ACCOUNT_HASHES.teacher1.id,
      username: SEED_ACCOUNT_HASHES.teacher1.username,
      role: "teacher",
      displayName: "Prof. Anjali Verma",
      department: "Computer Science",
      defaultEntryTime: "09:00",
      defaultClosingTime: "09:15",
      salt: SEED_ACCOUNT_HASHES.teacher1.salt,
      passwordHash: SEED_ACCOUNT_HASHES.teacher1.passwordHash,
      createdAt: nowIso,
      isDemo: false,
    };

    const teacher2: UserAccount = {
      id: SEED_ACCOUNT_HASHES.teacher2.id,
      username: SEED_ACCOUNT_HASHES.teacher2.username,
      role: "teacher",
      displayName: "Prof. Rajesh Nair",
      department: "Computer Science",
      defaultEntryTime: "10:15",
      defaultClosingTime: "10:30",
      salt: SEED_ACCOUNT_HASHES.teacher2.salt,
      passwordHash: SEED_ACCOUNT_HASHES.teacher2.passwordHash,
      createdAt: nowIso,
      isDemo: false,
    };

    // Upgrade legacy seeded accounts that used old weak credentials in-place,
    // preserving classes, students, attendance records, and any user-created accounts.
    if (existingUsers.length > 0) {
      const seedMap = new Map<string, UserAccount>([
        [adminUser.id, adminUser],
        [teacher1.id, teacher1],
        [teacher2.id, teacher2],
        [
          SEED_ACCOUNT_HASHES.student1.id,
          {
            id: SEED_ACCOUNT_HASHES.student1.id,
            username: SEED_ACCOUNT_HASHES.student1.username,
            role: "student",
            displayName: "Aarav Sharma",
            department: "Computer Science",
            linkedStudentId: "demo-stu-1",
            salt: SEED_ACCOUNT_HASHES.student1.salt,
            passwordHash: SEED_ACCOUNT_HASHES.student1.passwordHash,
            createdAt: nowIso,
            isDemo: false,
          },
        ],
      ]);

      const toUpgrade = existingUsers.filter((u) => {
        const replacement = seedMap.get(u.id);
        if (!replacement) return false;
        return (
          u.isDemo === true ||
          LEGACY_WEAK_USERNAMES.has(u.username.toLowerCase())
        );
      });

      if (toUpgrade.length > 0) {
        const upgradeTx = db.transaction(STORE_USERS, "readwrite");
        const uStore = upgradeTx.objectStore(STORE_USERS);
        for (const old of toUpgrade) {
          const replacement = seedMap.get(old.id)!;
          uStore.put({
            ...old,
            username: replacement.username,
            salt: replacement.salt,
            passwordHash: replacement.passwordHash,
            isDemo: false,
          });
        }
        await wrapTransaction(upgradeTx);
      }
      return;
    }

    // Seed demo classes owned separately by Teacher 1 and Teacher 2
    const c1: ClassSession = {
      id: "demo-cls-ai",
      name: "AI & ML",
      code: "CS301",
      department: "Computer Science",
      section: "A",
      room: "Lab 204",
      teacherId: teacher1.id,
      teacherName: teacher1.displayName,
      entryTime: "09:00",
      closingTime: "09:15",
      createdAt: nowIso,
      isSample: true,
    };

    const c2: ClassSession = {
      id: "demo-cls-ds",
      name: "Data Structures",
      code: "CS204",
      department: "Computer Science",
      section: "A",
      room: "Room 308",
      teacherId: teacher2.id,
      teacherName: teacher2.displayName,
      entryTime: "10:15",
      closingTime: "10:30",
      createdAt: nowIso,
      isSample: true,
    };

    const c3: ClassSession = {
      id: "demo-cls-ec",
      name: "Embedded Systems",
      code: "EC212",
      department: "Electronics",
      section: "B",
      room: "Lab 112",
      teacherId: teacher1.id,
      teacherName: teacher1.displayName,
      entryTime: "11:30",
      closingTime: "11:45",
      createdAt: nowIso,
      isSample: true,
    };

    const s1: Student = {
      id: "demo-stu-1",
      name: "Aarav Sharma",
      registration: "24CSE001",
      department: "Computer Science",
      branch: "AI & ML",
      section: "A",
      batch: "2024-28",
      roll: "01",
      classIds: [c1.id, c2.id],
      registeredByName: "Dr. Shreyas Goyal",
      registeredByRole: "admin",
      registeredById: adminUser.id,
      createdAt: nowIso,
      isSample: true,
    };
    const s2: Student = {
      id: "demo-stu-2",
      name: "Ananya Verma",
      registration: "24CSE002",
      department: "Computer Science",
      branch: "AI & ML",
      section: "A",
      batch: "2024-28",
      roll: "02",
      classIds: [c1.id, c2.id],
      registeredByName: "Prof. Anjali Verma",
      registeredByRole: "teacher",
      registeredById: teacher1.id,
      createdAt: nowIso,
      isSample: true,
    };
    const s3: Student = {
      id: "demo-stu-3",
      name: "Rohan Kulkarni",
      registration: "24CSE003",
      department: "Computer Science",
      branch: "AI & ML",
      section: "A",
      batch: "2024-28",
      roll: "03",
      classIds: [c1.id, c2.id],
      registeredByName: "Rohan Kulkarni",
      registeredByRole: "self",
      createdAt: nowIso,
      isSample: true,
    };
    const s4: Student = {
      id: "demo-stu-4",
      name: "Meera Nair",
      registration: "24CSE004",
      department: "Computer Science",
      branch: "Data Science",
      section: "A",
      batch: "2024-28",
      roll: "14",
      classIds: [c1.id, c3.id],
      registeredByName: "Prof. Rajesh Nair",
      registeredByRole: "teacher",
      registeredById: teacher2.id,
      createdAt: nowIso,
      isSample: true,
    };
    const s5: Student = {
      id: "demo-stu-5",
      name: "Kabir Malhotra",
      registration: "24CSE005",
      department: "Computer Science",
      branch: "Data Science",
      section: "B",
      batch: "2024-28",
      roll: "18",
      classIds: [c2.id, c3.id],
      registeredByName: "Prof. Rajesh Nair",
      registeredByRole: "teacher",
      registeredById: teacher2.id,
      createdAt: nowIso,
      isSample: true,
    };
    const s6: Student = {
      id: "demo-stu-6",
      name: "Diya Patel",
      registration: "24ECE006",
      department: "Electronics",
      branch: "Embedded Systems",
      section: "B",
      batch: "2024-28",
      roll: "09",
      classIds: [c3.id],
      registeredByName: "Diya Patel",
      registeredByRole: "self",
      createdAt: nowIso,
      isSample: true,
    };

    const studentUser1: UserAccount = {
      id: SEED_ACCOUNT_HASHES.student1.id,
      username: SEED_ACCOUNT_HASHES.student1.username,
      role: "student",
      displayName: "Aarav Sharma",
      department: "Computer Science",
      linkedStudentId: s1.id,
      salt: SEED_ACCOUNT_HASHES.student1.salt,
      passwordHash: SEED_ACCOUNT_HASHES.student1.passwordHash,
      createdAt: nowIso,
      isDemo: false,
    };

    const tx = db.transaction(
      [STORE_USERS, STORE_CLASSES, STORE_STUDENTS, STORE_ATTENDANCE, STORE_AUDIT],
      "readwrite"
    );
    const uStore = tx.objectStore(STORE_USERS);
    const cStore = tx.objectStore(STORE_CLASSES);
    const stStore = tx.objectStore(STORE_STUDENTS);
    const aStore = tx.objectStore(STORE_ATTENDANCE);
    const logStore = tx.objectStore(STORE_AUDIT);

    uStore.put(adminUser);
    uStore.put(teacher1);
    uStore.put(teacher2);
    uStore.put(studentUser1);

    // Preserve any existing classes/students from prior versions
    const existingStudents = await wrapRequest<Student[]>(stStore.getAll());
    const existingRegs = new Set(existingStudents.map((s) => s.registration));
    const existingClasses = await wrapRequest<ClassSession[]>(cStore.getAll());
    const existingClassIds = new Set(existingClasses.map((c) => c.id));

    for (const cls of [c1, c2, c3]) {
      if (!existingClassIds.has(cls.id)) cStore.put(cls);
    }
    for (const stu of [s1, s2, s3, s4, s5, s6]) {
      if (!existingRegs.has(stu.registration)) stStore.put(stu);
    }

    const dates = getLastNDatesDMY(7, "Asia/Kolkata");
    const todayDMY = dates[dates.length - 1];
    const baseMs = Date.now();
    const sampleAttendance: Array<{
      stu: Student;
      cls: ClassSession;
      date: string;
      time: string;
      status: AttendanceStatus;
      offset: number;
    }> = [
      { stu: s1, cls: c1, date: todayDMY, time: "08:57:14", status: "Present", offset: 1 },
      { stu: s2, cls: c1, date: todayDMY, time: "09:04:32", status: "Present", offset: 2 },
      { stu: s3, cls: c1, date: todayDMY, time: "09:11:18", status: "Present", offset: 3 },
      { stu: s4, cls: c1, date: todayDMY, time: "09:24:19", status: "Late", offset: 4 },
      { stu: s1, cls: c2, date: todayDMY, time: "10:13:08", status: "Present", offset: 5 },
      { stu: s2, cls: c2, date: todayDMY, time: "10:19:45", status: "Present", offset: 6 },
      { stu: s5, cls: c2, date: todayDMY, time: "10:37:12", status: "Late", offset: 7 },
      { stu: s4, cls: c3, date: todayDMY, time: "11:28:51", status: "Present", offset: 8 },
      { stu: s6, cls: c3, date: todayDMY, time: "11:36:19", status: "Present", offset: 9 },
      // Previous days for trend chart
      { stu: s1, cls: c1, date: dates[dates.length - 2], time: "08:59:11", status: "Present", offset: 10 },
      { stu: s2, cls: c1, date: dates[dates.length - 2], time: "09:06:40", status: "Present", offset: 11 },
      { stu: s4, cls: c1, date: dates[dates.length - 2], time: "09:22:15", status: "Late", offset: 12 },
      { stu: s1, cls: c1, date: dates[dates.length - 3], time: "09:01:22", status: "Present", offset: 13 },
      { stu: s2, cls: c1, date: dates[dates.length - 3], time: "09:08:05", status: "Present", offset: 14 },
      { stu: s3, cls: c1, date: dates[dates.length - 3], time: "09:12:41", status: "Present", offset: 15 },
      { stu: s1, cls: c1, date: dates[dates.length - 4], time: "08:56:30", status: "Present", offset: 16 },
      { stu: s3, cls: c1, date: dates[dates.length - 4], time: "09:21:21", status: "Late", offset: 17 },
      { stu: s4, cls: c1, date: dates[dates.length - 4], time: "09:08:49", status: "Present", offset: 18 },
      { stu: s1, cls: c1, date: dates[dates.length - 5], time: "09:02:18", status: "Present", offset: 19 },
      { stu: s2, cls: c1, date: dates[dates.length - 5], time: "09:05:03", status: "Present", offset: 20 },
      { stu: s3, cls: c1, date: dates[dates.length - 5], time: "09:09:55", status: "Present", offset: 21 },
      { stu: s4, cls: c1, date: dates[dates.length - 5], time: "09:14:40", status: "Present", offset: 22 },
      { stu: s1, cls: c1, date: dates[dates.length - 6], time: "08:59:42", status: "Present", offset: 23 },
      { stu: s2, cls: c1, date: dates[dates.length - 6], time: "09:06:27", status: "Present", offset: 24 },
      { stu: s4, cls: c1, date: dates[dates.length - 6], time: "09:12:08", status: "Present", offset: 25 },
      { stu: s1, cls: c1, date: dates[dates.length - 7], time: "08:57:14", status: "Present", offset: 26 },
      { stu: s2, cls: c1, date: dates[dates.length - 7], time: "09:04:32", status: "Present", offset: 27 },
      { stu: s3, cls: c1, date: dates[dates.length - 7], time: "09:11:18", status: "Present", offset: 28 },
      { stu: s4, cls: c1, date: dates[dates.length - 7], time: "09:24:19", status: "Late", offset: 29 },
    ];

    const existingAtt = await wrapRequest<AttendanceRecord[]>(aStore.getAll());
    const existingAttKeys = new Set(
      existingAtt.map((a) => `${a.studentName}\0${a.attendanceDate}\0${a.classId}`)
    );

    for (const item of sampleAttendance) {
      const key = `${item.stu.name}\0${item.date}\0${item.cls.id}`;
      if (existingAttKeys.has(key)) continue;
      aStore.put({
        id: `demo-att-${item.offset}`,
        studentId: item.stu.id,
        studentName: item.stu.name,
        classId: item.cls.id,
        className: `${item.cls.name} (${item.cls.section})`,
        teacherId: item.cls.teacherId,
        teacherName: item.cls.teacherName,
        attendanceDate: item.date,
        attendanceTime: item.time,
        scheduledEntryTime: item.cls.entryTime,
        closingTime: item.cls.closingTime,
        deltaMinutes: computeEntryDeltaMinutes(item.time, item.cls.entryTime),
        status: item.status,
        source: "sample",
        isSample: true,
        createdAt: baseMs - item.offset * 1000,
      } satisfies AttendanceRecord);
    }

    const seedLogs: AuditLogEntry[] = [
      {
        id: "seed-log-1",
        actorName: "Dr. Shreyas Goyal",
        actorRole: "admin",
        action: "student_registered",
        targetName: "Aarav Sharma",
        details: "Reg 24CSE001 · Roll 01 · CSE · AI & ML · Sec A · Batch 2024-28",
        date: todayDMY,
        time: "08:30:00",
        createdAt: baseMs - 600_000,
      },
      {
        id: "seed-log-2",
        actorName: "Prof. Anjali Verma",
        actorRole: "teacher",
        action: "student_registered",
        targetName: "Ananya Verma",
        details: "Reg 24CSE002 · Roll 02 · CSE · AI & ML · Sec A · Batch 2024-28",
        date: todayDMY,
        time: "08:34:12",
        createdAt: baseMs - 500_000,
      },
      {
        id: "seed-log-3",
        actorName: "Rohan Kulkarni",
        actorRole: "student",
        action: "student_registered",
        targetName: "Rohan Kulkarni",
        details: "Self-registered · Reg 24CSE003 · Roll 03 · CSE · AI & ML · Sec A",
        date: todayDMY,
        time: "08:40:45",
        createdAt: baseMs - 400_000,
      },
      {
        id: "seed-log-4",
        actorName: "Prof. Rajesh Nair",
        actorRole: "teacher",
        action: "class_created",
        targetName: "Data Structures",
        details: "CS204 · Sec A · Entry 10:15 → Cutoff 10:30 · Room 308",
        date: todayDMY,
        time: "08:45:10",
        createdAt: baseMs - 300_000,
      },
      {
        id: "seed-log-5",
        actorName: "Diya Patel",
        actorRole: "student",
        action: "student_registered",
        targetName: "Diya Patel",
        details: "Self-registered · Reg 24ECE006 · Roll 09 · ECE · Embedded Systems · Sec B",
        date: todayDMY,
        time: "08:50:28",
        createdAt: baseMs - 200_000,
      },
    ];
    for (const entry of seedLogs) logStore.put(entry);

    await wrapTransaction(tx);
  })();
  try {
    await seedPromise;
  } finally {
    seedPromise = null;
  }
}

// =====================================
// AUTH & USERS
// =====================================

export async function authenticateUser(
  username: string,
  password: string,
  expectedRole?: UserRole
): Promise<SafeUser> {
  await ensureSeeded();
  const cleanUser = username.trim().toLowerCase();
  if (!cleanUser || !password) {
    throw new Error("Enter both user ID and password");
  }

  const db = await openDb();
  const tx = db.transaction(STORE_USERS, "readonly");
  const all = await wrapRequest<UserAccount[]>(tx.objectStore(STORE_USERS).getAll());
  const account = all.find((u) => u.username.toLowerCase() === cleanUser);

  if (!account) {
    throw new Error("Invalid user ID or password");
  }
  const ok = await verifyPassword(password, account.salt, account.passwordHash);
  if (!ok) {
    throw new Error("Invalid user ID or password");
  }
  if (expectedRole && account.role !== expectedRole) {
    throw new Error("Invalid user ID or password");
  }
  return toSafeUser(account);
}

export async function getUserById(userId: string): Promise<SafeUser | null> {
  await ensureSeeded();
  const db = await openDb();
  const tx = db.transaction(STORE_USERS, "readonly");
  const acc = await wrapRequest<UserAccount | undefined>(
    tx.objectStore(STORE_USERS).get(userId)
  );
  return acc ? toSafeUser(acc) : null;
}

export async function getAllSafeUsers(): Promise<SafeUser[]> {
  await ensureSeeded();
  const db = await openDb();
  const tx = db.transaction(STORE_USERS, "readonly");
  const rows = await wrapRequest<UserAccount[]>(tx.objectStore(STORE_USERS).getAll());
  return rows.map(toSafeUser).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function createTeacherAccount(input: {
  username: string;
  password: string;
  displayName: string;
  department: string;
  defaultEntryTime: string;
  defaultClosingTime: string;
}): Promise<SafeUser> {
  const cleanUser = input.username.trim().toLowerCase();
  const displayName = input.displayName.trim();
  if (!cleanUser || !displayName || input.password.length < 6) {
    throw new Error("Name, username, and password (6+ chars) are required");
  }
  const entryTime = isValidHHMM(input.defaultEntryTime) ? input.defaultEntryTime : "09:00";
  const closingTime = isValidHHMM(input.defaultClosingTime) ? input.defaultClosingTime : "09:15";
  if (closingTime < entryTime) {
    throw new Error("Late cutoff must be at or after entry time");
  }

  const salt = generateSaltHex();
  const passwordHash = await hashPassword(input.password, salt);

  const account: UserAccount = {
    id: createId(),
    username: cleanUser.slice(0, 48),
    role: "teacher",
    displayName: displayName.slice(0, 100),
    department: input.department.trim().slice(0, 80),
    defaultEntryTime: entryTime,
    defaultClosingTime: closingTime,
    salt,
    passwordHash,
    createdAt: new Date().toISOString(),
  };

  const db = await openDb();
  const tx = db.transaction(STORE_USERS, "readwrite");
  const store = tx.objectStore(STORE_USERS);
  const existing = await wrapRequest<UserAccount[]>(store.getAll());
  if (existing.some((u) => u.username.toLowerCase() === cleanUser)) {
    throw new Error("Username already exists");
  }
  store.add(account);
  await wrapTransaction(tx);
  return toSafeUser(account);
}

export async function updateTeacherAccount(input: {
  id: string;
  displayName: string;
  department: string;
  defaultEntryTime: string;
  defaultClosingTime: string;
  newPassword?: string;
}): Promise<SafeUser> {
  const entryTime = isValidHHMM(input.defaultEntryTime) ? input.defaultEntryTime : "09:00";
  const closingTime = isValidHHMM(input.defaultClosingTime) ? input.defaultClosingTime : "09:15";
  if (closingTime < entryTime) {
    throw new Error("Late cutoff must be at or after entry time");
  }

  const db = await openDb();
  const tx = db.transaction([STORE_USERS, STORE_CLASSES], "readwrite");
  const store = tx.objectStore(STORE_USERS);
  const existing = await wrapRequest<UserAccount | undefined>(store.get(input.id));
  if (!existing) throw new Error("Teacher account not found");

  let salt = existing.salt;
  let passwordHash = existing.passwordHash;
  if (input.newPassword && input.newPassword.trim().length > 0) {
    if (input.newPassword.trim().length < 6) {
      throw new Error("New password must be at least 6 characters");
    }
    salt = generateSaltHex();
    passwordHash = await hashPassword(input.newPassword.trim(), salt);
  }

  const updated: UserAccount = {
    ...existing,
    displayName: input.displayName.trim().slice(0, 100) || existing.displayName,
    department: input.department.trim().slice(0, 80),
    defaultEntryTime: entryTime,
    defaultClosingTime: closingTime,
    salt,
    passwordHash,
  };
  store.put(updated);

  // Sync teacher displayName on owned classes
  const cStore = tx.objectStore(STORE_CLASSES);
  const classes = await wrapRequest<ClassSession[]>(cStore.getAll());
  for (const cls of classes) {
    if (cls.teacherId === updated.id && cls.teacherName !== updated.displayName) {
      cStore.put({ ...cls, teacherName: updated.displayName });
    }
  }
  await wrapTransaction(tx);
  return toSafeUser(updated);
}

export async function deleteTeacherAccount(teacherId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_USERS, "readwrite");
  tx.objectStore(STORE_USERS).delete(teacherId);
  await wrapTransaction(tx);
}

export async function updateUserPassword(
  userId: string,
  newPassword: string
): Promise<void> {
  if (newPassword.trim().length < 6) {
    throw new Error("Password must be at least 6 characters");
  }
  const db = await openDb();
  const tx = db.transaction(STORE_USERS, "readwrite");
  const store = tx.objectStore(STORE_USERS);
  const existing = await wrapRequest<UserAccount | undefined>(store.get(userId));
  if (!existing) throw new Error("Account not found");
  const salt = generateSaltHex();
  const passwordHash = await hashPassword(newPassword.trim(), salt);
  store.put({ ...existing, salt, passwordHash });
  await wrapTransaction(tx);
}

export async function registerSelfStudent(input: {
  name: string;
  registration: string;
  roll: string;
  department: string;
  branch: string;
  section: string;
  batch: string;
  password: string;
  timeZone?: string;
}): Promise<{ user: SafeUser; student: Student }> {
  await ensureSeeded();
  const cleanName = input.name.trim();
  const cleanReg = input.registration.trim();
  const cleanRoll = input.roll.trim();
  const username = cleanReg.toLowerCase();

  if (!cleanName || !cleanReg || !cleanRoll || input.password.length < 6) {
    throw new Error("Name, registration no, roll number, and password (6+ chars) are required");
  }

  const salt = generateSaltHex();
  const passwordHash = await hashPassword(input.password, salt);
  const nowIso = new Date().toISOString();
  const studentId = createId();

  const student: Student = {
    id: studentId,
    name: cleanName.slice(0, 120),
    registration: cleanReg.slice(0, 64),
    department: input.department.trim().slice(0, 80),
    branch: input.branch.trim().slice(0, 80),
    section: input.section.trim().slice(0, 32),
    batch: input.batch.trim().slice(0, 32),
    roll: cleanRoll.slice(0, 48),
    classIds: [],
    registeredByName: cleanName.slice(0, 100),
    registeredByRole: "self",
    createdAt: nowIso,
  };

  // Always force role = "student" on self-registration (zero privilege escalation)
  const userAccount: UserAccount = {
    id: createId(),
    username: username.slice(0, 64),
    role: "student",
    displayName: cleanName.slice(0, 100),
    department: input.department.trim().slice(0, 80),
    linkedStudentId: studentId,
    salt,
    passwordHash,
    createdAt: nowIso,
  };

  const db = await openDb();
  const tx = db.transaction([STORE_USERS, STORE_STUDENTS], "readwrite");
  const uStore = tx.objectStore(STORE_USERS);
  const sStore = tx.objectStore(STORE_STUDENTS);
  const existingUsers = await wrapRequest<UserAccount[]>(uStore.getAll());
  if (existingUsers.some((u) => u.username.toLowerCase() === username)) {
    throw new Error("An account with this registration number already exists");
  }

  try {
    sStore.add(student);
    uStore.add(userAccount);
    await wrapTransaction(tx);
  } catch (err) {
    if (err instanceof DOMException && err.name === "ConstraintError") {
      throw new Error("Registration number already exists");
    }
    throw err;
  }

  await recordAuditLog({
    actorName: cleanName,
    actorRole: "student",
    action: "student_registered",
    targetName: cleanName,
    details: `Self-registered · Reg ${student.registration} · Roll ${student.roll}${student.department ? ` · ${student.department}` : ""}${student.branch ? ` · ${student.branch}` : ""}${student.section ? ` · Sec ${student.section}` : ""}${student.batch ? ` · ${student.batch}` : ""}`,
    timeZone: input.timeZone,
  });

  return { user: toSafeUser(userAccount), student };
}

// =====================================
// CLASSES
// =====================================

export async function getAllClasses(): Promise<ClassSession[]> {
  await ensureSeeded();
  const db = await openDb();
  const tx = db.transaction(STORE_CLASSES, "readonly");
  const rows = await wrapRequest<ClassSession[]>(tx.objectStore(STORE_CLASSES).getAll());
  return rows.sort((a, b) => a.entryTime.localeCompare(b.entryTime));
}

export async function addClassSession(
  input: Omit<ClassSession, "id" | "createdAt">
): Promise<ClassSession> {
  const name = input.name.trim();
  if (!name) throw new Error("Class name is required");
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
    teacherId: input.teacherId || "demo-teacher-1",
    teacherName: input.teacherName || "Faculty",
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
  if (!name) throw new Error("Class name is required");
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
  await ensureSeeded();
  const db = await openDb();
  const tx = db.transaction(STORE_STUDENTS, "readonly");
  const rows = await wrapRequest<Student[]>(tx.objectStore(STORE_STUDENTS).getAll());
  return rows
    .map((s) => ({
      ...s,
      classIds: Array.isArray(s.classIds) ? s.classIds : [],
      registeredByName: s.registeredByName || "Admin",
      registeredByRole: s.registeredByRole || "admin",
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function addStudent(
  input: Omit<Student, "id" | "createdAt"> & { loginPassword?: string }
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
    registeredByName: input.registeredByName || "Admin",
    registeredByRole: input.registeredByRole || "admin",
    registeredById: input.registeredById,
    createdAt: new Date().toISOString(),
    isSample: Boolean(input.isSample),
  };

  let studentUser: UserAccount | null = null;
  if (input.loginPassword && input.loginPassword.trim().length >= 6) {
    const salt = generateSaltHex();
    const passwordHash = await hashPassword(input.loginPassword.trim(), salt);
    studentUser = {
      id: createId(),
      username: cleanReg.toLowerCase().slice(0, 64),
      role: "student",
      displayName: cleanName.slice(0, 100),
      department: input.department.trim().slice(0, 80),
      linkedStudentId: record.id,
      salt,
      passwordHash,
      createdAt: record.createdAt,
    };
  }

  const tx = db.transaction(
    studentUser ? [STORE_STUDENTS, STORE_USERS] : [STORE_STUDENTS],
    "readwrite"
  );
  try {
    tx.objectStore(STORE_STUDENTS).add(record);
    if (studentUser) {
      const uStore = tx.objectStore(STORE_USERS);
      const users = await wrapRequest<UserAccount[]>(uStore.getAll());
      if (users.some((u) => u.username.toLowerCase() === studentUser!.username)) {
        throw new Error("A portal login already exists for this registration number");
      }
      uStore.add(studentUser);
    }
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
  const tx = db.transaction([STORE_STUDENTS, STORE_SAMPLES, STORE_USERS], "readwrite");
  tx.objectStore(STORE_STUDENTS).delete(studentId);
  const index = tx.objectStore(STORE_SAMPLES).index("studentId");
  const keys = await wrapRequest<IDBValidKey[]>(index.getAllKeys(studentId));
  const sampleStore = tx.objectStore(STORE_SAMPLES);
  for (const key of keys) sampleStore.delete(key);

  const uStore = tx.objectStore(STORE_USERS);
  const users = await wrapRequest<UserAccount[]>(uStore.getAll());
  for (const u of users) {
    if (u.role === "student" && u.linkedStudentId === studentId) {
      uStore.delete(u.id);
    }
  }
  await wrapTransaction(tx);
}

// =====================================
// FACE SAMPLES
// =====================================

export async function getAllFaceSamples(): Promise<FaceSample[]> {
  await ensureSeeded();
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
  for (const key of existingKeys) store.delete(key);
  const now = new Date().toISOString();
  const created: FaceSample[] = newSamples.map((sample) => ({
    id: createId(),
    studentId,
    descriptor: sample.descriptor,
    thumbnail: sample.thumbnail,
    poseLabel: sample.poseLabel.slice(0, 40),
    capturedAt: now,
  }));
  for (const item of created) store.add(item);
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
  for (const item of created) store.add(item);
  await wrapTransaction(tx);
  return created;
}

export async function clearStudentFaceSamples(studentId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_SAMPLES, "readwrite");
  const store = tx.objectStore(STORE_SAMPLES);
  const keys = await wrapRequest<IDBValidKey[]>(store.index("studentId").getAllKeys(studentId));
  for (const key of keys) store.delete(key);
  await wrapTransaction(tx);
}

// =====================================
// ATTENDANCE
// =====================================

export async function getAllAttendance(): Promise<AttendanceRecord[]> {
  await ensureSeeded();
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
  teacherId?: string;
  teacherName?: string;
  status: AttendanceStatus;
  date?: string;
  time?: string;
  timeZone?: string;
  scheduledEntryTime?: string;
  closingTime?: string;
  confidence?: number;
  source: AttendanceRecord["source"];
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
    teacherId: input.teacherId,
    teacherName: input.teacherName,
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
    [STORE_CLASSES, STORE_STUDENTS, STORE_SAMPLES, STORE_ATTENDANCE, STORE_AUDIT],
    "readwrite"
  );
  tx.objectStore(STORE_CLASSES).clear();
  tx.objectStore(STORE_STUDENTS).clear();
  tx.objectStore(STORE_SAMPLES).clear();
  tx.objectStore(STORE_ATTENDANCE).clear();
  tx.objectStore(STORE_AUDIT).clear();
  await wrapTransaction(tx);
}

// =====================================
// BACKUP & RESTORE
// =====================================

export async function exportBackup(): Promise<BackupPayload> {
  const [users, classes, students, faceSamples, attendance, auditLogs] =
    await Promise.all([
      getAllSafeUsers(),
      getAllClasses(),
      getAllStudents(),
      getAllFaceSamples(),
      getAllAttendance(),
      getAllAuditLogs(),
    ]);
  return {
    schemaVersion: 3,
    exportedAt: new Date().toISOString(),
    users,
    classes,
    students,
    faceSamples,
    attendance,
    auditLogs,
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
    (parsed.schemaVersion !== 1 && parsed.schemaVersion !== 2 && parsed.schemaVersion !== 3)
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

  const validClasses: ClassSession[] = rawClasses
    .filter((i): i is Record<string, unknown> => isRecordObject(i) && typeof i.id === "string" && typeof i.name === "string")
    .map((item) => ({
      id: String(item.id).slice(0, 80),
      name: String(item.name).trim().slice(0, 80),
      code: typeof item.code === "string" ? item.code.slice(0, 24) : "",
      department: typeof item.department === "string" ? item.department.slice(0, 80) : "",
      section: typeof item.section === "string" ? item.section.slice(0, 24) : "",
      room: typeof item.room === "string" ? item.room.slice(0, 40) : "",
      teacherId: typeof item.teacherId === "string" ? item.teacherId.slice(0, 80) : "demo-teacher-1",
      teacherName: typeof item.teacherName === "string" ? item.teacherName.slice(0, 100) : "Prof. Anjali Verma",
      entryTime: isValidHHMM(item.entryTime) ? item.entryTime : "09:00",
      closingTime: isValidHHMM(item.closingTime) ? item.closingTime : "09:15",
      createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
      isSample: Boolean(item.isSample),
    }));

  const validStudents: Student[] = rawStudents
    .filter(
      (i): i is Record<string, unknown> =>
        isRecordObject(i) &&
        typeof i.id === "string" &&
        typeof i.name === "string" &&
        typeof i.registration === "string" &&
        typeof i.roll === "string"
    )
    .map((item) => ({
      id: String(item.id).slice(0, 80),
      name: String(item.name).trim().slice(0, 120),
      registration: String(item.registration).trim().slice(0, 64),
      department: typeof item.department === "string" ? item.department.slice(0, 80) : "",
      branch: typeof item.branch === "string" ? item.branch.slice(0, 80) : "",
      section: typeof item.section === "string" ? item.section.slice(0, 32) : "",
      batch: typeof item.batch === "string" ? item.batch.slice(0, 32) : "",
      roll: String(item.roll).trim().slice(0, 48),
      classIds: Array.isArray(item.classIds)
        ? item.classIds.filter((x): x is string => typeof x === "string").slice(0, 100)
        : [],
      registeredByName: typeof item.registeredByName === "string" ? item.registeredByName.slice(0, 100) : "Admin",
      registeredByRole:
        item.registeredByRole === "teacher" || item.registeredByRole === "student" || item.registeredByRole === "self"
          ? item.registeredByRole
          : "admin",
      createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
      isSample: Boolean(item.isSample),
    }));

  const validSamples: FaceSample[] = rawSamples
    .filter(
      (item): item is Record<string, unknown> =>
        isRecordObject(item) &&
        typeof item.id === "string" &&
        typeof item.studentId === "string" &&
        isValidDescriptor(item.descriptor) &&
        typeof item.thumbnail === "string" &&
        (item.thumbnail.startsWith("data:image/jpeg;base64,") ||
          item.thumbnail.startsWith("data:image/png;base64,"))
    )
    .map((item) => ({
      id: String(item.id).slice(0, 80),
      studentId: String(item.studentId).slice(0, 80),
      descriptor: item.descriptor as number[],
      thumbnail: String(item.thumbnail).slice(0, 200_000),
      poseLabel: typeof item.poseLabel === "string" ? item.poseLabel.slice(0, 40) : "Front",
      capturedAt: typeof item.capturedAt === "string" ? item.capturedAt : new Date().toISOString(),
    }));

  const validAttendance: AttendanceRecord[] = rawAttendance
    .filter(
      (item): item is Record<string, unknown> =>
        isRecordObject(item) &&
        typeof item.id === "string" &&
        typeof item.studentName === "string" &&
        typeof item.attendanceDate === "string" &&
        typeof item.attendanceTime === "string" &&
        (item.status === "Present" || item.status === "Late")
    )
    .map((item) => ({
      id: String(item.id).slice(0, 80),
      studentId: typeof item.studentId === "string" ? item.studentId.slice(0, 80) : undefined,
      studentName: String(item.studentName).trim().slice(0, 120),
      classId: typeof item.classId === "string" && item.classId ? item.classId.slice(0, 80) : GENERAL_CLASS_ID,
      className: typeof item.className === "string" && item.className ? item.className.slice(0, 80) : GENERAL_CLASS_NAME,
      teacherId: typeof item.teacherId === "string" ? item.teacherId.slice(0, 80) : undefined,
      teacherName: typeof item.teacherName === "string" ? item.teacherName.slice(0, 100) : undefined,
      attendanceDate: String(item.attendanceDate).slice(0, 16),
      attendanceTime: String(item.attendanceTime).slice(0, 16),
      scheduledEntryTime: isValidHHMM(item.scheduledEntryTime) ? item.scheduledEntryTime : undefined,
      closingTime: isValidHHMM(item.closingTime) ? item.closingTime : undefined,
      deltaMinutes: typeof item.deltaMinutes === "number" && Number.isFinite(item.deltaMinutes) ? item.deltaMinutes : undefined,
      status: item.status as AttendanceStatus,
      confidence: typeof item.confidence === "number" && Number.isFinite(item.confidence) ? Math.max(0, Math.min(100, item.confidence)) : undefined,
      source:
        item.source === "webcam" ||
        item.source === "photo" ||
        item.source === "manual" ||
        item.source === "sample" ||
        item.source === "student_portal"
          ? item.source
          : "manual",
      isSample: Boolean(item.isSample),
      createdAt: typeof item.createdAt === "number" && Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
    }));

  const db = await openDb();
  const tx = db.transaction(
    [STORE_CLASSES, STORE_STUDENTS, STORE_SAMPLES, STORE_ATTENDANCE],
    "readwrite"
  );
  const cStore = tx.objectStore(STORE_CLASSES);
  const sStore = tx.objectStore(STORE_STUDENTS);
  const fStore = tx.objectStore(STORE_SAMPLES);
  const aStore = tx.objectStore(STORE_ATTENDANCE);

  for (const c of validClasses) cStore.put(c);

  const existingStudents = await wrapRequest<Student[]>(sStore.getAll());
  const regToId = new Map<string, string>(existingStudents.map((s) => [s.registration, s.id]));
  const mapIds = new Map<string, string>();
  for (const s of validStudents) {
    const existingId = regToId.get(s.registration);
    if (existingId && existingId !== s.id) {
      mapIds.set(s.id, existingId);
      sStore.put({ ...s, id: existingId });
    } else {
      mapIds.set(s.id, s.id);
      regToId.set(s.registration, s.id);
      sStore.put(s);
    }
  }
  for (const f of validSamples) {
    fStore.put({ ...f, studentId: mapIds.get(f.studentId) ?? f.studentId });
  }
  const existingAtt = await wrapRequest<AttendanceRecord[]>(aStore.getAll());
  const existingKeys = new Set(
    existingAtt.map((a) => `${a.studentName}\0${a.attendanceDate}\0${a.classId || GENERAL_CLASS_ID}`)
  );
  let attImported = 0;
  for (const a of validAttendance) {
    const k = `${a.studentName}\0${a.attendanceDate}\0${a.classId}`;
    if (existingKeys.has(k)) continue;
    existingKeys.add(k);
    aStore.put({ ...a, studentId: a.studentId ? mapIds.get(a.studentId) ?? a.studentId : undefined });
    attImported += 1;
  }
  await wrapTransaction(tx);

  return {
    classes: validClasses.length,
    students: validStudents.length,
    faceSamples: validSamples.length,
    attendance: attImported,
  };
}
