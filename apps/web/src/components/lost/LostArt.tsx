import { At, Beetle, Jar, Line, Sound } from "@/components/landing/comic/ink";
import styles from "./lost.module.css";

/** Where the bug went: out of the jar, over the last 4 and away. styles.walker follows the same line. */
const WAY = "M450 134C450 52 520 30 590 58C650 82 690 82 764 70";

/** 404, with an open jar for the 0. */
export function LostArt() {
  return (
    <svg className={styles.art} viewBox="0 0 900 480" aria-hidden="true" focusable="false">
      <Sound x={150} y={440} size={400} anchor="middle">4</Sound>
      <Sound x={752} y={440} size={400} anchor="middle">4</Sound>
      <At x={450} y={262} s={1.2}><Jar open><Line dim d="M-50 104C-20 92 30 116 56 100M-30 122H34" /></Jar></At>
      <At x={334} y={84} r={-28} s={1.1}><Line solid d="M-90 -20H90V20H-90Z" /><Line d="M-66 -20V20M-42 -20V20M-18 -20V20M18 -20V20M42 -20V20M66 -20V20" /></At>
      <path className={styles.way} d={WAY} pathLength={1} />
      <g className={styles.walker}><g transform="rotate(90) scale(0.62)"><g className={styles.legs}><Beetle /></g></g></g>
    </svg>
  );
}
