import { formSource } from "@/lib/apply/form-sources";
import { ashby } from "./ashby";
import { greenhouse } from "./greenhouse";
import { lever } from "./lever";
import type { FormAdapter } from "./types";

const ADAPTERS: Record<string, FormAdapter> = { greenhouse, ashby, lever };

/** The adapter for a job LeoPad applies to, or null when it doesn't send applications on that site. */
export function formAdapter(jobKey: string): FormAdapter | null {
  const source = formSource(jobKey);
  return source ? ADAPTERS[source] : null;
}

/** The adapter for any form LeoPad can fill, paused boards included. For checking forms, never for applying. */
export function fillAdapter(jobKey: string): FormAdapter | null {
  const [source, board, id] = jobKey.split(":");
  return board && id ? ADAPTERS[source] ?? null : null;
}
