# Face Attendance System Recognizer — Web UI

Web interface for the Python **Face Attendance System** (`shreyas2007-goyal/Face-Attendance-System`), built with Next.js App Router, TypeScript, Tailwind CSS v4, Recharts, Lucide icons, and `@vladmandic/face-api`.

## Role-Based Views

- **Admin** — Manages students (registration details, registrar, face samples, attendance history), faculty accounts with individual entry and late cutoff schedules, all classes, attendance logs, the activity log, and local backups. Can switch into Teacher and Student views for review.
- **Teacher** — Scoped to the logged-in faculty member's own classes, students, and attendance records. Supports per-class entry and late cutoff times, live/projector webcam scanning with optional PIN lock, manual entries, student provisioning, and CSV export.
- **Student** — Scoped strictly to the logged-in student's profile, enrolled classes, Face ID dataset, and personal attendance history. Supports face verification check-in via webcam or uploaded photo.

## Authentication & Privacy

- Accounts are verified locally using salted **PBKDF2-HMAC-SHA-256 (100,000 iterations)** hashes via the Web Crypto API.
- Sign-in credentials are not exposed in the UI or stored as plaintext in source code. Public student self-registration is disabled; accounts are provisioned by administrators or faculty.
- Repeated failed sign-in attempts trigger a temporary 30-second lockout.
- **Storage Note:** This deployment stores accounts, face embeddings, and attendance records inside the browser's IndexedDB with zero external server uploads. For multi-device campus enforcement with centralized auth, connect a backend database and auth service (e.g., Supabase, Neon Postgres, or Firebase Auth).

## Key Features

- **Standard Time (IST `Asia/Kolkata`)** live clock with instant **12h AM/PM ↔ 24h** toggle
- **Class-wise Schedules & Entry Delta** with duplicate attendance prevention per student, class, and date
- **Multi-Angle Face Enrollment** capturing 20 photos by default (`20 | 35 | 50`) with face quality filtering
- **Projector / Fullscreen Classroom Scanner** (`P` shortcut) with adaptive detection (`Tiny 320px/416px` or `SSD MobileNetV1`), optional confirmation chime, and optional **4-digit SHA-256 PIN lock**
- **Formula-Safe CSV Export** for attendance records and student rosters
