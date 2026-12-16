export interface Invite {
  email: string;
  fullName: string;
  code: string;
  dailyLimit: number;
  /** ISO times, or null for no limit on that side. */
  accessFrom: string | null;
  accessUntil: string | null;
}

/** The sign-up page with the person's email and code filled in. */
export function inviteLink(appUrl: string, invite: Pick<Invite, "email" | "code">): string {
  return `${appUrl}/?invite=${encodeURIComponent(invite.code)}&email=${encodeURIComponent(invite.email)}`;
}

/** "from December 16, 2026 to December 23, 2026", in the admin's time zone, or null when access has no dates. */
export function accessPeriod(invite: Pick<Invite, "accessFrom" | "accessUntil">, timeZone: string): string | null {
  const day = (iso: string) => new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone }).format(new Date(iso));
  const starts = invite.accessFrom && new Date(invite.accessFrom) > new Date() ? day(invite.accessFrom) : null;
  const ends = invite.accessUntil ? day(invite.accessUntil) : null;
  if (starts && ends) return `from ${starts} to ${ends}`;
  if (starts) return `from ${starts}`;
  return ends ? `until ${ends}` : null;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The invite email: who invited them, the link, their email and code, their daily limit and access dates. */
export function inviteEmail(
  invite: Invite,
  from: { name: string; appUrl: string; timeZone: string },
): { subject: string; text: string; html: string } {
  const link = inviteLink(from.appUrl, invite);
  const first = invite.fullName.trim().split(/\s+/)[0] || "there";
  const period = accessPeriod(invite, from.timeZone);
  const opening = `${from.name ? `${from.name} invited you` : "You're invited"} to LeoPad. It finds jobs that fit your experience and applies to them for you.`;
  const terms = [
    `LeoPad can send up to ${invite.dailyLimit} ${invite.dailyLimit === 1 ? "application" : "applications"} a day for you.`,
    ...(period ? [`Your access runs ${period}.`] : []),
    "The code works only with this email address, and only once.",
  ];
  const text = [
    `Hi ${first},`,
    opening,
    `Create your account here:\n${link}`,
    `If the link doesn't fill them in for you:\nEmail: ${invite.email}\nInvite code: ${invite.code}`,
    terms.join("\n"),
  ].join("\n\n");
  const html = [
    `<p>Hi ${escapeHtml(first)},</p>`,
    `<p>${escapeHtml(opening)}</p>`,
    `<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 18px;border-radius:999px;background:#020617;color:#ffffff;text-decoration:none">Create your account</a></p>`,
    `<p>If the button doesn't fill them in for you:<br>Email: <b>${escapeHtml(invite.email)}</b><br>Invite code: <b>${escapeHtml(invite.code)}</b></p>`,
    `<p>${terms.map(escapeHtml).join("<br>")}</p>`,
  ].join("\n");
  return { subject: "Your invitation to LeoPad", text, html };
}
