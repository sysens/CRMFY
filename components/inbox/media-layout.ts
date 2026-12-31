/**
 * Suhbatdagi rasm va videolarning joylashuvi Telegram ilovalaridagi bilan bir xil:
 * albom eni 420 px, kataklar orasi 1 px, bitta rasm 420×400 ga sig'diriladi.
 */

export interface MediaSize {
  width: number
  height: number
}

export interface MediaTile extends MediaSize {
  x: number
  y: number
}

export interface MediaLayout extends MediaSize {
  tiles: MediaTile[]
}

const WIDTH = 420
const GAP = 1
const PHOTO_MAX_HEIGHT = 400
const PHOTO_MIN_SIDE = 200
const PHOTO_MIN_WIDTH = 120
const CAPTION_MIN_WIDTH = 320
/** Katakning odatdagi eng kichik eni; siqilganda yarmigacha, balandligi choragigacha tushadi */
const MIN_CELL = 100
const LEAD_SHARE = 0.66

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)
const isWide = (ratio: number) => ratio > 1.2
const isNarrow = (ratio: number) => ratio < 0.8

/** Juda kichik kataklar `least` gacha kattalashadi, qolganlari shunga mutanosib kichrayadi. */
function withLeast(lengths: number[], least: number): number[] {
  if (lengths.every((length) => length >= least)) return lengths
  const total = sum(lengths)
  const roomy = lengths.filter((length) => length > least)
  const scale = (total - least * (lengths.length - roomy.length)) / sum(roomy)
  const fitted = lengths.map((length) => (length > least ? Math.floor(length * scale) : least))
  fitted[fitted.indexOf(Math.max(...fitted))] += total - sum(fitted)
  return fitted
}

/** Bir qator (`axis: 'x'`) yoki bir ustun (`axis: 'y'`) katak */
function line(axis: 'x' | 'y', lengths: number[], offset: number, thickness: number): MediaTile[] {
  let start = 0
  return lengths.map((length) => {
    const tile =
      axis === 'x'
        ? { x: start, y: offset, width: length, height: thickness }
        : { x: offset, y: start, width: thickness, height: length }
    start += length + GAP
    return tile
  })
}

function layoutPair([first, second]: number[], average: number): MediaTile[] {
  const room = WIDTH - GAP
  if (isWide(first) && isWide(second) && average > 1.4 && second - first < 0.2) {
    const height = Math.round(Math.min(WIDTH / first, WIDTH / second, room / 2))
    return line('y', [height, height], 0, WIDTH)
  }

  const areAlike = [first, second].every(isWide) || [first, second].every((ratio) => !isWide(ratio) && !isNarrow(ratio))
  const secondWidth = areAlike
    ? room / 2
    : Math.min(
        Math.round(Math.max(0.4 * room, room / first / (1 / first + 1 / second))),
        room - MIN_CELL * 1.5
      )
  const firstWidth = room - secondWidth
  const height = Math.min(WIDTH, Math.round(Math.min(firstWidth / first, secondWidth / second)))
  return line('x', [firstWidth, secondWidth], 0, height)
}

/** Birinchi rasm tepada butun eniga, qolgan ikki-uchtasi uning ostida bir qatorda */
function layoutLeadOnTop([lead, ...rest]: number[]): MediaTile[] {
  const leadHeight = Math.round(Math.min(WIDTH / lead, (WIDTH - GAP) * LEAD_SHARE))
  const room = WIDTH - GAP * (rest.length - 1)
  let widths: number[]
  let height: number
  if (rest.length === 2) {
    widths = [room / 2, room / 2]
    height = Math.round(Math.min(...rest.map((ratio) => room / 2 / ratio)))
  } else {
    height = Math.round(room / sum(rest))
    const left = Math.max(MIN_CELL, Math.round(Math.min(room * 0.4, height * rest[0])))
    const right = Math.round(Math.max(MIN_CELL, room * 0.33, height * rest[2]))
    widths = withLeast([left, room - left - right, right], MIN_CELL / 2)
  }
  return [
    { x: 0, y: 0, width: WIDTH, height: leadHeight },
    ...line('x', widths, leadHeight + GAP, Math.min(WIDTH - leadHeight - GAP, height)),
  ]
}

/** Birinchi rasm chapda butun bo'yiga, qolgan ikki-uchtasi uning o'ngida ustma-ust */
function layoutLeadOnLeft([lead, ...rest]: number[]): MediaTile[] {
  const room = WIDTH - GAP
  const leadWidth = (share: number) => Math.max(MIN_CELL / 2, Math.round(Math.min(WIDTH * lead, room * share)))
  let left: number
  let right: number
  let heights: number[]
  if (rest.length === 2) {
    const bottom = Math.max(MIN_CELL / 4, Math.round(Math.min(room / 2, (rest[0] * room) / sum(rest))))
    heights = [room - bottom, bottom]
    right = Math.max(MIN_CELL, Math.round(Math.min(room / 2, bottom * rest[1], heights[0] * rest[0])))
    left = Math.min(leadWidth(1), room - right)
  } else {
    const inner = WIDTH - 2 * GAP
    const column = Math.round(inner / sum(rest.map((ratio) => 1 / ratio)))
    const [top, middle] = rest.map((ratio) => Math.round(column / ratio))
    heights = withLeast([top, middle, inner - top - middle], MIN_CELL / 4)
    left = leadWidth(0.6)
    right = Math.max(MIN_CELL, Math.min(room - left, column))
  }
  return [{ x: 0, y: 0, width: left, height: WIDTH }, ...line('y', heights, left + GAP, right)]
}

