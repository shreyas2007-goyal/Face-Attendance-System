# Face Attendance System Recognizer — Web UI

Production web interface for the Python **Face Attendance System** (`shreyas2007-goyal/Face-Attendance-System`), built with Next.js App Router, TypeScript, Tailwind CSS v4, Recharts, Lucide icons, and `@vladmandic/face-api`.

## 3 Role-Based Portals

- **Admin Portal (`admin`)** — Full access to **Admin + Teacher + Student portals**: inspect all students (registration fields, registrar, face crops, attendance history), create/edit/delete teacher accounts with individual entry & cutoff schedules, view every class and attendance record, review the complete **Audit Log**, switch into Teacher/Student portal views, and manage settings & backups.
- **Teacher Portal (`teacher1`, `teacher2`)** — Isolated to that teacher's own classes and students. Each teacher maintains separate **Entry Time** and **Late Cutoff** schedules, runs live/projector webcam scanning with optional PIN lock, marks manual entries, registers students into their classes, and exports CSV reports.
- **Student Portal (`24CSE001` or self-register)** — Isolated to the logged-in student only. Enter enrolled classes (or join available ones), verify attendance via live face scan or photo check-in matched strictly against their own 128-D descriptors, enroll/update their Face ID, view their own attendance history & CSV, and change their password.

### Starter Demo Credentials (Local IndexedDB Prototype)

Passwords are stored locally using random 16-byte salts and **PBKDF2-HMAC-SHA-256 (100,000 iterations)** via Web Crypto API:

| Role | Username | Password | Scope |
| --- | --- | --- | --- |
| Admin | `admin` | `admin@2026` | Full access (Admin + Teacher + Student) |
| Teacher 1 | `teacher1` | `teach@2026` | Prof. Anjali Verma (`09:00 AM → 09:15 AM IST`) |
| Teacher 2 | `teacher2` | `teach@2026` | Prof. Rajesh Nair (`10:15 AM → 10:30 AM IST`) |
| Student | `24CSE001` | `stud@2026` | Aarav Sharma (Student portal only) |

> **Security Note:** This live deployment stores accounts, face embeddings, and attendance records strictly inside the browser's IndexedDB (zero external server uploads). For multi-device campus production use with server-enforced authentication, connect a backend database/auth provider (e.g., Supabase, Neon Postgres, or Firebase Auth).

## Key Features

- **Standard Time (IST `Asia/Kolkata`)** anchored live clock with instant **12h AM/PM ↔ 24h** toggle in the header & Settings
- **Class-wise Schedules & Entry Time Delta** with per-class duplicate guard (`studentName + date + classId`)
- **Projector / Fullscreen Classroom Scanner** (`P` shortcut) with adaptive `requestAnimationFrame` inference (`Tiny 320px/416px` or `SSD MobileNetV1`), confirmation chime, and optional **4-digit SHA-256 PIN lock**
- **Formula-safe CSV Export** (`Student Name, Class, Date, Entry Time, Class Window, Delta, Status`)
