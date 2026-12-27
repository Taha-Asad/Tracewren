/**
 * FR-8.1: decrypted Class B / Class C Markdown is parsed to an AST and sanitized with
 * unified -> remark-parse -> remark-rehype -> rehype-sanitize before any of it reaches the DOM.
 *
 * Defence in depth, in order:
 *  1. remark-rehype runs without allowDangerousHtml, so every raw HTML node in the Markdown is
 *     dropped rather than converted (no <script>, <iframe>, <svg>, <object>, inline style, on*).
 *  2. rehype-sanitize applies a strict allowlist: a small set of text tags, and only `href` on links.
 *     Images are not allowed at all (no tracking pixels, no data: or javascript: sources).
 *  3. A final pass removes any link whose href is not an absolute http(s): or mailto: URL, which also
 *     rejects protocol-relative (//host) and relative links that rehype-sanitize would otherwise keep.
 */
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import rehypeSanitize, { type Options as SanitizeSchema } from 'rehype-sanitize';
import type { Element, ElementContent, Root, RootContent } from 'hast';

const ALLOWED_TAGS = [
  'p', 'br', 'hr', 'strong', 'em', 'del', 'code', 'pre', 'blockquote',
  'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'a',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
];

export const SAFE_MARKDOWN_SCHEMA: SanitizeSchema = {
  strip: ['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template', 'noscript'],
  tagNames: ALLOWED_TAGS,
  attributes: { a: ['href'] },
  protocols: { href: ['http', 'https', 'mailto'] },
  clobberPrefix: 'md-',
  allowComments: false,
  allowDoctypes: false,
};

const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** Accepts only absolute http(s)/mailto URLs; returns the normalized URL or null. */
export function sanitizeMarkdownUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F\s]+/g, '');
  if (!cleaned || cleaned.startsWith('//')) return null;
  try {
    const parsed = new URL(cleaned);
    return SAFE_PROTOCOLS.has(parsed.protocol.toLowerCase()) ? parsed.toString() : null;
  } catch {
    return null; // relative or malformed
  }
}

function guardLinks(nodes: Array<RootContent | ElementContent>): void {
  for (const node of nodes) {
    if (node.type !== 'element') continue;
    const el = node as Element;
    if (el.tagName === 'a') {
      const href = sanitizeMarkdownUrl(el.properties?.href);
      el.properties = href ? { href } : {};
    }
    guardLinks(el.children);
  }
}

const processor = unified()
  .use(remarkParse)
  .use(remarkRehype, { allowDangerousHtml: false })
  .use(rehypeSanitize, SAFE_MARKDOWN_SCHEMA);

/** Parses and sanitizes Markdown into a hast tree that is safe to render. */
export function markdownToSafeHast(markdown: string): Root {
  const input = typeof markdown === 'string' ? markdown : '';
  const tree = processor.runSync(processor.parse(input)) as Root;
  guardLinks(tree.children);
  return tree;
}

const wordsOf = (node: ElementContent | RootContent): string => (node.type === 'text' ? node.value : 'children' in node ? node.children.map((c) => wordsOf(c as ElementContent)).join('') : '');

export interface TextOutline { tree: Root; parts: Array<{ id: string; label: string }> }

/**
 * A whole published document with a contents list. The ids are counted here and never taken from the text.
 * A first heading that only repeats the page title is left out, and the headings then start at the top level.
 */
export function outlineMarkdown(markdown: string, title: string): TextOutline {
  const tree = markdownToSafeHast(markdown);
  const level = (n: RootContent) => (n.type === 'element' && /^h[1-6]$/.test(n.tagName) ? Number(n.tagName[1]) : 0);
  const first = tree.children.find((n) => n.type === 'element');
  if (first && level(first) === 1 && wordsOf(first).trim().toLowerCase() === title.toLowerCase()) tree.children.splice(tree.children.indexOf(first), 1);
  const heads = tree.children.filter((n): n is Element => level(n) > 0);
  const top = Math.min(...heads.map(level));
  const parts: TextOutline['parts'] = [];
  for (const h of heads) {
    const own = level(h);
    h.tagName = `h${own - top + 1}`;
    if (own === top) { h.properties = { id: `part-${parts.length + 1}` }; parts.push({ id: `part-${parts.length + 1}`, label: wordsOf(h).trim() }); }
  }
  return { tree, parts: parts.filter((p) => p.label) };
}
