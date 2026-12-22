/** CVSS 3.1 base score, computed in the browser as a preview. The server recalculates every saved score. */
export const QUESTIONS = [
  { key: "AV", ask: "Where must the attacker be?", options: [["N", "Anywhere online"], ["A", "Same network"], ["L", "On the machine"], ["P", "Touching it"]] },
  { key: "AC", ask: "Does it work every time?", options: [["L", "Yes"], ["H", "Only in special conditions"]] },
  { key: "PR", ask: "What access do they need first?", options: [["N", "None"], ["L", "A normal account"], ["H", "An admin account"]] },
  { key: "UI", ask: "Must someone else do something?", options: [["N", "No"], ["R", "Yes, like open a link"]] },
  { key: "S", ask: "Does it reach other systems?", options: [["U", "No, only this one"], ["C", "Yes"]] },
  { key: "C", ask: "Can they read private data?", options: [["N", "None"], ["L", "Some"], ["H", "All of it"]] },
  { key: "I", ask: "Can they change data?", options: [["N", "None"], ["L", "Some"], ["H", "All of it"]] },
  { key: "A", ask: "Can they take it down?", options: [["N", "No"], ["L", "Slow it down"], ["H", "Yes"]] },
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

/** FIRST.org base equations with the specification's integer round-up. */
export function baseScore(m: Metrics): number {
  const changed = m.S === "C";
  const impact = { N: 0, L: 0.22, H: 0.56 } as Record<string, number>;
  const iss = 1 - (1 - impact[m.C]) * (1 - impact[m.I]) * (1 - impact[m.A]);
  if (iss <= 0) return 0;
  const reach = changed ? 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15) : 6.42 * iss;
  const ease =
    8.22 *
    ({ N: 0.85, A: 0.62, L: 0.55, P: 0.2 } as Record<string, number>)[m.AV] *
    ({ L: 0.77, H: 0.44 } as Record<string, number>)[m.AC] *
    ((changed ? { N: 0.85, L: 0.68, H: 0.5 } : { N: 0.85, L: 0.62, H: 0.27 }) as Record<string, number>)[m.PR] *
    ({ N: 0.85, R: 0.62 } as Record<string, number>)[m.UI];
  const raw = Math.min(changed ? 1.08 * (reach + ease) : reach + ease, 10);
  const whole = Math.round(raw * 100_000);
  return whole % 10_000 === 0 ? whole / 100_000 : (Math.floor(whole / 10_000) + 1) / 10;
}

/** FR-5.4 targets, the same table the API uses (apps/api/src/reports/sla-policy.ts). */
export function targetsFor(score: number): { reply: string; fix: string } {
  if (score >= 9) return { reply: "48 hours", fix: "14 days" };
  if (score >= 7) return { reply: "72 hours", fix: "30 days" };
  if (score >= 4) return { reply: "7 days", fix: "90 days" };
  return { reply: "14 days", fix: "180 days" };
}
