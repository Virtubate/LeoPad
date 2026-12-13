import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { agentStatus } from "@/lib/agent-status";
import { currentUser } from "@/lib/auth";
import { getProfile } from "@/lib/profiles-store";
import { AgentPanel } from "@/components/AgentPanel";
import { TopBar } from "@/components/TopBar";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "LeoPad",
  description: "Find the jobs that fit you and keep track of every application.",
};

function initialsOf(name: string, email: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  return (words.length ? words.slice(0, 2).map((w) => w[0]).join("") : email.slice(0, 2)).toUpperCase();
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  const [saved, status] = user ? await Promise.all([getProfile(user.id), agentStatus(user.id)]) : [null, null];
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      {user && status ? (
        <body className="flex min-h-full font-sans">
          <main className="min-w-0 flex-1 px-5 py-6 md:px-10 print:p-0">
            <div className="mx-auto w-full max-w-6xl">
              <TopBar initials={initialsOf(saved?.profile.fullName ?? "", user.email)} forYouBadge={status.questionsWaiting} />
              {children}
            </div>
          </main>
          <AgentPanel status={status} />
        </body>
      ) : (
        <body className="flex min-h-full flex-col font-sans">
          <header className="print:hidden">
            <div className="mx-auto flex h-16 max-w-6xl items-center px-5">
              <Link href="/" className="text-lg font-semibold tracking-tight">LeoPad</Link>
            </div>
          </header>
          <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 print:p-0">{children}</main>
        </body>
      )}
    </html>
  );
}
