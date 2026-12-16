import { sendInvite } from "@/lib/admin/invites";
import { addMember, inviteFor, inviter, memberAccess, memberEmail, memberLimit, memberName, newCode, removeMember, updateMember } from "@/lib/admin/members";
import { encryptionReady } from "@/lib/core/crypto";
import { error, guardAdmin, readJson } from "@/lib/core/http";

export const maxDuration = 60;

const BAD_DATES = "The access dates aren't valid. The end has to be after the start.";

/**
 * The admin's changes to the access list:
 * `{action: "add", email, fullName, dailyLimit, accessFrom?, accessUntil?, sendEmail?}` invites a person, and emails them when asked;
 * `{action: "update", email, fullName?, dailyLimit?, disabled?, accessFrom?, accessUntil?}` changes their line (the two dates go together);
 * `{action: "invite", email}` emails an unused invite; `{action: "recode", email}` gives it a new code;
 * `{action: "remove", email}` takes back an invite nobody has used.
 */
export async function POST(request: Request) {
  const auth = await guardAdmin(request);
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  const email = memberEmail(body?.email);
  if (!body || !email) return error(400, "Enter a valid email address.");

  const admin = auth.user;

  /** Emails the person's unused invite. Returns the problem, or null. */
  async function emailInvite(to: string): Promise<string | null> {
    const invite = await inviteFor(to);
    if (!invite) return "There is no unused invite for that person to send.";
    return sendInvite(invite, await inviter(admin));
  }

  let result;
  if (body.action === "add") {
    const fullName = memberName(body.fullName);
    const dailyLimit = memberLimit(body.dailyLimit);
    const access = memberAccess(body.accessFrom, body.accessUntil);
    if (!fullName) return error(400, "Enter the person's full name.");
    if (!dailyLimit) return error(400, "Applications per day must be between 1 and 25.");
    if (!access) return error(400, BAD_DATES);
    if (!encryptionReady()) return error(503, "Saving secrets isn't set up yet.");
    result = await addMember(email, fullName, dailyLimit, access);
    if ("ok" in result && body.sendEmail === true) {
      const problem = await emailInvite(email);
      return Response.json({ ok: true, emailed: !problem, ...(problem && { emailProblem: problem }) });
    }
  } else if (body.action === "update") {
    const fullName = body.fullName === undefined ? undefined : memberName(body.fullName);
    const dailyLimit = body.dailyLimit === undefined ? undefined : memberLimit(body.dailyLimit);
    const access = "accessFrom" in body || "accessUntil" in body ? memberAccess(body.accessFrom, body.accessUntil) : undefined;
    if (fullName === null) return error(400, "Enter the person's full name.");
    if (dailyLimit === null) return error(400, "Applications per day must be between 1 and 25.");
    if (access === null) return error(400, BAD_DATES);
    if (body.disabled !== undefined && typeof body.disabled !== "boolean") return error(400, "Invalid request.");
    result = await updateMember(email, { fullName, dailyLimit, disabled: body.disabled as boolean | undefined, access });
  } else if (body.action === "invite") {
    const problem = await emailInvite(email);
    return problem ? error(400, problem) : Response.json({ ok: true });
  } else if (body.action === "recode") {
    if (!encryptionReady()) return error(503, "Saving secrets isn't set up yet.");
    result = await newCode(email);
  } else if (body.action === "remove") {
    result = await removeMember(email);
  } else {
    return error(400, "Invalid request.");
  }
  return "error" in result ? error(result.status, result.error) : Response.json({ ok: true });
}
