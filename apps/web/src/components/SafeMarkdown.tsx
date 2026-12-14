import type { ReactNode } from 'react';
import { parseBidirectionalLinks } from '@omnipdf/shared';

export interface SafeMarkdownProps {
  markdown: string;
  onNavigatePdf?: (documentId: string, page: number) => void;
  className?: string;
}

export function isSafeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }

  let cleaned = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code > 0x1f && code !== 0x7f) {
      cleaned += trimmed[i] ?? '';
    }
  }

  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

const INLINE_TOKEN_RE =
  /(\[\[[^[\]\r\n]+\]\]|\[[^[\]\r\n]+\]\((?:[^()\r\n]|\([^()\r\n]*\))+\)|`[^`\r\n]+`|\*\*[^*\r\n]+\*\*|\*[^*\r\n]+\*)/g;

function renderInline(
  text: string,
  onNavigatePdf?: (documentId: string, page: number) => void,
  keyPrefix = 'inl',
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let tokenIdx = 0;

  INLINE_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = INLINE_TOKEN_RE.exec(text)) !== null) {
    const fullMatch = match[0];
    const start = match.index;

    if (start > lastIndex) {
      nodes.push(text.slice(lastIndex, start));
    }

    const key = `${keyPrefix}-${tokenIdx}`;
    tokenIdx += 1;

    if (fullMatch.startsWith('[[') && fullMatch.endsWith(']]')) {
      const parsed = parseBidirectionalLinks(fullMatch);
      const link = parsed[0];
      if (link) {
        const targetPage = link.page ?? 1;
        const label = link.label ?? `${link.documentId} · p.${targetPage}`;
        nodes.push(
          <button
            key={key}
            type="button"
            data-testid="pdf-bidirectional-link"
            data-doc-id={link.documentId}
            data-page={targetPage}
            onClick={() => onNavigatePdf?.(link.documentId, targetPage)}
            className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-indigo-400/40 bg-indigo-500/20 px-1.5 py-0.5 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/35"
          >
            <span>PDF</span>
            <span>{label}</span>
          </button>,
        );
      } else {
        nodes.push(fullMatch);
      }
    } else if (fullMatch.startsWith('[')) {
      const sepIdx = fullMatch.indexOf('](');
      const label = sepIdx > 1 ? fullMatch.slice(1, sepIdx) : fullMatch;
      const rawHref = sepIdx > 1 ? fullMatch.slice(sepIdx + 2, -1) : '';
      const safeUrl = isSafeHttpUrl(rawHref);
      if (safeUrl) {
        nodes.push(
          <a
            key={key}
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-400 underline decoration-sky-400/50 underline-offset-2 hover:text-sky-300"
          >
            {label}
          </a>,
        );
      } else {
        nodes.push(
          <span
            key={key}
            data-testid="blocked-unsafe-link"
            title="Enlace bloqueado por política de seguridad"
            className="rounded bg-rose-500/15 px-1 text-rose-300 line-through"
          >
            {label}
          </span>,
        );
      }
    } else if (fullMatch.startsWith('`') && fullMatch.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-amber-200"
        >
          {fullMatch.slice(1, -1)}
        </code>,
      );
    } else if (fullMatch.startsWith('**') && fullMatch.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-white">
          {fullMatch.slice(2, -2)}
        </strong>,
      );
    } else if (fullMatch.startsWith('*') && fullMatch.endsWith('*')) {
      nodes.push(
        <em key={key} className="italic text-slate-200">
          {fullMatch.slice(1, -1)}
        </em>,
      );
    } else {
      nodes.push(fullMatch);
    }

    lastIndex = start + fullMatch.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export function SafeMarkdown({ markdown, onNavigatePdf, className = '' }: SafeMarkdownProps) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];

  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (trimmed.length === 0) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      if (i < lines.length) {
        i += 1; // closing fence
      }
      blocks.push(
        <pre
          key={`b-${blockKey}`}
          className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-200"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      blockKey += 1;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`b-${blockKey}`} className="my-3 border-slate-800" />);
      blockKey += 1;
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]?.length ?? 1;
      const content = headingMatch[2] ?? '';
      const rendered = renderInline(content, onNavigatePdf, `h-${blockKey}`);
      if (level === 1) {
        blocks.push(
          <h2 key={`b-${blockKey}`} className="text-lg font-bold text-white">
            {rendered}
          </h2>,
        );
      } else if (level === 2) {
        blocks.push(
          <h3 key={`b-${blockKey}`} className="text-base font-semibold text-white">
            {rendered}
          </h3>,
        );
      } else if (level === 3) {
        blocks.push(
          <h4 key={`b-${blockKey}`} className="text-sm font-semibold text-slate-100">
            {rendered}
          </h4>,
        );
      } else {
        blocks.push(
          <h5 key={`b-${blockKey}`} className="text-xs font-semibold uppercase text-slate-300">
            {rendered}
          </h5>,
        );
      }
      blockKey += 1;
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('> ')) {
        quoteLines.push((lines[i] ?? '').trim().slice(2));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`b-${blockKey}`}
          className="border-l-2 border-indigo-400/60 pl-3 text-sm italic text-slate-300"
        >
          {renderInline(quoteLines.join(' '), onNavigatePdf, `q-${blockKey}`)}
        </blockquote>,
      );
      blockKey += 1;
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`b-${blockKey}`} className="list-disc space-y-1 pl-5 text-sm text-slate-200">
          {items.map((item, idx) => (
            <li key={`li-${blockKey}-${idx}`}>
              {renderInline(item, onNavigatePdf, `ul-${blockKey}-${idx}`)}
            </li>
          ))}
        </ul>,
      );
      blockKey += 1;
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`b-${blockKey}`} className="list-decimal space-y-1 pl-5 text-sm text-slate-200">
          {items.map((item, idx) => (
            <li key={`ol-${blockKey}-${idx}`}>
              {renderInline(item, onNavigatePdf, `ol-${blockKey}-${idx}`)}
            </li>
          ))}
        </ol>,
      );
      blockKey += 1;
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const curr = (lines[i] ?? '').trim();
      if (
        curr.length === 0 ||
        curr.startsWith('```') ||
        /^(#{1,4})\s+/.test(curr) ||
        curr.startsWith('> ') ||
        /^[-*]\s+/.test(curr) ||
        /^\d+\.\s+/.test(curr) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(curr)
      ) {
        break;
      }
      paraLines.push(curr);
      i += 1;
    }

    blocks.push(
      <p key={`b-${blockKey}`} className="text-sm leading-relaxed text-slate-200 break-words">
        {renderInline(paraLines.join(' '), onNavigatePdf, `p-${blockKey}`)}
      </p>,
    );
    blockKey += 1;
  }

  return <div className={`space-y-2.5 ${className}`}>{blocks}</div>;
}

// Safely renders FTS5 snippets that may contain <mark>...</mark> or [...] markers using pure React nodes.
export function SafeSearchSnippet({ snippet }: { snippet: string }) {
  const parts: ReactNode[] = [];
  const markRe = /(?:<mark>([\s\S]*?)<\/mark>|\[([^[\]]+)\])/gi;
  let lastIndex = 0;
  let idx = 0;
  let match: RegExpExecArray | null;

  while ((match = markRe.exec(snippet)) !== null) {
    if (match.index > lastIndex) {
      parts.push(snippet.slice(lastIndex, match.index));
    }
    parts.push(
      <mark key={`m-${idx}`} className="rounded bg-amber-400/30 px-0.5 text-amber-100">
        {match[1] ?? match[2] ?? ''}
      </mark>,
    );
    idx += 1;
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < snippet.length) {
    parts.push(snippet.slice(lastIndex));
  }

  return <span className="text-xs text-slate-400">{parts}</span>;
}
