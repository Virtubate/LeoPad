"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { postJson } from "@/lib/client";
import type { ResumeSuggestions } from "@/lib/resume";
import type { SearchProfile } from "@/lib/types";
import { TagInput } from "./TagInput";

const ROLE_SUGGESTIONS = [
  "Product Owner", "Product Analyst", "Technical Product Analyst", "Business Systems Analyst",
  "Business Analyst", "Data Analyst", "Finance Systems Analyst", "Product Manager", "Product Operations",
];

function merge(current: string[], extra: string[]): string[] {
  const seen = new Set(current.map((s) => s.toLowerCase()));
  return [...current, ...extra.filter((s) => !seen.has(s.toLowerCase()))];
}

export function ProfileForm({ initial, hasResume }: { initial: SearchProfile; hasResume: boolean }) {
  const router = useRouter();
  const [profile, setProfile] = useState(initial);
  const [resumeState, setResumeState] = useState<string | null>(hasResume ? "Resume on file." : null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const set = <K extends keyof SearchProfile>(key: K, value: SearchProfile[K]) =>
    setProfile((p) => ({ ...p, [key]: value }));

  async function upload(file: File) {
    setUploading(true);
    setError(null);
    const body = new FormData();
    body.append("resume", file);
    try {
      const resp = await fetch("/api/resume", { method: "POST", body });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setError(data.error ?? "Upload failed.");
        return;
      }
      const s: ResumeSuggestions = data.suggestions;
      setProfile((p) => ({
        ...p,
        fullName: p.fullName || s.fullName,
        coreSkills: merge(p.coreSkills, s.coreSkills),
        secondarySkills: merge(p.secondarySkills, s.secondarySkills),
      }));
      setResumeState(
        `Read ${file.name}: found ${s.coreSkills.length + s.secondarySkills.length} skills. Review them below, then save.`,
      );
    } catch {
      setError("Upload failed. Check your connection and try again.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const result = await postJson("/api/profile", profile);
    if (result.ok) {
      router.push("/dashboard");
      router.refresh();
      return;
    }
    setError(result.error);
    setSaving(false);
  }

  return (
    <form onSubmit={save} className="mt-6 space-y-6">
      <section className="card p-6">
        <h2 className="font-semibold">1. Resume</h2>
        <p className="mt-1 text-sm text-slate-600">Upload a PDF and LeoPad fills in the skills it recognizes.</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className="btn-secondary" disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? "Reading resume…" : hasResume || resumeState ? "Upload a new resume" : "Upload resume (PDF)"}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
          />
          {resumeState && <span className="text-sm text-emerald-700">{resumeState}</span>}
        </div>
      </section>

      <section className="card space-y-5 p-6">
        <h2 className="font-semibold">2. Roles you want</h2>
        <div>
          <label className="label" htmlFor="targetTitles">Target job titles</label>
          <TagInput
            id="targetTitles"
            value={profile.targetTitles}
            onChange={(v) => set("targetTitles", v)}
            placeholder="Type a title and press Enter"
            suggestions={ROLE_SUGGESTIONS}
          />
        </div>
        <div>
          <label className="label" htmlFor="excludeTitleTerms">Skip titles containing</label>
          <TagInput id="excludeTitleTerms" value={profile.excludeTitleTerms} onChange={(v) => set("excludeTitleTerms", v)} />
        </div>
      </section>

      <section className="card space-y-5 p-6">
        <h2 className="font-semibold">3. Your experience</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="fullName">Full name</label>
            <input id="fullName" className="input" value={profile.fullName} onChange={(e) => set("fullName", e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="years">Years of experience</label>
            <input
              id="years"
              type="number"
              min={0}
              max={50}
              step={0.5}
              className="input"
              value={profile.yearsExperience}
              onChange={(e) => set("yearsExperience", Number(e.target.value))}
            />
            <p className="hint">Roles asking for much more than this rank lower.</p>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="coreSkills">Core skills</label>
          <TagInput id="coreSkills" value={profile.coreSkills} onChange={(v) => set("coreSkills", v)} placeholder="SQL, Tableau, requirements…" />
          <p className="hint">Your strongest skills. These count double when scoring.</p>
        </div>
        <div>
          <label className="label" htmlFor="secondarySkills">Other skills</label>
          <TagInput id="secondarySkills" value={profile.secondarySkills} onChange={(v) => set("secondarySkills", v)} />
        </div>
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="font-semibold">4. Location and work authorization</h2>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={profile.needsSponsorship} onChange={(e) => set("needsSponsorship", e.target.checked)} />
          <span>
            <span className="font-medium">I need visa sponsorship</span>
            <span className="block text-slate-500">Hides roles whose posting says they won&apos;t sponsor.</span>
          </span>
        </label>
        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={profile.usOnly} onChange={(e) => set("usOnly", e.target.checked)} />
          <span className="font-medium">Only show roles in the US</span>
        </label>
        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={profile.remoteOk} onChange={(e) => set("remoteOk", e.target.checked)} />
          <span className="font-medium">Open to remote roles</span>
        </label>
        <div>
          <label className="label" htmlFor="preferredLocations">Preferred locations</label>
          <TagInput
            id="preferredLocations"
            value={profile.preferredLocations}
            onChange={(v) => set("preferredLocations", v)}
            placeholder="San Diego, Remote…"
          />
          <p className="hint">Roles here get a small boost.</p>
        </div>
      </section>

      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      <div className="flex justify-end">
        <button type="submit" className="btn-primary px-5 py-2.5" disabled={saving}>
          {saving ? "Saving…" : "Save and see matches"}
        </button>
      </div>
    </form>
  );
}
