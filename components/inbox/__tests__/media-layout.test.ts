import { describe, expect, it } from 'vitest'

import { layoutAlbum, layoutPhoto } from '../media-layout'

const size = ([width, height]: number[]) => ({ width, height })
const album = (...sizes: number[][]) => layoutAlbum(sizes.map(size))
const boxes = (...sizes: number[][]) => album(...sizes).tiles.map(({ x, y, width, height }) => [x, y, width, height])

describe('layoutAlbum', () => {
  // Telegram Web'da shu o'lchamdagi rasmlar bilan yuborilgan albomlardan o'lchab olingan
  it('matches the albums measured in Telegram', () => {
    expect(album([865, 696], [800, 399])).toMatchObject({ width: 420, height: 548 })
    expect(boxes([865, 696], [800, 399])).toEqual([
      [0, 0, 420, 338],
      [0, 339, 420, 209],
    ])

    expect(album([800, 593], [319, 198], [800, 527])).toMatchObject({ width: 420, height: 408 })
    expect(boxes([800, 593], [319, 198], [800, 527])).toEqual([
      [0, 0, 420, 277],
      [0, 278, 209.5, 130],
      [210.5, 278, 209.5, 130],
    ])

    expect(album([800, 527], [800, 535], [800, 414], [800, 410])).toMatchObject({ width: 420, height: 356 })
    expect(boxes([800, 527], [800, 535], [800, 414], [800, 410])).toEqual([
      [0, 0, 420, 277],
      [0, 278, 117, 78],
      [118, 278, 149, 78],
      [268, 278, 152, 78],
    ])
  })

  it('puts a tall first picture on the left and the others beside it', () => {
    for (const rest of [2, 3]) {
      const [lead, ...others] = album([600, 1280], ...Array(rest).fill([1000, 1000])).tiles
      expect(lead).toMatchObject({ x: 0, y: 0, height: 420 })
      expect(others.every((tile) => tile.x === lead.width + 1)).toBe(true)
      expect(others.at(-1)!.y + others.at(-1)!.height).toBe(420)
    }
  })

  it.each([2, 3, 4, 5, 6, 7, 8, 9, 10])('shows all %i pictures without overlaps', (count) => {
    const shapes = [[1280, 960], [720, 1280], [1000, 1000], [1280, 500], [300, 900]]
    for (let shift = 0; shift < shapes.length; shift++) {
      const { tiles, width, height } = album(...Array.from({ length: count }, (_, i) => shapes[(i * 2 + shift) % shapes.length]))
      expect(tiles).toHaveLength(count)
      for (const tile of tiles) {
        expect(tile.width).toBeGreaterThanOrEqual(50)
        expect(tile.height).toBeGreaterThanOrEqual(25)
        expect(tile.x + tile.width).toBeLessThanOrEqual(width)
        expect(tile.y + tile.height).toBeLessThanOrEqual(height)
      }
      tiles.forEach((a, i) =>
        tiles.slice(i + 1).forEach((b) => {
          const apart = a.x + a.width < b.x || b.x + b.width < a.x || a.y + a.height < b.y || b.y + b.height < a.y
          expect(apart).toBe(true)
        })
      )
    }
  })
})

describe('layoutPhoto', () => {
  it.each([
    ['a wide picture fills the width', [1280, 960], false, 420, 315, true],
    ['a tall one stops at 400', [960, 1280], false, 300, 400, true],
    ['a small one is not stretched', [300, 250], false, 300, 250, true],
    ['a tiny one gets a side of 200', [100, 100], false, 200, 200, true],
    ['a very narrow one gets a box', [100, 1280], false, 120, 400, false],
    ['a caption needs room', [600, 1280], true, 320, 400, false],
  ])('%s', (_, source, hasCaption, width, height, isFit) => {
    expect(layoutPhoto(size(source), hasCaption)).toMatchObject({ width, height, isFit })
  })
})
