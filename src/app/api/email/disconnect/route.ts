import { guard } from "@/lib/core/http";
import { disconnectEmail } from "@/lib/inbox/inbox";

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  await disconnectEmail(auth.user.id);
  return Response.json({ ok: true });
}
