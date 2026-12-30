/**
 * Deal Detail Modal - Refactored Version
 * 
 * Modular struktura bilan qayta yozilgan bitim detallari modali
 * Clean Architecture tamoyillariga rioya qilgan holda
 */

'use client'

import { useState, useCallback, useEffect, useRef } from 'react'
import {
  BarChart3,
  BriefcaseBusiness,
  CheckCircle2,
  Edit3,
  FileText,
  History,
  ListTodo,
  Mail,
  Save,
  Trash2,
  XCircle,
} from 'lucide-react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { Notes } from '@/components/Notes'
import { Timeline } from '@/components/Timeline'
import type { DealDetailTab } from './types'
import { useDealData } from './hooks/useDealData'
import { useDealEdit } from './hooks/useDealEdit'
import { useCustomFields } from './hooks/useCustomFields'
import { api } from '@/lib/client/api'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { ME_SWR_KEY } from '@/lib/client/hooks/use-workspace-settings'
import { DealDetailSkeleton } from './components/DealDetailSkeleton'
import { DealProfileFormSection } from './components/DealProfileFormSection'
import { CustomFieldsSection } from './components/CustomFieldsSection'
import { DealTasksSection } from './components/DealTasksSection'
import { TAB_INFO, ENTITY_TYPE_DEAL, DEAL_ERROR_TEXT, ERROR_LOAD_DEAL, LABEL_CLOSE } from './constants'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { TimedUndoAction } from '@/components/ui/shimmer-button'
import { RecordProfileModalShell } from '@/components/shared/record-profile-modal-shell'
import { DEAL_STATUS_LABELS, type DealStatus } from '@/lib/constants'
import { getInitials } from './utils/formatters'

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
  const isDeletePendingRef = useRef(false)

  // Fetch deal data
  const { deal, stages, customFields, customFieldsFailed, loading, error, fetchDeal } = useDealData({ dealId })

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
    savingFields,
    changeCustomFieldValue,
    saveCustomFieldValue,
  } = useCustomFields({
    deal,
    onRefetch: fetchDeal,
  })

  const { data: permissionData } = useSWR<{ permissions?: Record<string, Record<string, boolean>> }>(
    '/api/me/permissions',
    // Kesh menyu bilan umumiy: xatoni bo'sh huquqlar deb yozish butun menyuni yashirardi
    (url: string) => fetch(url, { credentials: 'include', cache: 'no-store' }).then((res) => (res.ok ? res.json() : Promise.reject(new Error('Not ok')))),
    { revalidateOnFocus: false }
  )
  const { data: meData } = useSWR<{ user?: { id?: string } }>(
    ME_SWR_KEY,
    (url: string) => api.request<{ user?: { id?: string } }>(url),
    { revalidateOnFocus: false }
  )
  const permissions: Record<string, boolean> = permissionData?.permissions?.deals ?? {}
  // Serverdagi canAccessEntity bilan bir xil: *_all bo'lmasa faqat o'z bitimlari
  const isOwnDeal = !!deal?.ownerId && deal.ownerId === meData?.user?.id
  const canEditDeal = !!permissions.edit && (!!permissions.edit_all || isOwnDeal)
  const canDeleteDeal = !!permissions.delete && (!!permissions.delete_all || isOwnDeal)

  const handleDiscardEdit = useCallback(() => {
    // Tahrirlash yopilganda useDealEdit formani server qiymatlariga qaytaradi
    setIsEditing(false)
  }, [setIsEditing])

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+S to save; `code` — kirill klaviaturasi va Caps Lock'da ham ishlashi uchun
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault()
        // Tugma bosib turilsa ham bitta so'rov ketadi (ikkinchisi soxta versiya ziddiyatini berardi)
        if (isEditing && !saving) {
          handleSave()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleSave, isEditing, saving])

  // Handlers
  const handleEditFormChange = useCallback(
    (updates: Partial<typeof editForm>) => {
      setEditForm((prev) => ({ ...prev, ...updates }))
    },
    [setEditForm]
  )

  const handleDeleteDeal = useCallback(async () => {
    if (!deal || deleting) return
    setDeleting(true)
    try {
      const res = await fetchWithCsrf(`/api/deals/${deal.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "Bitimni o'chirishda xatolik" }))
        throw new Error(
          typeof data.error === 'string' ? DEAL_ERROR_TEXT[data.error] ?? data.error : "Bitimni o'chirishda xatolik"
        )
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

  const handleClose = () => {
    // Oyna yopilsa ortga sanash ham to'xtaydi — foydalanuvchi bitim o'chdi deb o'ylamasin
    if (isDeletePendingRef.current) {
      toast.info("Bitim o'chirilmadi: oyna ortga sanash tugamasdan yopildi")
    }
    onClose()
  }

  // Loading skeleton
  if (loading && !deal) {
    return <DealDetailSkeleton onClose={onClose} />
  }

  // Yuklab bo'lmadi: sababi va qayta urinish ko'rsatiladi
  if (!deal) {
    return (
      <Dialog open onOpenChange={(nextOpen) => !nextOpen && onClose()}>
        <DialogContent showCloseButton={false} className="max-w-md">
          <DialogHeader>
            <DialogTitle>Bitim ochilmadi</DialogTitle>
            <DialogDescription>{error ?? ERROR_LOAD_DEAL}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {LABEL_CLOSE}
            </Button>
            <Button type="button" onClick={() => void fetchDeal()}>
              Qayta urinish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }

  const contactName = deal.contact?.name || deal.title
  const ownerName = deal.owner?.name || deal.owner?.email || "Mas'ul belgilanmagan"
  const stageName = deal.stage?.name || 'Bosqich belgilanmagan'
  const pipelineName = deal.pipeline?.name || 'Voronka belgilanmagan'
  const statusLabel =
    typeof deal.status === 'string'
      ? DEAL_STATUS_LABELS[deal.status as DealStatus] ?? deal.status
      : deal.status.label

  return (
    <Dialog open onOpenChange={(nextOpen) => !nextOpen && handleClose()}>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(event) => {
          // Yangi vazifa formasi Escape bilan o'zi yopiladi, oyna ochiq qoladi
          if ((event.target as HTMLElement | null)?.closest('[data-task-form]')) {
            event.preventDefault()
            return
          }
          // Tahrirlashda Escape oynani yopmaydi, faqat o'zgarishlarni bekor qiladi
          if (!isEditing) return
          event.preventDefault()
          handleDiscardEdit()
        }}
        className="h-[92vh] max-h-[92vh] w-[calc(100vw-1rem)] max-w-[960px] gap-0 overflow-hidden rounded-lg border-0 bg-transparent p-0 shadow-2xl sm:max-w-[960px]"
      >
        <DialogTitle className="sr-only">{deal.title}</DialogTitle>
        <DialogDescription className="sr-only">
          Bitim tafsilotlari, kontakt, eslatma, tarix va vazifalar oynasi.
        </DialogDescription>
        <RecordProfileModalShell<DealDetailTab>
          activeTab={activeTab}
          actions={[
            {
              icon: <BarChart3 aria-hidden="true" />,
              label: 'Statistika',
              onClick: () => setActiveTab('timeline'),
            },
            {
              icon: <ListTodo aria-hidden="true" />,
              label: 'Vazifalar',
              onClick: () => setActiveTab('tasks'),
            },
            ...(canEditDeal
              ? [
                  {
                    disabled: saving,
                    icon: isEditing ? <Save aria-hidden="true" /> : <Edit3 aria-hidden="true" />,
                    label: isEditing ? 'Saqlash' : 'Tahrirlash',
                    onClick: isEditing ? () => void handleSave() : () => setIsEditing(true),
                    tone: isEditing ? ('primary' as const) : ('secondary' as const),
                  },
                ]
              : []),
          ]}
          avatarFallback={getInitials(contactName, 'D')}
          avatarImageUrl={deal.contact?.avatarUrl || null}
          chips={[statusLabel]}
          metaItems={[
            {
              icon: <Mail aria-hidden="true" />,
              label: deal.contact?.email || 'Email kiritilmagan',
            },
            {
              label: pipelineName,
            },
            {
              label: stageName,
            },
            {
              icon: <BriefcaseBusiness aria-hidden="true" />,
              label: ownerName,
            },
          ]}
          onClose={handleClose}
          onTabChange={setActiveTab}
          tabs={[
            { value: 'info', label: 'Profil', icon: <FileText aria-hidden="true" /> },
            { value: 'notes', label: 'Eslatmalar', icon: <FileText aria-hidden="true" /> },
            { value: 'timeline', label: 'Tarix', icon: <History aria-hidden="true" /> },
            { value: 'tasks', label: 'Vazifalar', icon: <ListTodo aria-hidden="true" /> },
          ]}
          title={deal.title}
          verified={deal.stage?.stageType === 'won'}
          footer={
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                {canDeleteDeal ? (
                  <TimedUndoAction
                    disabled={deleting}
                    deleteLabel="Bitimni o'chirish"
                    icon={<Trash2 className="h-4 w-4" />}
                    onConfirm={handleDeleteDeal}
                    onPendingChange={(pending) => {
                      isDeletePendingRef.current = pending
                    }}
                  />
                ) : null}
              </div>
              <div className="flex justify-end gap-2">
                {isEditing ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleDiscardEdit}
                      disabled={saving}
                      className="min-w-28 rounded-md border-neutral-700 bg-neutral-900 text-neutral-200 hover:bg-neutral-800"
                    >
                      <XCircle className="mr-2 h-4 w-4" aria-hidden="true" />
                      Bekor qilish
                    </Button>
                    <Button
                      type="button"
                      onClick={() => void handleSave()}
                      disabled={saving}
                      className="min-w-32 rounded-md bg-neutral-100 text-neutral-950 hover:bg-white"
                    >
                      {saving ? (
                        <Save className="mr-2 h-4 w-4 animate-pulse" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />
                      )}
                      Saqlash
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleClose}
                      className="min-w-28 rounded-md border-neutral-700 bg-neutral-900 text-neutral-200 hover:bg-neutral-800"
                    >
                      Yopish
                    </Button>
                    {canEditDeal ? (
                      <Button
                        type="button"
                        onClick={() => setIsEditing(true)}
                        className="min-w-32 rounded-md bg-neutral-100 text-neutral-950 hover:bg-white"
                      >
                        <Edit3 className="mr-2 h-4 w-4" aria-hidden="true" />
                        Tahrirlash
                      </Button>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          }
        >
          {activeTab === TAB_INFO && (
            <div
              className="space-y-4 animate-in fade-in duration-300"
              role="tabpanel"
              id="tab-panel-info"
              aria-labelledby="tab-info"
            >
              <DealProfileFormSection
                deal={deal}
                editForm={editForm}
                isEditing={isEditing}
                saving={saving}
                stages={stages}
                onEditFormChange={handleEditFormChange}
              />

              <CustomFieldsSection
                customFields={customFields}
                customFieldValues={customFieldValues}
                savingFields={savingFields}
                readOnly={!canEditDeal}
                loadFailed={customFieldsFailed}
                onRetry={() => void fetchDeal()}
                onValueChange={changeCustomFieldValue}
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
              <Notes entityType={ENTITY_TYPE_DEAL} entityId={deal.id} canAdd={canEditDeal} />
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
              <DealTasksSection dealId={deal.id} dealTitle={deal.title} onTaskUpdate={onUpdated} />
            </div>
          )}
        </RecordProfileModalShell>
      </DialogContent>
    </Dialog>
  )
}
