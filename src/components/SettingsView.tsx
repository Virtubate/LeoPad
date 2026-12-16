"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  EEO_OPTIONS,
  missingAnswers,
  VISA_STATUSES,
  WORK_MODES,
  type ApplicationProfile,
  type Education,
  type YesNo,
} from "@/lib/profile/application-profile";
import { postJson } from "@/lib/core/client";
import type { ResumeSuggestions } from "@/lib/profile/resume";
import { fillFromResume, SECTIONS, sectionOfMissing, type SectionId } from "@/lib/profile/settings";
import type { SearchProfile } from "@/lib/core/types";
import type { ResumeProfile } from "@/lib/profile/resume-profile";
import { AddressCheckNote } from "./AddressCheckNote";
import { AddressInput } from "./AddressInput";
import { ResumeDetails } from "./ResumeDetails";
import { TagInput } from "./TagInput";
import { ExternalLink } from "lucide-react";

const ROLE_SUGGESTIONS = [
  "Product Owner", "Product Analyst", "Technical Product Analyst", "Business Systems Analyst",
  "Business Analyst", "Data Analyst", "Finance Systems Analyst", "Product Manager", "Product Operations",
];

type App = Omit<ApplicationProfile, "documents"> & { documents: ApplicationProfile["documents"] };
type Group = keyof App;

function merge(current: string[], extra: string[]): string[] {
  const seen = new Set(current.map((s) => s.toLowerCase()));
  return [...current, ...extra.filter((s) => !seen.has(s.toLowerCase()))];
}

