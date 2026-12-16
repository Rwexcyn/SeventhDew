import { SchoolModeNotice } from "../../components/SchoolModeNotice";
import { headers } from "next/headers";
import { AssignmentList } from "../../components/AssignmentList";
import { getTeacherMode, listAssignments } from "../../lib/backend-data";

export const metadata = { title: "作业批改 · 拣题" };

export default async function AssignmentsPage() {
  const requestHeaders = await headers();
  const ownerId = requestHeaders.get("oai-authenticated-user-id") ?? "local-demo";
  if (await getTeacherMode(ownerId) !== "school") return <SchoolModeNotice feature="作业批改" />;
  return <AssignmentList initialAssignments={await listAssignments(ownerId)} />;
}
