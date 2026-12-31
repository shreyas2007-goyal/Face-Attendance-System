"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import type {
  AppTab,
  AttendanceRecord,
  AttendanceStatus,
  ClassSession,
  FaceSample,
  RecognitionSettings,
  Student,
} from "@/types/attendance";
import {
  addClassSession,
  addStudent,
  appendStudentFaceSamples,
  clearAllData,
  clearSampleCohort,
  clearStudentFaceSamples,
  deleteAttendanceRecord,
  deleteClassSession,
  deleteStudent,
  getAllAttendance,
  getAllClasses,
  getAllFaceSamples,
  getAllStudents,
  importBackup,
  loadSampleCohort,
  markAttendance,
  replaceStudentFaceSamples,
  updateClassSession,
  updateStudent,
} from "@/lib/db";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "@/lib/settings";
import { getZonedDateParts } from "@/lib/date";
import { AppShell } from "@/components/AppShell";
import { OverviewView } from "@/components/OverviewView";
import { LiveRecognitionView } from "@/components/LiveRecognitionView";
import { ClassesView } from "@/components/ClassesView";
import { StudentsView } from "@/components/StudentsView";
import { AttendanceView } from "@/components/AttendanceView";
import { EngineSettingsView } from "@/components/EngineSettingsView";

interface ToastItem {
  id: number;
  message: string;
  kind: "success" | "error" | "info";
}

