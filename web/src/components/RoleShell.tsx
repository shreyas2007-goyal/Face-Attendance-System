"use client";

import { useState, type ReactNode } from "react";
import {
  LogOut,
  Menu,
  Moon,
  Sun,
  X,
  type LucideIcon,
} from "lucide-react";
import type { PortalMode, SafeUser, TimeFormat } from "@/types/attendance";
import { formatDisplayTime, getTimeZoneShortLabel } from "@/lib/date";

export interface ShellNavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  count?: number;
}

interface RoleShellProps {
  user: SafeUser;
  portalMode: PortalMode;
  onPortalModeChange?: (mode: PortalMode) => void; // Admin only
  navItems: ShellNavItem[];
  activeNavId: string;
  onNavChange: (id: string) => void;
  pageTitle: string;
  contextChip?: string;
  sidebarCard?: ReactNode;
  clockDate: string;
  clockTime: string;
  timeZone: string;
  timeFormat: TimeFormat;
  onToggleTimeFormat: () => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onSignOut: () => void;
  children: ReactNode;
}

function BrandMark() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true" className="shrink-0">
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

const ROLE_COLORS: Record<SafeUser["role"], { color: string; bg: string; label: string }> = {
  admin: {
    color: "var(--accent-ink)",
    bg: "var(--accent-subtle)",
    label: "Admin",
  },
  teacher: {
    color: "var(--status-present)",
    bg: "var(--status-present-bg)",
    label: "Teacher",
  },
  student: {
    color: "var(--status-late)",
    bg: "var(--status-late-bg)",
    label: "Student",
  },
};

export function RoleShell({
  user,
  portalMode,
  onPortalModeChange,
  navItems,
  activeNavId,
  onNavChange,
  pageTitle,
  contextChip,
  sidebarCard,
  clockDate,
  clockTime,
  timeZone,
  timeFormat,
  onToggleTimeFormat,
  theme,
  onToggleTheme,
  onSignOut,
  children,
}: RoleShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const tzShort = getTimeZoneShortLabel(timeZone);
  const badge = ROLE_COLORS[user.role];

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
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-[256px] shrink-0 flex flex-col bg-[var(--bg-sidebar)] hairline-r transition-transform duration-200 ease-ui lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between hairline-b">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandMark />
            <div className="min-w-0">
              <div className="text-[14px] font-semibold leading-tight text-[var(--text-primary)] truncate">
                Face Attendance
              </div>
              <div className="text-[12px] leading-tight text-[var(--text-muted)] truncate capitalize">
                {portalMode} portal
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-raised)]"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Admin-only portal switcher */}
        {user.role === "admin" && onPortalModeChange ? (
          <div className="px-3 pt-3">
            <div className="px-1 pb-1.5 text-[12px] font-medium text-[var(--text-muted)]">
              Switch portal
            </div>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl surface-raised">
              {(["admin", "teacher", "student"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    onPortalModeChange(m);
                    setMobileOpen(false);
                  }}
                  className={`py-1 text-[12px] rounded-lg capitalize transition-colors cursor-pointer ${
                    portalMode === m
                      ? "bg-[var(--accent)] text-white font-medium"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <nav className="flex-1 px-3 py-4 overflow-y-auto" aria-label="Portal navigation">
          <div className="px-2.5 pb-2 text-[12px] font-medium text-[var(--text-muted)] capitalize">
            {portalMode} menu
          </div>
          <ul className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeNavId === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onNavChange(item.id);
                      setMobileOpen(false);
                    }}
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
                    {typeof item.count === "number" && item.count > 0 ? (
                      <span className="ml-auto font-mono text-[12px] text-[var(--text-muted)] tabular-nums">
                        {item.count}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>

          {sidebarCard ? <div className="mt-5">{sidebarCard}</div> : null}
        </nav>

        <div className="p-3 hairline-t space-y-2.5">
          <div className="p-2.5 rounded-xl surface-card space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                  {user.displayName}
                </div>
                <div className="font-mono text-[12px] text-[var(--text-muted)] truncate">
                  @{user.username}
                </div>
              </div>
              <span
                className="px-2 py-0.5 rounded-md text-[12px] font-medium shrink-0"
                style={{ color: badge.color, backgroundColor: badge.bg }}
              >
                {badge.label}
              </span>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="w-full h-8 px-2.5 rounded-lg surface-raised hover:bg-[var(--status-absent-bg)] text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--status-absent)] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Sign out</span>
            </button>
          </div>
          <div className="px-2 flex items-center justify-between text-[12px] text-[var(--text-muted)]">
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
              {pageTitle}
            </h1>
            {contextChip ? (
              <span className="hidden md:inline-flex items-center px-2.5 h-7 rounded-lg surface-card font-mono text-[12px] text-[var(--text-secondary)] truncate max-w-[300px]">
                {contextChip}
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
              className="h-8 px-2.5 rounded-lg surface-card hover:bg-[var(--bg-raised)] text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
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
