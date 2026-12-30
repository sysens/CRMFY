import { describe, expect, it } from "vitest"

import { nextRestartDelayMs } from "../lib/restart-delay"

describe("restart delay of a crashed local service", () => {
  it("doubles from one second and stops growing at one minute", () => {
    const delays: number[] = []
    for (let i = 0; i < 8; i += 1) delays.push(nextRestartDelayMs(delays.at(-1) ?? 0, 500))

    expect(delays).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000])
  })

  it("starts again from one second after a minute of normal work", () => {
    expect(nextRestartDelayMs(32_000, 60_000)).toBe(1_000)
  })
})
