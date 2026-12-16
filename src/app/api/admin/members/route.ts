import { addMember, memberEmail, memberLimit, memberName, removeMember, updateMember } from "@/lib/admin/members";
import { error, guardAdmin, readJson } from "@/lib/core/http";

/**
 * The admin's changes to the access list:
 * `{action: "add", email, fullName, dailyLimit}` invites a person;
 * `{action: "update", email, fullName?, dailyLimit?, disabled?}` changes their line;
 * `{action: "remove", email}` takes back an invite nobody has used.
 */
export async function POST(request: Request) {
  const auth = await guardAdmin(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  const email = memberEmail(body?.email);
  if (!body || !email) return error(400, "Enter a valid email address.");

  let result;
  if (body.action === "add") {
    const fullName = memberName(body.fullName);
    const dailyLimit = memberLimit(body.dailyLimit);
    if (!fullName) return error(400, "Enter the person's full name.");
    if (!dailyLimit) return error(400, "Applications per day must be between 1 and 25.");
    result = await addMember(email, fullName, dailyLimit);
  } else if (body.action === "update") {
    const fullName = body.fullName === undefined ? undefined : memberName(body.fullName);
    const dailyLimit = body.dailyLimit === undefined ? undefined : memberLimit(body.dailyLimit);
    if (fullName === null) return error(400, "Enter the person's full name.");
    if (dailyLimit === null) return error(400, "Applications per day must be between 1 and 25.");
    if (body.disabled !== undefined && typeof body.disabled !== "boolean") return error(400, "Invalid request.");
    result = await updateMember(email, { fullName, dailyLimit, disabled: body.disabled as boolean | undefined });
  } else if (body.action === "remove") {
    result = await removeMember(email);
  } else {
    return error(400, "Invalid request.");
  }
  return "error" in result ? error(result.status, result.error) : Response.json({ ok: true });
}
