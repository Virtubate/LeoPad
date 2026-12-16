"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson, safeUrl } from "@/lib/core/client";
import { contactLinks } from "@/lib/documents/contact-links";
import type { ResumeEntry, TailoredDocument } from "@/lib/documents/tailor";
import { ExternalLink } from "lucide-react";
import { PostingKeywords } from "./ResumeChanges";

interface Version {
  id: string;
  focusRole: string;
  model: string;
  createdAt: string;
}

export function TailorView(props: {
  jobKey: string;
  applyUrl: string;
  hasResume: boolean;
  fullName: string;
  targetTitles: string[];
  jobTitle: string;
  doc: TailoredDocument | null;
  unverified: string[];
  versions: Version[];
  selectedId: string | null;
  canGenerate: boolean;
}) {
  const router = useRouter();
  const { doc, versions } = props;
  const options = [...new Set([...props.targetTitles, props.jobTitle])];
  const [focusRole, setFocusRole] = useState(versions[0]?.focusRole ?? options[0] ?? props.jobTitle);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [printing, setPrinting] = useState<"resume" | "letter">("resume");

  async function generate() {
    setBusy(true);
    setError(null);
    const result = await postJson<{ id: string }>("/api/tailor", { jobKey: props.jobKey, focusRole });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push(`?v=${result.data.id}`);
    router.refresh();
  }

  function print(which: "resume" | "letter") {
    setPrinting(which);
    setTimeout(() => window.print(), 50);
  }

  if (!props.hasResume) {
    return (
      <div className="card p-8 text-center text-slate-600">
        Upload your resume on the <Link href="/settings" className="font-medium text-slate-900">Settings page</Link> first.
      </div>
    );
  }

  const selected = versions.find((v) => v.id === props.selectedId);

  return (
    <div className="space-y-6">
      <div className="card flex flex-wrap items-end gap-4 p-5 print:hidden">
        <div className="min-w-60 flex-1">
          <label className="label" htmlFor="focusRole">Focus on the role</label>
          <select id="focusRole" className="input" value={focusRole} onChange={(e) => setFocusRole(e.target.value)}>
            {options.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
          <p className="hint">Choose Product Owner, for example, to lead with backlog and user story work.</p>
        </div>
        <button className="btn-primary px-5 py-2.5" onClick={generate} disabled={busy || !props.canGenerate}>
          {busy ? "Tailoring… (about 30 seconds)" : doc ? "Tailor again" : "Tailor my resume"}
        </button>
        {versions.length > 1 && (
          <div>
            <label className="label" htmlFor="version">Versions</label>
            <select
              id="version"
              className="input"
              value={props.selectedId ?? ""}
              onChange={(e) => router.push(`?v=${e.target.value}`)}
            >
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.focusRole} · {new Date(v.createdAt).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" })}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 print:hidden">{error}</p>}

      {doc && (
        <>
          {selected?.model === "sample" && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 print:hidden">
              Sample output: no AI model is connected in this environment, so these are your resume lines reordered, not rewritten.
            </p>
          )}
          {props.unverified.length > 0 && (
            <p className="rounded-lg bg-orange-50 px-3 py-2 text-sm text-orange-800 print:hidden">
              Check these numbers before you use this resume. They don&apos;t appear in your original: {props.unverified.join(", ")}
            </p>
          )}

          <div className="grid gap-6 lg:grid-cols-[1fr_320px] print:block">
            <article className={`card p-8 print:border-0 print:p-0 print:shadow-none ${printing === "letter" ? "print:hidden" : ""}`}>
              <header className="text-center">
                <h2 className="text-2xl font-bold uppercase tracking-wide text-[#21386b]">{doc.header.name || props.fullName || "Your name"}</h2>
                {doc.header.tagline && <p className="mt-1 text-xs font-semibold text-slate-500">{doc.header.tagline}</p>}
                {doc.header.contact && (
                  <p className="mt-0.5 text-xs text-slate-700">
                    {contactLinks(doc.header.contact).map((piece, i) =>
                      piece.link ? (
                        <a key={i} href={piece.link} target="_blank" rel="noopener noreferrer" className="text-[#055cbf] hover:underline">{piece.text}</a>
                      ) : (
                        piece.text
                      ),
                    )}
                  </p>
                )}
              </header>
              {doc.sections.map((section, i) => (
                <Section key={i} title={section.title}>
                  {section.paragraphs.map((p, j) => <p key={j} className="text-sm leading-relaxed text-slate-800">{p}</p>)}
                  <Entries entries={section.entries} />
                  {section.roles.map((role, j) => (
                    <div key={j} className="mt-2">
                      <div className="flex flex-wrap justify-between gap-2 text-sm font-bold text-slate-900">
                        <span>{role.title}</span>
                        <span>{role.dates}</span>
                      </div>
                      {role.subtitle && <p className="text-sm italic text-slate-500">{role.subtitle}</p>}
                      <Entries entries={role.entries} />
                    </div>
                  ))}
                </Section>
              ))}
            </article>

            <aside className="space-y-4 print:hidden">
              <div className="card p-5">
                <h3 className="font-semibold">Use it</h3>
                <div className="mt-3 flex flex-col gap-2">
                  <button className="btn-secondary" onClick={() => print("resume")}>Save resume as PDF</button>
                  {doc.coverLetter && (
                    <button className="btn-secondary" onClick={() => print("letter")}>Save cover letter as PDF</button>
                  )}
                  <a href={safeUrl(props.applyUrl)} target="_blank" rel="noopener noreferrer" className="btn-primary">
                    Open application <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
                <p className="hint mt-3">In the print dialog, choose &quot;Save as PDF&quot;.</p>
              </div>
              {(doc.keywords?.length || doc.missing?.length) ? (
                <div className="card p-5">
                  <PostingKeywords keywords={doc.keywords ?? []} missing={doc.missing ?? []} />
                </div>
              ) : null}
              {doc.changes.length > 0 && (
                <div className="card p-5">
                  <h3 className="font-semibold">What changed</h3>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">
                    {doc.changes.map((c, i) => <li key={i}>{c}</li>)}
                  </ul>
                </div>
              )}
            </aside>
          </div>

          {doc.coverLetter && (
            <article className={`card p-8 print:border-0 print:p-0 print:shadow-none ${printing === "resume" ? "print:hidden" : ""}`}>
              <div className="mb-4 flex items-center justify-between print:hidden">
                <h2 className="text-lg font-semibold">Cover letter</h2>
                <button
                  className="btn-ghost"
                  onClick={async () => {
                    await navigator.clipboard.writeText(doc.coverLetter);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <div className="space-y-3 text-sm leading-relaxed text-slate-700">
                {doc.coverLetter.split(/\n\s*\n/).map((p, i) => <p key={i}>{p}</p>)}
              </div>
            </article>
          )}
        </>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4">
      <h3 className="mb-1.5 border-b-[1.5px] border-[#21386b] pb-0.5 text-sm font-bold uppercase text-[#21386b]">{title}</h3>
      {children}
    </section>
  );
}

function Entries({ entries }: { entries: ResumeEntry[] }) {
  if (!entries.length) return null;
  return (
    <ul className="mt-1 space-y-1 text-sm text-slate-800">
      {entries.map((e, i) => (
        <li key={i} className={e.bullet ? "ml-7 list-disc" : "list-none"}>
          <div className="flex justify-between gap-4">
            <span className={e.from ? "rounded bg-amber-50 px-1" : undefined} title={e.from ? `Reworded for this job. Original: ${e.from}` : undefined}>
              {e.lead && <strong>{e.lead}: </strong>}
              {e.text}
            </span>
            {e.date && <span className="shrink-0">{e.date}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}
