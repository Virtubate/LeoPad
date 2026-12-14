import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_APPLICATION_PROFILE, questionKey, type ApplicationProfile } from "@/lib/profile/application-profile";
import { chooseOption, knownAnswer, resolveAnswer } from "@/lib/answers/rules";

const store = vi.hoisted(() => ({
  saved: new Map<string, string>(),
  remembered: [] as { label: string; answer: string }[],
  ai: vi.fn<(...args: unknown[]) => Promise<Map<string, string>>>(async () => new Map()),
  essays: vi.fn<(...args: unknown[]) => Promise<Map<string, string>>>(async () => new Map()),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/answers/store", () => ({
  savedAnswers: async () => new Map(store.saved),
  rememberAiAnswer: async (_user: string, label: string, _options: string[], answer: string) => {
    store.remembered.push({ label, answer });
  },
}));
vi.mock("@/lib/answers/ai", () => ({ answerQuestions: store.ai, draftAnswers: store.essays }));

import { createAnswerEngine } from "@/lib/answers/engine";

const profile: ApplicationProfile = {
  ...EMPTY_APPLICATION_PROFILE,
  contact: { ...EMPTY_APPLICATION_PROFILE.contact, firstName: "Ada", lastName: "Byron", email: "ada@example.com" },
  links: { linkedin: "https://linkedin.com/in/ada", website: "", github: "" },
  workAuth: { ...EMPTY_APPLICATION_PROFILE.workAuth, authorizedUS: "yes", sponsorshipNow: "no", sponsorshipFuture: "no" },
  eeo: { ...EMPTY_APPLICATION_PROFILE.eeo, gender: "Male" },
};
const job = { key: "greenhouse:acme:1", title: "Product Manager", company: "Acme", description: "" };

describe("answers without AI", () => {
  it("fills a contact field but doesn't mistake a question that mentions it for one", () => {
    expect(resolveAnswer({ label: "LinkedIn Profile", options: [] }, profile)).toBe("https://linkedin.com/in/ada");
    expect(resolveAnswer({ label: "Do you have a portfolio separate from your LinkedIn?", options: ["Yes", "No"] }, profile)).toBeNull();
    expect(resolveAnswer({ label: "May we text you at the phone number you gave?", options: ["Yes", "No"] }, profile)).toBeNull();
  });

  it("reads the same question in the other ways forms word it", () => {
    const here = { ...profile, contact: { ...profile.contact, city: "San Diego", state: "CA" }, background: { ...profile.background, currentEmployer: "Analytical Engines", formerEmployers: "Initech" }, preferences: { ...profile.preferences, workModes: ["Hybrid"] } };
    const yesNo = ["Yes", "No"];
    expect(resolveAnswer({ label: "Where are you currently located? (city, state)", options: [] }, here)).toBe("San Diego, CA");
    expect(resolveAnswer({ label: "Please provide the name of your current (or most recent) company", options: [] }, here)).toBe("Analytical Engines");
    expect(resolveAnswer({ label: "Are you a former Acme employee?", options: yesNo }, here, new Map(), "Acme")).toBe("No");
    expect(resolveAnswer({ label: "Are you a former Initech employee?", options: yesNo }, here, new Map(), "Initech")).toBe("Yes");
    expect(resolveAnswer({ label: "Are you open to working 3 days from one of our office hubs in NYC, NJ, CA, WA?", options: yesNo }, here)).toBe("Yes");
  });

  it("keeps the right to work apart from needing sponsorship", () => {
    const visa = { ...profile, workAuth: { ...profile.workAuth, sponsorshipNow: "no" as const, sponsorshipFuture: "yes" as const } };
    const yesNo = ["Yes", "No"];
    const right = "In compliance with federal law, all people hired will be required to verify their identity and eligibility to work in the United States. If you are hired, do you currently have the legal right to work for Acme in the United States?";
    expect(resolveAnswer({ label: right, options: yesNo }, visa)).toBe("Yes");
    expect(resolveAnswer({ label: "Do you have the right to work in the country you are applying to?", options: yesNo }, visa)).toBe("Yes");
    expect(resolveAnswer({ label: "Are you authorized to work in the US without sponsorship?", options: yesNo }, visa)).toBe("No");
    expect(resolveAnswer({ label: "Do you have the unrestricted right to work in the United States?", options: yesNo }, visa)).toBe("No");
    expect(resolveAnswer({ label: "Are you authorized to work in the US without sponsorship?", options: yesNo }, profile)).toBe("Yes");
    expect(resolveAnswer({ label: "Will you now or in the future require sponsorship?", options: yesNo }, visa)).toBe("Yes");
  });

  it("matches a yes or no to choices written as sentences", () => {
    const options = ["I am authorized to work in the US", "I am not authorized to work in the US"];
    expect(chooseOption("Yes", options)).toBe(options[0]);
    expect(chooseOption("No", options)).toBe(options[1]);
    expect(chooseOption("No", ["I will require sponsorship", "I won't require sponsorship", "Prefer not to say"])).toBe("I won't require sponsorship");
    expect(chooseOption("Yes", ["Yes | I live in NYC", "Yes | I would relocate", "No"])).toBeNull();
    expect(chooseOption("No", ["Yes | I live in NYC", "Yes | I would relocate", "No"])).toBe("No");
    // Choices that aren't mirror images of each other are left for AI, which reads the question too.
    expect(chooseOption("No", ["I am a citizen", "I am not a citizen and need sponsorship"])).toBeNull();
  });

  it("hands the AI what the candidate said, but never contact details or self-identification", () => {
    const saved = new Map([[questionKey("What is your visa status?"), "F-1 OPT"]]);
    expect(knownAnswer({ label: "What is your visa status?", options: ["Citizen", "Visa holder"] }, profile, saved)).toBe("F-1 OPT");
    expect(knownAnswer({ label: "LinkedIn Profile", options: [] }, profile)).toBeNull();
    expect(knownAnswer({ label: "Gender Identity", options: ["Man", "Woman"] }, profile)).toBeNull();
  });
});

