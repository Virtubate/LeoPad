import { requireUser } from "@/lib/core/auth";
import { getBacklog } from "@/lib/apply/backlog";
import { browserAvailable } from "@/lib/apply/browser";
import { BacklogView } from "@/components/BacklogView";

export default async function BacklogPage() {
  const user = await requireUser();
  return <BacklogView backlog={await getBacklog(user.id)} canApply={browserAvailable()} />;
}
