import { requireUser } from "@/lib/auth";
import { EMPTY_PROFILE } from "@/lib/profile";
import { getProfile, hasAiConsent } from "@/lib/profiles-store";
import { AiConsentToggle } from "@/components/AiConsent";
import { ProfileForm } from "@/components/ProfileForm";

export default async function ProfilePage() {
  const user = await requireUser();
  const saved = await getProfile(user.id);
  const consented = await hasAiConsent(user.id);
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight">Your job search</h1>
      <p className="mt-1 text-slate-600">
        LeoPad scores every opening against what you put here. Change it anytime and your matches update.
      </p>
      <ProfileForm initial={saved?.profile ?? EMPTY_PROFILE} hasResume={saved?.hasResume ?? false} />
      <div className="mt-6">
        <AiConsentToggle enabled={consented} />
      </div>
    </div>
  );
}
