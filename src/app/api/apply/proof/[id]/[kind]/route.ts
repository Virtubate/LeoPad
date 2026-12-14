import { currentUser } from "@/lib/core/auth";
import { attemptProof, type ProofKind } from "@/lib/apply/attempts";
import { error } from "@/lib/core/http";

const TYPES: Record<ProofKind, { type: string; file: string }> = {
  confirmation: { type: "image/jpeg", file: "confirmation.jpg" },
  form: { type: "image/jpeg", file: "filled-form.jpg" },
  resume: { type: "application/pdf", file: "resume.pdf" },
  "cover-letter": { type: "application/pdf", file: "cover-letter.pdf" },
};

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; kind: string }> }) {
  const user = await currentUser();
  if (!user) return error(401, "Sign in first.");
  const { id, kind } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !(kind in TYPES)) return error(400, "Invalid request.");
  const file = await attemptProof(user.id, id, kind as ProofKind);
  if (!file) return error(404, "Not stored for this application.");
  const { type, file: name } = TYPES[kind as ProofKind];
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `inline; filename="${name}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
