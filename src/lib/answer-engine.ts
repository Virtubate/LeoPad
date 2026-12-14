import "server-only";
import { knownAnswer, resolveAnswer, VOLUNTARY, type FormQuestion } from "./answers";
import { generalizeLabel, questionKey, type ApplicationProfile } from "./application-profile";
import { rememberAiAnswer, savedAnswers } from "./application-store";
import { answerQuestions, draftAnswers } from "./drafting";

/** AI rounds one application may use; the first covers the whole form, later ones the odd question found on the page. */
const MAX_AI_ROUNDS = 6;

/**
 * Answers an application form's questions for one user and one job. Every form adapter asks here,
 * before the browser opens and while it fills the page, so a question gets the same answer either way:
 *
 * 1. the profile (contact, work authorization, preferences, background);
 * 2. the user's saved answers, including ones worded almost the same;
 * 3. for self-identification questions, the profile's choice in the form's wording, else "decline";
 * 4. AI: a writer for questions that need a paragraph (used for this job only), then a second
 *    pass for choices and short facts, from the profile, earlier answers and the resume. Those
 *    are saved, so the user can see and correct them and the next form gets the same answer;
 * 5. nobody: the question waits for the user.
 */
export interface AnswerEngine {
  /** The answer for one question, or null. Optional questions get only what steps 1 to 3 cover. */
  answer(question: FormQuestion, required?: boolean): Promise<string | null>;
  /** Works through a form's required questions together and returns the ones only the user can answer. */
  cover(questions: FormQuestion[]): Promise<FormQuestion[]>;
  /** Whether AI wrote this question's answer during this application. */
  writtenByAi(label: string): boolean;
}

export async function createAnswerEngine(
  userId: string,
  job: { key: string; title: string; company: string; description: string },
  profile: ApplicationProfile,
): Promise<AnswerEngine> {
  const saved = await savedAnswers(userId);
  const byAi = new Set<string>();
  const gaveUp = new Set<string>();
  let rounds = 0;

  const id = (q: FormQuestion) => `${questionKey(q.label)}|${q.options.length}`;
  const quick = (q: FormQuestion) => resolveAnswer(q, profile, saved, job.company);
  const askable = (q: FormQuestion) => q.label.trim().length >= 3 && !VOLUNTARY.test(q.label) && !gaveUp.has(id(q));

  async function cover(questions: FormQuestion[]): Promise<FormQuestion[]> {
    const open = questions.filter((q, i) => quick(q) === null && askable(q) && questions.findIndex((x) => id(x) === id(q)) === i);
    if (open.length && rounds < MAX_AI_ROUNDS) {
      rounds++;
      // Paragraph answers ("Why this company?") are written for this job alone, so they aren't saved.
      const written = await draftAnswers(userId, job, profile, open.filter((q) => !q.options.length).map((q) => q.label));
      for (const [label, text] of written) {
        saved.set(questionKey(label), text);
        byAi.add(questionKey(label));
      }
      const rest = open.filter((q) => !written.has(q.label));
      const picked = await answerQuestions(
        userId,
        job,
        profile,
        rest.map((q) => ({ ...q, known: q.options.length ? knownAnswer(q, profile, saved, job.company) : null })),
      );
      for (const q of rest) {
        const answer = picked.get(q.label);
        if (!answer) continue;
        saved.set(questionKey(generalizeLabel(q.label, job.company)), answer);
        byAi.add(questionKey(q.label));
        await rememberAiAnswer(userId, q.label, q.options, answer, job.key, job.company);
      }
    }
    const left = questions.filter((q) => quick(q) === null);
    for (const q of left) gaveUp.add(id(q));
    return left;
  }

  return {
    cover,
    async answer(question, required = true) {
      const known = quick(question);
      if (known !== null || !required || !askable(question)) return known;
      await cover([question]);
      return quick(question);
    },
    writtenByAi: (label) => byAi.has(questionKey(label)),
  };
}
