/**
 * The one definition of a complete application, checked at three points: before a browser opens
 * (the package), on the filled form before Submit (the form), and against the stored record after
 * a submission (the watchdog in `audit.ts`). An application can't be taken back, so every check
 * fails closed: anything missing means it isn't sent, and nothing lesser is sent in its place.
 * Each function returns the problems in plain words; an empty list means complete.
 */

/** What is about to be sent for one job. */
export interface PackageFacts {
  jobKey: string;
  jobOpen: boolean;
  /** Required questions only the user can answer that are still open. */
  openQuestions: number;
  /** Settings ask for a resume tailored to each job. */
  wantsTailoring: boolean;
  /** Settings ask for a cover letter with each application. */
  wantsCoverLetter: boolean;
  /** The job the resume was tailored for, or null when it is the uploaded resume. */
  tailoredFor: string | null;
  resumeIsPdf: boolean;
  coverLetterWritten: boolean;
}

export function packageProblems(p: PackageFacts): string[] {
  const problems: string[] = [];
  if (!p.jobOpen) problems.push("The job is no longer open.");
  if (p.openQuestions > 0) problems.push(`${p.openQuestions} ${p.openQuestions === 1 ? "question still needs" : "questions still need"} your answer.`);
  if (!p.resumeIsPdf) problems.push("There is no resume PDF to upload.");
  if (p.wantsTailoring && p.tailoredFor === null) problems.push("The resume isn't tailored to this job.");
  if (p.tailoredFor !== null && p.tailoredFor !== p.jobKey) problems.push("The resume was tailored for a different job.");
  if (p.wantsCoverLetter && !p.coverLetterWritten) problems.push("No cover letter was written.");
  return problems;
}

/** A form field, as far as the cover letter is concerned. */
export interface FieldShape {
  kind: "file" | "longText" | "other";
  label: string;
}

const LETTER = /cover[\s_-]*letter|letter of (interest|intent|motivation)|motivation(al)? letter/i;

/**
 * Whether a field is a place for a cover letter: an upload named for one, or a long text box whose
 * label is the letter itself ("Cover letter", "Paste your cover letter"). A question that only
 * mentions one ("Instead of a cover letter, tell us why you want this role?") is a question and is
 * answered like any other. The form filler and the watchdog's own reading of the site both use this.
 */
export function isCoverLetterPlace(field: FieldShape): boolean {
  if (!LETTER.test(field.label)) return false;
  if (field.kind === "file") return true;
  return field.kind === "longText" && field.label.length <= 60 && !field.label.includes("?");
}

/** What a filled form holds just before Submit. */
export interface FormFacts {
  /** The form shows the resume file it was given. */
  resumeUploaded: boolean;
  /** The form has a place for a cover letter: the form filler saw one, or the site's own description lists one. */
  coverLetterSlot: boolean;
  /** A cover letter was handed to the form filler. */
  coverLetterExpected: boolean;
  /** The form shows the cover letter it was given, as a file or as text. */
  coverLetterUploaded: boolean;
}

export function formProblems(f: FormFacts): string[] {
  const problems: string[] = [];
  if (!f.resumeUploaded) problems.push("The resume isn't on the form.");
  if (f.coverLetterSlot && f.coverLetterExpected && !f.coverLetterUploaded) problems.push("The form has a place for a cover letter and the letter isn't in it.");
  return problems;
}

/** The stored record of an application that was submitted. */
export interface SentFacts {
  jobKey: string;
  wantsTailoring: boolean;
  wantsCoverLetter: boolean;
  /** The resume file that went out was kept with the record. */
  resumeKept: boolean;
  /** That file is byte for byte the uploaded resume. */
  sentUploadedResume: boolean;
  /** The job its tailored document was written for, or null when the record has none. */
  tailoredFor: string | null;
  coverLetterSlot: boolean;
  coverLetterAttached: boolean;
  /** Labels of fields recorded as filled with nothing. */
  blankAnswers: string[];
}

export function submissionProblems(s: SentFacts): string[] {
  const problems: string[] = [];
  if (!s.resumeKept) problems.push("there is no record of the resume that was sent");
  if (s.wantsTailoring && s.tailoredFor === null) problems.push("it went out without a tailored resume");
  if (s.tailoredFor !== null && s.tailoredFor !== s.jobKey) problems.push("its resume was tailored for a different job");
  if (s.wantsTailoring && s.sentUploadedResume) problems.push("the uploaded resume was sent, not the tailored one");
  if (s.wantsCoverLetter && s.coverLetterSlot && !s.coverLetterAttached) problems.push("the form had a place for a cover letter and none was attached");
  if (s.blankAnswers.length) problems.push(`${s.blankAnswers.length === 1 ? "a field was" : `${s.blankAnswers.length} fields were`} recorded as blank (${s.blankAnswers.slice(0, 3).join(", ")})`);
  return problems;
}
