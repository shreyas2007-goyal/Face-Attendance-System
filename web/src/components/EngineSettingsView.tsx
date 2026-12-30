"use client";

import { useRef, useState } from "react";
import {
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  Shield,
  Trash2,
  Upload,
} from "lucide-react";
import type { RecognitionSettings } from "@/types/attendance";
import { downloadJson } from "@/lib/csv";
import { exportBackup } from "@/lib/db";

interface EngineSettingsViewProps {
  settings: RecognitionSettings;
  studentCount: number;
  sampleCount: number;
  attendanceCount: number;
  hasSampleData: boolean;
  onUpdateSettings: (patch: Partial<RecognitionSettings>) => void;
  onImportBackup: (rawJson: string) => Promise<void>;
  onLoadSample: () => Promise<void>;
  onClearSample: () => Promise<void>;
  onResetAll: () => Promise<void>;
  onToast: (message: string, kind: "success" | "error" | "info") => void;
}

const PYTHON_CLI_COMMANDS = `git clone https://github.com/shreyas2007-goyal/Face-Attendance-System.git
cd Face-Attendance-System
python -m venv penv
penv\\Scripts\\activate
pip install -r requirements.txt
python main.py`;

const ARCHITECTURE_MAP = [
  {
    pyFile: "main.py",
    pyRole: "Tkinter dashboard, dark/light theme, live clock, KPI cards",
    webRole: "AppShell + OverviewView with responsive sidebar & Recharts trend",
  },
  {
    pyFile: "database.py",
    pyRole: "SQLite students.db & attendance.db with unique constraints",
    webRole: "Browser IndexedDB stores with unique registration & date guards",
  },
  {
    pyFile: "register_student.py",
    pyRole: "7-field student form (Name, Reg, Dept, Branch, Sec, Batch, Roll)",
    webRole: "StudentsView form + search, edit, delete & roster CSV export",
  },
  {
    pyFile: "add_face.py",
    pyRole: "OpenCV Haar cascade capturing 50 resized 224×224 face crops",
    webRole: "FaceCaptureModal with pose prompts, 224×224 crops & photo upload",
  },
  {
    pyFile: "face_registration.py",
    pyRole: "DeepFace Facenet512 + OpenCV webcam match (Green / Red box)",
    webRole: "LiveRecognitionView with ResNet 128-D descriptors & landmark overlay",
  },
  {
    pyFile: "attendance.py",
    pyRole: "Closing-time Present/Late rule + duplicate check + CSV export",
    webRole: "AttendanceView with cutoff rule, filters & formula-safe CSV export",
  },
];

