"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, Loader2, Moon, Sun } from "lucide-react";
import type { SafeUser } from "@/types/attendance";
import { authenticateUser } from "@/lib/db";
import { formatDisplayTime } from "@/lib/date";
import { BrandMark } from "@/components/BrandMark";

const LOCKOUT_KEY = "fasr_lockout_v1";
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 30_000;

interface LockoutState {
  attempts: number;
  until: number;
}

function readLockout(): LockoutState {
  if (typeof window === "undefined") return { attempts: 0, until: 0 };
  try {
    const raw = window.sessionStorage.getItem(LOCKOUT_KEY);
    if (!raw) return { attempts: 0, until: 0 };
    const parsed = JSON.parse(raw) as Partial<LockoutState>;
    return {
      attempts: typeof parsed.attempts === "number" ? parsed.attempts : 0,
      until: typeof parsed.until === "number" ? parsed.until : 0,
    };
  } catch {
    return { attempts: 0, until: 0 };
  }
}

function writeLockout(state: LockoutState) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(LOCKOUT_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage restriction
  }
}

interface AuthScreenProps {
  clockDate: string;
  clockTime: string;
  timeFormat: "12h" | "24h";
  tzLabel: string;
  timeZone?: string;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onAuthenticated: (user: SafeUser) => Promise<void>;
  onToast: (message: string, kind: "success" | "error" | "info") => void;
}

export function AuthScreen({
  clockDate,
  clockTime,
  timeFormat,
  tzLabel,
  theme,
  onToggleTheme,
  onAuthenticated,
  onToast,
}: AuthScreenProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockSeconds, setLockSeconds] = useState(0);

  useEffect(() => {
    const check = () => {
      const state = readLockout();
      const rem = Math.max(0, Math.ceil((state.until - Date.now()) / 1000));
      setLockSeconds(rem);
    };
    check();
    const timer = window.setInterval(check, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const current = readLockout();
    if (current.until > Date.now()) {
      const rem = Math.ceil((current.until - Date.now()) / 1000);
      setLockSeconds(rem);
      setError(`Too many failed attempts. Wait ${rem}s before trying again.`);
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const user = await authenticateUser(username, password);
      writeLockout({ attempts: 0, until: 0 });
      setLockSeconds(0);
      await onAuthenticated(user);
      onToast(`Signed in as ${user.displayName}`, "success");
    } catch (err) {
      const nextAttempts = current.attempts + 1;
      if (nextAttempts >= MAX_ATTEMPTS) {
        writeLockout({ attempts: 0, until: Date.now() + LOCKOUT_MS });
        setLockSeconds(Math.ceil(LOCKOUT_MS / 1000));
        setError("Too many failed attempts. Sign-in paused for 30 seconds.");
      } else {
        writeLockout({ attempts: nextAttempts, until: 0 });
        setError(err instanceof Error ? err.message : "Sign in failed");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      <header className="h-16 px-4 sm:px-8 hairline-b flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandMark size={30} />
          <div className="min-w-0">
            <div className="text-[14px] font-semibold leading-tight truncate">
              Face Attendance
            </div>
            <div className="text-[12px] leading-tight text-[var(--text-muted)] truncate">
              System Recognizer
            </div>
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
            onClick={onToggleTheme}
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
            <BrandMark size={48} />
            <div>
              <h1 className="text-[26px] leading-[1.15] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                Face Attendance
              </h1>
              <p className="mt-1 text-[14px] text-[var(--text-secondary)]">
                Sign in with your campus account to continue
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
                User ID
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
                placeholder="Enter your user ID or registration no."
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
            Contact your administrator or faculty office to receive login credentials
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
