"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  Download,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type {
  AttendanceRecord,
  AttendanceStatus,
  Student,
} from "@/types/attendance";
import { exportAttendanceCsv } from "@/lib/csv";
import {
  evaluateAttendanceStatus,
  formatDateDMY,
  isoToDMY,
} from "@/lib/date";

interface AttendanceViewProps {
  students: Student[];
  attendance: AttendanceRecord[];
  closingTime: string;
  onMarkManual: (input: {
    studentId?: string;
    studentName: string;
    status: AttendanceStatus;
    source: "manual";
  }) => Promise<{ created: boolean; record: AttendanceRecord }>;
  onDeleteRecord: (id: string) => Promise<void>;
  onToast: (message: string, kind: "success" | "error" | "info") => void;
}

export function AttendanceView({
  students,
  attendance,
  closingTime,
  onMarkManual,
  onDeleteRecord,
  onToast,
}: AttendanceViewProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | AttendanceStatus>("all");
  const [dateFilterIso, setDateFilterIso] = useState("");
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualStudentId, setManualStudentId] = useState("");
  const [manualCustomName, setManualCustomName] = useState("");
  const [manualStatus, setManualStatus] = useState<AttendanceStatus>(
    evaluateAttendanceStatus(closingTime)
  );

  const dateFilterDMY = dateFilterIso ? isoToDMY(dateFilterIso) : "";

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return attendance.filter((rec) => {
      if (statusFilter !== "all" && rec.status !== statusFilter) return false;
      if (dateFilterDMY && rec.attendanceDate !== dateFilterDMY) return false;
      if (!q) return true;
      return (
        rec.studentName.toLowerCase().includes(q) ||
        rec.attendanceDate.includes(q)
      );
    });
  }, [attendance, search, statusFilter, dateFilterDMY]);

  const counts = useMemo(() => {
    let present = 0;
    let late = 0;
    for (const r of filtered) {
      if (r.status === "Present") present += 1;
      else late += 1;
    }
    return { present, late, total: filtered.length };
  }, [filtered]);

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const chosenStudent = students.find((s) => s.id === manualStudentId);
    const name = chosenStudent?.name ?? manualCustomName.trim();
    if (!name) {
      onToast("Select a student or enter a student name.", "error");
      return;
    }

    const res = await onMarkManual({
      studentId: chosenStudent?.id,
      studentName: name,
      status: manualStatus,
      source: "manual",
    });

    if (!res.created) {
      onToast(`${name} is already marked for ${formatDateDMY()}.`, "info");
    } else {
      onToast(`Marked ${name} as ${manualStatus}.`, "success");
    }
    setManualCustomName("");
    setManualStudentId("");
    setShowManualModal(false);
  };

  return (
    <div className="space-y-6 animate-view-enter">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
            Attendance records
          </h2>
          <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
            Daily log with one entry per student per date, matching the Python SQLite schema.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setManualStatus(evaluateAttendanceStatus(closingTime));
              setShowManualModal(true);
            }}
            className="h-9 px-3.5 rounded-lg surface-card hover:bg-[var(--bg-raised)] text-[13px] font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
            <span>Manual mark</span>
          </button>

          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => {
              exportAttendanceCsv(filtered);
              onToast(`Exported ${filtered.length} records to CSV.`, "success");
            }}
            className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-45"
          >
            <Download className="w-4 h-4" strokeWidth={1.5} />
            <span>Download CSV</span>
          </button>
        </div>
      </div>

      {/* Filters + Summary */}
      <section className="rounded-xl surface-card overflow-hidden">
        <div className="p-4 hairline-b flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search
                className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student"
                className="w-full h-9 pl-9 pr-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
              />
            </div>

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

          <div className="flex items-center gap-3">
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
        </div>

        <div className="px-4 py-2.5 hairline-b bg-[var(--bg-sidebar)]/40 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-muted)] tabular-nums">
          <span>
            Showing <span className="font-mono text-[var(--text-primary)]">{counts.total}</span> records
          </span>
          <div className="flex items-center gap-4">
            <span>
              Present: <span className="font-mono text-[var(--status-present)]">{counts.present}</span>
            </span>
            <span>
              Late: <span className="font-mono text-[var(--status-late)]">{counts.late}</span>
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
                ? "Run live face recognition or add a manual entry to record attendance."
                : "Adjust your search, date picker, or status filter."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="hairline-b text-[12px] text-[var(--text-muted)] bg-[var(--bg-sidebar)]/50">
                  <th className="py-3 px-4 font-medium">Student Name</th>
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium">Time</th>
                  <th className="py-3 px-4 font-medium">Source</th>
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
                      <td className="py-3 px-4 font-medium text-[var(--text-primary)]">
                        {rec.studentName}
                      </td>
                      <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
                        {rec.attendanceDate}
                      </td>
                      <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
                        {rec.attendanceTime}
                      </td>
                      <td className="py-3 px-4 text-[12px] text-[var(--text-muted)] capitalize">
                        {rec.source}
                        {rec.confidence ? (
                          <span className="font-mono ml-1.5 tabular-nums">
                            {rec.confidence}%
                          </span>
                        ) : null}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium"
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
                            onToast(`Removed record for ${rec.studentName}.`, "info");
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

      {/* Manual Mark Modal */}
      {showManualModal ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="manual-mark-title"
        >
          <div className="w-full max-w-md rounded-2xl surface-card overflow-hidden shadow-2xl">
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
                <div className="text-[12px] font-medium text-[var(--text-secondary)] mb-1.5">
                  Status for {formatDateDMY()}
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
                            ? "bg-[#059669] text-white"
                            : "bg-[#D97706] text-white"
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
