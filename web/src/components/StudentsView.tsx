"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  Camera,
  Download,
  Pencil,
  Search,
  Trash2,
  Upload,
  UserPlus,
  X,
} from "lucide-react";
import type {
  ClassSession,
  DetectorBackend,
  FaceSample,
  Student,
  TinyInputSize,
} from "@/types/attendance";
import { exportStudentsCsv } from "@/lib/csv";
import { getInitials } from "@/lib/date";
import { FaceCaptureModal } from "@/components/FaceCaptureModal";

interface StudentsViewProps {
  classes: ClassSession[];
  students: Student[];
  faceSamples: FaceSample[];
  detector: DetectorBackend;
  tinyInputSize: TinyInputSize;
  captureTarget: 20 | 35 | 50;
  onAddStudent: (
    input: Omit<Student, "id" | "createdAt" | "registeredByName" | "registeredByRole"> & {
      loginPassword?: string;
    }
  ) => Promise<Student>;
  onBulkImportStudents?: (input: {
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
  }) => Promise<{ created: number; skipped: number }>;
  onUpdateStudent: (student: Student) => Promise<void>;
  onDeleteStudent: (id: string) => Promise<void>;
  onSaveFaceSamples: (
    studentId: string,
    samples: Array<{ descriptor: number[]; thumbnail: string; poseLabel: string }>,
    mode: "replace" | "append"
  ) => Promise<void>;
  onClearFaceSamples: (studentId: string) => Promise<void>;
  onToast: (message: string, kind: "success" | "error" | "info") => void;
}

