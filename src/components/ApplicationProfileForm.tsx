"use client";

import { useState } from "react";
import {
  EEO_OPTIONS,
  EMPTY_APPLICATION_PROFILE,
  VISA_STATUSES,
  WORK_MODES,
  missingAnswers,
  type ApplicationProfile,
  type Education,
  type YesNo,
} from "@/lib/application-profile";
import { postJson } from "@/lib/client";

const REQUIRED_COUNT = missingAnswers(EMPTY_APPLICATION_PROFILE).length;

type Sections = Omit<ApplicationProfile, "documents">;
type SectionName = keyof Sections;

export function ApplicationProfileForm({ initial, isNew }: { initial: ApplicationProfile; isNew: boolean }) {
  const [p, setP] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const missing = missingAnswers(p);

  function set<S extends SectionName, K extends keyof Sections[S]>(section: S, key: K, value: Sections[S][K]) {
    setP((prev) => ({ ...prev, [section]: { ...prev[section], [key]: value } }));
    setMessage(null);
  }

  function text<S extends SectionName>(section: S, key: keyof Sections[S] & string, label: string, opts: { hint?: string; placeholder?: string; type?: string } = {}) {
    const id = `${section}-${key}`;
    return (
      <div>
        <label className="label" htmlFor={id}>{label}</label>
        <input
          id={id}
          type={opts.type ?? "text"}
          className="input"
          placeholder={opts.placeholder}
          value={p[section][key] as string}
          onChange={(e) => set(section, key, e.target.value as Sections[S][typeof key])}
        />
        {opts.hint && <p className="hint">{opts.hint}</p>}
      </div>
    );
  }

  function yesNo<S extends SectionName>(section: S, key: keyof Sections[S] & string, label: string, hint?: string) {
    const value = p[section][key] as YesNo;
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
              onClick={() => set(section, key, v as Sections[S][typeof key])}
              className={`btn min-w-20 border ${value === v ? "border-indigo-600 bg-indigo-50 text-indigo-700" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
            >
              {v === "yes" ? "Yes" : "No"}
            </button>
          ))}
        </div>
        {hint && <p className="hint">{hint}</p>}
      </div>
    );
  }

  function select<S extends SectionName>(section: S, key: keyof Sections[S] & string, label: string, options: readonly string[], placeholder?: string) {
    const id = `${section}-${key}`;
    return (
      <div>
        <label className="label" htmlFor={id}>{label}</label>
        <select
          id={id}
          className="input"
          value={p[section][key] as string}
          onChange={(e) => set(section, key, e.target.value as Sections[S][typeof key])}
        >
          {placeholder && <option value="">{placeholder}</option>}
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>
    );
  }

  function setEducation(education: Education[]) {
    set("background", "education", education);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    const result = await postJson<{ missing: string[] }>("/api/application-profile", p);
    setSaving(false);
    setMessage(
      result.ok
        ? {
            ok: true,
            text: result.data.missing.length
              ? `Saved. ${result.data.missing.length} answers still needed before LeoPad can apply for you.`
              : "Saved. Your answers are complete.",
          }
        : { ok: false, text: result.error },
    );
  }

  return (
    <div className="space-y-4">
      <div className={`card p-5 ${missing.length ? "" : "border-emerald-200 bg-emerald-50"}`}>
        <div className="flex items-center justify-between gap-4">
          <p className="font-medium">
            {missing.length ? `${missing.length} answers left before LeoPad can apply for you` : "All required answers are in"}
          </p>
          <span className="text-sm text-slate-500">{isNew ? "Not saved yet" : "Saved"}</span>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${Math.round(((REQUIRED_COUNT - missing.length) / REQUIRED_COUNT) * 100)}%` }} />
        </div>
        {missing.length > 0 && <p className="hint mt-2">Still needed: {missing.join(", ")}.</p>}
      </div>

      <form onSubmit={save} className="grid items-start gap-4 xl:grid-cols-2">
        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">1. Contact</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {text("contact", "firstName", "Legal first name")}
            {text("contact", "lastName", "Legal last name")}
            {text("contact", "preferredFirstName", "Preferred first name", { hint: "Leave empty to use your legal name." })}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {text("contact", "email", "Email for applications", { type: "email", hint: "Confirmations and recruiter replies go here." })}
            {text("contact", "phone", "Phone", { type: "tel", placeholder: "(619) 555-0100" })}
          </div>
          {text("contact", "addressLine1", "Street address", { hint: "Workday asks for a full address. Other forms usually only use city and state." })}
          {text("contact", "addressLine2", "Apartment, suite (optional)")}
          <div className="grid gap-4 sm:grid-cols-4">
            {text("contact", "city", "City")}
            {text("contact", "state", "State", { placeholder: "CA" })}
            {text("contact", "postalCode", "ZIP code")}
            {text("contact", "country", "Country")}
          </div>
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">2. Links</h2>
          {text("links", "linkedin", "LinkedIn profile URL", { placeholder: "https://www.linkedin.com/in/…", hint: "Many forms require this." })}
          <div className="grid gap-4 sm:grid-cols-2">
            {text("links", "website", "Website or portfolio (optional)")}
            {text("links", "github", "GitHub (optional)")}
          </div>
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">3. Work authorization</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            {yesNo("workAuth", "authorizedUS", "Are you legally authorized to work in the US?", "Yes if you hold a valid work visa such as H-1B.")}
            {select("workAuth", "visaStatus", "Current work status", VISA_STATUSES, "Choose one")}
            {yesNo("workAuth", "sponsorshipNow", "Do you need sponsorship now?", "Yes for an H-1B transfer.")}
            {yesNo("workAuth", "sponsorshipFuture", "Will you need sponsorship in the future?")}
          </div>
          {text("workAuth", "details", "Details to share when a form asks (optional)", { placeholder: "H-1B transfer, approved I-140, no lottery needed" })}
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">4. Job preferences</h2>
          <div>
            <span className="label">Work arrangements you accept</span>
            <div className="flex flex-wrap gap-4">
              {WORK_MODES.map((mode) => (
                <label key={mode} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={p.preferences.workModes.includes(mode)}
                    onChange={(e) =>
                      set(
                        "preferences",
                        "workModes",
                        e.target.checked ? [...p.preferences.workModes, mode] : p.preferences.workModes.filter((m) => m !== mode),
                      )
                    }
                  />
                  {mode}
                </label>
              ))}
            </div>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            {yesNo("preferences", "relocate", "Willing to relocate?")}
            {text("preferences", "relocationNotes", "Where (optional)", { placeholder: "Bay Area, Seattle" })}
            {text("preferences", "salaryExpectation", "Salary expectation", { placeholder: "$120,000", hint: "Used as written when a form asks." })}
            {text("preferences", "earliestStart", "Earliest start date", { placeholder: "2 weeks after offer" })}
            {text("preferences", "noticePeriod", "Notice period (optional)", { placeholder: "2 weeks" })}
          </div>
        </section>

        <section className="card space-y-4 p-5 xl:col-span-2">
          <h2 className="font-semibold">5. Background</h2>
          <div className="grid gap-4 sm:grid-cols-4">
            {text("background", "currentTitle", "Current title")}
            {text("background", "currentEmployer", "Current employer")}
            {text("background", "currentStart", "Started current job", { placeholder: "July 2025", hint: "Read from your resume if empty." })}
            {text("background", "yearsExperience", "Years of experience", { placeholder: "4.5" })}
          </div>
          <div className="space-y-3">
            <span className="label">Education</span>
            {p.background.education.map((ed, i) => (
              <div key={i} className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-[2fr_1.5fr_1.5fr_80px_80px_auto]">
                {(["school", "degree", "field", "startYear", "endYear"] as const).map((field) => (
                  <input
                    key={field}
                    aria-label={field}
                    className="input"
                    placeholder={{ school: "School", degree: "Degree", field: "Field of study", startYear: "Start", endYear: "End" }[field]}
                    value={ed[field]}
                    onChange={(e) => setEducation(p.background.education.map((x, j) => (j === i ? { ...x, [field]: e.target.value } : x)))}
                  />
                ))}
                <button type="button" className="btn-ghost" onClick={() => setEducation(p.background.education.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            ))}
            {p.background.education.length < 6 && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setEducation([...p.background.education, { school: "", degree: "", field: "", startYear: "", endYear: "" }])}
              >
                + Add education
              </button>
            )}
          </div>
          <div>
            <label className="label" htmlFor="formerEmployers">Companies you worked for before (optional)</label>
            <textarea
              id="formerEmployers"
              className="input min-h-20"
              value={p.background.formerEmployers}
              onChange={(e) => set("background", "formerEmployers", e.target.value)}
              placeholder="One per line. Used for &quot;Have you worked here before?&quot;"
            />
          </div>
          <div>
            <label className="label" htmlFor="about">About you (optional)</label>
            <textarea
              id="about"
              className="input min-h-28"
              value={p.background.about}
              onChange={(e) => set("background", "about", e.target.value)}
              placeholder="A few lines in your own words: what drives you, the kind of work and teams you like, strengths, values."
            />
            <p className="hint">
              When a form asks an open question like &quot;Why do you want to work here?&quot;, LeoPad&apos;s AI writes the answer
              from the posting, your resume and this. Factual questions are always asked to you instead.
            </p>
          </div>
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">6. Common questions</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            {yesNo("standard", "over18", "Are you 18 or older?")}
            {yesNo("standard", "backgroundCheck", "Willing to complete a background check?")}
            {yesNo("standard", "nonCompete", "Bound by a non-compete agreement?")}
            {yesNo("standard", "relativesAtCompany", "Relatives working at companies you apply to?", "Answered the same for every company.")}
            {text("standard", "heardAbout", "How did you hear about the job?")}
          </div>
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">7. Voluntary self-identification</h2>
          <p className="text-sm text-slate-600">
            US employers ask these for equal opportunity reporting. They are optional and never affect your application.
            &quot;I don&apos;t wish to answer&quot; is always accepted.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {select("eeo", "gender", "Gender", EEO_OPTIONS.gender)}
            {select("eeo", "hispanicLatino", "Hispanic or Latino", EEO_OPTIONS.hispanicLatino)}
            {select("eeo", "race", "Race", EEO_OPTIONS.race)}
            {select("eeo", "veteran", "Veteran status", EEO_OPTIONS.veteran)}
            {select("eeo", "disability", "Disability", EEO_OPTIONS.disability)}
          </div>
        </section>

        <section className="card space-y-3 p-5">
          <h2 className="font-semibold">8. Documents</h2>
          <label className="flex items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={p.documents.tailorResume}
              onChange={(e) => setP((prev) => ({ ...prev, documents: { ...prev.documents, tailorResume: e.target.checked } }))}
            />
            <span className="font-medium">Tailor my resume for each job</span>
          </label>
          <label className="flex items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={p.documents.coverLetter}
              onChange={(e) => setP((prev) => ({ ...prev, documents: { ...prev.documents, coverLetter: e.target.checked } }))}
            />
            <span className="font-medium">Include a cover letter when the form accepts one</span>
          </label>
        </section>

        <p className="text-xs text-slate-500 xl:col-span-2">Your answers are stored encrypted and are only used to fill in your applications.</p>
        {message && (
          <p className={`rounded-lg px-3 py-2 text-sm xl:col-span-2 ${message.ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"}`}>{message.text}</p>
        )}
        <div className="sticky bottom-4 flex justify-end xl:col-span-2">
          <button type="submit" className="btn-primary px-5 py-2.5 shadow-lg" disabled={saving}>
            {saving ? "Saving…" : "Save answers"}
          </button>
        </div>
      </form>

    </div>
  );
}
