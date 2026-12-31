"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileSearch,
  GraduationCap,
  Info,
  LayoutDashboard,
  ScanFace,
  Settings2,
  UserCheck,
  UserCircle2,
  Users,
  X,
} from "lucide-react";
import type {
  AppTab,
  AttendanceRecord,
  AttendanceStatus,
  AuditLogEntry,
  ClassSession,
  FaceSample,
  PortalMode,
  RecognitionSettings,
  SafeUser,
  Student,
} from "@/types/attendance";
import {
  addClassSession,
  addStudent,
  appendStudentFaceSamples,
  clearAllData,
  clearStudentFaceSamples,
  createTeacherAccount,
  deleteAttendanceRecord,
  deleteClassSession,
  deleteStudent,
  deleteTeacherAccount,
  ensureSeeded,
  getAllAttendance,
  getAllAuditLogs,
  getAllClasses,
  getAllFaceSamples,
  getAllSafeUsers,
  getAllStudents,
  getUserById,
  importBackup,
  markAttendance,
  recordAuditLog,
  replaceStudentFaceSamples,
  updateClassSession,
  updateStudent,
  updateTeacherAccount,
  updateUserPassword,
} from "@/lib/db";
import { clearSession, loadSession, saveSession } from "@/lib/auth";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "@/lib/settings";
import {
  evaluateClassWindow,
  formatDisplayTime,
  getTimeZoneShortLabel,
  getZonedDateParts,
} from "@/lib/date";
import { AuthScreen } from "@/components/AuthScreen";
import { RoleShell, type ShellNavItem } from "@/components/RoleShell";
import { OverviewView } from "@/components/OverviewView";
import { LiveRecognitionView } from "@/components/LiveRecognitionView";
import { ClassesView } from "@/components/ClassesView";
import { StudentsView } from "@/components/StudentsView";
import { AttendanceView } from "@/components/AttendanceView";
import { EngineSettingsView } from "@/components/EngineSettingsView";
import {
  AdminAuditPanel,
  AdminStudentDirectory,
  AdminTeachersPanel,
} from "@/components/AdminPanels";
import { StudentPortalView } from "@/components/StudentPortalView";
import { FaceCaptureModal } from "@/components/FaceCaptureModal";

interface ToastItem {
  id: number;
  message: string;
  kind: "success" | "error" | "info";
}

type StudentSection = "classes" | "face" | "attendance" | "profile";

