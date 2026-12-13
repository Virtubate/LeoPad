"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { postJson } from "@/lib/client";

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0">
    <path d={d} />
  </svg>
);

const LINKS = [
  { href: "/dashboard", label: "Matches", icon: icon("M21 21l-4.3-4.3M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14z") },
  { href: "/applications", label: "Applications", icon: icon("M9 5h10M9 12h10M9 19h10M4 5h.01M4 12h.01M4 19h.01") },
  { href: "/profile", label: "Profile", icon: icon("M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z") },
  { href: "/application-profile", label: "Answers", icon: icon("M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9") },
];

const STORAGE_KEY = "leopad:nav-collapsed";

export function SideNav() {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    const initial = stored === null ? window.innerWidth < 768 : stored === "1";
    // Read after mount: the server can't know the saved choice, and rendering it there would mismatch.
    const frame = requestAnimationFrame(() => setCollapsed(initial));
    return () => cancelAnimationFrame(frame);
  }, []);

  function toggle() {
    setCollapsed((c) => {
      localStorage.setItem(STORAGE_KEY, c ? "0" : "1");
      return !c;
    });
  }

  const item = "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors";
  return (
    <aside
      className={`sticky top-0 flex h-screen shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] print:hidden ${collapsed ? "w-16" : "w-56"}`}
    >
      <div className={`flex h-14 items-center ${collapsed ? "justify-center" : "justify-between px-4"}`}>
        <Link href="/dashboard" className="flex items-center gap-2 font-semibold tracking-tight" title="LeoPad">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-indigo-600 text-sm text-white">L</span>
          {!collapsed && "LeoPad"}
        </Link>
      </div>
      <nav className="flex flex-1 flex-col gap-1 px-2">
        {LINKS.map((l) => {
          const active = pathname === l.href || pathname.startsWith(`${l.href}/`);
          return (
            <Link
              key={l.href}
              href={l.href}
              title={collapsed ? l.label : undefined}
              className={`${item} ${collapsed ? "justify-center" : ""} ${active ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`}
            >
              {l.icon}
              {!collapsed && l.label}
            </Link>
          );
        })}
      </nav>
      <div className="flex flex-col gap-1 border-t border-slate-100 p-2">
        <button
          type="button"
          title={collapsed ? "Sign out" : undefined}
          className={`${item} ${collapsed ? "justify-center" : ""} text-slate-600 hover:bg-slate-100 hover:text-slate-900`}
          onClick={async () => {
            await postJson("/api/auth/logout", {});
            router.push("/");
            router.refresh();
          }}
        >
          {icon("M15 12H3M10 7l-5 5 5 5M15 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4")}
          {!collapsed && "Sign out"}
        </button>
        <button
          type="button"
          onClick={toggle}
          title={collapsed ? "Expand menu" : "Collapse menu"}
          className={`${item} ${collapsed ? "justify-center" : ""} text-slate-500 hover:bg-slate-100 hover:text-slate-900`}
        >
          {icon(collapsed ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6")}
          {!collapsed && "Collapse"}
        </button>
      </div>
    </aside>
  );
}
