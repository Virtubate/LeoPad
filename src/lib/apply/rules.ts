import type { ApplicationProfile } from "@/lib/profile/application-profile";
import { sponsorshipSignal } from "@/lib/jobs/sponsorship";
import { normalize } from "@/lib/core/text";

const ONSITE = /\b(on-?site|in[- ]office|in the office|in-person)\b[^.]{0,60}\b([3-5]|three|four|five) days\b|\b([3-5]|three|four|five) days (a|per) week\b[^.]{0,40}\b(office|on-?site|in-person)\b|\bfully on-?site\b/i;
const HYBRID = /\bhybrid\b/i;

export type WorkMode = "Remote" | "Hybrid" | "On-site";

export function workModeOf(job: { remote: boolean; description: string; location: string }): WorkMode | null {
  if (ONSITE.test(job.description)) return "On-site";
  if (HYBRID.test(`${job.location} ${job.description.slice(0, 3000)}`)) return "Hybrid";
  if (job.remote || /\bremote\b/i.test(job.location)) return "Remote";
  return null;
}

/**
 * A reason this job clashes with what the candidate said they accept, or null. Auto-apply
 * skips on any clash rather than send an application the candidate would turn down.
 */
export function conflictReason(
  job: { remote: boolean; description: string; location: string },
  profile: ApplicationProfile,
  needsSponsorship: boolean,
): string | null {
  const sponsoring = needsSponsorship || profile.workAuth.sponsorshipNow === "yes" || profile.workAuth.sponsorshipFuture === "yes";
  if (sponsoring && sponsorshipSignal(job.description) === "no") return "The posting says it doesn't sponsor visas.";
  const mode = workModeOf(job);
  const accepted = profile.preferences.workModes;
  if (mode && accepted.length && !accepted.includes(mode)) return `The job is ${mode.toLowerCase()}, which isn't in your work arrangements.`;
  if (mode && mode !== "Remote" && profile.preferences.relocate === "no") {
    const city = normalize(profile.contact.city);
    if (city && !normalize(job.location).includes(city)) return `The job is ${mode.toLowerCase()} in ${job.location} and you're not relocating.`;
  }
  return null;
}
