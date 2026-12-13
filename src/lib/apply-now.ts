import "server-only";
import { after } from "next/server";
import { agentStatus } from "./agent-status";
import { TOP_COUNT } from "./apply-top";
import { applyToJob } from "./autoapply/run";

/**
 * Starts applying to the best queued jobs within what's left of today's limit. Must be called from a
 * route handler: the browser work runs after the response is sent.
 */
export async function startApplying(userId: string, count: number): Promise<{ started: string[] } | { error: string; status: number }> {
  const status = await agentStatus(userId);
  const room = Math.max(0, status.dailyLimit - status.sentToday);
  if (room === 0) return { error: `You've reached today's limit of ${status.dailyLimit} applications.`, status: 429 };
  const jobs = status.upNext.slice(0, Math.min(Math.max(count, 1), TOP_COUNT, room));
  if (!jobs.length) return { error: "No reviewed good fits are waiting. The AI adds more as it reads your matches.", status: 409 };
  after(async () => {
    for (const job of jobs) {
      const result = await applyToJob(userId, job.jobKey, "submit").catch((e) => ({ status: "failed", reason: String(e) }));
      console.log("apply now:", job.jobKey, result.status);
    }
  });
  return { started: jobs.map((j) => `${j.title} at ${j.company}`) };
}
