import { expect, it } from 'vitest'

import { getLocationLabel, getMapTiles, parseLocation } from '../location'

const parse = (text: string, mediaUrl: string | null = null) => parseLocation({ text, mediaType: null, mediaUrl })

it('covers the whole picture with the point in the middle', () => {
  const tiles = getMapTiles({ lat: 41.311081, lng: 69.240562 }, 360, 200)

  // Toshkent, 16-masshtab: OpenStreetMap wiki'dagi formula bo'yicha 45372/24495-plitka
  expect(tiles.find(({ x, y }) => x <= 0 && x > -256 && y <= 0 && y > -256)?.url).toBe(
    'https://tile.openstreetmap.org/16/45372/24495.png'
  )
  expect(Math.min(...tiles.map(({ x }) => x))).toBeLessThanOrEqual(-180)
  expect(Math.max(...tiles.map(({ x }) => x + 256))).toBeGreaterThanOrEqual(180)
  expect(Math.min(...tiles.map(({ y }) => y))).toBeLessThanOrEqual(-100)
  expect(Math.max(...tiles.map(({ y }) => y + 256))).toBeGreaterThanOrEqual(100)
})

it.each([
  ['the edge of the map', { lat: 89, lng: 179.999 }],
  ['the other edge', { lat: -89, lng: -180 }],
])('asks only for tiles that exist at %s', (_case, point) => {
  for (const { url } of getMapTiles(point, 360, 200)) expect(url).toMatch(/\/16\/\d{1,5}\/\d{1,5}\.png$/)
})

it.each([
  ['Joylashuv: https://www.google.com/maps?q=41.3,69.2', '📍 Joylashuv'],
  ['Jonli joylashuv: https://www.google.com/maps?q=41.3,69.2#live=1&at=1', '📍 Jonli joylashuv'],
  ['Manzil https://maps.app.goo.gl/abc', null],
  ['Salom', null],
])('names %s in the chat list as %s', (text, label) => {
  expect(getLocationLabel(text)).toBe(label)
})

it('reads the place, the end and the last move of a live location', () => {
  expect(parse('Jonli joylashuv: https://www.google.com/maps?q=41.3,69.2#live=forever&at=20')).toMatchObject({
    point: { lat: 41.3, lng: 69.2 },
    live: { endsAt: null, movedAt: 20_000 },
  })
  expect(parse('https://www.google.com/maps?q=95,69.2')?.point).toBeNull()
  expect(parse('https://www.google.com/maps?q=41,69', '/a.jpg')).toBeNull()
})
