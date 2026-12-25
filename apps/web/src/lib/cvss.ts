/** CVSS 3.1 base score, computed in the browser as a preview. The server recalculates every saved score. */
export const QUESTIONS = [
  { key: "AV", name: "Attack vector", ask: "Where must the attacker be?", options: [["N", "Anywhere online"], ["A", "Same network"], ["L", "On the machine"], ["P", "Touching it"]] },
  { key: "AC", name: "Attack complexity", ask: "Does it work every time?", options: [["L", "Yes"], ["H", "Only in special conditions"]] },
  { key: "PR", name: "Privileges required", ask: "What access do they need first?", options: [["N", "None"], ["L", "A normal account"], ["H", "An admin account"]] },
  { key: "UI", name: "User interaction", ask: "Must someone else do something?", options: [["N", "No"], ["R", "Yes, like open a link"]] },
  { key: "S", name: "Scope", ask: "Does it reach other systems?", options: [["U", "No, only this one"], ["C", "Yes"]] },
  { key: "C", name: "Confidentiality", ask: "Can they read private data?", options: [["N", "None"], ["L", "Some"], ["H", "All of it"]] },
  { key: "I", name: "Integrity", ask: "Can they change data?", options: [["N", "None"], ["L", "Some"], ["H", "All of it"]] },
  { key: "A", name: "Availability", ask: "Can they take it down?", options: [["N", "No"], ["L", "Slow it down"], ["H", "Yes"]] },
] as const;

export type Metric = (typeof QUESTIONS)[number]["key"];
export type Metrics = Record<Metric, string>;

const DEFAULTS: Metrics = { AV: "N", AC: "L", PR: "N", UI: "N", S: "U", C: "H", I: "H", A: "H" };

/** Reads a vector. A metric that is missing or not an allowed value takes the default. */
export function metricsFrom(vector?: string | null): Metrics {
  const out = { ...DEFAULTS };
  for (const q of QUESTIONS) {
    const value = vector?.match(new RegExp(`(?:^|/)${q.key}:([A-Z])(?:/|$)`))?.[1];
    if (value && q.options.some(([v]) => v === value)) out[q.key] = value;
  }
  return out;
}

export const vectorOf = (m: Metrics) => `CVSS:3.1/${QUESTIONS.map((q) => `${q.key}:${m[q.key]}`).join("/")}`;

/** The standard's own word for each value, shown beside the plain one. */
const LEVEL: Record<string, string> = { N: "None", L: "Low", H: "High" };
const STANDARD: Partial<Record<Metric, Record<string, string>>> = {
  AV: { N: "Network", A: "Adjacent", L: "Local", P: "Physical" },
  UI: { N: "None", R: "Required" },
  S: { U: "Unchanged", C: "Changed" },
};
export const standardWord = (key: Metric, value: string) => STANDARD[key]?.[value] ?? LEVEL[value] ?? value;

/** The specification's three metric groups, in the order the vector is written. */
export const METRIC_GROUPS: Array<{ name: string; about: string; keys: Metric[] }> = [
  { name: "Exploitability", about: "What the attacker needs", keys: ["AV", "AC", "PR", "UI"] },
  { name: "Scope", about: "How far it reaches", keys: ["S"] },
  { name: "Impact", about: "What the attacker gets", keys: ["C", "I", "A"] },
];

export interface ScoreParts {
  /** Impact sub-score, before the limit of 10. Zero when nothing is lost. */
  impact: number;
  exploitability: number;
  /** 1.08 when the problem reaches other systems, otherwise 1. */
  scopeFactor: number;
  score: number;
}

/** FIRST.org base equations with the specification's integer round-up, and the parts the score is made of. */
export function scoreParts(m: Metrics): ScoreParts {
  const changed = m.S === "C";
  const impact = { N: 0, L: 0.22, H: 0.56 } as Record<string, number>;
  const iss = 1 - (1 - impact[m.C]) * (1 - impact[m.I]) * (1 - impact[m.A]);
  const ease =
    8.22 *
    ({ N: 0.85, A: 0.62, L: 0.55, P: 0.2 } as Record<string, number>)[m.AV] *
    ({ L: 0.77, H: 0.44 } as Record<string, number>)[m.AC] *
    ((changed ? { N: 0.85, L: 0.68, H: 0.5 } : { N: 0.85, L: 0.62, H: 0.27 }) as Record<string, number>)[m.PR] *
    ({ N: 0.85, R: 0.62 } as Record<string, number>)[m.UI];
  const scopeFactor = changed ? 1.08 : 1;
  if (iss <= 0) return { impact: 0, exploitability: ease, scopeFactor, score: 0 };
  const reach = changed ? 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15) : 6.42 * iss;
  const raw = Math.min(changed ? 1.08 * (reach + ease) : reach + ease, 10);
  const whole = Math.round(raw * 100_000);
  return { impact: reach, exploitability: ease, scopeFactor, score: whole % 10_000 === 0 ? whole / 100_000 : (Math.floor(whole / 10_000) + 1) / 10 };
}

export const baseScore = (m: Metrics): number => scoreParts(m).score;

/** FR-5.4 targets, the same table the API uses (apps/api/src/reports/sla-policy.ts). */
export function targetsFor(score: number): { reply: string; fix: string } {
  if (score >= 9) return { reply: "48 hours", fix: "14 days" };
  if (score >= 7) return { reply: "72 hours", fix: "30 days" };
  if (score >= 4) return { reply: "7 days", fix: "90 days" };
  return { reply: "14 days", fix: "180 days" };
}
