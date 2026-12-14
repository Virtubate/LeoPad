"use client";

import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { ApplicationProfile } from "@/lib/profile/application-profile";
import { postJson } from "@/lib/core/client";
import {
  EMPTY_RESUME_PROFILE,
  yearsOfExperience,
  type EducationEntry,
  type ResumeProfile,
  type WorkEntry,
} from "@/lib/profile/resume-profile";
import { TagInput } from "./TagInput";

type Background = ApplicationProfile["background"];
type Tab = "experience" | "education" | "skills" | "certifications" | "projects" | "summary";

const TABS: { id: Tab; label: string }[] = [
  { id: "experience", label: "Experience" },
  { id: "education", label: "Education" },
  { id: "skills", label: "Skills" },
  { id: "certifications", label: "Certifications" },
  { id: "projects", label: "Projects" },
  { id: "summary", label: "Summary" },
];

const EMPTY_JOB: WorkEntry = { title: "", company: "", location: "", start: "", end: "", bullets: [] };
const EMPTY_SCHOOL: EducationEntry = { school: "", degree: "", field: "", startYear: "", endYear: "" };

function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`block ${wide ? "sm:col-span-2" : ""}`}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

function RemoveButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="icon-btn h-8 w-8 text-slate-400 hover:text-rose-600">
      <Trash2 className="h-4 w-4" />
    </button>
  );
}

function AddButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="btn-secondary">
      <Plus className="h-4 w-4" /> {children}
    </button>
  );
}

/**
 * The resume in structured form: every job, school, skill group, certification and project the AI
 * read from it, editable. Saving carries the current job and years of experience into the profile.
 */
