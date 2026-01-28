import { useState } from 'react'
import { toast } from 'sonner'
import { User } from '../types'

export function useDeleteUser(onSuccess: (userId: string) => void) {
  const [isDeleting, setIsDeleting] = useState(false)

  const deleteUser = async (user: User) => {
    setIsDeleting(true)
    
    try {
      const res = await fetch(`/api/admin/workspaces/${user.id}?type=user`, {
        method: 'DELETE'
      })
      
      if (res.ok) {
        toast.success('Foydalanuvchi o\'chirildi')
        onSuccess(user.id)
        return true
      } else {
        const data = await res.json()
        toast.error(data.error || 'O\'chirishda xatolik')
        return false
      }
    } catch (err) {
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
