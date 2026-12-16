import "server-only";
import type { AgentAction } from "./commands";
import { startApplying } from "@/lib/apply/now";
import { getApplySettings, saveApplySettings, saveSkipCompanies, setPause } from "@/lib/apply/settings";
import { sql } from "@/lib/core/db";
import { isProfileReady } from "@/lib/profile/profile";
import { getProfile, saveProfile } from "@/lib/profile/store";

const addUnique = (list: string[], extra: string[]) => {
  const seen = new Set(list.map((s) => s.toLowerCase()));
  return [...list, ...extra.filter((s) => !seen.has(s.toLowerCase()))];
};

/** Carries out checked actions in order and returns one plain line per action. */
export async function runActions(userId: string, actions: AgentAction[]): Promise<string[]> {
  const done: string[] = [];
  let settings = await getApplySettings(userId);
  const saved = await getProfile(userId);
  let profile = saved?.profile ?? null;
  let profileChanged = false;

  for (const a of actions) {
    switch (a.type) {
      case "set_auto_apply":
      case "set_daily_limit":
      case "set_min_fit": {
        if (a.type === "set_daily_limit" && settings.limitLocked) {
          done.push(`Your daily limit is set by your LeoPad admin, so it stays at ${settings.dailyLimit}.`);
          break;
        }
        settings = {
          ...settings,
          ...(a.type === "set_auto_apply" && { enabled: a.enabled }),
          ...(a.type === "set_daily_limit" && { dailyLimit: a.limit }),
          ...(a.type === "set_min_fit" && { minVerdict: a.minFit }),
        };
        await saveApplySettings(userId, settings);
        done.push(
          a.type === "set_auto_apply" ? `Auto-apply turned ${a.enabled ? "on" : "off"}.`
            : a.type === "set_daily_limit" ? `Daily limit set to ${a.limit}.`
              : `Applying to ${a.minFit === "strong" ? "strong fits only" : "good and strong fits"}.`,
        );
        break;
      }
      case "pause":
        await setPause(userId, new Date(a.until));
        done.push("Paused.");
        break;
      case "resume":
        await setPause(userId, null);
        done.push("Resumed.");
        break;
      case "send_now": {
        const r = await startApplying(userId, a.count);
        done.push("error" in r ? r.error : `Applying now: ${r.started.join("; ")}.`);
        break;
      }
      case "skip_company": {
        const [known] = await sql<{ company: string }>(
          "select company from jobs where lower(company) = lower($1) or lower(company) like lower($1) || ' %' order by active desc limit 1",
          [a.company],
        );
        const name = known?.company ?? a.company;
        if (!settings.skipCompanies.some((c) => c.toLowerCase() === name.toLowerCase())) {
          settings = { ...settings, skipCompanies: [...settings.skipCompanies, name] };
          await saveSkipCompanies(userId, settings.skipCompanies);
        }
        done.push(`I won't auto-apply to ${name}. Undo in Settings, Auto-apply.`);
        break;
      }
      default: {
        if (!profile) {
          done.push("Finish setup first so I have a job search to change.");
          break;
        }
        if (a.type === "add_titles") profile = { ...profile, targetTitles: addUnique(profile.targetTitles, a.titles) };
        if (a.type === "remove_titles") {
          const drop = new Set(a.titles.map((t) => t.toLowerCase()));
          profile = { ...profile, targetTitles: profile.targetTitles.filter((t) => !drop.has(t.toLowerCase())) };
        }
        if (a.type === "add_skip_terms") profile = { ...profile, excludeTitleTerms: addUnique(profile.excludeTitleTerms, a.terms) };
        if (a.type === "add_locations") profile = { ...profile, preferredLocations: addUnique(profile.preferredLocations, a.locations) };
        if (a.type === "set_salary_min") profile = { ...profile, salaryMin: a.amount };
        profileChanged = true;
        done.push(
          a.type === "add_titles" ? `Searching for ${a.titles.join(", ")} too.`
            : a.type === "remove_titles" ? `Stopped searching for ${a.titles.join(", ")}.`
              : a.type === "add_skip_terms" ? `Hiding titles with ${a.terms.join(", ")}.`
                : a.type === "add_locations" ? `Preferring ${a.locations.join(", ")}.`
                  : `Minimum salary set to $${a.amount.toLocaleString("en-US")}.`,
        );
      }
    }
  }
  if (profileChanged && profile) {
    if (isProfileReady(profile)) await saveProfile(userId, profile);
    else done.push("I kept your search as it was: it needs at least one target title.");
  }
  return done;
}
