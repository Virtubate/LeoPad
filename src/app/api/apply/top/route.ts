import { after } from "next/server";
import { agentStatus } from "@/lib/agent-status";
import { TOP_COUNT } from "@/lib/apply-top";
import { applyToJob } from "@/lib/autoapply/run";
import { error, guard } from "@/lib/http";

export const maxDuration = 300;

/** Sends the best queued jobs now, within what's left of today's limit; the work runs after the reply. */
export async function POST(request: Request) {
  const auth = await guard(request);
  if ("response" in auth) return auth.response;
  const status = await agentStatus(auth.user.id);
  const room = Math.max(0, status.dailyLimit - status.sentToday);
  if (room === 0) return error(429, `You've reached today's limit of ${status.dailyLimit} applications.`);
  const jobs = status.upNext.slice(0, Math.min(TOP_COUNT, room));
  if (!jobs.length) return error(409, "No reviewed good fits are waiting. The AI adds more as it reads your matches.");
  after(async () => {
    for (const job of jobs) {
      const result = await applyToJob(auth.user.id, job.jobKey, "submit").catch((e) => ({ status: "failed", reason: String(e) }));
      console.log("apply top:", job.jobKey, result.status);
    }
  });
  return Response.json({ started: jobs.map((j) => `${j.title} at ${j.company}`) }, { status: 202 });
}
