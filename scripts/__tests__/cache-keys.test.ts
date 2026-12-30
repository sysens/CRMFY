import { describe, expect, it } from "vitest"

import { isCacheKey } from "../lib/cache-keys"

describe("clear-cache key selection", () => {
  it.each(["pipelines:ws-1", "qc:contacts:ws-1:list", "ct:deals:ws-1", "workspace:settings:v1:ws-1", "analytics:funnel:1"])(
    "clears %s",
    (key) => expect(isCacheKey(key)).toBe(true)
  )

  it.each([
    "queue:outbound-messages",
    "dlq:outbound-messages",
    "session:abc",
    "refresh:abc",
    "user_sessions:user-1",
    "user_refresh:user-1",
    "lock:outbound-message:1",
    "ratelimit:login:account:1",
    "scheduler:trash-purge:last-run",
    "whatsapp:socket-owner:1",
  ])("keeps %s", (key) => expect(isCacheKey(key)).toBe(false))
})
