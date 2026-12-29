'use client'

import { useCallback } from 'react'
import useSWR from 'swr'

import {
  isModuleEnabled,
  type WorkspaceModuleKey,
  type WorkspaceSettingsDto,
} from '@/lib/shared/workspace-modules'

export const ME_SWR_KEY = '/api/me'

interface MeWithWorkspaceSettings {
  workspaceSettings?: WorkspaceSettingsDto | null
}

const meFetcher = (url: string) =>
  fetch(url, { credentials: 'include' }).then((res) =>
    res.ok ? res.json() : Promise.reject(new Error('Not ok'))
  )

/**
 * Joriy workspace sozlamalari (sanoat, yoqilgan modullar, valyuta, timezone, til).
 * `/api/me` SWR kaliti bilan bo'lishiladi — qo'shimcha so'rov yubormaydi.
 */
export function useWorkspaceSettings() {
  const { data, error, isLoading, mutate } = useSWR<MeWithWorkspaceSettings>(ME_SWR_KEY, meFetcher, {
    revalidateOnFocus: false,
  })

  const settings = data?.workspaceSettings ?? null

  const isEnabled = useCallback(
    (module: WorkspaceModuleKey) => (settings ? isModuleEnabled(settings.enabledModules, module) : false),
    [settings]
  )

  return { settings, isEnabled, isLoading, error, refresh: mutate }
}
