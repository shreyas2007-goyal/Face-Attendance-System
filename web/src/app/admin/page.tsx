import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/server/auth";
import { loadScopedBootstrap } from "@/lib/server/queries";
import { AttendanceWorkspace } from "@/components/AttendanceWorkspace";

export const dynamic = "force-dynamic";

export default async function AdminPortalPage() {
  const user = await getServerSession("admin").catch(() => null);
  if (!user) redirect("/admin/login");
  const initialData = await loadScopedBootstrap(user);
  return <AttendanceWorkspace initialData={initialData} portalRole="admin" />;
}
