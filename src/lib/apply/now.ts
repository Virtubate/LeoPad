import "server-only";
import { after } from "next/server";
import { agentStatus } from "@/lib/agent/status";
import { TOP_COUNT } from "./top";
import { applyToJob } from "./run";
import { sql } from "@/lib/core/db";

/**
 * Starts applying to the best queued jobs within what's left of today's limit. Must be called from a
 * route handler: the browser work runs after the response is sent.
 */
export async function startApplying(userId: string, count: number): Promise<{ started: string[] } | { error: string; status: number }> {
  const status = await agentStatus(userId);
  if (status.haltedReason) return { error: "Sending is paused while LeoPad checks itself. It resumes on its own.", status: 409 };
  const room = Math.max(0, status.dailyLimit - status.sentToday);
  if (room === 0) return { error: `You've reached today's limit of ${status.dailyLimit} applications.`, status: 429 };
  const jobs = status.upNext.slice(0, Math.min(Math.max(count, 1), TOP_COUNT, room));
  if (!jobs.length) return { error: "No reviewed good fits are waiting. The AI adds more as it reads your matches.", status: 409 };
  after(async () => {
    // One time limit for the whole batch: the route that started it stops at 300 seconds.
    const deadline = Date.now() + 270_000;
    for (const job of jobs) {
      const result = await applyToJob(userId, job.jobKey, "submit", { deadline }).catch((e) => ({ status: "failed", reason: String(e) }));
      console.log("apply now:", job.jobKey, result.status);
    }
  });
  return { started: jobs.map((j) => `${j.title} at ${j.company}`) };
}

/**
 * After the user answers a held application's questions, picks that application back up right away
 * when nothing else on it is open and the agent is on with room left today. Returns what happens next.
 * Must be called from a route handler, like startApplying.
 */
export async function resumeAfterAnswers(userId: string, jobKey: string): Promise<string> {
  const [[open], [last]] = await Promise.all([
    sql<{ n: number }>("select count(*)::int as n from application_questions where user_id = $1 and first_job_key = $2 and answer is null", [userId, jobKey]),
    sql<{ status: string }>("select status from apply_attempts where user_id = $1 and job_key = $2 order by created_at desc limit 1", [userId, jobKey]),
  ]);
  if ((open?.n ?? 0) > 0) return "Saved. Answer the rest to continue this application.";
  if (last?.status !== "needs_answers") return "Saved.";
  const status = await agentStatus(userId);
  if (status.haltedReason) return "Saved. Sending is paused while LeoPad checks itself; it continues this application when that passes.";
  if (!status.enabled || (status.pausedUntil && new Date(status.pausedUntil) > new Date())) {
    return "Saved. LeoPad picks this application back up when the agent is on.";
  }
  if (status.sentToday >= status.dailyLimit) return "Saved. Today's limit is reached, so LeoPad continues this one tomorrow.";
  after(async () => {
    const result = await applyToJob(userId, jobKey, "submit").catch((e) => ({ status: "failed", reason: String(e) }));
    console.log("resume after answers:", jobKey, result.status);
  });
  return "Saved. LeoPad is continuing this application now. It shows in Activity in about a minute.";
}