export function AttendanceWorkspace() {
  const [booting, setBooting] = useState(true);
  const [currentUser, setCurrentUser] = useState<SafeUser | null>(null);
  const [portalMode, setPortalMode] = useState<PortalMode>("admin");
  const [adminTab, setAdminTab] = useState<AppTab>("overview");
  const [teacherTab, setTeacherTab] = useState<AppTab>("overview");
  const [studentSection, setStudentSection] = useState<StudentSection>("classes");
  const [adminPreviewStudentId, setAdminPreviewStudentId] = useState<string>("");
  const [adminPreviewTeacherId, setAdminPreviewTeacherId] = useState<string>("");
  const [adminEnrollStudent, setAdminEnrollStudent] = useState<Student | null>(null);

  const [users, setUsers] = useState<SafeUser[]>([]);
  const [classes, setClasses] = useState<ClassSession[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [faceSamples, setFaceSamples] = useState<FaceSample[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [settings, setSettings] = useState<RecognitionSettings>(DEFAULT_SETTINGS);
  const [clockDate, setClockDate] = useState("");
  const [clockTime, setClockTime] = useState("");
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback(
    (message: string, kind: "success" | "error" | "info" = "info") => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev.slice(-3), { id, message, kind }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    []
  );

  const refreshData = useCallback(async () => {
    try {
      await ensureSeeded();
      const [uRows, clsRows, stuRows, sampleRows, attRows, logRows] =
        await Promise.all([
          getAllSafeUsers(),
          getAllClasses(),
          getAllStudents(),
          getAllFaceSamples(),
          getAllAttendance(),
          getAllAuditLogs(),
        ]);
      setUsers(uRows);
      setClasses(clsRows);
      setStudents(stuRows);
      setFaceSamples(sampleRows);
      setAttendance(attRows);
      setAuditLogs(logRows);
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : "Unable to load local database",
        "error"
      );
    }
  }, [pushToast]);

  useEffect(() => {
    const loaded = loadSettings();
    setSettings(loaded);
    document.documentElement.classList.toggle("dark", loaded.theme === "dark");

    void (async () => {
      await refreshData();
      const session = loadSession();
      if (session) {
        const user = await getUserById(session.userId);
        if (user) {
          setCurrentUser(user);
          setPortalMode(user.role);
        } else {
          clearSession();
        }
      }
      setBooting(false);
    })();
  }, [refreshData]);

  useEffect(() => {
    const tick = () => {
      const parts = getZonedDateParts(settings.timeZone);
      setClockDate(parts.dmy);
      setClockTime(parts.hms);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [settings.timeZone]);

  const handleUpdateSettings = useCallback(
    (patch: Partial<RecognitionSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        saveSettings(next);
        if (patch.theme) {
          document.documentElement.classList.toggle("dark", patch.theme === "dark");
        }
        return next;
      });
    },
    []
  );

  const handleToggleTimeFormat = useCallback(() => {
    handleUpdateSettings({
      timeFormat: settings.timeFormat === "12h" ? "24h" : "12h",
    });
  }, [handleUpdateSettings, settings.timeFormat]);

  const handleToggleTheme = useCallback(() => {
    handleUpdateSettings({ theme: settings.theme === "dark" ? "light" : "dark" });
  }, [handleUpdateSettings, settings.theme]);

  const handleAuthenticated = useCallback(
    async (user: SafeUser) => {
      saveSession(user);
      setCurrentUser(user);
      setPortalMode(user.role);
      setAdminTab("overview");
      setTeacherTab("overview");
      setStudentSection("classes");
      await recordAuditLog({
        actorName: user.displayName,
        actorRole: user.role,
        action: "login",
        details: `Signed into ${user.role} portal (@${user.username})`,
        timeZone: settings.timeZone,
      });
      await refreshData();
    },
    [refreshData, settings.timeZone]
  );

  const handleSignOut = useCallback(() => {
    clearSession();
    setCurrentUser(null);
    setAdminPreviewStudentId("");
    setAdminPreviewTeacherId("");
    pushToast("Signed out", "info");
  }, [pushToast]);

  // Strict RBAC guard: only admin may switch portal mode
  const effectivePortalMode: PortalMode =
    currentUser?.role === "admin" ? portalMode : currentUser?.role ?? "student";

  const teachers = useMemo(
    () => users.filter((u) => u.role === "teacher"),
    [users]
  );

  // Determine active teacher context (teacher user sees ONLY themselves; admin can preview any teacher)
  const activeTeacher: SafeUser | null = useMemo(() => {
    if (!currentUser) return null;
    if (currentUser.role === "teacher") return currentUser;
    if (currentUser.role === "admin" && effectivePortalMode === "teacher") {
      return (
        teachers.find((t) => t.id === adminPreviewTeacherId) ??
        teachers[0] ??
        currentUser
      );
    }
    return null;
  }, [currentUser, effectivePortalMode, teachers, adminPreviewTeacherId]);

  // Determine active student context (student user locked STRICTLY to linkedStudentId; admin can preview any student)
  const activeStudentRecord: Student | null = useMemo(() => {
    if (!currentUser) return null;
    if (currentUser.role === "student") {
      return students.find((s) => s.id === currentUser.linkedStudentId) ?? null;
    }
    if (currentUser.role === "admin" && effectivePortalMode === "student") {
      return (
        students.find((s) => s.id === adminPreviewStudentId) ??
        students[0] ??
        null
      );
    }
    return null;
  }, [currentUser, effectivePortalMode, students, adminPreviewStudentId]);

  // Strict teacher-scoped classes / students / attendance
  const teacherClasses = useMemo(() => {
    if (!activeTeacher) return [];
    if (activeTeacher.role === "admin") return classes;
    return classes.filter((c) => c.teacherId === activeTeacher.id);
  }, [activeTeacher, classes]);

  const teacherClassIds = useMemo(
    () => new Set(teacherClasses.map((c) => c.id)),
    [teacherClasses]
  );

  const teacherStudents = useMemo(() => {
    if (!activeTeacher) return [];
    if (activeTeacher.role === "admin") return students;
    return students.filter(
      (s) =>
        s.registeredById === activeTeacher.id ||
        (s.classIds ?? []).some((id) => teacherClassIds.has(id))
    );
  }, [activeTeacher, students, teacherClassIds]);

  const teacherAttendance = useMemo(() => {
    if (!activeTeacher) return [];
    if (activeTeacher.role === "admin") return attendance;
    return attendance.filter(
      (r) =>
        r.teacherId === activeTeacher.id || teacherClassIds.has(r.classId)
    );
  }, [activeTeacher, attendance, teacherClassIds]);

  // Mutations with Audit Logging
  const handleAddClass = useCallback(
    async (input: Omit<ClassSession, "id" | "createdAt">) => {
      if (!currentUser || currentUser.role === "student") {
        throw new Error("Permission denied");
      }
      const ownerId =
        currentUser.role === "teacher" ? currentUser.id : input.teacherId;
      const ownerName =
        currentUser.role === "teacher" ? currentUser.displayName : input.teacherName;
      const created = await addClassSession({
        ...input,
        teacherId: ownerId,
        teacherName: ownerName,
      });
      await recordAuditLog({
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        action: "class_created",
        targetName: created.name,
        details: `${created.code || "Class"} · Sec ${created.section || "—"} · ${formatDisplayTime(created.entryTime, settings.timeFormat, false)} → ${formatDisplayTime(created.closingTime, settings.timeFormat, false)} · Teacher ${created.teacherName}`,
        timeZone: settings.timeZone,
      });
      await refreshData();
      return created;
    },
    [currentUser, refreshData, settings.timeFormat, settings.timeZone]
  );

  const handleUpdateClass = useCallback(
    async (cls: ClassSession) => {
      if (!currentUser || currentUser.role === "student") {
        throw new Error("Permission denied");
      }
      if (currentUser.role === "teacher" && cls.teacherId !== currentUser.id) {
        throw new Error("You can only edit your own classes");
      }
      await updateClassSession(cls);
      await recordAuditLog({
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        action: "class_updated",
        targetName: cls.name,
        details: `Updated window ${formatDisplayTime(cls.entryTime, settings.timeFormat, false)} → ${formatDisplayTime(cls.closingTime, settings.timeFormat, false)} · Room ${cls.room || "—"}`,
        timeZone: settings.timeZone,
      });
      await refreshData();
    },
    [currentUser, refreshData, settings.timeFormat, settings.timeZone]
  );

  const handleDeleteClass = useCallback(
    async (id: string) => {
      if (!currentUser || currentUser.role === "student") return;
      const target = classes.find((c) => c.id === id);
      if (
        currentUser.role === "teacher" &&
        target &&
        target.teacherId !== currentUser.id
      ) {
        pushToast("Cannot delete another teacher's class", "error");
        return;
      }
      await deleteClassSession(id);
      await recordAuditLog({
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        action: "class_deleted",
        targetName: target?.name,
        details: `Deleted class ${target?.name ?? id}`,
        timeZone: settings.timeZone,
      });
      await refreshData();
    },
    [classes, currentUser, pushToast, refreshData, settings.timeZone]
  );

  const handleAddStudent = useCallback(
    async (
      input: Omit<
        Student,
        "id" | "createdAt" | "registeredByName" | "registeredByRole"
      >
    ) => {
      if (!currentUser || currentUser.role === "student") {
        throw new Error("Permission denied");
      }
      const created = await addStudent({
        ...input,
        registeredByName: currentUser.displayName,
        registeredByRole: currentUser.role,
        registeredById: currentUser.id,
      });
      await recordAuditLog({
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        action: "student_registered",
        targetName: created.name,
        details: `Reg ${created.registration} · Roll ${created.roll}${created.department ? ` · ${created.department}` : ""}${created.branch ? ` · ${created.branch}` : ""}${created.section ? ` · Sec ${created.section}` : ""}${created.batch ? ` · ${created.batch}` : ""}`,
        timeZone: settings.timeZone,
      });
      await refreshData();
      return created;
    },
    [currentUser, refreshData, settings.timeZone]
  );

  const handleUpdateStudent = useCallback(
    async (student: Student) => {
      if (!currentUser || currentUser.role === "student") {
        throw new Error("Permission denied");
      }
      await updateStudent(student);
      await recordAuditLog({
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        action: "student_updated",
        targetName: student.name,
        details: `Updated Reg ${student.registration} · Roll ${student.roll}`,
        timeZone: settings.timeZone,
      });
      await refreshData();
    },
    [currentUser, refreshData, settings.timeZone]
  );

  const handleDeleteStudent = useCallback(
    async (id: string) => {
      if (!currentUser || currentUser.role === "student") return;
      const target = students.find((s) => s.id === id);
      await deleteStudent(id);
      await recordAuditLog({
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        action: "student_deleted",
        targetName: target?.name,
        details: `Deleted student ${target?.registration ?? id}`,
        timeZone: settings.timeZone,
      });
      await refreshData();
    },
    [currentUser, refreshData, settings.timeZone, students]
  );

  const handleSaveFaceSamples = useCallback(
    async (
      studentId: string,
      samples: Array<{ descriptor: number[]; thumbnail: string; poseLabel: string }>,
      mode: "replace" | "append"
    ) => {
      if (!currentUser) return;
      // Students may ONLY update their own face dataset
      if (currentUser.role === "student" && studentId !== currentUser.linkedStudentId) {
        throw new Error("Permission denied");
      }
      if (mode === "replace") {
        await replaceStudentFaceSamples(studentId, samples);
      } else {
        await appendStudentFaceSamples(studentId, samples);
      }
      const stu = students.find((s) => s.id === studentId);
      await recordAuditLog({
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        action: "face_enrolled",
        targetName: stu?.name ?? studentId,
        details: `${mode === "replace" ? "Replaced" : "Appended"} ${samples.length} face crops (224×224)`,
        timeZone: settings.timeZone,
      });
      await refreshData();
    },
    [currentUser, refreshData, settings.timeZone, students]
  );

  const handleClearFaceSamples = useCallback(
    async (studentId: string) => {
      if (!currentUser) return;
      if (currentUser.role === "student" && studentId !== currentUser.linkedStudentId) {
        throw new Error("Permission denied");
      }
      await clearStudentFaceSamples(studentId);
      await refreshData();
    },
    [currentUser, refreshData]
  );

  const handleJoinClass = useCallback(
    async (studentId: string, classId: string) => {
      if (!currentUser) return;
      if (currentUser.role === "student" && studentId !== currentUser.linkedStudentId) {
        throw new Error("Permission denied");
      }
      const stu = students.find((s) => s.id === studentId);
      if (!stu) return;
      const nextIds = Array.from(new Set([...(stu.classIds ?? []), classId]));
      await updateStudent({ ...stu, classIds: nextIds });
      await refreshData();
    },
    [currentUser, refreshData, students]
  );

  const handleMarkAttendance = useCallback(
    async (input: {
      studentId?: string;
      studentName: string;
      classId?: string;
      className?: string;
      teacherId?: string;
      teacherName?: string;
      scheduledEntryTime?: string;
      closingTime?: string;
      time?: string;
      status: AttendanceStatus;
      confidence?: number;
      source: AttendanceRecord["source"];
    }) => {
      const cls = classes.find((c) => c.id === input.classId);
      const res = await markAttendance({
        ...input,
        teacherId: input.teacherId ?? cls?.teacherId,
        teacherName: input.teacherName ?? cls?.teacherName,
        timeZone: settings.timeZone,
      });
      if (res.created && currentUser) {
        await recordAuditLog({
          actorName: currentUser.displayName,
          actorRole: currentUser.role,
          action: "attendance_marked",
          targetName: res.record.studentName,
          details: `${res.record.className} · ${res.record.status} at ${formatDisplayTime(res.record.attendanceTime, settings.timeFormat, true)} (${input.source})`,
          timeZone: settings.timeZone,
        });
        await refreshData();
      }
      return res;
    },
    [classes, currentUser, refreshData, settings.timeFormat, settings.timeZone]
  );

  const handleDeleteAttendance = useCallback(
    async (id: string) => {
      if (!currentUser || currentUser.role === "student") return;
      await deleteAttendanceRecord(id);
      await refreshData();
    },
    [currentUser, refreshData]
  );

  const handleCreateTeacher = useCallback(
    async (input: Parameters<typeof createTeacherAccount>[0]) => {
      if (currentUser?.role !== "admin") throw new Error("Admin access required");
      const created = await createTeacherAccount(input);
      await recordAuditLog({
        actorName: currentUser.displayName,
        actorRole: "admin",
        action: "teacher_created",
        targetName: created.displayName,
        details: `@${created.username} · Default ${formatDisplayTime(created.defaultEntryTime || "09:00", settings.timeFormat, false)} → ${formatDisplayTime(created.defaultClosingTime || "09:15", settings.timeFormat, false)}`,
        timeZone: settings.timeZone,
      });
      await refreshData();
    },
    [currentUser, refreshData, settings.timeFormat, settings.timeZone]
  );

  const handleUpdateTeacher = useCallback(
    async (input: Parameters<typeof updateTeacherAccount>[0]) => {
      if (
        !currentUser ||
        (currentUser.role !== "admin" && currentUser.id !== input.id)
      ) {
        throw new Error("Permission denied");
      }
      const updated = await updateTeacherAccount(input);
      if (currentUser.id === updated.id) setCurrentUser(updated);
      await recordAuditLog({
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        action: "teacher_updated",
        targetName: updated.displayName,
        details: `Schedule ${formatDisplayTime(updated.defaultEntryTime || "09:00", settings.timeFormat, false)} → ${formatDisplayTime(updated.defaultClosingTime || "09:15", settings.timeFormat, false)}`,
        timeZone: settings.timeZone,
      });
      await refreshData();
    },
    [currentUser, refreshData, settings.timeFormat, settings.timeZone]
  );

  const handleDeleteTeacher = useCallback(
    async (id: string) => {
      if (currentUser?.role !== "admin") return;
      const target = teachers.find((t) => t.id === id);
      await deleteTeacherAccount(id);
      await recordAuditLog({
        actorName: currentUser.displayName,
        actorRole: "admin",
        action: "teacher_deleted",
        targetName: target?.displayName,
        details: `Removed teacher @${target?.username ?? id}`,
        timeZone: settings.timeZone,
      });
      await refreshData();
    },
    [currentUser, refreshData, settings.timeZone, teachers]
  );

  const handleResetAll = useCallback(async () => {
    if (currentUser?.role !== "admin") return;
    await clearAllData();
    await refreshData();
    pushToast("All attendance, class, and student records cleared (accounts kept)", "info");
  }, [currentUser, pushToast, refreshData]);

  const handleImportBackup = useCallback(
    async (rawJson: string) => {
      if (currentUser?.role !== "admin") throw new Error("Admin access required");
      const stats = await importBackup(rawJson);
      await refreshData();
      pushToast(
        `Imported ${stats.classes} classes, ${stats.students} students, ${stats.faceSamples} crops, and ${stats.attendance} logs`,
        "success"
      );
    },
    [currentUser, pushToast, refreshData]
  );

  const tzShort = getTimeZoneShortLabel(settings.timeZone);

  if (booting) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-muted)] flex items-center justify-center text-[13px]">
        Initializing attendance workspace
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <AuthScreen
          clockDate={clockDate}
          clockTime={clockTime}
          timeFormat={settings.timeFormat}
          timeZone={settings.timeZone}
          tzLabel={tzShort}
          theme={settings.theme}
          onToggleTheme={handleToggleTheme}
          onAuthenticated={handleAuthenticated}
          onToast={pushToast}
        />
        {toasts.length > 0 ? (
          <div className="fixed bottom-4 right-4 z-[90] flex flex-col gap-2 w-full max-w-sm px-4 sm:px-0">
            {toasts.map((toast) => (
              <div
                key={toast.id}
                className="px-3.5 py-2.5 rounded-xl surface-card shadow-md flex items-center gap-2.5 text-[13px] text-[var(--text-primary)]"
              >
                <span className="flex-1">{toast.message}</span>
              </div>
            ))}
          </div>
        ) : null}
      </>
    );
  }

  // Build role-isolated navigation items
  let navItems: ShellNavItem[] = [];
  let activeNavId = "";
  let onNavChange: (id: string) => void = () => {};
  let pageTitle = "Overview";
  let contextChip: string | undefined;
  let sidebarCard: React.ReactNode = null;

  if (effectivePortalMode === "admin") {
    navItems = [
      { id: "overview", label: "Admin overview", icon: LayoutDashboard },
      { id: "students", label: "All students", icon: Users, count: students.length },
      { id: "teachers", label: "Teachers & cutoffs", icon: UserCheck, count: teachers.length },
      { id: "classes", label: "All classes", icon: BookOpen, count: classes.length },
      { id: "attendance", label: "All attendance", icon: ClipboardList },
      { id: "audit", label: "Audit log", icon: FileSearch, count: auditLogs.length },
      { id: "recognize", label: "Global scanner", icon: Camera },
      { id: "settings", label: "Engine & settings", icon: Settings2 },
    ];
    activeNavId = adminTab;
    onNavChange = (id) => setAdminTab(id as AppTab);
    pageTitle = navItems.find((n) => n.id === adminTab)?.label ?? "Admin overview";
    contextChip = "Full access";
  } else if (effectivePortalMode === "teacher") {
    navItems = [
      { id: "overview", label: "My dashboard", icon: LayoutDashboard },
      { id: "classes", label: "My classes", icon: BookOpen, count: teacherClasses.length },
      { id: "recognize", label: "Live scanner", icon: Camera },
      { id: "students", label: "My students", icon: Users, count: teacherStudents.length },
      { id: "attendance", label: "Attendance", icon: ClipboardList },
    ];
    activeNavId = teacherTab;
    onNavChange = (id) => setTeacherTab(id as AppTab);
    pageTitle = navItems.find((n) => n.id === teacherTab)?.label ?? "My dashboard";
    const tEntry = activeTeacher?.defaultEntryTime || settings.entryTime;
    const tClose = activeTeacher?.defaultClosingTime || settings.closingTime;
    const win = evaluateClassWindow(tEntry, tClose, settings.timeZone);
    contextChip = `${activeTeacher?.displayName ?? "Teacher"} · ${formatDisplayTime(tEntry, settings.timeFormat, false)}–${formatDisplayTime(tClose, settings.timeFormat, false)}`;
    sidebarCard = (
      <div className="space-y-3">
        {currentUser.role === "admin" && teachers.length > 0 ? (
          <div className="p-2.5 rounded-xl surface-card space-y-1.5">
            <div className="text-[12px] text-[var(--text-muted)]">Admin preview as</div>
            <select
              value={activeTeacher?.id ?? ""}
              onChange={(e) => setAdminPreviewTeacherId(e.target.value)}
              className="w-full h-8 px-2 rounded-lg surface-raised text-[12px] text-[var(--text-primary)] outline-none"
            >
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.displayName}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="p-3.5 rounded-xl surface-card space-y-1.5">
          <div className="flex items-center justify-between text-[12px]">
            <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)] font-medium">
              <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
              <span>My cutoff</span>
            </span>
            <span
              className="font-medium"
              style={{
                color: win.status === "Present" ? "var(--status-present)" : "var(--status-late)",
              }}
            >
              {win.status}
            </span>
          </div>
          <div className="font-mono text-[13px] font-medium text-[var(--text-primary)] tabular-nums">
            {formatDisplayTime(tEntry, settings.timeFormat, false)} →{" "}
            {formatDisplayTime(tClose, settings.timeFormat, false)}
          </div>
          <div className="text-[12px] text-[var(--text-muted)]">
            {win.label} · {tzShort}
          </div>
        </div>
      </div>
    );
  } else {
    navItems = [
      { id: "classes", label: "Classes & check-in", icon: GraduationCap },
      { id: "face", label: "My face ID", icon: ScanFace },
      { id: "attendance", label: "My attendance", icon: ClipboardList },
      { id: "profile", label: "My profile", icon: UserCircle2 },
    ];
    activeNavId = studentSection;
    onNavChange = (id) => setStudentSection(id as StudentSection);
    pageTitle = navItems.find((n) => n.id === studentSection)?.label ?? "Student portal";
    contextChip = activeStudentRecord ? `Reg ${activeStudentRecord.registration}` : undefined;
    sidebarCard =
      currentUser.role === "admin" && students.length > 0 ? (
        <div className="p-2.5 rounded-xl surface-card space-y-1.5">
          <div className="text-[12px] text-[var(--text-muted)]">Admin preview as</div>
          <select
            value={activeStudentRecord?.id ?? ""}
            onChange={(e) => setAdminPreviewStudentId(e.target.value)}
            className="w-full h-8 px-2 rounded-lg surface-raised text-[12px] text-[var(--text-primary)] outline-none"
          >
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.registration})
              </option>
            ))}
          </select>
        </div>
      ) : null;
  }

  const handleSelectClassForScan = (classId: string) => {
    handleUpdateSettings({ activeClassId: classId });
    if (effectivePortalMode === "admin") setAdminTab("recognize");
    else if (effectivePortalMode === "teacher") setTeacherTab("recognize");
  };

  return (
    <RoleShell
      user={currentUser}
      portalMode={effectivePortalMode}
      onPortalModeChange={
        currentUser.role === "admin" ? (mode) => setPortalMode(mode) : undefined
      }
      navItems={navItems}
      activeNavId={activeNavId}
      onNavChange={onNavChange}
      pageTitle={pageTitle}
      contextChip={contextChip}
      sidebarCard={sidebarCard}
      clockDate={clockDate}
      clockTime={clockTime}
      timeZone={settings.timeZone}
      timeFormat={settings.timeFormat}
      onToggleTimeFormat={handleToggleTimeFormat}
      theme={settings.theme}
      onToggleTheme={handleToggleTheme}
      onSignOut={handleSignOut}
    >
      {/* ADMIN PORTAL */}
      {effectivePortalMode === "admin" && currentUser.role === "admin" ? (
        <>
          {adminTab === "overview" ? (
            <OverviewView
              classes={classes}
              students={students}
              faceSamples={faceSamples}
              attendance={attendance}
              activeClassId={settings.activeClassId}
              fallbackEntryTime={settings.entryTime}
              fallbackClosingTime={settings.closingTime}
              timeZone={settings.timeZone}
              timeFormat={settings.timeFormat}
              onNavigate={(tab) => setAdminTab(tab)}
              onSelectClassForScan={handleSelectClassForScan}
            />
          ) : null}

          {adminTab === "students" ? (
            <div className="space-y-8">
              <AdminStudentDirectory
                students={students}
                classes={classes}
                faceSamples={faceSamples}
                attendance={attendance}
                timeFormat={settings.timeFormat}
                onOpenEnroll={(stu) => setAdminEnrollStudent(stu)}
              />
              <StudentsView
                classes={classes}
                students={students}
                faceSamples={faceSamples}
                detector={settings.detector}
                tinyInputSize={settings.tinyInputSize}
                captureTarget={settings.captureTarget}
                onAddStudent={handleAddStudent}
                onUpdateStudent={handleUpdateStudent}
                onDeleteStudent={handleDeleteStudent}
                onSaveFaceSamples={handleSaveFaceSamples}
                onClearFaceSamples={handleClearFaceSamples}
                onToast={pushToast}
              />
            </div>
          ) : null}

          {adminTab === "teachers" ? (
            <AdminTeachersPanel
              teachers={teachers}
              classes={classes}
              timeFormat={settings.timeFormat}
              onCreateTeacher={handleCreateTeacher}
              onUpdateTeacher={handleUpdateTeacher}
              onDeleteTeacher={handleDeleteTeacher}
              onToast={pushToast}
            />
          ) : null}

          {adminTab === "classes" ? (
            <ClassesView
              classes={classes}
              students={students}
              attendance={attendance}
              activeClassId={settings.activeClassId}
              defaultTeacherId={teachers[0]?.id ?? currentUser.id}
              defaultTeacherName={teachers[0]?.displayName ?? currentUser.displayName}
              defaultEntryTime={settings.entryTime}
              defaultClosingTime={settings.closingTime}
              timeZone={settings.timeZone}
              timeFormat={settings.timeFormat}
              onAddClass={handleAddClass}
              onUpdateClass={handleUpdateClass}
              onDeleteClass={handleDeleteClass}
              onSelectClassForScan={handleSelectClassForScan}
              onToast={pushToast}
            />
          ) : null}

          {adminTab === "attendance" ? (
            <AttendanceView
              classes={classes}
              students={students}
              attendance={attendance}
              fallbackEntryTime={settings.entryTime}
              fallbackClosingTime={settings.closingTime}
              timeZone={settings.timeZone}
              timeFormat={settings.timeFormat}
              onMarkManual={handleMarkAttendance}
              onDeleteRecord={handleDeleteAttendance}
              onToast={pushToast}
            />
          ) : null}

          {adminTab === "audit" ? (
            <AdminAuditPanel
              logs={auditLogs}
              timeFormat={settings.timeFormat}
              tzShort={tzShort}
            />
          ) : null}

          {adminTab === "recognize" ? (
            <LiveRecognitionView
              classes={classes}
              students={students}
              faceSamples={faceSamples}
              attendance={attendance}
              settings={settings}
              clockTime={clockTime}
              onUpdateSettings={handleUpdateSettings}
              onMarkAttendance={handleMarkAttendance}
              onNavigate={(tab) => setAdminTab(tab)}
              onToast={pushToast}
            />
          ) : null}

          {adminTab === "settings" ? (
            <EngineSettingsView
              settings={settings}
              classCount={classes.length}
              studentCount={students.length}
              sampleCount={faceSamples.length}
              attendanceCount={attendance.length}
              hasSampleData={false}
              onUpdateSettings={handleUpdateSettings}
              onImportBackup={handleImportBackup}
              onResetAll={handleResetAll}
              onToast={pushToast}
            />
          ) : null}
        </>
      ) : null}

      {/* TEACHER PORTAL (Strictly scoped to activeTeacher) */}
      {effectivePortalMode === "teacher" && activeTeacher ? (
        <>
          {teacherTab === "overview" ? (
            <OverviewView
              classes={teacherClasses}
              students={teacherStudents}
              faceSamples={faceSamples}
              attendance={teacherAttendance}
              activeClassId={
                teacherClassIds.has(settings.activeClassId)
                  ? settings.activeClassId
                  : teacherClasses[0]?.id ?? ""
              }
              fallbackEntryTime={activeTeacher.defaultEntryTime || settings.entryTime}
              fallbackClosingTime={activeTeacher.defaultClosingTime || settings.closingTime}
              timeZone={settings.timeZone}
              timeFormat={settings.timeFormat}
              onNavigate={(tab) => setTeacherTab(tab)}
              onSelectClassForScan={handleSelectClassForScan}
            />
          ) : null}

          {teacherTab === "classes" ? (
            <ClassesView
              classes={teacherClasses}
              students={students}
              attendance={teacherAttendance}
              activeClassId={settings.activeClassId}
              defaultTeacherId={activeTeacher.id}
              defaultTeacherName={activeTeacher.displayName}
              defaultEntryTime={activeTeacher.defaultEntryTime || settings.entryTime}
              defaultClosingTime={activeTeacher.defaultClosingTime || settings.closingTime}
              timeZone={settings.timeZone}
              timeFormat={settings.timeFormat}
              onAddClass={handleAddClass}
              onUpdateClass={handleUpdateClass}
              onDeleteClass={handleDeleteClass}
              onSelectClassForScan={handleSelectClassForScan}
              onToast={pushToast}
            />
          ) : null}

          {teacherTab === "recognize" ? (
            <LiveRecognitionView
              classes={teacherClasses}
              students={teacherStudents}
              faceSamples={faceSamples}
              attendance={teacherAttendance}
              settings={{
                ...settings,
                activeClassId: teacherClassIds.has(settings.activeClassId)
                  ? settings.activeClassId
                  : teacherClasses[0]?.id ?? "",
                entryTime: activeTeacher.defaultEntryTime || settings.entryTime,
                closingTime: activeTeacher.defaultClosingTime || settings.closingTime,
              }}
              clockTime={clockTime}
              onUpdateSettings={handleUpdateSettings}
              onMarkAttendance={handleMarkAttendance}
              onNavigate={(tab) => setTeacherTab(tab)}
              onToast={pushToast}
            />
          ) : null}

          {teacherTab === "students" ? (
            <StudentsView
              classes={teacherClasses}
              students={teacherStudents}
              faceSamples={faceSamples}
              detector={settings.detector}
              tinyInputSize={settings.tinyInputSize}
              captureTarget={settings.captureTarget}
              onAddStudent={handleAddStudent}
              onUpdateStudent={handleUpdateStudent}
              onDeleteStudent={handleDeleteStudent}
              onSaveFaceSamples={handleSaveFaceSamples}
              onClearFaceSamples={handleClearFaceSamples}
              onToast={pushToast}
            />
          ) : null}

          {teacherTab === "attendance" ? (
            <AttendanceView
              classes={teacherClasses}
              students={teacherStudents}
              attendance={teacherAttendance}
              fallbackEntryTime={activeTeacher.defaultEntryTime || settings.entryTime}
              fallbackClosingTime={activeTeacher.defaultClosingTime || settings.closingTime}
              timeZone={settings.timeZone}
              timeFormat={settings.timeFormat}
              onMarkManual={handleMarkAttendance}
              onDeleteRecord={handleDeleteAttendance}
              onToast={pushToast}
            />
          ) : null}
        </>
      ) : null}

      {/* STUDENT PORTAL (Strictly scoped to activeStudentRecord) */}
      {effectivePortalMode === "student" ? (
        <StudentPortalView
          section={studentSection}
          student={activeStudentRecord}
          allClasses={classes}
          myFaceSamples={
            activeStudentRecord
              ? faceSamples.filter((s) => s.studentId === activeStudentRecord.id)
              : []
          }
          allAttendance={attendance}
          detector={settings.detector}
          tinyInputSize={settings.tinyInputSize}
          distanceThreshold={settings.distanceThreshold}
          soundEnabled={settings.soundEnabled}
          timeZone={settings.timeZone}
          timeFormat={settings.timeFormat}
          captureTarget={settings.captureTarget}
          onJoinClass={handleJoinClass}
          onMarkSelfAttendance={handleMarkAttendance}
          onSaveFaceSamples={handleSaveFaceSamples}
          onClearFaceSamples={handleClearFaceSamples}
          onChangePassword={(pwd) => updateUserPassword(currentUser.id, pwd)}
          onToast={pushToast}
        />
      ) : null}

      {adminEnrollStudent ? (
        <FaceCaptureModal
          student={adminEnrollStudent}
          existingSamples={faceSamples.filter((s) => s.studentId === adminEnrollStudent.id)}
          defaultTarget={settings.captureTarget}
          detector={settings.detector}
          tinyInputSize={settings.tinyInputSize}
          onSaveSamples={handleSaveFaceSamples}
          onClearSamples={handleClearFaceSamples}
          onClose={() => setAdminEnrollStudent(null)}
          onToast={pushToast}
        />
      ) : null}

      {toasts.length > 0 ? (
        <div
          className="fixed bottom-4 right-4 z-[90] flex flex-col gap-2 w-full max-w-sm pointer-events-none px-4 sm:px-0"
          aria-live="polite"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="pointer-events-auto px-3.5 py-2.5 rounded-xl surface-card shadow-md flex items-center gap-2.5 text-[13px] text-[var(--text-primary)]"
            >
              {toast.kind === "success" ? (
                <CheckCircle2
                  className="w-4 h-4 shrink-0"
                  strokeWidth={1.6}
                  style={{ color: "var(--status-present)" }}
                />
              ) : toast.kind === "error" ? (
                <AlertCircle
                  className="w-4 h-4 shrink-0"
                  strokeWidth={1.6}
                  style={{ color: "var(--status-absent)" }}
                />
              ) : (
                <Info
                  className="w-4 h-4 shrink-0"
                  strokeWidth={1.6}
                  style={{ color: "var(--accent-ink)" }}
                />
              )}
              <span className="flex-1">{toast.message}</span>
              <button
                type="button"
                onClick={() =>
                  setToasts((prev) => prev.filter((t) => t.id !== toast.id))
                }
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </RoleShell>
  );
}
