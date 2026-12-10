import { requireUser } from "@/lib/auth";
import { EMPTY_APPLICATION_PROFILE, type ApplicationProfile } from "@/lib/application-profile";
import { getApplicationProfile, listQuestions } from "@/lib/application-store";
import { encryptionProblem } from "@/lib/crypto";
import { getProfile } from "@/lib/profiles-store";
import { ApplicationProfileForm } from "@/components/ApplicationProfileForm";
import { ApplicationEmail, AutoApplySettings } from "@/components/AutoApplySettings";
import { getApplySettings } from "@/lib/autoapply/store";
import { browserAvailable } from "@/lib/browser";
import { getEmailAccount } from "@/lib/inbox";

function prefill(search: Awaited<ReturnType<typeof getProfile>>): ApplicationProfile {
  const p = structuredClone(EMPTY_APPLICATION_PROFILE);
  if (!search) return p;
  const [first = "", ...rest] = search.profile.fullName.split(/\s+/).filter(Boolean);
  p.contact.firstName = first;
  p.contact.lastName = rest.join(" ");
  if (search.profile.yearsExperience > 0) p.background.yearsExperience = String(search.profile.yearsExperience);
  if (search.profile.needsSponsorship) {
    p.workAuth.sponsorshipNow = "yes";
    p.workAuth.sponsorshipFuture = "yes";
  }
  if (search.profile.remoteOk) p.preferences.workModes = ["Remote"];
  return p;
}

export default async function ApplicationProfilePage() {
  const user = await requireUser();
  const problem = encryptionProblem();
  const ready = problem === null;
  const [saved, questions, account, settings] = await Promise.all([
    ready ? getApplicationProfile(user.id) : null,
    listQuestions(user.id),
    getEmailAccount(user.id),
    getApplySettings(user.id),
  ]);
  const applyBlocker = !browserAvailable()
    ? "The browser service isn't set up on this server yet."
    : !saved
      ? "Save your answers first."
      : null;
  const initial = saved ?? prefill(await getProfile(user.id));
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight">Application answers</h1>
      <p className="mt-1 text-slate-600">
        Job portals ask the same questions over and over. Answer them once here and LeoPad fills every application from
        these answers, exactly as you wrote them. It never guesses: if a form asks something new, LeoPad skips that job and
        adds the question below for you to answer.
      </p>
      {!ready && (
        <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Saving answers isn&apos;t set up on this server yet. {problem}
        </p>
      )}
      <div className="mt-6 space-y-6">
        <AutoApplySettings initial={settings} ready={applyBlocker} />
        {ready && <ApplicationEmail account={account} />}
      </div>
      <ApplicationProfileForm initial={initial} isNew={!saved} questions={questions} />
    </div>
  );
}
