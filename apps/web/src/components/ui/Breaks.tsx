import { Fragment } from "react";

/** An address, a file name or a vector that may continue on the next line, but only after one of its own separators. */
export function Breaks({ text }: { text: string }) {
  return <>{text.split(/(?<=[./@_])(?=.)/).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>)}</>;
}
