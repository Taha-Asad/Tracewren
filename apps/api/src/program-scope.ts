/** FR-2.4: trimmed, de-duplicated, non-empty scope entries (at most 100). */
export function cleanScopeList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const clean = typeof item === 'string' ? item.trim() : '';
    if (clean && !out.includes(clean)) out.push(clean);
  }
  return out.slice(0, 100);
}
