'use client'

import useSWR from 'swr'
import { toast } from 'sonner'
import {
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { api } from '@/lib/client/api'
import { broadcastWorkspaceSwitch } from '@/lib/client/storage-sync'

interface MyWorkspacesResponse {
  currentWorkspaceId: string
  workspaces: Array<{ id: string; name: string }>
}

/** Hisob menyusi ichida ishlatiladi; foydalanuvchi bitta ish maydonida bo'lsa ko'rinmaydi. */
export function WorkspaceSwitcher() {
  const { data } = useSWR('/api/me/workspaces', (url: string) => api.request<MyWorkspacesResponse>(url))

  if (!data || data.workspaces.length < 2) return null

  const handleSwitch = async (workspaceId: string) => {
    if (workspaceId === data.currentWorkspaceId) return

    try {
      await api.request('/api/me/workspaces', { method: 'POST', body: JSON.stringify({ workspaceId }) })
      broadcastWorkspaceSwitch()
      // To'liq yuklash: SWR keshi va realtime kanallar eski ish maydoniga tegishli.
      window.location.assign('/dashboard')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ish maydonini almashtirib bo'lmadi")
    }
  }

  return (
    <>
      <DropdownMenuLabel className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-500 dark:text-neutral-400">
        Ish maydoni
      </DropdownMenuLabel>
      <DropdownMenuRadioGroup
        aria-label="Ish maydoni"
        className="max-h-60 overflow-y-auto"
        value={data.currentWorkspaceId}
        onValueChange={(workspaceId) => void handleSwitch(workspaceId)}
      >
        {data.workspaces.map((workspace) => (
          <DropdownMenuRadioItem key={workspace.id} value={workspace.id} title={workspace.name}>
            <span className="truncate">{workspace.name}</span>
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
    </>
  )
}
