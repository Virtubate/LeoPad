import { requireUser } from "@/lib/auth";
import { getBacklog } from "@/lib/backlog";
import { browserAvailable } from "@/lib/browser";
import { BacklogView } from "@/components/BacklogView";

export default async function BacklogPage() {
  const user = await requireUser();
  return <BacklogView backlog={await getBacklog(user.id)} canApply={browserAvailable()} />;
}
