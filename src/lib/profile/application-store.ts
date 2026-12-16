import "server-only";
import { decrypt, encrypt } from "@/lib/core/crypto";
import { sql } from "@/lib/core/db";
import { EMPTY_APPLICATION_PROFILE, missingAnswers, sanitizeApplicationProfile, type ApplicationProfile } from "./application-profile";

/**
 * Applications go out with the address of the connected inbox, whatever email was typed or read
 * from the resume: sites send their security codes and replies there, and LeoPad can read no other inbox.
 */
export function withInboxEmail(profile: ApplicationProfile, inbox: string | null | undefined): ApplicationProfile {
  return inbox && profile.contact.email !== inbox ? { ...profile, contact: { ...profile.contact, email: inbox } } : profile;
}

/** The user's application profile (stored encrypted), or null before they have saved one. */
export async function getApplicationProfile(userId: string): Promise<ApplicationProfile | null> {
  const [row] = await sql<{ data_encrypted: string; inbox: string | null }>(
    `select p.data_encrypted, e.address as inbox from application_profiles p
     left join email_accounts e on e.user_id = p.user_id where p.user_id = $1`,
    [userId],
  );
  if (!row) return null;
  return withInboxEmail({ ...EMPTY_APPLICATION_PROFILE, ...sanitizeApplicationProfile(JSON.parse(decrypt(row.data_encrypted))) }, row.inbox);
}

/** Saves the application profile encrypted, and records whether it has everything auto-apply needs. */
export async function saveApplicationProfile(userId: string, typed: ApplicationProfile): Promise<void> {
  const [account] = await sql<{ address: string }>("select address from email_accounts where user_id = $1", [userId]);
  const profile = withInboxEmail(typed, account?.address);
  await sql(
    `insert into application_profiles (user_id, data_encrypted, complete, updated_at) values ($1, $2, $3, now())
     on conflict (user_id) do update
       set data_encrypted = excluded.data_encrypted, complete = excluded.complete, updated_at = now()`,
    [userId, encrypt(JSON.stringify(profile)), missingAnswers(profile).length === 0],
  );
}
