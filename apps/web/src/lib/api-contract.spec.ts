// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every address this website calls must exist in the API with that method. Component tests answer calls
 * themselves, so a wrong address passes there and fails only for a real person.
 */
const WEB = join(import.meta.dirname, "..");
const API = join(WEB, "../../api/src");
const files = (dir: string, end: RegExp) => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => end.test(f)).map((f) => join(dir, f));

const routes = files(API, /\.controller\.ts$/).flatMap((f) =>
  readFileSync(f, "utf8").split(/(?=@Controller\()/).slice(1).flatMap((part) => {
    const base = /^@Controller\((?:'([^']*)')?/.exec(part)?.[1] ?? "";
    return [...part.matchAll(/@(Get|Post|Put|Patch|Delete|Sse)\((?:'([^']*)')?\)/g)].map((m) => ({
      method: m[1] === "Sse" ? "GET" : m[1].toUpperCase(),
      path: ["/api", base, m[2]].filter(Boolean).join("/").split("/"),
    }));
  }),
);

const calls = files(WEB, /\.tsx?$/).filter((f) => !/\.spec\.|[\\/]app[\\/]api[\\/]|proxy\.ts$/.test(f)).flatMap((f) => {
  const source = readFileSync(f, "utf8");
  return [...source.matchAll(/[`"'](\/api\/(?:\$\{(?:[^{}]|\{[^{}]*\})*\}|[^`"'$])*)[`"']/g)].map((m) => {
    // A value becomes "*"; a value glued to a word is a query string, not part of the path.
    const path = m[1].replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, "*").split("?")[0].replace(/([a-z-])\*$/, "$1").replace(/\/$/, "");
    const options = source.slice(m.index + m[0].length, m.index + m[0].length + 260).split(");")[0];
    return { file: f.slice(WEB.length + 1), path, method: /method:\s*"([A-Z]+)"/.exec(options)?.[1] ?? null };
  });
}).filter((c) => !c.path.startsWith("/api/github/")); // Served by this website itself.

const exists = (c: (typeof calls)[number]) => {
  const parts = c.path.split("/");
  return routes.some((r) => (!c.method || c.method === r.method) && r.path.length === parts.length && r.path.every((p, i) => p.startsWith(":") || parts[i] === "*" || p === parts[i]));
};

describe("addresses the website calls", () => {
  it("all exist in the API with the same method", () => {
    expect(routes.length).toBeGreaterThan(80);
    expect(calls.length).toBeGreaterThan(60);
    expect(calls.filter((c) => !exists(c)).map((c) => `${c.method ?? "any"} ${c.path} (${c.file})`)).toEqual([]);
  });
});
