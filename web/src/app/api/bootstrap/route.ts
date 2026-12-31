import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/server/auth";
import { loadScopedBootstrap } from "@/lib/server/queries";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getServerSession();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const payload = await loadScopedBootstrap(user);
    return NextResponse.json(payload);
  } catch (err) {
    console.error("Bootstrap error:", err);
    return NextResponse.json(
      { error: "Unable to load workspace data" },
      { status: 500 }
    );
  }
}
