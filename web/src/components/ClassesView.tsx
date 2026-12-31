"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  Camera,
  Clock,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type {
  AttendanceRecord,
  ClassSession,
  Student,
  TimeFormat,
} from "@/types/attendance";
import {
  evaluateClassWindow,
  formatDateDMY,
  formatDisplayTime,
} from "@/lib/date";

interface ClassesViewProps {
  classes: ClassSession[];
  students: Student[];
  attendance: AttendanceRecord[];
  activeClassId: string;
  defaultTeacherId: string;
  defaultTeacherName: string;
  defaultEntryTime?: string;
  defaultClosingTime?: string;
  timeZone: string;
  timeFormat: TimeFormat;
  onAddClass: (input: Omit<ClassSession, "id" | "createdAt">) => Promise<ClassSession>;
  onUpdateClass: (cls: ClassSession) => Promise<void>;
  onDeleteClass: (id: string) => Promise<void>;
  onSelectClassForScan: (classId: string) => void;
  onToast: (message: string, kind: "success" | "error" | "info") => void;
}

const EMPTY_FORM = {
  name: "",
  code: "",
  department: "",
  section: "",
  room: "",
  entryTime: "09:00",
  closingTime: "09:15",
};

const STANDARD_PRESETS = [
  { label: "08:30", entryTime: "08:30", closingTime: "08:45" },
  { label: "09:00", entryTime: "09:00", closingTime: "09:15" },
  { label: "09:30", entryTime: "09:30", closingTime: "09:45" },
  { label: "10:00", entryTime: "10:00", closingTime: "10:15" },
];

