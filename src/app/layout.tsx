import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { currentUser } from "@/lib/auth";
import { SignOutButton } from "@/components/SignOutButton";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "LeoPad",
  description: "Find the jobs that fit you and keep track of every application.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <header className="border-b border-slate-200 bg-white/80 backdrop-blur print:hidden">
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
            <Link href={user ? "/dashboard" : "/"} className="flex items-center gap-2 font-semibold tracking-tight">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-indigo-600 text-sm text-white">L</span>
              LeoPad
            </Link>
            {user && (
              <nav className="flex items-center gap-1 text-sm">
                <Link href="/dashboard" className="btn-ghost">Matches</Link>
                <Link href="/applications" className="btn-ghost">Applications</Link>
                <Link href="/profile" className="btn-ghost">Profile</Link>
                <Link href="/application-profile" className="btn-ghost">Answers</Link>
                <SignOutButton />
              </nav>
            )}
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 print:p-0">{children}</main>
      </body>
    </html>
  );
}
