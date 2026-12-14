import "server-only";
import { decrypt, encrypt } from "@/lib/core/crypto";
import { sql } from "@/lib/core/db";
import { EMPTY_APPLICATION_PROFILE, missingAnswers, sanitizeApplicationProfile, type ApplicationProfile } from "./application-profile";

/** The user's application profile (stored encrypted), or null before they have saved one. */
export async function getApplicationProfile(userId: string): Promise<ApplicationProfile | null> {
  const [row] = await sql<{ data_encrypted: string }>(
    "select data_encrypted from application_profiles where user_id = $1",
    [userId],
  );
  if (!row) return null;
  return { ...EMPTY_APPLICATION_PROFILE, ...sanitizeApplicationProfile(JSON.parse(decrypt(row.data_encrypted))) };
}

/** Saves the application profile encrypted, and records whether it has everything auto-apply needs. */
export async function saveApplicationProfile(userId: string, profile: ApplicationProfile): Promise<void> {
  await sql(
    `insert into application_profiles (user_id, data_encrypted, complete, updated_at) values ($1, $2, $3, now())
     on conflict (user_id) do update
       set data_encrypted = excluded.data_encrypted, complete = excluded.complete, updated_at = now()`,
    [userId, encrypt(JSON.stringify(profile)), missingAnswers(profile).length === 0],
  );
}