export function EngineSettingsView({
  settings,
  studentCount,
  sampleCount,
  attendanceCount,
  hasSampleData,
  onUpdateSettings,
  onImportBackup,
  onLoadSample,
  onClearSample,
  onResetAll,
  onToast,
}: EngineSettingsViewProps) {
  const [copied, setCopied] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const handleCopyCli = async () => {
    try {
      await navigator.clipboard.writeText(PYTHON_CLI_COMMANDS);
      setCopied(true);
      onToast("Copied local Python setup commands.", "success");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast("Could not access clipboard.", "error");
    }
  };

  const handleExportJson = async () => {
    const payload = await exportBackup();
    downloadJson(payload, "face_attendance_backup.json");
    onToast("Exported local IndexedDB backup JSON.", "success");
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      onToast("Backup file exceeds the 25 MB limit.", "error");
      return;
    }
    const text = await file.text();
    try {
      await onImportBackup(text);
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : "Failed to import backup.",
        "error"
      );
    }
  };

  return (
    <div className="space-y-6 animate-view-enter">
      <div>
        <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
          Engine & settings
        </h2>
        <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
          Configure recognition parameters, manage local data backups, and inspect the Python source mapping.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Recognition config */}
        <section className="lg:col-span-6 p-5 rounded-xl surface-card space-y-5">
          <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
            Recognition preferences
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="cfg-closing"
                className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
              >
                Default closing time
              </label>
              <input
                id="cfg-closing"
                type="time"
                value={settings.closingTime}
                onChange={(e) => {
                  if (/^\d{2}:\d{2}$/.test(e.target.value)) {
                    onUpdateSettings({ closingTime: e.target.value });
                  }
                }}
                className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[13px] text-[var(--text-primary)] tabular-nums outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="cfg-target"
                className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
              >
                Default capture samples
              </label>
              <select
                id="cfg-target"
                value={settings.captureTarget}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (val === 10 || val === 25 || val === 50) {
                    onUpdateSettings({ captureTarget: val });
                  }
                }}
                className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] outline-none"
              >
                <option value={10}>10 samples (fast)</option>
                <option value={25}>25 samples (balanced)</option>
                <option value={50}>50 samples (matches add_face.py)</option>
              </select>
            </div>
          </div>

          <div>
            <div className="text-[12px] font-medium text-[var(--text-secondary)] mb-1.5">
              Face detector backend
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onUpdateSettings({ detector: "tiny" })}
                className={`p-3 rounded-xl text-left border transition-colors cursor-pointer ${
                  settings.detector === "tiny"
                    ? "bg-[var(--accent-subtle)] border-[var(--accent)]"
                    : "surface-raised border-[var(--border-hairline)] hover:bg-[var(--bg-canvas)]"
                }`}
              >
                <div className="text-[13px] font-medium text-[var(--text-primary)]">
                  TinyFaceDetector
                </div>
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Fast real-time webcam tracking (193 KB)
                </div>
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ detector: "ssd" })}
                className={`p-3 rounded-xl text-left border transition-colors cursor-pointer ${
                  settings.detector === "ssd"
                    ? "bg-[var(--accent-subtle)] border-[var(--accent)]"
                    : "surface-raised border-[var(--border-hairline)] hover:bg-[var(--bg-canvas)]"
                }`}
              >
                <div className="text-[13px] font-medium text-[var(--text-primary)]">
                  SSD MobileNetV1
                </div>
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Higher accuracy on group photos (5.6 MB)
                </div>
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[12px] mb-1.5">
              <span className="font-medium text-[var(--text-secondary)]">
                Euclidean distance threshold
              </span>
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                {settings.distanceThreshold.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min="0.38"
              max="0.65"
              step="0.01"
              value={settings.distanceThreshold}
              onChange={(e) =>
                onUpdateSettings({ distanceThreshold: Number(e.target.value) })
              }
              className="w-full accent-[var(--accent)]"
            />
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              Lower values require closer facial similarity before marking attendance. Recommended range: 0.46 to 0.55.
            </p>
          </div>

          <div className="p-3.5 rounded-xl surface-raised flex items-start gap-2.5 text-[12px] text-[var(--text-secondary)]">
            <Shield className="w-4 h-4 text-[var(--status-present)] shrink-0 mt-0.5" strokeWidth={1.5} />
            <span>
              Biometric privacy: neural models load from this app&apos;s own origin. Webcam frames, 224×224 thumbnails, and 128-D descriptors remain inside your browser&apos;s local IndexedDB storage.
            </span>
          </div>
        </section>

        {/* Storage & backup */}
        <section className="lg:col-span-6 p-5 rounded-xl surface-card space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
              Local database & backups
            </h3>
            <Database className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl surface-raised">
              <div className="text-[11px] text-[var(--text-muted)]">Students</div>
              <div className="mt-1 font-mono text-[20px] font-medium tabular-nums text-[var(--text-primary)]">
                {studentCount}
              </div>
            </div>
            <div className="p-3.5 rounded-xl surface-raised">
              <div className="text-[11px] text-[var(--text-muted)]">Face crops</div>
              <div className="mt-1 font-mono text-[20px] font-medium tabular-nums text-[var(--text-primary)]">
                {sampleCount}
              </div>
            </div>
            <div className="p-3.5 rounded-xl surface-raised">
              <div className="text-[11px] text-[var(--text-muted)]">Attendance</div>
              <div className="mt-1 font-mono text-[20px] font-medium tabular-nums text-[var(--text-primary)]">
                {attendanceCount}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="h-9 px-3.5 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[13px] font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
              <span>Export backup JSON</span>
            </button>

            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={(e) => {
                void handleImportFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="h-9 px-3.5 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[13px] font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
            >
              <Upload className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
              <span>Import backup JSON</span>
            </button>

            {hasSampleData ? (
              <button
                type="button"
                onClick={() => onClearSample()}
                className="h-9 px-3.5 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[13px] font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Remove sample cohort
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onLoadSample()}
                className="h-9 px-3.5 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[13px] font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Load sample cohort
              </button>
            )}
          </div>

          <div className="pt-4 hairline-t flex items-center justify-between gap-3">
            <div>
              <div className="text-[13px] font-medium text-[var(--text-primary)]">
                Reset local storage
              </div>
              <div className="text-[12px] text-[var(--text-muted)]">
                Deletes all students, face embeddings, and attendance logs from this browser.
              </div>
            </div>
            {confirmReset ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="h-8 px-2.5 rounded-lg surface-raised text-[12px] text-[var(--text-primary)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onResetAll();
                    setConfirmReset(false);
                  }}
                  className="h-8 px-3 rounded-lg bg-[#DC2626] text-white text-[12px] font-medium cursor-pointer"
                >
                  Confirm wipe
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="h-8 px-3 rounded-lg bg-[var(--status-absent-bg)] text-[var(--status-absent)] text-[12px] font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Clear all</span>
              </button>
            )}
          </div>
        </section>
      </div>

      {/* Original Python Engine Mapping */}
      <section className="rounded-xl surface-card overflow-hidden">
        <div className="p-5 hairline-b flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
              Python DeepFace repository mapping
            </h3>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              How every module from shreyas2007-goyal/Face-Attendance-System maps to this web interface
            </p>
          </div>
          <a
            href="https://github.com/shreyas2007-goyal/Face-Attendance-System"
            target="_blank"
            rel="noreferrer"
            className="h-8 px-3 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[12px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5"
          >
            <span>Open GitHub repo</span>
            <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
          </a>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="hairline-b text-[12px] text-[var(--text-muted)] bg-[var(--bg-sidebar)]/50">
                <th className="py-3 px-5 font-medium">Python module</th>
                <th className="py-3 px-5 font-medium">Desktop behavior</th>
                <th className="py-3 px-5 font-medium">Web recognizer equivalent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] text-[13px]">
              {ARCHITECTURE_MAP.map((row) => (
                <tr key={row.pyFile}>
                  <td className="py-3 px-5 font-mono text-[12px] text-[var(--accent)] whitespace-nowrap">
                    {row.pyFile}
                  </td>
                  <td className="py-3 px-5 text-[var(--text-secondary)]">
                    {row.pyRole}
                  </td>
                  <td className="py-3 px-5 text-[var(--text-primary)]">
                    {row.webRole}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="p-5 hairline-t bg-[var(--bg-sidebar)]/40">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              Run the original Python Tkinter + DeepFace desktop app locally
            </span>
            <button
              type="button"
              onClick={handleCopyCli}
              className="h-7 px-2.5 rounded-md surface-card hover:bg-[var(--bg-raised)] text-[11px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3 text-[var(--status-present)]" strokeWidth={1.75} />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" strokeWidth={1.5} />
                  <span>Copy commands</span>
                </>
              )}
            </button>
          </div>
          <pre className="p-3.5 rounded-lg bg-slate-950 text-slate-200 font-mono text-[12px] leading-relaxed overflow-x-auto border border-[var(--border-hairline)]">
            <code>{PYTHON_CLI_COMMANDS}</code>
          </pre>
        </div>
      </section>
    </div>
  );
}
