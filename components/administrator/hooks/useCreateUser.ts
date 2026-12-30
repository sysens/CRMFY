import { useState } from 'react'
import { toast } from 'sonner'
import { CreationResult } from '../types'
import { api } from '@/lib/client/api'

interface CreateUserData {
  email: string
  companyName: string
  hasBranches: boolean
  industry: string
  timezone: string
  defaultCurrency: string
}

export function useCreateUser(onSuccess: () => void) {
  const [isCreating, setIsCreating] = useState(false)
  const [creationResult, setCreationResult] = useState<CreationResult | null>(null)

  const createUser = async (data: CreateUserData) => {
    setIsCreating(true)
    setCreationResult(null)
    
    try {
      const responseData = await api.request<{ success: boolean; magicLink?: string; warning?: string; userId?: string }>('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      })
      
      setCreationResult({ 
        success: true, 
        magicLink: responseData.magicLink, 
        warning: responseData.warning 
      })
      toast.success('Kompaniya muvaffaqiyatli yaratildi!')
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
