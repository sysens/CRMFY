import { describe, expect, it } from "vitest"

import {
  participantAvatarUrlFromConversation,
  participantDisplayNameFromConversation,
  participantUsernameFromConversation,
  zernioContactNameFromConversation,
} from "@/lib/server/zernio-inbox-persistence"
import type { ZernioInboxConversation } from "@/lib/server/zernio-inbox-client"
import { Provider } from "@/lib/shared/prisma-enums"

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

  it("uses instagramProfile avatar fallback when participantPicture is absent", () => {
    const conversation = {
      id: "conv-3",
      platform: "instagram",
      accountId: "account-1",
      instagramProfile: {
        profile_picture_url: "https://cdninstagram.com/avatar.jpg",
      },
    } satisfies ZernioInboxConversation

    expect(participantAvatarUrlFromConversation(conversation)).toBe(
      "https://cdninstagram.com/avatar.jpg"
    )
  })
})

describe("zernio inbox contact naming", () => {
  it("ignores placeholder participant name and uses real participant username", () => {
    const conversation = {
      id: "conv-1",
      platform: "instagram",
      accountId: "account-1",
      participantName: "Instagram User",
      participantUsername: "real_username",
    } satisfies ZernioInboxConversation

    expect(participantDisplayNameFromConversation(conversation)).toBeNull()
    expect(participantUsernameFromConversation(conversation)).toBe("real_username")
    expect(zernioContactNameFromConversation(Provider.instagram, conversation)).toBe("real_username")
  })

  it("falls back to unique provider label when Zernio only returns generic Instagram User", () => {
    const conversation = {
      id: "340282366841710301244276137317075235734",
      platform: "instagram",
      accountId: "account-1",
      participantId: "340282366841710301244276137317075235734",
      participantName: "Instagram User",
    } satisfies ZernioInboxConversation

    expect(participantDisplayNameFromConversation(conversation)).toBeNull()
    expect(participantUsernameFromConversation(conversation)).toBeNull()
    expect(zernioContactNameFromConversation(Provider.instagram, conversation)).toBe("Instagram #235734")
  })
})
