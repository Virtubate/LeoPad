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
  const [onFile, setOnFile] = useState(hasResume);
  const [version, setVersion] = useState(0);
  const [preview, setPreview] = useState(false);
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
        `Read ${file.name}: found ${s.coreSkills.length + s.secondarySkills.length} skills. Review them, then save.`,
      );
      setOnFile(true);
      setVersion((v) => v + 1);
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

  const salaryInput = (key: "salaryMin" | "salaryMax", label: string, hint: string) => (
    <div>
      <label className="label" htmlFor={key}>{label}</label>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-slate-400">$</span>
        <input
          id={key}
          inputMode="numeric"
          className="input pl-7"
          placeholder={key === "salaryMin" ? "120,000" : "160,000"}
          value={profile[key] ? profile[key].toLocaleString("en-US") : ""}
          onChange={(e) => set(key, Number(e.target.value.replace(/[^0-9]/g, "")) || 0)}
        />
      </div>
      <p className="hint">{hint}</p>
    </div>
  );

  return (
    <form onSubmit={save} className="grid items-start gap-4 xl:grid-cols-2">
      <div className="space-y-4">
        <section className="card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">Resume</h2>
              <p className="mt-0.5 text-sm text-slate-600">A PDF. LeoPad reads the skills it recognizes and tailors from it.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onFile && (
                <>
                  <a href={`/api/resume?v=${version}`} target="_blank" rel="noreferrer" className="btn-secondary">View resume</a>
                  <button type="button" className="btn-ghost" onClick={() => setPreview((v) => !v)}>
                    {preview ? "Hide preview" : "Preview"}
                  </button>
                </>
              )}
              <button type="button" className={onFile ? "btn-ghost" : "btn-primary"} disabled={uploading} onClick={() => fileRef.current?.click()}>
                {uploading ? "Reading resume…" : onFile ? "Replace" : "Upload resume (PDF)"}
              </button>
            </div>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
          />
          {resumeState && <p className="mt-3 text-sm text-emerald-700">{resumeState}</p>}
          {onFile && (
            <p className="hint mt-2">
              Replacing it makes the AI re-read your top matches against the new resume, so jobs waiting to be sent pause
              until they are re-checked. Applications already sent keep the resume they went with.
            </p>
          )}
          {onFile && preview && (
            <iframe key={version} src={`/api/resume?v=${version}#view=FitH`} title="Your resume" className="mt-3 h-[36rem] w-full rounded-lg border border-slate-200" />
          )}
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">Roles you want</h2>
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

        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">Salary</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {salaryInput("salaryMin", "Minimum yearly pay", "Jobs whose posted range tops out below this are hidden.")}
            {salaryInput("salaryMax", "Target yearly pay (optional)", "Jobs whose range reaches this rank a little higher.")}
          </div>
          <p className="hint">Many postings don&apos;t list pay; those are kept. Leave both empty to ignore pay.</p>
        </section>
      </div>

      <div className="space-y-4">
        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">Your experience</h2>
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

        <section className="card space-y-3 p-5">
          <h2 className="font-semibold">Location and work authorization</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={profile.needsSponsorship} onChange={(e) => set("needsSponsorship", e.target.checked)} />
              <span>
                <span className="font-medium">I need visa sponsorship</span>
                <span className="block text-xs text-slate-500">Hides roles that say they won&apos;t sponsor.</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={profile.usOnly} onChange={(e) => set("usOnly", e.target.checked)} />
              <span className="font-medium">Only roles in the US</span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={profile.remoteOk} onChange={(e) => set("remoteOk", e.target.checked)} />
              <span className="font-medium">Open to remote roles</span>
            </label>
          </div>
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
      </div>

      <div className="sticky bottom-4 flex items-center justify-end gap-3 xl:col-span-2">
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        <button type="submit" className="btn-primary px-5 py-2.5 shadow-lg" disabled={saving}>
          {saving ? "Saving…" : "Save and see matches"}
        </button>
      </div>
    </form>
  );
}
