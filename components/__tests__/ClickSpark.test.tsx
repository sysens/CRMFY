import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import ClickSpark from '@/components/ClickSpark'

const frames = new Map<number, FrameRequestCallback>()
let nextId = 0

function runFrame(timestamp: number): void {
  const pending = [...frames.values()]
  frames.clear()
  for (const callback of pending) callback(timestamp)
}

beforeEach(() => {
  frames.clear()
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++nextId, callback)
    return nextId
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  vi.spyOn(performance, 'now').mockReturnValue(1000)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it("uchqun bo'lmasa kadr so'ramaydi, bosilganda esa animatsiya tugaguncha ishlaydi", () => {
  const stroke = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke,
  } as unknown as RenderingContext)
  const { unmount } = render(<ClickSpark duration={400} sparkCount={8}><button>Bosish</button></ClickSpark>)

  runFrame(16)
  expect(frames.size).toBe(0)

  for (let i = 0; i < 2; i++) {
    fireEvent.click(screen.getByRole('button'))
    fireEvent.click(screen.getByRole('button'))
    expect(frames.size).toBe(1)
    runFrame(1100)
    expect(stroke).toHaveBeenCalledTimes(16 * (i + 1))
    expect(frames.size).toBe(1)
    runFrame(1400)
    expect(frames.size).toBe(0)
  }

  fireEvent.click(screen.getByRole('button'))
  unmount()
  expect(frames.size).toBe(0)
})
