const TAG = /\[LeoPad question ([0-9a-f-]{36})\]/i;

export function questionTag(id: string): string {
  return `[LeoPad question ${id}]`;
}

/** The question id in a subject LeoPad wrote, or in a reply to it. */
export function parseQuestionTag(subject: string): string | null {
  return subject.match(TAG)?.[1]?.toLowerCase() ?? null;
}

export function isReply(subject: string): boolean {
  return /^\s*(re|aw|sv)\s*:/i.test(subject);
}

/** The text the person typed above the quoted original message. */
export function extractReply(body: string): string {
  return replyText(body).replace(/\s+/g, " ").trim().slice(0, 1000);
}

/** The reply above the quoted message, keeping its line breaks. */
function replyText(body: string): string {
  const cuts = [
    /^\s*On [\s\S]{0,300}?wrote:\s*$/m,
    /^\s*-{2,}\s*Original Message/im,
    /^\s*From:\s/m,
    /^\s*>/m,
    /^\s*Sent from my /m,
  ];
  let end = body.length;
  for (const cut of cuts) {
    const at = body.search(cut);
    if (at >= 0 && at < end) end = at;
  }
  return body.slice(0, end).slice(0, 5000);
}

const DIGEST_TAG = /\[LeoPad questions ([0-9a-f-]{36})\]/i;

export function digestTag(id: string): string {
  return `[LeoPad questions ${id}]`;
}

/** The digest id in a subject LeoPad wrote, or in a reply to it. */
export function parseDigestTag(subject: string): string | null {
  return subject.match(DIGEST_TAG)?.[1]?.toLowerCase() ?? null;
}

const letter = (i: number) => String.fromCharCode(97 + i);

/**
 * Reads a reply to a digest, one answer per line as "1: b", "2. Career Page" or "3) No".
 * Returns an answer (or null) for each question, in order.
 */
export function parseDigestReply(body: string, questions: { options: string[] }[]): (string | null)[] {
  const given = new Map<number, string>();
  let last: number | null = null;
  for (const line of replyText(body).split(/\r?\n/)) {
    const m = line.match(/^\s*(?:q(?:uestion)?\s*)?(\d{1,2})\s*[.):\-]\s*(.*)$/i);
    if (m) {
      last = Number(m[1]);
      given.set(last, m[2].trim());
    } else if (last !== null && line.trim() && !questions[last - 1]?.options.length) {
      // A free-text answer that runs over several lines.
      given.set(last, `${given.get(last)} ${line.trim()}`.trim());
    } else if (!line.trim()) {
      last = null;
    }
  }
  return questions.map((q, i) => {
    const text = given.get(i + 1);
    return text ? matchOption(text, q.options) : null;
  });
}

export function digestEmail(
  id: string,
  questions: { label: string; options: string[] }[],
  job: { title: string; company: string } | null,
  link?: string,
): { subject: string; text: string; html: string } {
  const where = job ? ` for ${job.title} at ${job.company}` : "";
  const named = questions.map((q) => ({ ...q, label: q.label.replaceAll("[Company]", job?.company ?? "the company") }));
  const intro = `The application form${where} asks ${questions.length === 1 ? "a question" : `${questions.length} questions`} your saved answers don't cover.`;
  const footer = [
    "LeoPad saves your answers and uses them on every form that asks the same question; the job is retried automatically.",
    "Questions you skip are asked again in the next email.",
  ];
  const lines = [
    intro,
    "",
    ...(link ? [`Answer them in your browser (no sign-in): ${link}`, "", "Or reply to this email"] : ["Reply to this email"]),
    "with one answer per line, starting with the question number. For choices, give the letter or the text:",
    "",
    "1: b",
    "2: Two weeks after an offer",
    "",
  ];
  named.forEach((q, i) => {
    lines.push(`${i + 1}. ${q.label}`);
    q.options.forEach((o, j) => lines.push(`   ${letter(j)}) ${o}`));
    lines.push("");
  });
  lines.push(...footer);

  const button = link
    ? `<p style="margin:20px 0"><a href="${escapeHtml(link)}" style="background:#4f46e5;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;display:inline-block">Answer ${questions.length === 1 ? "the question" : `these ${questions.length} questions`}</a></p>
       <p style="color:#64748b;font-size:13px">Opens a private page, no sign-in needed. Or reply to this email with one answer per line, like <code>1: b</code>.</p>`
    : `<p style="color:#64748b;font-size:13px">Reply to this email with one answer per line, like <code>1: b</code>.</p>`;
  const list = named
    .map((q) => {
      const choices = q.options.length
        ? `<div style="color:#475569;font-size:13px;margin:4px 0 0 16px">${q.options.map((o, j) => `${letter(j)}) ${escapeHtml(o)}`).join("<br>")}</div>`
        : "";
      return `<li style="margin:0 0 12px">${escapeHtml(q.label)}${choices}</li>`;
    })
    .join("");
  const html = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;color:#0f172a;max-width:600px">
    <p>${escapeHtml(intro)}</p>${button}<ol style="padding-left:20px">${list}</ol>
    <p style="color:#64748b;font-size:13px">${footer.map(escapeHtml).join(" ")}</p></div>`;

  return {
    subject: `LeoPad needs ${questions.length === 1 ? "an answer" : `${questions.length} answers`}${where} ${digestTag(id)}`,
    text: lines.join("\n"),
    html,
  };
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * Maps a reply onto one of the question's options: by its number in the list, an exact
 * match, or the one option the reply starts or is contained in. Free-text questions
 * take the reply as is. Null when the reply is empty or matches no single option.
 */
export function matchOption(reply: string, options: string[]): string | null {
  const text = reply.trim();
  if (!text) return null;
  if (!options.length) return text;
  const byLetter = text.match(/^([a-z])\)?\.?$/i);
  if (byLetter) {
    const i = byLetter[1].toLowerCase().charCodeAt(0) - 97;
    if (i < options.length) return options[i];
  }
  const number = text.match(/^(\d{1,2})\b/);
  if (number) {
    const n = Number(number[1]);
    if (n >= 1 && n <= options.length) return options[n - 1];
  }
  const lower = text.toLowerCase();
  const exact = options.find((o) => o.toLowerCase() === lower);
  if (exact) return exact;
  const partial = options.filter((o) => {
    const opt = o.toLowerCase();
    return opt.startsWith(lower) || lower.startsWith(opt);
  });
  return partial.length === 1 ? partial[0] : null;
}