export function ResumeDetails({
  initial,
  hasResume,
  onApplied,
}: {
  initial: { profile: ResumeProfile; readAt: string } | null;
  hasResume: boolean;
  onApplied: (background: Background) => void;
}) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState<ResumeProfile>(initial?.profile ?? EMPTY_RESUME_PROFILE);
  const [tab, setTab] = useState<Tab>("experience");
  const [busy, setBusy] = useState<"read" | "save" | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved?.profile ?? EMPTY_RESUME_PROFILE);
  const years = yearsOfExperience(draft.experience);

  const update = <K extends keyof ResumeProfile>(key: K, value: ResumeProfile[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setNote(null);
  };
  const updateAt = <K extends "experience" | "education" | "skills" | "certifications" | "projects">(key: K, i: number, patch: Partial<ResumeProfile[K][number]>) =>
    update(key, draft[key].map((x, j) => (j === i ? { ...x, ...patch } : x)) as ResumeProfile[K]);
  const removeAt = <K extends "experience" | "education" | "skills" | "certifications" | "projects">(key: K, i: number) =>
    update(key, draft[key].filter((_, j) => j !== i) as ResumeProfile[K]);

  function accept(data: { profile: ResumeProfile; background: Background | null }, text: string) {
    setSaved({ profile: data.profile, readAt: new Date().toISOString() });
    setDraft(data.profile);
    if (data.background) onApplied(data.background);
    setNote({ ok: true, text });
  }

  async function read() {
    setBusy("read");
    setNote({ ok: true, text: "Reading your resume. This takes about 20 seconds…" });
    const result = await postJson<{ profile: ResumeProfile; background: Background | null }>("/api/resume/read", {});
    setBusy(null);
    if (!result.ok) return setNote({ ok: false, text: result.error });
    accept(result.data, "Read from your resume. Check each section and fix anything that's off.");
  }

  async function save() {
    setBusy("save");
    const result = await postJson<{ profile: ResumeProfile; background: Background | null }>("/api/resume/profile", { profile: draft });
    setBusy(null);
    if (!result.ok) return setNote({ ok: false, text: result.error });
    accept(result.data, "Saved.");
  }

  if (!saved) {
    return (
      <div className="rounded-2xl bg-slate-50 px-6 py-12 text-center">
        <p className="font-display text-xl">Let LeoPad read your resume</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
          It pulls out every job, school, skill and certification, works out your years of experience, and fills your profile.
          Nothing is added that your resume doesn&apos;t say.
        </p>
        <button type="button" className="btn-primary mt-5" disabled={!hasResume || busy !== null} onClick={read}>
          {busy === "read" ? "Reading…" : hasResume ? "Read my resume" : "Upload a resume first"}
        </button>
        {note && <p className={`mt-3 text-sm ${note.ok ? "text-slate-500" : "text-rose-600"}`}>{note.text}</p>}
      </div>
    );
  }

  const count: Record<Tab, number | null> = {
    experience: draft.experience.length,
    education: draft.education.length,
    skills: draft.skills.reduce((n, g) => n + g.items.length, 0),
    certifications: draft.certifications.length,
    projects: draft.projects.length,
    summary: null,
  };

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="font-display text-xl">Resume details</h3>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Read from your resume on {new Date(saved.readAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}.
            {years !== null && <> Your work history adds up to <strong className="font-medium text-slate-900">{years} years</strong> of experience, which LeoPad uses for matching, fit reviews and forms.</>}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" className="btn-ghost" disabled={busy !== null} onClick={read} title="Read the uploaded resume again; replaces these details">
            <RefreshCw className={`h-4 w-4 ${busy === "read" ? "animate-spin" : ""}`} /> Read again
          </button>
          {dirty && (
            <>
              <button type="button" className="btn-secondary" disabled={busy !== null} onClick={() => setDraft(saved.profile)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={busy !== null} onClick={save}>{busy === "save" ? "Saving…" : "Save changes"}</button>
            </>
          )}
        </div>
      </div>
      {note && <p className={`mt-3 text-sm ${note.ok ? "text-emerald-700" : "text-rose-600"}`}>{note.text}</p>}

      <div className="mt-6 flex w-fit flex-wrap gap-1 rounded-full bg-slate-100 p-1 text-sm">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition ${tab === t.id ? "bg-white font-medium text-slate-950 shadow-sm" : "text-slate-500 hover:text-slate-900"}`}
          >
            {t.label}
            {count[t.id] !== null && <span className="text-xs text-slate-400">{count[t.id]}</span>}
          </button>
        ))}
      </div>

      <div className="mt-6 space-y-4">
        {tab === "experience" && (
          <>
            {draft.experience.map((e, i) => (
              <section key={i} className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <p className="font-semibold">{e.title || "New role"}{e.company && <span className="font-normal text-slate-500"> · {e.company}</span>}</p>
                  <RemoveButton label="Remove this role" onClick={() => removeAt("experience", i)} />
                </div>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Field label="Title"><input className="input" value={e.title} onChange={(ev) => updateAt("experience", i, { title: ev.target.value })} /></Field>
                  <Field label="Company"><input className="input" value={e.company} onChange={(ev) => updateAt("experience", i, { company: ev.target.value })} /></Field>
                  <Field label="Location" wide><input className="input" value={e.location} onChange={(ev) => updateAt("experience", i, { location: ev.target.value })} /></Field>
                  <Field label="Started"><input type="month" className="input" value={e.start} onChange={(ev) => updateAt("experience", i, { start: ev.target.value })} /></Field>
                  <Field label="Ended">
                    <div className="flex items-center gap-3">
                      <input type="month" className="input" disabled={e.end === "present"} value={e.end === "present" ? "" : e.end} onChange={(ev) => updateAt("experience", i, { end: ev.target.value })} />
                      <label className="flex shrink-0 items-center gap-1.5 text-sm text-slate-600">
                        <input type="checkbox" checked={e.end === "present"} onChange={(ev) => updateAt("experience", i, { end: ev.target.checked ? "present" : "" })} />
                        Current
                      </label>
                    </div>
                  </Field>
                  <Field label="What you did (one point per line)" wide>
                    <textarea
                      className="input min-h-32 leading-relaxed"
                      value={e.bullets.join("\n")}
                      onChange={(ev) => updateAt("experience", i, { bullets: ev.target.value.split("\n") })}
                      onBlur={() => updateAt("experience", i, { bullets: e.bullets.map((b) => b.trim()).filter(Boolean) })}
                    />
                  </Field>
                </div>
              </section>
            ))}
            <AddButton onClick={() => update("experience", [...draft.experience, EMPTY_JOB])}>Add a role</AddButton>
          </>
        )}

        {tab === "education" && (
          <>
            {draft.education.map((e, i) => (
              <section key={i} className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <p className="font-semibold">{e.school || "New school"}</p>
                  <RemoveButton label="Remove this school" onClick={() => removeAt("education", i)} />
                </div>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Field label="School" wide><input className="input" value={e.school} onChange={(ev) => updateAt("education", i, { school: ev.target.value })} /></Field>
                  <Field label="Degree"><input className="input" value={e.degree} onChange={(ev) => updateAt("education", i, { degree: ev.target.value })} /></Field>
                  <Field label="Field of study"><input className="input" value={e.field} onChange={(ev) => updateAt("education", i, { field: ev.target.value })} /></Field>
                  <Field label="Start year"><input className="input" inputMode="numeric" value={e.startYear} onChange={(ev) => updateAt("education", i, { startYear: ev.target.value })} /></Field>
                  <Field label="End year"><input className="input" inputMode="numeric" value={e.endYear} onChange={(ev) => updateAt("education", i, { endYear: ev.target.value })} /></Field>
                </div>
              </section>
            ))}
            <AddButton onClick={() => update("education", [...draft.education, EMPTY_SCHOOL])}>Add a school</AddButton>
          </>
        )}

        {tab === "skills" && (
          <>
            {draft.skills.map((g, i) => (
              <section key={i} className="card p-5">
                <div className="flex items-center gap-3">
                  <input className="input font-medium" value={g.name} aria-label="Group name" onChange={(ev) => updateAt("skills", i, { name: ev.target.value })} />
                  <RemoveButton label="Remove this group" onClick={() => removeAt("skills", i)} />
                </div>
                <div className="mt-3">
                  <TagInput id={`skills-${i}`} value={g.items} onChange={(items) => updateAt("skills", i, { items })} placeholder="Add a skill and press Enter" />
                </div>
              </section>
            ))}
            <AddButton onClick={() => update("skills", [...draft.skills, { name: "Skills", items: [] }])}>Add a group</AddButton>
          </>
        )}

        {tab === "certifications" && (
          <>
            {draft.certifications.map((c, i) => (
              <section key={i} className="card grid gap-4 p-5 sm:grid-cols-[1fr_12rem_6rem_auto] sm:items-end">
                <Field label="Certification"><input className="input" value={c.name} onChange={(ev) => updateAt("certifications", i, { name: ev.target.value })} /></Field>
                <Field label="Issued by"><input className="input" value={c.issuer} onChange={(ev) => updateAt("certifications", i, { issuer: ev.target.value })} /></Field>
                <Field label="Year"><input className="input" inputMode="numeric" value={c.year} onChange={(ev) => updateAt("certifications", i, { year: ev.target.value })} /></Field>
                <RemoveButton label="Remove this certification" onClick={() => removeAt("certifications", i)} />
              </section>
            ))}
            <AddButton onClick={() => update("certifications", [...draft.certifications, { name: "", issuer: "", year: "" }])}>Add a certification</AddButton>
          </>
        )}

        {tab === "projects" && (
          <>
            {draft.projects.map((p, i) => (
              <section key={i} className="card p-5">
                <div className="flex items-center gap-3">
                  <input className="input font-medium" value={p.name} aria-label="Project name" onChange={(ev) => updateAt("projects", i, { name: ev.target.value })} />
                  <RemoveButton label="Remove this project" onClick={() => removeAt("projects", i)} />
                </div>
                <textarea className="input mt-3 min-h-20 leading-relaxed" value={p.description} aria-label="What it does" onChange={(ev) => updateAt("projects", i, { description: ev.target.value })} />
              </section>
            ))}
            <AddButton onClick={() => update("projects", [...draft.projects, { name: "", description: "" }])}>Add a project</AddButton>
          </>
        )}

        {tab === "summary" && (
          <section className="card p-5">
            <Field label="Professional summary">
              <textarea className="input min-h-40 leading-relaxed" value={draft.summary} onChange={(ev) => update("summary", ev.target.value)} />
            </Field>
            <p className="hint">As written on your resume. Tailored resumes rewrite it for each job.</p>
          </section>
        )}
      </div>
    </div>
  );
}
