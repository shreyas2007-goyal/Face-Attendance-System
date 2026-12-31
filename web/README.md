# Face Attendance System Recognizer — Web UI

Production web interface for the Python **Face Attendance System** (`shreyas2007-goyal/Face-Attendance-System`), backed by **Neon Serverless Postgres** with separate role-based login portals and server-side authentication.

## Separate Login Portals

Each role has its own dedicated login page and server-protected workspace:

- **Landing Portal Selector (`/`)** — Choose Student, Faculty, or Admin sign-in
- **Student Portal (`/student/login` → `/student`)** — Strictly accepts student credentials. View enrolled classes, join available classes, enroll Face ID (20 multi-angle photos by default), mark verified attendance, view personal history & CSV, and update password.
- **Faculty Portal (`/teacher/login` → `/teacher`)** — Strictly accepts faculty credentials. Scoped to the faculty member's own classes, students, and attendance records, with per-class entry/cutoff schedules, live/projector webcam scanning, manual marking, student provisioning, and CSV export.
- **Admin Portal (`/admin/login` → `/admin`)** — Strictly accepts administrator credentials. Manages faculty accounts and default cutoffs, student directory, all classes, attendance logs, activity log, global settings, and Postgres backups.

## Architecture & Security

- **Real Database:** Neon Serverless Postgres (`@neondatabase/serverless`) with parameterized SQL queries, schema initialized via `scripts/init-db.mjs` with zero fake students, classes, or attendance logs.
- **Server-Side Sessions & RBAC:** Random opaque tokens stored as SHA-256 hashes in the `sessions` table and delivered via `HttpOnly; SameSite=Lax; Secure` cookies. Every API route verifies the session and role strictly on the server.
- **Password Hashing & Lockout:** Salted **PBKDF2-HMAC-SHA-256 (100,000 iterations)** verified with `crypto.timingSafeEqual`. Failed sign-in attempts are tracked in Postgres (`login_attempts`) with a 30-second lockout after 5 failures.
- **Authoritative Server Clock:** Student check-ins compute `Present`/`Late` status and arrival delta on the server against the class's database entry/cutoff window. Duplicate attendance per student, class, and date is prevented by a Postgres `UNIQUE` constraint.
- **Closed Provisioning:** Public student self-registration is disabled. Accounts are provisioned by administrators or faculty.
