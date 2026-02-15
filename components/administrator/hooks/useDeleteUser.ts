import { useState } from 'react'
import { toast } from 'sonner'
import { User } from '../types'
import { api } from '@/lib/client/api'

export function useDeleteUser(onSuccess: (userId: string) => void) {
  const [isDeleting, setIsDeleting] = useState(false)

  const deleteUser = async (user: User) => {
    setIsDeleting(true)
    
    try {
      await api.request(`/api/admin/workspaces/${user.id}?type=user`, {
        method: 'DELETE'
      })
      toast.success('Foydalanuvchi o\'chirildi')
      onSuccess(user.id)
      return true
    } catch {
      toast.error('O\'chirishda xatolik')
      return false
    } finally {
      setIsDeleting(false)
    }
  }

  return {
    deleteUser,
    isDeleting,
  }
}
