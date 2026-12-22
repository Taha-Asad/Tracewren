import React from 'react';
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { markdownToSafeHast, sanitizeMarkdownUrl, SAFE_MARKDOWN_SCHEMA } from './markdown-pipeline';
import { OWASP_XSS_CORPUS } from './owasp-xss-corpus';
import { SafeMarkdown } from '../components/SafeMarkdown';

const ALLOWED = new Set((SAFE_MARKDOWN_SCHEMA.tagNames ?? []).map((t) => t.toUpperCase()).concat(['DIV']));

function assertInert(container: HTMLElement, vector: string) {
  for (const el of Array.from(container.querySelectorAll('*'))) {
    expect(ALLOWED.has(el.tagName), `tag <${el.tagName}> from ${vector}`).toBe(true);
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      expect(name.startsWith('on'), `attribute ${name} from ${vector}`).toBe(false);
      expect(name, `attribute ${name} from ${vector}`).not.toBe('style');
      expect(['src', 'srcdoc', 'action', 'formaction', 'data', 'xlink:href'].includes(name), `${name} from ${vector}`).toBe(false);
    }
  }
  for (const a of Array.from(container.querySelectorAll('a'))) {
    const href = a.getAttribute('href');
    if (href !== null) expect(/^(https?:\/\/|mailto:)/i.test(href), `href ${href} from ${vector}`).toBe(true);
  }
}

describe('FR-8.1 unified / remark-parse / rehype-sanitize pipeline', () => {
  it('uses a corpus of exactly 100 distinct vectors', () => {
    expect(OWASP_XSS_CORPUS).toHaveLength(100);
    expect(new Set(OWASP_XSS_CORPUS).size).toBe(100);
  });

  it.each(OWASP_XSS_CORPUS.map((v, i) => [i + 1, v]))('neutralizes vector %i', (_i, vector) => {
    const { container, unmount } = render(<SafeMarkdown content={vector as string} />);
    assertInert(container, vector as string);
    // Tags that survive only as escaped text are inert; no real element of these kinds may exist.
    expect(container.innerHTML).not.toMatch(/<(script|iframe|svg|object|embed|img|style|meta|base|form|math|frame)[\s>/]/i);
    unmount();
  });

  it('neutralizes the whole corpus concatenated into one document', () => {
    const { container } = render(<SafeMarkdown content={OWASP_XSS_CORPUS.join('\n\n')} />);
    assertInert(container, 'combined corpus');
  });

  it('accepts only absolute http(s) and mailto URLs', () => {
    expect(sanitizeMarkdownUrl('https://owasp.org/advisory')).toBe('https://owasp.org/advisory');
    expect(sanitizeMarkdownUrl('mailto:security@example.com')).toBe('mailto:security@example.com');
    for (const bad of [
      'javascript:alert(1)', '  \n\tJaVaScRiPt:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'vbscript:x',
      'blob:https://example.com/1', 'file:///etc/passwd', '//evil.example', '/relative', '#anchor', '', 42, null,
    ]) {
      expect(sanitizeMarkdownUrl(bad), String(bad)).toBeNull();
    }
  });

  it('renders legitimate Markdown: headings, emphasis, code, lists, quotes and safe links', () => {
    const md = [
      '# SQL Injection PoC',
      '',
      'Found **critical** *auth* bypass in `POST /api/login`.',
      '',
      '> Confirmed on staging.',
      '',
      '1. Send payload',
      '2. Observe token leak',
      '',
      '```http',
      'POST /api/login HTTP/1.1',
      '```',
      '',
      'Reference: [OWASP](https://owasp.org)',
    ].join('\n');
    const { container } = render(<SafeMarkdown content={md} />);
    expect(container.querySelector('h2')?.textContent).toBe('SQL Injection PoC');
    expect(container.querySelector('strong')?.textContent).toBe('critical');
    expect(container.querySelector('em')?.textContent).toBe('auth');
    expect(container.querySelector('blockquote')?.textContent).toContain('Confirmed on staging.');
    expect(container.querySelectorAll('ol li')).toHaveLength(2);
    expect(container.querySelector('pre code')?.textContent).toBe('POST /api/login HTTP/1.1\n');
    const link = container.querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://owasp.org/');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer nofollow');
  });

  it('keeps raw HTML out of the AST entirely and drops links with unsafe targets', () => {
    const tree = JSON.stringify(markdownToSafeHast('<b onclick="x()">raw</b> text [x](javascript:alert(1))'));
    expect(tree).not.toContain('"tagName":"b"'); // raw HTML tags are dropped, their text stays as plain text
    expect(tree).not.toContain('onclick');
    expect(tree).not.toContain('javascript');
    expect(tree).toContain('raw');
  });

  it('tolerates non-string input', () => {
    const { container } = render(<SafeMarkdown content={undefined as unknown as string} />);
    expect(container.textContent).toBe('');
  });
});
