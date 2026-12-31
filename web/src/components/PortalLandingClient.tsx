"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  GraduationCap,
  Moon,
  ShieldCheck,
  Sun,
  UserCheck,
} from "lucide-react";
import { formatDisplayTime, getTimeZoneShortLabel, getZonedDateParts } from "@/lib/date";
import { loadSettings, saveSettings } from "@/lib/settings";
import { BrandMark } from "@/components/BrandMark";

const PORTALS = [
  {
    href: "/student/login",
    title: "Student portal",
    description: "Check in with face scan, enroll Face ID, and view attendance history",
    cta: "Student sign in",
    icon: GraduationCap,
    color: "var(--status-late)",
    bg: "var(--status-late-bg)",
  },
  {
    href: "/teacher/login",
    title: "Faculty portal",
    description: "Set class schedules, manage cutoff times, and run live recognition",
    cta: "Faculty sign in",
    icon: UserCheck,
    color: "var(--status-present)",
    bg: "var(--status-present-bg)",
  },
  {
    href: "/admin/login",
    title: "Admin portal",
    description: "Manage faculty accounts, student directory, activity log, and settings",
    cta: "Admin sign in",
    icon: ShieldCheck,
    color: "var(--accent-ink)",
    bg: "var(--accent-subtle)",
  },
];

export function PortalLandingClient() {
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

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.classList.toggle("dark", next === "dark");
    const loaded = loadSettings();
    saveSettings({ ...loaded, theme: next });
  };

  const tzLabel = getTimeZoneShortLabel(timeZone);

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

      <main className="flex-1 w-full max-w-[1040px] mx-auto px-4 sm:px-8 py-14 flex flex-col justify-center">
        <div className="max-w-xl space-y-3 mb-10">
          <BrandMark size={48} />
          <h1 className="pt-2 text-[32px] sm:text-[40px] leading-[1.08] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
            Face Attendance System
          </h1>
          <p className="text-[15px] leading-relaxed text-[var(--text-secondary)]">
            Choose your sign-in portal to continue. Each role uses its own separate login page and workspace
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {PORTALS.map((portal) => {
            const Icon = portal.icon;
            return (
              <Link
                key={portal.href}
                href={portal.href}
                className="group p-6 rounded-2xl surface-card hover:border-[var(--accent)] transition-colors flex flex-col justify-between gap-6"
              >
                <div className="space-y-4">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center"
                    style={{ color: portal.color, backgroundColor: portal.bg }}
                  >
                    <Icon className="w-5 h-5" strokeWidth={1.6} />
                  </div>
                  <div>
                    <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">
                      {portal.title}
                    </h2>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      {portal.description}
                    </p>
                  </div>
                </div>
                <div className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--accent-ink)] group-hover:translate-x-0.5 transition-transform">
                  <span>{portal.cta}</span>
                  <ArrowRight className="w-4 h-4" strokeWidth={1.6} />
                </div>
              </Link>
            );
          })}
        </div>
      </main>

      <footer className="py-4 px-4 sm:px-8 hairline-t flex items-center justify-between gap-4 text-[12px] text-[var(--text-muted)]">
        <span>Face Attendance System Recognizer</span>
        <span>By Shreyas Goyal</span>
      </footer>
    </div>
  );
}
