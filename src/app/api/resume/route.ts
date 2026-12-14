import { after } from "next/server";
import { currentUser } from "@/lib/core/auth";
import { sql } from "@/lib/core/db";
import { error, guard, readBody } from "@/lib/core/http";
import { saveResumeText } from "@/lib/profile/store";
import { extractPdfText, MAX_RESUME_BYTES, suggestFromResume } from "@/lib/profile/resume";
import { readResume } from "@/lib/profile/resume-reading";

export const maxDuration = 150;

/** The uploaded resume PDF, shown in the browser, for the signed-in user only. */
export async function GET() {
  const user = await currentUser();
  if (!user) return error(401, "Sign in first.");
  const [row] = await sql<{ resume_pdf: Buffer | null }>("select resume_pdf from profiles where user_id = $1", [user.id]);
  if (!row?.resume_pdf?.length) return error(404, "No resume uploaded yet.");
  return new Response(new Uint8Array(row.resume_pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="resume.pdf"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const body = await readBody(request, MAX_RESUME_BYTES + 64 * 1024);
  if (!body) return error(413, "Resumes must be under 5 MB.");
  const contentType = request.headers.get("content-type") ?? "";
  const form = await new Response(body, { headers: { "content-type": contentType } }).formData().catch(() => null);
  const file = form?.get("resume");
  if (!(file instanceof File)) return error(400, "Choose a PDF resume to upload.");
  if (file.size > MAX_RESUME_BYTES) return error(413, "Resumes must be under 5 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Every PDF starts with "%PDF".
  if (bytes.length < 5 || String.fromCharCode(...bytes.slice(0, 4)) !== "%PDF") {
    return error(400, "That file isn't a PDF.");
  }

  let text: string;
  try {
    text = await extractPdfText(bytes);
  } catch {
    return error(400, "LeoPad couldn't read that PDF. Try exporting it again.");
  }
  if (text.trim().length < 50) return error(400, "That PDF has no readable text. Scanned resumes aren't supported yet.");
  await saveResumeText(auth.user.id, text, bytes);
  const userId = auth.user.id;
  after(async () => {
    const result = await readResume(userId);
    if ("error" in result) console.log("resume reading:", result.error);
  });
  return Response.json({ suggestions: suggestFromResume(text) });
}
