import { toAddressOptions } from "@/lib/profile/address";
import { currentUser } from "@/lib/core/auth";
import { error } from "@/lib/core/http";
import { reserve } from "@/lib/core/quota";

/** Address suggestions while typing. Returns [] when no Geoapify key is set, so the form still works by hand. */
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return error(401, "Sign in first.");
  const key = process.env.GEOAPIFY_API_KEY?.trim();
  const text = new URL(request.url).searchParams.get("q")?.trim().slice(0, 200) ?? "";
  if (!key || text.length < 4) return Response.json({ options: [] });
  if (!(await reserve(user.id, "address"))) return Response.json({ options: [] });
  const url = new URL("https://api.geoapify.com/v1/geocode/autocomplete");
  url.search = new URLSearchParams({ text, format: "json", limit: "5", filter: "countrycode:us", apiKey: key }).toString();
  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!resp.ok) return Response.json({ options: [] });
    const data = (await resp.json()) as { results?: unknown[] };
    return Response.json({ options: toAddressOptions((data.results ?? []) as Parameters<typeof toAddressOptions>[0]) });
  } catch {
    return Response.json({ options: [] });
  }
}
