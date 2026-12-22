import type { ProgramRole } from "./types";

/** A role without its explanation, such as "Lead triager". */
export const roleWords = (role: string) => PROGRAM_ROLES.find((r) => r.value === role)?.label.split(":")[0] ?? role;

/** What each program role does, for the menus that hand one out. */
export const PROGRAM_ROLES: Array<{ value: ProgramRole; label: string }> = [
  { value: "LEAD_TRIAGER", label: "Lead triager: triages and coordinates" },
  { value: "TRIAGER", label: "Triager: reproduces and verifies reports" },
  { value: "REVIEWER", label: "Code reviewer: checks fix commits" },
  { value: "REMEDIATOR", label: "Remediation engineer: writes fixes" },
];
