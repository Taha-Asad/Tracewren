/** Page 0 is the front cover. Leaf i carries page 2i on its front and page 2i + 1 on its back. */
export const lastPage = (total: number) => total - 1;
/** How many leaves lie on the left when page `at` is open. */
export const turnedAt = (at: number) => Math.ceil(at / 2);

/** The pages a reader can see: the open spread on wide screens, one page on phones. */
export function visiblePages(at: number, wide: boolean, total: number): number[] {
  if (!wide) return [at];
  const right = turnedAt(at) * 2;
  return [right - 1, right].filter((n) => n >= 0 && n < total);
}

/** The page to open next: a whole spread further on wide screens, one page on phones. */
export function stepFrom(at: number, by: 1 | -1, wide: boolean, total: number): number {
  const next = wide ? (turnedAt(at) + by) * 2 - 1 : at + by;
  return Math.min(lastPage(total), Math.max(0, next));
}
