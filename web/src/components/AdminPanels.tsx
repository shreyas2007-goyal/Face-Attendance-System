"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  Camera,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type {
  AttendanceRecord,
  AuditLogEntry,
  ClassSession,
  FaceSample,
  SafeUser,
  Student,
  TimeFormat,
} from "@/types/attendance";
import { formatDisplayTime, formatEntryDelta, getInitials } from "@/lib/date";

interface AdminTeachersPanelProps {
  teachers: SafeUser[];
  classes: ClassSession[];
  timeFormat: TimeFormat;
  onCreateTeacher: (input: {
    username: string;
    password: string;
    displayName: string;
    department: string;
    defaultEntryTime: string;
    defaultClosingTime: string;
  }) => Promise<void>;
  onUpdateTeacher: (input: {
    id: string;
    displayName: string;
    department: string;
    defaultEntryTime: string;
    defaultClosingTime: string;
    newPassword?: string;
  }) => Promise<void>;
  onDeleteTeacher: (id: string) => Promise<void>;
  onToast: (message: string, kind: "success" | "error" | "info") => void;
}

const EMPTY_TEACHER = {
  username: "",
  password: "",
  displayName: "",
  department: "",
  defaultEntryTime: "09:00",
  defaultClosingTime: "09:15",
};

export function AdminTeachersPanel({
  teachers,
  classes,
  timeFormat,
  onCreateTeacher,
  onUpdateTeacher,
  onDeleteTeacher,
  onToast,
}: AdminTeachersPanelProps) {
  const [form, setForm] = useState(EMPTY_TEACHER);
  const [editing, setEditing] = useState<SafeUser | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const classCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const cls of classes) {
      map.set(cls.teacherId, (map.get(cls.teacherId) ?? 0) + 1);
    }
    return map;
  }, [classes]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      if (editing) {
        await onUpdateTeacher({
          id: editing.id,
          displayName: form.displayName,
          department: form.department,
          defaultEntryTime: form.defaultEntryTime,
          defaultClosingTime: form.defaultClosingTime,
          newPassword: form.password || undefined,
        });
        onToast(`Updated ${form.displayName}`, "success");
        setEditing(null);
      } else {
        await onCreateTeacher(form);
        onToast(`Created teacher account @${form.username.trim().toLowerCase()}`, "success");
      }
      setForm(EMPTY_TEACHER);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save teacher");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 animate-view-enter">
      <div>
        <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
          Teachers & cutoff schedules
        </h2>
        <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
          Create separate teacher login credentials and assign individual default entry and cutoff times
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-4 p-5 rounded-xl surface-card">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
              {editing ? "Edit teacher" : "Add teacher account"}
            </h3>
            {editing ? (
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setForm(EMPTY_TEACHER);
                  setError(null);
                }}
                className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Cancel</span>
              </button>
            ) : null}
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label
                htmlFor="t-name"
                className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
              >
                Teacher full name *
              </label>
              <input
                id="t-name"
                type="text"
                required
                value={form.displayName}
                onChange={(e) => setForm((f) => ({ ...f, displayName: e.target.value }))}
                placeholder="Prof. Kavita Rao"
                className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="t-user"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Username *
                </label>
                <input
                  id="t-user"
                  type="text"
                  required
                  disabled={Boolean(editing)}
                  value={form.username}
                  onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
                  placeholder="teacher3"
                  className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[12px] text-[var(--text-primary)] disabled:opacity-60 outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="t-dept"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Department
                </label>
                <input
                  id="t-dept"
                  type="text"
                  value={form.department}
                  onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))}
                  placeholder="Computer Science"
                  className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="t-pass"
                className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
              >
                {editing ? "Reset password (optional)" : "Password (6+ chars) *"}
              </label>
              <input
                id="t-pass"
                type="password"
                required={!editing}
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                placeholder={editing ? "Leave blank to keep current" : "Minimum 6 characters"}
                className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="t-entry"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Default entry time
                </label>
                <input
                  id="t-entry"
                  type="time"
                  value={form.defaultEntryTime}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, defaultEntryTime: e.target.value }))
                  }
                  className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[13px] text-[var(--text-primary)] tabular-nums outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="t-cutoff"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Default cutoff time
                </label>
                <input
                  id="t-cutoff"
                  type="time"
                  value={form.defaultClosingTime}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, defaultClosingTime: e.target.value }))
                  }
                  className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[13px] text-[var(--text-primary)] tabular-nums outline-none"
                />
              </div>
            </div>

            {error ? (
              <p className="text-[12px] text-[var(--status-absent)] bg-[var(--status-absent-bg)] px-3 py-2 rounded-lg">
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={saving}
              className="w-full h-9 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" strokeWidth={1.5} />
              <span>{editing ? "Update teacher" : "Create teacher"}</span>
            </button>
          </form>
        </section>

        <section className="lg:col-span-8 rounded-xl surface-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="hairline-b text-[12px] text-[var(--text-muted)] bg-[var(--bg-sidebar)]/50">
                  <th className="py-3 px-5 font-medium">Teacher</th>
                  <th className="py-3 px-4 font-medium">Username</th>
                  <th className="py-3 px-4 font-medium">Default window</th>
                  <th className="py-3 px-4 font-medium">Classes</th>
                  <th className="py-3 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-[13px]">
                {teachers.map((t) => (
                  <tr key={t.id} className="hover:bg-[var(--bg-raised)]/40 transition-colors">
                    <td className="py-3 px-5">
                      <div className="font-medium text-[var(--text-primary)]">
                        {t.displayName}
                      </div>
                      <div className="text-[12px] text-[var(--text-muted)]">
                        {t.department || "Faculty"}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-secondary)]">
                      @{t.username}
                    </td>
                    <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-primary)] tabular-nums">
                      {formatDisplayTime(t.defaultEntryTime || "09:00", timeFormat, false)} →{" "}
                      {formatDisplayTime(t.defaultClosingTime || "09:15", timeFormat, false)}
                    </td>
                    <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
                      {classCountMap.get(t.id) ?? 0}
                    </td>
                    <td className="py-3 px-5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(t);
                            setForm({
                              username: t.username,
                              password: "",
                              displayName: t.displayName,
                              department: t.department,
                              defaultEntryTime: t.defaultEntryTime || "09:00",
                              defaultClosingTime: t.defaultClosingTime || "09:15",
                            });
                            setError(null);
                          }}
                          className="h-8 w-8 rounded-lg hover:bg-[var(--bg-raised)] inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          aria-label={`Edit ${t.displayName}`}
                        >
                          <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>
                        {pendingDeleteId === t.id ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteTeacher(t.id);
                              setPendingDeleteId(null);
                              onToast(`Deleted ${t.displayName}`, "info");
                            }}
                            className="h-8 px-2.5 rounded-lg bg-[#DC2626] text-white text-[12px] font-medium cursor-pointer"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPendingDeleteId(t.id)}
                            className="h-8 w-8 rounded-lg hover:bg-[var(--status-absent-bg)] inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--status-absent)] cursor-pointer"
                            aria-label={`Delete ${t.displayName}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

interface AdminAuditPanelProps {
  logs: AuditLogEntry[];
  timeFormat: TimeFormat;
  tzShort: string;
}

export function AdminAuditPanel({ logs, timeFormat, tzShort }: AdminAuditPanelProps) {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | AuditLogEntry["actorRole"]>("all");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (roleFilter !== "all" && entry.actorRole !== roleFilter) return false;
      if (!q) return true;
      return (
        entry.actorName.toLowerCase().includes(q) ||
        (entry.targetName ?? "").toLowerCase().includes(q) ||
        entry.details.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q)
      );
    });
  }, [logs, search, roleFilter]);

  return (
    <div className="space-y-6 animate-view-enter">
      <div>
        <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
          Registration & activity audit log
        </h2>
        <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
          Inspect who registered each student, submitted details, face uploads, schedule edits, and logins
        </p>
      </div>

      <section className="rounded-xl surface-card overflow-hidden">
        <div className="p-4 hairline-b flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search
              className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.5}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search actor, student, or details"
              className="w-full h-9 pl-9 pr-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
            />
          </div>

          <div className="inline-flex p-1 rounded-xl surface-raised">
            {(["all", "admin", "teacher", "student"] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRoleFilter(r)}
                className={`px-3 py-1 text-[12px] rounded-lg capitalize transition-colors cursor-pointer ${
                  roleFilter === r
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="hairline-b text-[12px] text-[var(--text-muted)] bg-[var(--bg-sidebar)]/50">
                <th className="py-3 px-4 font-medium">When ({tzShort})</th>
                <th className="py-3 px-4 font-medium">Actor</th>
                <th className="py-3 px-4 font-medium">Action</th>
                <th className="py-3 px-4 font-medium">Submitted details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] text-[13px]">
              {filtered.map((entry) => (
                <tr key={entry.id} className="hover:bg-[var(--bg-raised)]/40">
                  <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-secondary)] whitespace-nowrap tabular-nums">
                    <div>{entry.date}</div>
                    <div className="text-[var(--text-muted)]">
                      {formatDisplayTime(entry.time, timeFormat, true)}
                    </div>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="font-medium text-[var(--text-primary)]">
                      {entry.actorName}
                    </div>
                    <div className="text-[12px] text-[var(--text-muted)] capitalize">
                      {entry.actorRole}
                    </div>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className="px-2 py-0.5 rounded-md surface-raised text-[12px] font-medium text-[var(--text-primary)]">
                      {entry.action.replace(/_/g, " ")}
                    </span>
                    {entry.targetName ? (
                      <div className="mt-1 text-[12px] text-[var(--text-secondary)]">
                        {entry.targetName}
                      </div>
                    ) : null}
                  </td>
                  <td className="py-3 px-4 text-[12px] text-[var(--text-secondary)] max-w-md">
                    {entry.details}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

interface AdminStudentDirectoryProps {
  students: Student[];
  classes: ClassSession[];
  faceSamples: FaceSample[];
  attendance: AttendanceRecord[];
  timeFormat: TimeFormat;
  onOpenEnroll: (student: Student) => void;
}

export function AdminStudentDirectory({
  students,
  classes,
  faceSamples,
  attendance,
  timeFormat,
  onOpenEnroll,
}: AdminStudentDirectoryProps) {
  const [inspectStudent, setInspectStudent] = useState<Student | null>(null);
  const [search, setSearch] = useState("");

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const sampleMap = useMemo(() => {
    const map = new Map<string, FaceSample[]>();
    for (const s of faceSamples) {
      const list = map.get(s.studentId);
      if (list) list.push(s);
      else map.set(s.studentId, [s]);
    }
    return map;
  }, [faceSamples]);

  const attMap = useMemo(() => {
    const map = new Map<string, AttendanceRecord[]>();
    for (const a of attendance) {
      const key = a.studentId || a.studentName;
      const list = map.get(key);
      if (list) list.push(a);
      else map.set(key, [a]);
    }
    return map;
  }, [attendance]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.registration.toLowerCase().includes(q) ||
        s.registeredByName.toLowerCase().includes(q) ||
        s.department.toLowerCase().includes(q)
    );
  }, [students, search]);

  const activeSamples = inspectStudent ? sampleMap.get(inspectStudent.id) ?? [] : [];
  const activeAtt = inspectStudent
    ? attMap.get(inspectStudent.id) ?? attMap.get(inspectStudent.name) ?? []
    : [];

  return (
    <div className="space-y-4">
      <div className="relative max-w-sm">
        <Search
          className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          strokeWidth={1.5}
        />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search student or registrar"
          className="w-full h-9 pl-9 pr-3 rounded-lg surface-card text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
        />
      </div>

      <section className="rounded-xl surface-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="hairline-b text-[12px] text-[var(--text-muted)] bg-[var(--bg-sidebar)]/50">
                <th className="py-3 px-4 font-medium">Student</th>
                <th className="py-3 px-4 font-medium">Reg / Roll</th>
                <th className="py-3 px-4 font-medium">Registered by</th>
                <th className="py-3 px-4 font-medium">Face ID</th>
                <th className="py-3 px-4 font-medium">Check-ins</th>
                <th className="py-3 px-4 font-medium text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] text-[13px]">
              {filtered.map((s) => {
                const samples = sampleMap.get(s.id) ?? [];
                const recs = attMap.get(s.id) ?? attMap.get(s.name) ?? [];
                return (
                  <tr key={s.id} className="hover:bg-[var(--bg-raised)]/40">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        {samples[0]?.thumbnail ? (
                          <img
                            src={samples[0].thumbnail}
                            alt={s.name}
                            className="w-8 h-8 rounded-lg object-cover border border-[var(--border-hairline)]"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-lg surface-raised flex items-center justify-center text-[12px] font-medium text-[var(--text-secondary)]">
                            {getInitials(s.name)}
                          </div>
                        )}
                        <div>
                          <div className="font-medium text-[var(--text-primary)]">{s.name}</div>
                          <div className="text-[12px] text-[var(--text-muted)]">
                            {[s.department, s.branch, s.section ? `Sec ${s.section}` : ""]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[12px] tabular-nums">
                      <div className="text-[var(--text-primary)]">{s.registration}</div>
                      <div className="text-[var(--text-muted)]">Roll {s.roll}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-[12px] text-[var(--text-primary)]">
                        {s.registeredByName}
                      </div>
                      <div className="text-[12px] text-[var(--text-muted)] capitalize">
                        {s.registeredByRole === "self" ? "Self-registered" : s.registeredByRole}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[12px] tabular-nums">
                      {samples.length > 0 ? (
                        <span style={{ color: "var(--status-present)" }}>
                          {samples.length} crops
                        </span>
                      ) : (
                        <span className="text-[var(--text-muted)]">Pending</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
                      {recs.length} logs
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setInspectStudent(s)}
                        className="h-8 px-3 rounded-lg surface-raised hover:bg-[var(--accent)] hover:text-white text-[12px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>Details</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {inspectStudent ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[90vh] rounded-2xl surface-card overflow-hidden flex flex-col shadow-xl">
            <div className="px-6 py-4 hairline-b flex items-center justify-between">
              <div>
                <h3 className="text-[16px] font-medium text-[var(--text-primary)]">
                  {inspectStudent.name}
                </h3>
                <p className="text-[12px] font-mono text-[var(--text-muted)]">
                  Registered by {inspectStudent.registeredByName} ({inspectStudent.registeredByRole})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectStudent(null)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-raised)] cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-[12px]">
                {[
                  ["Registration No", inspectStudent.registration],
                  ["Roll Number", inspectStudent.roll],
                  ["Department", inspectStudent.department || "—"],
                  ["Branch", inspectStudent.branch || "—"],
                  ["Section", inspectStudent.section || "—"],
                  ["Batch", inspectStudent.batch || "—"],
                ].map(([label, val]) => (
                  <div key={label} className="p-3 rounded-lg surface-raised">
                    <div className="text-[var(--text-muted)]">{label}</div>
                    <div className="mt-0.5 font-mono text-[var(--text-primary)] font-medium">
                      {val}
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <div className="text-[12px] font-medium text-[var(--text-secondary)] mb-2">
                  Enrolled classes
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(inspectStudent.classIds ?? []).length === 0 ? (
                    <span className="text-[12px] text-[var(--text-muted)]">Unassigned</span>
                  ) : (
                    inspectStudent.classIds.map((id) => {
                      const cls = classMap.get(id);
                      if (!cls) return null;
                      return (
                        <span
                          key={id}
                          className="px-2.5 py-1 rounded-md surface-raised text-[12px] text-[var(--text-primary)]"
                        >
                          {cls.name} · {cls.teacherName}
                        </span>
                      );
                    })
                  )}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                    Face dataset ({activeSamples.length} crops)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const s = inspectStudent;
                      setInspectStudent(null);
                      onOpenEnroll(s);
                    }}
                    className="text-[12px] font-medium text-[var(--accent-ink)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Capture / update face</span>
                  </button>
                </div>
                {activeSamples.length === 0 ? (
                  <div className="p-4 rounded-lg surface-raised text-[12px] text-[var(--text-muted)]">
                    No face dataset enrolled yet
                  </div>
                ) : (
                  <div className="grid grid-cols-5 sm:grid-cols-6 gap-2">
                    {activeSamples.slice(0, 20).map((smp) => (
                      <img
                        key={smp.id}
                        src={smp.thumbnail}
                        alt={smp.poseLabel}
                        className="aspect-square rounded-lg object-cover border border-[var(--border-hairline)]"
                      />
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="text-[12px] font-medium text-[var(--text-secondary)] mb-2">
                  Recent attendance ({activeAtt.length})
                </div>
                {activeAtt.length === 0 ? (
                  <p className="text-[12px] text-[var(--text-muted)]">No attendance logs yet</p>
                ) : (
                  <ul className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)]">
                    {activeAtt.slice(0, 8).map((rec) => (
                      <li
                        key={rec.id}
                        className="px-3 py-2 flex items-center justify-between text-[12px]"
                      >
                        <div>
                          <span className="font-medium text-[var(--text-primary)]">
                            {rec.className}
                          </span>
                          <span className="font-mono text-[var(--text-muted)] ml-2">
                            {rec.attendanceDate} · {formatDisplayTime(rec.attendanceTime, timeFormat, true)}
                          </span>
                        </div>
                        <span className="font-mono text-[var(--text-secondary)]">
                          {formatEntryDelta(rec.deltaMinutes)} · {rec.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
