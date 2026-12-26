import type { CSSProperties, ReactNode } from "react";
import { severityOf, type SeverityName } from "@/components/ui/Bits";
import { Track, type TrackState } from "@/components/ui/Track";
import styles from "./folder.module.css";

const LEVEL: Record<SeverityName, number> = { Critical: 4, High: 3, Medium: 2, Low: 1, Unscored: 0 };

export interface CaseFolderProps {
  /** The report's number, written on the folder's ear. */
  id: string;
  program?: string | null;
  title: ReactNode;
  /** What is written on the cover: where, what kind, from whom, when. Empty values are left out. */
  facts: Array<[string, ReactNode]>;
  score: number | null;
  /** The score is so far only the researcher's own opinion. */
  suggested?: boolean;
  /** Where the report stands, in words. */
  standing: string;
  /** Beside it: the next deadline. */
  aside?: ReactNode;
  track: TrackState;
  notes: Array<string | null | undefined>;
  /** Dividers along the bottom edge. The open one joins the page below. */
  dividers?: ReactNode;
}

/** The cover of one report, the same for the team and for the researcher: a navy folder that everything about the report lies in. */
export function CaseFolder({ id, program, title, facts, score, suggested, standing, aside, track, notes, dividers }: CaseFolderProps) {
  const level = severityOf(score);
  const scored = level !== "Unscored" && score !== null;
  return (
    <header className={styles.folder}>
      <p className={styles.ear}><span className="u-mono">{id}</span>{program && <span>{program}</span>}</p>
      <div className={`on-deep ${styles.cover}`} data-dividers={dividers ? "" : undefined}>
        <div className={styles.top}>
          <h1>{title}</h1>
          <div className={styles.score} data-level={level}>
            <p>{scored ? <b>{score.toFixed(1)}</b> : null}<span>{scored ? level : "Not scored yet"}{scored && suggested && <small>Suggested</small>}</span></p>
            <span className={styles.steps} aria-hidden="true">{[1, 2, 3, 4].map((n) => <i key={n} data-on={n <= LEVEL[level] ? "" : undefined} style={{ "--n": n } as CSSProperties} />)}</span>
          </div>
        </div>
        <dl className={styles.facts}>{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <div className={styles.path}>
          <div className={styles.standing}><strong>{standing}</strong>{aside}</div>
          <Track {...track} notes={notes} />
        </div>
        {dividers}
      </div>
    </header>
  );
}
