"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Download, Plus, Search, Trash2, X } from "lucide-react";
import type {
  AttendanceRecord,
  AttendanceStatus,
  ClassSession,
  Student,
  TimeFormat,
} from "@/types/attendance";
import { exportAttendanceCsv } from "@/lib/csv";
import {
  evaluateAttendanceStatus,
  formatDateDMY,
  formatDisplayTime,
  formatEntryDelta,
  formatTimeHM,
  getTimeZoneShortLabel,
  isoToDMY,
} from "@/lib/date";
import { GENERAL_CLASS_ID, GENERAL_CLASS_NAME } from "@/lib/constants";

interface AttendanceViewProps {
  classes: ClassSession[];
  students: Student[];
  attendance: AttendanceRecord[];
  fallbackEntryTime: string;
  fallbackClosingTime: string;
  timeZone: string;
  timeFormat: TimeFormat;
  onMarkManual: (input: {
    studentId?: string;
    studentName: string;
    classId: string;
    className: string;
    scheduledEntryTime: string;
    closingTime: string;
    time: string;
    status: AttendanceStatus;
    source: "manual";
  }) => Promise<{ created: boolean; record: AttendanceRecord }>;
  onDeleteRecord: (id: string) => Promise<void>;
  onToast: (message: string, kind: "success" | "error" | "info") => void;
}

