"use client";

import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  GraduationCap,
  Loader2,
  ShieldCheck,
  UserCheck,
  UserPlus,
} from "lucide-react";
import type { SafeUser, UserRole } from "@/types/attendance";
import { DEMO_CREDENTIALS_HINT, authenticateUser, registerSelfStudent } from "@/lib/db";
import { formatDisplayTime } from "@/lib/date";

interface AuthScreenProps {
  clockDate: string;
  clockTime: string;
  timeFormat: "12h" | "24h";
  tzLabel: string;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onAuthenticated: (user: SafeUser) => Promise<void>;
  onToast: (message: string, kind: "success" | "error" | "info") => void;
}

const ROLE_META: Record<
  UserRole,
  { title: string; subtitle: string; icon: typeof ShieldCheck }
> = {
  student: {
    title: "Student",
    subtitle: "Enter your class and verify attendance with face scan",
    icon: GraduationCap,
  },
  teacher: {
    title: "Teacher",
    subtitle: "Manage your class schedule, cutoff times, and student turnout",
    icon: UserCheck,
  },
  admin: {
    title: "Admin",
    subtitle: "Full oversight of students, teachers, audit logs, and all portals",
    icon: ShieldCheck,
  },
};

const EMPTY_REG = {
  name: "",
  registration: "",
  roll: "",
  department: "",
  branch: "",
  section: "",
  batch: "",
  password: "",
};

