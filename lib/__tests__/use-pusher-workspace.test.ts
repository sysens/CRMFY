// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, renderHook } from "@testing-library/react"

const bindings = vi.hoisted(() => new Map<string, (data: unknown) => void>())

vi.mock("pusher-js", () => ({
  default: class {
    connection = { bind: vi.fn() }
    subscribe(channelName: string) {
      return {
        bind: (event: string, handler: (data: unknown) => void) => bindings.set(`${channelName}|${event}`, handler),
        unbind: vi.fn(),
      }
    }
    channel() {
      return null
    }
    unsubscribe() {}
  },
}))

import { usePusher } from "@/lib/client/use-pusher"

describe("usePusher workspace filter", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_PUSHER_KEY", "key")
    vi.stubEnv("NEXT_PUBLIC_PUSHER_CLUSTER", "eu")
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
    bindings.clear()
  })

  it("drops user-channel events that belong to another workspace of the user", () => {
    const onMessage = vi.fn()
    renderHook(() => usePusher({ workspaceId: "ws-2", userId: "user-1", onMessage }))
    const emit = bindings.get("private-user-user-1|message.received")!
    const event = (workspaceId: string) => ({
      conversationId: `conv-${workspaceId}`,
      __rt: { traceId: `rt-${workspaceId}`, workspaceId, emittedAt: Date.now() },
    })

    emit(event("ws-1"))
    expect(onMessage).not.toHaveBeenCalled()

    emit(event("ws-2"))
    expect(onMessage).toHaveBeenCalledTimes(1)
    expect(onMessage).toHaveBeenCalledWith(expect.objectContaining({ conversationId: "conv-ws-2" }))
  })
})
