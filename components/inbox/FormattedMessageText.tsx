'use client';

import React, { useMemo } from 'react';
import { cn } from '@/lib/utils';

const MARKDOWN_LINK_REGEX = /\[([^\]]+)\]\(([^)]+)\)/g;
const URL_REGEX = /(?:https?:\/\/|t\.me\/)[^\s\]\)]+/gi;
const CODE_BLOCK_REGEX = /```([\s\S]*?)```/g;
const INLINE_CODE_REGEX = /`([^`]+)`/g;
const BOLD_REGEX = /\*\*([^*]+)\*\*/g;
const UNDERLINE_REGEX = /__([^_]+)__/g;
const SPOILER_REGEX = /\|\|([^|]+)\|\|/g;
const ITALIC_ASTERISK_REGEX = /\*([^*]+)\*/g;
const ITALIC_UNDERSCORE_REGEX = /_([^_]+)_/g;
const STRIKETHROUGH_REGEX = /~([^~]+)~/g;

interface Segment {
  type: 'text' | 'link' | 'bold' | 'italic' | 'underline' | 'strikethrough' | 'code' | 'pre' | 'spoiler' | 'quote';
  content: string;
  url?: string;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseSegments(text: string): Segment[] {
  const segments: Segment[] = [];
  let remaining = text;

  const patterns: { regex: RegExp; type: Segment['type']; url?: boolean }[] = [
    { regex: CODE_BLOCK_REGEX, type: 'pre' },
    { regex: INLINE_CODE_REGEX, type: 'code' },
    { regex: BOLD_REGEX, type: 'bold' },
    { regex: UNDERLINE_REGEX, type: 'underline' },
    { regex: SPOILER_REGEX, type: 'spoiler' },
    { regex: ITALIC_ASTERISK_REGEX, type: 'italic' },
    { regex: ITALIC_UNDERSCORE_REGEX, type: 'italic' },
    { regex: STRIKETHROUGH_REGEX, type: 'strikethrough' },
  ];

  function findNextMatch(str: string): { type: Segment['type']; index: number; length: number; content: string; url?: string } | null {
    let best: { type: Segment['type']; index: number; length: number; content: string; url?: string } | null = null;

    // [text](url) – markdown link (tekshirish URL dan oldin)
    const mdLinkRe = new RegExp(MARKDOWN_LINK_REGEX.source, MARKDOWN_LINK_REGEX.flags);
    const mdLinkMatch = mdLinkRe.exec(str);
    if (mdLinkMatch && mdLinkMatch[0]) {
      const idx = str.indexOf(mdLinkMatch[0]);
      const bestIndex = best != null ? (best as { index: number }).index : -1;
      if (idx >= 0 && (best === null || idx < bestIndex)) {
        best = {
          type: 'link',
          index: idx,
          length: mdLinkMatch[0].length,
          content: mdLinkMatch[1] ?? mdLinkMatch[0],
          url: mdLinkMatch[2],
        };
      }
    }

    for (const { regex, type, url } of patterns) {
      const re = new RegExp(regex.source, regex.flags);
      const m = re.exec(str);
      if (m && m.index !== undefined && (best === null || m.index < best.index)) {
        best = { type, index: m.index, length: m[0].length, content: m[1] ?? m[0], url: url ? m[0] : undefined };
      }
    }

    const urlRe = new RegExp(URL_REGEX.source, URL_REGEX.flags);
    let urlMatch = urlRe.exec(str);
    if (urlMatch && (best === null || urlMatch.index < best.index)) {
      best = {
        type: 'link',
        index: urlMatch.index,
        length: urlMatch[0].length,
        content: urlMatch[0],
        url: urlMatch[0],
      };
    }

    return best;
  }

  while (remaining.length > 0) {
    const match = findNextMatch(remaining);
    if (!match) {
      segments.push({ type: 'text', content: remaining });
      break;
    }
    if (match.index > 0) {
      segments.push({ type: 'text', content: remaining.slice(0, match.index) });
    }
    segments.push({
      type: match.type,
      content: match.content,
      url: match.url,
    });
    remaining = remaining.slice(match.index + match.length);
  }

  return segments;
}

function segmentToNode(
  segment: Segment,
  key: number,
  className?: string,
  linkClassName?: string
): React.ReactNode {
  switch (segment.type) {
    case 'text':
      return <span key={key}>{segment.content}</span>;
    case 'link':
      const href = segment.url?.startsWith('http') || segment.url?.startsWith('mailto:') ? segment.url : `https://${segment.url ?? ''}`;
      return (
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={cn('break-all underline underline-offset-2', linkClassName, className)}
        >
          {segment.content}
        </a>
      );
    case 'bold':
      return <strong key={key} className={cn('font-bold', className)}>{segment.content}</strong>;
    case 'italic':
      return <em key={key} className={cn('italic', className)}>{segment.content}</em>;
    case 'underline':
      return <u key={key} className={cn('underline', className)}>{segment.content}</u>;
    case 'strikethrough':
      return <s key={key} className={cn('line-through', className)}>{segment.content}</s>;
    case 'code':
      return (
        <code
          key={key}
          className={cn('px-1 py-0.5 rounded bg-muted/80 font-mono text-[0.9em]', className)}
        >
          {segment.content}
        </code>
      );
    case 'pre':
      return (
        <pre
          key={key}
          className={cn('block p-2 rounded bg-muted/80 font-mono text-[0.85em] overflow-x-auto whitespace-pre-wrap my-1', className)}
        >
          <code>{segment.content}</code>
        </pre>
      );
    case 'spoiler':
      return (
        <span
          key={key}
          className={cn('bg-current rounded px-0.5 cursor-pointer [transition:filter_.15s] hover:bg-transparent', className)}
          style={{ filter: 'contrast(0) brightness(1.5)' }}
          title="Spoiler"
        >
          {segment.content}
        </span>
      );
    default:
      return <span key={key}>{segment.content}</span>;
  }
}

export function FormattedMessageText({
  text,
  className,
  linkClassName,
}: {
  text: string;
  className?: string;
  linkClassName?: string;
}) {
  const nodes = useMemo(() => {
    const lines = text.split(/\n/);
    const result: React.ReactNode[] = [];
    lines.forEach((line, lineIdx) => {
      const isQuote = line.startsWith('> ');
      const content = isQuote ? line.slice(2) : line;
      const segments = parseSegments(content);
      const lineNodes = segments.map((seg, i) =>
        segmentToNode(seg, lineIdx * 1000 + i, className, linkClassName)
      );
      if (isQuote) {
        result.push(
          <blockquote
            key={lineIdx}
            className={cn('border-l-2 border-muted-foreground/50 pl-2 my-0.5 text-muted-foreground', className)}
          >
            {lineNodes}
          </blockquote>
        );
      } else {
        result.push(<React.Fragment key={lineIdx}>{lineNodes}</React.Fragment>);
      }
      if (lineIdx < lines.length - 1) {
        result.push(<br key={`br-${lineIdx}`} />);
      }
    });
    return result;
  }, [text, className]);

  return <span className={cn('whitespace-pre-wrap wrap-break-word', className)}>{nodes}</span>;
}
