import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/core/auth";
import { sql } from "@/lib/core/db";
import { getProfile, hasAiConsent } from "@/lib/profile/store";
import { isCurrentDocument, unverifiedNumbers, type TailoredDocument } from "@/lib/documents/tailor";
import { AiConsentCard } from "@/components/AiConsent";
import { TailorView } from "@/components/TailorView";

export const maxDuration = 120;

export default async function TailorPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ v?: string }>;
}) {
  const user = await requireUser();
  const { key: rawKey } = await params;
  const { v } = await searchParams;
  let key: string;
  try {
    key = decodeURIComponent(rawKey);
  } catch {
    notFound();
  }

  const [job] = await sql<{ title: string; company: string; url: string; apply_url: string; location: string }>(
    "select title, company, url, apply_url, location from jobs where key = $1",
    [key],
  );
  if (!job) notFound();
  const saved = await getProfile(user.id);
  const consented = await hasAiConsent(user.id);
  const [{ resume_text: resumeText } = { resume_text: null }] = await sql<{ resume_text: string | null }>(
    "select resume_text from profiles where user_id = $1",
    [user.id],
  );

  const versions = await sql<{ id: string; focus_role: string; model: string; created_at: Date }>(
    `select id, focus_role, model, created_at from tailored_documents
     where user_id = $1 and job_key = $2 order by created_at desc limit 20`,
    [user.id, key],
  );
  const selectedId = versions.find((ver) => ver.id === v)?.id ?? versions[0]?.id;
  let doc: TailoredDocument | null = null;
  if (selectedId) {
    const [row] = await sql<{ content: TailoredDocument }>(
      "select content from tailored_documents where id = $1 and user_id = $2",
      [selectedId, user.id],
    );
    doc = isCurrentDocument(row?.content) ? row.content : null;
  }

  return (
    <div className="space-y-6">
      <div className="print:hidden">
        <Link href="/dashboard" className="text-sm text-slate-500 hover:text-slate-800">← Back to matches</Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Tailor your resume</h1>
        <p className="mt-1 text-slate-600">
          For <span className="font-medium text-slate-900">{job.title}</span> at{" "}
          <span className="font-medium text-slate-900">{job.company}</span>. LeoPad keeps your resume&apos;s wording and layout
          and moves the lines this posting cares about to the top of each section.
        </p>
      </div>
      {!consented && <AiConsentCard purpose="Tailoring uses AI" />}
      <TailorView
        canGenerate={consented}
        jobKey={key}
        applyUrl={job.apply_url || job.url}
        hasResume={Boolean(resumeText)}
        fullName={saved?.profile.fullName ?? ""}
        targetTitles={saved?.profile.targetTitles ?? []}
        jobTitle={job.title}
        doc={doc}
        unverified={doc && resumeText ? unverifiedNumbers(doc, resumeText) : []}
        versions={versions.map((ver) => ({
          id: ver.id,
          focusRole: ver.focus_role,
          model: ver.model,
          createdAt: new Date(ver.created_at).toISOString(),
        }))}
        selectedId={selectedId ?? null}
      />
    </div>
  );
}
