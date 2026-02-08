'use client'

import { useState, useEffect, useCallback } from 'react'
import { api, ApiError } from '@/lib/client/api'
import { toast } from 'sonner'
import type { University, Faculty, Program } from './types'

export type CreateUniversityPayload = {
  name: string
  description?: string | null
  faculties?: string[]
  programs?: Array<{
    name: string
    degree: string
    language?: string
    durationYears?: number
    tuitionFee?: number | null
    currency?: string
  }>
}

export function useUniversities() {
  const [universities, setUniversities] = useState<University[]>([])
  const [loading, setLoading] = useState(true)

  const fetchUniversities = useCallback(async () => {
    try {
      const res = await fetch('/api/universities?includeInactive=true')
      const data = await res.json()
      setUniversities(data.universities || [])
    } catch {
      toast.error('Universitetlarni yuklashda xatolik')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchUniversities()
  }, [fetchUniversities])

  const handleCreate = useCallback(async (formData: FormData) => {
    const body = {
      name: formData.get('name'),
      description: formData.get('description') || null,
    }
    try {
      await api.request('/api/universities', { method: 'POST', body: JSON.stringify(body) })
      toast.success('Universitet qo\'shildi')
      await fetchUniversities()
      return true
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Xatolik yuz berdi')
      return false
    }
  }, [fetchUniversities])

  const handleCreateWithDetails = useCallback(async (payload: CreateUniversityPayload) => {
    const { name, description, faculties = [], programs = [] } = payload
    try {
      const res = await api.request<{ university: { id: string } }>('/api/universities', {
        method: 'POST',
        body: JSON.stringify({ name, description: description ?? null }),
      })
      const universityId = res?.university?.id
      if (!universityId) {
        toast.error('Universitet yaratildi, lekin ID olinmadi')
        await fetchUniversities()
        return true
      }
      for (const facultyName of faculties) {
        const trimmed = facultyName.trim()
        if (trimmed) {
          await api.request(`/api/universities/${universityId}/faculties`, {
            method: 'POST',
            body: JSON.stringify({ name: trimmed }),
          })
        }
      }
      for (const prog of programs) {
        if (prog.name?.trim() && prog.degree) {
          await api.request(`/api/universities/${universityId}/programs`, {
            method: 'POST',
            body: JSON.stringify({
              name: prog.name.trim(),
              degree: prog.degree,
              language: prog.language ?? 'Turkish',
              durationYears: prog.durationYears ?? 4,
              tuitionFee: prog.tuitionFee ?? null,
              currency: prog.currency ?? 'USD',
            }),
          })
        }
      }
      toast.success('Universitet, fakultetlar va dasturlar qo\'shildi')
      await fetchUniversities()
      return true
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Xatolik yuz berdi')
      return false
    }
  }, [fetchUniversities])

  const handleUpdate = useCallback(async (id: string, formData: FormData) => {
    const body = {
      name: formData.get('name'),
      description: formData.get('description') || null,
    }
    try {
      await api.request(`/api/universities/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
      toast.success('Universitet yangilandi')
      await fetchUniversities()
      return true
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Xatolik yuz berdi')
      return false
    }
  }, [fetchUniversities])

  const handleDelete = useCallback(async (id: string) => {
    if (!confirm('Universitetni o\'chirishni xohlaysizmi?')) return
    try {
      await api.request(`/api/universities/${id}`, { method: 'DELETE' })
      toast.success('Universitet o\'chirildi')
      await fetchUniversities()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Xatolik yuz berdi')
    }
  }, [fetchUniversities])

  const handleAddFaculty = useCallback(async (universityId: string, formData: FormData) => {
    const name = (formData.get('name') as string)?.trim()
    if (!name) return false
    try {
      await api.request(`/api/universities/${universityId}/faculties`, {
        method: 'POST',
        body: JSON.stringify({ name }),
      })
      toast.success('Fakultet qo\'shildi')
      await fetchUniversities()
      return true
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Xatolik yuz berdi')
      return false
    }
  }, [fetchUniversities])

  const handleUpdateFaculty = useCallback(async (universityId: string, facultyId: string, formData: FormData) => {
    const name = (formData.get('name') as string)?.trim()
    if (!name) return false
    try {
      await api.request(`/api/universities/${universityId}/faculties/${facultyId}`, {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      })
      toast.success('Fakultet yangilandi')
      await fetchUniversities()
      return true
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Xatolik yuz berdi')
      return false
    }
  }, [fetchUniversities])

  const handleDeleteFaculty = useCallback(async (universityId: string, facultyId: string, onSuccess?: () => void) => {
    if (!confirm('Fakultetni o\'chirishni xohlaysizmi?')) return
    try {
      await api.request(`/api/universities/${universityId}/faculties/${facultyId}`, { method: 'DELETE' })
      toast.success('Fakultet o\'chirildi')
      await fetchUniversities()
      onSuccess?.()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Xatolik yuz berdi')
    }
  }, [fetchUniversities])

  const handleAddProgram = useCallback(async (universityId: string, formData: FormData) => {
    const name = (formData.get('name') as string)?.trim()
    const degree = formData.get('degree') as string
    if (!name || !degree) return false
    const language = (formData.get('language') as string) || 'Turkish'
    const durationYears = parseInt(formData.get('durationYears') as string, 10) || 4
    const tuitionFeeRaw = formData.get('tuitionFee') as string
    const tuitionFee = tuitionFeeRaw ? parseInt(tuitionFeeRaw, 10) : null
    const currency = (formData.get('currency') as string) || 'USD'
    try {
      await api.request(`/api/universities/${universityId}/programs`, {
        method: 'POST',
        body: JSON.stringify({ name, degree, language, durationYears, tuitionFee, currency }),
      })
      toast.success('Dastur qo\'shildi')
      await fetchUniversities()
      return true
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Xatolik yuz berdi')
      return false
    }
  }, [fetchUniversities])

  const handleUpdateProgram = useCallback(async (
    universityId: string,
    programId: string,
    formData: FormData
  ) => {
    const name = (formData.get('name') as string)?.trim()
    const degree = (formData.get('degree') as string)?.trim()
    if (!name || !degree) return false
    const language = (formData.get('language') as string)?.trim() || 'Turkish'
    const durationYearsRaw = (formData.get('durationYears') as string)?.trim()
    const durationYearsNum = durationYearsRaw ? parseInt(durationYearsRaw, 10) : NaN
    const durationYears = Number.isNaN(durationYearsNum) || durationYearsNum < 1 || durationYearsNum > 10 ? undefined : durationYearsNum
    const tuitionFeeRaw = (formData.get('tuitionFee') as string)?.trim()
    const tuitionFee = tuitionFeeRaw === '' || tuitionFeeRaw === undefined ? null : parseInt(tuitionFeeRaw, 10)
    const currency = (formData.get('currency') as string)?.trim() || 'USD'
    const body: Record<string, unknown> = { name, degree, language, currency }
    if (durationYears !== undefined) body.durationYears = durationYears
    body.tuitionFee = Number.isNaN(tuitionFee as number) ? null : tuitionFee
    try {
      await api.request(`/api/universities/${universityId}/programs/${programId}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      })
      toast.success('Dastur yangilandi')
      await fetchUniversities()
      return true
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Xatolik yuz berdi')
      return false
    }
  }, [fetchUniversities])

  const handleDeleteProgram = useCallback(async (universityId: string, programId: string, onSuccess?: () => void) => {
    if (!confirm('Dasturni o\'chirishni xohlaysizmi? Ariza qilingan dasturlar o\'chirilmaydi.')) return
    try {
      await api.request(`/api/universities/${universityId}/programs/${programId}`, { method: 'DELETE' })
      toast.success('Dastur o\'chirildi')
      await fetchUniversities()
      onSuccess?.()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Xatolik yuz berdi')
    }
  }, [fetchUniversities])

  return {
    universities,
    loading,
    fetchUniversities,
    handleCreate,
    handleCreateWithDetails,
    handleUpdate,
    handleDelete,
    handleAddFaculty,
    handleUpdateFaculty,
    handleDeleteFaculty,
    handleAddProgram,
    handleUpdateProgram,
    handleDeleteProgram,
  }
}

// Fix: handleUpdate references setEditingUniversity which doesn't exist in hook - remove that line