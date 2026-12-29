/** Which squares and which colour belong to a name. Always eight of the fifteen squares, so no picture is empty or solid. */
export function pattern(name: string): { cells: number[]; tone: number; next: (n: number) => number } {
  let h = 2166136261;
  const next = (n: number) => (h = Math.imul((h ^ n) ^ ((h ^ n) >>> 15), 2246822519) >>> 0);
  for (const c of name) next(c.codePointAt(0) ?? 0);
  const tone = next(1) % 4;
  return { tone, next, cells: Array.from({ length: 15 }, (_, i) => ({ i, at: next(i) })).sort((x, y) => x.at - y.at).slice(0, 8).map((c) => c.i) };
}

/** The squares of a name on a field of five by five, mirrored left to right. */
export const squares = (cells: number[]): Array<[number, number]> =>
  cells.flatMap((i) => { const y = Math.floor(i / 3), x = i % 3; return (x === 2 ? [x] : [x, 4 - x]).map((cx): [number, number] => [cx, y]); });

/** A small symmetric picture made from the name, so the same name always has the same one. */
export function Identicon({ name, className }: { name: string; className?: string }) {
  const { cells, tone } = pattern(name);
  return (
    <svg className={className} data-tone={tone} viewBox="0 0 5 5" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      {squares(cells).map(([x, y]) => <rect key={`${x} ${y}`} x={x} y={y} width="1" height="1" />)}
    </svg>
  );
}
