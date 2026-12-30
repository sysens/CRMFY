'use client'

import { useState } from 'react'
import dynamic from 'next/dynamic'
import { toast } from 'sonner'
import { RefreshCw } from 'lucide-react'
import { useUsers } from './hooks/useUsers'
import { useDeleteUser } from './hooks/useDeleteUser'
import { LoadingSkeleton } from './LoadingSkeleton'
import { EmptyState } from './EmptyState'
import { UserList } from './UserList'
import { UserCreateForm } from './UserCreateForm'
import { User, DeleteModalState } from './types'
import { api, getAccessErrorMessage } from '@/lib/client/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

// Phase 3: Code Splitting - Dynamic imports for modals
const UserDeleteModal = dynamic(
  () => import('./UserDeleteModal').then(mod => ({ default: mod.UserDeleteModal })),
  { 
    ssr: false,
    loading: () => null
  }
)

export function AdministratorPage() {
  const { workspaces, users, smtpConfigured, isLoading, isUnauthorized, isError, mutate } = useUsers()
  const [deleteModal, setDeleteModal] = useState<DeleteModalState>({ open: false, user: null })
  
  const { deleteUser, isDeleting } = useDeleteUser((userId) => {
    // Optimistic update - hisob o'chmaydi, faqat kompaniyalardan chiqariladi
    mutate(
      (data) => data ? {
        ...data,
        users: data.users.map(u => u.id === userId ? { ...u, memberships: [] } : u)
      } : undefined,
      false
    )
    setDeleteModal({ open: false, user: null })
  })

  const handleTogglePayment = async (workspaceId: string, currentStatus: boolean) => {
    try {
      await api.request(`/api/admin/workspaces/${workspaceId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPaid: !currentStatus })
      })
      toast.success(currentStatus ? 'Trial holatiga o\'tkazildi' : 'Pro holatiga o\'tkazildi')
      mutate()
    } catch (error) {
      toast.error(getAccessErrorMessage(error, 'Yangilashda xatolik'))
    }
  }

  const handleDeleteClick = (user: User) => {
    setDeleteModal({ open: true, user })
  }

  const handleDeleteConfirm = async () => {
    if (deleteModal.user) {
      await deleteUser(deleteModal.user)
    }
  }

  if (isLoading) {
    return <LoadingSkeleton />
  }

  if (isUnauthorized) {
    return <EmptyState />
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-neutral-950 dark:text-neutral-50">Administrator Panel</h1>
          <p className="text-neutral-500 dark:text-neutral-400 text-sm mt-1">Kompaniyalarni va workspace'larni boshqarish</p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => mutate()}
        >
          <RefreshCw className="h-4 w-4" />
          Yangilash
        </Button>
      </div>

      {isError && !isUnauthorized ? (
        <Card className="border-destructive/30 bg-destructive/5 shadow-sm">
          <CardContent className="flex items-center justify-between gap-3 p-4">
            <p className="text-sm text-destructive">Administrator ma&apos;lumotlarini yuklab bo&apos;lmadi</p>
            <Button type="button" variant="outline" onClick={() => mutate()}>
              <RefreshCw className="h-4 w-4" />
              Qayta urinish
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <UserCreateForm 
        smtpConfigured={smtpConfigured} 
        onSuccess={() => mutate()} 
      />
      
      {isError && workspaces.length === 0 ? null : (
        <UserList
          workspaces={workspaces}
          users={users}
          onDelete={handleDeleteClick}
          onTogglePayment={handleTogglePayment}
        />
      )}

      <UserDeleteModal
        state={deleteModal}
        isDeleting={isDeleting}
        onClose={() => setDeleteModal({ open: false, user: null })}
        onConfirm={handleDeleteConfirm}
      />
    </div>
  )
}
