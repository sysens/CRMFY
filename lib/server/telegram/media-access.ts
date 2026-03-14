import { Provider } from "@/lib/shared/prisma-enums"

import { prisma } from "@/lib/server/db"

export async function canAccessTelegramMedia(
  workspaceId: string,
  channelAccountId: string
): Promise<boolean> {
  const channelAccount = await prisma.channelAccount.findFirst({
    where: {
      id: channelAccountId,
      workspaceId,
      provider: Provider.telegram,
      status: { in: ["connected", "active"] },
    },
    select: { id: true },
  })

  return Boolean(channelAccount)
}
