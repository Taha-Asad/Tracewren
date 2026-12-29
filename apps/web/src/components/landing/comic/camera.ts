export interface Box { x: number; y: number; w: number; h: number }
export interface Shot { x: number; y: number; s: number }

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (v: number) => v * v * (3 - 2 * v);
/** The share of each step the camera rests on a panel before it moves on. */
const REST = 0.5;

/** The shift and scale that put `box` in the middle of `view`, as large as it fits. */
export function frameShot(box: Box, view: Box, most = 1.3): Shot {
  const s = Math.min(view.w / box.w, view.h / box.h, most);
  return { s, x: view.x + (view.w - box.w * s) / 2 - box.x * s, y: view.y + (view.h - box.h * s) / 2 - box.y * s };
}

/** Where the camera is at step `t`: 0 is the first shot, 1 the second, with a rest at each. */
export function shotAt(shots: Shot[], t: number): Shot {
  const at = clamp(t, 0, shots.length - 1), i = Math.min(Math.floor(at), shots.length - 2);
  const k = ease(clamp((at - i - REST / 2) / (1 - REST)));
  const a = shots[i], b = shots[i + 1];
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, s: a.s + (b.s - a.s) * k };
}

/** How much of panel `i` is drawn at step `t`. It starts while the camera is still arriving. */
export const inkAt = (i: number, t: number) => clamp((t - i + 0.65) / 0.6);
/** How much of a panel is drawn when it simply scrolls past, from its top edge. */
export const inkInView = (top: number, viewHeight: number) => clamp((viewHeight * 0.92 - top) / (viewHeight * 0.6));
