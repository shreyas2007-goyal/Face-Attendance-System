"use client";

import { useRef, useState, type FormEvent } from "react";
import {
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  Lock,
  Shield,
  Trash2,
  Upload,
} from "lucide-react";
import type { RecognitionSettings } from "@/types/attendance";
import { downloadJson } from "@/lib/csv";
import { exportBackup } from "@/lib/db";
import { hashPin } from "@/lib/kiosk-utils";
import { formatDisplayTime, getZonedDateParts, TIMEZONE_OPTIONS } from "@/lib/date";

interface EngineSettingsViewProps {
  settings: RecognitionSettings;
  classCount: number;
  studentCount: number;
  sampleCount: number;
  attendanceCount: number;
  hasSampleData: boolean;
  onUpdateSettings: (patch: Partial<RecognitionSettings>) => void;
  onImportBackup: (rawJson: string) => Promise<void>;
  onLoadSample?: () => Promise<void>;
  onClearSample?: () => Promise<void>;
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
    webRole: "RoleShell + Admin/Teacher/Student portals with Recharts trend",
  },
  {
    pyFile: "database.py",
    pyRole: "SQLite students.db & attendance.db with unique constraints",
    webRole: "IndexedDB v2 with classes, unique reg & per-class date guards",
  },
  {
    pyFile: "register_student.py",
    pyRole: "7-field student form (Name, Reg, Dept, Branch, Sec, Batch, Roll)",
    webRole: "StudentsView form + class assignment & roster CSV export",
  },
  {
    pyFile: "add_face.py",
    pyRole: "OpenCV Haar cascade capturing 50 resized 224×224 face crops",
    webRole: "FaceCaptureModal with pose prompts, 224×224 crops & photo upload",
  },
  {
    pyFile: "face_registration.py",
    pyRole: "DeepFace Facenet512 + OpenCV webcam match (Green / Red box)",
    webRole: "Projector-ready LiveRecognitionView with adaptive rAF & PIN lock",
  },
  {
    pyFile: "attendance.py",
    pyRole: "Closing-time Present/Late rule + duplicate check + CSV export",
    webRole: "AttendanceView with class entry window, delta & safe CSV export",
  },
];

