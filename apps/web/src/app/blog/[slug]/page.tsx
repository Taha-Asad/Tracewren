import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { articleOf, ARTICLES, SOURCES } from "@/components/blog/articles";
import { Facts, Picture } from "@/components/blog/Cards";
import styles from "@/components/blog/blog.module.css";
import { Sources } from "@/components/blog/Sources";
import { SitePage } from "@/components/site/SitePage";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const article = articleOf((await params).slug);
  return article ? { title: article.title, description: article.summary } : { title: "Page not found" };
}

export default async function Page({ params }: Props) {
  const article = articleOf((await params).slug);
  if (!article) notFound();
  const next = ARTICLES[(ARTICLES.indexOf(article) + 1) % ARTICLES.length];
  return (
    <SitePage>
      <article className={styles.article}>
        <header>
          <ButtonLink href="/blog" kind="plain" icon="back">All articles</ButtonLink>
          <h1>{article.title}</h1>
          <p className="u-lead u-soft">{article.summary}</p>
          <Facts article={article} />
          <Picture article={article} />
        </header>
        <div className={styles.body}>
          {article.body.map((b) => typeof b === "string" ? <p key={b}>{b}</p> : "h" in b ? <h2 key={b.h}>{b.h}</h2> : <ul key={b.list[0]}>{b.list.map((l) => <li key={l}>{l}</li>)}</ul>)}
        </div>
        <section className={styles.after}><h2>Read further</h2><Sources items={article.sources.map((s) => SOURCES[s])} /></section>
        <Link href={`/blog/${next.slug}`} className={styles.next}><span><small>Next</small>{next.title}</span><Icon name="arrow" /></Link>
      </article>
    </SitePage>
  );
}
