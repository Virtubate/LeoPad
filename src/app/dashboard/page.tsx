import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { requireUser } from "@/lib/core/auth";
import { getApplySettings } from "@/lib/apply/settings";
import { JOBS_VIEW_COOKIE, readJobsView } from "@/lib/jobs/filters";
import { browserAvailable } from "@/lib/apply/browser";
import { trialSources } from "@/lib/apply/forms";
import { sql } from "@/lib/core/db";
import { BACKLOG_DAYS, fitStatus, reviewSummary } from "@/lib/matching/fits";
import { jobsStatus } from "@/lib/jobs/refresh";
import { computeMatches, listMatches, matchesAreStale } from "@/lib/matching/matches";
import { isProfileReady } from "@/lib/profile/profile";
import { getProfile } from "@/lib/profile/store";
import { AiConsentCard } from "@/components/AiConsent";
import { FitReviewer } from "@/components/FitReviewer";
import { JobsRefresher } from "@/components/JobsRefresher";
import { MatchList } from "@/components/MatchList";

// A changed profile rebuilds the matches from every open job before the page shows, which can take most of a minute.
export const maxDuration = 120;

export default async function Dashboard() {
  const user = await requireUser();
  const saved = await getProfile(user.id);
  if (!isProfileReady(saved?.profile ?? null)) redirect("/onboarding");
  const profile = saved!.profile;

  const status = await jobsStatus();
  if (status.activeJobs > 0 && (await matchesAreStale(user.id))) {
    await computeMatches(user.id, profile);
  }
  const matches = status.activeJobs > 0 ? await listMatches(user.id) : [];
  const [fits, settings, [answers]] = await Promise.all([
    fitStatus(user.id),
    getApplySettings(user.id),
    sql<{ complete: boolean }>("select complete from application_profiles where user_id = $1", [user.id]),
  ]);
  const summary = await reviewSummary(user.id, settings.minVerdict);
  const canAutoApply = Boolean(answers?.complete) && browserAvailable();
  const trial = trialSources();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm text-slate-600">
        <p>
          {status.activeJobs > 0 ? (
            <>
              <span className="font-medium text-slate-900">{matches.length.toLocaleString("en-US")}</span> of{" "}
              <Link href="/boards" className="underline decoration-slate-300 underline-offset-2 hover:text-slate-900">{status.activeJobs.toLocaleString("en-US")} open jobs</Link> match your titles and skills
              {fits.consented && (
                <>
                  {" · "}
                  <span className="font-medium text-slate-900">{summary.reviewed}</span> read by AI
                  {" · "}
                  <span className="font-medium text-slate-900">{summary.queued}</span> queued to send
                </>
              )}
            </>
          ) : (
            "LeoPad is collecting jobs for the first time."
          )}
        </p>
        <div className="flex flex-col items-end gap-1">
          <JobsRefresher initial={status} />
          <FitReviewer initial={fits} />
        </div>
      </div>
      {fits.consented && status.activeJobs > 0 && (fits.backlogFull || summary.manual > 0) && (
        <p className="text-sm text-slate-500">
          {fits.backlogFull &&
            `AI reviews are paused: ${summary.queued} fits already wait, more than ${BACKLOG_DAYS} days at your daily limit. `}
          {!fits.backlogFull && fits.remaining > 0 && `${fits.remaining} matches are still to be read. `}
          {summary.manual > 0 &&
            (trial.includes("lever")
              ? `${summary.manual} good fits are on Lever. LeoPad is trying a new way past its captcha: send one with its Apply now button.`
              : `${summary.manual} good fits are on Lever, where a captcha stops LeoPad; send those with their Apply button.`)}
        </p>
      )}
      {!settings.enabled && fits.consented && (
        <p className="text-sm text-slate-500">
          Auto-apply is off.{" "}
          <Link className="font-medium text-slate-900 underline-offset-2 hover:underline" href="/settings?s=auto-apply">Turn it on</Link>{" "}
          to send up to your daily limit, best fit first.
        </p>
      )}
      {fits.available && !fits.consented && status.activeJobs > 0 && (
        <AiConsentCard purpose="Check how well your experience fits each job" />
      )}
      {status.activeJobs > 0 ? (
        <MatchList
          matches={matches}
          needsSponsorship={profile.needsSponsorship}
          minVerdict={settings.minVerdict}
          canAutoApply={canAutoApply}
          onlyCompanies={settings.onlyCompanies}
          skipCompanies={settings.skipCompanies}
          trialSources={trial}
          savedView={readJobsView((await cookies()).get(JOBS_VIEW_COOKIE)?.value)}
        />
      ) : (
        <div className="card p-10 text-center text-slate-600">
          Gathering openings from {status.totalBoards} company career pages. This takes about a minute the first time.
        </div>
      )}
    </div>
  );
}
