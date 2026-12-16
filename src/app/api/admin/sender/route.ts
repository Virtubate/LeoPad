import { connectSender, disconnectSender } from "@/lib/admin/invites";
import { encryptionReady } from "@/lib/core/crypto";
import { error, guardAdmin, readJson } from "@/lib/core/http";

export const maxDuration = 60;

/** `{address, appPassword}` connects the Gmail account invite emails are sent from; `{disconnect: true}` removes it. */
export async function POST(request: Request) {
  const auth = await guardAdmin(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  if (body?.disconnect === true) {
    await disconnectSender();
    return Response.json({ ok: true });
  }
  if (!encryptionReady()) return error(503, "Saving secrets isn't set up yet.");
  const address = typeof body?.address === "string" ? body.address.trim().toLowerCase() : "";
  const appPassword = typeof body?.appPassword === "string" ? body.appPassword.replace(/\s+/g, "") : "";
  if (!/^[^\s@]+@(gmail|googlemail)\.com$/.test(address)) return error(400, "Use a Gmail address.");
  if (!/^[a-z]{16}$/i.test(appPassword)) return error(400, "A Gmail app password is 16 letters.");
  const problem = await connectSender(address, appPassword);
  return problem ? error(400, problem) : Response.json({ ok: true });
}