function Block({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="border-b border-slate-100 py-7 first:pt-0 last:border-0">
      <h3 className="font-display text-xl">{title}</h3>
      {hint && <p className="mt-1 max-w-2xl text-sm text-slate-500">{hint}</p>}
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}

function Grid({ children, cols = 2 }: { children: ReactNode; cols?: 2 | 3 | 4 }) {
  const c = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4" }[cols];
  return <div className={`grid gap-5 ${c}`}>{children}</div>;
}

export function SettingsView(props: {
  search: SearchProfile;
  application: ApplicationProfile;
  hasResume: boolean;
  resumeProfile: { profile: ResumeProfile; readAt: string } | null;
  autoApply: ReactNode;
  companies: ReactNode;
  waitingQuestions: ReactNode;
  savedAnswers: ReactNode;
  commonQuestions: ReactNode;
  waiting: number;
  /** The Admin section, for the admin's account only. */
  admin?: ReactNode;
  /** The connected application inbox, whose address applications go out with. */
  inbox?: string | null;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const sections = SECTIONS.filter((s) => s.id !== "admin" || props.admin);
  const fromUrl = (sections.find((s) => s.id === params.get("s"))?.id ?? "profile") as SectionId;
  const [section, setSection] = useState<SectionId>(fromUrl);
  useEffect(() => setSection(fromUrl), [fromUrl]);
  const [search, setSearch] = useState(props.search);
  const [app, setApp] = useState<App>(props.application);
  const [resumeProfile, setResumeProfile] = useState(props.resumeProfile);
  const [state, setState] = useState<"saved" | "saving" | "error">("saved");
  const [answersTab, setAnswersTab] = useState<"answers" | "waiting">(props.waiting > 0 ? "waiting" : "answers");
  const [error, setError] = useState<string | null>(null);
  const dirty = useRef(false);
  const missing = missingAnswers(app);

  useEffect(() => {
    if (!dirty.current) return;
    const timer = setTimeout(async () => {
      setState("saving");
      const result = await postJson<{ searchReady: boolean }>("/api/settings", { search, application: app });
      if (!result.ok) {
        setState("error");
        setError(result.error);
        return;
      }
      setState("saved");
      setError(result.data.searchReady ? null : "Add at least one target title and one core skill so LeoPad can find jobs for you.");
    }, 800);
    return () => clearTimeout(timer);
  }, [search, app]);

  function go(id: SectionId) {
    setSection(id);
    router.replace(`/settings?s=${id}`, { scroll: false });
  }

  function set<G extends Group, K extends keyof App[G]>(group: G, key: K, value: App[G][K]) {
    dirty.current = true;
    setApp((prev) => ({ ...prev, [group]: { ...prev[group], [key]: value } }));
  }
  function setS<K extends keyof SearchProfile>(key: K, value: SearchProfile[K]) {
    dirty.current = true;
    setSearch((prev) => ({ ...prev, [key]: value }));
  }

  const text = <G extends Group>(group: G, key: keyof App[G] & string, label: string, opts: { hint?: string; placeholder?: string; type?: string } = {}) => (
    <div>
      <label className="label" htmlFor={`${group}-${key}`}>{label}</label>
      <input
        id={`${group}-${key}`}
        type={opts.type ?? "text"}
        className="input"
        placeholder={opts.placeholder}
        value={app[group][key] as string}
        onChange={(e) => set(group, key, e.target.value as App[G][typeof key])}
      />
      {opts.hint && <p className="hint">{opts.hint}</p>}
    </div>
  );

  const yesNo = <G extends Group>(group: G, key: keyof App[G] & string, label: string, hint?: string) => {
    const value = app[group][key] as YesNo;
    return (
      <div>
        <span className="label">{label}</span>
        <div className="flex gap-2" role="radiogroup" aria-label={label}>
          {(["yes", "no"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={value === v}
              onClick={() => set(group, key, v as App[G][typeof key])}
              className={`min-w-16 rounded-lg border px-4 py-2 text-sm transition ${value === v ? "border-slate-950 bg-slate-950 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"}`}
            >
              {v === "yes" ? "Yes" : "No"}
            </button>
          ))}
        </div>
        {hint && <p className="hint">{hint}</p>}
      </div>
    );
  };

  const select = <G extends Group>(group: G, key: keyof App[G] & string, label: string, options: readonly string[], placeholder?: string) => (
    <div>
      <label className="label" htmlFor={`${group}-${key}`}>{label}</label>
      <select id={`${group}-${key}`} className="input" value={app[group][key] as string} onChange={(e) => set(group, key, e.target.value as App[G][typeof key])}>
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );

  const setEducation = (education: Education[]) => set("background", "education", education);

  /** Takes in what the resume reader changed on the server, so autosave doesn't write old values back. */
  function applyBackground(background: ApplicationProfile["background"]) {
    setApp((prev) => ({ ...prev, background }));
    const years = Number.parseFloat(background.yearsExperience);
    if (Number.isFinite(years)) setSearch((prev) => ({ ...prev, yearsExperience: years }));
  }

  /** After an upload, the server reads the new resume in the background; picks the result up when it lands. */
  async function awaitResumeReading(since: number) {
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      const res = await fetch("/api/resume/profile").catch(() => null);
      const data = res?.ok ? ((await res.json()) as { profile?: ResumeProfile; readAt?: string; background: ApplicationProfile["background"] | null }) : null;
      if (data?.profile && data.readAt && new Date(data.readAt).getTime() >= since) {
        setResumeProfile({ profile: data.profile, readAt: data.readAt });
        if (data.background) applyBackground(data.background);
        return;
      }
    }
  }
  const toggleDoc = (key: keyof App["documents"], value: boolean) => {
    dirty.current = true;
    setApp((prev) => ({ ...prev, documents: { ...prev.documents, [key]: value } }));
  };

  return (
    <div className="flex gap-10">
      <nav className="sticky top-6 hidden h-fit w-56 shrink-0 md:block">
        <ul className="space-y-1">
          {sections.map((s) => {
            const left = missing.filter((m) => sectionOfMissing(m) === s.id).length;
            return (
              <li key={s.id}>
                <button
                  onClick={() => go(s.id)}
                  className={`w-full rounded-xl px-3 py-2.5 text-left transition ${section === s.id ? "bg-slate-100" : "hover:bg-slate-50"}`}
                >
                  <span className="flex items-center justify-between text-sm font-medium text-slate-950">
                    {s.label}
                    {left > 0 && <span className="chip bg-amber-100 text-amber-800">{left}</span>}
                  </span>
                  <span className="text-xs text-slate-500">{s.hint}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-6 flex items-center gap-1.5 px-3 text-xs text-slate-500">
          <span className={`h-1.5 w-1.5 rounded-full ${state === "saved" ? "bg-emerald-500" : state === "saving" ? "bg-amber-400" : "bg-rose-500"}`} />
          {state === "saved" ? "Autosaved" : state === "saving" ? "Saving…" : "Not saved"}
        </p>
      </nav>

      <div className="min-w-0 max-w-4xl flex-1">
        <select className="input mb-6 md:hidden" value={section} onChange={(e) => go(e.target.value as SectionId)} aria-label="Section">
          {sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        {error && <p className="mb-5 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900">{error}</p>}

        {section === "profile" && (
          <>
            <ResumeBlock
              hasResume={props.hasResume}
              onSkills={(s) => {
                dirty.current = true;
                setSearch((p) => ({ ...p, coreSkills: merge(p.coreSkills, s.coreSkills), secondarySkills: merge(p.secondarySkills, s.secondarySkills) }));
                setApp((prev) => fillFromResume(prev, s));
                void awaitResumeReading(Date.now() - 1000);
              }}
            />
            <Block title="Contact" hint="Used on every application form.">
              <Grid cols={3}>
                {text("contact", "firstName", "Legal first name")}
                {text("contact", "lastName", "Legal last name")}
                {text("contact", "preferredFirstName", "Preferred first name", { hint: "Optional." })}
              </Grid>
              <Grid>
                {props.inbox ? (
                  <div>
                    <label className="label" htmlFor="contact-email">Email for applications</label>
                    <input id="contact-email" type="email" className="input text-slate-500" value={props.inbox} disabled readOnly />
                    <p className="hint">Your connected application inbox. To use another address, connect it under Auto-apply, Application email.</p>
                  </div>
                ) : (
                  text("contact", "email", "Email for applications", { type: "email", hint: "Employers reply here. Connect this Gmail under Auto-apply, Application email, so LeoPad can read the security codes sites send." })
                )}
                {text("contact", "phone", "Phone", { type: "tel", placeholder: "(619) 555-0100" })}
              </Grid>
              <div>
                <label className="label" htmlFor="contact-addressLine1">Street address</label>
                <AddressInput
                  id="contact-addressLine1"
                  value={app.contact.addressLine1}
                  onChange={(v) => set("contact", "addressLine1", v)}
                  onPick={(o) => {
                    dirty.current = true;
                    setApp((prev) => ({ ...prev, contact: { ...prev.contact, addressLine1: o.addressLine1, city: o.city, state: o.state, postalCode: o.postalCode, country: o.country } }));
                  }}
                />
              </div>
              <Grid cols={4}>
                {text("contact", "addressLine2", "Apt, suite")}
                {text("contact", "city", "City")}
                {text("contact", "state", "State", { placeholder: "CA" })}
                {text("contact", "postalCode", "ZIP code")}
              </Grid>
              <AddressCheckNote
                address={app.contact}
                onUse={(o) => {
                  dirty.current = true;
                  setApp((prev) => ({ ...prev, contact: { ...prev.contact, addressLine1: o.addressLine1, city: o.city, state: o.state, postalCode: o.postalCode, country: o.country } }));
                }}
              />
              <Grid cols={3}>
                {text("links", "linkedin", "LinkedIn", { placeholder: "https://www.linkedin.com/in/…" })}
                {text("links", "website", "Website", { hint: "Optional." })}
                {text("links", "github", "GitHub", { hint: "Optional." })}
              </Grid>
            </Block>
            <Block title="Experience" hint="Years and skills drive matching; the rest fills Employment and Education on forms.">
              <Grid cols={4}>
                {text("background", "currentTitle", "Current title")}
                {text("background", "currentEmployer", "Current employer")}
                {text("background", "currentStart", "Started", { placeholder: "July 2025" })}
                {text("background", "yearsExperience", "Years of experience", { placeholder: "4.5", hint: resumeProfile ? "Counted from the work history in Resume details; edit your roles there to change it." : undefined })}
              </Grid>
              <div>
                <label className="label" htmlFor="coreSkills">Core skills</label>
                <TagInput id="coreSkills" value={search.coreSkills} onChange={(v) => setS("coreSkills", v)} placeholder="SQL, Tableau, requirements…" />
                <p className="hint">Your strongest skills. They count double when matching.</p>
              </div>
              <div>
                <label className="label" htmlFor="secondarySkills">Other skills</label>
                <TagInput id="secondarySkills" value={search.secondarySkills} onChange={(v) => setS("secondarySkills", v)} />
              </div>
              <div className="space-y-3">
                <span className="label">Education</span>
                {app.background.education.map((ed, i) => (
                  <div key={i} className="grid gap-2 sm:grid-cols-[2fr_1.5fr_1.5fr_80px_80px_auto]">
                    {(["school", "degree", "field", "startYear", "endYear"] as const).map((field) => (
                      <input
                        key={field}
                        aria-label={field}
                        className="input"
                        placeholder={{ school: "School", degree: "Degree", field: "Field of study", startYear: "Start", endYear: "End" }[field]}
                        value={ed[field]}
                        onChange={(e) => setEducation(app.background.education.map((x, j) => (j === i ? { ...x, [field]: e.target.value } : x)))}
                      />
                    ))}
                    <button type="button" className="btn-ghost" onClick={() => setEducation(app.background.education.filter((_, j) => j !== i))}>Remove</button>
                  </div>
                ))}
                {app.background.education.length < 6 && (
                  <button type="button" className="btn-secondary" onClick={() => setEducation([...app.background.education, { school: "", degree: "", field: "", startYear: "", endYear: "" }])}>
                    + Add education
                  </button>
                )}
              </div>
              <div>
                <label className="label" htmlFor="formerEmployers">Companies you worked for before</label>
                <textarea
                  id="formerEmployers"
                  className="input min-h-20"
                  value={app.background.formerEmployers}
                  onChange={(e) => set("background", "formerEmployers", e.target.value)}
                  placeholder="One per line. Answers &quot;Have you worked here before?&quot;"
                />
              </div>
              <div>
                <label className="label" htmlFor="about">About you</label>
                <textarea
                  id="about"
                  className="input min-h-28"
                  value={app.background.about}
                  onChange={(e) => set("background", "about", e.target.value)}
                  placeholder="A few lines in your own words: what drives you, the work and teams you like, strengths."
                />
                <p className="hint">The AI uses this, the posting and your resume to answer &quot;Why do you want to work here?&quot;.</p>
              </div>
            </Block>
          </>
        )}

        {section === "resume" && (
          <ResumeDetails key={resumeProfile?.readAt ?? "none"} initial={resumeProfile} hasResume={props.hasResume} onApplied={applyBackground} />
        )}

        {section === "eligibility" && (
          <Block title="Work eligibility" hint="Used to answer authorization questions, and to hide or skip jobs that won't sponsor you.">
            <Grid>
              {yesNo("workAuth", "authorizedUS", "Are you legally authorized to work in the US?", "Yes if you hold a valid work visa such as H-1B.")}
              {select("workAuth", "visaStatus", "Current work status", VISA_STATUSES, "Choose one")}
              {yesNo("workAuth", "sponsorshipNow", "Do you need sponsorship now?", "Yes for an H-1B transfer.")}
              {yesNo("workAuth", "sponsorshipFuture", "Will you need sponsorship in the future?")}
            </Grid>
            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-slate-900" checked={search.usOnly} onChange={(e) => setS("usOnly", e.target.checked)} />
              <span><span className="font-medium">Only show jobs in the US</span><span className="block text-xs text-slate-500">Turn off to also see jobs abroad.</span></span>
            </label>
            {(app.workAuth.sponsorshipNow === "yes" || app.workAuth.sponsorshipFuture === "yes") && (
              <p className="text-sm text-slate-500">Because you need sponsorship, jobs that say they won&apos;t sponsor are hidden and never auto-applied to.</p>
            )}
          </Block>
        )}

        {section === "preferences" && (
          <>
            <Block title="Roles" hint="What LeoPad searches for.">
              <div>
                <label className="label" htmlFor="targetTitles">Target job titles</label>
                <TagInput id="targetTitles" value={search.targetTitles} onChange={(v) => setS("targetTitles", v)} placeholder="Type a title and press Enter" suggestions={ROLE_SUGGESTIONS} />
              </div>
              <div>
                <label className="label" htmlFor="excludeTitleTerms">Skip titles containing</label>
                <TagInput id="excludeTitleTerms" value={search.excludeTitleTerms} onChange={(v) => setS("excludeTitleTerms", v)} />
              </div>
            </Block>
            <Block title="Where and how" hint="Work arrangements also decide which jobs auto-apply skips.">
              <div>
                <span className="label">Work arrangements you accept</span>
                <div className="flex flex-wrap gap-2">
                  {WORK_MODES.map((mode) => {
                    const on = app.preferences.workModes.includes(mode);
                    return (
                      <button
                        key={mode}
                        type="button"
                        className={on ? "pill-active" : "pill"}
                        onClick={() => set("preferences", "workModes", on ? app.preferences.workModes.filter((m) => m !== mode) : [...app.preferences.workModes, mode])}
                      >
                        {mode}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label className="label" htmlFor="preferredLocations">Preferred locations</label>
                <TagInput id="preferredLocations" value={search.preferredLocations} onChange={(v) => setS("preferredLocations", v)} placeholder="San Diego, Bay Area…" />
                <p className="hint">Jobs here rank a little higher.</p>
              </div>
              {yesNo("preferences", "relocate", "Willing to relocate?")}
            </Block>
            <Block title="Companies" hint="Which companies auto-apply sends applications to. Saved as you change them.">
              {props.companies}
            </Block>
            <Block title="Pay and timing">
              <Grid>
                <div>
                  <label className="label" htmlFor="salaryMin">Lowest yearly pay you&apos;d take</label>
                  <div className="relative">
                    <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-sm text-slate-400">$</span>
                    <input
                      id="salaryMin"
                      inputMode="numeric"
                      className="input pl-7"
                      placeholder="120,000"
                      value={search.salaryMin ? search.salaryMin.toLocaleString("en-US") : ""}
                      onChange={(e) => setS("salaryMin", Number(e.target.value.replace(/[^0-9]/g, "")) || 0)}
                    />
                  </div>
                  <p className="hint">Jobs whose posted range tops out below this are hidden. Never shown to employers.</p>
                </div>
                {text("preferences", "salaryExpectation", "Salary to give on applications", { placeholder: "$160,000", hint: "Typed as written when a form asks. Jobs paying this rank higher." })}
                {text("preferences", "earliestStart", "Earliest start date", { placeholder: "2 weeks after offer" })}
                {text("preferences", "noticePeriod", "Notice period", { placeholder: "2 weeks", hint: "Optional." })}
              </Grid>
            </Block>
          </>
        )}

        {section === "auto-apply" && (
          <>
            {props.autoApply}
            <Block title="Documents">
              <label className="flex items-center gap-3 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-slate-900" checked={app.documents.tailorResume} onChange={(e) => toggleDoc("tailorResume", e.target.checked)} />
                <span><span className="font-medium">Tailor my resume for each job</span><span className="block text-xs text-slate-500">Your wording and layout, with the most relevant lines first.</span></span>
              </label>
              <label className="flex items-center gap-3 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-slate-900" checked={app.documents.coverLetter} onChange={(e) => toggleDoc("coverLetter", e.target.checked)} />
                <span><span className="font-medium">Attach a cover letter when the form takes one</span><span className="block text-xs text-slate-500">Needs tailoring on.</span></span>
              </label>
            </Block>
          </>
        )}

        {section === "admin" && props.admin}

        {section === "answers" && (
          <>
            <div className="mb-7 flex gap-1 rounded-full bg-slate-100 p-1 text-sm w-fit">
              {(["answers", "waiting"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setAnswersTab(t)}
                  className={`flex items-center gap-2 rounded-full px-4 py-1.5 transition ${answersTab === t ? "bg-white font-medium text-slate-950 shadow-sm" : "text-slate-500 hover:text-slate-900"}`}
                >
                  {t === "answers" ? "Your answers" : "Awaiting you"}
                  {t === "waiting" && props.waiting > 0 && <span className="chip bg-amber-100 text-amber-800">{props.waiting}</span>}
                </button>
              ))}
            </div>
          </>
        )}
        {section === "answers" && answersTab === "waiting" && props.waitingQuestions}
        {section === "answers" && answersTab === "answers" && (
          <>
            <Block title="Standard questions" hint="Asked on most forms.">
              <Grid>
                {yesNo("standard", "over18", "Are you 18 or older?")}
                {yesNo("standard", "backgroundCheck", "Willing to complete a background check?")}
                {yesNo("standard", "nonCompete", "Bound by a non-compete agreement?")}
                {yesNo("standard", "relativesAtCompany", "Relatives working at companies you apply to?")}
                {text("standard", "heardAbout", "How did you hear about the job?")}
              </Grid>
            </Block>
            <Block title="Voluntary self-identification" hint="For US equal opportunity reporting. Optional; never affects your application.">
              <Grid>
                {select("eeo", "gender", "Gender", EEO_OPTIONS.gender)}
                {select("eeo", "hispanicLatino", "Hispanic or Latino", EEO_OPTIONS.hispanicLatino)}
                {select("eeo", "race", "Race", EEO_OPTIONS.race)}
                {select("eeo", "veteran", "Veteran status", EEO_OPTIONS.veteran)}
                {select("eeo", "disability", "Disability", EEO_OPTIONS.disability)}
              </Grid>
            </Block>
            <section className="space-y-4 py-7">
              {props.savedAnswers}
              {props.commonQuestions}
            </section>
          </>
        )}
        <p className="mt-6 text-xs text-slate-400">Your answers are stored encrypted and only used to fill in your applications.</p>
      </div>
    </div>
  );
}

function ResumeBlock({ hasResume, onSkills }: { hasResume: boolean; onSkills: (s: ResumeSuggestions) => void }) {
  const [onFile, setOnFile] = useState(hasResume);
  const [version, setVersion] = useState(0);
  const [preview, setPreview] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    setUploading(true);
    setNote(null);
    const body = new FormData();
    body.append("resume", file);
    try {
      const resp = await fetch("/api/resume", { method: "POST", body });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) return setNote({ ok: false, text: data.error ?? "Upload failed." });
      const s: ResumeSuggestions = data.suggestions;
      onSkills(s);
      setNote({ ok: true, text: `Read ${file.name}: found ${s.coreSkills.length + s.secondarySkills.length} skills, added below.` });
      setOnFile(true);
      setVersion((v) => v + 1);
    } catch {
      setNote({ ok: false, text: "Upload failed. Check your connection and try again." });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <Block title="Resume" hint="A PDF. LeoPad matches, reviews fit and tailors from it. Replacing it re-checks jobs waiting to be sent.">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={onFile ? "btn-secondary" : "btn-primary"} disabled={uploading} onClick={() => fileRef.current?.click()}>
          {uploading ? "Reading resume…" : onFile ? "Replace resume" : "Upload resume (PDF)"}
        </button>
        {onFile && (
          <>
            <a href={`/api/resume?v=${version}`} target="_blank" rel="noreferrer" className="btn-ghost">Open <ExternalLink className="h-3.5 w-3.5" /></a>
            <button type="button" className="btn-ghost" onClick={() => setPreview((v) => !v)}>{preview ? "Hide preview" : "Preview"}</button>
          </>
        )}
      </div>
      <input ref={fileRef} type="file" accept="application/pdf" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      {note && <p className={`text-sm ${note.ok ? "text-emerald-700" : "text-rose-600"}`}>{note.text}</p>}
      {onFile && preview && <iframe key={version} src={`/api/resume?v=${version}#view=FitH`} title="Your resume" className="h-[36rem] w-full rounded-xl border border-slate-200" />}
    </Block>
  );
}
