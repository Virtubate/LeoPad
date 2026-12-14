import { describe, expect, it, vi } from "vitest";
import { contactLine, redactContact } from "@/lib/core/privacy";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/core/auth", () => ({ currentUser: async () => null }));

const RESUME = `RAHUL MUTHAVARAPU
1234 Ocean View Blvd, Apt 5, San Diego, CA | (619) 555-0100 | rahul.m@example.com | linkedin.com/in/rahul-m
Redesigned invoicing, cutting recognition time by 88% (from 120 days to 14) across 3 regions in 2025.`;

describe("redactContact", () => {
  it("removes contact details and keeps the work history and numbers", () => {
    const out = redactContact(RESUME);
    for (const secret of ["555-0100", "rahul.m@example.com", "linkedin.com/in/rahul-m", "1234 Ocean View"]) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain("San Diego, CA");
    expect(out).toContain("88% (from 120 days to 14) across 3 regions in 2025");
  });

  it("builds the contact line locally", () => {
    expect(contactLine(RESUME)).toBe("(619) 555-0100 | rahul.m@example.com | linkedin.com/in/rahul-m");
  });
});

describe("readBody", () => {
  it("stops reading a chunked body once it passes the limit", async () => {
    const { readBody } = await import("@/lib/core/http");
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(1024));
        if (pulled > 1000) controller.close();
      },
    });
    const request = new Request("http://x/", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    expect(await readBody(request, 4096)).toBeNull();
    expect(pulled).toBeLessThan(10);
  });

  it("refuses a declared length over the limit without reading", async () => {
    const { readBody } = await import("@/lib/core/http");
    const request = new Request("http://x/", { method: "POST", body: "x".repeat(10), headers: { "content-length": "99999" } });
    expect(await readBody(request, 100)).toBeNull();
    expect(await readBody(new Request("http://x/", { method: "POST", body: "hello" }), 100)).toEqual(new TextEncoder().encode("hello"));
  });
});
