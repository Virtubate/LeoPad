"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { suggest } from "@/lib/core/words";

export function TagInput({
  id,
  value,
  onChange,
  placeholder,
  suggestions = [],
  maxSuggestions = 40,
  whenTyping = false,
}: {
  id: string;
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  /** Offered under the box, narrowed to the ones matching what is being typed. */
  suggestions?: string[];
  maxSuggestions?: number;
  /** Offer suggestions only once something has been typed. */
  whenTyping?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const lower = new Set(value.map((v) => v.toLowerCase()));

  function add(raw: string) {
    const items = raw.split(",").map((s) => s.trim()).filter((s) => s && !lower.has(s.toLowerCase()));
    if (items.length) onChange([...value, ...items]);
    setDraft("");
  }

  const remaining = whenTyping && !draft.trim() ? [] : suggest(suggestions, draft, value, maxSuggestions);

  return (
    <div>
      <div className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2 py-1.5 shadow-sm focus-within:border-slate-900 focus-within:ring-2 focus-within:ring-slate-200">
        {value.map((tag) => (
          <span key={tag} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-sm text-slate-900">
            {tag}
            <button
              type="button"
              aria-label={`Remove ${tag}`}
              className="text-slate-600 hover:text-slate-900"
              onClick={() => onChange(value.filter((v) => v !== tag))}
            >
              <X className="h-3 w-3" strokeWidth={2.2} />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={draft}
          placeholder={value.length ? "" : placeholder}
          onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setDraft(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && draft.trim()) {
              e.preventDefault();
              add(draft);
            } else if (e.key === "Backspace" && !draft && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={() => draft && add(draft)}
          className="min-w-32 flex-1 bg-transparent px-1 py-1 text-sm outline-none placeholder:text-slate-400"
        />
      </div>
      {remaining.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {remaining.map((s) => (
            <button
              key={s}
              type="button"
              // Keeps the box focused, so what was typed so far isn't added as a tag of its own.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange([...value, s]);
                setDraft("");
              }}
              className="rounded-md border border-dashed border-slate-300 px-2 py-0.5 text-xs text-slate-600 hover:border-slate-300 hover:text-slate-900"
            >
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
