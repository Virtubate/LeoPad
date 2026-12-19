import { htmlToText, parseDate } from "@/lib/core/text";
import { jobKey, type Job } from "@/lib/core/types";

export type SourceName = "greenhouse" | "lever" | "ashby";

/* eslint-disable @typescript-eslint/no-explicit-any -- these parse third-party JSON */

export function parseGreenhouse(board: string, company: string, data: any): Job[] {
  return (data?.jobs ?? []).map((item: any): Job => {
    const departments = item.departments ?? [];
    return {
      key: jobKey("greenhouse", board, String(item.id)),
      source: "greenhouse",
      board,
      company,
      externalId: String(item.id),
      title: String(item.title ?? "").trim(),
      url: item.absolute_url ?? "",
      applyUrl: item.absolute_url ?? "",
      location: item.location?.name ?? "",
      description: htmlToText(item.content),
      remote: false,
      department: departments[0]?.name ?? "",
      postedAt: parseDate(item.first_published ?? item.updated_at),
      compensation: "",
    };
  });
}

export function parseLever(board: string, company: string, data: any): Job[] {
  if (!Array.isArray(data)) return [];
  return data.map((item: any): Job => {
    const categories = item.categories ?? {};
    const parts: string[] = [item.descriptionPlain ?? ""];
    for (const section of item.lists ?? []) {
      parts.push(section.text ?? "", htmlToText(section.content));
    }
    parts.push(item.additionalPlain ?? "");
    const salary = item.salaryRange ?? {};
    return {
      key: jobKey("lever", board, String(item.id)),
      source: "lever",
      board,
      company,
      externalId: String(item.id),
      title: String(item.text ?? "").trim(),
      url: item.hostedUrl ?? "",
      applyUrl: item.applyUrl ?? "",
      location: categories.location ?? "",
      description: parts.filter(Boolean).join(" ").trim(),
      remote: item.workplaceType === "remote",
      department: categories.department ?? "",
      postedAt: parseDate(item.createdAt),
      compensation: salary.min ? `${salary.min}-${salary.max} ${salary.currency ?? ""}`.trim() : "",
    };
  });
}

export function parseAshby(board: string, company: string, data: any): Job[] {
  return (data?.jobs ?? [])
    .filter((item: any) => item.isListed !== false)
    .map((item: any): Job => {
      const locations = [item.location, ...(item.secondaryLocations ?? []).map((l: any) => l.location)].filter(Boolean);
      const comp = item.compensation ?? {};
      return {
        key: jobKey("ashby", board, String(item.id)),
        source: "ashby",
        board,
        company,
        externalId: String(item.id),
        title: String(item.title ?? "").trim(),
        url: item.jobUrl ?? "",
        applyUrl: item.applyUrl ?? "",
        location: locations.join("; "),
        description: item.descriptionPlain || htmlToText(item.descriptionHtml),
        remote: Boolean(item.isRemote) || item.workplaceType === "Remote",
        department: item.department ?? "",
        postedAt: parseDate(item.publishedAt),
        compensation: comp.scrapeableCompensationSalarySummary || comp.compensationTierSummary || "",
      };
    });
}

/* eslint-enable @typescript-eslint/no-explicit-any */

const SOURCES: Record<SourceName, { url: (slug: string) => string; parse: typeof parseGreenhouse }> = {
  greenhouse: {
    url: (slug) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`,
    parse: parseGreenhouse,
  },
  lever: {
    url: (slug) => `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`,
    parse: parseLever,
  },
  ashby: {
    url: (slug) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`,
    parse: parseAshby,
  },
};

/** The JSON at `url`; null when the board doesn't exist (404). Throws when it can't be read. */
async function fetchJson(url: string, retries = 3): Promise<unknown | null> {
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const resp = await fetch(url, {
        headers: { "User-Agent": "LeoPad/0.2 (job search assistant)" },
        // The largest boards send 40 MB and more, which took 14 seconds when measured.
        signal: AbortSignal.timeout(45_000),
        cache: "no-store",
      });
      if (resp.status === 404) return null;
      if (resp.ok) return await resp.json();
      if (resp.status < 500 && resp.status !== 429) throw new Error(`HTTP ${resp.status}`);
    } catch (error) {
      if (attempt === retries - 1) throw error;
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
  // Not null: that means "this board is gone", and its jobs would all be marked closed over a busy server.
  throw new Error("The board's server kept answering that it was busy.");
}

export async function fetchBoard(source: SourceName, slug: string, company: string): Promise<Job[]> {
  const { url, parse } = SOURCES[source];
  const data = await fetchJson(url(slug));
  return data === null ? [] : parse(slug, company, data);
}