const EMPTY_FORM = {
  name: "",
  registration: "",
  roll: "",
  department: "",
  branch: "",
  section: "",
  batch: "",
  classIds: [] as string[],
  loginPassword: "",
};

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function StudentsView({
  classes,
  students,
  faceSamples,
  detector,
  tinyInputSize,
  captureTarget,
  onAddStudent,
  onBulkImportStudents,
  onUpdateStudent,
  onDeleteStudent,
  onSaveFaceSamples,
  onClearFaceSamples,
  onToast,
}: StudentsViewProps) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "enrolled" | "pending">("all");
  const [classFilter, setClassFilter] = useState<string>("all");
  const [captureStudent, setCaptureStudent] = useState<Student | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [bulkDefaultPassword, setBulkDefaultPassword] = useState("");
  const [bulkImporting, setBulkImporting] = useState(false);

  const classMap = useMemo(
    () => new Map(classes.map((c) => [c.id, c])),
    [classes]
  );

  const samplesByStudent = useMemo(() => {
    const map = new Map<string, FaceSample[]>();
    for (const s of faceSamples) {
      const list = map.get(s.studentId);
      if (list) list.push(s);
      else map.set(s.studentId, [s]);
    }
    return map;
  }, [faceSamples]);

  const sampleCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const [id, list] of samplesByStudent) {
      map.set(id, list.length);
    }
    return map;
  }, [samplesByStudent]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((s) => {
      const count = sampleCountMap.get(s.id) ?? 0;
      if (filterMode === "enrolled" && count === 0) return false;
      if (filterMode === "pending" && count > 0) return false;
      if (
        classFilter !== "all" &&
        !(Array.isArray(s.classIds) && s.classIds.includes(classFilter))
      ) {
        return false;
      }
      if (!q) return true;
      const handleBulkCsvUpload = async (file: File | undefined) => {
    if (!file || !onBulkImportStudents) return;
    if (bulkDefaultPassword.trim().length < 6) {
      onToast("Enter a starter password (6+ characters) before uploading CSV", "error");
      return;
    }
    setBulkImporting(true);
    try {
      const rawText = (await file.text()).replace(/^\uFEFF/, "");
      const lines = rawText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        onToast("CSV must include a header row and at least one student row", "error");
        return;
      }
      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
      const col = (keys: string[]) => headers.findIndex((h) => keys.includes(h));
      const idxName = col(["name", "student_name", "student name", "full name"]);
      const idxRoll = col(["roll", "roll_no", "roll no", "roll number", "roll_number"]);
      const idxReg = col(["registration", "reg", "reg_no", "registration no", "id", "user_id"]);
      const idxPass = col(["password", "pass", "initial_password"]);
      const idxDept = col(["department", "dept"]);
      const idxBranch = col(["branch"]);
      const idxSec = col(["section", "sec"]);
      const idxBatch = col(["batch"]);

      if (idxName === -1 || (idxRoll === -1 && idxReg === -1)) {
        onToast("CSV must have 'name' and 'roll' or 'registration' columns", "error");
        return;
      }

      const rows = lines.slice(1).map((line) => {
        const vals = parseCsvLine(line);
        const get = (idx: number) => (idx >= 0 ? (vals[idx] ?? "").trim() : "");
        return {
          name: get(idxName),
          roll: get(idxRoll),
          registration: get(idxReg),
          password: get(idxPass),
          department: get(idxDept),
          branch: get(idxBranch),
          section: get(idxSec),
          batch: get(idxBatch),
        };
      });

      const res = await onBulkImportStudents({
        defaultPassword: bulkDefaultPassword.trim(),
        classIds: form.classIds,
        rows,
      });
      onToast(
        `Enrolled ${res.created} student${res.created === 1 ? "" : "s"}${res.skipped > 0 ? ` (${res.skipped} skipped)` : ""}`,
        res.created > 0 ? "success" : "info"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Bulk import failed", "error");
    } finally {
      setBulkImporting(false);
    }
  };

  return (
        s.name.toLowerCase().includes(q) ||
        s.registration.toLowerCase().includes(q) ||
        s.roll.toLowerCase().includes(q) ||
        s.department.toLowerCase().includes(q) ||
        s.branch.toLowerCase().includes(q)
      );
    });
  }, [students, sampleCountMap, searchQuery, filterMode, classFilter]);

  const toggleClassInForm = (classId: string) => {
    setForm((prev) => ({
      ...prev,
      classIds: prev.classIds.includes(classId)
        ? prev.classIds.filter((id) => id !== classId)
        : [...prev.classIds, classId],
    }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!form.name.trim() || !form.registration.trim() || !form.roll.trim()) {
      setFormError("Name, registration number, and roll number are required");
      return;
    }

    setSubmitting(true);
    try {
      const { loginPassword, ...studentFields } = form;
      if (editingStudent) {
        await onUpdateStudent({ ...editingStudent, ...studentFields });
        onToast(`Updated ${form.name.trim()}`, "success");
        setEditingStudent(null);
        setForm(EMPTY_FORM);
      } else {
        const cleanPass = loginPassword.trim();
        if (cleanPass && cleanPass.length < 6) {
          setFormError("Portal password must be at least 6 characters");
          setSubmitting(false);
          return;
        }
        const created = await onAddStudent({
          ...studentFields,
          loginPassword: cleanPass || undefined,
        });
        onToast(`Registered ${created.name}`, "success");
        setForm(EMPTY_FORM);
      }
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to save student record"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditStart = (student: Student) => {
    setEditingStudent(student);
    setFormError(null);
    setForm({
      name: student.name,
      registration: student.registration,
      roll: student.roll,
      department: student.department,
      branch: student.branch,
      section: student.section,
      batch: student.batch,
      classIds: Array.isArray(student.classIds) ? student.classIds : [],
      loginPassword: "",
    });
  };

  const handleSaveAndEnroll = async () => {
    setFormError(null);
    if (!form.name.trim() || !form.registration.trim() || !form.roll.trim()) {
      setFormError("Fill name, registration number, and roll number first");
      return;
    }
    setSubmitting(true);
    try {
      const { loginPassword, ...studentFields } = form;
      const cleanPass = loginPassword.trim();
      if (!editingStudent && cleanPass && cleanPass.length < 6) {
        setFormError("Portal password must be at least 6 characters");
        setSubmitting(false);
        return;
      }
      const targetStudent = editingStudent
        ? await (async () => {
            const next = { ...editingStudent, ...studentFields };
            await onUpdateStudent(next);
            return next;
          })()
        : await onAddStudent({
            ...studentFields,
            loginPassword: cleanPass || undefined,
          });

      setEditingStudent(null);
      setForm(EMPTY_FORM);
      setCaptureStudent(targetStudent);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Unable to save student before enrollment"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkCsvUpload = async (file: File | undefined) => {
    if (!file || !onBulkImportStudents) return;
    if (bulkDefaultPassword.trim().length < 6) {
      onToast("Enter a starter password (6+ characters) before uploading CSV", "error");
      return;
    }
    setBulkImporting(true);
    try {
      const rawText = (await file.text()).replace(/^\uFEFF/, "");
      const lines = rawText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        onToast("CSV must include a header row and at least one student row", "error");
        return;
      }
      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
      const col = (keys: string[]) => headers.findIndex((h) => keys.includes(h));
      const idxName = col(["name", "student_name", "student name", "full name"]);
      const idxRoll = col(["roll", "roll_no", "roll no", "roll number", "roll_number"]);
      const idxReg = col(["registration", "reg", "reg_no", "registration no", "id", "user_id"]);
      const idxPass = col(["password", "pass", "initial_password"]);
      const idxDept = col(["department", "dept"]);
      const idxBranch = col(["branch"]);
      const idxSec = col(["section", "sec"]);
      const idxBatch = col(["batch"]);

      if (idxName === -1 || (idxRoll === -1 && idxReg === -1)) {
        onToast("CSV must have 'name' and 'roll' or 'registration' columns", "error");
        return;
      }

      const rows = lines.slice(1).map((line) => {
        const vals = parseCsvLine(line);
        const get = (idx: number) => (idx >= 0 ? (vals[idx] ?? "").trim() : "");
        return {
          name: get(idxName),
          roll: get(idxRoll),
          registration: get(idxReg),
          password: get(idxPass),
          department: get(idxDept),
          branch: get(idxBranch),
          section: get(idxSec),
          batch: get(idxBatch),
        };
      });

      const res = await onBulkImportStudents({
        defaultPassword: bulkDefaultPassword.trim(),
        classIds: form.classIds,
        rows,
      });
      onToast(
        `Enrolled ${res.created} student${res.created === 1 ? "" : "s"}${res.skipped > 0 ? ` (${res.skipped} skipped)` : ""}`,
        res.created > 0 ? "success" : "info"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Bulk import failed", "error");
    } finally {
      setBulkImporting(false);
    }
  };

  return (
    <div className="space-y-6 animate-view-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
            Students & face enrollment
          </h2>
          <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
            Register students, assign classes, and capture multi-angle face datasets
          </p>
        </div>

        {students.length > 0 ? (
          <button
            type="button"
            onClick={() => exportStudentsCsv(students, classes, sampleCountMap)}
            className="h-9 px-3.5 rounded-lg surface-card hover:bg-[var(--bg-raised)] text-[13px] font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer self-start sm:self-auto"
          >
            <Download className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
            <span>Export roster CSV</span>
          </button>
        ) : null}
      </div>

      {onBulkImportStudents ? (
        <section className="p-5 rounded-xl surface-card flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
              Bulk enroll from CSV (no face required)
            </h3>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Upload a CSV with student names, roll/registration numbers, and optional per-row passwords. Rows without a password use the shared starter password below, and students will be asked to change it on first login.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label
                htmlFor="bulk-starter-pass"
                className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
              >
                Shared starter password *
              </label>
              <input
                id="bulk-starter-pass"
                type="password"
                minLength={6}
                value={bulkDefaultPassword}
                onChange={(e) => setBulkDefaultPassword(e.target.value)}
                placeholder="6+ characters"
                className="h-9 w-48 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
              />
            </div>
            <a
              href="/students_template.csv"
              download="students_template.csv"
              className="h-9 px-3.5 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[13px] font-medium text-[var(--text-primary)] inline-flex items-center gap-2"
            >
              <Download className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
              <span>Template CSV</span>
            </a>
            <label className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer">
              <Upload className="w-4 h-4" strokeWidth={1.5} />
              <span>{bulkImporting ? "Importing..." : "Upload CSV"}</span>
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={bulkImporting}
                className="sr-only"
                onChange={(e) => {
                  void handleBulkCsvUpload(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        </section>
      ) : null}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-4 p-5 rounded-xl surface-card">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
              {editingStudent ? "Edit student" : "Register student"}
            </h3>
            {editingStudent ? (
              <button
                type="button"
                onClick={() => {
                  setEditingStudent(null);
                  setFormError(null);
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
                htmlFor="stu-name"
                className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
              >
                Student name *
              </label>
              <input
                id="stu-name"
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Shreyas Goyal"
                className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="stu-reg"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Registration no *
                </label>
                <input
                  id="stu-reg"
                  type="text"
                  required
                  value={form.registration}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, registration: e.target.value }))
                  }
                  placeholder="24CSE001"
                  className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="stu-roll"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Roll number *
                </label>
                <input
                  id="stu-roll"
                  type="text"
                  required
                  value={form.roll}
                  onChange={(e) => setForm((f) => ({ ...f, roll: e.target.value }))}
                  placeholder="12"
                  className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="stu-dept"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Department
                </label>
                <input
                  id="stu-dept"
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
                  htmlFor="stu-branch"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Branch
                </label>
                <input
                  id="stu-branch"
                  type="text"
                  value={form.branch}
                  onChange={(e) => setForm((f) => ({ ...f, branch: e.target.value }))}
                  placeholder="AI & ML"
                  className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="stu-section"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Section
                </label>
                <input
                  id="stu-section"
                  type="text"
                  value={form.section}
                  onChange={(e) => setForm((f) => ({ ...f, section: e.target.value }))}
                  placeholder="A"
                  className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="stu-batch"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Batch
                </label>
                <input
                  id="stu-batch"
                  type="text"
                  value={form.batch}
                  onChange={(e) => setForm((f) => ({ ...f, batch: e.target.value }))}
                  placeholder="2024-28"
                  className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
              </div>
            </div>

            {classes.length > 0 ? (
              <div>
                <div className="text-[12px] font-medium text-[var(--text-secondary)] mb-1.5">
                  Assign classes
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {classes.map((cls) => {
                    const checked = form.classIds.includes(cls.id);
                    const handleBulkCsvUpload = async (file: File | undefined) => {
    if (!file || !onBulkImportStudents) return;
    if (bulkDefaultPassword.trim().length < 6) {
      onToast("Enter a starter password (6+ characters) before uploading CSV", "error");
      return;
    }
    setBulkImporting(true);
    try {
      const rawText = (await file.text()).replace(/^\uFEFF/, "");
      const lines = rawText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        onToast("CSV must include a header row and at least one student row", "error");
        return;
      }
      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
      const col = (keys: string[]) => headers.findIndex((h) => keys.includes(h));
      const idxName = col(["name", "student_name", "student name", "full name"]);
      const idxRoll = col(["roll", "roll_no", "roll no", "roll number", "roll_number"]);
      const idxReg = col(["registration", "reg", "reg_no", "registration no", "id", "user_id"]);
      const idxPass = col(["password", "pass", "initial_password"]);
      const idxDept = col(["department", "dept"]);
      const idxBranch = col(["branch"]);
      const idxSec = col(["section", "sec"]);
      const idxBatch = col(["batch"]);

      if (idxName === -1 || (idxRoll === -1 && idxReg === -1)) {
        onToast("CSV must have 'name' and 'roll' or 'registration' columns", "error");
        return;
      }

      const rows = lines.slice(1).map((line) => {
        const vals = parseCsvLine(line);
        const get = (idx: number) => (idx >= 0 ? (vals[idx] ?? "").trim() : "");
        return {
          name: get(idxName),
          roll: get(idxRoll),
          registration: get(idxReg),
          password: get(idxPass),
          department: get(idxDept),
          branch: get(idxBranch),
          section: get(idxSec),
          batch: get(idxBatch),
        };
      });

      const res = await onBulkImportStudents({
        defaultPassword: bulkDefaultPassword.trim(),
        classIds: form.classIds,
        rows,
      });
      onToast(
        `Enrolled ${res.created} student${res.created === 1 ? "" : "s"}${res.skipped > 0 ? ` (${res.skipped} skipped)` : ""}`,
        res.created > 0 ? "success" : "info"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Bulk import failed", "error");
    } finally {
      setBulkImporting(false);
    }
  };

  return (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => toggleClassInForm(cls.id)}
                        className={`px-2.5 py-1 rounded-lg text-[12px] font-medium transition-colors cursor-pointer border ${
                          checked
                            ? "bg-[var(--accent-subtle)] border-[var(--accent)] text-[var(--accent-ink)]"
                            : "surface-raised border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {cls.name}
                        {cls.section ? ` (${cls.section})` : ""}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {!editingStudent ? (
              <div>
                <label
                  htmlFor="stu-login-password"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                >
                  Student login password (optional)
                </label>
                <input
                  id="stu-login-password"
                  type="password"
                  minLength={6}
                  value={form.loginPassword}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, loginPassword: e.target.value }))
                  }
                  placeholder="6+ characters to enable student sign-in"
                  className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
              </div>
            ) : null}

            {formError ? (
              <p className="text-[12px] text-[var(--status-absent)] bg-[var(--status-absent-bg)] px-3 py-2 rounded-lg">
                {formError}
              </p>
            ) : null}

            <div className="pt-2 flex flex-col gap-2">
              <button
                type="submit"
                disabled={submitting}
                className="w-full h-9 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4" strokeWidth={1.5} />
                <span>{editingStudent ? "Update student" : "Save student"}</span>
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSaveAndEnroll()}
                className="w-full h-9 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[13px] font-medium text-[var(--text-primary)] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Camera className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>Save & enroll face</span>
              </button>
            </div>
          </form>
        </section>

        <section className="xl:col-span-8 rounded-xl surface-card overflow-hidden">
          <div className="p-4 hairline-b flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
              <div className="relative flex-1 min-w-[160px] max-w-xs">
                <Search
                  className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.5}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search students"
                  className="w-full h-9 pl-9 pr-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
              </div>

              {classes.length > 0 ? (
                <select
                  aria-label="Filter roster by class"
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
                </select>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "enrolled", label: "Enrolled" },
                  { id: "pending", label: "Pending" },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilterMode(chip.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                    filterMode === chip.id
                      ? "bg-[var(--accent)] text-white"
                      : "surface-raised text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          {filteredStudents.length === 0 ? (
            <div className="py-16 px-6 text-center">
              <div className="text-[14px] font-medium text-[var(--text-primary)]">
                {students.length === 0
                  ? "No students registered yet"
                  : "No matching students"}
              </div>
              <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                {students.length === 0
                  ? "Complete the registration form to add your first student"
                  : "Try adjusting your search, class selector, or filter chip"}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="hairline-b text-[12px] text-[var(--text-muted)] bg-[var(--bg-sidebar)]/50">
                    <th className="py-3 px-4 font-medium">Student</th>
                    <th className="py-3 px-4 font-medium">Reg / Roll</th>
                    <th className="py-3 px-4 font-medium">Classes</th>
                    <th className="py-3 px-4 font-medium">Face data</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)] text-[13px]">
                  {filteredStudents.map((stu) => {
                    const samples = samplesByStudent.get(stu.id) ?? [];
                    const thumb = samples[0]?.thumbnail;
                    const enrolled = samples.length > 0;
                    const confirmingDelete = pendingDeleteId === stu.id;
                    const assignedClasses = (stu.classIds ?? [])
                      .map((id) => classMap.get(id))
                      .filter(Boolean) as ClassSession[];

                    const handleBulkCsvUpload = async (file: File | undefined) => {
    if (!file || !onBulkImportStudents) return;
    if (bulkDefaultPassword.trim().length < 6) {
      onToast("Enter a starter password (6+ characters) before uploading CSV", "error");
      return;
    }
    setBulkImporting(true);
    try {
      const rawText = (await file.text()).replace(/^\uFEFF/, "");
      const lines = rawText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        onToast("CSV must include a header row and at least one student row", "error");
        return;
      }
      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
      const col = (keys: string[]) => headers.findIndex((h) => keys.includes(h));
      const idxName = col(["name", "student_name", "student name", "full name"]);
      const idxRoll = col(["roll", "roll_no", "roll no", "roll number", "roll_number"]);
      const idxReg = col(["registration", "reg", "reg_no", "registration no", "id", "user_id"]);
      const idxPass = col(["password", "pass", "initial_password"]);
      const idxDept = col(["department", "dept"]);
      const idxBranch = col(["branch"]);
      const idxSec = col(["section", "sec"]);
      const idxBatch = col(["batch"]);

      if (idxName === -1 || (idxRoll === -1 && idxReg === -1)) {
        onToast("CSV must have 'name' and 'roll' or 'registration' columns", "error");
        return;
      }

      const rows = lines.slice(1).map((line) => {
        const vals = parseCsvLine(line);
        const get = (idx: number) => (idx >= 0 ? (vals[idx] ?? "").trim() : "");
        return {
          name: get(idxName),
          roll: get(idxRoll),
          registration: get(idxReg),
          password: get(idxPass),
          department: get(idxDept),
          branch: get(idxBranch),
          section: get(idxSec),
          batch: get(idxBatch),
        };
      });

      const res = await onBulkImportStudents({
        defaultPassword: bulkDefaultPassword.trim(),
        classIds: form.classIds,
        rows,
      });
      onToast(
        `Enrolled ${res.created} student${res.created === 1 ? "" : "s"}${res.skipped > 0 ? ` (${res.skipped} skipped)` : ""}`,
        res.created > 0 ? "success" : "info"
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Bulk import failed", "error");
    } finally {
      setBulkImporting(false);
    }
  };

  return (
                      <tr
                        key={stu.id}
                        className="hover:bg-[var(--bg-raised)]/50 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3 min-w-0">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={stu.name}
                                className="w-8 h-8 rounded-lg object-cover border border-[var(--border-hairline)] shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-lg surface-raised flex items-center justify-center text-[12px] font-medium text-[var(--text-secondary)] shrink-0">
                                {getInitials(stu.name)}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-medium text-[var(--text-primary)] truncate">
                                {stu.name}
                              </div>
                              <div className="text-[12px] text-[var(--text-muted)] truncate">
                                {stu.isSample
                                  ? "Sample record"
                                  : stu.department || stu.branch || "—"}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-[12px] tabular-nums">
                          <div className="text-[var(--text-primary)]">
                            {stu.registration}
                          </div>
                          <div className="text-[var(--text-muted)]">
                            Roll {stu.roll}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          {assignedClasses.length === 0 ? (
                            <span className="text-[12px] text-[var(--text-muted)]">
                              Unassigned
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {assignedClasses.map((cls) => (
                                <span
                                  key={cls.id}
                                  className="px-2 py-0.5 rounded-md surface-raised text-[12px] text-[var(--text-secondary)]"
                                >
                                  {cls.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[12px] font-medium tabular-nums"
                            style={{
                              color: enrolled
                                ? "var(--status-present)"
                                : "var(--text-muted)",
                              backgroundColor: enrolled
                                ? "var(--status-present-bg)"
                                : "var(--bg-raised)",
                            }}
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{
                                backgroundColor: enrolled
                                  ? "var(--status-present)"
                                  : "var(--text-muted)",
                              }}
                            />
                            {enrolled ? `${samples.length} samples` : "Pending"}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setCaptureStudent(stu)}
                              className="h-8 px-2.5 rounded-lg surface-raised hover:bg-[var(--accent)] hover:text-white text-[12px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Camera className="w-3.5 h-3.5" strokeWidth={1.5} />
                              <span>{enrolled ? "Update" : "Add face"}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEditStart(stu)}
                              className="h-8 w-8 rounded-lg hover:bg-[var(--bg-raised)] inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                              aria-label={`Edit ${stu.name}`}
                            >
                              <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                            </button>
                            {confirmingDelete ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  await onDeleteStudent(stu.id);
                                  setPendingDeleteId(null);
                                  onToast(`Removed ${stu.name}`, "info");
                                }}
                                className="h-8 px-2.5 rounded-lg bg-[#991B1B] text-white text-[12px] font-medium cursor-pointer"
                              >
                                Confirm
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPendingDeleteId(stu.id)}
                                className="h-8 w-8 rounded-lg hover:bg-[var(--status-absent-bg)] inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--status-absent)] cursor-pointer"
                                aria-label={`Delete ${stu.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                              </button>
                            )}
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
      </div>

      {captureStudent ? (
        <FaceCaptureModal
          student={captureStudent}
          existingSamples={samplesByStudent.get(captureStudent.id) ?? []}
          defaultTarget={captureTarget}
          detector={detector}
          tinyInputSize={tinyInputSize}
          onSaveSamples={onSaveFaceSamples}
          onClearSamples={onClearFaceSamples}
          onClose={() => setCaptureStudent(null)}
          onToast={onToast}
        />
      ) : null}
    </div>
  );
}
