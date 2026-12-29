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
      toast.success('Foydalanuvchi workspace\'lardan chiqarildi va bloklandi')
      onSuccess(user.id)
      return true
    } catch (error) {
      // 409: foydalanuvchi a'zolari bor workspace'ning yagona administratori
      toast.error(error instanceof Error && error.message ? error.message : 'O\'chirishda xatolik')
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
