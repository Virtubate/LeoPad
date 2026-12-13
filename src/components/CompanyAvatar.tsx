const COLORS = ["bg-emerald-100 text-emerald-900", "bg-sky-100 text-sky-900", "bg-amber-100 text-amber-900", "bg-rose-100 text-rose-900", "bg-violet-100 text-violet-900", "bg-lime-100 text-lime-900"];

/** A company's initials on a color picked from its name, so the same company always looks the same. */
export function CompanyAvatar({ name, size = "h-9 w-9" }: { name: string; size?: string }) {
  const hash = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const letters = name.replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <span title={name} className={`grid ${size} shrink-0 place-items-center rounded-full text-xs font-semibold ${COLORS[hash % COLORS.length]}`}>
      {letters || "?"}
    </span>
  );
}
