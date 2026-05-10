import { describe, expect, it } from "vitest"

import {
  participantAvatarUrlFromConversation,
} from "@/lib/server/zernio-inbox-persistence"
import type { ZernioInboxConversation } from "@/lib/server/zernio-inbox-client"

describe("zernio inbox avatar extraction", () => {
  it("reads the documented participantPicture field from list conversations", () => {
    const conversation = {
      id: "conv-1",
      platform: "facebook",
      accountId: "account-1",
      participantPicture: "https://scontent.fist1-2.fna.fbcdn.net/avatar.jpg",
    } satisfies ZernioInboxConversation

    expect(participantAvatarUrlFromConversation(conversation)).toBe(
      "https://scontent.fist1-2.fna.fbcdn.net/avatar.jpg"
    )
  })

  it("returns null when participantPicture is absent", () => {
    const conversation = {
      id: "conv-2",
      platform: "instagram",
      accountId: "account-1",
    } satisfies ZernioInboxConversation

    expect(participantAvatarUrlFromConversation(conversation)).toBeNull()
  })
})
