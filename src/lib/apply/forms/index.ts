import { formSource, type FormSource } from "@/lib/apply/form-sources";
import { ashby } from "./ashby";
import { greenhouse } from "./greenhouse";
import { lever } from "./lever";
import type { FormAdapter } from "./types";

const ADAPTERS: Record<FormSource, FormAdapter> = { greenhouse, ashby, lever };

/** The adapter for a job's application form, or null when LeoPad can't fill forms on that site. */
export function formAdapter(jobKey: string): FormAdapter | null {
  const source = formSource(jobKey);
  return source ? ADAPTERS[source] : null;
}
