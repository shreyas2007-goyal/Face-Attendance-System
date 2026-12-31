import { neon } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

const sql = neon(url);

// Real bootstrap admin account ONLY (precomputed salted PBKDF2-SHA-256 hash; no plaintext passwords).
// Zero fake classes, zero fake students, zero fake attendance logs.
const ADMIN_SEED = {
  id: "admin-shreyas",
  username: "shreyas.admin",
  role: "admin",
  displayName: "Dr. Shreyas Goyal",
  department: "Administration",
  salt: "023e1bb04b70b3c3f1db9527476ca436",
  passwordHash: "1958d0419a24840e1666df0b93d851facafc4e3b451f179807b9e75e8dfdb76e",
};

async function main() {
  console.log("Initializing Neon Postgres schema...");

  await sql`
    CREATE TABLE IF NOT EXISTS students (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      registration TEXT UNIQUE NOT NULL,
      department TEXT NOT NULL DEFAULT '',
      branch TEXT NOT NULL DEFAULT '',
      section TEXT NOT NULL DEFAULT '',
      batch TEXT NOT NULL DEFAULT '',
      roll TEXT NOT NULL,
      class_ids TEXT[] NOT NULL DEFAULT '{}',
      registered_by_name TEXT NOT NULL,
      registered_by_role TEXT NOT NULL CHECK (registered_by_role IN ('admin', 'teacher', 'student', 'self')),
      registered_by_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'student')),
      display_name TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT '',
      linked_student_id TEXT REFERENCES students(id) ON DELETE CASCADE,
      default_entry_time TEXT,
      default_closing_time TEXT,
      must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
      salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'student')),
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`;

  await sql`
    CREATE TABLE IF NOT EXISTS login_attempts (
      key TEXT PRIMARY KEY,
      attempts INT NOT NULL DEFAULT 0,
      locked_until TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS classes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT '',
      section TEXT NOT NULL DEFAULT '',
      room TEXT NOT NULL DEFAULT '',
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      teacher_name TEXT NOT NULL,
      entry_time TEXT NOT NULL,
      closing_time TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_classes_teacher ON classes(teacher_id)`;

  await sql`
    CREATE TABLE IF NOT EXISTS face_samples (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      descriptor REAL[] NOT NULL,
      thumbnail TEXT NOT NULL,
      pose_label TEXT NOT NULL DEFAULT 'Front',
      captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_face_samples_student ON face_samples(student_id)`;

  await sql`
    CREATE TABLE IF NOT EXISTS attendance (
      id TEXT PRIMARY KEY,
      student_id TEXT REFERENCES students(id) ON DELETE SET NULL,
      student_name TEXT NOT NULL,
      class_id TEXT NOT NULL,
      class_name TEXT NOT NULL,
      teacher_id TEXT,
      teacher_name TEXT,
      attendance_date TEXT NOT NULL,
      attendance_time TEXT NOT NULL,
      scheduled_entry_time TEXT,
      closing_time TEXT,
      delta_minutes INT,
      status TEXT NOT NULL CHECK (status IN ('Present', 'Late')),
      confidence REAL,
      source TEXT NOT NULL CHECK (source IN ('webcam', 'photo', 'manual', 'student_portal')),
      created_at BIGINT NOT NULL,
      UNIQUE (student_name, attendance_date, class_id)
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_attendance_class_date ON attendance(class_id, attendance_date)`;

  await sql`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL CHECK (actor_role IN ('admin', 'teacher', 'student', 'system')),
      action TEXT NOT NULL,
      target_name TEXT,
      details TEXT NOT NULL,
      date TEXT NOT NULL,
      time TEXT NOT NULL,
      created_at BIGINT NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS app_settings (
      id TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    INSERT INTO users (id, username, role, display_name, department, salt, password_hash)
    VALUES (
      ${ADMIN_SEED.id},
      ${ADMIN_SEED.username},
      ${ADMIN_SEED.role},
      ${ADMIN_SEED.displayName},
      ${ADMIN_SEED.department},
      ${ADMIN_SEED.salt},
      ${ADMIN_SEED.passwordHash}
    )
    ON CONFLICT (username) DO NOTHING
  `;

  const counts = await sql`
    SELECT
      (SELECT COUNT(*)::int FROM users) AS users,
      (SELECT COUNT(*)::int FROM classes) AS classes,
      (SELECT COUNT(*)::int FROM students) AS students,
      (SELECT COUNT(*)::int FROM attendance) AS attendance
  `;
  console.log("Schema ready. Current row counts:", counts[0]);
}

main().catch((err) => {
  console.error("Failed to initialize database:", err);
  process.exit(1);
});
