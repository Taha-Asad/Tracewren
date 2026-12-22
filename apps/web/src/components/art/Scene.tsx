import type { ReactNode } from "react";
import "./art.css";

export interface SceneProps {
  /** Rendered width in px; height follows. It never exceeds its container. */
  width?: number;
  className?: string;
  /** Give a description only when the picture says something the text beside it does not. */
  label?: string;
}

interface FrameProps extends SceneProps {
  viewBox: string;
  children: ReactNode;
}

export function Scene({ viewBox, width, className = "", label, children }: FrameProps) {
  const [, , w, h] = viewBox.split(" ").map(Number);
  const shown = width ?? w;
  return (
    <svg
      className={`art ${className}`.trim()}
      viewBox={viewBox}
      width={shown}
      height={Math.round((shown * h) / w)}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {children}
    </svg>
  );
}
