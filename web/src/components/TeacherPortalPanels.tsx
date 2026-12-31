"use client";

import { useMemo, useState } from "react";
import { Camera, Clock, Search } from "lucide-react";
import type {
  AttendanceRecord,
  ClassSession,
  FaceSample,
  Student,
  TimeFormat,
} from "@/types/attendance";
import {
  evaluateClassWindow,
  formatDateISO,
  formatDisplayTime,
  getInitials,
  getTimeZoneShortLabel,
  isoToDMY,
} from "@/lib/date";

interface TeacherRosterAttendanceProps {
  classes: ClassSession[];
  students: Student[];
  attendance: AttendanceRecord[];
  timeZone: string;
  timeFormat: TimeFormat;
  onSetStatus: (input: {
    student: Student;
    cls: ClassSession;
    dateDMY: string;
    status: "Present" | "Late" | "Absent";
  }) => Promise<void>;
}

export function TeacherRosterAttendance({
  classes,
  students,
  attendance,
  timeZone,
  timeFormat,
  onSetStatus,
}: TeacherRosterAttendanceProps) {
  const [selectedClassId, setSelectedClassId] = useState(classes[0]?.id ?? "");
  const [dateIso, setDateIso] = useState(() => formatDateISO(new Date(), timeZone));
  const [search, setSearch] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const activeClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) ?? classes[0] ?? null,
    [classes, selectedClassId]
  );

  const dateDMY = isoToDMY(dateIso);
  const tzShort = getTimeZoneShortLabel(timeZone);

  const classStudents = useMemo(() => {
    if (!activeClass) return [];
    const q = search.trim().toLowerCase();
    return students
      .filter((s) => Array.isArray(s.classIds) && s.classIds.includes(activeClass.id))
      .filter((s) => {
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.registration.toLowerCase().includes(q) ||
          s.roll.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.roll.localeCompare(b.roll, undefined, { numeric: true }));
  }, [activeClass, search, students]);

  const recordByStudent = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    if (!activeClass) return map;
    for (const rec of attendance) {
      if (rec.classId === activeClass.id && rec.attendanceDate === dateDMY) {
        if (rec.studentId) map.set(rec.studentId, rec);
        map.set(rec.studentName.toLowerCase(), rec);
      }
    }
    return map;
  }, [activeClass, attendance, dateDMY]);

  const summary = useMemo(() => {
    let present = 0;
    let late = 0;
    for (const stu of classStudents) {
      const rec =
        recordByStudent.get(stu.id) ?? recordByStudent.get(stu.name.toLowerCase());
      if (rec?.status === "Present") present += 1;
      else if (rec?.status === "Late") late += 1;
    }
    const absent = Math.max(0, classStudents.length - present - late);
    return { total: classStudents.length, present, late, absent };
  }, [classStudents, recordByStudent]);

  if (classes.length === 0) {
    return (
      <div className="p-6 rounded-xl surface-card text-[13px] text-[var(--text-muted)]">
        No classes are assigned to your faculty account yet. Ask an administrator to assign your classes.
      </div>
    );
  }

  return (
    <section className="rounded-xl surface-card overflow-hidden">
      <div className="p-5 hairline-b flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h3 className="text-[16px] font-medium text-[var(--text-primary)]">
            Class attendance sheet
          </h3>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            View every student in your class and switch status between Present, Late, and Absent
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Select class"
            value={activeClass?.id ?? ""}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] outline-none"
          >
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.name}
                {cls.section ? ` (${cls.section})` : ""}
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label="Select attendance date"
            value={dateIso}
            onChange={(e) => setDateIso(e.target.value)}
            className="h-9 px-3 rounded-lg surface-raised font-mono text-[12px] text-[var(--text-primary)] outline-none"
          />

          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.5}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter student"
              className="h-9 w-44 pl-8 pr-3 rounded-lg surface-raised text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
            />
          </div>
        </div>
      </div>

      <div className="px-5 py-2.5 hairline-b bg-[var(--bg-sidebar)]/40 flex flex-wrap items-center justify-between gap-3 text-[12px] tabular-nums">
        <span className="text-[var(--text-muted)]">
          Date <span className="font-mono text-[var(--text-primary)]">{dateDMY}</span>
          {activeClass ? (
            <>
              {" · "}
              <span className="font-mono">
                {formatDisplayTime(activeClass.entryTime, timeFormat, false)} →{" "}
                {formatDisplayTime(activeClass.closingTime, timeFormat, false)} {tzShort}
              </span>
            </>
          ) : null}
        </span>
        <div className="flex items-center gap-4">
          <span className="text-[var(--text-secondary)]">
            Enrolled <span className="font-mono text-[var(--text-primary)]">{summary.total}</span>
          </span>
          <span style={{ color: "var(--status-present)" }}>
            Present <span className="font-mono">{summary.present}</span>
          </span>
          <span style={{ color: "var(--status-late)" }}>
            Late <span className="font-mono">{summary.late}</span>
          </span>
          <span style={{ color: "var(--status-absent)" }}>
            Absent <span className="font-mono">{summary.absent}</span>
          </span>
        </div>
      </div>

      {classStudents.length === 0 ? (
        <div className="py-12 px-6 text-center text-[13px] text-[var(--text-muted)]">
          No students enrolled in {activeClass?.name ?? "this class"} yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="hairline-b text-[12px] text-[var(--text-muted)] bg-[var(--bg-sidebar)]/50">
                <th className="py-3 px-5 font-medium">Student</th>
                <th className="py-3 px-4 font-medium">Roll / Reg</th>
                <th className="py-3 px-4 font-medium">Check-in time</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-5 font-medium text-right">Mark / Change</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] text-[13px]">
              {classStudents.map((stu) => {
                const rec =
                  recordByStudent.get(stu.id) ??
                  recordByStudent.get(stu.name.toLowerCase());
                const status: "Present" | "Late" | "Absent" = rec?.status ?? "Absent";
                const isBusy = busyKey === stu.id;

                return (
                  <tr
                    key={stu.id}
                    className="hover:bg-[var(--bg-raised)]/40 transition-colors"
                  >
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg surface-raised flex items-center justify-center text-[12px] font-medium text-[var(--text-secondary)] shrink-0">
                          {getInitials(stu.name)}
                        </div>
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--text-primary)] truncate">
                            {stu.name}
                          </div>
                          <div className="text-[12px] text-[var(--text-muted)] truncate">
                            {stu.department || stu.branch || "—"}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[12px] tabular-nums">
                      <div className="text-[var(--text-primary)]">Roll {stu.roll}</div>
                      <div className="text-[var(--text-muted)]">{stu.registration}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
                      {rec
                        ? formatDisplayTime(rec.attendanceTime, timeFormat, true)
                        : "—"}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[12px] font-medium"
                        style={{
                          color:
                            status === "Present"
                              ? "var(--status-present)"
                              : status === "Late"
                                ? "var(--status-late)"
                                : "var(--status-absent)",
                          backgroundColor:
                            status === "Present"
                              ? "var(--status-present-bg)"
                              : status === "Late"
                                ? "var(--status-late-bg)"
                                : "var(--status-absent-bg)",
                        }}
                      >
                        {status}
                      </span>
                    </td>
                    <td className="py-3 px-5 text-right">
                      <div className="inline-flex p-0.5 rounded-lg surface-raised gap-1">
                        {(["Present", "Late", "Absent"] as const).map((opt) => {
                          const active = status === opt;
                          const activeBg =
                            opt === "Present"
                              ? "bg-[#14532D] text-white"
                              : opt === "Late"
                                ? "bg-[#9A3412] text-white"
                                : "bg-[#991B1B] text-white";
                          return (
                            <button
                              key={opt}
                              type="button"
                              disabled={isBusy || !activeClass}
                              onClick={async () => {
                                if (!activeClass || active) return;
                                setBusyKey(stu.id);
                                try {
                                  await onSetStatus({
                                    student: stu,
                                    cls: activeClass,
                                    dateDMY,
                                    status: opt,
                                  });
                                } finally {
                                  setBusyKey(null);
                                }
                              }}
                              className={`h-7 px-2.5 rounded-md text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                                active
                                  ? activeBg
                                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function TeacherReadOnlyClasses({
  classes,
  students,
  attendance,
  timeZone,
  timeFormat,
  onSelectClassForScan,
}: {
  classes: ClassSession[];
  students: Student[];
  attendance: AttendanceRecord[];
  timeZone: string;
  timeFormat: TimeFormat;
  onSelectClassForScan: (classId: string) => void;
}) {
  const todayDMY = isoToDMY(formatDateISO(new Date(), timeZone));

  return (
    <div className="space-y-6 animate-view-enter">
      <div>
        <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
          My classes
        </h2>
        <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
          Assigned periods and cutoff schedules (managed by administration)
        </p>
      </div>

      {classes.length === 0 ? (
        <div className="p-8 rounded-xl surface-card text-center text-[13px] text-[var(--text-muted)]">
          No classes assigned to your account yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {classes.map((cls) => {
            const enrolled = students.filter((s) => s.classIds?.includes(cls.id)).length;
            const present = attendance.filter(
              (a) =>
                a.classId === cls.id &&
                a.attendanceDate === todayDMY &&
                a.status === "Present"
            ).length;
            const late = attendance.filter(
              (a) =>
                a.classId === cls.id &&
                a.attendanceDate === todayDMY &&
                a.status === "Late"
            ).length;
            const absent = Math.max(0, enrolled - present - late);
            const win = evaluateClassWindow(cls.entryTime, cls.closingTime, timeZone);

            return (
              <article
                key={cls.id}
                className="p-5 rounded-xl surface-card flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
                        {cls.name}
                      </h3>
                      <p className="mt-0.5 text-[12px] text-[var(--text-muted)] font-mono">
                        {[cls.code, cls.section ? `Sec ${cls.section}` : "", cls.room]
                          .filter(Boolean)
                          .join(" · ") || "General"}
                      </p>
                    </div>
                    <span
                      className="px-2 py-0.5 rounded-md text-[12px] font-medium"
                      style={{
                        color:
                          win.status === "Present"
                            ? "var(--status-present)"
                            : "var(--status-late)",
                        backgroundColor:
                          win.status === "Present"
                            ? "var(--status-present-bg)"
                            : "var(--status-late-bg)",
                      }}
                    >
                      {win.phase === "early"
                        ? "Upcoming"
                        : win.phase === "open"
                          ? "Open"
                          : "Late"}
                    </span>
                  </div>

                  <div className="p-3 rounded-lg surface-raised flex items-center justify-between text-[12px]">
                    <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                      <span>Entry → Cutoff</span>
                    </span>
                    <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
                      {formatDisplayTime(cls.entryTime, timeFormat, false)} →{" "}
                      {formatDisplayTime(cls.closingTime, timeFormat, false)}
                    </span>
                  </div>

                  <div className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                    Today: {present} present · {late} late · {absent} absent ({enrolled} enrolled)
                  </div>
                </div>

                <div className="pt-3 hairline-t">
                  <button
                    type="button"
                    onClick={() => onSelectClassForScan(cls.id)}
                    className="h-8 px-3 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Scan class</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function TeacherReadOnlyStudents({
  students,
  classes,
  faceSamples,
}: {
  students: Student[];
  classes: ClassSession[];
  faceSamples: FaceSample[];
}) {
  const [search, setSearch] = useState("");
  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const sampleCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of faceSamples) {
      map.set(s.studentId, (map.get(s.studentId) ?? 0) + 1);
    }
    return map;
  }, [faceSamples]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.registration.toLowerCase().includes(q) ||
        s.roll.toLowerCase().includes(q)
    );
  }, [students, search]);

  return (
    <div className="space-y-6 animate-view-enter">
      <div>
        <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
          Class students
        </h2>
        <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
          Read-only roster of students enrolled in your classes
        </p>
      </div>

      <section className="rounded-xl surface-card overflow-hidden">
        <div className="p-4 hairline-b">
          <div className="relative max-w-sm">
            <Search
              className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.5}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student, roll, or registration"
              className="w-full h-9 pl-9 pr-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="py-12 text-center text-[13px] text-[var(--text-muted)]">
            No students found in your classes.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="hairline-b text-[12px] text-[var(--text-muted)] bg-[var(--bg-sidebar)]/50">
                  <th className="py-3 px-4 font-medium">Student</th>
                  <th className="py-3 px-4 font-medium">Roll / Reg</th>
                  <th className="py-3 px-4 font-medium">Classes</th>
                  <th className="py-3 px-4 font-medium">Face ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-[13px]">
                {filtered.map((stu) => {
                  const count = sampleCount.get(stu.id) ?? 0;
                  const clsNames = (stu.classIds ?? [])
                    .map((id) => classMap.get(id)?.name)
                    .filter(Boolean);
                  return (
                    <tr key={stu.id} className="hover:bg-[var(--bg-raised)]/40">
                      <td className="py-3 px-4 font-medium text-[var(--text-primary)]">
                        {stu.name}
                      </td>
                      <td className="py-3 px-4 font-mono text-[12px] tabular-nums">
                        <div>Roll {stu.roll}</div>
                        <div className="text-[var(--text-muted)]">{stu.registration}</div>
                      </td>
                      <td className="py-3 px-4 text-[12px] text-[var(--text-secondary)]">
                        {clsNames.length > 0 ? clsNames.join(", ") : "—"}
                      </td>
                      <td className="py-3 px-4 text-[12px]">
                        <span
                          className="px-2 py-0.5 rounded-md font-medium tabular-nums"
                          style={{
                            color: count > 0 ? "var(--status-present)" : "var(--text-muted)",
                            backgroundColor:
                              count > 0 ? "var(--status-present-bg)" : "var(--bg-raised)",
                          }}
                        >
                          {count > 0 ? `${count} samples` : "Pending"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
