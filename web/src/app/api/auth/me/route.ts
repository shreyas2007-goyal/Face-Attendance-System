import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/server/auth";

export async function GET() {
  try {
    const user = await getServerSession();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.json({ user });
  } catch (err) {
    console.error("Auth me error:", err);
    return NextResponse.json({ error: "Session check failed" }, { status: 500 });
  }
}
