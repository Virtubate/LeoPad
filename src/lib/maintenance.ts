import "server-only";
import { sealLegacyAnswers } from "./application-store";
import { encryptionReady } from "./crypto";
import { sql } from "./db";

/** Housekeeping the scheduler runs with each step: drops sign-in sessions that have expired and encrypts any answer still stored as plain text. */
export async function runMaintenance(): Promise<{ sessionsRemoved: number; answersSealed: number }> {
  const removed = await sql("delete from sessions where expires_at < now() returning token_hash");
  return { sessionsRemoved: removed.length, answersSealed: encryptionReady() ? await sealLegacyAnswers() : 0 };
}
