/**
 * Telegram message entities ni CRM da ishlatiladigan markdown formatiga o'giradi.
 * FormattedMessageText komponenti **bold**, *italic*, __underline__, ~strikethrough~,
 * `code`, ```pre```, ||spoiler||, [text](url) va > quote ni qo'llab-quvvatlaydi.
 */
import { Api } from 'telegram'

type Wrap = { start: number; end: number; open: string; close: string }

const isQuote = (entity: Api.TypeMessageEntity) => entity instanceof Api.MessageEntityBlockquote

function getMarker(entity: Api.TypeMessageEntity): string | null {
  if (entity instanceof Api.MessageEntityBold) return '**'
  if (entity instanceof Api.MessageEntityItalic) return '*'
  if (entity instanceof Api.MessageEntityUnderline) return '__'
  if (entity instanceof Api.MessageEntityStrike) return '~'
  if (entity instanceof Api.MessageEntityCode) return '`'
  if (entity instanceof Api.MessageEntitySpoiler) return '||'
  return null
}

/** One wrap per line and without outer spaces: the component reads "**Narx:** 500", not "**Narx: **500". */
function toWraps(text: string, entity: Api.TypeMessageEntity): Wrap[] {
  const end = entity.offset + entity.length
  if (entity.offset < 0 || end > text.length) return []
  if (entity instanceof Api.MessageEntityPre) return [{ start: entity.offset, end, open: '```', close: '```' }]

  const linkEnd = entity instanceof Api.MessageEntityTextUrl && entity.url ? `](${entity.url})` : null
  const marker = getMarker(entity)
  const wraps: Wrap[] = []
  let lineStart = entity.offset

  for (const line of text.slice(entity.offset, end).split('\n')) {
    const content = line.trim()
    const start = lineStart + line.indexOf(content)
    const range = { start, end: start + content.length }

    if (isQuote(entity)) {
      wraps.push({ start: lineStart, end: lineStart + line.length, open: '> ', close: '' })
    } else if (content && linkEnd) {
      wraps.push({ ...range, open: '[', close: linkEnd })
    } else if (content && marker) {
      // Inside a word, or next to the same sign, the component shows the marks as text: better no formatting.
      const around = (text[range.start - 1] ?? '') + (text[range.end] ?? '')
      if (!/[\p{L}\p{N}]/u.test(around) && !(around + content).includes(marker[0])) {
        wraps.push({ ...range, open: marker, close: marker })
      }
    }
    lineStart += line.length + 1
  }
  return wraps
}

export function formatTelegramEntitiesToMarkdown(
  text: string,
  entities: Api.TypeMessageEntity[] | undefined
): string {
  if (!text) return text
  if (!entities?.length) return text

  // Outer wraps first; "> " must stay at the start of its line, before the other marks.
  const wraps = [...entities.filter(isQuote), ...entities.filter((entity) => !isQuote(entity))]
    .flatMap((entity) => toWraps(text, entity))
    .sort((a, b) => a.start - b.start || b.end - a.end)

  const open: Wrap[] = []
  let result = ''
  let position = 0
  const writeUntil = (end: number) => {
    result += text.slice(position, end)
    position = end
  }
  const closeUntil = (limit: number) => {
    for (let last = open.at(-1); last && last.end <= limit; last = open.at(-1)) {
      writeUntil(last.end)
      result += last.close
      open.pop()
    }
  }

  for (const wrap of wraps) {
    closeUntil(wrap.start)
    writeUntil(wrap.start)
    result += wrap.open
    // shortcut: formats that only overlap are cut at the outer one's end, split them if users notice
    open.push({ ...wrap, end: Math.min(wrap.end, open.at(-1)?.end ?? wrap.end) })
  }
  closeUntil(text.length)
  writeUntil(text.length)

  return result
}
