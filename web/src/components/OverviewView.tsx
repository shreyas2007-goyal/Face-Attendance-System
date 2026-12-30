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
  FaceSample,
  Student,
} from "@/types/attendance";
import { dmyToShortLabel, formatDateDMY, getInitials, getLastNDatesDMY } from "@/lib/date";
import { exportAttendanceCsv } from "@/lib/csv";

interface OverviewViewProps {
  students: Student[];
  faceSamples: FaceSample[];
  attendance: AttendanceRecord[];
  closingTime: string;
  onNavigate: (tab: AppTab) => void;
  onLoadSample: () => Promise<void>;
  onClearSample: () => Promise<void>;
  isBusy: boolean;
}

export function OverviewView({
  students,
  faceSamples,
  attendance,
  closingTime,
  onNavigate,
  onLoadSample,
  onClearSample,
  isBusy,
}: OverviewViewProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  const todayDMY = formatDateDMY();

  const stats = useMemo(() => {
    const enrolledIds = new Set(faceSamples.map((s) => s.studentId));
    let presentToday = 0;
    let lateToday = 0;
    const todayRecords: AttendanceRecord[] = [];

    for (const rec of attendance) {
      if (rec.attendanceDate === todayDMY) {
        todayRecords.push(rec);
        if (rec.status === "Present") presentToday += 1;
        else if (rec.status === "Late") lateToday += 1;
      }
    }

    const total = students.length;
    const absentToday = Math.max(0, total - (presentToday + lateToday));
    const attendanceRate =
      total > 0 ? Math.round(((presentToday + lateToday) / total) * 100) : 0;

    return {
      total,
      presentToday,
      lateToday,
      absentToday,
      attendanceRate,
      enrolledCount: enrolledIds.size,
      todayRecords,
      hasSample: students.some((s) => s.isSample),
    };
  }, [students, faceSamples, attendance, todayDMY]);

  const weeklyData = useMemo(() => {
    const dates = getLastNDatesDMY(7);
    const map = new Map<string, { present: number; late: number }>();
    for (const d of dates) {
      map.set(d, { present: 0, late: 0 });
    }
    for (const rec of attendance) {
      const bucket = map.get(rec.attendanceDate);
      if (!bucket) continue;
      if (rec.status === "Present") bucket.present += 1;
      else bucket.late += 1;
    }
    return dates.map((d) => {
      const bucket = map.get(d)!;
      const marked = bucket.present + bucket.late;
      const absent = Math.max(0, stats.total - marked);
      return {
        date: dmyToShortLabel(d),
        rawDate: d,
        Present: bucket.present,
        Late: bucket.late,
        Absent: absent,
      };
    });
  }, [attendance, stats.total]);

  const recentLogs = attendance.slice(0, 6);

  return (
    <div className="space-y-6 animate-view-enter">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
            Attendance overview
          </h2>
          <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
            Daily summary for <span className="font-mono text-[13px]">{todayDMY}</span> with closing cutoff at{" "}
            <span className="font-mono text-[13px]">{closingTime}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {attendance.length > 0 ? (
            <button
              type="button"
              onClick={() => exportAttendanceCsv(attendance)}
              className="h-9 px-3.5 rounded-lg surface-card hover:bg-[var(--bg-raised)] text-[13px] font-medium text-[var(--text-primary)] inline-flex items-center gap-2 transition-colors duration-150 ease-ui cursor-pointer"
            >
              <Download className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
              <span>Export CSV</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => onNavigate("recognize")}
            className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center gap-2 transition-colors duration-150 ease-ui active:scale-[0.98] cursor-pointer"
          >
            <Camera className="w-4 h-4" strokeWidth={1.5} />
            <span>Take attendance</span>
          </button>
        </div>
      </div>

      {/* Optional sample banner */}
      {stats.total === 0 ? (
        <div className="p-4 rounded-xl surface-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Database className="w-4 h-4 mt-0.5 text-[var(--accent)] shrink-0" strokeWidth={1.5} />
            <div>
              <div className="text-[14px] font-medium text-[var(--text-primary)]">
                No students registered yet
              </div>
              <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                Add students and enroll their faces via webcam or photo upload, or load a clearly tagged sample cohort to preview charts and exports.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onLoadSample()}
              className="h-9 px-3.5 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[13px] font-medium text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-50"
            >
              Load sample cohort
            </button>
            <button
              type="button"
              onClick={() => onNavigate("students")}
              className="h-9 px-3.5 rounded-lg bg-[var(--text-primary)] text-[var(--bg-canvas)] text-[13px] font-medium transition-opacity hover:opacity-90 cursor-pointer"
            >
              Register student
            </button>
          </div>
        </div>
      ) : stats.hasSample ? (
        <div className="px-4 py-2.5 rounded-xl surface-card flex flex-wrap items-center justify-between gap-3 text-[13px]">
          <span className="text-[var(--text-secondary)]">
            Showing sample cohort records for preview. Sample entries do not contain biometric face embeddings.
          </span>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onClearSample()}
            className="text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer disabled:opacity-50"
          >
            Remove sample data
          </button>
        </div>
      ) : null}

      {/* KPI Row — clean numbers only, no decorative sparklines */}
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
            <span className="w-2 h-2 rounded-full bg-[#10B981]" />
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
            <span className="w-2 h-2 rounded-full bg-[#EF4444]" />
            <span>Absent today</span>
          </div>
          <div className="text-[32px] leading-none font-medium tabular-nums text-[var(--text-primary)]">
            {stats.absentToday}
          </div>
          <div className="text-[12px] text-[var(--text-muted)] tabular-nums">
            {stats.total > 0
              ? `${stats.attendanceRate}% total attendance rate`
              : "No roster loaded"}
          </div>
        </div>

        <div className="p-5 rounded-xl surface-card flex flex-col justify-between gap-3">
          <div className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
            <span className="w-2 h-2 rounded-full bg-[#F59E0B]" />
            <span>Late today</span>
          </div>
          <div className="text-[32px] leading-none font-medium tabular-nums text-[var(--text-primary)]">
            {stats.lateToday}
          </div>
          <div className="text-[12px] text-[var(--text-muted)] tabular-nums">
            Marked after <span className="font-mono">{closingTime}</span>
          </div>
        </div>
      </div>

      {/* Main asymmetric row: 7-day chart (8 cols) + Recent activity (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-8 p-5 rounded-xl surface-card flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
            <div>
              <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
                7-day attendance breakdown
              </h3>
              <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                Present, late, and unmarked counts per day
              </p>
            </div>
            <div className="flex items-center gap-4 text-[12px] text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" />
                Present
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" />
                Late
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-slate-500/35" />
                Absent
              </span>
            </div>
          </div>

          <div className="h-[300px] w-full">
            {stats.total === 0 ? (
              <div className="h-full rounded-lg border border-dashed border-[var(--border-hairline)] flex flex-col items-center justify-center text-center px-6">
                <div className="text-[14px] font-medium text-[var(--text-primary)]">
                  No attendance history yet
                </div>
                <p className="mt-1 text-[13px] text-[var(--text-muted)] max-w-sm">
                  Daily bars populate automatically as faces are recognized or after loading the sample cohort.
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
                    stroke="rgba(148, 163, 184, 0.14)"
                    strokeDasharray="3 3"
                  />
                  <XAxis
                    dataKey="date"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#7C8AA0", fontSize: 12, fontFamily: "var(--font-mono)" }}
                    dy={8}
                  />
                  <YAxis
                    allowDecimals={false}
                    domain={[0, Math.max(1, stats.total)]}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#7C8AA0", fontSize: 12, fontFamily: "var(--font-mono)" }}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(148, 163, 184, 0.06)" }}
                    contentStyle={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-hairline)",
                      borderRadius: "10px",
                      fontSize: "12px",
                      color: "var(--text-primary)",
                      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.18)",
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
                    fill="#10B981"
                    isAnimationActive={false}
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="Late"
                    stackId="a"
                    fill="#F59E0B"
                    isAnimationActive={false}
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="Absent"
                    stackId="a"
                    fill="rgba(100, 116, 139, 0.30)"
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
              className="text-[12px] font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>

          {recentLogs.length === 0 ? (
            <div className="flex-1 min-h-[240px] rounded-lg border border-dashed border-[var(--border-hairline)] flex flex-col items-center justify-center text-center px-6">
              <p className="text-[13px] text-[var(--text-muted)]">
                Recognized attendance entries appear here in real time.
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
                      <div className="w-8 h-8 rounded-lg bg-[var(--bg-raised)] border border-[var(--border-hairline)] flex items-center justify-center text-[11px] font-medium text-[var(--text-secondary)] shrink-0">
                        {getInitials(rec.studentName)}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                          {rec.studentName}
                        </div>
                        <div className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                          {rec.attendanceDate} · {rec.attendanceTime}
                        </div>
                      </div>
                    </div>
                    <span
                      className="px-2 py-0.5 rounded-md text-[11px] font-medium shrink-0"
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

      {/* Workflow actions matching original Python pipeline */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigate("students")}
          className="p-5 rounded-xl surface-card hover:bg-[var(--bg-raised)] text-left transition-colors duration-150 ease-ui cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-[12px] text-[var(--text-muted)]">01</span>
            <UserPlus className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent)] transition-colors" strokeWidth={1.5} />
          </div>
          <div className="mt-3 text-[15px] font-medium text-[var(--text-primary)]">
            Register students & capture faces
          </div>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)] leading-relaxed">
            Save student details and capture multi-angle 224×224 face samples to build local 128-D embeddings.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("recognize")}
          className="p-5 rounded-xl surface-card hover:bg-[var(--bg-raised)] text-left transition-colors duration-150 ease-ui cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-[12px] text-[var(--text-muted)]">02</span>
            <Camera className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent)] transition-colors" strokeWidth={1.5} />
          </div>
          <div className="mt-3 text-[15px] font-medium text-[var(--text-primary)]">
            Run live face recognition
          </div>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)] leading-relaxed">
            Verify faces from webcam or uploaded photo. Matched faces log once per day as Present or Late.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("attendance")}
          className="p-5 rounded-xl surface-card hover:bg-[var(--bg-raised)] text-left transition-colors duration-150 ease-ui cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-[12px] text-[var(--text-muted)]">03</span>
            <Download className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent)] transition-colors" strokeWidth={1.5} />
          </div>
          <div className="mt-3 text-[15px] font-medium text-[var(--text-primary)]">
            Review logs & export CSV
          </div>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)] leading-relaxed">
            Filter records by date or status and export Student Name, Date, Time, Status CSV spreadsheets.
          </p>
        </button>
      </section>
    </div>
  );
}
