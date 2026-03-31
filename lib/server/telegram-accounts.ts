export {
  findTelegramAccountByIdForUser,
  findTelegramAccountForUser,
  findWorkspaceTelegramAccountByPhone,
  getTelegramAccountDefaultOwnerUserId,
  linkTelegramAccountToUser,
  resolveTelegramAccountDefaultOwnerUserId,
  unlinkTelegramAccountFromUser,
  type TelegramAccountRecord,
} from "@/lib/server/telegram/accounts/access"
export { normalizeTelegramPhone } from "@/lib/server/telegram/accounts/phone"
export { mergeTelegramChannelAccountDuplicates } from "@/lib/server/telegram/accounts/merge"
