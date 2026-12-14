import { randomUUID } from "node:crypto";
import { findDuplicateSubmission, isStatus, SUBMITTED, type Status } from "@/lib/apply/applications";
import { sql } from "@/lib/core/db";
import { error, guard, readJson } from "@/lib/core/http";
import { roleKey } from "@/lib/matching/match";

export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const userId = auth.user.id;
  const body = await readJson(request);
  if (!body || typeof body.jobKey !== "string" || body.jobKey.length > 300) return error(400, "Invalid request.");
  const jobKey = body.jobKey;

  if (body.status === "remove") {
    await sql("delete from applications where user_id = $1 and job_key = $2", [userId, jobKey]);
    return Response.json({ ok: true });
  }
  if (!isStatus(body.status)) return error(400, "Unknown status.");
  const status: Status = body.status;
  const notes = typeof body.notes === "string" ? body.notes.slice(0, 2000) : null;

  const [existing] = await sql<{ id: string; company: string; title: string; role_key: string }>(
    "select id, company, title, role_key from applications where user_id = $1 and job_key = $2",
    [userId, jobKey],
  );
  let job = existing;
  let url = "";
  if (!job) {
    const [row] = await sql<{ company: string; title: string; url: string }>(
      "select company, title, url from jobs where key = $1",
      [jobKey],
    );
    if (!row) return error(404, "That job is no longer listed.");
    job = { id: randomUUID(), company: row.company, title: row.title, role_key: roleKey(row.company, row.title) };
    url = row.url;
  }

  if (SUBMITTED.has(status) && body.force !== true) {
    const others = await sql<{ job_key: string; role_key: string; status: Status; applied_at: Date | null }>(
      "select job_key, role_key, status, applied_at from applications where user_id = $1 and role_key = $2",
      [userId, job.role_key],
    );
    const duplicate = findDuplicateSubmission(
      others.map((o) => ({
        jobKey: o.job_key,
        roleKey: o.role_key,
        status: o.status,
        appliedAt: o.applied_at ? new Date(o.applied_at) : null,
      })),
      jobKey,
      job.role_key,
    );
    if (duplicate) {
      return Response.json(
        {
          error: `You already applied to ${job.title} at ${job.company} on ${duplicate.appliedAt?.toLocaleDateString("en-US")}. This looks like a repost.`,
          duplicate: true,
        },
        { status: 409 },
      );
    }
  }

  if (existing) {
    await sql(
      `update applications set status = $3, notes = coalesce($4, notes), updated_at = now(),
         applied_at = case when $5 and applied_at is null then now() else applied_at end
       where user_id = $1 and job_key = $2`,
      [userId, jobKey, status, notes, SUBMITTED.has(status)],
    );
  } else {
    await sql(
      `insert into applications (id, user_id, job_key, company, title, role_key, url, status, notes, applied_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, case when $10 then now() else null end)`,
      [job.id, userId, jobKey, job.company, job.title, job.role_key, url, status, notes ?? "", SUBMITTED.has(status)],
    );
  }
  return Response.json({ ok: true });
}
