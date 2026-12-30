'use client'

import React, { createContext, useContext, useState } from 'react'
import useSWR from 'swr'
import { useDealsKanban } from '../hooks/useDealsKanban'
import { useBulkActions } from '../hooks/useBulkActions'
import { useStageManagement } from '../hooks/useStageManagement'
import { useDealDragDrop } from '../hooks/useDealDragDrop'
import { useDealsRealtime } from '../hooks/useDealsRealtime'

interface DealsContextType {
  kanban: ReturnType<typeof useDealsKanban>
  bulkActions: ReturnType<typeof useBulkActions>
  stageManagement: ReturnType<typeof useStageManagement>
  dragDrop: ReturnType<typeof useDealDragDrop>
  userRole: string | null
  canSelectDeals: boolean
  dealPermissions: {
    canCreate: boolean
    canEdit: boolean
    canDelete: boolean
    canExport: boolean
    canAssignOwner: boolean
  }
  canViewAutomations: boolean
  pipelinePermissions: {
    canCreate: boolean
    canEdit: boolean
    canDelete: boolean
  }
  selectedDealId: string | null
  setSelectedDealId: (id: string | null) => void
}

const DealsContext = createContext<DealsContextType | undefined>(undefined)

const meFetcher = (url: string) =>
  fetch(url, { credentials: 'include' }).then((res) => (res.ok ? res.json() : Promise.reject(new Error('Not ok'))))

const permissionsFetcher = (url: string) =>
  fetch(url, { credentials: 'include' }).then((res) => (res.ok ? res.json() : Promise.reject(new Error('Not ok'))))

export function DealsProvider({ children }: { children: React.ReactNode }) {
  const kanban = useDealsKanban()
  const stageManagement = useStageManagement(kanban.fetchBoard)
  const dragDrop = useDealDragDrop(
    kanban.columns,
    kanban.setColumns,
    kanban.dealsById,
    kanban.fetchBoard,
    kanban.searchQuery.trim().length > 0
  )

  const { data: meData } = useSWR<{ membership?: { role: string }; workspace?: { id: string } }>('/api/me', meFetcher, { revalidateOnFocus: false })
  const { data: permissionData } = useSWR<{ permissions?: Record<string, Record<string, boolean>> }>(
    '/api/me/permissions',
    permissionsFetcher,
    { revalidateOnFocus: false }
  )
  const userRole = meData?.membership?.role ?? null
  const isAdmin = userRole === 'admin'
  const dealsPermissions = permissionData?.permissions?.deals
  const dealStagesPermissions = permissionData?.permissions?.deal_stages ?? permissionData?.permissions?.stages
  const dealPermissions = {
    canCreate: isAdmin || !!dealsPermissions?.create,
    canEdit: isAdmin || !!dealsPermissions?.edit,
    canDelete: isAdmin || !!dealsPermissions?.delete,
    canExport: isAdmin || !!dealsPermissions?.export,
    canAssignOwner: isAdmin || !!dealsPermissions?.edit_all,
  }
  const canSelectDeals = dealPermissions.canEdit || dealPermissions.canDelete
  const canViewAutomations = isAdmin || !!permissionData?.permissions?.automations?.view
  const bulkActions = useBulkActions(kanban.fetchBoard, canSelectDeals, kanban.dealsById)
  const pipelinePermissions = {
    canCreate: isAdmin || !!dealStagesPermissions?.create,
    canEdit: isAdmin || !!dealStagesPermissions?.edit,
    canDelete: isAdmin || !!dealStagesPermissions?.delete,
  }

  // Bitimlar kanaliga faqat hamma bitimni ko'ra oladiganlar ulanadi (/api/pusher/auth qoidasi)
  const canSubscribeDeals = isAdmin || !!dealsPermissions?.view_all
  useDealsRealtime(
    canSubscribeDeals ? meData?.workspace?.id ?? null : null,
    dragDrop.activeDeal !== null,
    kanban.fetchBoard
  )

  const [selectedDealId, setSelectedDealId] = useState<string | null>(null)

  const value = {
    kanban,
    bulkActions,
    stageManagement,
    dragDrop,
    userRole,
    canSelectDeals,
    dealPermissions,
    canViewAutomations,
    pipelinePermissions,
    selectedDealId,
    setSelectedDealId,
  }

  return (
    <DealsContext.Provider value={value}>
      {children}
    </DealsContext.Provider>
  )
}

export function useDealsContext() {
  const context = useContext(DealsContext)
  if (context === undefined) {
    throw new Error('useDealsContext must be used within a DealsProvider')
  }
  return context
}