export function ClassesView({
  classes,
  students,
  attendance,
  activeClassId,
  defaultTeacherId,
  defaultTeacherName,
  defaultEntryTime = "09:00",
  defaultClosingTime = "09:15",
  timeZone,
  timeFormat,
  onAddClass,
  onUpdateClass,
  onDeleteClass,
  onSelectClassForScan,
  onToast,
}: ClassesViewProps) {
  const [form, setForm] = useState({
    ...EMPTY_FORM,
    entryTime: defaultEntryTime,
    closingTime: defaultClosingTime,
  });
  const [editing, setEditing] = useState<ClassSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const todayDMY = formatDateDMY(new Date(), timeZone);

  const statsByClass = useMemo(() => {
    const map = new Map<
      string,
      { enrolled: number; present: number; late: number }
    >();
    for (const c of classes) {
      map.set(c.id, { enrolled: 0, present: 0, late: 0 });
    }
    for (const s of students) {
      for (const cid of s.classIds ?? []) {
        const b = map.get(cid);
        if (b) b.enrolled += 1;
      }
    }
    for (const a of attendance) {
      if (a.attendanceDate !== todayDMY) continue;
      const b = map.get(a.classId);
      if (!b) continue;
      if (a.status === "Present") b.present += 1;
      else b.late += 1;
    }
    return map;
  }, [classes, students, attendance, todayDMY]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!form.name.trim()) {
      setError("Class name is required");
      return;
    }
    if (form.closingTime < form.entryTime) {
      setError("Closing cutoff must be at or after entry time");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await onUpdateClass({ ...editing, ...form });
        onToast(`Updated ${form.name.trim()}`, "success");
        setEditing(null);
      } else {
        const created = await onAddClass({
          ...form,
          teacherId: defaultTeacherId,
          teacherName: defaultTeacherName,
        });
        onToast(`Created ${created.name}`, "success");
      }
      setForm({
        ...EMPTY_FORM,
        entryTime: defaultEntryTime,
        closingTime: defaultClosingTime,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save class");
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (cls: ClassSession) => {
    setEditing(cls);
    setError(null);
    setForm({
      name: cls.name,
      code: cls.code,
      department: cls.department,
      section: cls.section,
      room: cls.room,
      entryTime: cls.entryTime,
      closingTime: cls.closingTime,
    });
  };

  return (
    <div className="space-y-6 animate-view-enter">
      <div>
        <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
          Classes & entry schedules
        </h2>
        <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
          Set per-class entry times and late cutoffs so each period tracks attendance independently
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-4 p-5 rounded-xl surface-card">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
              {editing ? "Edit class" : "Add class"}
            </h3>
            {editing ? (
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setError(null);
                  setForm(EMPTY_FORM);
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
                htmlFor="cls-name"
                className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
              >
                Class name *
              </label>
              <input
                id="cls-name"
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="AI & ML"
                className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="cls-code"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Subject code
                </label>
                <input
                  id="cls-code"
                  type="text"
                  value={form.code}
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                  placeholder="CS301"
                  className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="cls-section"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Section
                </label>
                <input
                  id="cls-section"
                  type="text"
                  value={form.section}
                  onChange={(e) => setForm((f) => ({ ...f, section: e.target.value }))}
                  placeholder="A"
                  className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="cls-dept"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Department
                </label>
                <input
                  id="cls-dept"
                  type="text"
                  value={form.department}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, department: e.target.value }))
                  }
                  placeholder="Computer Science"
                  className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="cls-room"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Room / Lab
                </label>
                <input
                  id="cls-room"
                  type="text"
                  value={form.room}
                  onChange={(e) => setForm((f) => ({ ...f, room: e.target.value }))}
                  placeholder="Lab 204"
                  className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="cls-entry"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Entry time *
                </label>
                <input
                  id="cls-entry"
                  type="time"
                  required
                  value={form.entryTime}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, entryTime: e.target.value }))
                  }
                  className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[13px] text-[var(--text-primary)] tabular-nums outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="cls-closing"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Late cutoff *
                </label>
                <input
                  id="cls-closing"
                  type="time"
                  required
                  value={form.closingTime}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, closingTime: e.target.value }))
                  }
                  className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[13px] text-[var(--text-primary)] tabular-nums outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[12px] text-[var(--text-muted)]">
                Quick standard window (+15m cutoff)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STANDARD_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        entryTime: preset.entryTime,
                        closingTime: preset.closingTime,
                      }))
                    }
                    className={`px-2.5 py-1 rounded-md text-[12px] font-mono tabular-nums transition-colors cursor-pointer ${
                      form.entryTime === preset.entryTime &&
                      form.closingTime === preset.closingTime
                        ? "bg-[var(--accent)] text-white"
                        : "surface-raised text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {formatDisplayTime(preset.entryTime, timeFormat, false)}
                  </button>
                ))}
              </div>
            </div>

            <p className="text-[12px] text-[var(--text-muted)] leading-relaxed">
              Arrivals up to the late cutoff mark Present with exact delta against entry time
            </p>

            {error ? (
              <p className="text-[12px] text-[var(--status-absent)] bg-[var(--status-absent-bg)] px-3 py-2 rounded-lg">
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={saving}
              className="w-full h-9 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" strokeWidth={1.5} />
              <span>{editing ? "Update class" : "Create class"}</span>
            </button>
          </form>
        </section>

        <section className="lg:col-span-8">
          {classes.length === 0 ? (
            <div className="p-10 rounded-xl surface-card text-center">
              <div className="text-[14px] font-medium text-[var(--text-primary)]">
                No classes created yet
              </div>
              <p className="mt-1 text-[13px] text-[var(--text-muted)] max-w-md mx-auto">
                Add classes like AI & ML or Data Structures with their entry time and cutoff so students can check in per period
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {classes.map((cls) => {
                const st = statsByClass.get(cls.id) ?? {
                  enrolled: 0,
                  present: 0,
                  late: 0,
                };
                const absent = Math.max(0, st.enrolled - (st.present + st.late));
                const rate =
                  st.enrolled > 0
                    ? Math.round(((st.present + st.late) / st.enrolled) * 100)
                    : 0;
                const win = evaluateClassWindow(cls.entryTime, cls.closingTime, timeZone);
                const isSelected = activeClassId === cls.id;
                const confirmingDelete = pendingDeleteId === cls.id;

                return (
                  <article
                    key={cls.id}
                    className={`p-5 rounded-xl surface-card flex flex-col justify-between gap-4 ${
                      isSelected ? "border-[var(--accent)]" : ""
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-[15px] font-medium text-[var(--text-primary)] truncate">
                            {cls.name}
                          </h3>
                          <p className="mt-0.5 text-[12px] text-[var(--text-muted)] font-mono truncate">
                            {[
                              cls.code,
                              cls.section ? `Sec ${cls.section}` : "",
                              cls.room,
                            ]
                              .filter(Boolean)
                              .join(" · ") || cls.department || "General session"}
                          </p>
                        </div>
                        <span
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[12px] font-medium shrink-0"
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
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{
                              backgroundColor:
                                win.status === "Present"
                                  ? "var(--status-present)"
                                  : "var(--status-late)",
                            }}
                          />
                          {win.phase === "early"
                            ? "Upcoming"
                            : win.phase === "open"
                              ? "Open"
                              : "Late"}
                        </span>
                      </div>

                      <div className="p-3 rounded-lg surface-raised flex items-center justify-between gap-2 text-[12px]">
                        <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                          <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                          <span>Entry → Cutoff</span>
                        </span>
                        <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
                          {formatDisplayTime(cls.entryTime, timeFormat, false)} → {formatDisplayTime(cls.closingTime, timeFormat, false)}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[12px] tabular-nums">
                          <span className="text-[var(--text-secondary)]">
                            Today: {st.present} present · {st.late} late · {absent} absent
                          </span>
                          <span className="font-mono font-medium text-[var(--text-primary)]">
                            {rate}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[var(--bg-raised)] overflow-hidden flex">
                          {st.enrolled > 0 ? (
                            <>
                              <div
                                className="h-full"
                                style={{
                                  backgroundColor: "var(--chart-present)",
                                  width: `${(st.present / st.enrolled) * 100}%`,
                                }}
                              />
                              <div
                                className="h-full"
                                style={{
                                  backgroundColor: "var(--chart-late)",
                                  width: `${(st.late / st.enrolled) * 100}%`,
                                }}
                              />
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 hairline-t flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectClassForScan(cls.id)}
                        className="h-8 px-3 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>Scan class</span>
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEdit(cls)}
                          className="h-8 w-8 rounded-lg hover:bg-[var(--bg-raised)] inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          aria-label={`Edit ${cls.name}`}
                        >
                          <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>
                        {confirmingDelete ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteClass(cls.id);
                              setPendingDeleteId(null);
                              onToast(`Deleted ${cls.name}`, "info");
                            }}
                            className="h-8 px-2.5 rounded-lg bg-[#991B1B] text-white text-[12px] font-medium cursor-pointer"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPendingDeleteId(cls.id)}
                            className="h-8 w-8 rounded-lg hover:bg-[var(--status-absent-bg)] inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--status-absent)] cursor-pointer"
                            aria-label={`Delete ${cls.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
