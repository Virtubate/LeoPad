import { requireUser } from "@/lib/core/auth";
import { getApplicationProfile } from "@/lib/profile/application-store";
import { getApplySettings } from "@/lib/apply/settings";
import { browserAvailable } from "@/lib/apply/browser";
import { encryptionProblem } from "@/lib/core/crypto";
import { EMPTY_PROFILE } from "@/lib/profile/profile";
import { getProfile, hasAiConsent } from "@/lib/profile/store";
import { prefillApplication } from "@/lib/profile/settings";
import { Onboarding } from "@/components/Onboarding";

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const { step } = await searchParams;
  const user = await requireUser();
  const [search, saved, settings, consented] = await Promise.all([
    getProfile(user.id),
    encryptionProblem() ? null : getApplicationProfile(user.id),
    getApplySettings(user.id),
    hasAiConsent(user.id),
  ]);
  const isNew = !saved;
  return (
    <Onboarding
      search={search?.profile ?? EMPTY_PROFILE}
      application={saved ?? prefillApplication(search?.profile ?? null)}
      hasResume={search?.hasResume ?? false}
      canAutoApply={browserAvailable()}
      startAt={step}
      autoApply={{ enabled: settings.enabled || isNew, dailyLimit: isNew && !settings.limitLocked ? 5 : settings.dailyLimit, limitLocked: settings.limitLocked }}
      aiConsent={consented || isNew}
    />
  );
}
