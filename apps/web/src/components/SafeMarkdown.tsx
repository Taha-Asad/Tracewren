'use client';

import React, { useMemo } from 'react';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import { markdownToSafeHast, type TextOutline } from '../lib/markdown-pipeline';
import styles from './SafeMarkdown.module.css';

/** External links open in a new tab without referrer or opener access. */
function SafeLink(props: React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a href={props.href} target="_blank" rel="noopener noreferrer nofollow">{props.children}</a>;
}

/** Long lines scroll inside the block, so it has to be reachable by keyboard. */
function CodeBlock({ children }: React.HTMLAttributes<HTMLPreElement>) {
  return <pre tabIndex={0}>{children}</pre>;
}

/** The page already has its title, so a heading in somebody's text starts one level below it. */
const headings = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`h${n}`, `h${n + 1}`])) as Record<'h1' | 'h2' | 'h3' | 'h4' | 'h5', 'h2' | 'h3' | 'h4' | 'h5' | 'h6'>;

/**
 * Renders decrypted Markdown through the FR-8.1 pipeline (unified / remark-parse / rehype-sanitize).
 * No raw HTML is ever passed to the DOM: output is built from the sanitized AST as React elements.
 */
export function SafeMarkdown({ content, tree, className }: { content?: string; /** Already cleaned by the same pipeline, with ids for a contents list. */ tree?: TextOutline['tree']; className?: string }) {
  const rendered = useMemo(
    () => toJsxRuntime(tree ?? markdownToSafeHast(content ?? ''), { Fragment, jsx, jsxs, components: { ...headings, a: SafeLink, pre: CodeBlock } }),
    [content, tree],
  );
  return (
    <div className={className ? `${styles.root} ${className}` : styles.root} data-testid="safe-markdown">
      {rendered}
    </div>
  );
}
