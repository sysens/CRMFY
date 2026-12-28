import { logger } from "@/lib/server/logger"
import { getWorkspaceSettings } from "@/lib/server/workspace-settings"
import { DEFAULT_WORKSPACE_LOCALIZATION } from "@/lib/shared/workspace-modules"

import { normalizeTimeZone } from "./time-zone"

/** Workspace IANA timezone'i (sozlamalarni o'qib bo'lmasa — standart qiymat). */
export async function getWorkspaceTimeZone(workspaceId: string): Promise<string> {
  try {
    const settings = await getWorkspaceSettings(workspaceId)
    return normalizeTimeZone(settings.timezone)
  } catch (error) {
    logger.warn({ err: error, workspaceId }, "[time-zone] workspace timezone unavailable, using default")
    return normalizeTimeZone(DEFAULT_WORKSPACE_LOCALIZATION.timezone)
  }
}

/** Workspace asosiy valyutasi (sozlamalarni o'qib bo'lmasa — standart qiymat). */
export async function getWorkspaceDefaultCurrency(workspaceId: string): Promise<string> {
  try {
    const settings = await getWorkspaceSettings(workspaceId)
    return (settings.defaultCurrency || DEFAULT_WORKSPACE_LOCALIZATION.defaultCurrency).toUpperCase()
  } catch (error) {
    logger.warn({ err: error, workspaceId }, "[currency] workspace currency unavailable, using default")
    return DEFAULT_WORKSPACE_LOCALIZATION.defaultCurrency
  }
}
