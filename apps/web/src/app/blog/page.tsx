import { SOURCES } from "@/components/blog/articles";
import { ArticleCards } from "@/components/blog/Cards";
import styles from "@/components/blog/blog.module.css";
import { Sources } from "@/components/blog/Sources";
import { SitePage } from "@/components/site/SitePage";

export const metadata = { title: "Blog and research", description: "Short articles about reporting, scoring and fixing security problems, and the public documents they rest on." };

export default function Page() {
  return (
    <SitePage>
      <div className={styles.top}><h1>Blog and research.</h1><p className="u-lead u-soft">Short pieces about finding, scoring and fixing security problems.</p></div>
      <ArticleCards level="h2" />
      <section className={styles.reading}>
        <h2>Worth reading next.</h2>
        <p className="u-lead u-soft">Public documents by other people, on the same subjects.</p>
        <Sources items={Object.values(SOURCES)} />
      </section>
    </SitePage>
  );
}
