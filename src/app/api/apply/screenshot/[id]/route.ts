import { currentUser } from "@/lib/core/auth";
import { attemptScreenshot } from "@/lib/apply/attempts";
import { error } from "@/lib/core/http";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return error(401, "Sign in first.");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return error(400, "Invalid request.");
  const image = await attemptScreenshot(user.id, id);
  if (!image) return error(404, "No screenshot.");
  return new Response(new Uint8Array(image), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" },
  });
}
