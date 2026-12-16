"use client";

import { useEffect, useRef, useState } from "react";
import type { AddressOption } from "@/lib/profile/address";

/** A street address box that suggests full addresses as you type and fills the other fields on pick. */
export function AddressInput({
  id,
  value,
  onChange,
  onPick,
  autoFocus,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  onPick: (o: AddressOption) => void;
  autoFocus?: boolean;
}) {
  const [options, setOptions] = useState<AddressOption[]>([]);
  const [active, setActive] = useState(0);
  const typed = useRef(false);
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!typed.current || value.trim().length < 4) return setOptions([]);
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      const resp = await fetch(`/api/address?q=${encodeURIComponent(value)}`, { signal: ctrl.signal }).catch(() => null);
      const data = resp?.ok ? await resp.json().catch(() => null) : null;
      // Suggestions that arrive after the person moved to another field would cover it and never close.
      if (document.activeElement !== box.current) return;
      setOptions(data?.options ?? []);
      setActive(0);
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [value]);

  function pick(o: AddressOption) {
    typed.current = false;
    setOptions([]);
    onPick(o);
  }

  return (
    <div className="relative">
      <input
        ref={box}
        id={id}
        className="input"
        autoComplete="street-address"
        autoFocus={autoFocus}
        placeholder="Start typing your address"
        value={value}
        onChange={(e) => {
          typed.current = true;
          onChange(e.target.value);
        }}
        onBlur={() => setTimeout(() => setOptions([]), 150)}
        onKeyDown={(e) => {
          if (!options.length) return;
          if (e.key === "Escape") return setOptions([]);
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter") return;
          e.preventDefault();
          if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, options.length - 1));
          else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
          else {
            e.stopPropagation();
            pick(options[active]);
          }
        }}
      />
      {options.length > 0 && (
        <ul className="absolute z-30 mt-1.5 w-full overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          {options.map((o, i) => (
            <li key={o.label}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
                className={`block w-full px-3.5 py-2 text-left text-sm ${i === active ? "bg-slate-100" : "hover:bg-slate-50"}`}
              >
                {o.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
