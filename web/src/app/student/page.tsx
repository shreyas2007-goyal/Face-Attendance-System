import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/server/auth";
import { loadScopedBootstrap } from "@/lib/server/queries";
import { AttendanceWorkspace } from "@/components/AttendanceWorkspace";

export const dynamic = "force-dynamic";

export default async function StudentPortalPage() {
  const user = await getServerSession("student").catch(() => null);
  if (!user) redirect("/student/login");
  const initialData = await loadScopedBootstrap(user);
  return <AttendanceWorkspace initialData={initialData} portalRole="student" />;
}
