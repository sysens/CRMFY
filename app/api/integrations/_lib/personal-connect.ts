import type { AuthContext } from "@/lib/server/auth"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { findWorkspaceInboxRoutingMode } from "@/lib/server/services/conversation.repository"

/** Nega foydalanuvchi o'z messengerini (Telegram, WhatsApp QR) ulay olmaydi; ulay olsa — null */
export async function getPersonalConnectBlockReason(auth: AuthContext): Promise<string | null> {
  if (!auth.workspace || (await hasIntegrationSettingsAccessForAuth(auth, "edit"))) return null
  if (!(await hasIntegrationSettingsAccessForAuth(auth, "edit", { personalAccount: true }))) {
    return "Sizda messenger ulash huquqi yo'q."
  }
  return (await findWorkspaceInboxRoutingMode(auth.workspace.id)) === "centralized"
    ? "Markazlashtirilgan rejim yoqilgan: messengerlarni administrator ulaydi."
    : null
}
