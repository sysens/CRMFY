/**
 * Telegram message entities ni CRM da ishlatiladigan markdown formatiga o'giradi.
 * FormattedMessageText komponenti **bold**, *italic*, __underline__, ~strikethrough~,
 * `code`, ```pre```, ||spoiler||, [text](url) va > quote ni qo'llab-quvvatlaydi.
 */
import { Api } from 'telegram'

type InsertOp = { pos: number; str: string }
type ReplaceOp = { start: number; end: number; replacement: string }

function getOpenClose(entity: Api.TypeMessageEntity): { open: string; close: string } | null {
  if (entity instanceof Api.MessageEntityBold) return { open: '**', close: '**' }
  if (entity instanceof Api.MessageEntityItalic) return { open: '*', close: '*' }
  if (entity instanceof Api.MessageEntityUnderline) return { open: '__', close: '__' }
  if (entity instanceof Api.MessageEntityStrike) return { open: '~', close: '~' }
  if (entity instanceof Api.MessageEntityCode) return { open: '`', close: '`' }
  if (entity instanceof Api.MessageEntitySpoiler) return { open: '||', close: '||' }
  if (entity instanceof Api.MessageEntityPre) return { open: '```', close: '```' }
  return null
}

export function formatTelegramEntitiesToMarkdown(
  text: string,
  entities: Api.TypeMessageEntity[] | undefined
): string {
  if (!text) return text
  if (!entities?.length) return text

  const inserts: InsertOp[] = []
  const replacements: ReplaceOp[] = []

  for (const entity of entities) {
    const offset = entity.offset ?? 0
    const length = entity.length ?? 0
    const end = offset + length
    if (offset < 0 || end > text.length) continue

    if (entity instanceof Api.MessageEntityTextUrl && entity.url) {
      const segment = text.slice(offset, end)
      replacements.push({
        start: offset,
        end,
        replacement: `[${segment}](${entity.url})`,
      })
      continue
    }

    if (entity instanceof Api.MessageEntityBlockquote) {
      const segment = text.slice(offset, end)
      const quoted = segment.split('\n').map((line) => '> ' + line).join('\n')
      replacements.push({ start: offset, end, replacement: quoted })
      continue
    }

    const wrap = getOpenClose(entity)
    if (wrap) {
      inserts.push({ pos: offset, str: wrap.open })
      inserts.push({ pos: end, str: wrap.close })
    }
  }

  // Avval replace'lar (oxiridan boshiga)
  replacements.sort((a, b) => b.start - a.start)
  let result = text
  const deltas: { afterEnd: number; delta: number }[] = []
  for (const r of replacements) {
    deltas.push({ afterEnd: r.end, delta: r.replacement.length - (r.end - r.start) })
    result = result.slice(0, r.start) + r.replacement + result.slice(r.end)
  }
  deltas.sort((a, b) => a.afterEnd - b.afterEnd)

  function adjustPos(pos: number): number {
    let p = pos
    for (const { afterEnd, delta } of deltas) {
      if (afterEnd <= pos) p += delta
    }
    return p
  }

  // Keyin insert'lar (o'zgartirilgan pozitsiyalar bo'yicha, oxiridan boshiga)
  const adjustedInserts = inserts
    .filter((op) => {
      const insideReplacement = replacements.some((r) => op.pos >= r.start && op.pos <= r.end)
      return !insideReplacement
    })
    .map((op) => ({ pos: adjustPos(op.pos), str: op.str }))
  adjustedInserts.sort((a, b) => b.pos - a.pos)
  for (const { pos, str } of adjustedInserts) {
    result = result.slice(0, pos) + str + result.slice(pos)
  }

  return result
}
