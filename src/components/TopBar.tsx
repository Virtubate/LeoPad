"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { postJson } from "@/lib/client";

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
    <path d={d} />
  </svg>
);

const TABS = [
  { href: "/dashboard", label: "Jobs" },
  { href: "/for-you", label: "For you" },
];

const SETTINGS = [
  { href: "/profile", label: "Job search & resume" },
  { href: "/application-profile", label: "Answers & auto-apply" },
];

function SettingsMenu() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" className="icon-btn" title="Settings" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {icon("M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z")}
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-56 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg">
          {SETTINGS.map((s) => (
            <Link key={s.href} href={s.href} onClick={() => setOpen(false)} className="block rounded-xl px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
              {s.label}
            </Link>
          ))}
          <button
            type="button"
            className="block w-full rounded-xl px-3 py-2 text-left text-sm text-slate-500 hover:bg-slate-50"
            onClick={async () => {
              await postJson("/api/auth/logout", {});
              router.push("/");
              router.refresh();
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export function TopBar({ initials, forYouBadge }: { initials: string; forYouBadge: number }) {
  const pathname = usePathname();
  const onTab = TABS.some((t) => pathname === t.href);
  return (
    <header className="mb-6 flex items-center justify-between gap-4 print:hidden">
      {onTab ? (
        <nav className="flex items-baseline gap-5">
          {TABS.map((t) => (
            <Link
              key={t.href}
              href={t.href}
              className={`flex items-center gap-2 text-3xl font-semibold tracking-tight transition-colors ${pathname === t.href ? "text-slate-950" : "text-slate-300 hover:text-slate-500"}`}
            >
              {t.label}
              {t.href === "/for-you" && forYouBadge > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-slate-950 px-1.5 text-[11px] font-semibold text-white">{forYouBadge}</span>
              )}
            </Link>
          ))}
        </nav>
      ) : (
        <Link href="/dashboard" className="flex items-center gap-2 text-sm text-slate-500 hover:text-slate-900">
          {icon("M19 12H5M12 19l-7-7 7-7")} Jobs
        </Link>
      )}
      <div className="flex items-center gap-1">
        <Link href="/applications" className={`icon-btn ${pathname.startsWith("/applications") ? "bg-slate-100 text-slate-950" : ""}`} title="Inbox and applications">
          {icon("M4 6h16v12H4zM4 7l8 6 8-6")}
        </Link>
        <SettingsMenu />
        <span className="ml-1 grid h-9 w-9 place-items-center rounded-full bg-emerald-900 text-xs font-semibold text-white" title="Your account">
          {initials}
        </span>
      </div>
    </header>
  );
}
