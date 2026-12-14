"use client";

import { useState } from "react";
import { logoUrl } from "@/lib/jobs/logos";

const COLORS = ["bg-emerald-100 text-emerald-900", "bg-sky-100 text-sky-900", "bg-amber-100 text-amber-900", "bg-rose-100 text-rose-900", "bg-stone-200 text-stone-900", "bg-lime-100 text-lime-900"];

/** The company's logo, or its initials on a color picked from the name when no logo loads. */
export function CompanyAvatar({ name, size = "h-9 w-9" }: { name: string; size?: string }) {
  const [failed, setFailed] = useState(false);
  if (!failed && name.trim()) {
    return (
      <span title={name} className={`grid ${size} shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-white`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={logoUrl(name)}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-[72%] w-[72%] object-contain"
          onError={() => setFailed(true)}
          // Unknown domains come back as a 16px placeholder globe.
          onLoad={(e) => e.currentTarget.naturalWidth <= 16 && setFailed(true)}
        />
      </span>
    );
  }
  const hash = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const letters = name.replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <span title={name} className={`grid ${size} shrink-0 place-items-center rounded-lg text-xs font-semibold ${COLORS[hash % COLORS.length]}`}>
      {letters || "?"}
    </span>
  );
}
