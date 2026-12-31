import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/server/auth";
import { getSql } from "@/lib/server/db";
import { loadGlobalSettings } from "@/lib/server/queries";

const schema = z.object({
  closingTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  entryTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  timeZone: z.string().max(64).optional(),
  timeFormat: z.enum(["12h", "24h"]).optional(),
  activeClassId: z.string().max(80).optional(),
  matchOnlyActiveClass: z.boolean().optional(),
  distanceThreshold: z.number().min(0.38).max(0.65).optional(),
  detector: z.enum(["tiny", "ssd"]).optional(),
  tinyInputSize: z.union([z.literal(320), z.literal(416)]).optional(),
  showLandmarks: z.boolean().optional(),
  autoMarkAttendance: z.boolean().optional(),
  soundEnabled: z.boolean().optional(),
  hideUnknownInProjector: z.boolean().optional(),
  kioskPinHash: z.string().max(128).optional(),
  captureTarget: z.union([z.literal(20), z.literal(35), z.literal(50)]).optional(),
  theme: z.enum(["dark", "light"]).optional(),
});

export async function PATCH(req: NextRequest) {
  const session = await getServerSession();
  if (!session || session.role === "student") {
    return NextResponse.json({ error: "Permission denied" }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid settings update" }, { status: 400 });
  }

  // Only admin can modify global defaults or kiosk PIN; teachers ignore PIN changes
  const patch = { ...parsed.data };
  if (session.role !== "admin") {
    delete patch.kioskPinHash;
    delete patch.timeZone;
  }

  const current = await loadGlobalSettings();
  const next = { ...current, ...patch };
  const sql = getSql();
  await sql`
    INSERT INTO app_settings (id, data, updated_at)
    VALUES ('global', ${JSON.stringify(next)}::jsonb, NOW())
    ON CONFLICT (id)
    DO UPDATE SET data = ${JSON.stringify(next)}::jsonb, updated_at = NOW()
  `;

  return NextResponse.json({ settings: next });
}
