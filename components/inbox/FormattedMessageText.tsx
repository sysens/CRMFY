'use client';

import React from 'react';
import { cn } from '@/lib/utils';

const MARKDOWN_LINK_REGEX = /\[([^\]]+)\]\(([^)]+)\)/g;
const URL_REGEX = /(?:https?:\/\/|t\.me\/)[^\s\])]+/gi;
// ```kod``` va "> iqtibos" qatorlari: ular alohida blok, qolgan matn orasidan ajratib olinadi.
const BLOCK_REGEX = /(```[\s\S]+?```\n?|(?:^> .*(?:\n|$))+)/gm;
const SPOILER_REGEX = /\|\|([^|]+)\|\|/g;

// Belgi so'z ichida bo'lsa bu formatlash emas: "@ali_valiyev_99", "5*10*20", "~100 yoki ~200" o'zgarmasin.
function wrappedBy(marker: string, char: string, content = `[^${char}]+`): RegExp {
  return new RegExp(
    `(?<![\\p{L}\\p{N}${char}])${marker}(?!\\s)(${content})(?<!\\s)${marker}(?![\\p{L}\\p{N}${char}])`,
    'gu'
  );
}

// _x_ ataylab yo'q: Telegram xizmati uni yubormaydi, "_nodira_" kabi username esa buziladi.
const INLINE_CODE_REGEX = wrappedBy('`', '`');
const BOLD_REGEX = wrappedBy('\\*\\*', '*', '(?:[^*]|\\*[^*]+\\*)+');
const UNDERLINE_REGEX = wrappedBy('__', '_');
const ITALIC_REGEX = wrappedBy('\\*', '*', '(?:[^*]|\\*\\*[^*]+\\*\\*)+');
const STRIKETHROUGH_REGEX = wrappedBy('~', '~');

interface Segment {
  type: 'text' | 'link' | 'bold' | 'italic' | 'underline' | 'strikethrough' | 'code' | 'pre' | 'spoiler' | 'quote';
  content: string;
  url?: string;
}

function parseSegments(text: string, withLinks: boolean): Segment[] {
  const segments: Segment[] = [];
  let position = 0;

  const patterns: { regex: RegExp; type: Segment['type']; url?: boolean }[] = [
    { regex: INLINE_CODE_REGEX, type: 'code' },
    { regex: BOLD_REGEX, type: 'bold' },
    { regex: UNDERLINE_REGEX, type: 'underline' },
    { regex: SPOILER_REGEX, type: 'spoiler' },
    { regex: ITALIC_REGEX, type: 'italic' },
    { regex: STRIKETHROUGH_REGEX, type: 'strikethrough' },
  ];

  function findNextMatch(str: string, from: number): { type: Segment['type']; index: number; length: number; content: string; url?: string } | null {
    let best: { type: Segment['type']; index: number; length: number; content: string; url?: string } | null = null;

    // [text](url) – markdown link (tekshirish URL dan oldin)
    const mdLinkRe = new RegExp(MARKDOWN_LINK_REGEX.source, MARKDOWN_LINK_REGEX.flags);
    mdLinkRe.lastIndex = from;
    const mdLinkMatch = withLinks ? mdLinkRe.exec(str) : null;
    if (mdLinkMatch) {
      best = {
        type: 'link',
        index: mdLinkMatch.index,
        length: mdLinkMatch[0].length,
        content: mdLinkMatch[1] ?? mdLinkMatch[0],
        url: mdLinkMatch[2],
      };
    }

    for (const { regex, type, url } of patterns) {
      const re = new RegExp(regex.source, regex.flags);
      re.lastIndex = from;
      const m = re.exec(str);
      if (m && m.index !== undefined && (best === null || m.index < best.index)) {
        best = { type, index: m.index, length: m[0].length, content: m[1] ?? m[0], url: url ? m[0] : undefined };
      }
    }

    const urlRe = new RegExp(URL_REGEX.source, URL_REGEX.flags);
    urlRe.lastIndex = from;
    const urlMatch = withLinks ? urlRe.exec(str) : null;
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

  while (position < text.length) {
    const match = findNextMatch(text, position);
    if (!match) {
      segments.push({ type: 'text', content: text.slice(position) });
      break;
    }
    if (match.index > position) {
      segments.push({ type: 'text', content: text.slice(position, match.index) });
    }
    segments.push({
      type: match.type,
      content: match.content,
      url: match.url,
    });
    position = match.index + match.length;
  }

  return segments;
}

function segmentToNode(
  segment: Segment,
  key: number,
  className?: string,
  linkClassName?: string,
  withLinks = true
): React.ReactNode {
  // Formatlar ichma-ich keladi: **qalin *kursiv***. Havola ichida yana havola bo'lmaydi.
  const nested = () =>
    parseSegments(segment.content, withLinks && segment.type !== 'link').map((child, index) =>
      segmentToNode(child, index, className, linkClassName, withLinks && segment.type !== 'link')
    );

  switch (segment.type) {
    case 'text':
      return <span key={key}>{segment.content}</span>;
    case 'link': {
      const href = segment.url?.startsWith('http') || segment.url?.startsWith('mailto:') ? segment.url : `https://${segment.url ?? ''}`;
      return (
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={cn('break-all underline underline-offset-2', linkClassName, className)}
        >
          {nested()}
        </a>
      );
    }
    case 'bold':
      return <strong key={key} className={cn('font-bold', className)}>{nested()}</strong>;
    case 'italic':
      return <em key={key} className={cn('italic', className)}>{nested()}</em>;
    case 'underline':
      return <u key={key} className={cn('underline', className)}>{nested()}</u>;
    case 'strikethrough':
      return <s key={key} className={cn('line-through', className)}>{nested()}</s>;
    case 'code':
      return (
        <code
          key={key}
          className={cn('px-1 py-0.5 rounded bg-neutral-200/80 dark:bg-neutral-800/80 font-mono text-[0.9em]', className)}
        >
          {segment.content}
        </code>
      );
    case 'pre':
      return (
        <pre
          key={key}
          className={cn('block p-2 rounded bg-neutral-200/80 dark:bg-neutral-800/80 font-mono text-[0.85em] overflow-x-auto whitespace-pre-wrap my-1', className)}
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
          {nested()}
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
  const inline = (content: string) =>
    parseSegments(content, true).map((segment, index) => segmentToNode(segment, index, className, linkClassName));

  // split() guruhli regex bilan: juft o'rinlarda oddiy matn, toq o'rinlarda bloklar turadi.
  const nodes = text.split(BLOCK_REGEX).map((part, index) => {
    if (index % 2 === 0) return <React.Fragment key={index}>{inline(part)}</React.Fragment>;
    if (part.startsWith('```')) {
      const content = part.replace(/^```\n?|\n?```\n?$/g, '');
      return segmentToNode({ type: 'pre', content }, index, className);
    }
    return (
      <blockquote
        key={index}
        className={cn('border-l-2 border-neutral-500/50 pl-2 my-0.5 text-neutral-500 dark:text-neutral-400', className)}
      >
        {inline(part.replace(/\n$/, '').replace(/^> /gm, ''))}
      </blockquote>
    );
  });

  return <span className={cn('whitespace-pre-wrap wrap-break-word', className)}>{nodes}</span>;
}
