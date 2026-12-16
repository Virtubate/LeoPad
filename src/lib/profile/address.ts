export interface AddressOption {
  label: string;
  addressLine1: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

interface GeoapifyResult {
  formatted?: string;
  housenumber?: string;
  street?: string;
  address_line1?: string;
  city?: string;
  town?: string;
  village?: string;
  state_code?: string;
  state?: string;
  postcode?: string;
  country?: string;
  country_code?: string;
  /** How sure Geoapify is, 0 to 1: of the street, and of the house on it. */
  rank?: { confidence_street_level?: number; confidence_building_level?: number };
}

export interface TypedAddress {
  addressLine1: string;
  city: string;
  state: string;
  postalCode: string;
}

/**
 * What the address service makes of an address typed by hand. "match": the house exists as typed.
 * "suggest": it exists with a different spelling, city, state or ZIP. "street": the street exists, the
 * house number isn't known. "unknown": no such street. None of these stops the person from continuing.
 */
export type AddressCheck =
  | { status: "match" }
  | { status: "suggest"; option: AddressOption }
  | { status: "street"; street: string }
  | { status: "unknown" };

const SHORT: Record<string, string> = {
  street: "st", avenue: "ave", boulevard: "blvd", drive: "dr", road: "rd", lane: "ln", court: "ct", place: "pl",
  parkway: "pkwy", highway: "hwy", circle: "cir", terrace: "ter", trail: "trl", square: "sq",
  north: "n", south: "s", east: "e", west: "w", northeast: "ne", northwest: "nw", southeast: "se", southwest: "sw",
};

/** Lower case, no punctuation, "Street" and "St" alike: so a difference in style isn't offered as a correction. */
const plain = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean).map((w) => SHORT[w] ?? w).join(" ");

/** Compares a hand-typed address with Geoapify's best match for it. */
export function checkAddress(typed: TypedAddress, found: GeoapifyResult | undefined): AddressCheck {
  const [option] = found ? toAddressOptions([found]) : [];
  if (!option || !found?.street || (found.rank?.confidence_street_level ?? 0) < 0.5) return { status: "unknown" };
  const house = !!found.housenumber && (found.rank?.confidence_building_level ?? 0) >= 0.5;
  // Without a known house, the street line stays as typed: only the city, state and ZIP can be corrected.
  const line1 = house ? option.addressLine1 : typed.addressLine1.trim();
  const [typedLine, foundLine, state] = [plain(typed.addressLine1), plain(option.addressLine1), plain(typed.state)];
  const same =
    (!house || typedLine === foundLine || typedLine.startsWith(`${foundLine} `)) &&
    plain(typed.city) === plain(option.city) &&
    (state === plain(option.state) || state === plain(found.state ?? "")) &&
    typed.postalCode.trim().slice(0, 5) === option.postalCode.slice(0, 5);
  if (same) return house ? { status: "match" } : { status: "street", street: found.street };
  return { status: "suggest", option: { ...option, addressLine1: line1, label: `${line1}, ${option.city}, ${option.state} ${option.postalCode}`.trim() } };
}

/** Geoapify autocomplete results as the fields application forms ask for. */
export function toAddressOptions(results: GeoapifyResult[]): AddressOption[] {
  return results
    .map((r) => ({
      label: r.formatted ?? "",
      addressLine1: r.housenumber && r.street ? `${r.housenumber} ${r.street}` : r.street ?? r.address_line1 ?? "",
      city: r.city ?? r.town ?? r.village ?? "",
      state: (r.country_code === "us" ? r.state_code?.toUpperCase() : r.state) ?? r.state ?? "",
      postalCode: r.postcode ?? "",
      country: r.country_code === "us" ? "United States" : r.country ?? "",
    }))
    .filter((o) => o.label && o.city);
}
