import { requireUser } from "@/lib/auth";
import { EMPTY_APPLICATION_PROFILE, type ApplicationProfile } from "@/lib/application-profile";
import { getApplicationProfile, listBankQuestions, listQuestions } from "@/lib/application-store";
import { encryptionProblem } from "@/lib/crypto";
import { getProfile } from "@/lib/profiles-store";
import { ApplicationProfileForm } from "@/components/ApplicationProfileForm";
import { QuestionCards } from "@/components/QuestionCards";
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
  const [saved, questions, bank, account, settings] = await Promise.all([
    ready ? getApplicationProfile(user.id) : null,
    listQuestions(user.id),
    listBankQuestions(user.id),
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
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Application answers</h1>
        <p className="mt-1 max-w-4xl text-sm text-slate-600">
          LeoPad fills every application from these answers. Terms and agreements are accepted for you, and open questions
          like &quot;Why this company?&quot; are written by AI for each job. Anything else new is emailed to you, one email
          per job, and shows up under &quot;Waiting on you&quot;.
        </p>
      </div>
      {!ready && (
        <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Saving answers isn&apos;t set up on this server yet. {problem}
        </p>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <AutoApplySettings initial={settings} ready={applyBlocker} />
        {ready && <ApplicationEmail account={account} />}
      </div>
      <QuestionCards questions={questions} bank={bank} />
      <ApplicationProfileForm initial={initial} isNew={!saved} />
    </div>
  );
}