/** `count` ta rasmni `rows` qatorga bo'lishning barcha usullari */
function splitIntoRows(count: number, rows: number): number[][] {
  if (rows === 1) return count > 0 ? [[count]] : []
  return Array.from({ length: Math.max(0, count - rows + 1) }, (_, index) => index + 1).flatMap((first) =>
    splitIntoRows(count - first, rows - 1).map((others) => [first, ...others])
  )
}

/** Besh va undan ko'p yoki juda cho'zinchoq rasmlar: umumiy balandligi 560 px ga eng yaqin qatorlar tanlanadi */
function layoutRows(ratios: number[], average: number): MediaTile[] {
  const cropped = ratios.map((ratio) => (average > 1.1 ? clamp(ratio, 1, 2.75) : clamp(ratio, 0.6667, 1)))
  let best: { rows: number[][]; heights: number[]; penalty: number } | null = null

  for (const split of [2, 3, 4].flatMap((rows) => splitIntoRows(cropped.length, rows))) {
    const allowsFour = (row: number) => split.length === 3 && row === 1 && average < 0.85
    if (split.some((count, row) => count > (allowsFour(row) ? 4 : 3))) continue

    let start = 0
    const rows = split.map((count) => cropped.slice(start, (start += count)))
    const heights = rows.map((row) => (WIDTH - GAP * (row.length - 1)) / sum(row))
    const total = sum(heights) + GAP * (rows.length - 1)
    const penalty =
      Math.abs(total - (WIDTH * 4) / 3) *
      (Math.min(...heights) < MIN_CELL ? 1.5 : 1) *
      (split.some((count, row) => count > split[row + 1]) ? 1.5 : 1)
    if (!best || penalty < best.penalty) best = { rows, heights, penalty }
  }
  if (!best) return []

  const { rows, heights } = best
  let y = 0
  return rows.flatMap((row, index) => {
    const height = Math.round(heights[index])
    const widths = row.slice(0, -1).map((ratio) => Math.round(ratio * heights[index]))
    const tiles = line('x', [...widths, WIDTH - sum(widths) - GAP * widths.length], y, height)
    y += height + GAP
    return tiles
  })
}

/** Ikki va undan ko'p rasm yoki videodan iborat albom (Telegram'da ham, bizda ham ko'pi bilan 10 ta) */
export function layoutAlbum(sizes: MediaSize[]): MediaLayout {
  const ratios = sizes.map(({ width, height }) => width / height)
  // Telegram yig'indini noldan emas, birdan boshlaydi
  const average = (1 + sum(ratios)) / ratios.length
  const leadsFromTop = ratios.length === 3 ? !isNarrow(ratios[0]) : isWide(ratios[0])
  const tiles =
    ratios.length > 4 || ratios.some((ratio) => ratio > 2)
      ? layoutRows(ratios, average)
      : ratios.length === 2
        ? layoutPair(ratios, average)
        : leadsFromTop
          ? layoutLeadOnTop(ratios)
          : layoutLeadOnLeft(ratios)

  return {
    tiles,
    width: Math.max(...tiles.map((tile) => tile.x + tile.width)),
    height: Math.max(...tiles.map((tile) => tile.y + tile.height)),
  }
}

/** Bitta rasm yoki video. Quti rasmdan keng bo'lsa (`isFit: false`), rasm o'rtada turadi. */
export function layoutPhoto(size: MediaSize, hasCaption: boolean): MediaLayout & { isFit: boolean } {
  const shrink = Math.min(1, WIDTH / size.width, PHOTO_MAX_HEIGHT / size.height)
  let width = Math.floor(size.width * shrink)
  let height = Math.floor(size.height * shrink)
  if (width < PHOTO_MIN_SIDE && height < PHOTO_MIN_SIDE) {
    const grow = PHOTO_MIN_SIDE / Math.min(width, height)
    width = Math.min(WIDTH, Math.floor(width * grow))
    height = Math.min(PHOTO_MAX_HEIGHT, Math.floor(height * grow))
  }
  const boxWidth = Math.max(width, hasCaption ? CAPTION_MIN_WIDTH : PHOTO_MIN_WIDTH)
  return {
    width: boxWidth,
    height,
    isFit: boxWidth === width,
    tiles: [{ x: 0, y: 0, width: boxWidth, height }],
  }
}
