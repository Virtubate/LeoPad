import { describe, expect, it } from "vitest";
import { EMPTY_APPLICATION_PROFILE, type ApplicationProfile } from "@/lib/profile/application-profile";
import { chooseOption, resolveAnswer } from "@/lib/answers/rules";
import { buildChoiceMessages, parseChoices } from "@/lib/answers/prompts";

const profile = (eeo: Partial<ApplicationProfile["eeo"]> = {}): ApplicationProfile => ({
  ...EMPTY_APPLICATION_PROFILE,
  eeo: { ...EMPTY_APPLICATION_PROFILE.eeo, ...eeo },
});

describe("voluntary questions never hold an application", () => {
  it("matches the profile's gender to the form's wording", () => {
    expect(chooseOption("Male", ["Man", "Woman", "Non-binary", "I prefer not to say"])).toBe("Man");
    expect(chooseOption("Female", ["Man", "Woman"])).toBe("Woman");
    expect(resolveAnswer({ label: "Gender Identity", options: ["Man", "Woman", "I prefer not to say"] }, profile({ gender: "Male" }))).toBe("Man");
  });

  it("declines a demographic question the profile doesn't fit", () => {
    const q = { label: "Sexual Orientation", options: ["Heterosexual", "Gay", "I don't wish to answer"] };
    expect(resolveAnswer(q, profile())).toBe("I don't wish to answer");
    expect(resolveAnswer({ label: "Pronouns", options: [] }, profile())).toBe("Prefer not to say");
  });

  it("still holds an ordinary question nothing answers", () => {
    expect(resolveAnswer({ label: "What were your undergrad GPAs?", options: [] }, profile())).toBeNull();
  });
});

describe("AI-picked answers", () => {
  const questions = [
    { label: "Were you referred by a current employee?", options: ["Yes", "No"] },
    { label: "What AI tool do you prefer?", options: [] },
    { label: "GPA", options: [] },
  ];

  it("lists each question with its options", () => {
    const [, user] = buildChoiceMessages({ facts: "{}", savedAnswers: [], resumeText: "", job: { title: "PM", company: "MongoDB" }, questions });
    expect(user.content).toContain('1. Were you referred by a current employee?\n   Options: "Yes", "No"');
    expect(user.content).toContain("2. What AI tool do you prefer?");
  });

  it("keeps only real options and short text, and leaves declined ones null", () => {
    const reply = JSON.stringify({ answers: [{ n: 1, answer: "no" }, { n: 2, answer: "Claude" }, { n: 3, answer: null }] });
    expect(parseChoices(reply, questions)).toEqual(["No", "Claude", null]);
    expect(parseChoices(JSON.stringify({ answers: [{ n: 1, answer: "Maybe" }] }), questions)[0]).toBeNull();
  });
});
