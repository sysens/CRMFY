import { describe, expect, it } from "vitest"

import {
  shouldDropClientSentryEvent,
  type SentryErrorEventLike,
} from "@/lib/shared/sentry-event-filter"

function createExceptionEvent(value: string, filename: string): SentryErrorEventLike {
  return {
    exception: {
      values: [
        {
          value,
          stacktrace: {
            frames: [{ filename }],
          },
        },
      ],
    },
  }
}

describe("shouldDropClientSentryEvent", () => {
  it("drops known browser extension connection errors", () => {
    const event = createExceptionEvent(
      "Could not establish connection. Receiving end does not exist.",
      "chrome-extension://abc/content.js"
    )

    expect(shouldDropClientSentryEvent(event)).toBe(true)
  })

  it("drops the injected allowed error only when it comes from injected script frames", () => {
    const event = createExceptionEvent(
      "Cannot read properties of undefined (reading 'allowed')",
      "app:///script.js"
    )

    expect(shouldDropClientSentryEvent(event)).toBe(true)
  })

  it("keeps app chunk allowed errors visible", () => {
    const event = createExceptionEvent(
      "Cannot read properties of undefined (reading 'allowed')",
      "app:///_next/static/chunks/app.js"
    )

    expect(shouldDropClientSentryEvent(event)).toBe(false)
  })
})
