/**
 * Task Permissions Hook
 *
 * Tugmalar va maydonlar serverdagi qoidalar bilan bir xil ko'rinishi uchun (app/api/tasks)
 */

import useSWR from 'swr'
import { ME_SWR_KEY } from '@/lib/client/hooks/use-workspace-settings'

const fetcher = (url: string) =>
  fetch(url, { credentials: 'include' }).then((res) =>
    res.ok ? res.json() : Promise.reject(new Error('Not ok'))
  )

type OwnedTask = { ownerId?: string | null; owner?: { id: string } | null; assignees?: { id: string }[] }

/** `/api/me` va `/api/me/permissions` SWR kalitlari menyu va boshqa sahifalar bilan bo'lishiladi */
export function useTaskPermissions() {
  const { data: me } = useSWR<{ user?: { id?: string } }>(ME_SWR_KEY, fetcher, { revalidateOnFocus: false })
  const { data } = useSWR<{ permissions?: Record<string, Record<string, boolean>> }>(
    '/api/me/permissions',
    fetcher,
    { revalidateOnFocus: false }
  )
  const currentUserId = me?.user?.id ?? null
  const permissions = data?.permissions?.tasks
  const isOwn = (task: OwnedTask) => currentUserId !== null && (task.owner?.id ?? task.ownerId) === currentUserId

  return {
    currentUserId,
    /** Vazifani boshqa xodimga biriktirish */
    canAssignOwner: !!permissions?.edit_all,
    canCreate: !!permissions?.create,
    /** Bajarildi deb belgilash ham shu huquq bilan: mas'ul yoki ijrochi */
    canEdit: (task: OwnedTask) =>
      !!permissions?.edit &&
      (!!permissions.edit_all || isOwn(task) || !!task.assignees?.some(({ id }) => id === currentUserId)),
    canEditAssignees: (task: OwnedTask) => !!permissions?.edit_all || isOwn(task),
    canDelete: (task: OwnedTask) => !!permissions?.delete && (!!permissions.delete_all || isOwn(task)),
  }
}
