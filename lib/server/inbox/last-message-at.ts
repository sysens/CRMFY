import type { Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"

/** Kechikib kelgan xabar suhbatning yangiroq xabaridan eski bo'lishi mumkin: vaqt faqat oldinga suriladi. */
export function moveLastMessageAtForward(
  input: { workspaceId: string; conversationId: string; messageAt: Date },
  db: Prisma.TransactionClient | typeof prisma = prisma
) {
  return db.conversation.updateMany({
    where: {
      id: input.conversationId,
      workspaceId: input.workspaceId,
      OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: input.messageAt } }],
    },
    data: { lastMessageAt: input.messageAt },
  })
}