export function AttendanceWorkspace() {
  const [activeTab, setActiveTab] = useState<AppTab>("overview");
  const [classes, setClasses] = useState<ClassSession[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [faceSamples, setFaceSamples] = useState<FaceSample[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [settings, setSettings] = useState<RecognitionSettings>(DEFAULT_SETTINGS);
  const [clockDate, setClockDate] = useState("");
  const [clockTime, setClockTime] = useState("");
  const [isBusy, setIsBusy] = useState(false);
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
      const [clsRows, stuRows, sampleRows, attRows] = await Promise.all([
        getAllClasses(),
        getAllStudents(),
        getAllFaceSamples(),
        getAllAttendance(),
      ]);
      setClasses(clsRows);
      setStudents(stuRows);
      setFaceSamples(sampleRows);
      setAttendance(attRows);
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

    void refreshData();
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

  const handleAddClass = useCallback(
    async (input: Omit<ClassSession, "id" | "createdAt">) => {
      const created = await addClassSession(input);
      setClasses((prev) =>
        [...prev, created].sort((a, b) => a.entryTime.localeCompare(b.entryTime))
      );
      if (!settings.activeClassId) {
        handleUpdateSettings({ activeClassId: created.id });
      }
      return created;
    },
    [handleUpdateSettings, settings.activeClassId]
  );

  const handleUpdateClass = useCallback(async (cls: ClassSession) => {
    const updated = await updateClassSession(cls);
    setClasses((prev) =>
      prev
        .map((c) => (c.id === updated.id ? updated : c))
        .sort((a, b) => a.entryTime.localeCompare(b.entryTime))
    );
  }, []);

  const handleDeleteClass = useCallback(
    async (id: string) => {
      await deleteClassSession(id);
      setClasses((prev) => prev.filter((c) => c.id !== id));
      setStudents((prev) =>
        prev.map((s) => ({
          ...s,
          classIds: (s.classIds ?? []).filter((cid) => cid !== id),
        }))
      );
      if (settings.activeClassId === id) {
        handleUpdateSettings({ activeClassId: "" });
      }
    },
    [handleUpdateSettings, settings.activeClassId]
  );

  const handleSelectClassForScan = useCallback(
    (classId: string) => {
      handleUpdateSettings({ activeClassId: classId });
      setActiveTab("recognize");
    },
    [handleUpdateSettings]
  );

  const handleAddStudent = useCallback(
    async (input: Omit<Student, "id" | "createdAt">) => {
      const created = await addStudent(input);
      setStudents((prev) => [created, ...prev]);
      return created;
    },
    []
  );

  const handleUpdateStudent = useCallback(async (student: Student) => {
    const updated = await updateStudent(student);
    setStudents((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
  }, []);

  const handleDeleteStudent = useCallback(async (id: string) => {
    await deleteStudent(id);
    setStudents((prev) => prev.filter((s) => s.id !== id));
    setFaceSamples((prev) => prev.filter((f) => f.studentId !== id));
  }, []);

  const handleSaveFaceSamples = useCallback(
    async (
      studentId: string,
      samples: Array<{ descriptor: number[]; thumbnail: string; poseLabel: string }>,
      mode: "replace" | "append"
    ) => {
      if (mode === "replace") {
        const created = await replaceStudentFaceSamples(studentId, samples);
        setFaceSamples((prev) => [
          ...prev.filter((s) => s.studentId !== studentId),
          ...created,
        ]);
      } else {
        const created = await appendStudentFaceSamples(studentId, samples);
        setFaceSamples((prev) => [...prev, ...created]);
      }
    },
    []
  );

  const handleClearFaceSamples = useCallback(async (studentId: string) => {
    await clearStudentFaceSamples(studentId);
    setFaceSamples((prev) => prev.filter((s) => s.studentId !== studentId));
  }, []);

  const handleMarkAttendance = useCallback(
    async (input: {
      studentId?: string;
      studentName: string;
      classId?: string;
      className?: string;
      scheduledEntryTime?: string;
      closingTime?: string;
      time?: string;
      status: AttendanceStatus;
      confidence?: number;
      source: "webcam" | "photo" | "manual";
    }) => {
      const res = await markAttendance({ ...input, timeZone: settings.timeZone });
      if (res.created) {
        await refreshData();
      }
      return res;
    },
    [refreshData, settings.timeZone]
  );

  const handleDeleteAttendance = useCallback(async (id: string) => {
    await deleteAttendanceRecord(id);
    setAttendance((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const handleLoadSample = useCallback(async () => {
    setIsBusy(true);
    try {
      const { firstClassId } = await loadSampleCohort();
      await refreshData();
      if (!settings.activeClassId && firstClassId) {
        handleUpdateSettings({ activeClassId: firstClassId });
      }
      pushToast("Loaded 3 sample classes, 6 students, and entry-time logs", "success");
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : "Failed to load sample cohort",
        "error"
      );
    } finally {
      setIsBusy(false);
    }
  }, [handleUpdateSettings, refreshData, pushToast, settings.activeClassId]);

  const handleClearSample = useCallback(async () => {
    setIsBusy(true);
    try {
      await clearSampleCohort();
      await refreshData();
      pushToast("Sample cohort removed", "info");
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : "Failed to remove sample data",
        "error"
      );
    } finally {
      setIsBusy(false);
    }
  }, [refreshData, pushToast]);

  const handleResetAll = useCallback(async () => {
    setIsBusy(true);
    try {
      await clearAllData();
      setClasses([]);
      setStudents([]);
      setFaceSamples([]);
      setAttendance([]);
      handleUpdateSettings({ activeClassId: "" });
      pushToast("All local data cleared", "info");
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : "Failed to clear database",
        "error"
      );
    } finally {
      setIsBusy(false);
    }
  }, [handleUpdateSettings, pushToast]);

  const handleImportBackup = useCallback(
    async (rawJson: string) => {
      const stats = await importBackup(rawJson);
      await refreshData();
      pushToast(
        `Imported ${stats.classes} classes, ${stats.students} students, ${stats.faceSamples} crops, and ${stats.attendance} logs`,
        "success"
      );
    },
    [refreshData, pushToast]
  );

  const activeClass = useMemo(
    () => classes.find((c) => c.id === settings.activeClassId) ?? null,
    [classes, settings.activeClassId]
  );

  const enrolledCount = useMemo(
    () => new Set(faceSamples.map((s) => s.studentId)).size,
    [faceSamples]
  );

  const hasSampleData = useMemo(
    () =>
      classes.some((c) => c.isSample) ||
      students.some((s) => s.isSample) ||
      attendance.some((a) => a.isSample),
    [classes, students, attendance]
  );

  return (
    <AppShell
      activeTab={activeTab}
      onTabChange={setActiveTab}
      clockDate={clockDate}
      clockTime={clockTime}
      timeZone={settings.timeZone}
      timeFormat={settings.timeFormat}
      onToggleTimeFormat={handleToggleTimeFormat}
      activeClass={activeClass}
      fallbackEntryTime={settings.entryTime}
      fallbackClosingTime={settings.closingTime}
      theme={settings.theme}
      onToggleTheme={handleToggleTheme}
      enrolledCount={enrolledCount}
      studentCount={students.length}
      classCount={classes.length}
    >
      {activeTab === "overview" ? (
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
          onNavigate={setActiveTab}
          onSelectClassForScan={handleSelectClassForScan}
          onLoadSample={handleLoadSample}
          onClearSample={handleClearSample}
          isBusy={isBusy}
        />
      ) : null}

      {activeTab === "recognize" ? (
        <LiveRecognitionView
          classes={classes}
          students={students}
          faceSamples={faceSamples}
          attendance={attendance}
          settings={settings}
          clockTime={clockTime}
          onUpdateSettings={handleUpdateSettings}
          onMarkAttendance={handleMarkAttendance}
          onNavigate={setActiveTab}
          onToast={pushToast}
        />
      ) : null}

      {activeTab === "classes" ? (
        <ClassesView
          classes={classes}
          students={students}
          attendance={attendance}
          activeClassId={settings.activeClassId}
          timeZone={settings.timeZone}
          timeFormat={settings.timeFormat}
          onAddClass={handleAddClass}
          onUpdateClass={handleUpdateClass}
          onDeleteClass={handleDeleteClass}
          onSelectClassForScan={handleSelectClassForScan}
          onToast={pushToast}
        />
      ) : null}

      {activeTab === "students" ? (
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
      ) : null}

      {activeTab === "attendance" ? (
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

      {activeTab === "settings" ? (
        <EngineSettingsView
          settings={settings}
          classCount={classes.length}
          studentCount={students.length}
          sampleCount={faceSamples.length}
          attendanceCount={attendance.length}
          hasSampleData={hasSampleData}
          onUpdateSettings={handleUpdateSettings}
          onImportBackup={handleImportBackup}
          onLoadSample={handleLoadSample}
          onClearSample={handleClearSample}
          onResetAll={handleResetAll}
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
    </AppShell>
  );
}