export function AttendanceView({
  classes,
  students,
  attendance,
  fallbackEntryTime,
  fallbackClosingTime,
  timeZone,
  timeFormat,
  onMarkManual,
  onDeleteRecord,
  onToast,
}: AttendanceViewProps) {
  const tzShort = getTimeZoneShortLabel(timeZone);
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | AttendanceStatus>("all");
  const [dateFilterIso, setDateFilterIso] = useState("");
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualClassId, setManualClassId] = useState("");
  const [manualStudentId, setManualStudentId] = useState("");
  const [manualCustomName, setManualCustomName] = useState("");
  const [manualEntryTime, setManualEntryTime] = useState(formatTimeHM(new Date(), timeZone));
  const [manualStatus, setManualStatus] = useState<AttendanceStatus>(
    evaluateAttendanceStatus(fallbackClosingTime, undefined, timeZone)
  );

  const dateFilterDMY = dateFilterIso ? isoToDMY(dateFilterIso) : "";

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return attendance.filter((rec) => {
      if (classFilter !== "all" && rec.classId !== classFilter) return false;
      if (statusFilter !== "all" && rec.status !== statusFilter) return false;
      if (dateFilterDMY && rec.attendanceDate !== dateFilterDMY) return false;
      if (!q) return true;
      return (
        rec.studentName.toLowerCase().includes(q) ||
        rec.className.toLowerCase().includes(q) ||
        rec.attendanceDate.includes(q)
      );
    });
  }, [attendance, search, classFilter, statusFilter, dateFilterDMY]);

  const counts = useMemo(() => {
    let present = 0;
    let late = 0;
    for (const r of filtered) {
      if (r.status === "Present") present += 1;
      else late += 1;
    }
    return { present, late, total: filtered.length };
  }, [filtered]);

  const openManualModal = () => {
    const nowHM = formatTimeHM(new Date(), timeZone);
    const defaultClass = classes[0];
    setManualClassId(defaultClass?.id ?? "");
    setManualEntryTime(nowHM);
    setManualStatus(
      evaluateAttendanceStatus(defaultClass?.closingTime ?? fallbackClosingTime, nowHM, timeZone)
    );
    setShowManualModal(true);
  };

  const handleManualClassChange = (id: string) => {
    setManualClassId(id);
    const chosen = classes.find((c) => c.id === id);
    const cutoff = chosen?.closingTime ?? fallbackClosingTime;
    setManualStatus(evaluateAttendanceStatus(cutoff, manualEntryTime, timeZone));
  };

  const handleManualTimeChange = (timeHM: string) => {
    setManualEntryTime(timeHM);
    const chosen = classes.find((c) => c.id === manualClassId);
    const cutoff = chosen?.closingTime ?? fallbackClosingTime;
    setManualStatus(evaluateAttendanceStatus(cutoff, timeHM, timeZone));
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const chosenStudent = students.find((s) => s.id === manualStudentId);
    const name = chosenStudent?.name ?? manualCustomName.trim();
    if (!name) {
      onToast("Select a student or enter a student name", "error");
      return;
    }

    const chosenClass = classes.find((c) => c.id === manualClassId);
    const classId = chosenClass?.id ?? GENERAL_CLASS_ID;
    const className = chosenClass
      ? `${chosenClass.name}${chosenClass.section ? ` (${chosenClass.section})` : ""}`
      : GENERAL_CLASS_NAME;
    const scheduledEntryTime = chosenClass?.entryTime ?? fallbackEntryTime;
    const closingTime = chosenClass?.closingTime ?? fallbackClosingTime;

    const res = await onMarkManual({
      studentId: chosenStudent?.id,
      studentName: name,
      classId,
      className,
      scheduledEntryTime,
      closingTime,
      time: `${manualEntryTime}:00`,
      status: manualStatus,
      source: "manual",
    });

    if (!res.created) {
      onToast(`${name} is already marked in ${className} on ${formatDateDMY(new Date(), timeZone)}`, "info");
    } else {
      onToast(`Marked ${name} ${manualStatus} at ${formatDisplayTime(`${manualEntryTime}:00`, timeFormat, true)}`, "success");
    }
    setManualCustomName("");
    setManualStudentId("");
    setShowManualModal(false);
  };

  return (
    <div className="space-y-6 animate-view-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
            Attendance records
          </h2>
          <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
            Class-wise log with exact entry time, delta against class start, and duplicate guard per period
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openManualModal}
            className="h-9 px-3.5 rounded-lg surface-card hover:bg-[var(--bg-raised)] text-[13px] font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
            <span>Manual mark</span>
          </button>

          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => {
              exportAttendanceCsv(filtered, {
                timeFormat,
                timeZoneLabel: tzShort,
              });
              onToast(`Exported ${filtered.length} records to CSV`, "success");
            }}
            className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-45"
          >
            <Download className="w-4 h-4" strokeWidth={1.5} />
            <span>Download CSV</span>
          </button>
        </div>
      </div>

      <section className="rounded-xl surface-card overflow-hidden">
        <div className="p-4 hairline-b flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
            <div className="relative flex-1 min-w-[160px] max-w-xs">
              <Search
                className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student or class"
                className="w-full h-9 pl-9 pr-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
              />
            </div>

            {classes.length > 0 ? (
              <select
                aria-label="Filter attendance by class"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="h-9 px-2.5 rounded-lg surface-raised text-[12px] text-[var(--text-primary)] outline-none"
              >
                <option value="all">All classes</option>
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name}
                    {cls.section ? ` (${cls.section})` : ""}
                  </option>
                ))}
                <option value={GENERAL_CLASS_ID}>General</option>
              </select>
            ) : null}

            <input
              type="date"
              value={dateFilterIso}
              onChange={(e) => setDateFilterIso(e.target.value)}
              aria-label="Filter by date"
              className="h-9 px-3 rounded-lg surface-raised font-mono text-[12px] text-[var(--text-primary)] outline-none"
            />
            {dateFilterIso ? (
              <button
                type="button"
                onClick={() => setDateFilterIso("")}
                className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Clear date
              </button>
            ) : null}
          </div>

          <div className="inline-flex p-1 rounded-xl surface-raised">
            {(
              [
                { id: "all", label: "All" },
                { id: "Present", label: "Present" },
                { id: "Late", label: "Late" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1 text-[12px] rounded-lg transition-colors cursor-pointer ${
                  statusFilter === tab.id
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="px-4 py-2.5 hairline-b bg-[var(--bg-sidebar)]/40 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-muted)] tabular-nums">
          <span>
            Showing <span className="font-mono text-[var(--text-primary)]">{counts.total}</span> records
          </span>
          <div className="flex items-center gap-4">
            <span>
              Present: <span className="font-mono" style={{ color: "var(--status-present)" }}>{counts.present}</span>
            </span>
            <span>
              Late: <span className="font-mono" style={{ color: "var(--status-late)" }}>{counts.late}</span>
            </span>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <div className="text-[14px] font-medium text-[var(--text-primary)]">
              No attendance records match
            </div>
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">
              {attendance.length === 0
                ? "Run live recognition or add a manual entry to record attendance"
                : "Adjust your search, class filter, date picker, or status tab"}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="hairline-b text-[12px] text-[var(--text-muted)] bg-[var(--bg-sidebar)]/50">
                  <th className="py-3 px-4 font-medium">Student Name</th>
                  <th className="py-3 px-4 font-medium">Class</th>
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium">Entry Time ({tzShort})</th>
                  <th className="py-3 px-4 font-medium">Delta</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-[13px]">
                {filtered.map((rec) => {
                  const isPresent = rec.status === "Present";
                  return (
                    <tr
                      key={rec.id}
                      className="hover:bg-[var(--bg-raised)]/50 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-[var(--text-primary)]">
                          {rec.studentName}
                        </div>
                        <div className="text-[12px] text-[var(--text-muted)] capitalize">
                          {rec.source}
                          {rec.confidence ? (
                            <span className="font-mono ml-1.5 tabular-nums">
                              {rec.confidence}%
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-[13px] text-[var(--text-primary)]">
                          {rec.className}
                        </div>
                        {rec.scheduledEntryTime && rec.closingTime ? (
                          <div className="font-mono text-[12px] text-[var(--text-muted)] tabular-nums">
                            {formatDisplayTime(rec.scheduledEntryTime, timeFormat, false)} → {formatDisplayTime(rec.closingTime, timeFormat, false)}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
                        {rec.attendanceDate}
                      </td>
                      <td className="py-3 px-4 font-mono text-[12px] font-medium text-[var(--text-primary)] tabular-nums">
                        {formatDisplayTime(rec.attendanceTime, timeFormat, true)}
                      </td>
                      <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
                        {formatEntryDelta(rec.deltaMinutes)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[12px] font-medium"
                          style={{
                            color: isPresent
                              ? "var(--status-present)"
                              : "var(--status-late)",
                            backgroundColor: isPresent
                              ? "var(--status-present-bg)"
                              : "var(--status-late-bg)",
                          }}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{
                              backgroundColor: isPresent
                                ? "var(--status-present)"
                                : "var(--status-late)",
                            }}
                          />
                          {rec.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteRecord(rec.id);
                            onToast(`Removed record for ${rec.studentName}`, "info");
                          }}
                          className="h-8 w-8 rounded-lg hover:bg-[var(--status-absent-bg)] inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-absent)] cursor-pointer"
                          aria-label={`Delete attendance record for ${rec.studentName}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showManualModal ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1C1917]/60"
          role="dialog"
          aria-modal="true"
          aria-labelledby="manual-mark-title"
        >
          <div className="w-full max-w-md rounded-2xl surface-card overflow-hidden shadow-xl">
            <div className="px-5 py-4 hairline-b flex items-center justify-between">
              <h3
                id="manual-mark-title"
                className="text-[15px] font-medium text-[var(--text-primary)]"
              >
                Manual attendance entry
              </h3>
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-raised)] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
            <form onSubmit={handleManualSubmit} className="p-5 space-y-4">
              {classes.length > 0 ? (
                <div>
                  <label
                    htmlFor="manual-class-select"
                    className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Class
                  </label>
                  <select
                    id="manual-class-select"
                    value={manualClassId}
                    onChange={(e) => handleManualClassChange(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] outline-none"
                  >
                    <option value="">General session</option>
                    {classes.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} ({formatDisplayTime(cls.entryTime, timeFormat, false)} → {formatDisplayTime(cls.closingTime, timeFormat, false)})
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              {students.length > 0 ? (
                <div>
                  <label
                    htmlFor="manual-student-select"
                    className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Registered student
                  </label>
                  <select
                    id="manual-student-select"
                    value={manualStudentId}
                    onChange={(e) => setManualStudentId(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] outline-none"
                  >
                    <option value="">Choose from roster (or enter below)</option>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.registration})
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              {!manualStudentId ? (
                <div>
                  <label
                    htmlFor="manual-student-name"
                    className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Student name
                  </label>
                  <input
                    id="manual-student-name"
                    type="text"
                    value={manualCustomName}
                    onChange={(e) => setManualCustomName(e.target.value)}
                    placeholder="Enter student name"
                    className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                  />
                </div>
              ) : null}

              <div>
                <label
                  htmlFor="manual-entry-time"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Actual entry time
                </label>
                <input
                  id="manual-entry-time"
                  type="time"
                  value={manualEntryTime}
                  onChange={(e) => {
                    if (/^\d{2}:\d{2}$/.test(e.target.value)) {
                      handleManualTimeChange(e.target.value);
                    }
                  }}
                  className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[13px] text-[var(--text-primary)] tabular-nums outline-none"
                />
              </div>

              <div>
                <div className="text-[12px] font-medium text-[var(--text-secondary)] mb-1.5">
                  Status for {formatDateDMY(new Date(), timeZone)}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(["Present", "Late"] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setManualStatus(st)}
                      className={`h-9 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
                        manualStatus === st
                          ? st === "Present"
                            ? "bg-[#14532D] text-white"
                            : "bg-[#9A3412] text-white"
                          : "surface-raised text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="h-9 px-3.5 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium cursor-pointer"
                >
                  Mark attendance
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
