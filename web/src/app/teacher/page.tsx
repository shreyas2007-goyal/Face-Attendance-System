import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/server/auth";
import { loadScopedBootstrap } from "@/lib/server/queries";
import { AttendanceWorkspace } from "@/components/AttendanceWorkspace";

export const dynamic = "force-dynamic";

export default async function TeacherPortalPage() {
  const user = await getServerSession("teacher").catch(() => null);
  if (!user) redirect("/teacher/login");
  const initialData = await loadScopedBootstrap(user);
  return <AttendanceWorkspace initialData={initialData} portalRole="teacher" />;
}
