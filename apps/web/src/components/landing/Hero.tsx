import { ReportLayers } from "@/components/art/ReportLayers";
import { ButtonLink } from "@/components/ui/Button";
import styles from "./landing.module.css";

const LAYERS = [
  ["What the researcher writes", "Readable on their device and yours"],
  ["Your team’s keys", "Made in your browsers, held by you"],
  ["What our servers hold", "Ciphertext, plus status and dates"],
];

export function Hero() {
  return (
    <section className={`u-wrap ${styles.hero}`}>
      <div className={styles.heroWords}>
        <h1 className="u-hero">Private bug bounty, with proof the fix worked.</h1>
        <p className="u-lead u-soft">
          Researchers report through a channel encrypted in their own browser. Only your defenders can open it, and nothing closes as fixed until the live change is tested again.
        </p>
        <div className="u-row">
          <ButtonLink href="/workspace/new" size="lg" trail="arrow">Start a private program</ButtonLink>
          <ButtonLink href="/programs" size="lg" kind="quiet">Report a vulnerability</ButtonLink>
        </div>
        <p className="u-sm u-soft">Reporting needs no account.</p>
      </div>
      <div className={styles.stage}>
        <ReportLayers className="art-assemble" width={620} />
        <ul>
          {LAYERS.map(([name, what]) => <li key={name}><strong>{name}</strong>{what}</li>)}
        </ul>
      </div>
    </section>
  );
}
