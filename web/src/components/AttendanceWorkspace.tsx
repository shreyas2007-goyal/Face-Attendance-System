"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import type {
  AppTab,
  AttendanceRecord,
  AttendanceStatus,
  FaceSample,
  RecognitionSettings,
  Student,
} from "@/types/attendance";
import {
  addStudent,
  appendStudentFaceSamples,
  clearAllData,
  clearSampleCohort,
  clearStudentFaceSamples,
  deleteAttendanceRecord,
  deleteStudent,
  getAllAttendance,
  getAllFaceSamples,
  getAllStudents,
  importBackup,
  loadSampleCohort,
  markAttendance,
  replaceStudentFaceSamples,
  updateStudent,
} from "@/lib/db";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "@/lib/settings";
import { formatDateDMY, formatTimeHMS } from "@/lib/date";
import { AppShell } from "@/components/AppShell";
import { OverviewView } from "@/components/OverviewView";
import { LiveRecognitionView } from "@/components/LiveRecognitionView";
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
      const [stuRows, sampleRows, attRows] = await Promise.all([
        getAllStudents(),
        getAllFaceSamples(),
        getAllAttendance(),
      ]);
      setStudents(stuRows);
      setFaceSamples(sampleRows);
      setAttendance(attRows);
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : "Unable to load local database.",
        "error"
      );
    }
  }, [pushToast]);

  // Initial load & live clock
  useEffect(() => {
    const loaded = loadSettings();
    setSettings(loaded);
    document.documentElement.classList.toggle("dark", loaded.theme === "dark");

    void refreshData();

    const tick = () => {
      const now = new Date();
      setClockDate(formatDateDMY(now));
      setClockTime(formatTimeHMS(now));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [refreshData]);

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

  const handleToggleTheme = useCallback(() => {
    handleUpdateSettings({ theme: settings.theme === "dark" ? "light" : "dark" });
  }, [handleUpdateSettings, settings.theme]);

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
      status: AttendanceStatus;
      confidence?: number;
      source: "webcam" | "photo" | "manual";
    }) => {
      const res = await markAttendance(input);
      if (res.created) {
        setAttendance((prev) => [res.record, ...prev]);
      }
      return res;
    },
    []
  );

  const handleDeleteAttendance = useCallback(async (id: string) => {
    await deleteAttendanceRecord(id);
    setAttendance((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const handleLoadSample = useCallback(async () => {
    setIsBusy(true);
    try {
      await loadSampleCohort();
      await refreshData();
      pushToast("Loaded 6 sample students and 7-day attendance history.", "success");
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : "Failed to load sample cohort.",
        "error"
      );
    } finally {
      setIsBusy(false);
    }
  }, [refreshData, pushToast]);

  const handleClearSample = useCallback(async () => {
    setIsBusy(true);
    try {
      await clearSampleCohort();
      await refreshData();
      pushToast("Sample cohort removed.", "info");
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : "Failed to remove sample data.",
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
      setStudents([]);
      setFaceSamples([]);
      setAttendance([]);
      pushToast("All local data cleared.", "info");
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : "Failed to clear database.",
        "error"
      );
    } finally {
      setIsBusy(false);
    }
  }, [pushToast]);

  const handleImportBackup = useCallback(
    async (rawJson: string) => {
      const stats = await importBackup(rawJson);
      await refreshData();
      pushToast(
        `Imported ${stats.students} students, ${stats.faceSamples} face crops, and ${stats.attendance} records.`,
        "success"
      );
    },
    [refreshData, pushToast]
  );

  const enrolledCount = useMemo(() => {
    return new Set(faceSamples.map((s) => s.studentId)).size;
  }, [faceSamples]);

  const hasSampleData = useMemo(
    () => students.some((s) => s.isSample) || attendance.some((a) => a.isSample),
    [students, attendance]
  );

  return (
    <AppShell
      activeTab={activeTab}
      onTabChange={setActiveTab}
      clockDate={clockDate}
      clockTime={clockTime}
      closingTime={settings.closingTime}
      theme={settings.theme}
      onToggleTheme={handleToggleTheme}
      enrolledCount={enrolledCount}
      studentCount={students.length}
    >
      {activeTab === "overview" ? (
        <OverviewView
          students={students}
          faceSamples={faceSamples}
          attendance={attendance}
          closingTime={settings.closingTime}
          onNavigate={setActiveTab}
          onLoadSample={handleLoadSample}
          onClearSample={handleClearSample}
          isBusy={isBusy}
        />
      ) : null}

      {activeTab === "recognize" ? (
        <LiveRecognitionView
          students={students}
          faceSamples={faceSamples}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onMarkAttendance={handleMarkAttendance}
          onNavigate={setActiveTab}
          onToast={pushToast}
        />
      ) : null}

      {activeTab === "students" ? (
        <StudentsView
          students={students}
          faceSamples={faceSamples}
          detector={settings.detector}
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
          students={students}
          attendance={attendance}
          closingTime={settings.closingTime}
          onMarkManual={handleMarkAttendance}
          onDeleteRecord={handleDeleteAttendance}
          onToast={pushToast}
        />
      ) : null}

      {activeTab === "settings" ? (
        <EngineSettingsView
          settings={settings}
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

      {/* Toast Notifications */}
      {toasts.length > 0 ? (
        <div
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-full max-w-sm pointer-events-none px-4 sm:px-0"
          aria-live="polite"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="pointer-events-auto px-3.5 py-2.5 rounded-xl surface-card shadow-xl flex items-center gap-2.5 text-[13px] text-[var(--text-primary)]"
            >
              {toast.kind === "success" ? (
                <CheckCircle2
                  className="w-4 h-4 text-[var(--status-present)] shrink-0"
                  strokeWidth={1.6}
                />
              ) : toast.kind === "error" ? (
                <AlertCircle
                  className="w-4 h-4 text-[var(--status-absent)] shrink-0"
                  strokeWidth={1.6}
                />
              ) : (
                <Info
                  className="w-4 h-4 text-[var(--accent)] shrink-0"
                  strokeWidth={1.6}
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
