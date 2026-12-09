import { signOut } from "@/lib/auth";
import { crossSiteRejection } from "@/lib/http";

export async function POST(request: Request) {
  const rejected = crossSiteRejection(request);
  if (rejected) return rejected;
  await signOut();
  return Response.json({ ok: true });
}
