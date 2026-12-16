"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { EEO_OPTIONS, VISA_STATUSES, WORK_MODES, type ApplicationProfile, type YesNo } from "@/lib/profile/application-profile";
import { postJson } from "@/lib/core/client";
import type { ResumeSuggestions } from "@/lib/profile/resume";
import { fillFromReading, fillFromResume, salaryNumber, type ResumeReading } from "@/lib/profile/settings";
import type { SearchProfile } from "@/lib/core/types";
import { AI_DISCLOSURE } from "./AiConsent";
import { AddressCheckNote } from "./AddressCheckNote";
import { AddressInput } from "./AddressInput";
import { ApplicationEmail } from "./AutoApplySettings";
import { TagInput } from "./TagInput";

const ROLE_SUGGESTIONS = [
  "Product Owner", "Product Analyst", "Business Analyst", "Business Systems Analyst", "Data Analyst",
  "Product Manager", "Product Operations", "Finance Systems Analyst",
];

interface Step {
  id: string;
  title: string;
  why: string;
  done: () => boolean;
  optional?: boolean;
  body: () => ReactNode;
}

function Choice({ on, children, onClick }: { on: boolean; children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl border px-5 py-3 text-left text-sm transition ${on ? "border-slate-950 bg-slate-950 text-white" : "border-slate-200 bg-white text-slate-800 hover:border-slate-400"}`}
    >
      {children}
    </button>
  );
}

/**
 * A labelled field. With `htmlFor` the label is tied to one input by id and the field itself is a
 * plain box: a box of tags must not sit inside a <label>, where a click anywhere presses the first
 * button in it, which is a tag's remove button.
 */
function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: ReactNode }) {
  if (htmlFor) {
    return (
      <div>
        <label className="label" htmlFor={htmlFor}>{label}</label>
        {children}
        {hint && <p className="hint">{hint}</p>}
      </div>
    );
  }
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="hint block">{hint}</span>}
    </label>
  );
}

export function Onboarding(props: { search: SearchProfile; application: ApplicationProfile; hasResume: boolean; canAutoApply: boolean; startAt?: string; autoApply: { enabled: boolean; dailyLimit: number; limitLocked?: boolean }; aiConsent: boolean; email: Parameters<typeof ApplicationEmail>[0]["account"] }) {
  const router = useRouter();
  const [search, setSearch] = useState(props.search);
  const [app, setApp] = useState(props.application);
  const [hasResume, setHasResume] = useState(props.hasResume);
  const [uploading, setUploading] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [autoApply, setAutoApply] = useState({ enabled: props.canAutoApply && props.autoApply.enabled, dailyLimit: props.autoApply.dailyLimit });
  const [aiOk, setAiOk] = useState(props.aiConsent);
  const [finishing, setFinishing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  /** The connected application inbox; applications go out with its address, so it replaces a typed email. */
  const inbox = props.email?.address ?? null;
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const reading = async (): Promise<ResumeReading | null> => {
    const resp = await fetch("/api/resume/read").catch(() => null);
    return resp?.ok ? ((await resp.json()) as { reading: ResumeReading | null }).reading : null;
  };

  /** The AI reads the resume in the background; when it finishes, its findings fill the steps still ahead. */
  async function awaitReading(before: string | null) {
    for (let i = 0; i < 40 && open.current; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      const found = await reading();
      if (found && found.readAt !== before) return setApp((prev) => fillFromReading(prev, found));
    }
  }

  const setS = <K extends keyof SearchProfile>(key: K, value: SearchProfile[K]) => setSearch((p) => ({ ...p, [key]: value }));
  function set<G extends keyof ApplicationProfile, K extends keyof ApplicationProfile[G]>(group: G, key: K, value: ApplicationProfile[G][K]) {
    setApp((prev) => ({ ...prev, [group]: { ...prev[group], [key]: value } }));
  }
  const input = <G extends "contact" | "links" | "background" | "preferences" | "standard">(group: G, key: keyof ApplicationProfile[G] & string, opts: { placeholder?: string; type?: string; autoFocus?: boolean } = {}) => (
    <input
      className="input py-3 text-base"
      type={opts.type ?? "text"}
      placeholder={opts.placeholder}
      autoFocus={opts.autoFocus}
      value={app[group][key] as string}
      onChange={(e) => set(group, key, e.target.value as ApplicationProfile[G][typeof key])}
    />
  );
  const yesNo = <G extends "workAuth" | "preferences" | "standard">(group: G, key: keyof ApplicationProfile[G] & string, label: string) => (
    <div>
      <span className="label">{label}</span>
      <div className="flex gap-2">
        {(["yes", "no"] as const).map((v) => (
          <Choice key={v} on={(app[group][key] as YesNo) === v} onClick={() => set(group, key, v as ApplicationProfile[G][typeof key])}>
            <span className="inline-block min-w-12 text-center">{v === "yes" ? "Yes" : "No"}</span>
          </Choice>
        ))}
      </div>
    </div>
  );

  async function upload(file: File) {
    setUploading(file.name);
    setNote(null);
    const body = new FormData();
    body.append("resume", file);
    try {
      // The AI may only read the resume once the person has agreed to it.
      const before = aiOk && (await postJson("/api/ai-consent", { enabled: true })).ok ? ((await reading())?.readAt ?? null) : undefined;
      const resp = await fetch("/api/resume", { method: "POST", body });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) return setNote({ ok: false, text: data.error ?? "Upload failed." });
      const s: ResumeSuggestions = data.suggestions;
      setHasResume(true);
      setApp((prev) => fillFromResume(prev, s));
      setSearch((p) => ({
        ...p,
        coreSkills: p.coreSkills.length ? p.coreSkills : s.coreSkills.slice(0, 12),
        secondarySkills: p.secondarySkills.length ? p.secondarySkills : [...s.coreSkills.slice(12), ...s.secondarySkills],
      }));
      setNote({ ok: true, text: `Got it. Read ${file.name} and filled in what I could find.` });
      if (before !== undefined) awaitReading(before);
      next();
    } catch {
      setNote({ ok: false, text: "Upload failed. Check your connection and try again." });
    } finally {
      setUploading(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const ed = app.background.education[0] ?? { school: "", degree: "", field: "", startYear: "", endYear: "" };
  const setEd = (field: keyof typeof ed, value: string) =>
    set("background", "education", [{ ...ed, [field]: value }, ...app.background.education.slice(1)]);

  const steps: Step[] = [
    {
      id: "resume",
      title: "Let's start with your resume",
      why: "I match jobs against it, fill forms from it, and tailor it for each application without changing your wording.",
      done: () => hasResume,
      body: () => (
        <div>
          <button
            type="button"
            disabled={!!uploading}
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) upload(f);
            }}
            className="flex h-52 w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/60 text-slate-600 transition hover:border-slate-400"
          >
            <span className="text-base font-medium text-slate-900">{uploading ? `Reading ${uploading}…` : hasResume ? "Resume on file. Drop a new one to replace it" : "Drop your resume here"}</span>
            <span className="mt-1 text-sm">{uploading ? "This takes a few seconds." : "or click to choose a PDF (under 5 MB)"}</span>
          </button>
          <input ref={fileRef} type="file" accept="application/pdf" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          <label className="mt-4 flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-slate-900" checked={aiOk} onChange={(e) => setAiOk(e.target.checked)} />
            <span><span className="font-medium text-slate-900">Let AI read my resume and fill in the next steps</span><span className="mt-1 block text-slate-500">{AI_DISCLOSURE}</span></span>
          </label>
        </div>
      ),
    },
    {
      id: "roles",
      title: "What roles are you after?",
      why: "I search every company board for these titles. Add a few close variations.",
      done: () => search.targetTitles.length > 0,
      body: () => <TagInput id="ob-roles" value={search.targetTitles} onChange={(v) => setS("targetTitles", v)} placeholder="Type a title and press Enter" suggestions={ROLE_SUGGESTIONS} />,
    },
    {
      id: "skills",
      title: "Your strongest skills",
      why: "These count double when I score a job. I picked them from your resume; remove any that aren't your best.",
      done: () => search.coreSkills.length > 0,
      body: () => (
        <div className="space-y-5">
          <TagInput id="ob-core" value={search.coreSkills} onChange={(v) => setS("coreSkills", v)} placeholder="SQL, Tableau, requirements…" />
          <Field label="Other skills" htmlFor="ob-other" hint="Optional. These count once.">
            <TagInput id="ob-other" value={search.secondarySkills} onChange={(v) => setS("secondarySkills", v)} placeholder="Type a skill and press Enter" />
          </Field>
        </div>
      ),
    },
    {
      id: "modes",
      title: "How do you want to work?",
      why: "I skip jobs that don't fit, and nudge up the places you prefer.",
      done: () => app.preferences.workModes.length > 0 && !!app.preferences.relocate,
      body: () => (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">
            {WORK_MODES.map((m) => {
              const on = app.preferences.workModes.includes(m);
              return (
                <Choice key={m} on={on} onClick={() => set("preferences", "workModes", on ? app.preferences.workModes.filter((x) => x !== m) : [...app.preferences.workModes, m])}>
                  {m}
                </Choice>
              );
            })}
          </div>
          <Field label="Preferred locations" htmlFor="ob-loc" hint="Optional.">
            <TagInput id="ob-loc" value={search.preferredLocations} onChange={(v) => setS("preferredLocations", v)} placeholder="San Diego, Bay Area…" />
          </Field>
          {yesNo("preferences", "relocate", "Willing to relocate?")}
        </div>
      ),
    },
    {
      id: "eligibility",
      title: "Can you work in the US?",
      why: "Forms always ask. If you need sponsorship, I hide jobs that say they won't sponsor.",
      done: () => !!app.workAuth.authorizedUS && !!app.workAuth.visaStatus && !!app.workAuth.sponsorshipNow && !!app.workAuth.sponsorshipFuture,
      body: () => (
        <div className="space-y-6">
          {yesNo("workAuth", "authorizedUS", "Are you legally authorized to work in the US?")}
          <Field label="Current work status">
            <select className="input py-3 text-base" value={app.workAuth.visaStatus} onChange={(e) => set("workAuth", "visaStatus", e.target.value)}>
              <option value="">Choose one</option>
              {VISA_STATUSES.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </Field>
          <div className="grid gap-6 sm:grid-cols-2">
            {yesNo("workAuth", "sponsorshipNow", "Need sponsorship now?")}
            {yesNo("workAuth", "sponsorshipFuture", "Need it in the future?")}
          </div>
        </div>
      ),
    },
    {
      id: "pay",
      title: "Let's talk pay",
      why: "I hide jobs that pay less than this. There is no upper limit: a job that pays more always shows. It is also the number I give when a form asks what you expect.",
      done: () => search.salaryMin > 0 && !!app.preferences.salaryExpectation,
      body: () => (
        <div className="max-w-xs">
          <Field label="Minimum yearly pay you expect" hint="You can give forms a higher number later, in Settings, Job preferences.">
            <input
              className="input py-3 text-base"
              inputMode="numeric"
              autoFocus
              placeholder="$120,000"
              value={search.salaryMin ? `$${search.salaryMin.toLocaleString("en-US")}` : ""}
              onChange={(e) => {
                const pay = Number(e.target.value.replace(/[^0-9]/g, "")) || 0;
                // The number for forms follows the minimum, unless the person set a different one in Settings.
                const said = salaryNumber(app.preferences.salaryExpectation);
                if (said === null || said === search.salaryMin) set("preferences", "salaryExpectation", pay ? `$${pay.toLocaleString("en-US")}` : "");
                setS("salaryMin", pay);
              }}
            />
          </Field>
        </div>
      ),
    },
    {
      id: "name",
      title: "What's your name?",
      why: "As it should appear on applications.",
      done: () => !!app.contact.firstName && !!app.contact.lastName,
      body: () => (
        <div className="grid gap-6 sm:grid-cols-2">
          <Field label="Legal first name">{input("contact", "firstName", { autoFocus: true })}</Field>
          <Field label="Legal last name">{input("contact", "lastName")}</Field>
          <Field label="Preferred first name" hint="Optional.">{input("contact", "preferredFirstName")}</Field>
        </div>
      ),
    },
    {
      id: "contact",
      title: "How can employers reach you?",
      why: "Use the Gmail you made for applications; I read its inbox for codes and replies.",
      done: () => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inbox ?? app.contact.email) && app.contact.phone.replace(/\D/g, "").length >= 10,
      body: () => (
        <div className="grid gap-6 sm:grid-cols-2">
          {inbox ? (
            <Field label="Email" hint="Your connected application inbox. Applications go out with this address.">
              <input className="input py-3 text-base text-slate-500" type="email" value={inbox} disabled readOnly />
            </Field>
          ) : (
            <Field label="Email" hint="The next step connects this inbox, and applications go out with the connected address.">{input("contact", "email", { type: "email", autoFocus: true })}</Field>
          )}
          <Field label="Phone">{input("contact", "phone", { type: "tel", placeholder: "(619) 555-0100" })}</Field>
        </div>
      ),
    },
    {
      id: "inbox",
      title: "Connect your application inbox",
      why: "Greenhouse emails a security code on most applications. I read it from this inbox and type it in, so applications go out with this address; without it, those applications can't go out.",
      optional: true,
      done: () => !!props.email,
      body: () => <ApplicationEmail account={props.email} bare />,
    },
    {
      id: "address",
      title: "Where do you live?",
      why: "Most forms only show city and state. Workday asks for the full address.",
      done: () => !!app.contact.city && !!app.contact.state && !!app.contact.postalCode,
      body: () => (
        <div className="space-y-5">
          <Field label="Street address" htmlFor="ob-address">
            <AddressInput
              id="ob-address"
              autoFocus
              value={app.contact.addressLine1}
              onChange={(v) => set("contact", "addressLine1", v)}
              onPick={(o) => setApp((prev) => ({ ...prev, contact: { ...prev.contact, addressLine1: o.addressLine1, city: o.city, state: o.state, postalCode: o.postalCode, country: o.country } }))}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Apt, suite">{input("contact", "addressLine2")}</Field>
            <Field label="City">{input("contact", "city")}</Field>
            <Field label="State">{input("contact", "state", { placeholder: "CA" })}</Field>
            <Field label="ZIP">{input("contact", "postalCode")}</Field>
          </div>
          <AddressCheckNote
            address={app.contact}
            onUse={(o) => setApp((prev) => ({ ...prev, contact: { ...prev.contact, addressLine1: o.addressLine1, city: o.city, state: o.state, postalCode: o.postalCode, country: o.country } }))}
          />
        </div>
      ),
    },
    {
      id: "links",
      title: "Your LinkedIn",
      why: "Many forms require it.",
      done: () => /linkedin\.com\//i.test(app.links.linkedin),
      body: () => (
        <div className="space-y-5">
          <Field label="LinkedIn URL">{input("links", "linkedin", { placeholder: "https://www.linkedin.com/in/…", autoFocus: true })}</Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Website" hint="Optional.">{input("links", "website")}</Field>
            <Field label="GitHub" hint="Optional.">{input("links", "github")}</Field>
          </div>
        </div>
      ),
    },
    {
      id: "experience",
      title: "Where do you work now?",
      why: "Fills the employment questions, and years of experience sorts out roles that are too senior.",
      done: () => !!app.background.currentTitle && !!app.background.yearsExperience,
      body: () => (
        <div className="grid gap-6 sm:grid-cols-2">
          <Field label="Current title">{input("background", "currentTitle", { autoFocus: true })}</Field>
          <Field label="Current employer">{input("background", "currentEmployer")}</Field>
          <Field label="Started" hint="Month and year.">{input("background", "currentStart", { placeholder: "July 2025" })}</Field>
          <Field label="Years of experience">{input("background", "yearsExperience", { placeholder: "4.5" })}</Field>
        </div>
      ),
    },
    {
      id: "education",
      title: "Your highest degree",
      why: "Forms ask for school, degree and field. You can add more in Settings.",
      done: () => !!app.background.education[0]?.school,
      body: () => (
        <div className="grid gap-5 sm:grid-cols-2">
          {(["school", "degree", "field"] as const).map((f) => (
            <Field key={f} label={{ school: "School", degree: "Degree", field: "Field of study" }[f]}>
              <input className="input py-3 text-base" autoFocus={f === "school"} value={ed[f]} onChange={(e) => setEd(f, e.target.value)} placeholder={{ school: "UC San Diego", degree: "MBA", field: "Business Analytics" }[f]} />
            </Field>
          ))}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start year"><input className="input py-3 text-base" value={ed.startYear} onChange={(e) => setEd("startYear", e.target.value)} /></Field>
            <Field label="End year"><input className="input py-3 text-base" value={ed.endYear} onChange={(e) => setEd("endYear", e.target.value)} /></Field>
          </div>
        </div>
      ),
    },
    {
      id: "start",
      title: "When could you start?",
      why: "Typed as written when a form asks.",
      done: () => !!app.preferences.earliestStart,
      body: () => (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {["Immediately", "2 weeks after offer", "1 month after offer"].map((v) => (
              <Choice key={v} on={app.preferences.earliestStart === v} onClick={() => set("preferences", "earliestStart", v)}>{v}</Choice>
            ))}
          </div>
          <Field label="Or type your own">{input("preferences", "earliestStart")}</Field>
        </div>
      ),
    },
    {
      id: "standard",
      title: "A few quick ones",
      why: "Nearly every form asks these.",
      done: () => !!app.standard.over18 && !!app.standard.backgroundCheck && !!app.standard.nonCompete && !!app.standard.relativesAtCompany,
      body: () => (
        <div className="grid gap-6 sm:grid-cols-2">
          {yesNo("standard", "over18", "18 or older?")}
          {yesNo("standard", "backgroundCheck", "OK with a background check?")}
          {yesNo("standard", "nonCompete", "Bound by a non-compete?")}
          {yesNo("standard", "relativesAtCompany", "Relatives at companies you apply to?")}
        </div>
      ),
    },
    {
      id: "eeo",
      title: "Voluntary self-identification",
      why: "US employers ask for equal opportunity reporting. Optional, and it never affects your application.",
      optional: true,
      done: () => true,
      body: () => (
        <div className="grid gap-5 sm:grid-cols-2">
          {(Object.keys(EEO_OPTIONS) as (keyof typeof EEO_OPTIONS)[]).map((k) => (
            <Field key={k} label={{ gender: "Gender", hispanicLatino: "Hispanic or Latino", race: "Race", veteran: "Veteran status", disability: "Disability" }[k]}>
              <select className="input py-3 text-base" value={app.eeo[k]} onChange={(e) => set("eeo", k, e.target.value)}>
                {EEO_OPTIONS[k].map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </Field>
          ))}
        </div>
      ),
    },
    {
      id: "finish",
      title: "Ready when you are",
      why: "I'll find matching jobs, review each one against your resume, and apply to the good ones for you.",
      done: () => true,
      body: () => (
        <div className="space-y-5">
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-4 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-slate-900" checked={aiOk} onChange={(e) => setAiOk(e.target.checked)} />
            <span><span className="font-medium text-slate-900">Use AI to review jobs and tailor my resume</span><span className="mt-1 block text-slate-500">{AI_DISCLOSURE}</span></span>
          </label>
          <label className={`flex items-start gap-3 rounded-xl border border-slate-200 p-4 text-sm ${props.canAutoApply ? "" : "opacity-50"}`}>
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-slate-900" disabled={!props.canAutoApply} checked={autoApply.enabled} onChange={(e) => setAutoApply((a) => ({ ...a, enabled: e.target.checked }))} />
            <span className="flex-1">
              <span className="font-medium text-slate-900">Apply for me automatically</span>
              <span className="mt-1 block text-slate-500">Good and strong fits only, on Greenhouse and Ashby forms. You can pause anytime.</span>
              {autoApply.enabled && props.autoApply.limitLocked && (
                <span className="mt-2 block text-slate-500">Up to {autoApply.dailyLimit} a day, set by your LeoPad admin.</span>
              )}
              {autoApply.enabled && !props.autoApply.limitLocked && (
                <select className="input mt-3 w-48" value={autoApply.dailyLimit} onChange={(e) => setAutoApply((a) => ({ ...a, dailyLimit: Number(e.target.value) }))}>
                  {[1, 3, 5, 10, 15, 20, 25].map((n) => <option key={n} value={n}>{n} a day</option>)}
                </select>
              )}
            </span>
          </label>
        </div>
      ),
    },
  ];

  const firstOpen = steps.findIndex((s) => !s.done());
  const requested = steps.findIndex((s) => s.id === props.startAt);
  const [index, setIndex] = useState(requested >= 0 ? requested : firstOpen < 0 ? steps.length - 1 : firstOpen);
  const step = steps[index];
  const [saveError, setSaveError] = useState<string | null>(null);

  async function persist(): Promise<boolean> {
    const result = await postJson("/api/settings", { search, application: app });
    setSaveError(result.ok ? null : result.error);
    return result.ok;
  }

  function next() {
    persist();
    setNote((n) => (n?.ok ? n : null));
    setIndex((i) => Math.min(i + 1, steps.length - 1));
  }

  async function finish() {
    setFinishing(true);
    if (!(await persist())) return setFinishing(false);
    await postJson("/api/ai-consent", { enabled: aiOk });
    if (props.canAutoApply) await postJson("/api/apply/settings", { enabled: autoApply.enabled, dailyLimit: autoApply.dailyLimit, minVerdict: "good" });
    router.push("/dashboard");
    router.refresh();
  }

  const last = index === steps.length - 1;
  const canContinue = step.done() || step.optional;
  const pct = Math.round((index / (steps.length - 1)) * 100);

  return (
    <div className="fixed inset-0 z-50 flex bg-white">
      <aside className="hidden w-[38%] max-w-xl flex-col justify-between bg-stone-100 p-12 lg:flex">
        <p className="font-display text-2xl">LeoPad</p>
        <div>
          <p className="eyebrow">Step {index + 1} of {steps.length}</p>
          <h1 className="mt-3 font-display text-5xl leading-tight text-slate-950">{step.title}</h1>
          <p className="mt-5 max-w-sm text-base leading-relaxed text-slate-600">{step.why}</p>
        </div>
        <div className="flex gap-1.5">
          {steps.map((s, i) => (
            <button key={s.id} type="button" title={s.title} onClick={() => i <= index && setIndex(i)} className={`h-1.5 flex-1 rounded-full transition ${i <= index ? "bg-slate-900" : "bg-stone-300"}`} />
          ))}
        </div>
      </aside>

      <main
        className="flex flex-1 flex-col"
        onKeyDown={(e) => {
          // Enter inside a form of its own (connecting the inbox) submits that form.
          if (e.key !== "Enter" || e.defaultPrevented || (e.target as HTMLElement).tagName === "TEXTAREA" || (e.target as HTMLElement).closest("form")) return;
          e.preventDefault();
          if (last) finish();
          else if (canContinue) next();
        }}
      >
        <div className="h-1 bg-stone-100 lg:hidden">
          <div className="h-full bg-slate-900 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <div className="flex items-center justify-between px-8 py-6">
          <span className="font-display text-xl lg:invisible">LeoPad</span>
          <button type="button" className="text-sm text-slate-500 hover:text-slate-900" onClick={async () => { await persist(); router.push("/settings"); }}>
            Save and finish later
          </button>
        </div>
        <div className="flex flex-1 items-center justify-center overflow-y-auto px-8 pb-10">
          <div key={step.id} className="w-full max-w-xl animate-[fadein_.25s_ease-out]">
            <div className="lg:hidden">
              <p className="eyebrow">Step {index + 1} of {steps.length}</p>
              <h1 className="mb-2 mt-2 font-display text-3xl">{step.title}</h1>
              <p className="mb-8 text-sm text-slate-600">{step.why}</p>
            </div>
            {step.body()}
            {note && (!note.ok || index <= 1) && <p className={`mt-4 text-sm ${note.ok ? "text-emerald-700" : "text-rose-600"}`}>{note.text}</p>}
            {saveError && <p className="mt-4 text-sm text-rose-600">{saveError}</p>}
            <div className="mt-10 flex items-center gap-3">
              {index > 0 && <button type="button" className="btn-secondary px-5 py-2.5" onClick={() => setIndex((i) => i - 1)}>Back</button>}
              {last ? (
                <button type="button" className="btn-primary px-6 py-2.5" disabled={finishing} onClick={finish}>{finishing ? "Setting up…" : "Show me my jobs"}</button>
              ) : (
                <button type="button" className="btn-primary px-6 py-2.5" disabled={!canContinue} onClick={next}>{step.optional && !step.done() ? "Skip for now" : "Continue"}</button>
              )}
              {!last && !canContinue && step.id === "resume" && (
                <button type="button" className="btn-ghost" onClick={() => setIndex((i) => i + 1)}>Skip for now</button>
              )}
              {!last && <span className="ml-auto hidden text-xs text-slate-400 sm:block">Press Enter ↵</span>}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
