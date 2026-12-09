import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { DAILY_REVIEWS, fitStatus } from "@/lib/fits";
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {profile.fullName ? `Matches for ${profile.fullName.split(" ")[0]}` : "Your matches"}
          </h1>
          <p className="mt-1 text-slate-600">
            {status.activeJobs > 0
              ? `${matches.length} roles fit your profile out of ${status.activeJobs.toLocaleString("en-US")} open jobs.`
              : "LeoPad is collecting jobs for the first time."}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <JobsRefresher initial={status} />
          <FitReviewer initial={fits} dailyLimit={DAILY_REVIEWS} />
        </div>
      </div>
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
