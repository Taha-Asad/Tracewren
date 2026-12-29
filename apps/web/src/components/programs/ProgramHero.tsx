import Link from "next/link";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import type { PublicProgram } from "@/lib/public-programs";
import type { Membership } from "@/components/workspace/types";
import { canEditPrograms, teamHref } from "@/lib/own-team";
import { CopyButton } from "./CopyButton";
import { Identicon, pattern, squares } from "./Identicon";
import styles from "./page.module.css";

const COLS = 17, ROWS = 10, LEFT = 9, TOP = 3;

/** The ground of a program without a banner: a board of small lights. The program's own picture is lit in the middle of it; the dim ones are only ground. */
function Board({ name }: { name: string }) {
  const { cells, next } = pattern(name);
  const lit = new Map(squares(cells).map(([x, y], i) => [`${x + LEFT} ${y + TOP}`, i]));
  return (
    <svg className={styles.board} viewBox={`0 0 ${COLS * 10} ${ROWS * 10}`} preserveAspectRatio="xMaxYMid slice" aria-hidden="true" focusable="false">
      {Array.from({ length: COLS * ROWS }, (_, n) => {
        const x = n % COLS, y = Math.floor(n / COLS), on = lit.get(`${x} ${y}`), dim = next(n) % 4;
        return <rect key={n} x={x * 10 + 0.75} y={y * 10 + 0.75} width="8.5" height="8.5" rx="1.4" data-lit={on === undefined ? undefined : ""} data-dim={on === undefined ? dim : undefined} style={on === undefined ? undefined : { animationDelay: `${on * 35}ms` }} />;
      })}
    </svg>
  );
}

/** The top of a program's page: whose it is, whether that is proven, and the way to report, or for its own team the way to change it. */
export function ProgramHero({ program, report, team }: { program: PublicProgram; /** Where to report, unless the program is paused. */ report?: string; /** Set when the visitor belongs to the organization behind it. */ team?: Membership | null }) {
  const org = program.organization;
  const proven = Boolean(org?.domainVerified && org.domain);
  const domain = team
    ? proven ? `You have proven that ${org?.domain} is yours.` : "You have not proven a domain yet, so researchers are told to check who they are writing to."
    : proven ? `They have proven that ${org?.domain} is theirs.` : "They have not proven a domain yet, so check who you are writing to.";
  return (
    <div className={styles.hero} data-banner={program.banner ? "" : undefined}>
      {program.banner
        // eslint-disable-next-line @next/next/no-img-element -- already made to size by the browser that uploaded it, and private ones need the visitor's session
        ? <img className={styles.banner} src={program.banner} alt="" fetchPriority="high" />
        : <Board name={program.name} />}
      <div className={`u-wrap ${styles.heroIn}`}>
        <nav className={styles.crumbs} aria-label="Breadcrumb"><Link href="/programs"><Icon name="back" size={18} />Programs</Link></nav>
        <div className={styles.title}>
          {!program.banner && <Identicon name={program.name} className={styles.mark} />}
          <h1 data-long={program.name.length > 32 ? "" : undefined}>{program.name}</h1>
        </div>
        <p className={styles.owner}>
          <Icon name={proven ? "check" : "info"} size={22} weight={2} />
          <span>{org?.name && org.name !== program.name ? `Run by ${org.name}. ` : ""}{domain}</span>
        </p>
        <div className={`u-row ${styles.acts}`}>
          {report && <ButtonLink href={report} size="lg" icon="lock">Report a problem</ButtonLink>}
          {team
            ? <ButtonLink href={teamHref(team, "programs")} size="lg" icon="settings">{canEditPrograms(team) ? "Manage program" : "Open in workspace"}</ButtonLink>
            : <ButtonLink href="/learn" size="lg" kind="quiet">How reporting works</ButtonLink>}
          {program.visibility === "PUBLIC" && <CopyButton size="lg" icon="link" what="page link" text={() => window.location.href.split("#")[0]}>Copy link</CopyButton>}
        </div>
      </div>
    </div>
  );
}
