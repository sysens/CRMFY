import { describe, expect, it } from "vitest"

import type { Conversation } from "@/lib/types/inbox"
import { mergeRefreshedFirstPage } from "../use-inbox-conversations"

function conversation(id: string, lastMessageAt: string | null): Conversation {
  return {
    id,
    externalChatId: id,
    unreadCount: 0,
    lastMessageAt,
    contact: null,
    deal: null,
    channel: null,
    lastMessage: null,
  } as unknown as Conversation
}

describe("mergeRefreshedFirstPage", () => {
  const existing = [
    conversation("a", "2026-10-02T10:05:00.000Z"),
    conversation("archived", "2026-10-02T10:04:00.000Z"),
    conversation("b", "2026-10-02T10:03:00.000Z"),
    conversation("older-page", "2026-10-02T09:00:00.000Z"),
  ]

  it("drops conversations that disappeared from inside the refreshed first-page window", () => {
    const refreshed = [conversation("a", "2026-10-02T10:05:00.000Z"), conversation("b", "2026-10-02T10:03:00.000Z")]

    const merged = mergeRefreshedFirstPage(existing, refreshed, true)

    expect(merged.map((item) => item.id)).toEqual(["a", "b", "older-page"])
  })

  it("keeps rows newer than the refreshed page (arrived via realtime after the fetch)", () => {
    const withRealtime = [conversation("realtime", "2026-10-02T10:10:00.000Z"), ...existing]
    const refreshed = [conversation("a", "2026-10-02T10:05:00.000Z"), conversation("b", "2026-10-02T10:03:00.000Z")]

    const merged = mergeRefreshedFirstPage(withRealtime, refreshed, true)

    expect(merged.map((item) => item.id)).toEqual(["a", "b", "realtime", "older-page"])
  })

  it("keeps the known online status when the background refresh does not ask for it", () => {
    const online = { ...conversation("a", "2026-10-02T10:05:00.000Z"), contactStatus: { online: true } } as unknown as Conversation

    const [merged] = mergeRefreshedFirstPage([online], [conversation("a", "2026-10-02T10:06:00.000Z")], false)

    expect(merged.contactStatus).toEqual({ online: true })
    expect(merged.lastMessageAt).toBe("2026-10-02T10:06:00.000Z")
  })

  it("drops everything missing when the refreshed page is the complete result", () => {
    const refreshed = [conversation("a", "2026-10-02T10:05:00.000Z")]

    const merged = mergeRefreshedFirstPage(existing, refreshed, false)

    expect(merged.map((item) => item.id)).toEqual(["a"])
  })
})
