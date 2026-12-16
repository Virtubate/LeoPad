"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/core/client";

/** `invite`: the email and code from an invite link, which opens the form on "Create account" with both filled in. */
export function AuthForm({ invite }: { invite?: { email: string; code: string } }) {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "signup">(invite ? "signup" : "signin");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    const result = await postJson(mode === "signin" ? "/api/auth/login" : "/api/auth/signup", {
      email: form.get("email"),
      password: form.get("password"),
      inviteCode: form.get("inviteCode"),
    });
    if (result.ok) {
      router.push(mode === "signin" ? "/dashboard" : "/onboarding");
      router.refresh();
      return;
    }
    setError(result.error);
    setBusy(false);
  }

  return (
    <div className="card p-6 sm:p-8">
      <div className="mb-6 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm font-medium">
        {(["signin", "signup"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              setMode(m);
              setError(null);
            }}
            className={`rounded-md py-2 transition ${mode === m ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}
          >
            {m === "signin" ? "Sign in" : "Create account"}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input id="email" name="email" type="email" required autoComplete="email" className="input" defaultValue={invite?.email} />
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            required
            minLength={mode === "signup" ? 10 : undefined}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            className="input"
          />
          {mode === "signup" && <p className="hint">At least 10 characters.</p>}
        </div>
        {mode === "signup" && (
          <div>
            <label className="label" htmlFor="inviteCode">Invite code</label>
            <input id="inviteCode" name="inviteCode" required className="input" autoComplete="off" defaultValue={invite?.code} />
            <p className="hint">LeoPad is invite-only for now. Use the email address you were invited with and the code from your invitation.</p>
          </div>
        )}
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        <button type="submit" disabled={busy} className="btn-primary w-full py-2.5">
          {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
        </button>
      </form>
    </div>
  );
}
