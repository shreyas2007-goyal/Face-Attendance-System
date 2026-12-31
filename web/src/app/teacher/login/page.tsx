import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/server/auth";
import { PortalLoginClient } from "@/components/PortalLoginClient";

export const dynamic = "force-dynamic";

export default async function TeacherLoginPage() {
  const user = await getServerSession("teacher").catch(() => null);
  if (user) redirect("/teacher");
  return <PortalLoginClient portalRole="teacher" />;
}
