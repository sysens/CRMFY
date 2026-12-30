import { expect, it, vi } from "vitest"

import { logger } from "@/lib/server/logger"

it("keeps session ids and the bot token of a failed Telegram request out of the log", () => {
  const token = `1234567890:${"a".repeat(35)}`
  const lines: string[] = []
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => lines.push(String(chunk)) > 0)
  const stream = logger as unknown as Record<symbol, { write: (line: string) => void }>
  const target = Object.getOwnPropertySymbols(logger).find((symbol) => symbol.description === "pino.stream")!
  vi.spyOn(stream[target], "write").mockImplementation((line) => void lines.push(line))

  logger.error(
    {
      err: Object.assign(new Error("unreachable"), { path: `https://api.telegram.org/bot${token}/sendMessage` }),
      sessionId: "session-value",
    },
    "telegram fetch error"
  )
  vi.restoreAllMocks()

  const log = lines.join("")
  expect(log).toContain("unreachable")
  expect(log).toContain("api.telegram.org")
  expect(log).not.toContain(token)
  expect(log).not.toContain("session-value")
})
