import Link from "next/link";
import { Suspense } from "react";
import { adminView, USAGE_DAYS } from "@/lib/admin/members";
import { requireUser } from "@/lib/core/auth";
import { listBankQuestions, listQuestions } from "@/lib/answers/store";
import { getApplicationProfile } from "@/lib/profile/application-store";
import { getApplySettings } from "@/lib/apply/settings";
import { browserAvailable } from "@/lib/apply/browser";
import { encryptionProblem } from "@/lib/core/crypto";
import { getEmailAccount } from "@/lib/inbox/inbox";
import { EMPTY_PROFILE } from "@/lib/profile/profile";
import { getProfile, hasAiConsent } from "@/lib/profile/store";
import { getResumeProfile } from "@/lib/profile/resume-reading";
import { prefillApplication } from "@/lib/profile/settings";
import { AdminPanel } from "@/components/AdminPanel";
import { AiConsentToggle } from "@/components/AiConsent";
import { ApplicationEmail, AutoApplySettings } from "@/components/AutoApplySettings";
import { QuestionCards } from "@/components/QuestionCards";
import { CompanyLists } from "@/components/CompanyLists";
import { SettingsView } from "@/components/SettingsView";

export default async function SettingsPage() {
  const user = await requireUser();
  const problem = encryptionProblem();
  const [search, saved, questions, bank, account, applySettings, consented, resumeProfile, people] = await Promise.all([
    getProfile(user.id),
    problem ? null : getApplicationProfile(user.id),
    listQuestions(user.id),
    listBankQuestions(user.id),
    getEmailAccount(user.id),
    getApplySettings(user.id),
    hasAiConsent(user.id),
    getResumeProfile(user.id),
    user.admin ? adminView(user) : null,
  ]);
  const applyBlocker = !browserAvailable()
    ? "The browser service isn't set up on this server yet."
    : !saved
      ? "Fill in your profile first."
      : null;

  return (
    <div>
      <div className="mb-6 flex items-end justify-between gap-4">
        <h1 className="font-display text-3xl">Settings</h1>
        <Link href="/onboarding?step=resume" className="btn-ghost">Guided setup</Link>
      </div>
      {problem && (
        <p className="mb-6 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900">Saving settings isn&apos;t set up on this server yet. {problem}</p>
      )}
      <Suspense>
        <SettingsView
          search={search?.profile ?? EMPTY_PROFILE}
          application={saved ?? prefillApplication(search?.profile ?? null)}
          hasResume={search?.hasResume ?? false}
          resumeProfile={resumeProfile}
          inbox={account?.address ?? null}
          autoApply={
            <>
              <AutoApplySettings initial={applySettings} ready={applyBlocker} />
              <ApplicationEmail account={account} />
              <AiConsentToggle enabled={consented} />
            </>
          }
          companies={<CompanyLists only={applySettings.onlyCompanies} avoid={applySettings.skipCompanies} />}
          waitingQuestions={<QuestionCards questions={questions} bank={bank} part="waiting" />}
          savedAnswers={<QuestionCards questions={questions} bank={bank} part="saved" />}
          commonQuestions={<QuestionCards questions={questions} bank={bank} part="bank" />}
          waiting={questions.filter((q) => q.answer === null).length}
          admin={people && <AdminPanel view={people} days={USAGE_DAYS} />}
        />
      </Suspense>
    </div>
  );
}
