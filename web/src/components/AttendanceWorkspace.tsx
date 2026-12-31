"use client";

import { useRouter } from "next/navigation";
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
  UserRole,
} from "@/types/attendance";
import type { BootstrapPayload } from "@/lib/server/queries";
import { saveSettings } from "@/lib/settings";
import {
  evaluateClassWindow,
  formatDisplayTime,
  getTimeZoneShortLabel,
  getZonedDateParts,
} from "@/lib/date";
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
import {
  TeacherReadOnlyClasses,
  TeacherReadOnlyStudents,
  TeacherRosterAttendance,
} from "@/components/TeacherPortalPanels";
import { FaceCaptureModal } from "@/components/FaceCaptureModal";

interface ToastItem {
  id: number;
  message: string;
  kind: "success" | "error" | "info";
}

type StudentSection = "classes" | "face" | "attendance" | "profile";

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  return data;
}

export function AttendanceWorkspace({
  initialData,
  portalRole,
}: {
  initialData: BootstrapPayload;
  portalRole: UserRole;
}) {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<SafeUser>(initialData.user);
  const [portalMode, setPortalMode] = useState<PortalMode>(portalRole);
  const [adminTab, setAdminTab] = useState<AppTab>("overview");
  const [teacherTab, setTeacherTab] = useState<AppTab>("overview");
  const [studentSection, setStudentSection] = useState<StudentSection>("classes");
  const [adminPreviewStudentId, setAdminPreviewStudentId] = useState<string>("");
  const [adminPreviewTeacherId, setAdminPreviewTeacherId] = useState<string>("");
  const [adminEnrollStudent, setAdminEnrollStudent] = useState<Student | null>(null);

  const [users, setUsers] = useState<SafeUser[]>(initialData.users);
  const [classes, setClasses] = useState<ClassSession[]>(initialData.classes);
  const [students, setStudents] = useState<Student[]>(initialData.students);
  const [faceSamples, setFaceSamples] = useState<FaceSample[]>(initialData.faceSamples);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>(initialData.attendance);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(initialData.auditLogs);
  const [settings, setSettings] = useState<RecognitionSettings>(initialData.settings);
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
      const data = await apiJson<BootstrapPayload>("/api/bootstrap");
      setCurrentUser(data.user);
      setUsers(data.users);
      setClasses(data.classes);
      setStudents(data.students);
      setFaceSamples(data.faceSamples);
      setAttendance(data.attendance);
      setAuditLogs(data.auditLogs);
      setSettings(data.settings);
      document.documentElement.classList.toggle("dark", data.settings.theme === "dark");
    } catch (err) {
      if (err instanceof Error && err.message.includes("401")) {
        router.replace(`/${portalRole}/login`);
        return;
      }
      pushToast(
        err instanceof Error ? err.message : "Unable to sync with database",
        "error"
      );
    }
  }, [portalRole, pushToast, router]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", settings.theme === "dark");
  }, [settings.theme]);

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
      if (currentUser.role !== "student") {
        void apiJson("/api/settings", {
          method: "PATCH",
          body: JSON.stringify(patch),
        }).catch(() => {});
      }
    },
    [currentUser.role]
  );

  const handleToggleTimeFormat = useCallback(() => {
    handleUpdateSettings({
      timeFormat: settings.timeFormat === "12h" ? "24h" : "12h",
    });
  }, [handleUpdateSettings, settings.timeFormat]);

  const handleToggleTheme = useCallback(() => {
    handleUpdateSettings({ theme: settings.theme === "dark" ? "light" : "dark" });
  }, [handleUpdateSettings, settings.theme]);

  const handleSignOut = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace(`/${portalRole}/login`);
    router.refresh();
  }, [portalRole, router]);

  // Strict RBAC guard: only admin can switch views inside /admin
  const effectivePortalMode: PortalMode =
    currentUser.role === "admin" ? portalMode : currentUser.role;

  const teachers = useMemo(
    () => users.filter((u) => u.role === "teacher"),
    [users]
  );

  const activeTeacher: SafeUser | null = useMemo(() => {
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

  const activeStudentRecord: Student | null = useMemo(() => {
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

  const handleAddClass = useCallback(
    async (input: Omit<ClassSession, "id" | "createdAt">) => {
      const data = await apiJson<{ classSession: ClassSession }>("/api/classes", {
        method: "POST",
        body: JSON.stringify(input),
      });
      await refreshData();
      return data.classSession;
    },
    [refreshData]
  );

  const handleUpdateClass = useCallback(
    async (cls: ClassSession) => {
      await apiJson(`/api/classes/${cls.id}`, {
        method: "PATCH",
        body: JSON.stringify(cls),
      });
      await refreshData();
    },
    [refreshData]
  );

  const handleDeleteClass = useCallback(
    async (id: string) => {
      await apiJson(`/api/classes/${id}`, { method: "DELETE" });
      await refreshData();
    },
    [refreshData]
  );

  const handleAddStudent = useCallback(
    async (
      input: Omit<
        Student,
        "id" | "createdAt" | "registeredByName" | "registeredByRole"
      > & { loginPassword?: string }
    ) => {
      const data = await apiJson<{ student: Student }>("/api/students", {
        method: "POST",
        body: JSON.stringify(input),
      });
      await refreshData();
      return data.student;
    },
    [refreshData]
  );

  const handleBulkImportStudents = useCallback(
    async (input: {
      defaultPassword: string;
      classIds: string[];
      rows: Array<{
        name: string;
        roll: string;
        registration: string;
        password: string;
        department: string;
        branch: string;
        section: string;
        batch: string;
      }>;
    }) => {
      const res = await apiJson<{ created: number; skipped: number }>(
        "/api/students/bulk",
        {
          method: "POST",
          body: JSON.stringify(input),
        }
      );
      await refreshData();
      return res;
    },
    [refreshData]
  );

  const handleUpdateStudent = useCallback(
    async (student: Student) => {
      await apiJson(`/api/students/${student.id}`, {
        method: "PATCH",
        body: JSON.stringify(student),
      });
      await refreshData();
    },
    [refreshData]
  );

  const handleDeleteStudent = useCallback(
    async (id: string) => {
      await apiJson(`/api/students/${id}`, { method: "DELETE" });
      await refreshData();
    },
    [refreshData]
  );

  const handleSaveFaceSamples = useCallback(
    async (
      studentId: string,
      samples: Array<{ descriptor: number[]; thumbnail: string; poseLabel: string }>,
      mode: "replace" | "append"
    ) => {
      await apiJson(`/api/students/${studentId}/samples`, {
        method: "POST",
        body: JSON.stringify({ samples, mode }),
      });
      await refreshData();
    },
    [refreshData]
  );

  const handleClearFaceSamples = useCallback(
    async (studentId: string) => {
      await apiJson(`/api/students/${studentId}/samples`, {
        method: "DELETE",
      });
      await refreshData();
    },
    [refreshData]
  );

  const handleJoinClass = useCallback(
    async (studentId: string, classId: string) => {
      await apiJson("/api/students/join-class", {
        method: "POST",
        body: JSON.stringify({ studentId, classId }),
      });
      await refreshData();
    },
    [refreshData]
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
      date?: string;
      time?: string;
      status: AttendanceStatus | "Absent";
      upsert?: boolean;
      confidence?: number;
      source: AttendanceRecord["source"];
    }) => {
      const res = await apiJson<{
        created: boolean;
        absent?: boolean;
        record?: AttendanceRecord;
      }>("/api/attendance", {
        method: "POST",
        body: JSON.stringify(input),
      });
      if (res.created || res.absent) await refreshData();
      return {
        created: res.created,
        record: res.record as AttendanceRecord,
      };
    },
    [refreshData]
  );

  const handleDeleteAttendance = useCallback(
    async (id: string) => {
      await apiJson(`/api/attendance/${id}`, { method: "DELETE" });
      await refreshData();
    },
    [refreshData]
  );

  const handleCreateTeacher = useCallback(
    async (input: {
      username: string;
      password: string;
      displayName: string;
      department: string;
      defaultEntryTime: string;
      defaultClosingTime: string;
    }) => {
      await apiJson("/api/teachers", {
        method: "POST",
        body: JSON.stringify(input),
      });
      await refreshData();
    },
    [refreshData]
  );

  const handleUpdateTeacher = useCallback(
    async (input: {
      id: string;
      displayName: string;
      department: string;
      defaultEntryTime: string;
      defaultClosingTime: string;
      newPassword?: string;
    }) => {
      await apiJson(`/api/teachers/${input.id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
      await refreshData();
    },
    [refreshData]
  );

  const handleDeleteTeacher = useCallback(
    async (id: string) => {
      await apiJson(`/api/teachers/${id}`, { method: "DELETE" });
      await refreshData();
    },
    [refreshData]
  );

  const handleResetAll = useCallback(async () => {
    await apiJson("/api/admin/reset", { method: "POST" });
    await refreshData();
    pushToast(
      "Operational records cleared (admin & faculty accounts kept)",
      "info"
    );
  }, [pushToast, refreshData]);

  const handleChangePassword = useCallback(
    async (newPassword: string) => {
      await apiJson("/api/auth/password", {
        method: "POST",
        body: JSON.stringify({ newPassword }),
      });
      await refreshData();
    },
    [refreshData]
  );

  const tzShort = getTimeZoneShortLabel(settings.timeZone);

  let navItems: ShellNavItem[] = [];
  let activeNavId = "";
  let onNavChange: (id: string) => void = () => {};
  let pageTitle = "Overview";
  let contextChip: string | undefined;
  let sidebarCard: React.ReactNode = null;

  if (effectivePortalMode === "admin") {
    navItems = [
      { id: "overview", label: "Overview", icon: LayoutDashboard },
      { id: "students", label: "Students", icon: Users, count: students.length },
      { id: "teachers", label: "Faculty", icon: UserCheck, count: teachers.length },
      { id: "classes", label: "Classes", icon: BookOpen, count: classes.length },
      { id: "attendance", label: "Attendance", icon: ClipboardList },
      { id: "audit", label: "Activity log", icon: FileSearch, count: auditLogs.length },
      { id: "recognize", label: "Live scanner", icon: Camera },
      { id: "settings", label: "Settings", icon: Settings2 },
    ];
    activeNavId = adminTab;
    onNavChange = (id) => setAdminTab(id as AppTab);
    pageTitle = navItems.find((n) => n.id === adminTab)?.label ?? "Overview";
    contextChip = undefined;
  } else if (effectivePortalMode === "teacher") {
    navItems = [
      { id: "overview", label: "Dashboard", icon: LayoutDashboard },
      { id: "classes", label: "My classes", icon: BookOpen, count: teacherClasses.length },
      { id: "recognize", label: "Live scanner", icon: Camera },
      { id: "students", label: "Students", icon: Users, count: teacherStudents.length },
      { id: "attendance", label: "Attendance", icon: ClipboardList },
    ];
    activeNavId = teacherTab;
    onNavChange = (id) => setTeacherTab(id as AppTab);
    pageTitle = navItems.find((n) => n.id === teacherTab)?.label ?? "Dashboard";
    const tEntry = activeTeacher?.defaultEntryTime || settings.entryTime;
    const tClose = activeTeacher?.defaultClosingTime || settings.closingTime;
    const win = evaluateClassWindow(tEntry, tClose, settings.timeZone);
    contextChip = `${activeTeacher?.displayName ?? "Faculty"} · ${formatDisplayTime(tEntry, settings.timeFormat, false)}–${formatDisplayTime(tClose, settings.timeFormat, false)}`;
    sidebarCard = (
      <div className="space-y-3">
        {currentUser.role === "admin" && teachers.length > 0 ? (
          <div className="p-2.5 rounded-xl surface-card space-y-1.5">
            <div className="text-[12px] text-[var(--text-muted)]">Viewing teacher</div>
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
              <span>Cutoff</span>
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
      { id: "profile", label: "Profile", icon: UserCircle2 },
    ];
    activeNavId = studentSection;
    onNavChange = (id) => setStudentSection(id as StudentSection);
    pageTitle = navItems.find((n) => n.id === studentSection)?.label ?? "Student";
    contextChip = activeStudentRecord ? `Reg ${activeStudentRecord.registration}` : undefined;
    sidebarCard =
      currentUser.role === "admin" && students.length > 0 ? (
        <div className="p-2.5 rounded-xl surface-card space-y-1.5">
          <div className="text-[12px] text-[var(--text-muted)]">Viewing student</div>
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
      onSignOut={() => void handleSignOut()}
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
                onBulkImportStudents={handleBulkImportStudents}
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
              onImportBackup={async () => {
                pushToast("Use the portal forms to add live records to Postgres", "info");
              }}
              onResetAll={handleResetAll}
              onToast={pushToast}
            />
          ) : null}
        </>
      ) : null}

      {/* TEACHER PORTAL (Read-only master data; Present/Late/Absent toggles allowed) */}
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
            <TeacherReadOnlyClasses
              classes={teacherClasses}
              students={students}
              attendance={teacherAttendance}
              timeZone={settings.timeZone}
              timeFormat={settings.timeFormat}
              onSelectClassForScan={handleSelectClassForScan}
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
            <TeacherReadOnlyStudents
              students={teacherStudents}
              classes={teacherClasses}
              faceSamples={faceSamples}
            />
          ) : null}

          {teacherTab === "attendance" ? (
            <div className="space-y-8">
              <TeacherRosterAttendance
                classes={teacherClasses}
                students={teacherStudents}
                attendance={teacherAttendance}
                timeZone={settings.timeZone}
                timeFormat={settings.timeFormat}
                onSetStatus={async ({ student, cls, dateDMY, status }) => {
                  await handleMarkAttendance({
                    studentId: student.id,
                    studentName: student.name,
                    classId: cls.id,
                    className: `${cls.name}${cls.section ? ` (${cls.section})` : ""}`,
                    teacherId: cls.teacherId,
                    teacherName: cls.teacherName,
                    scheduledEntryTime: cls.entryTime,
                    closingTime: cls.closingTime,
                    date: dateDMY,
                    status,
                    upsert: true,
                    source: "manual",
                  });
                  pushToast(`${student.name} marked ${status}`, "success");
                }}
              />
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
            </div>
          ) : null}
        </>
      ) : null}

      {/* STUDENT PORTAL */}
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
          mustChangePassword={Boolean(currentUser.mustChangePassword)}
          onJoinClass={handleJoinClass}
          onMarkSelfAttendance={handleMarkAttendance}
          onSaveFaceSamples={handleSaveFaceSamples}
          onClearFaceSamples={handleClearFaceSamples}
          onChangePassword={handleChangePassword}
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
