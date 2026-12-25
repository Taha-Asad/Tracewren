import { ViewTransition } from "react";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/Button";
import { ARTICLES, day, minutes, type Article } from "./articles";
import styles from "./blog.module.css";

/** The same picture on the card and in the article, so it grows from one into the other. */
const Picture = ({ article }: { article: Article }) => <ViewTransition name={`art-${article.slug}`} share="art-grow" default="none"><svg viewBox="0 0 480 250" aria-hidden="true" focusable="false">{article.art}</svg></ViewTransition>;
const Facts = ({ article }: { article: Article }) => <small><time dateTime={article.date}>{day(article.date)}</time>, {minutes(article)} min read</small>;

/** One large article and the rest beside it. The whole card is the link. */
export function ArticleCards({ level: Heading = "h3" }: { level?: "h2" | "h3" }) {
  return (
    <ul className={styles.cards}>
      {ARTICLES.map((a) => <li key={a.slug}><Picture article={a} /><div><Heading><Link href={`/blog/${a.slug}`}>{a.title}</Link></Heading><p>{a.summary}</p><Facts article={a} /></div></li>)}
    </ul>
  );
}

export function FromTheBlog() {
  return (
    <section className={`u-wrap ${styles.section}`}>
      <div className={styles.head}><h2>Read before you report.</h2><ButtonLink href="/blog" kind="plain" trail="arrow">Blog and research</ButtonLink></div>
      <ArticleCards />
    </section>
  );
}

export { Picture, Facts };
