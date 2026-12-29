import Link from "next/link";
import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { LostArt } from "@/components/lost/LostArt";
import styles from "@/components/lost/lost.module.css";
import { PageTurn } from "@/components/site/PageTurn";
import site from "@/components/site/site.module.css";
import { ButtonLink } from "@/components/ui/Button";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <PageTurn>
      <div className={`u-public ${site.page}`} id="top">
        <Navbar />
        <main id="content" className={styles.lost}>
          <div className={`u-wrap ${styles.inner}`}>
            <LostArt />
            <div className={styles.words}>
              <h1>This page got away.</h1>
              <p>There is nothing at this address. It may have moved, or the link was cut short. If it came from an email about a report, copy the whole address, including the part after #.</p>
              <div className="u-row"><ButtonLink href="/" size="lg">Go to the start</ButtonLink><ButtonLink href="/report/restore" size="lg" kind="quiet">Get back to a report</ButtonLink></div>
              <ul className={styles.more} aria-label="Other places to look"><li><Link href="/programs">Open programs</Link></li><li><Link href="/guide">Field guide</Link></li><li><Link href="/blog">Blog</Link></li></ul>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    </PageTurn>
  );
}