export function EngineSettingsView({
  settings,
  classCount,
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
  const [pinDraft, setPinDraft] = useState("");
  const [pinSaving, setPinSaving] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const handleCopyCli = async () => {
    try {
      await navigator.clipboard.writeText(PYTHON_CLI_COMMANDS);
      setCopied(true);
      onToast("Copied local Python setup commands", "success");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast("Could not access clipboard", "error");
    }
  };

  const handleExportJson = async () => {
    const payload = await exportBackup();
    downloadJson(payload, "face_attendance_backup_v2.json");
    onToast("Exported IndexedDB v2 backup JSON", "success");
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      onToast("Backup file exceeds the 25 MB limit", "error");
      return;
    }
    const text = await file.text();
    try {
      await onImportBackup(text);
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : "Failed to import backup",
        "error"
      );
    }
  };

  const handleSavePin = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}$/.test(pinDraft)) {
      onToast("Enter a 4-digit numeric PIN", "error");
      return;
    }
    setPinSaving(true);
    try {
      const digest = await hashPin(pinDraft);
      onUpdateSettings({ kioskPinHash: digest });
      setPinDraft("");
      onToast("Projector kiosk PIN updated (stored as SHA-256 hash)", "success");
    } catch {
      onToast("Unable to hash PIN in this browser context", "error");
    } finally {
      setPinSaving(false);
    }
  };

  return (
    <div className="space-y-6 animate-view-enter">
      <div>
        <h2 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
          Engine & settings
        </h2>
        <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
          Tune recognition speed, projector PIN protection, local backups, and Python source mapping
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-6 p-5 rounded-xl surface-card space-y-5">
          <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
            Recognition preferences
          </h3>

          {/* Standard Time Zone & Clock Format */}
          <div className="p-3.5 rounded-xl surface-raised space-y-3">
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="font-medium text-[var(--text-primary)]">
                Standard time zone & clock format
              </span>
              <span className="font-mono text-[var(--accent-ink)] tabular-nums">
                {formatDisplayTime(getZonedDateParts(settings.timeZone).hms, settings.timeFormat, true)}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-7">
                <select
                  aria-label="Standard time zone"
                  value={settings.timeZone}
                  onChange={(e) => onUpdateSettings({ timeZone: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg surface-card text-[12px] text-[var(--text-primary)] outline-none"
                >
                  {TIMEZONE_OPTIONS.map((tz) => (
                    <option key={tz.value} value={tz.value}>
                      {tz.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-5 inline-flex p-1 rounded-lg surface-card">
                {(["12h", "24h"] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => onUpdateSettings({ timeFormat: fmt })}
                    className={`flex-1 py-1 text-[12px] rounded-md transition-colors cursor-pointer ${
                      settings.timeFormat === fmt
                        ? "bg-[var(--accent)] text-white font-medium"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {fmt === "12h" ? "12h AM/PM" : "24h"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="cfg-entry"
                className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
              >
                Default entry time
              </label>
              <input
                id="cfg-entry"
                type="time"
                value={settings.entryTime}
                onChange={(e) => {
                  if (/^\d{2}:\d{2}$/.test(e.target.value)) {
                    onUpdateSettings({ entryTime: e.target.value });
                  }
                }}
                className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[13px] text-[var(--text-primary)] tabular-nums outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="cfg-closing"
                className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
              >
                Default late cutoff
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
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                  if (val === 20 || val === 35 || val === 50) {
                    onUpdateSettings({ captureTarget: val });
                  }
                }}
                className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] outline-none"
              >
                <option value={20}>20 photos (recommended · 4 per pose)</option>
                <option value={35}>35 photos (high accuracy)</option>
                <option value={50}>50 photos (matches add_face.py)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="cfg-speed"
                className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
              >
                Detector speed / resolution
              </label>
              <select
                id="cfg-speed"
                value={
                  settings.detector === "ssd"
                    ? "ssd"
                    : `tiny-${settings.tinyInputSize}`
                }
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === "ssd") {
                    onUpdateSettings({ detector: "ssd" });
                  } else if (v === "tiny-416") {
                    onUpdateSettings({ detector: "tiny", tinyInputSize: 416 });
                  } else {
                    onUpdateSettings({ detector: "tiny", tinyInputSize: 320 });
                  }
                }}
                className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] outline-none"
              >
                <option value="tiny-320">Tiny 320px (fastest FPS)</option>
                <option value="tiny-416">Tiny 416px (balanced)</option>
                <option value="ssd">SSD MobileNetV1 (group photos)</option>
              </select>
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
            <p className="mt-1 text-[12px] text-[var(--text-muted)]">
              Lower values demand tighter similarity before marking attendance (0.46 to 0.55 recommended)
            </p>
          </div>

          <div className="space-y-2.5 pt-2 hairline-t text-[13px]">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-[var(--text-secondary)]">
                Play confirmation chime on check-in
              </span>
              <input
                type="checkbox"
                checked={settings.soundEnabled}
                onChange={(e) =>
                  onUpdateSettings({ soundEnabled: e.target.checked })
                }
                className="accent-[var(--accent)] w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-[var(--text-secondary)]">
                Hide unknown face banners in Projector view
              </span>
              <input
                type="checkbox"
                checked={settings.hideUnknownInProjector}
                onChange={(e) =>
                  onUpdateSettings({ hideUnknownInProjector: e.target.checked })
                }
                className="accent-[var(--accent)] w-4 h-4"
              />
            </label>
          </div>

          <div className="p-3.5 rounded-xl surface-raised flex items-start gap-2.5 text-[12px] text-[var(--text-secondary)]">
            <Shield
              className="w-4 h-4 shrink-0 mt-0.5"
              strokeWidth={1.5}
              style={{ color: "var(--status-present)" }}
            />
            <span>
              Biometric privacy: neural models load from this app&apos;s own origin. Camera frames, 224×224 crops, and 128-D descriptors stay inside IndexedDB
            </span>
          </div>
        </section>

        <div className="lg:col-span-6 space-y-5">
          {/* Projector Kiosk PIN Protection */}
          <section className="p-5 rounded-xl surface-card space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
                Projector kiosk PIN lock
              </h3>
              <Lock className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
            </div>
            <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
              Protect fullscreen classroom projector controls with a 4-digit PIN hashed locally using SHA-256
            </p>
            <form onSubmit={handleSavePin} className="flex items-center gap-2">
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={pinDraft}
                onChange={(e) =>
                  setPinDraft(e.target.value.replace(/\D/g, "").slice(0, 4))
                }
                placeholder={settings.kioskPinHash ? "New 4-digit PIN" : "Set 4-digit PIN"}
                className="flex-1 h-9 px-3 rounded-lg surface-raised font-mono text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
              />
              <button
                type="submit"
                disabled={pinSaving}
                className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium cursor-pointer disabled:opacity-50"
              >
                {settings.kioskPinHash ? "Update PIN" : "Enable PIN"}
              </button>
              {settings.kioskPinHash ? (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateSettings({ kioskPinHash: "" });
                    onToast("Projector PIN removed", "info");
                  }}
                  className="h-9 px-3 rounded-lg surface-raised text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Clear
                </button>
              ) : null}
            </form>
            <div className="text-[12px] text-[var(--text-muted)]">
              Status:{" "}
              <span
                className="font-medium"
                style={{
                  color: settings.kioskPinHash
                    ? "var(--status-present)"
                    : "var(--text-secondary)",
                }}
              >
                {settings.kioskPinHash ? "PIN protection active" : "Not configured"}
              </span>
            </div>
          </section>

          {/* Local Storage & Backups */}
          <section className="p-5 rounded-xl surface-card space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
                Local database & backups
              </h3>
              <Database className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl surface-raised">
                <div className="text-[12px] text-[var(--text-muted)]">Classes</div>
                <div className="mt-1 font-mono text-[20px] font-medium tabular-nums text-[var(--text-primary)]">
                  {classCount}
                </div>
              </div>
              <div className="p-3 rounded-xl surface-raised">
                <div className="text-[12px] text-[var(--text-muted)]">Students</div>
                <div className="mt-1 font-mono text-[20px] font-medium tabular-nums text-[var(--text-primary)]">
                  {studentCount}
                </div>
              </div>
              <div className="p-3 rounded-xl surface-raised">
                <div className="text-[12px] text-[var(--text-muted)]">Face crops</div>
                <div className="mt-1 font-mono text-[20px] font-medium tabular-nums text-[var(--text-primary)]">
                  {sampleCount}
                </div>
              </div>
              <div className="p-3 rounded-xl surface-raised">
                <div className="text-[12px] text-[var(--text-muted)]">Logs</div>
                <div className="mt-1 font-mono text-[20px] font-medium tabular-nums text-[var(--text-primary)]">
                  {attendanceCount}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleExportJson()}
                className="h-9 px-3.5 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[13px] font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>Export JSON</span>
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
                <span>Import JSON</span>
              </button>

              {hasSampleData && onClearSample ? (
                <button
                  type="button"
                  onClick={() => void onClearSample()}
                  className="h-9 px-3.5 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[13px] font-medium text-[var(--text-primary)] cursor-pointer"
                >
                  Remove sample cohort
                </button>
              ) : onLoadSample ? (
                <button
                  type="button"
                  onClick={() => void onLoadSample()}
                  className="h-9 px-3.5 rounded-lg surface-raised hover:bg-[var(--bg-canvas)] text-[13px] font-medium text-[var(--text-primary)] cursor-pointer"
                >
                  Load sample cohort
                </button>
              ) : null}
            </div>

            <div className="pt-4 hairline-t flex items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-medium text-[var(--text-primary)]">
                  Reset local storage
                </div>
                <div className="text-[12px] text-[var(--text-muted)]">
                  Deletes all classes, students, embeddings, and logs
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
                  <td className="py-3 px-5 font-mono text-[12px] text-[var(--accent-ink)] whitespace-nowrap">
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
              onClick={() => void handleCopyCli()}
              className="h-7 px-2.5 rounded-md surface-card hover:bg-[var(--bg-raised)] text-[12px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3" strokeWidth={1.75} style={{ color: "var(--status-present)" }} />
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
