import type { Prisma } from "@prisma/client"

import type { AuthContext } from "@/lib/server/auth"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import {
  buildConversationScopeWhere,
  isConversationInUserScope,
  type ConversationAccessRecord,
  type InboxRoutingMode,
} from "@/lib/server/services/conversation-access-scope"
import { findWorkspaceInboxRoutingMode } from "@/lib/server/services/conversation.repository"

export {
  buildConversationScopeWhere,
  collectConversationAudience,
  isConversationInUserScope,
  normalizeInboxRoutingMode,
  type ConversationAccessRecord,
  type InboxRoutingMode,
} from "@/lib/server/services/conversation-access-scope"

export type ConversationScopePermission =
  | "inbox:view_all"
  | "inbox:create_all"
  | "inbox:edit_all"
  | "inbox:delete_all"

interface ConversationAccessOptions {
  /** Oldindan yuklangan routing rejimi (qo'shimcha DB so'rovining oldini oladi). */
  inboxRoutingMode?: InboxRoutingMode
}

/**
 * Yagona suhbat-kirish tekshiruvi: ro'yxat, detail, xabar yuborish/tahrirlash/o'chirish,
 * typing, qidiruv va lead yaratish yo'llari shu funksiyadan foydalanadi.
 */
export async function canAccessConversation(
  auth: AuthContext,
  conversation: ConversationAccessRecord,
  permission: ConversationScopePermission = "inbox:view_all",
  options: ConversationAccessOptions = {}
): Promise<boolean> {
  if (!auth.workspace || !auth.membership) return false
  if (await hasPermissionForAuth(auth, permission)) return true

  // Tez yo'l: biriktirilgan suhbat har ikki rejimda ham ruxsat etiladi.
  if (conversation.assignedUserId && conversation.assignedUserId === auth.user.id) return true

  const inboxRoutingMode =
    options.inboxRoutingMode ?? (await findWorkspaceInboxRoutingMode(auth.workspace.id))
  return isConversationInUserScope(conversation, auth.user.id, inboxRoutingMode)
}

export async function assertConversationAccess(
  auth: AuthContext,
  conversation: ConversationAccessRecord,
  permission: ConversationScopePermission = "inbox:view_all",
  options: ConversationAccessOptions = {}
): Promise<void> {
  if (!(await canAccessConversation(auth, conversation, permission, options))) {
    throw new Error("Forbidden")
  }
}

export type ConversationListScope =
  | { restricted: false; where: null; inboxRoutingMode?: undefined }
  | { restricted: true; where: Prisma.ConversationWhereInput; inboxRoutingMode: InboxRoutingMode }

/**
 * Ro'yxat/qidiruv uchun scope: `*_all` ruxsati bo'lsa cheklov yo'q,
 * aks holda `canAccessConversation` bilan bir xil qoidaga mos Prisma where.
 */
export async function resolveConversationListScope(
  auth: AuthContext,
  permission: ConversationScopePermission = "inbox:view_all"
): Promise<ConversationListScope> {
  if (!auth.workspace) {
    throw new Error("Workspace required")
  }
  if (await hasPermissionForAuth(auth, permission)) {
    return { restricted: false, where: null }
  }

  const inboxRoutingMode = await findWorkspaceInboxRoutingMode(auth.workspace.id)
  return {
    restricted: true,
    inboxRoutingMode,
    where: buildConversationScopeWhere({
      workspaceId: auth.workspace.id,
      userId: auth.user.id,
      inboxRoutingMode,
    }),
  }
}
