import { signOut } from "@/lib/core/auth";
import { crossSiteRejection } from "@/lib/core/http";

export async function POST(request: Request) {
  const rejected = crossSiteRejection(request);
  if (rejected) return rejected;
  await signOut();
  return Response.json({ ok: true });
}
