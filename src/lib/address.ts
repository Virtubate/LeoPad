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