describe("the answer engine", () => {
  beforeEach(() => {
    store.saved.clear();
    store.remembered.length = 0;
    store.ai.mockReset().mockResolvedValue(new Map());
    store.essays.mockReset().mockResolvedValue(new Map());
  });

  it("answers from the profile without calling AI", async () => {
    const engine = await createAnswerEngine("u1", job, profile);
    const open = await engine.cover([
      { label: "Are you legally authorized to work in the United States?", options: ["Yes", "No"] },
      { label: "Gender Identity", options: ["Man", "Woman", "I prefer not to say"] },
    ]);
    expect(open).toEqual([]);
    expect(store.ai).not.toHaveBeenCalled();
    expect(await engine.answer({ label: "Gender Identity", options: ["Man", "Woman", "I prefer not to say"] })).toBe("Man");
  });

  it("asks AI for what's left, remembers its answers and holds only what it couldn't answer", async () => {
    const referred = { label: "Were you referred by an Acme employee?", options: ["Yes", "No"] };
    const gpa = { label: "What was your undergraduate GPA?", options: [] };
    store.ai.mockResolvedValue(new Map([[referred.label, "No"]]));
    const engine = await createAnswerEngine("u1", job, profile);

    expect(await engine.cover([referred, gpa])).toEqual([gpa]);
    expect(store.remembered).toEqual([{ label: referred.label, answer: "No" }]);
    expect(engine.writtenByAi(referred.label)).toBe(true);
    expect(await engine.answer(referred)).toBe("No");
    // A question AI already declined isn't sent again.
    expect(await engine.answer(gpa)).toBeNull();
    expect(store.ai).toHaveBeenCalledTimes(1);
  });

  it("answers a question first seen on the page, but never spends AI on an optional or self-identification one", async () => {
    const tool = { label: "Which analytics tool do you know best?", options: ["Amplitude", "Mixpanel"] };
    store.ai.mockResolvedValue(new Map([[tool.label, "Amplitude"]]));
    const engine = await createAnswerEngine("u1", job, profile);

    expect(await engine.answer(tool, false)).toBeNull();
    expect(await engine.answer({ label: "Sexual orientation", options: ["Straight", "Gay"] })).toBeNull();
    expect(store.ai).not.toHaveBeenCalled();
    expect(await engine.answer(tool, true)).toBe("Amplitude");
  });

  it("sends a question to the short-answer pass only when the writer left it", async () => {
    const why = { label: "Why do you want to work at Acme?", options: [] };
    const tool = { label: "Which AI tool do you use most?", options: [] };
    store.essays.mockResolvedValue(new Map([[why.label, "Because of the product."]]));
    store.ai.mockResolvedValue(new Map([[tool.label, "Claude"]]));
    const engine = await createAnswerEngine("u1", job, profile);

    expect(await engine.cover([why, tool])).toEqual([]);
    expect(store.essays.mock.calls[0][3]).toEqual([why.label, tool.label]);
    expect((store.ai.mock.calls[0][3] as { label: string }[]).map((q) => q.label)).toEqual([tool.label]);
    expect(store.remembered).toEqual([{ label: tool.label, answer: "Claude" }]);
  });

  it("writes paragraph answers for this job without saving them", async () => {
    const why = { label: "Why do you want to work at Acme?", options: [] };
    store.essays.mockResolvedValue(new Map([[why.label, "Because of the product."]]));
    const engine = await createAnswerEngine("u1", job, profile);

    expect(await engine.cover([why])).toEqual([]);
    expect(await engine.answer(why)).toBe("Because of the product.");
    expect(store.remembered).toEqual([]);
  });

  it("stops asking AI after a few rounds", async () => {
    const engine = await createAnswerEngine("u1", job, profile);
    for (let i = 0; i < 10; i++) await engine.answer({ label: `Unusual question number ${i} about zebras?`, options: [] });
    expect(store.ai.mock.calls.length).toBeLessThanOrEqual(6);
  });
});
