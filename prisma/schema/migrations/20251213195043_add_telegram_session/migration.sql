-- CreateTable
CREATE TABLE "TelegramSession" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "channelAccountId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "apiId" TEXT NOT NULL,
    "apiHash" TEXT NOT NULL,
    "sessionString" TEXT NOT NULL,
    "phoneCodeHash" TEXT,
    "twoFactorPassword" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "connectedUserId" TEXT,
    "connectedUsername" TEXT,
    "connectedFirstName" TEXT,
    "lastSyncAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelegramSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TelegramSession_channelAccountId_key" ON "TelegramSession"("channelAccountId");

-- CreateIndex
CREATE INDEX "TelegramSession_workspaceId_idx" ON "TelegramSession"("workspaceId");

-- CreateIndex
CREATE INDEX "TelegramSession_phone_idx" ON "TelegramSession"("phone");

-- CreateIndex
CREATE INDEX "Workspace_id_idx" ON "Workspace"("id");

-- AddForeignKey
ALTER TABLE "TelegramSession" ADD CONSTRAINT "TelegramSession_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramSession" ADD CONSTRAINT "TelegramSession_channelAccountId_fkey" FOREIGN KEY ("channelAccountId") REFERENCES "ChannelAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
