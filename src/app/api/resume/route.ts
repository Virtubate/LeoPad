import { error, guard, readBody } from "@/lib/http";
import { saveResumeText } from "@/lib/profiles-store";
import { extractPdfText, MAX_RESUME_BYTES, suggestFromResume } from "@/lib/resume";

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
  return Response.json({ suggestions: suggestFromResume(text) });
}
