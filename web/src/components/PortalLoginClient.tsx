"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  Moon,
  ShieldCheck,
  Sun,
  UserCheck,
} from "lucide-react";
import type { UserRole } from "@/types/attendance";
import { formatDisplayTime, getTimeZoneShortLabel, getZonedDateParts } from "@/lib/date";
import { loadSettings, saveSettings } from "@/lib/settings";
import { BrandMark } from "@/components/BrandMark";

const PORTAL_COPY: Record<
  UserRole,
  {
    badge: string;
    heading: string;
    subtitle: string;
    idLabel: string;
    idPlaceholder: string;
    footerNote: string;
    redirectPath: string;
    badgeColor: string;
    badgeBg: string;
    icon: typeof ShieldCheck;
  }
> = {
  student: {
    badge: "Student portal",
    heading: "Student sign in",
    subtitle: "Enter your classes, enroll Face ID, and mark attendance",
    idLabel: "Registration number",
    idPlaceholder: "Enter your registration number",
    footerNote: "Student accounts are created by your faculty or administrator",
    redirectPath: "/student",
    badgeColor: "var(--status-late)",
    badgeBg: "var(--status-late-bg)",
    icon: GraduationCap,
  },
  teacher: {
    badge: "Faculty portal",
    heading: "Faculty sign in",
    subtitle: "Manage class schedules, cutoffs, and live attendance",
    idLabel: "Faculty ID",
    idPlaceholder: "Enter your faculty ID",
    footerNote: "Faculty accounts and schedules are managed by administration",
    redirectPath: "/teacher",
    badgeColor: "var(--status-present)",
    badgeBg: "var(--status-present-bg)",
    icon: UserCheck,
  },
  admin: {
    badge: "Admin portal",
    heading: "Administrator sign in",
    subtitle: "Manage faculty, student directory, activity log, and settings",
    idLabel: "Admin ID",
    idPlaceholder: "Enter your admin ID",
    footerNote: "Authorized administrators only",
    redirectPath: "/admin",
    badgeColor: "var(--accent-ink)",
    badgeBg: "var(--accent-subtle)",
    icon: ShieldCheck,
  },
};

export function PortalLoginClient({ portalRole }: { portalRole: UserRole }) {
  const router = useRouter();
  const meta = PORTAL_COPY[portalRole];
  const Icon = meta.icon;

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockSeconds, setLockSeconds] = useState(0);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [clockDate, setClockDate] = useState("");
  const [clockTime, setClockTime] = useState("");
  const [timeFormat, setTimeFormat] = useState<"12h" | "24h">("12h");
  const [timeZone, setTimeZone] = useState("Asia/Kolkata");

  useEffect(() => {
    const s = loadSettings();
    setTheme(s.theme);
    setTimeFormat(s.timeFormat);
    setTimeZone(s.timeZone);
    document.documentElement.classList.toggle("dark", s.theme === "dark");
  }, []);

  useEffect(() => {
    const tick = () => {
      const parts = getZonedDateParts(timeZone);
      setClockDate(parts.dmy);
      setClockTime(parts.hms);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [timeZone]);

  useEffect(() => {
    if (lockSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockSeconds]);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.classList.toggle("dark", next === "dark");
    const loaded = loadSettings();
    saveSettings({ ...loaded, theme: next });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (lockSeconds > 0) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, portalRole }),
      });
      const data = (await res.json()) as {
        error?: string;
        lockSeconds?: number;
      };
      if (!res.ok) {
        if (data.lockSeconds && data.lockSeconds > 0) {
          setLockSeconds(data.lockSeconds);
        }
        setError(data.error ?? "Invalid user ID or password");
        return;
      }
      router.replace(meta.redirectPath);
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const tzLabel = getTimeZoneShortLabel(timeZone);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      <header className="h-16 px-4 sm:px-8 hairline-b flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/"
            className="h-8 px-2.5 rounded-lg surface-card hover:bg-[var(--bg-raised)] text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.6} />
            <span>Portals</span>
          </Link>
          <div className="flex items-center gap-2 min-w-0">
            <BrandMark size={28} />
            <span className="text-[14px] font-semibold truncate">
              Face Attendance
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="hidden sm:flex items-center gap-2 px-3 h-8 rounded-lg surface-card font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
            <span>{clockDate || "--/--/----"}</span>
            <span className="text-[var(--text-muted)]">|</span>
            <span className="text-[var(--text-primary)] font-medium">
              {clockTime ? formatDisplayTime(clockTime, timeFormat, true) : "--:--:--"}
            </span>
            <span className="text-[var(--accent-ink)] font-medium">{tzLabel}</span>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="h-8 px-2.5 rounded-lg surface-card hover:bg-[var(--bg-raised)] text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {theme === "dark" ? (
              <>
                <Sun className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span className="hidden sm:inline">Light</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span className="hidden sm:inline">Dark</span>
              </>
            )}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-[420px] space-y-6 animate-view-enter">
          <div className="flex flex-col items-center text-center space-y-3">
            <BrandMark size={46} />
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] font-medium"
              style={{ color: meta.badgeColor, backgroundColor: meta.badgeBg }}
            >
              <Icon className="w-3.5 h-3.5" strokeWidth={1.6} />
              <span>{meta.badge}</span>
            </span>
            <div>
              <h1 className="text-[26px] leading-[1.15] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                {meta.heading}
              </h1>
              <p className="mt-1 text-[14px] text-[var(--text-secondary)]">
                {meta.subtitle}
              </p>
            </div>
          </div>

          <form
            onSubmit={handleSubmit}
            className="p-6 sm:p-7 rounded-2xl surface-card space-y-4 shadow-[0_12px_36px_rgba(28,25,23,0.06)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]"
          >
            <div>
              <label
                htmlFor="login-username"
                className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1.5"
              >
                {meta.idLabel}
              </label>
              <input
                id="login-username"
                type="text"
                required
                autoComplete="username"
                autoFocus
                disabled={lockSeconds > 0 || loading}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={meta.idPlaceholder}
                className="w-full h-11 px-3.5 rounded-lg surface-raised font-mono text-[13px] text-[var(--text-primary)] placeholder:font-sans placeholder:text-[var(--text-muted)] outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  disabled={lockSeconds > 0 || loading}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full h-11 pl-3.5 pr-10 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" strokeWidth={1.5} />
                  ) : (
                    <Eye className="w-4 h-4" strokeWidth={1.5} />
                  )}
                </button>
              </div>
            </div>

            {error ? (
              <p
                role="alert"
                className="text-[12px] font-medium text-[var(--status-absent)] bg-[var(--status-absent-bg)] px-3 py-2.5 rounded-lg"
              >
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={loading || lockSeconds > 0}
              className="w-full h-11 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[14px] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : lockSeconds > 0 ? (
                <span>Try again in {lockSeconds}s</span>
              ) : (
                <>
                  <span>Sign in</span>
                  <ArrowRight className="w-4 h-4" strokeWidth={1.6} />
                </>
              )}
            </button>
          </form>

          <p className="text-center text-[12px] text-[var(--text-muted)]">
            {meta.footerNote}
          </p>
        </div>
      </main>

      <footer className="py-4 px-4 sm:px-8 hairline-t flex items-center justify-between gap-4 text-[12px] text-[var(--text-muted)]">
        <span>Face Attendance System Recognizer</span>
        <span className="font-mono tabular-nums">{tzLabel}</span>
      </footer>
    </div>
  );
}
