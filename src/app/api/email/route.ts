import { encryptionReady } from "@/lib/core/crypto";
import { error, guard, readJson } from "@/lib/core/http";
import { connectEmail } from "@/lib/inbox/inbox";

export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  if (!encryptionReady()) return error(503, "Saving secrets isn't set up yet.");
  const body = await readJson(request);
  const address = typeof body?.address === "string" ? body.address.trim().toLowerCase() : "";
  const appPassword = typeof body?.appPassword === "string" ? body.appPassword.replace(/\s+/g, "") : "";
  if (!/^[^\s@]+@(gmail|googlemail)\.com$/.test(address)) return error(400, "Use a Gmail address.");
  if (!/^[a-z]{16}$/i.test(appPassword)) return error(400, "A Gmail app password is 16 letters.");
  const problem = await connectEmail(auth.user.id, address, appPassword);
  return problem ? error(400, problem) : Response.json({ ok: true });
}
