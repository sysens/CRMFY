import { useState } from 'react'
import { toast } from 'sonner'
import { CreationResult } from '../types'

interface CreateUserData {
  email: string
  name: string
  hasBranches: boolean
}

export function useCreateUser(onSuccess: () => void) {
  const [isCreating, setIsCreating] = useState(false)
  const [creationResult, setCreationResult] = useState<CreationResult | null>(null)

  const createUser = async (data: CreateUserData) => {
    setIsCreating(true)
    setCreationResult(null)
    
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      })
      
      const contentType = res.headers.get('content-type')
      if (!contentType || !contentType.includes('application/json')) {
        throw new Error(`Server xatosi (status: ${res.status})`)
      }

      const responseData = await res.json()
      if (!res.ok) throw new Error(responseData.error || 'Failed to create user')
      
      setCreationResult({ 
        success: true, 
        magicLink: responseData.magicLink, 
        warning: responseData.warning 
      })
      toast.success('Foydalanuvchi muvaffaqiyatli yaratildi!')
      onSuccess()
      
      return responseData
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Xatolik yuz berdi'
      toast.error(errorMessage)
      throw err
    } finally {
      setIsCreating(false)
    }
  }

  return {
    createUser,
    isCreating,
    creationResult,
    resetResult: () => setCreationResult(null),
  }
}
