# Face Attendance System Recognizer — Web UI

Production web interface for the Python **Face Attendance System** (`shreyas2007-goyal/Face-Attendance-System`), built with Next.js App Router, TypeScript, Tailwind CSS v4, Recharts, Lucide icons, and `@vladmandic/face-api`.

## Features

- **Overview Dashboard**: Class-wise filter chips, live KPI cards (`Total students`, `Present today`, `Absent today`, `Late today`), 7-day stacked attendance chart, class-wise turnout table, recent check-ins with exact entry times and arrival deltas, and sample cohort preview.
- **Classes & Entry Schedules**: Create, edit, and delete classes/lectures with subject code, department, section, room/lab, scheduled **entry time**, and **late cutoff**. Each class tracks its own live window status (`Upcoming`, `Open`, `Late`) and duplicate-free daily attendance.
- **Projector-Ready Live Recognition**: Adaptive `requestAnimationFrame` inference loop (`TinyFaceDetector 320px/416px` or `SSD MobileNetV1`), live FPS/latency telemetry, Web Audio confirmation chime, **fullscreen Projector View** (`P` shortcut) with high-contrast classroom banner and recent check-ins ticker, **match-only-active-class** filter, and optional **4-digit SHA-256 PIN lock**.
- **Students & Face Enrollment**: Full 7-field registration schema (`name`, `registration`, `department`, `branch`, `section`, `batch`, `roll`), multi-class assignment, search/filters, and multi-angle **224x224** face dataset capture modal (`10`, `25`, or `50` samples via webcam or photo upload).
- **Attendance Records & CSV Export**: Class, date, status, and search filters showing `Student Name`, `Class`, `Date`, `Entry Time`, `Delta`, and `Status`, manual entry modal with actual entry time picker, and formula-safe CSV export.
- **Privacy & Local Persistence**: Neural models load from this app's own origin (`public/models/`). Camera frames, 224x224 thumbnails, 128-D descriptors, classes, and attendance logs persist locally in IndexedDB v2 with JSON backup/restore (backward-compatible with v1 backups).

## Local Development

```bash
npm install
npm run dev
```

## Production Build

```bash
npm run typecheck
npm run build
npm run start
```
