import type { AuthSession, SafeUser, UserAccount } from "@/types/attendance";

const SESSION_KEY = "fasr_session_v1";
const PBKDF2_ITERATIONS = 100_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.length % 2 === 0 ? hex : `0${hex}`;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function generateSaltHex(): string {
  const buf = new Uint8Array(16);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

/**
 * Derives a salted PBKDF2-SHA-256 password hash via Web Crypto API.
 * Passwords are never stored in plaintext inside IndexedDB.
 */
export async function hashPassword(password: string, saltHex: string): Promise<string> {
  const enc = new TextEncoder();
  const saltBytes = hexToBytes(saltHex);
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: PBKDF2_ITERATIONS,
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derived));
}

export async function verifyPassword(
  password: string,
  saltHex: string,
  expectedHashHex: string
): Promise<boolean> {
  if (!password || !saltHex || !expectedHashHex) return false;
  const candidate = await hashPassword(password, saltHex);
  if (candidate.length !== expectedHashHex.length) return false;
  let diff = 0;
  for (let i = 0; i < candidate.length; i++) {
    diff |= candidate.charCodeAt(i) ^ expectedHashHex.charCodeAt(i);
  }
  return diff === 0;
}

export function toSafeUser(user: UserAccount): SafeUser {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    displayName: user.displayName,
    department: user.department,
    linkedStudentId: user.linkedStudentId,
    defaultEntryTime: user.defaultEntryTime,
    defaultClosingTime: user.defaultClosingTime,
    createdAt: user.createdAt,
    isDemo: user.isDemo,
  };
}

export function saveSession(user: SafeUser): AuthSession {
  const session: AuthSession = {
    userId: user.id,
    role: user.role,
    username: user.username,
    displayName: user.displayName,
    linkedStudentId: user.linkedStudentId,
    issuedAt: Date.now(),
  };
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch {
      // Ignore storage restrictions
    }
  }
  return session;
}

export function loadSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (
      typeof parsed.userId !== "string" ||
      typeof parsed.username !== "string" ||
      (parsed.role !== "admin" && parsed.role !== "teacher" && parsed.role !== "student")
    ) {
      return null;
    }
    return {
      userId: parsed.userId,
      role: parsed.role,
      username: parsed.username,
      displayName:
        typeof parsed.displayName === "string" ? parsed.displayName : parsed.username,
      linkedStudentId:
        typeof parsed.linkedStudentId === "string" ? parsed.linkedStudentId : undefined,
      issuedAt: typeof parsed.issuedAt === "number" ? parsed.issuedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearSession(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore
  }
}
