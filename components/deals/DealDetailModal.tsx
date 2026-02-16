/**
 * Deal Detail Modal - Refactored Version
 * 
 * Modular struktura bilan qayta yozilgan bitim detallari modali
 * Clean Architecture tamoyillariga rioya qilgan holda
 */

'use client'

import { useState, useCallback, useEffect } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { Notes } from '@/components/Notes'
import { Timeline } from '@/components/Timeline'
import type { DealDetailTab, EditableCustomFieldValue } from './types'
import { useDealData } from './hooks/useDealData'
import { useDealEdit } from './hooks/useDealEdit'
import { useCustomFields } from './hooks/useCustomFields'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { DealDetailSkeleton } from './components/DealDetailSkeleton'
import { DealDetailHeader } from './components/DealDetailHeader'
import { DealDetailTabs } from './components/DealDetailTabs'
import { DealInfoSection } from './components/DealInfoSection'
import { DealPeopleSection } from './components/DealPeopleSection'
import { CustomFieldsSection } from './components/CustomFieldsSection'
import { DealDetailFooter } from './components/DealDetailFooter'
import { DealTasksSection } from './components/DealTasksSection'
import { TAB_INFO, ENTITY_TYPE_DEAL } from './constants'

interface DealDetailModalProps {
  dealId: string
  onClose: () => void
  onUpdated?: () => void
}

export function DealDetailModal({
  dealId,
  onClose,
  onUpdated,
}: DealDetailModalProps) {
  const [activeTab, setActiveTab] = useState<DealDetailTab>(TAB_INFO)
  const [deleting, setDeleting] = useState(false)

  // Fetch deal data
  const { deal, stages, customFields, loading, fetchDeal } = useDealData({ dealId })

  // Deal edit logic
  const {
    isEditing,
    setIsEditing,
    editForm,
    setEditForm,
    saving,
    handleSave,
  } = useDealEdit({
    deal,
    onUpdated,
    onRefetch: fetchDeal,
  })

  // Custom fields logic
  const {
    customFieldValues,
    setCustomFieldValues,
    savingFields,
    saveCustomFieldValue,
  } = useCustomFields({
    deal,
    onRefetch: fetchDeal,
  })

  const { data: permissionData } = useSWR<{ permissions?: Record<string, Record<string, boolean>> }>(
    '/api/me/permissions',
    (url: string) => fetch(url, { credentials: 'include', cache: 'no-store' }).then((res) => (res.ok ? res.json() : { permissions: {} })),
    { revalidateOnFocus: false }
  )

  const canDeleteDeal = !!permissionData?.permissions?.deals?.delete

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Escape to close
      if (e.key === 'Escape') {
        if (isEditing) {
          setIsEditing(false)
        } else {
          onClose()
        }
      }
      
      // Ctrl+S to save
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault()
        if (isEditing) {
          handleSave()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isEditing, setIsEditing, onClose, handleSave])

  // Handlers
  const handleEditFormChange = useCallback(
    (updates: Partial<typeof editForm>) => {
      setEditForm((prev) => ({ ...prev, ...updates }))
    },
    [setEditForm]
  )

  const handleToggleEdit = useCallback(() => {
    if (isEditing) {
      handleSave()
    } else {
      setIsEditing(true)
    }
  }, [isEditing, handleSave, setIsEditing])

  const handleCustomFieldChange = useCallback(
    (fieldId: string, value: EditableCustomFieldValue) => {
      setCustomFieldValues((prev) => ({ ...prev, [fieldId]: value }))
    },
    [setCustomFieldValues]
  )

  const handleDeleteDeal = useCallback(async () => {
    if (!deal || deleting) return
    const confirmed = window.confirm(`"${deal.title}" bitimini o'chirmoqchimisiz?`)
    if (!confirmed) return

    setDeleting(true)
    try {
      const res = await fetchWithCsrf(`/api/deals/${deal.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "Bitimni o'chirishda xatolik" }))
        throw new Error(typeof data.error === 'string' ? data.error : "Bitimni o'chirishda xatolik")
      }
      toast.success("Bitim o'chirildi")
      await onUpdated?.()
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Bitimni o'chirishda xatolik")
    } finally {
      setDeleting(false)
    }
  }, [deal, deleting, onClose, onUpdated])

  // Loading skeleton
  if (loading && !deal) {
    return <DealDetailSkeleton onClose={onClose} />
  }

  // No deal found
  if (!deal) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="deal-detail-title"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal */}
      <div className="relative bg-background rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col border border-border">
        {/* Header */}
        <DealDetailHeader
          deal={deal}
          isEditing={isEditing}
          editForm={editForm}
          stages={stages}
          saving={saving}
          onEditFormChange={handleEditFormChange}
          onToggleEdit={handleToggleEdit}
          onSave={handleSave}
          onClose={onClose}
        />

        {/* Tabs */}
        <DealDetailTabs activeTab={activeTab} onTabChange={setActiveTab} />

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 min-h-0">
          {activeTab === TAB_INFO && (
            <div
              className="space-y-8 animate-in fade-in duration-300"
              role="tabpanel"
              id="tab-panel-info"
              aria-labelledby="tab-info"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {/* Deal Info */}
                <DealInfoSection
                  deal={deal}
                  isEditing={isEditing}
                  editForm={editForm}
                  onEditFormChange={handleEditFormChange}
                />

                {/* People Info */}
                <DealPeopleSection deal={deal} onDealUpdate={fetchDeal} />
              </div>

              {/* Custom Fields */}
              <CustomFieldsSection
                customFields={customFields}
                customFieldValues={customFieldValues}
                savingFields={savingFields}
                onValueChange={handleCustomFieldChange}
                onSave={saveCustomFieldValue}
              />
            </div>
          )}

          {activeTab === 'notes' && (
            <div
              className="animate-in fade-in slide-in-from-bottom-4 duration-300"
              role="tabpanel"
              id="tab-panel-notes"
              aria-labelledby="tab-notes"
            >
              <Notes entityType={ENTITY_TYPE_DEAL} entityId={deal.id} />
            </div>
          )}

          {activeTab === 'timeline' && (
            <div
              className="animate-in fade-in slide-in-from-bottom-4 duration-300"
              role="tabpanel"
              id="tab-panel-timeline"
              aria-labelledby="tab-timeline"
            >
              <Timeline entityType={ENTITY_TYPE_DEAL} entityId={deal.id} />
            </div>
          )}

          {activeTab === 'tasks' && (
            <div
              className="animate-in fade-in slide-in-from-bottom-4 duration-300"
              role="tabpanel"
              id="tab-panel-tasks"
              aria-labelledby="tab-tasks"
            >
              <DealTasksSection dealId={deal.id} onTaskUpdate={onUpdated} />
            </div>
          )}
        </div>

        {/* Footer */}
        <DealDetailFooter
          onClose={onClose}
          canDelete={canDeleteDeal}
          deleting={deleting}
          onDelete={handleDeleteDeal}
        />
      </div>
    </div>
  )
}
