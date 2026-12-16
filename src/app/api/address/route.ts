import { checkAddress, toAddressOptions } from "@/lib/profile/address";
import { currentUser } from "@/lib/core/auth";
import { error } from "@/lib/core/http";
import { reserve } from "@/lib/core/quota";

type Results = Parameters<typeof toAddressOptions>[0];

/** Asks Geoapify for US addresses; null when the call fails. */
async function geoapify(path: "autocomplete" | "search", text: string, limit: number, key: string): Promise<Results | null> {
  const url = new URL(`https://api.geoapify.com/v1/geocode/${path}`);
  url.search = new URLSearchParams({ text, format: "json", limit: String(limit), filter: "countrycode:us", apiKey: key }).toString();
  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!resp.ok) return null;
    return (((await resp.json()) as { results?: unknown[] }).results ?? []) as Results;
  } catch {
    return null;
  }
}

/**
 * `?q=`: address suggestions while typing. `?line1=&city=&state=&zip=`: checks an address typed by hand.
 * Both answer with nothing ([] or null) when no Geoapify key is set or the call fails, so the form still works by hand.
 */
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return error(401, "Sign in first.");
  const key = process.env.GEOAPIFY_API_KEY?.trim();
  const params = new URL(request.url).searchParams;
  const get = (name: string) => params.get(name)?.trim().slice(0, 200) ?? "";

  if (params.has("line1")) {
    const typed = { addressLine1: get("line1"), city: get("city"), state: get("state"), postalCode: get("zip") };
    if (!key || typed.addressLine1.length < 4 || !typed.city || !typed.state) return Response.json({ check: null });
    if (!(await reserve(user.id, "address"))) return Response.json({ check: null });
    const results = await geoapify("search", `${typed.addressLine1}, ${typed.city}, ${typed.state} ${typed.postalCode}`.trim(), 1, key);
    return Response.json({ check: results ? checkAddress(typed, results[0]) : null });
  }

  const text = get("q");
  if (!key || text.length < 4) return Response.json({ options: [] });
  if (!(await reserve(user.id, "address"))) return Response.json({ options: [] });
  return Response.json({ options: toAddressOptions((await geoapify("autocomplete", text, 5, key)) ?? []) });
}
