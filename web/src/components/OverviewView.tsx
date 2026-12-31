"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowRight,
  Camera,
  Database,
  Download,
  UserPlus,
} from "lucide-react";
import type {
  AppTab,
  AttendanceRecord,
  ClassSession,
  FaceSample,
  Student,
  TimeFormat,
} from "@/types/attendance";
import {
  dmyToShortLabel,
  formatDateDMY,
  formatDisplayTime,
  formatEntryDelta,
  getInitials,
  getLastNDatesDMY,
  getTimeZoneShortLabel,
} from "@/lib/date";
import { exportAttendanceCsv } from "@/lib/csv";

interface OverviewViewProps {
  classes: ClassSession[];
  students: Student[];
  faceSamples: FaceSample[];
  attendance: AttendanceRecord[];
  activeClassId: string;
  fallbackEntryTime: string;
  fallbackClosingTime: string;
  timeZone: string;
  timeFormat: TimeFormat;
  onNavigate: (tab: AppTab) => void;
  onSelectClassForScan: (classId: string) => void;
  onLoadSample?: () => Promise<void>;
  onClearSample?: () => Promise<void>;
  isBusy?: boolean;
}

export function OverviewView({
  classes,
  students,
  faceSamples,
  attendance,
  activeClassId,
  fallbackEntryTime,
  fallbackClosingTime,
  timeZone,
  timeFormat,
  onNavigate,
  onSelectClassForScan,
  onLoadSample,
  onClearSample,
  isBusy,
}: OverviewViewProps) {
  const [mounted, setMounted] = useState(false);
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>("all");

  useEffect(() => {
    setMounted(true);
  }, []);

  const todayDMY = formatDateDMY(new Date(), timeZone);
  const tzShort = getTimeZoneShortLabel(timeZone);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassFilter) ?? null,
    [classes, selectedClassFilter]
  );

  const effectiveClassFilter = selectedClass ? selectedClass.id : "all";

  const scopedStudents = useMemo(() => {
    if (effectiveClassFilter === "all") return students;
    return students.filter(
      (s) => Array.isArray(s.classIds) && s.classIds.includes(effectiveClassFilter)
    );
  }, [students, effectiveClassFilter]);

  const scopedAttendance = useMemo(() => {
    if (effectiveClassFilter === "all") return attendance;
    return attendance.filter((a) => a.classId === effectiveClassFilter);
  }, [attendance, effectiveClassFilter]);

  const stats = useMemo(() => {
    const enrolledIds = new Set(faceSamples.map((s) => s.studentId));
    const enrolledScoped = scopedStudents.filter((s) => enrolledIds.has(s.id)).length;
    const todayPresentStudents = new Set<string>();
    const todayLateStudents = new Set<string>();
    let presentEntries = 0;
    let lateEntries = 0;

    for (const rec of scopedAttendance) {
      if (rec.attendanceDate !== todayDMY) continue;
      if (rec.status === "Present") {
        presentEntries += 1;
        todayPresentStudents.add(rec.studentName);
      } else {
        lateEntries += 1;
        todayLateStudents.add(rec.studentName);
      }
    }

    const total = scopedStudents.length;
    const presentToday =
      effectiveClassFilter === "all" ? todayPresentStudents.size : presentEntries;
    const lateToday =
      effectiveClassFilter === "all"
        ? Array.from(todayLateStudents).filter((n) => !todayPresentStudents.has(n)).length
        : lateEntries;
    const absentToday = Math.max(0, total - (presentToday + lateToday));
    const attendanceRate =
      total > 0 ? Math.round(((presentToday + lateToday) / total) * 100) : 0;

    return {
      total,
      presentToday,
      lateToday,
      absentToday,
      attendanceRate,
      enrolledCount: enrolledScoped,
      hasSample:
        students.some((s) => s.isSample) || classes.some((c) => c.isSample),
    };
  }, [
    faceSamples,
    scopedStudents,
    scopedAttendance,
    effectiveClassFilter,
    students,
    classes,
    todayDMY,
  ]);

  const weeklyData = useMemo(() => {
    const dates = getLastNDatesDMY(7, timeZone);
    const map = new Map<string, { present: Set<string>; late: Set<string> }>();
    for (const d of dates) {
      map.set(d, { present: new Set(), late: new Set() });
    }
    for (const rec of scopedAttendance) {
      const bucket = map.get(rec.attendanceDate);
      if (!bucket) continue;
      if (rec.status === "Present") {
        bucket.present.add(rec.studentName);
        bucket.late.delete(rec.studentName);
      } else if (!bucket.present.has(rec.studentName)) {
        bucket.late.add(rec.studentName);
      }
    }
    return dates.map((d) => {
      const bucket = map.get(d)!;
      const p = bucket.present.size;
      const l = bucket.late.size;
      const absent = Math.max(0, stats.total - (p + l));
      return {
        date: dmyToShortLabel(d),
        Present: p,
        Late: l,
        Absent: absent,
      };
    });
  }, [scopedAttendance, stats.total, timeZone]);

  const classBreakdown = useMemo(() => {
    return classes.map((cls) => {
      const enrolled = students.filter((s) => s.classIds?.includes(cls.id)).length;
      let present = 0;
      let late = 0;
      for (const rec of attendance) {
        if (rec.attendanceDate === todayDMY && rec.classId === cls.id) {
          if (rec.status === "Present") present += 1;
          else late += 1;
        }
      }
      const absent = Math.max(0, enrolled - (present + late));
      const rate = enrolled > 0 ? Math.round(((present + late) / enrolled) * 100) : 0;
      return { cls, enrolled, present, late, absent, rate };
    });
  }, [classes, students, attendance, todayDMY]);

  const recentLogs = scopedAttendance.slice(0, 6);
  const displayEntry = formatDisplayTime(
    selectedClass?.entryTime ?? fallbackEntryTime,
    timeFormat,
    false
  );
  const displayClosing = formatDisplayTime(
    selectedClass?.closingTime ?? fallbackClosingTime,
    timeFormat,
    false
  );

  return (
    <div className="space-y-6 animate-view-enter">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
            Attendance overview
          </h2>
          <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
            Summary for <span className="font-mono text-[13px]">{todayDMY}</span>
            {" · "}
            {selectedClass
              ? `${selectedClass.name} (${displayEntry} → ${displayClosing} ${tzShort})`
              : `Default window ${displayEntry} → ${displayClosing} ${tzShort}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {scopedAttendance.length > 0 ? (
            <button
              type="button"
              onClick={() =>
                exportAttendanceCsv(scopedAttendance, {
                  timeFormat,
                  timeZoneLabel: tzShort,
                })
              }
              className="h-9 px-3.5 rounded-lg surface-card hover:bg-[var(--bg-raised)] text-[13px] font-medium text-[var(--text-primary)] inline-flex items-center gap-2 transition-colors duration-150 ease-ui cursor-pointer"
            >
              <Download className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
              <span>Export CSV</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => {
              if (selectedClass) onSelectClassForScan(selectedClass.id);
              else if (activeClassId) onSelectClassForScan(activeClassId);
              else onNavigate("recognize");
            }}
            className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center gap-2 transition-colors duration-150 ease-ui active:scale-[0.98] cursor-pointer"
          >
            <Camera className="w-4 h-4" strokeWidth={1.5} />
            <span>Take attendance</span>
          </button>
        </div>
      </div>

      {/* Empty-state banner with single primary hierarchy */}
      {students.length === 0 ? (
        <div className="p-4 rounded-xl surface-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Database
              className="w-4 h-4 mt-0.5 text-[var(--accent-ink)] shrink-0"
              strokeWidth={1.5}
            />
            <div>
              <div className="text-[14px] font-medium text-[var(--text-primary)]">
                No students registered yet
              </div>
              <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                Add classes and students to capture face datasets and start tracking daily attendance
              </p>
            </div>
          </div>
          {onLoadSample ? (
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onLoadSample()}
                className="text-[13px] font-medium text-[var(--accent-ink)] hover:underline cursor-pointer disabled:opacity-50"
              >
                Load sample cohort
              </button>
              <button
                type="button"
                onClick={() => onNavigate("students")}
                className="h-9 px-3.5 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[13px] font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Register student
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate("students")}
              className="h-9 px-3.5 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[13px] font-medium text-[var(--text-primary)] cursor-pointer shrink-0"
            >
              Register student
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Class-wise filter chips */}
          {classes.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedClassFilter("all")}
                className={`px-3 h-8 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                  selectedClassFilter === "all"
                    ? "bg-[var(--accent)] text-white"
                    : "surface-card text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-raised)]"
                }`}
              >
                All classes
              </button>
              {classes.map((cls) => (
                <button
                  key={cls.id}
                  type="button"
                  onClick={() => setSelectedClassFilter(cls.id)}
                  className={`px-3 h-8 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                    selectedClassFilter === cls.id
                      ? "bg-[var(--accent)] text-white"
                      : "surface-card text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-raised)]"
                  }`}
                >
                  {cls.name}
                  {cls.section ? ` (${cls.section})` : ""}
                </button>
              ))}
            </div>
          ) : <div />}

          {stats.hasSample && onClearSample ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onClearSample()}
              className="text-[12px] font-medium text-[var(--accent-ink)] hover:underline cursor-pointer disabled:opacity-50"
            >
              Remove sample data
            </button>
          ) : null}
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl surface-card flex flex-col justify-between gap-3">
          <div className="text-[13px] text-[var(--text-secondary)]">Total students</div>
          <div className="text-[32px] leading-none font-medium tabular-nums text-[var(--text-primary)]">
            {stats.total}
          </div>
          <div className="text-[12px] text-[var(--text-muted)] tabular-nums">
            {stats.enrolledCount} with face dataset
          </div>
        </div>

        <div className="p-5 rounded-xl surface-card flex flex-col justify-between gap-3">
          <div className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: "var(--chart-present)" }} />
            <span>Present today</span>
          </div>
          <div className="text-[32px] leading-none font-medium tabular-nums text-[var(--text-primary)]">
            {stats.presentToday}
          </div>
          <div className="text-[12px] text-[var(--text-muted)] tabular-nums">
            {stats.total > 0
              ? `${Math.round((stats.presentToday / stats.total) * 100)}% on time vs cutoff`
              : "Awaiting check-ins"}
          </div>
        </div>

        <div className="p-5 rounded-xl surface-card flex flex-col justify-between gap-3">
          <div className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: "var(--status-absent)" }} />
            <span>Absent today</span>
          </div>
          <div className="text-[32px] leading-none font-medium tabular-nums text-[var(--text-primary)]">
            {stats.absentToday}
          </div>
          <div className="text-[12px] text-[var(--text-muted)] tabular-nums">
            {stats.total > 0
              ? `${stats.attendanceRate}% attendance rate`
              : "No roster loaded"}
          </div>
        </div>

        <div className="p-5 rounded-xl surface-card flex flex-col justify-between gap-3">
          <div className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: "var(--chart-late)" }} />
            <span>Late today</span>
          </div>
          <div className="text-[32px] leading-none font-medium tabular-nums text-[var(--text-primary)]">
            {stats.lateToday}
          </div>
          <div className="text-[12px] text-[var(--text-muted)] tabular-nums">
            Marked after <span className="font-mono">{displayClosing}</span>
          </div>
        </div>
      </div>

      {/* Main asymmetric row: 7-day chart + Recent check-ins */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-8 p-5 rounded-xl surface-card flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
            <div>
              <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
                7-day attendance breakdown
              </h3>
              <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                {selectedClass
                  ? `${selectedClass.name} daily counts`
                  : "Unique student check-ins across classes per day"}
              </p>
            </div>
            <div className="flex items-center gap-4 text-[12px] text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: "var(--chart-present)" }} />
                Present
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: "var(--chart-late)" }} />
                Late
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: "var(--chart-absent)" }} />
                Absent
              </span>
            </div>
          </div>

          <div className="h-[296px] w-full">
            {stats.total === 0 ? (
              <div className="h-full rounded-lg border border-dashed border-[var(--border-hairline)] flex flex-col items-center justify-center text-center px-6">
                <div className="text-[14px] font-medium text-[var(--text-primary)]">
                  No attendance history yet
                </div>
                <p className="mt-1 text-[13px] text-[var(--text-muted)] max-w-sm">
                  Daily attendance bars populate automatically as students check in
                </p>
              </div>
            ) : !mounted ? (
              <div className="h-full rounded-lg bg-[var(--bg-raised)]/40" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={weeklyData}
                  margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                  barCategoryGap="26%"
                >
                  <CartesianGrid
                    vertical={false}
                    stroke="rgba(120, 113, 108, 0.16)"
                    strokeDasharray="3 3"
                  />
                  <XAxis
                    dataKey="date"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "var(--text-muted)", fontSize: 12, fontFamily: "var(--font-mono)" }}
                    dy={8}
                  />
                  <YAxis
                    allowDecimals={false}
                    domain={[0, Math.max(1, stats.total)]}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "var(--text-muted)", fontSize: 12, fontFamily: "var(--font-mono)" }}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(120, 113, 108, 0.08)" }}
                    contentStyle={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-hairline)",
                      borderRadius: "10px",
                      fontSize: "12px",
                      color: "var(--text-primary)",
                      boxShadow: "0 8px 24px rgba(28, 25, 23, 0.14)",
                    }}
                    labelStyle={{
                      color: "var(--text-secondary)",
                      fontFamily: "var(--font-mono)",
                      marginBottom: "4px",
                    }}
                  />
                  <Bar
                    dataKey="Present"
                    stackId="a"
                    fill="var(--chart-present)"
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="Late"
                    stackId="a"
                    fill="var(--chart-late)"
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="Absent"
                    stackId="a"
                    fill="var(--chart-absent)"
                    isAnimationActive={false}
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="lg:col-span-4 p-5 rounded-xl surface-card flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
              Recent check-ins
            </h3>
            <button
              type="button"
              onClick={() => onNavigate("attendance")}
              className="text-[12px] font-medium text-[var(--accent-ink)] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>

          {recentLogs.length === 0 ? (
            <div className="flex-1 flex flex-col justify-center divide-y divide-[var(--border-hairline)]">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-[var(--bg-raised)]" />
                    <div className="space-y-1.5">
                      <div className="h-2.5 w-24 rounded bg-[var(--bg-raised)]" />
                      <div className="h-2 w-16 rounded bg-[var(--bg-raised)]/70" />
                    </div>
                  </div>
                  <div className="h-4 w-12 rounded bg-[var(--bg-raised)]/60" />
                </div>
              ))}
              <p className="pt-3 text-[12px] text-[var(--text-muted)] text-center">
                Entries appear here with exact entry time
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-hairline)]">
              {recentLogs.map((rec) => {
                const isPresent = rec.status === "Present";
                return (
                  <li
                    key={rec.id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg surface-raised flex items-center justify-center text-[12px] font-medium text-[var(--text-secondary)] shrink-0">
                        {getInitials(rec.studentName)}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                          {rec.studentName}
                        </div>
                        <div className="text-[12px] text-[var(--text-muted)] truncate">
                          <span className="font-mono tabular-nums">
                            {formatDisplayTime(rec.attendanceTime, timeFormat, true)}
                          </span>
                          {" · "}
                          <span>{rec.className}</span>
                          {typeof rec.deltaMinutes === "number" ? (
                            <span className="font-mono tabular-nums">
                              {" · "}
                              {formatEntryDelta(rec.deltaMinutes)}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <span
                      className="px-2 py-0.5 rounded-md text-[12px] font-medium shrink-0"
                      style={{
                        color: isPresent ? "var(--status-present)" : "var(--status-late)",
                        backgroundColor: isPresent
                          ? "var(--status-present-bg)"
                          : "var(--status-late-bg)",
                      }}
                    >
                      {rec.status}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Class-wise breakdown table */}
      {classes.length > 0 ? (
        <section className="rounded-xl surface-card overflow-hidden">
          <div className="px-5 py-4 hairline-b flex items-center justify-between gap-3">
            <div>
              <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
                Class-wise attendance today
              </h3>
              <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                Entry schedules and live turnout across active periods
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("classes")}
              className="text-[12px] font-medium text-[var(--accent-ink)] hover:underline cursor-pointer"
            >
              Manage classes
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="hairline-b text-[12px] text-[var(--text-muted)] bg-[var(--bg-sidebar)]/50">
                  <th className="py-3 px-5 font-medium">Class</th>
                  <th className="py-3 px-4 font-medium">Entry → Cutoff</th>
                  <th className="py-3 px-4 font-medium">Present</th>
                  <th className="py-3 px-4 font-medium">Late</th>
                  <th className="py-3 px-4 font-medium">Absent</th>
                  <th className="py-3 px-4 font-medium">Turnout</th>
                  <th className="py-3 px-5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-[13px] tabular-nums">
                {classBreakdown.map(({ cls, enrolled, present, late, absent, rate }) => (
                  <tr key={cls.id} className="hover:bg-[var(--bg-raised)]/40 transition-colors">
                    <td className="py-3 px-5">
                      <div className="font-medium text-[var(--text-primary)]">
                        {cls.name}
                      </div>
                      <div className="text-[12px] text-[var(--text-muted)] font-mono">
                        {[cls.code, cls.section ? `Sec ${cls.section}` : "", cls.room]
                          .filter(Boolean)
                          .join(" · ") || "General"}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-secondary)]">
                      {formatDisplayTime(cls.entryTime, timeFormat, false)} → {formatDisplayTime(cls.closingTime, timeFormat, false)}
                    </td>
                    <td className="py-3 px-4 font-mono text-[12px]" style={{ color: "var(--status-present)" }}>
                      {present}
                    </td>
                    <td className="py-3 px-4 font-mono text-[12px]" style={{ color: "var(--status-late)" }}>
                      {late}
                    </td>
                    <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-muted)]">
                      {absent}
                    </td>
                    <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-primary)]">
                      {rate}% ({present + late}/{enrolled})
                    </td>
                    <td className="py-3 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectClassForScan(cls.id)}
                        className="h-8 px-3 rounded-lg surface-raised hover:bg-[var(--accent)] hover:text-white text-[12px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>Scan</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Workflow actions */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigate("classes")}
          className="p-5 rounded-xl surface-card hover:bg-[var(--bg-raised)] text-left transition-colors duration-150 ease-ui cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-[12px] text-[var(--text-muted)]">01</span>
            <UserPlus
              className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent-ink)] transition-colors"
              strokeWidth={1.5}
            />
          </div>
          <div className="mt-3 text-[15px] font-medium text-[var(--text-primary)]">
            Set classes & entry times
          </div>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)] leading-relaxed">
            Configure each lecture&apos;s entry time, late cutoff, and enrolled student list
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("recognize")}
          className="p-5 rounded-xl surface-card hover:bg-[var(--bg-raised)] text-left transition-colors duration-150 ease-ui cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-[12px] text-[var(--text-muted)]">02</span>
            <Camera
              className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent-ink)] transition-colors"
              strokeWidth={1.5}
            />
          </div>
          <div className="mt-3 text-[15px] font-medium text-[var(--text-primary)]">
            Run projector recognition
          </div>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)] leading-relaxed">
            Switch to fullscreen classroom mode with PIN lock, audio confirmation, and fast live detection
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("attendance")}
          className="p-5 rounded-xl surface-card hover:bg-[var(--bg-raised)] text-left transition-colors duration-150 ease-ui cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-[12px] text-[var(--text-muted)]">03</span>
            <Download
              className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent-ink)] transition-colors"
              strokeWidth={1.5}
            />
          </div>
          <div className="mt-3 text-[15px] font-medium text-[var(--text-primary)]">
            Export class-wise CSV
          </div>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)] leading-relaxed">
            Download Student Name, Class, Date, Entry Time, Class Window, Delta, and Status
          </p>
        </button>
      </section>
    </div>
  );
}
