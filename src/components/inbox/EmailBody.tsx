/**
 * Adapted from DaystackOS / DEV-BOT (Apache License 2.0) — see /NOTICE.
 * Renders untrusted HTML email safely as native React elements (never dangerouslySetInnerHTML).
 */
import type { ReactNode } from 'react';
import { createElement, Fragment } from 'react';

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'HEAD',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'NOSCRIPT',
  'SVG',
  'MATH',
  'TEMPLATE',
  'TITLE',
  'META',
  'LINK',
]);

function safeUrl(raw: string | null, allowMailto: boolean): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
    if (allowMailto && url.protocol === 'mailto:') return url.href;
    return null;
  } catch {
    return null;
  }
}

function renderNode(node: Node, key: string): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (SKIP_TAGS.has(tag)) return null;

  const children: ReactNode[] = [];
  el.childNodes.forEach((child, idx) => {
    const rendered = renderNode(child, `${key}-${idx}`);
    if (rendered !== null && rendered !== undefined) children.push(rendered);
  });

  switch (tag) {
    case 'BR':
      return createElement('br', { key });
    case 'HR':
      return createElement('hr', { key, className: 'my-4 border-[var(--divider)]' });
    case 'A': {
      const href = safeUrl(el.getAttribute('href'), true);
      if (!href) return createElement(Fragment, { key }, children);
      return createElement(
        'a',
        {
          key,
          href,
          target: '_blank',
          rel: 'noopener noreferrer',
          className: 'underline underline-offset-2 break-words text-[var(--accent)] hover:opacity-80',
        },
        children
      );
    }
    case 'IMG': {
      const src = safeUrl(el.getAttribute('src'), false);
      if (!src) return null;
      return createElement('img', {
        key,
        src,
        alt: el.getAttribute('alt') ?? '',
        loading: 'lazy',
        referrerPolicy: 'no-referrer',
        className: 'my-2 max-h-[520px] max-w-full rounded-xl border border-[var(--divider)] object-contain',
      });
    }
    case 'P':
      return createElement('p', { key, className: 'my-2 leading-relaxed break-words' }, children);
    case 'H1':
      return createElement('h1', { key, className: 'mt-4 mb-2 text-lg font-semibold leading-snug' }, children);
    case 'H2':
      return createElement('h2', { key, className: 'mt-4 mb-2 text-base font-semibold leading-snug' }, children);
    case 'H3':
    case 'H4':
    case 'H5':
    case 'H6':
      return createElement('h3', { key, className: 'mt-3 mb-1.5 text-sm font-semibold' }, children);
    case 'UL':
      return createElement('ul', { key, className: 'my-2 list-disc space-y-1 pl-5' }, children);
    case 'OL':
      return createElement('ol', { key, className: 'my-2 list-decimal space-y-1 pl-5' }, children);
    case 'LI':
      return createElement('li', { key, className: 'break-words' }, children);
    case 'BLOCKQUOTE':
      return createElement(
        'blockquote',
        {
          key,
          className: 'my-3 border-l-2 border-[var(--divider)] pl-3 text-[var(--text-muted)] break-words',
        },
        children
      );
    case 'PRE':
      return createElement(
        'pre',
        {
          key,
          className:
            'my-2 overflow-x-auto whitespace-pre-wrap break-words rounded-xl bg-[var(--bg-fill)] p-3 font-mono text-xs',
        },
        children
      );
    case 'CODE':
      return createElement(
        'code',
        { key, className: 'rounded bg-[var(--bg-fill)] px-1 py-0.5 font-mono text-xs break-words' },
        children
      );
    case 'STRONG':
    case 'B':
      return createElement('strong', { key, className: 'font-semibold' }, children);
    case 'EM':
    case 'I':
      return createElement('em', { key, className: 'italic' }, children);
    case 'TABLE':
      return createElement(
        'div',
        { key, className: 'my-2 overflow-x-auto' },
        createElement('table', { className: 'w-full border-collapse text-sm' }, children)
      );
    case 'TR':
      return createElement('tr', { key, className: 'border-b border-[var(--divider)]' }, children);
    case 'TH':
      return createElement('th', { key, className: 'px-2 py-1.5 text-left font-semibold align-top' }, children);
    case 'TD':
      return createElement('td', { key, className: 'px-2 py-1.5 align-top break-words' }, children);
    case 'DIV':
    case 'SECTION':
    case 'ARTICLE':
    case 'HEADER':
    case 'FOOTER':
    case 'MAIN':
      return createElement('div', { key, className: 'break-words' }, children);
    default:
      return createElement(Fragment, { key }, children);
  }
}

export function EmailBody({
  bodyHtml,
  bodyText,
  snippet,
  preferHtml,
}: {
  bodyHtml: string | null;
  bodyText: string | null;
  snippet: string;
  preferHtml: boolean;
}) {
  if (!preferHtml || !bodyHtml?.trim() || typeof DOMParser === 'undefined') {
    return (
      <pre className="whitespace-pre-wrap break-words font-sans text-[14.5px] leading-relaxed text-[var(--text-primary)]">
        {bodyText?.trim() || snippet}
      </pre>
    );
  }

  const doc = new DOMParser().parseFromString(bodyHtml, 'text/html');
  const content: ReactNode[] = [];
  doc.body.childNodes.forEach((child, idx) => {
    const rendered = renderNode(child, `m-${idx}`);
    if (rendered !== null && rendered !== undefined) content.push(rendered);
  });

  if (content.length === 0) {
    return (
      <pre className="whitespace-pre-wrap break-words font-sans text-[14.5px] leading-relaxed text-[var(--text-primary)]">
        {bodyText?.trim() || snippet}
      </pre>
    );
  }

  return <div className="space-y-1 text-[14.5px] leading-relaxed text-[var(--text-primary)]">{content}</div>;
}
