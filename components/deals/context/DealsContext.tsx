'use client'

import React, { createContext, useContext, useState, useEffect } from 'react'
import * as Sentry from '@sentry/nextjs'
import { useDealsKanban } from '../hooks/useDealsKanban'
import { useBulkActions } from '../hooks/useBulkActions'
import { useStageManagement } from '../hooks/useStageManagement'
import { useDealDragDrop } from '../hooks/useDealDragDrop'
import type { DealColumn } from '../types'

interface DealsContextType {
  kanban: ReturnType<typeof useDealsKanban>
  bulkActions: ReturnType<typeof useBulkActions>
  stageManagement: ReturnType<typeof useStageManagement>
  dragDrop: ReturnType<typeof useDealDragDrop>
  userRole: string | null
  isUnsortedPanelOpen: boolean
  setIsUnsortedPanelOpen: (open: boolean) => void
  selectedDealId: string | null
  setSelectedDealId: (id: string | null) => void
}

const DealsContext = createContext<DealsContextType | undefined>(undefined)

export function DealsProvider({ children }: { children: React.ReactNode }) {
  const kanban = useDealsKanban()
  const bulkActions = useBulkActions(kanban.fetchBoard)
  const stageManagement = useStageManagement(kanban.fetchBoard)
  const dragDrop = useDealDragDrop(
    kanban.columns,
    kanban.setColumns,
    kanban.dealsById,
    kanban.fetchBoard
  )

  const [userRole, setUserRole] = useState<string | null>(null)
  const [isUnsortedPanelOpen, setIsUnsortedPanelOpen] = useState(false)
  const [selectedDealId, setSelectedDealId] = useState<string | null>(null)

  useEffect(() => {
    async function getMe() {
      try {
        const res = await fetch('/api/me')
        if (res.ok) {
          const data = await res.json()
          setUserRole(data.membership.role)
        }
      } catch (err) {
        Sentry.captureException(err, {
          tags: { component: 'DealsContext', action: 'fetch-user-info' },
        })
      }
    }
    getMe()
  }, [])

  const value = {
    kanban,
    bulkActions,
    stageManagement,
    dragDrop,
    userRole,
    isUnsortedPanelOpen,
    setIsUnsortedPanelOpen,
    selectedDealId,
    setSelectedDealId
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
