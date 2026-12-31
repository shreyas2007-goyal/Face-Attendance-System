"use client";

import { useState, type ReactNode } from "react";
import {
  BookOpen,
  Camera,
  ClipboardList,
  Clock,
  LayoutDashboard,
  Menu,
  Moon,
  Settings2,
  Sun,
  Users,
  X,
} from "lucide-react";
import type { AppTab, ClassSession, TimeFormat } from "@/types/attendance";
import {
  evaluateClassWindow,
  formatDisplayTime,
  getTimeZoneShortLabel,
} from "@/lib/date";

interface AppShellProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  clockDate: string;
  clockTime: string;
  timeZone: string;
  timeFormat: TimeFormat;
  onToggleTimeFormat: () => void;
  activeClass: ClassSession | null;
  fallbackEntryTime: string;
  fallbackClosingTime: string;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  enrolledCount: number;
  studentCount: number;
  classCount: number;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "recognize", label: "Live recognition", icon: Camera },
  { id: "classes", label: "Classes", icon: BookOpen },
  { id: "students", label: "Students", icon: Users },
  { id: "attendance", label: "Attendance", icon: ClipboardList },
  { id: "settings", label: "Engine & settings", icon: Settings2 },
];

const TAB_TITLES: Record<AppTab, string> = {
  overview: "Overview",
  recognize: "Live recognition",
  classes: "Classes",
  students: "Students",
  attendance: "Attendance",
  settings: "Engine & settings",
};

function BrandMark() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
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

export function AppShell({
  activeTab,
  onTabChange,
  clockDate,
  clockTime,
  timeZone,
  timeFormat,
  onToggleTimeFormat,
  activeClass,
  fallbackEntryTime,
  fallbackClosingTime,
  theme,
  onToggleTheme,
  enrolledCount,
  studentCount,
  classCount,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const entryTime = activeClass?.entryTime ?? fallbackEntryTime;
  const closingTime = activeClass?.closingTime ?? fallbackClosingTime;
  const windowInfo = evaluateClassWindow(entryTime, closingTime, timeZone);
  const tzShort = getTimeZoneShortLabel(timeZone);
  const isPresentWindow = windowInfo.status === "Present";

  const handleNavClick = (tab: AppTab) => {
    onTabChange(tab);
    setMobileOpen(false);
  };

  return (
    <div className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-[252px] shrink-0 flex flex-col bg-[var(--bg-sidebar)] hairline-r transition-transform duration-200 ease-ui lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between hairline-b">
          <button
            type="button"
            onClick={() => handleNavClick("overview")}
            className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
          >
            <BrandMark />
            <div className="min-w-0">
              <div className="text-[14px] font-semibold leading-tight text-[var(--text-primary)] truncate">
                Face Attendance
              </div>
              <div className="text-[12px] leading-tight text-[var(--text-muted)] truncate">
                System Recognizer
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-raised)]"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 overflow-y-auto" aria-label="Primary">
          <div className="px-2.5 pb-2 text-[12px] font-medium text-[var(--text-muted)]">
            Workspace
          </div>
          <ul className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const count =
                item.id === "students"
                  ? studentCount
                  : item.id === "classes"
                    ? classCount
                    : 0;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    aria-current={isActive ? "page" : undefined}
                    className={`w-full h-9 px-2.5 rounded-lg flex items-center gap-2.5 text-[13px] transition-colors duration-150 ease-ui cursor-pointer ${
                      isActive
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium border border-[var(--border-hairline)] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-raised)] font-normal border border-transparent"
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? "text-[var(--accent-ink)]" : "text-[var(--text-muted)]"
                      }`}
                      strokeWidth={1.5}
                    />
                    <span className="truncate">{item.label}</span>
                    {count > 0 ? (
                      <span className="ml-auto font-mono text-[12px] text-[var(--text-muted)] tabular-nums">
                        {count}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Active class entry & cutoff window (signature detail) */}
          <button
            type="button"
            onClick={() => handleNavClick(activeClass ? "recognize" : "classes")}
            className="mt-6 w-full p-3.5 rounded-xl surface-card hover:bg-[var(--bg-raised)] text-left transition-colors duration-150 ease-ui cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                <Clock className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span className="truncate">
                  {activeClass ? activeClass.name : "Entry window"}
                </span>
              </span>
              <span
                className="inline-flex items-center gap-1.5 shrink-0"
                style={{
                  color: isPresentWindow ? "var(--status-present)" : "var(--status-late)",
                }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: isPresentWindow
                      ? "var(--status-present)"
                      : "var(--status-late)",
                  }}
                />
                {isPresentWindow ? "Present" : "Late"}
              </span>
            </div>
            <div className="mt-2 font-mono text-[13px] font-medium tabular-nums text-[var(--text-primary)]">
              {formatDisplayTime(entryTime, timeFormat, false)} → {formatDisplayTime(closingTime, timeFormat, false)}
            </div>
            <p className="mt-1 text-[12px] text-[var(--text-muted)] tabular-nums">
              {windowInfo.label} · {tzShort}
            </p>
          </button>
        </nav>

        <div className="p-3 hairline-t space-y-2.5">
          <div className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center justify-between text-[12px]">
            <span className="text-[var(--text-muted)]">Faces enrolled</span>
            <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
              {enrolledCount}/{studentCount}
            </span>
          </div>
          <div className="px-2.5 flex items-center justify-between text-[12px] text-[var(--text-muted)]">
            <span>By Shreyas Goyal</span>
            <a
              href="https://github.com/shreyas2007-goyal/Face-Attendance-System"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              GitHub
            </a>
          </div>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 bg-[var(--bg-canvas)] hairline-b">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-raised)]"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" strokeWidth={1.5} />
            </button>
            <h1 className="text-[15px] font-medium text-[var(--text-primary)] truncate">
              {TAB_TITLES[activeTab]}
            </h1>
            {activeClass ? (
              <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 h-7 rounded-lg surface-card text-[12px] text-[var(--text-secondary)] font-mono tabular-nums truncate max-w-[300px]">
                <span className="font-sans text-[var(--text-primary)] font-medium truncate">
                  {activeClass.name}
                </span>
                <span className="text-[var(--text-muted)]">
                  {formatDisplayTime(activeClass.entryTime, timeFormat, false)}–{formatDisplayTime(activeClass.closingTime, timeFormat, false)}
                </span>
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleTimeFormat}
              title={`Switch to ${timeFormat === "12h" ? "24-hour" : "12-hour AM/PM"} clock`}
              className="hidden sm:flex items-center gap-2 px-3 h-8 rounded-lg surface-card hover:bg-[var(--bg-raised)] font-mono text-[12px] text-[var(--text-secondary)] tabular-nums transition-colors cursor-pointer"
            >
              <span>{clockDate || "--/--/----"}</span>
              <span className="text-[var(--text-muted)]">|</span>
              <span className="text-[var(--text-primary)] font-medium">
                {clockTime ? formatDisplayTime(clockTime, timeFormat, true) : "--:--:--"}
              </span>
              <span className="text-[var(--accent-ink)] font-medium">{tzShort}</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className="h-8 px-2.5 rounded-lg surface-card hover:bg-[var(--bg-raised)] text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors duration-150 ease-ui cursor-pointer"
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            >
              {theme === "dark" ? (
                <>
                  <Sun className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span className="hidden md:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span className="hidden md:inline">Dark</span>
                </>
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {children}
        </main>
      </div>
    </div>
  );
}
