import { describe, expect, it } from "vitest"

import {
  buildConversationScopeWhere,
  collectConversationAudience,
  isConversationInUserScope,
  normalizeInboxRoutingMode,
} from "@/lib/server/services/conversation-access-scope"

const unassignedWithMember = {
  assignedUserId: null,
  channelAccount: { userId: "owner", members: [{ userId: "member" }] },
  lead: { ownerId: "lead-owner" },
  contact: { ownerId: "contact-owner" },
}

describe("conversation access scope", () => {
  it("per_user: assignee, account owner and ChannelAccountMember see unassigned chats", () => {
    expect(isConversationInUserScope(unassignedWithMember, "owner", "per_user")).toBe(true)
    expect(isConversationInUserScope(unassignedWithMember, "member", "per_user")).toBe(true)
    expect(isConversationInUserScope(unassignedWithMember, "lead-owner", "per_user")).toBe(false)
    expect(isConversationInUserScope(unassignedWithMember, "stranger", "per_user")).toBe(false)
  })

  it("per_user: assigned chats are visible only to the assignee", () => {
    const assigned = { ...unassignedWithMember, assignedUserId: "agent" }
    expect(isConversationInUserScope(assigned, "agent", "per_user")).toBe(true)
    expect(isConversationInUserScope(assigned, "owner", "per_user")).toBe(false)
    expect(isConversationInUserScope(assigned, "member", "per_user")).toBe(false)
  })

  it("centralized: assignee, lead owner and contact owner (not account owner)", () => {
    expect(isConversationInUserScope(unassignedWithMember, "lead-owner", "centralized")).toBe(true)
    expect(isConversationInUserScope(unassignedWithMember, "contact-owner", "centralized")).toBe(true)
    expect(isConversationInUserScope(unassignedWithMember, "owner", "centralized")).toBe(false)
    expect(isConversationInUserScope(unassignedWithMember, "member", "centralized")).toBe(false)
  })

  it("audience mirrors the access rule", () => {
    expect(collectConversationAudience(unassignedWithMember, "per_user").sort()).toEqual(["member", "owner"])
    expect(collectConversationAudience({ ...unassignedWithMember, assignedUserId: "agent" }, "per_user")).toEqual([
      "agent",
    ])
    expect(collectConversationAudience(unassignedWithMember, "centralized").sort()).toEqual([
      "contact-owner",
      "lead-owner",
    ])
  })

  it("builds the matching Prisma where for lists", () => {
    expect(buildConversationScopeWhere({ workspaceId: "ws", userId: "u", inboxRoutingMode: "centralized" })).toEqual({
      OR: [{ assignedUserId: "u" }, { lead: { ownerId: "u" } }, { contact: { ownerId: "u" } }],
    })
    expect(buildConversationScopeWhere({ workspaceId: "ws", userId: "u", inboxRoutingMode: "per_user" })).toEqual({
      OR: [
        { assignedUserId: "u" },
        {
          AND: [
            { assignedUserId: null },
            { channelAccount: { OR: [{ userId: "u" }, { members: { some: { workspaceId: "ws", userId: "u" } } }] } },
          ],
        },
      ],
    })
  })

  it("normalizes unknown routing modes to per_user", () => {
    expect(normalizeInboxRoutingMode("centralized")).toBe("centralized")
    expect(normalizeInboxRoutingMode(null)).toBe("per_user")
    expect(normalizeInboxRoutingMode("weird")).toBe("per_user")
  })
})
