import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/server/auth";
import { PortalLoginClient } from "@/components/PortalLoginClient";

export const dynamic = "force-dynamic";

export default async function AdminLoginPage() {
  const user = await getServerSession("admin").catch(() => null);
  if (user) redirect("/admin");
  return <PortalLoginClient portalRole="admin" />;
}
