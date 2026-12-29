/** What the server stores for a program that wrote no rules of its own (app.service.ts, createProgram). */
const STANDARD = "Standard safe harbor terms applied.";
export const usesStandardTerms = (policy: string | null | undefined) => policy?.trim() === STANDARD;
