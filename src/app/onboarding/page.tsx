import { requireUser } from "@/lib/core/auth";
import { getApplicationProfile } from "@/lib/profile/application-store";
import { getApplySettings } from "@/lib/apply/settings";
import { sql } from "@/lib/core/db";
import { getEmailAccount } from "@/lib/inbox/inbox";
import { browserAvailable } from "@/lib/apply/browser";
import { encryptionProblem } from "@/lib/core/crypto";
import { EMPTY_PROFILE } from "@/lib/profile/profile";
import { getProfile, hasAiConsent } from "@/lib/profile/store";
import { prefillApplication } from "@/lib/profile/settings";
import { Onboarding } from "@/components/Onboarding";

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const { step } = await searchParams;
  const user = await requireUser();
  const [search, saved, settings, consented, email, [answers]] = await Promise.all([
    getProfile(user.id),
    encryptionProblem() ? null : getApplicationProfile(user.id),
    getApplySettings(user.id),
    hasAiConsent(user.id),
    getEmailAccount(user.id),
    sql<{ complete: boolean }>("select complete from application_profiles where user_id = $1", [user.id]),
  ]);
  // Until every step has been answered, AI and auto-apply start ticked, also for someone who comes back to carry on.
  const isNew = !answers?.complete;
  return (
    <Onboarding
      search={search?.profile ?? EMPTY_PROFILE}
      application={saved ?? prefillApplication(search?.profile ?? null)}
      hasResume={search?.hasResume ?? false}
      canAutoApply={browserAvailable()}
      startAt={step}
      autoApply={{ enabled: settings.enabled || isNew, dailyLimit: isNew && !settings.limitLocked ? 5 : settings.dailyLimit, limitLocked: settings.limitLocked }}
      aiConsent={consented || isNew}
      email={email}
    />
  );
}