function BrandMark() {
  return (
    <svg width="32" height="32" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <rect x="1" y="1" width="26" height="26" rx="7" fill="#2563EB" />
      <path
        d="M8.5 11.5V9.5C8.5 8.95 8.95 8.5 9.5 8.5H11.5M16.5 8.5H18.5C19.05 8.5 19.5 8.95 19.5 9.5V11.5M19.5 16.5V18.5C19.5 19.05 19.05 19.5 18.5 19.5H16.5M11.5 19.5H9.5C8.95 19.5 8.5 19.05 8.5 18.5V16.5"
        stroke="white"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle cx="14" cy="12.6" r="2.1" fill="white" />
      <path
        d="M10.7 17.2C11.35 15.85 12.55 15.2 14 15.2C15.45 15.2 16.65 15.85 17.3 17.2"
        stroke="white"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function AuthScreen({
  clockDate,
  clockTime,
  timeFormat,
  tzLabel,
  timeZone = "Asia/Kolkata",
  theme,
  onToggleTheme,
  onAuthenticated,
  onToast,
}: AuthScreenProps & { timeZone?: string }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [selectedRole, setSelectedRole] = useState<UserRole>("student");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [regForm, setRegForm] = useState(EMPTY_REG);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await authenticateUser(username, password, selectedRole);
      await onAuthenticated(user);
      onToast(`Signed in as ${user.displayName}`, "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed");
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { user } = await registerSelfStudent({
        ...regForm,
        timeZone,
      });
      await onAuthenticated(user);
      onToast("Student account created. Enroll your face inside My face ID", "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  const handleDemoFill = (role: UserRole, demoUser: string, demoPass: string) => {
    setMode("login");
    setSelectedRole(role);
    setUsername(demoUser);
    setPassword(demoPass);
    setError(null);
  };

  const ActiveIcon = ROLE_META[selectedRole].icon;

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      <header className="h-16 px-4 sm:px-8 hairline-b flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandMark />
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
            className="h-8 px-3 rounded-lg surface-card hover:bg-[var(--bg-raised)] text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {theme === "dark" ? "Light" : "Dark"}
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-8 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left brand & portal overview */}
        <section className="lg:col-span-6 space-y-6">
          <div className="space-y-3">
            <h1 className="text-[32px] sm:text-[40px] leading-[1.08] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
              Role-separated face attendance portals
            </h1>
            <p className="text-[15px] leading-relaxed text-[var(--text-secondary)] max-w-lg">
              Separate workspaces for students, teachers, and administrators — each teacher controls their own schedule and cutoff time while admins audit every registration and entry
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 max-w-lg">
            {(["student", "teacher", "admin"] as const).map((role) => {
              const Icon = ROLE_META[role].icon;
              const isSelected = selectedRole === role && mode === "login";
              return (
                <button
                  key={role}
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setSelectedRole(role);
                    setError(null);
                  }}
                  className={`p-4 rounded-xl text-left flex items-start gap-3.5 transition-colors cursor-pointer border ${
                    isSelected
                      ? "bg-[var(--bg-surface)] border-[var(--accent)]"
                      : "surface-card hover:bg-[var(--bg-raised)] border-[var(--border-hairline)]"
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      isSelected
                        ? "bg-[var(--accent)] text-white"
                        : "surface-raised text-[var(--text-muted)]"
                    }`}
                  >
                    <Icon className="w-4 h-4" strokeWidth={1.6} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium text-[var(--text-primary)]">
                      {ROLE_META[role].title} portal
                    </div>
                    <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                      {ROLE_META[role].subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right login / self-register card */}
        <section className="lg:col-span-6 space-y-4">
          <div className="p-6 rounded-2xl surface-card space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="inline-flex p-1 rounded-xl surface-raised">
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setError(null);
                  }}
                  className={`px-3.5 py-1.5 text-[12px] rounded-lg transition-colors cursor-pointer ${
                    mode === "login"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("register");
                    setError(null);
                  }}
                  className={`px-3.5 py-1.5 text-[12px] rounded-lg transition-colors cursor-pointer ${
                    mode === "register"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Student register
                </button>
              </div>
              {mode === "login" ? (
                <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--accent-ink)]">
                  <ActiveIcon className="w-3.5 h-3.5" strokeWidth={1.6} />
                  <span>{ROLE_META[selectedRole].title}</span>
                </span>
              ) : null}
            </div>

            {mode === "login" ? (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl surface-raised">
                  {(["student", "teacher", "admin"] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        setSelectedRole(r);
                        setError(null);
                      }}
                      className={`py-1.5 text-[12px] rounded-lg transition-colors cursor-pointer capitalize ${
                        selectedRole === r
                          ? "bg-[var(--accent)] text-white font-medium"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>

                <div>
                  <label
                    htmlFor="login-username"
                    className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                  >
                    {selectedRole === "student" ? "Registration number / username" : "Username"}
                  </label>
                  <input
                    id="login-username"
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={
                      selectedRole === "admin"
                        ? "admin"
                        : selectedRole === "teacher"
                          ? "teacher1"
                          : "24CSE001"
                    }
                    className="w-full h-10 px-3 rounded-lg surface-raised font-mono text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Password
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full h-10 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                  />
                </div>

                {error ? (
                  <p className="text-[12px] text-[var(--status-absent)] bg-[var(--status-absent-bg)] px-3 py-2 rounded-lg">
                    {error}
                  </p>
                ) : null}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-10 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>Sign in to {ROLE_META[selectedRole].title} portal</span>
                      <ArrowRight className="w-4 h-4" strokeWidth={1.6} />
                    </>
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={handleRegisterSubmit} className="space-y-3">
                <p className="text-[12px] text-[var(--text-muted)]">
                  Self-registration creates a Student-only account and logs your details for admin review
                </p>
                <div>
                  <label
                    htmlFor="reg-name"
                    className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Full name *
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    value={regForm.name}
                    onChange={(e) => setRegForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Riya Verma"
                    className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="reg-no"
                      className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                    >
                      Registration no *
                    </label>
                    <input
                      id="reg-no"
                      type="text"
                      required
                      value={regForm.registration}
                      onChange={(e) =>
                        setRegForm((f) => ({ ...f, registration: e.target.value }))
                      }
                      placeholder="24CSE099"
                      className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[12px] text-[var(--text-primary)] outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="reg-roll"
                      className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                    >
                      Roll number *
                    </label>
                    <input
                      id="reg-roll"
                      type="text"
                      required
                      value={regForm.roll}
                      onChange={(e) => setRegForm((f) => ({ ...f, roll: e.target.value }))}
                      placeholder="42"
                      className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[12px] text-[var(--text-primary)] outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    aria-label="Department"
                    value={regForm.department}
                    onChange={(e) =>
                      setRegForm((f) => ({ ...f, department: e.target.value }))
                    }
                    placeholder="Department (CSE)"
                    className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                  />
                  <input
                    type="text"
                    aria-label="Branch"
                    value={regForm.branch}
                    onChange={(e) => setRegForm((f) => ({ ...f, branch: e.target.value }))}
                    placeholder="Branch (AI & ML)"
                    className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    aria-label="Section"
                    value={regForm.section}
                    onChange={(e) => setRegForm((f) => ({ ...f, section: e.target.value }))}
                    placeholder="Section (A)"
                    className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                  />
                  <input
                    type="text"
                    aria-label="Batch"
                    value={regForm.batch}
                    onChange={(e) => setRegForm((f) => ({ ...f, batch: e.target.value }))}
                    placeholder="Batch (2024-28)"
                    className="w-full h-9 px-3 rounded-lg surface-raised font-mono text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="reg-password"
                    className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Create password (6+ characters) *
                  </label>
                  <input
                    id="reg-password"
                    type="password"
                    required
                    minLength={6}
                    value={regForm.password}
                    onChange={(e) => setRegForm((f) => ({ ...f, password: e.target.value }))}
                    placeholder="Choose a password"
                    className="w-full h-9 px-3 rounded-lg surface-raised text-[13px] text-[var(--text-primary)] outline-none"
                  />
                </div>

                {error ? (
                  <p className="text-[12px] text-[var(--status-absent)] bg-[var(--status-absent-bg)] px-3 py-2 rounded-lg">
                    {error}
                  </p>
                ) : null}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-10 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <UserPlus className="w-4 h-4" strokeWidth={1.6} />
                      <span>Create student account</span>
                    </>
                  )}
                </button>
              </form>
            )}
          </div>

          {/* Demo credentials card for testing all 3 portals */}
          <div className="p-4 rounded-xl surface-card space-y-2.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium text-[var(--text-primary)]">
                Starter credentials (local IndexedDB demo)
              </span>
              <span className="text-[var(--text-muted)]">Click to autofill</span>
            </div>
            <div className="divide-y divide-[var(--border-hairline)]">
              {DEMO_CREDENTIALS_HINT.map((cred) => (
                <div
                  key={cred.username}
                  className="py-2 flex items-center justify-between gap-3 text-[12px]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-[var(--text-primary)]">
                        {cred.label}
                      </span>
                      <span className="font-mono text-[var(--text-muted)]">
                        {cred.username} / {cred.passwordHint}
                      </span>
                    </div>
                    <div className="text-[var(--text-muted)] truncate">{cred.note}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleDemoFill(cred.role, cred.username, cred.passwordHint)
                    }
                    className="h-7 px-2.5 rounded-md surface-raised hover:bg-[var(--accent)] hover:text-white text-[12px] font-medium text-[var(--text-primary)] shrink-0 transition-colors cursor-pointer"
                  >
                    Use
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
