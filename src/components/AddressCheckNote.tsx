"use client";

import { useEffect, useState } from "react";
import type { AddressCheck, AddressOption, TypedAddress } from "@/lib/profile/address";

/**
 * Checks the address in the form against the address service a moment after typing stops, and offers the
 * corrected version. It never stops the person: a new building the service doesn't know yet is still a real address.
 */
export function AddressCheckNote({ address, onUse }: { address: TypedAddress; onUse: (o: AddressOption) => void }) {
  const { addressLine1, city, state, postalCode } = address;
  const key = [addressLine1, city, state, postalCode].map((v) => v.trim()).join("|");
  const [result, setResult] = useState<{ key: string; check: AddressCheck | null } | null>(null);
  const [kept, setKept] = useState("");

  useEffect(() => {
    if (addressLine1.trim().length < 4 || !city.trim() || !state.trim()) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      const query = new URLSearchParams({ line1: addressLine1, city, state, zip: postalCode });
      const resp = await fetch(`/api/address?${query}`, { signal: ctrl.signal }).catch(() => null);
      const data = resp?.ok ? await resp.json().catch(() => null) : null;
      if (!ctrl.signal.aborted) setResult({ key, check: data?.check ?? null });
    }, 900);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [key, addressLine1, city, state, postalCode]);

  const check = result?.key === key && kept !== key ? result.check : null;
  if (!check) return null;
  if (check.status === "match") return <p className="hint text-emerald-700" role="status">Address checked: it&apos;s on the map as typed.</p>;
  if (check.status === "suggest")
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-slate-800" role="status">
        <span>
          Did you mean <span className="font-medium">{check.option.label}</span>?
        </span>
        <span className="flex gap-2">
          <button type="button" className="rounded-full bg-slate-900 px-3 py-1 text-xs font-medium text-white" onClick={() => onUse(check.option)}>
            Use this
          </button>
          <button type="button" className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700" onClick={() => setKept(key)}>
            Keep mine
          </button>
        </span>
      </div>
    );
  return (
    <p className="hint text-amber-700" role="status">
      {check.status === "street"
        ? `I found ${check.street}, but not this house number. Check the number; if it's right, carry on.`
        : "I couldn't find this address. Check the street, city and ZIP; if they're right, carry on."}
    </p>
  );
}
