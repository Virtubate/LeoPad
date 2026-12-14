import { describe, expect, it } from "vitest";
import { EMPTY_APPLICATION_PROFILE } from "@/lib/profile/application-profile";
import { applyResumeProfile, monthYear, parseResumeProfile, yearsOfExperience, type WorkEntry } from "@/lib/profile/resume-profile";

const RESUME = `RAHUL MUTHAVARAPU
Technical Product Analyst July 2025 to Present
People Integra · San Diego, California
Senior Program Associate, Technology & Product Jan 2021 to Dec 2023
WE HUB Foundation · Hyderabad, India
MBA, University of California, Riverside 2024 - 2025`;

const job = (start: string, end: string, company = "X"): WorkEntry => ({ title: "Analyst", company, location: "", start, end, bullets: [] });

describe("yearsOfExperience", () => {
  const now = new Date("2026-12-13T12:00:00Z");
  it("adds up the work history, counting overlaps once, down to the half year", () => {
    expect(yearsOfExperience([job("2025-07", "present"), job("2021-01", "2023-12")], now)).toBe(4.5);
    expect(yearsOfExperience([job("2020-01", "2022-12"), job("2022-06", "2023-05")], now)).toBe(3);
    expect(yearsOfExperience([job("", "")], now)).toBeNull();
  });
});

describe("parseResumeProfile", () => {
  it("keeps what the resume says and drops invented jobs", () => {
    const reply = JSON.stringify({
      summary: "",
      location: "San Diego, CA",
      experience: [
        { title: "Technical Product Analyst", company: "People Integra", location: "San Diego", start: "2025-07", end: "Present", bullets: ["● Redesigned invoicing"] },
        { title: "Senior Program Associate, Technology & Product", company: "WE HUB Foundation", start: "2021", end: "2023-12", bullets: [] },
        { title: "VP of Finance", company: "Google", start: "2019-01", end: "2020-12", bullets: [] },
      ],
      education: [{ school: "University of California, Riverside", degree: "MBA", field: "", startYear: "2024", endYear: "2025" }],
      skills: [{ name: "Data", items: ["SQL", "Python"] }],
    });
    const p = parseResumeProfile(reply, RESUME)!;
    expect(p.experience.map((e) => e.company)).toEqual(["People Integra", "WE HUB Foundation"]);
    expect(p.experience[0]).toMatchObject({ end: "present", bullets: ["Redesigned invoicing"] });
    expect(p.experience[1].start).toBe("2021-01");
    expect(p.education[0].school).toBe("University of California, Riverside");
    expect(parseResumeProfile("not json", RESUME)).toBeNull();
  });
});

describe("applyResumeProfile", () => {
  it("fills empty fields, keeps the user's own, and always recalculates years", () => {
    const resume = {
      summary: "", location: "", skills: [], certifications: [], projects: [],
      experience: [{ ...job("2025-07", "present", "People Integra"), title: "Technical Product Analyst" }, job("2021-01", "2023-12", "WE HUB Foundation")],
      education: [{ school: "UC Riverside", degree: "MBA", field: "Management", startYear: "2024", endYear: "2025" }],
    };
    const app = { ...EMPTY_APPLICATION_PROFILE, background: { ...EMPTY_APPLICATION_PROFILE.background, currentTitle: "Product Analyst", yearsExperience: "1.6" } };
    const out = applyResumeProfile(app, resume, new Date("2026-12-13T12:00:00Z")).background;
    expect(out.currentTitle).toBe("Product Analyst");
    expect(out.currentEmployer).toBe("People Integra");
    expect(out.currentStart).toBe("July 2025");
    expect(out.formerEmployers).toBe("WE HUB Foundation");
    expect(out.yearsExperience).toBe("4.5");
    expect(out.education[0].school).toBe("UC Riverside");
    expect(monthYear("2025-07")).toBe("July 2025");
  });
});
