import { describe, expect, it } from "vitest";
import { BOARDS } from "@/lib/jobs/boards";

describe("the list of boards", () => {
  it("names each board once, with a company name and a source LeoPad can read", () => {
    const seen = new Set<string>();
    for (const b of BOARDS) {
      expect(["greenhouse", "ashby", "lever"]).toContain(b.source);
      expect(b.slug).toMatch(/^[A-Za-z0-9_.-]+$/);
      expect(b.name.trim()).toBe(b.name);
      expect(b.name.length).toBeGreaterThan(0);
      const key = `${b.source}:${b.slug.toLowerCase()}`;
      expect(seen.has(key), `${key} is listed twice`).toBe(false);
      seen.add(key);
    }
    expect(BOARDS.length).toBeGreaterThan(1500);
  });
});
