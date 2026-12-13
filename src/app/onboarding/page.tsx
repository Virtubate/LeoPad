import { requireUser } from "@/lib/auth";
import { getApplicationProfile } from "@/lib/application-store";
import { getApplySettings } from "@/lib/autoapply/store";
import { browserAvailable } from "@/lib/browser";
import { encryptionProblem } from "@/lib/crypto";
import { EMPTY_PROFILE } from "@/lib/profile";
import { getProfile, hasAiConsent } from "@/lib/profiles-store";
import { prefillApplication } from "@/lib/settings";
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
      autoApply={{ enabled: settings.enabled || isNew, dailyLimit: isNew ? 5 : settings.dailyLimit }}
      aiConsent={consented || isNew}
    />
  );
}
