import type { ReactNode } from "react";
import { Mark } from "./Icon";

const STEPS = [0, 1, 2, 3, 4, 5, 6];

/** The track under the bird. It moves one step to the left per hop, so the picture repeats without a jump. */
function Track({ done }: { done?: boolean }) {
  return (
    <span className="u-load-side" data-done={done || undefined}>
      <svg width="308" height="16" viewBox="0 0 308 16" focusable="false">
        <path d="M0 8H308" />
        {STEPS.map((i) => <circle key={i} cx={22 + i * 44} cy="8" r="5" />)}
      </svg>
    </span>
  );
}

/** A page or a panel is on its way: the wren hops along the trace, and the words say what is coming. */
export function Loading({ children }: { children: ReactNode }) {
  return (
    <div className="u-load" role="status">
      <span className="u-load-art" aria-hidden="true"><span className="u-load-bird"><Mark size={40} /></span><Track done /><Track /></span>
      <p>{children}</p>
    </div>
  );
}

/** The same message where there is only room for one line. */
export function LoadingLine({ children }: { children: ReactNode }) {
  return <p className="u-load-line" role="status"><span className="u-spin" aria-hidden="true" />{children}</p>;
}
