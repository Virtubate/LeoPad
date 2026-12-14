import { error, guard } from "@/lib/core/http";
import { getEmailAccount, syncInbox } from "@/lib/inbox/inbox";

export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  if (!(await getEmailAccount(auth.user.id))) return error(400, "Connect your application email first.");
  return Response.json(await syncInbox(auth.user.id));
}
