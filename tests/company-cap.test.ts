import { describe, expect, it } from "vitest";
import { COMPANY_CAP, companyRoom, companyWait, limitRefusal, statedLimit } from "@/lib/apply/company-cap";
import { EMPLOYER_LIMIT } from "@/lib/apply/forms/types";

// The two refusals seen so far, in the employers' own words.
const RAMP = "Thank you for considering Ramp! You have reached your application limit. To ensure the best possible candidate experience in light of high application volumes, we limit applications to our Software Engineering department a total of 2 over a span of 60 days.";
const DECAGON = "Thank you for your interest in opportunities at Decagon! To ensure a fair and focused hiring process, we limit the number of applications so our team can give each one the thoughtful consideration it deserves. If you’ve reached this limit, we encourage you to revisit our open roles in the future as";

const now = new Date("2026-12-18T12:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
const refusal = (days: number, said: string) => ({ at: daysAgo(days), said, reason: `${EMPLOYER_LIMIT} Ashby showed: "${said}"` });

describe("statedLimit", () => {
  it("reads the number and the period an employer gives", () => {
    expect(statedLimit(RAMP)).toEqual({ count: 2, days: 60 });
    expect(statedLimit("You may submit up to three applications in a 6-month period.")).toEqual({ count: 3, days: 180 });
    expect(statedLimit("We accept a maximum of 1 application every 12 weeks.")).toEqual({ count: 1, days: 84 });
  });

  it("gives nothing when the employer gives nothing, or a number that isn't the limit", () => {
    expect(statedLimit(DECAGON)).toEqual({});
    expect(statedLimit("You've reached the limit. We reply within 5 days.")).toEqual({});
  });
});

describe("limitRefusal", () => {
  it("knows a refusal saved as one, and one saved before its wording was known", () => {
    expect(limitRefusal("Ramp", `${EMPLOYER_LIMIT} Ashby showed: "${RAMP}"`)).toEqual({ said: RAMP, reason: `${EMPLOYER_LIMIT} Ashby showed: "${RAMP}"` });
    expect(limitRefusal("Decagon", `Ashby didn't take the application. It said: "${DECAGON} " Apply to this one yourself.`)).toEqual({
      said: DECAGON, reason: `${EMPLOYER_LIMIT} Decagon said: "${DECAGON}"`,
    });
  });

  it("leaves other failures alone", () => {
    expect(limitRefusal("Acme", null)).toBeNull();
    expect(limitRefusal("Acme", "Tried 3 times. Ashby showed a picture captcha the automated browser couldn't pass.")).toBeNull();
    expect(limitRefusal("Acme", 'Ashby didn\'t take the application. It said: "There was a problem verifying this submission with CAPTCHA."')).toBeNull();
    expect(limitRefusal("Acme", "LeoPad has opened 80 application forms for you today, its daily limit.")).toBeNull();
  });
});

describe("companyRoom", () => {
  it("gives a company two applications in sixty days", () => {
    expect(COMPANY_CAP).toEqual({ count: 2, days: 60 });
    expect(companyRoom({ sent: [], refusal: null }, now)).toEqual({ room: 2, cap: 2, days: 60, sent: 0, opensAt: null, refused: null });
    expect(companyRoom({ sent: [daysAgo(3)], refusal: null }, now)).toMatchObject({ room: 1, sent: 1, opensAt: null });
    // Full: room comes back when the older of the two is sixty days old.
    expect(companyRoom({ sent: [daysAgo(3), daysAgo(10)], refusal: null }, now)).toMatchObject({ room: 0, sent: 2, opensAt: daysAgo(10 - 60) });
    // An application by hand took it past two: room waits for two of them to age out.
    expect(companyRoom({ sent: [daysAgo(3), daysAgo(10), daysAgo(20)], refusal: null }, now)).toMatchObject({ room: 0, sent: 3, opensAt: daysAgo(10 - 60) });
    expect(companyRoom({ sent: [daysAgo(3), daysAgo(61), daysAgo(200)], refusal: null }, now)).toMatchObject({ room: 1, sent: 1 });
  });

  it("holds an employer's jobs for a period after it refuses, and keeps to the limit it showed", () => {
    // Ramp said 2 in 60 days: nothing until 60 days after the refusal.
    const ramp = companyRoom({ sent: [daysAgo(4), daysAgo(3)], refusal: refusal(2, RAMP) }, now);
    expect(ramp).toMatchObject({ room: 0, cap: 2, days: 60, sent: 2, opensAt: daysAgo(2 - 60) });
    expect(ramp.refused).toContain("reached that limit");
    // Decagon gave no number and refused after taking one: one per period from then on.
    expect(companyRoom({ sent: [daysAgo(3)], refusal: refusal(1, DECAGON) }, now)).toMatchObject({ room: 0, cap: 1, sent: 1, opensAt: daysAgo(1 - 60) });
    const later = companyRoom({ sent: [daysAgo(70)], refusal: refusal(68, DECAGON) }, now);
    expect(later).toMatchObject({ room: 1, cap: 1, sent: 0, opensAt: null, refused: null });
    expect(companyRoom({ sent: [daysAgo(70), daysAgo(1)], refusal: refusal(68, DECAGON) }, now)).toMatchObject({ room: 0, cap: 1, opensAt: daysAgo(1 - 60) });
    // Refused with nothing on record (the person applied elsewhere): still one, never none.
    expect(companyRoom({ sent: [], refusal: refusal(90, DECAGON) }, now)).toMatchObject({ room: 1, cap: 1 });
    // An employer that counts over a longer period is held, and counted, over that period.
    const slow = companyRoom({ sent: [daysAgo(100)], refusal: refusal(80, "You have reached your application limit of 1 in 180 days.") }, now);
    expect(slow).toMatchObject({ room: 0, cap: 1, days: 180, sent: 1, opensAt: daysAgo(80 - 180) });
  });
});

describe("companyWait", () => {
  it("says why a job waits on its company", () => {
    expect(companyWait("Ramp", companyRoom({ sent: [daysAgo(4), daysAgo(3)], refusal: null }, now), 0)).toBe(
      "Auto-apply sends one company 2 applications every 60 days, best fits first. 2 applications went to Ramp in the last 60 days. Apply now sends this one anyway.",
    );
    expect(companyWait("Notion", companyRoom({ sent: [daysAgo(4)], refusal: null }, now), 1)).toBe(
      "Auto-apply sends one company 2 applications every 60 days, best fits first. 1 better fit at Notion is ahead of this one. Apply now sends this one anyway.",
    );
    expect(companyWait("Decagon", companyRoom({ sent: [daysAgo(70), daysAgo(1)], refusal: refusal(68, DECAGON) }, now), 0)).toBe(
      "Decagon turned down more than 1 application before, so auto-apply sends it 1 every 60 days. 1 application went to Decagon in the last 60 days. Apply now sends this one anyway.",
    );
    expect(companyWait("Ramp", companyRoom({ sent: [daysAgo(4), daysAgo(3)], refusal: refusal(2, RAMP) }, now), 0)).toBe(
      "Ramp said you've reached its limit on applications, so auto-apply leaves its jobs alone until that limit resets.",
    );
  });
});
