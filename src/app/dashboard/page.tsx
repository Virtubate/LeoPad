import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import Link from "next/link";
import { getApplySettings } from "@/lib/autoapply/store";
import { BACKLOG_DAYS, DAILY_REVIEWS, fitStatus, REVIEW_POOL, reviewSummary } from "@/lib/fits";
import { jobsStatus } from "@/lib/jobs";
import { computeMatches, listMatches, matchesAreStale } from "@/lib/matches";
import { isProfileReady } from "@/lib/profile";
import { getProfile } from "@/lib/profiles-store";
import { AiConsentCard } from "@/components/AiConsent";
import { FitReviewer } from "@/components/FitReviewer";
import { JobsRefresher } from "@/components/JobsRefresher";
import { MatchList } from "@/components/MatchList";

export const maxDuration = 60;

export default async function Dashboard() {
  const user = await requireUser();
  const saved = await getProfile(user.id);
  if (!isProfileReady(saved?.profile ?? null)) redirect("/profile");
  const profile = saved!.profile;

  const status = await jobsStatus();
  if (status.activeJobs > 0 && (await matchesAreStale(user.id))) {
    await computeMatches(user.id, profile);
  }
  const matches = status.activeJobs > 0 ? await listMatches(user.id) : [];
  const fits = await fitStatus(user.id);
  const settings = await getApplySettings(user.id);
  const summary = await reviewSummary(user.id, settings.minVerdict);
  const fitWord = settings.minVerdict === "strong" ? "strong" : "good or strong";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {profile.fullName ? `Matches for ${profile.fullName.split(" ")[0]}` : "Your matches"}
          </h1>
          <p className="mt-1 text-slate-600">
            {status.activeJobs > 0
              ? `${matches.length} of ${status.activeJobs.toLocaleString("en-US")} open jobs match your profile's titles and skills.`
              : "LeoPad is collecting jobs for the first time."}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <JobsRefresher initial={status} />
          <FitReviewer initial={fits} dailyLimit={DAILY_REVIEWS} />
        </div>
      </div>
      {fits.consented && status.activeJobs > 0 && (
        <div className="card space-y-1 p-4 text-sm text-slate-700">
          <p>
            <span className="font-medium">AI review:</span> {summary.reviewed} jobs read against your resume
            {fits.backlogFull
              ? `. Paused: ${summary.queued} good fits already wait, more than ${BACKLOG_DAYS} days of applications at your daily limit. Reading resumes when the queue runs low, so new postings still get a look.`
              : fits.remaining > 0
                ? `, ${fits.remaining} of your top ${REVIEW_POOL} matches still to read (up to ${DAILY_REVIEWS} a day, in the background).`
                : `; all of your top ${REVIEW_POOL} matches are read. New jobs are read as they appear.`}{" "}
            A job is read once; its verdict is kept.
          </p>
          <p>
            <span className="font-medium">Waiting to be sent:</span> {summary.queued} {fitWord} fits.{" "}
            {settings.enabled
              ? `Auto-apply sends up to ${settings.dailyLimit} a day, best fit first, and marks each one Applied.`
              : <>Auto-apply is off. <Link className="text-indigo-700 underline" href="/application-profile">Turn it on</Link> and set how many to send a day.</>}
          </p>
          {summary.manual > 0 && (
            <p className="text-slate-500">
              {summary.manual} more {fitWord} fits are on job sites LeoPad can&apos;t apply to yet (Lever, Ashby). Use their Apply button.
            </p>
          )}
        </div>
      )}
      {fits.available && !fits.consented && status.activeJobs > 0 && (
        <AiConsentCard purpose="Check how well your experience fits each job" />
      )}
      {status.activeJobs > 0 ? (
        <MatchList matches={matches} needsSponsorship={profile.needsSponsorship} />
      ) : (
        <div className="card p-10 text-center text-slate-600">
          Gathering openings from {status.totalBoards} company career pages. This takes about a minute the first time.
        </div>
      )}
    </div>
  );
}
