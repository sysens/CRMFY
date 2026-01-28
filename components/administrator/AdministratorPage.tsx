'use client'

import { useState } from 'react'
import dynamic from 'next/dynamic'
import { toast } from 'sonner'
import { useUsers } from './hooks/useUsers'
import { useDeleteUser } from './hooks/useDeleteUser'
import { LoadingSkeleton } from './LoadingSkeleton'
import { EmptyState } from './EmptyState'
import { UserList } from './UserList'
import { UserCreateForm } from './UserCreateForm'
import { User, DeleteModalState } from './types'

// Phase 3: Code Splitting - Dynamic imports for modals
const UserDeleteModal = dynamic(
  () => import('./UserDeleteModal').then(mod => ({ default: mod.UserDeleteModal })),
  { 
    ssr: false,
    loading: () => null
  }
)

export function AdministratorPage() {
  const { users, smtpConfigured, isLoading, isUnauthorized, mutate } = useUsers()
  const [deleteModal, setDeleteModal] = useState<DeleteModalState>({ open: false, user: null })
  
  const { deleteUser, isDeleting } = useDeleteUser((userId) => {
    // Optimistic update - remove user from list immediately
    mutate(
      (data) => data ? {
        ...data,
        users: data.users.filter(u => u.id !== userId)
      } : undefined,
      false
    )
    setDeleteModal({ open: false, user: null })
  })

  const handleTogglePayment = async (workspaceId: string, currentStatus: boolean) => {
    try {
      const res = await fetch(`/api/admin/workspaces/${workspaceId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPaid: !currentStatus })
      })
      
      if (res.ok) {
        toast.success(currentStatus ? 'Trial holatiga o\'tkazildi' : 'Pro holatiga o\'tkazildi')
        // Revalidate data
        mutate()
      } else {
        toast.error('Yangilashda xatolik')
      }
    } catch {
      toast.error('Yangilashda xatolik')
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
          <h1 className="text-2xl font-bold text-foreground">System Control Panel</h1>
          <p className="text-muted-foreground text-sm mt-1">Foydalanuvchilarni va workspace'larni boshqarish</p>
        </div>
        <button 
          onClick={() => mutate()}
          className="inline-flex items-center gap-2 px-4 py-2 border border-input text-sm font-medium rounded-lg text-foreground bg-background hover:bg-accent hover:text-accent-foreground transition-colors"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          Yangilash
        </button>
      </div>

      <UserCreateForm 
        smtpConfigured={smtpConfigured} 
        onSuccess={() => mutate()} 
      />
      
      <UserList 
        users={users}
        onDelete={handleDeleteClick}
        onTogglePayment={handleTogglePayment}
      />

      <UserDeleteModal
        state={deleteModal}
        isDeleting={isDeleting}
        onClose={() => setDeleteModal({ open: false, user: null })}
        onConfirm={handleDeleteConfirm}
      />
    </div>
  )
}
