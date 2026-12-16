import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? routeFiles(path) : name === "route.ts" ? [path] : [];
  });
}

describe("API routes", () => {
  const routes = routeFiles("src/app/api");

  it("each checks who is calling before doing anything", () => {
    // guard(): signed-in user and same-site; guardAdmin(): the same, admin only; currentUser(): signed-in reads;
    // crossSiteRejection(): sign-in and emailed-link forms, which have no session yet; authorized(): the scheduler's secret.
    const unchecked = routes.filter((file) => !/\b(guard|guardAdmin|currentUser|crossSiteRejection|authorized)\(/.test(readFileSync(file, "utf8")));
    expect(routes.length).toBeGreaterThan(20);
    expect(unchecked).toEqual([]);
  });

  it("anything that changes data refuses cross-site requests", () => {
    const open = routes.filter((file) => {
      const source = readFileSync(file, "utf8");
      return /export (async function|const) (POST|PUT|PATCH|DELETE)\b/.test(source) && !/\b(guard|guardAdmin|crossSiteRejection|authorized)\(/.test(source);
    });
    expect(open).toEqual([]);
  });

  it("the admin's routes are for the admin only", () => {
    const admin = routes.filter((file) => file.includes("/api/admin/"));
    expect(admin.length).toBeGreaterThan(0);
    expect(admin.filter((file) => !/\bguardAdmin\(/.test(readFileSync(file, "utf8")))).toEqual([]);
  });
});
