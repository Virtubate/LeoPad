/** The job boards whose application forms LeoPad can fill. */
export const FORM_SOURCES = ["greenhouse", "ashby", "lever"] as const;
export type FormSource = (typeof FORM_SOURCES)[number];

export function formSource(jobKey: string): FormSource | null {
  const [source, board, id] = jobKey.split(":");
  return (FORM_SOURCES as readonly string[]).includes(source) && board && id ? (source as FormSource) : null;
}
