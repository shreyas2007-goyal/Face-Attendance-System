import { NextResponse } from "next/server";
import {
  buildSessionCookieOptions,
  destroyCurrentSession,
  SESSION_COOKIE_NAME,
} from "@/lib/server/auth";

export async function POST() {
  try {
    await destroyCurrentSession();
  } catch (err) {
    console.error("Logout error:", err);
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, "", buildSessionCookieOptions(0));
  return res;
}
