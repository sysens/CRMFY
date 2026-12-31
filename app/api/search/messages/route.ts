import { NextRequest, NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"

import { getAuth } from "@/lib/server/auth"
import { escapeLikePattern } from "@/lib/server/contact-search"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import {
  buildMessageSearchTsQuery,
  MESSAGE_SEARCH_MAX_QUERY_LENGTH,
} from "@/lib/server/inbox/search-query"
import { resolveConversationListScope } from "@/lib/server/services/conversation-access"

const RESULT_LIMIT = 50

/**
 * Javobda faqat xavfsiz maydonlar: avval `channelAccount: true` include qilingani uchun
 * `accessTokenEncrypted`, `credentials` kabi sirlar ham qaytarilardi.
 */
const messageSearchSelect = {
  id: true,
  conversationId: true,
  direction: true,
  text: true,
  mediaType: true,
  status: true,
  createdAt: true,
  conversation: {
    select: {
      id: true,
      externalChatId: true,
      lastMessageAt: true,
      contact: {
        select: {
          id: true,
          name: true,
          avatarUrl: true,
        },
      },
      channelAccount: {
        select: {
          id: true,
          name: true,
          provider: true,
        },
      },
    },
  },
} satisfies Prisma.MessageSelect

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const url = new URL(req.url)
  const q = url.searchParams.get("q")?.trim().slice(0, MESSAGE_SEARCH_MAX_QUERY_LENGTH) ?? ""
  if (q.length < 3) {
    return NextResponse.json({ messages: [] })
  }

  // Ro'yxat va detail bilan bir xil yagona kirish qoidasi (ChannelAccountMember,
  // centralized rejim egalari ham hisobga olinadi).
  const scope = await resolveConversationListScope(auth, "inbox:view_all")
  const conversationWhere: Prisma.ConversationWhereInput = {
    deletedAt: null,
    ...(scope.restricted ? scope.where : {}),
  }

  const tsQuery = buildMessageSearchTsQuery(q)
  const messages = tsQuery
    ? await prisma.message.findMany({
        where: {
          workspaceId: auth.workspace.id,
          deletedAt: null,
          conversation: conversationWhere,
          text: {
            search: tsQuery,
          },
        },
        select: messageSearchSelect,
        orderBy: {
          createdAt: "desc",
        },
        take: RESULT_LIMIT,
      })
    : []

  // Full-text natija bo'lmasa (qisqa so'z, maxsus belgilar) — oddiy ILIKE fallback.
  if (messages.length === 0) {
    const fallback = await prisma.message.findMany({
      where: {
        workspaceId: auth.workspace.id,
        deletedAt: null,
        conversation: conversationWhere,
        text: { contains: escapeLikePattern(q), mode: "insensitive" },
      },
      select: messageSearchSelect,
      orderBy: {
        createdAt: "desc",
      },
      take: RESULT_LIMIT,
    })
    return NextResponse.json({ messages: fallback })
  }

  return NextResponse.json({ messages })
}
