import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import ShapeGrid from '@/components/react-bits/ShapeGrid'

const clearRect = vi.fn()
let frame: FrameRequestCallback | null
let onResize: () => void
let now: number

/** Kadrlarni berilgan oraliqda yurgizadi va animatsiya davom etayotganini qaytaradi */
function runFrames(count: number, intervalMs: number): boolean {
  for (let i = 0; i < count && frame; i++) {
    const callback = frame
    frame = null
    now += intervalMs
    callback(now)
  }
  return frame !== null
}

beforeEach(() => {
  frame = null
  now = 1000
  clearRect.mockClear()
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frame = callback
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', () => { frame = null })
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { onResize = callback }
    observe() {}
    disconnect() {}
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect,
    setTransform: vi.fn(),
    strokeRect: vi.fn(),
    fillRect: vi.fn(),
    createRadialGradient: () => ({ addColorStop: vi.fn() }),
  } as unknown as RenderingContext)
  render(<ShapeGrid />)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('brauzer kadrlarga ulgurmasa animatsiya to\'xtaydi, naqsh esa ekranda qoladi', () => {
  expect(runFrames(30, 120)).toBe(false)
  expect(clearRect.mock.calls.length).toBeLessThan(10)

  // O'lcham o'zgarganda kanvas tozalanadi: naqsh qayta chizilishi kerak
  const drawn = clearRect.mock.calls.length
  onResize()
  expect(clearRect).toHaveBeenCalledTimes(drawn + 1)
})

it('tez brauzerda animatsiya to\'xtamaydi', () => {
  expect(runFrames(200, 16)).toBe(true)
  // Sahifa yuklanishidagi qisqa qotish va boshqa varaqqa o'tib qaytish sekinlik hisoblanmaydi
  expect(runFrames(4, 200)).toBe(true)
  expect(runFrames(20, 16)).toBe(true)
  for (let i = 0; i < 15; i++) expect(runFrames(1, 60_000)).toBe(true)
  expect(runFrames(4, 200)).toBe(true)
})
