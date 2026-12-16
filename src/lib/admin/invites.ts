import "server-only";
import nodemailer from "nodemailer";
import { appUrl } from "@/lib/answers/links";
import { decrypt, encrypt } from "@/lib/core/crypto";
import { sql } from "@/lib/core/db";
import { isLive } from "@/lib/core/live";
import { inviteEmail, type Invite } from "./invite-mail";

function transport(address: string, appPassword: string) {
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: address, pass: appPassword.replace(/\s+/g, "") },
    connectionTimeout: 20_000,
    socketTimeout: 30_000,
  });
}

/** The Gmail address invite emails are sent from, or null when none is connected. */
export async function mailSender(): Promise<string | null> {
  const [row] = await sql<{ address: string }>("select address from mail_sender where id = 1");
  return row?.address ?? null;
}

/** Signs in to Gmail once to prove the app password works, then stores it encrypted. Returns the problem, or null. */
export async function connectSender(address: string, appPassword: string): Promise<string | null> {
  const mail = transport(address, appPassword);
  try {
    await mail.verify();
  } catch {
    return "Gmail didn't accept that address and app password. Check both and try again.";
  } finally {
    mail.close();
  }
  await sql(
    `insert into mail_sender (id, address, secret_encrypted) values (1, $1, $2)
     on conflict (id) do update set address = excluded.address, secret_encrypted = excluded.secret_encrypted, updated_at = now()`,
    [address, encrypt(appPassword)],
  );
  return null;
}

export async function disconnectSender(): Promise<void> {
  await sql("delete from mail_sender where id = 1");
}

/**
 * Emails a person their invite from the connected address and notes when. Returns the problem,
 * or null once Gmail has accepted the message. Only the live deployment sends email.
 */
export async function sendInvite(invite: Invite, from: { name: string; timeZone: string }): Promise<string | null> {
  if (!isLive()) return "This is a test copy of LeoPad, which doesn't send email. Copy the invite instead.";
  const [sender] = await sql<{ address: string; secret_encrypted: string }>("select address, secret_encrypted from mail_sender where id = 1");
  if (!sender) return "Connect an address to send invites from first.";
  const mail = transport(sender.address, decrypt(sender.secret_encrypted));
  const message = inviteEmail(invite, { ...from, appUrl: appUrl() });
  try {
    await mail.sendMail({
      from: `LeoPad <${sender.address}>`, to: invite.email, replyTo: sender.address,
      subject: message.subject, text: message.text, html: message.html,
    });
  } catch (e) {
    console.error("invite email failed:", e instanceof Error ? e.message : e);
    return "Gmail didn't send the email. Check the connected address, or copy the invite and send it yourself.";
  } finally {
    mail.close();
  }
  await sql("update members set invited_at = now() where email = $1", [invite.email]);
  return null;
}
