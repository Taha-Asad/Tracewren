import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { BRAND } from "@/lib/brand";
import styles from "./landing.module.css";

const TITLE = "Workspace export crosses the authorization boundary";
const CIPHER = "tOaT0lu3ioop9h8ONukwaZ0xNRWagL8sXRTuQaRE3ISQJmPOlL6ZAWw3gpzlEvDTYgOSs";

/** One report in the three places it is ever in. Readable at both ends, sealed in the middle. */
function ReportPath() {
  return (
    <figure className={styles.path}>
      <ol>
        <li>
          <h2>Researcher’s browser</h2>
          <p className={styles.slip}><span>{TITLE}</span><small><Icon name="lock" size={16} />Encrypted here, before anything is sent</small></p>
        </li>
        <li data-sealed="">
          <h2>{BRAND}</h2>
          <p className={styles.slip}><span className="u-mono" aria-hidden="true">{CIPHER}</span><span className="u-sr">Unreadable encrypted text</span><small><Icon name="archive" size={16} />Stored sealed. We have no key for it</small></p>
        </li>
        <li>
          <h2>Your team’s browser</h2>
          <p className={styles.slip}><span>{TITLE}</span><small><Icon name="key" size={16} />Opened with a key only your team holds</small></p>
        </li>
      </ol>
      <figcaption>An example report on its way to the team that can fix it.</figcaption>
    </figure>
  );
}

export function Hero() {
  return (
    <section className={`u-wrap ${styles.hero}`}>
      <div className={styles.heroWords}>
        <h1 className="u-hero">Private vulnerability reports, followed until the fix is proven.</h1>
        <p className="u-lead u-soft">
          Researchers report through a channel encrypted in their own browser. Only your defenders can open it, and nothing closes as fixed until the live change has been tested again.
        </p>
        <div className="u-row">
          <ButtonLink href="/workspace/new" size="lg">Start a private program</ButtonLink>
          <ButtonLink href="/programs" size="lg" kind="quiet">Report a vulnerability</ButtonLink>
        </div>
        <ul className={styles.facts}>
          <li>Reporting needs no account.</li>
          <li>OpenPGP keys are made in the browser and stay with their owners.</li>
          <li>Every step is written to a history that anyone on the team can check.</li>
        </ul>
      </div>
      <ReportPath />
    </section>
  );
}
