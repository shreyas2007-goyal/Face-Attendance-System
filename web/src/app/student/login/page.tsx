import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/server/auth";
import { PortalLoginClient } from "@/components/PortalLoginClient";

export const dynamic = "force-dynamic";

export default async function StudentLoginPage() {
  const user = await getServerSession("student").catch(() => null);
  if (user) redirect("/student");
  return <PortalLoginClient portalRole="student" />;
}
