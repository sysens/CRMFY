'use client'

import { useCallback, useEffect, useState } from 'react'

import { api, ApiError } from '@/lib/client/api'
import { toast } from 'sonner'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'

import type {
  CreateUniversityPayload,
  FacultyPayload,
  ProgramGroupPayload,
  ProgramGroupUpdatePayload,
  ProgramPayload,
  ProgramDegreeOption,
  University,
  UniversityCustomFieldDefinition,
  UniversityPermissions,
  UpdateUniversityPayload,
} from './types'

type PermissionMatrix = Record<string, Record<string, boolean>>

const EMPTY_PERMISSIONS: UniversityPermissions = {
  canView: false,
  canCreate: false,
  canEdit: false,
  canDelete: false,
  canViewApplications: false,
}

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback
}

function mapPermissions(
  isAdmin: boolean,
  permissions: PermissionMatrix | undefined
): UniversityPermissions {
  if (isAdmin) {
    return {
      canView: true,
      canCreate: true,
      canEdit: true,
      canDelete: true,
      canViewApplications: true,
    }
  }

  return {
    canView: Boolean(permissions?.universities?.view),
    canCreate: Boolean(permissions?.universities?.create),
    canEdit: Boolean(permissions?.universities?.edit),
    canDelete: Boolean(permissions?.universities?.delete),
    canViewApplications: Boolean(permissions?.applications?.view),
  }
}

export function useUniversities() {
  const { confirmAsync } = useConfirmDialog()
  const [universities, setUniversities] = useState<University[]>([])
  const [programDegrees, setProgramDegrees] = useState<ProgramDegreeOption[]>([])
  const [customFieldDefinitions, setCustomFieldDefinitions] = useState<
    UniversityCustomFieldDefinition[]
  >([])
  const [permissions, setPermissions] = useState<UniversityPermissions>(EMPTY_PERMISSIONS)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadPermissions = useCallback(async () => {
    const [meData, permissionData] = await Promise.all([
      api.request<{ membership?: { role?: string | null } }>('/api/me'),
      api
        .request<{ permissions?: PermissionMatrix }>('/api/me/permissions')
        .catch(() => ({ permissions: {} })),
    ])

    return mapPermissions(
      meData.membership?.role === 'admin',
      permissionData.permissions
    )
  }, [])

  const loadUniversities = useCallback(async () => {
    const data = await api.request<{ universities?: University[] }>(
      '/api/universities?includeInactive=true'
    )
    return Array.isArray(data.universities) ? data.universities : []
  }, [])

  const loadCustomFieldDefinitions = useCallback(async () => {
    const data = await api.request<{ definitions?: UniversityCustomFieldDefinition[] }>(
      '/api/custom-fields/definitions?entityType=university&serviceTypeKey=university'
    )
    return Array.isArray(data.definitions) ? data.definitions : []
  }, [])

  const loadProgramDegrees = useCallback(async () => {
    const data = await api.request<{ degrees?: ProgramDegreeOption[] }>('/api/program-degrees')
    return Array.isArray(data.degrees) ? data.degrees : []
  }, [])

  const hydrate = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setLoading(true)
    } else {
      setRefreshing(true)
    }
    setError(null)

    try {
      const nextPermissions = await loadPermissions()
      setPermissions(nextPermissions)

      if (!nextPermissions.canView) {
        setUniversities([])
        setProgramDegrees([])
        setCustomFieldDefinitions([])
        setError("Bu bo'limga kirish huquqingiz yo'q.")
        return
      }

      const [universityList, definitions, degreeOptions] = await Promise.all([
        loadUniversities(),
        loadCustomFieldDefinitions(),
        loadProgramDegrees(),
      ])

      setUniversities(universityList)
      setProgramDegrees(degreeOptions)
      setCustomFieldDefinitions(definitions)
    } catch (loadError) {
      const message = getErrorMessage(loadError, "Universitetlarni yuklashda xatolik")
      setError(message)
      setUniversities([])
      setProgramDegrees([])
      setCustomFieldDefinitions([])
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [loadCustomFieldDefinitions, loadPermissions, loadProgramDegrees, loadUniversities])

  useEffect(() => {
    void hydrate()
  }, [hydrate])

  const refreshUniversities = useCallback(async () => {
    if (!permissions.canView) return

    try {
      const [universityList, degreeOptions] = await Promise.all([
        loadUniversities(),
        loadProgramDegrees(),
      ])
      setError(null)
      setUniversities(universityList)
      setProgramDegrees(degreeOptions)
    } catch (loadError) {
      const message = getErrorMessage(loadError, "Universitetlarni yangilashda xatolik")
      setError(message)
      toast.error(message)
    }
  }, [loadProgramDegrees, loadUniversities, permissions.canView])

  const handleCreate = useCallback(async (payload: CreateUniversityPayload) => {
    try {
      await api.request<{ university: University }>('/api/universities', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      setError(null)
      toast.success("Universitet muvaffaqiyatli qo'shildi")
      await refreshUniversities()
      return true
    } catch (error) {
      const message = getErrorMessage(error, "Universitetni yaratib bo'lmadi")
      setError(message)
      toast.error(message)
      return false
    }
  }, [refreshUniversities])

  const handleUpdate = useCallback(
    async (id: string, payload: UpdateUniversityPayload) => {
      try {
        await api.request<{ university: University }>(`/api/universities/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        setError(null)
        toast.success('Universitet yangilandi')
        await refreshUniversities()
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Universitetni yangilab bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [refreshUniversities]
  )

  const handleDelete = useCallback(
    async (id: string) => {
      const confirmed = await confirmAsync({
        title: "Universitetni o'chirish",
        message: "Universitetni o'chirishni xohlaysizmi?",
        confirmLabel: "O'chirish",
        cancelLabel: "Bekor qilish",
        variant: "destructive",
      })
      if (!confirmed) {
        return false
      }

      try {
        await api.request(`/api/universities/${id}`, { method: 'DELETE' })
        setError(null)
        toast.success("Universitet o'chirildi")
        await refreshUniversities()
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Universitetni o'chirib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [confirmAsync, refreshUniversities]
  )

  const handleAddFaculty = useCallback(
    async (universityId: string, payload: FacultyPayload) => {
      try {
        await api.request(`/api/universities/${universityId}/faculties`, {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        setError(null)
        toast.success("Fakultet qo'shildi")
        await refreshUniversities()
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Fakultetni qo'shib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [refreshUniversities]
  )

  const handleUpdateFaculty = useCallback(
    async (universityId: string, facultyId: string, payload: FacultyPayload) => {
      try {
        await api.request(`/api/universities/${universityId}/faculties/${facultyId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        setError(null)
        toast.success('Fakultet yangilandi')
        await refreshUniversities()
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Fakultetni yangilab bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [refreshUniversities]
  )

  const handleDeleteFaculty = useCallback(
    async (universityId: string, facultyId: string) => {
      const confirmed = await confirmAsync({
        title: "Fakultetni o'chirish",
        message: "Fakultetni o'chirishni xohlaysizmi?",
        confirmLabel: "O'chirish",
        cancelLabel: "Bekor qilish",
        variant: "destructive",
      })
      if (!confirmed) {
        return false
      }

      try {
        await api.request(`/api/universities/${universityId}/faculties/${facultyId}`, {
          method: 'DELETE',
        })
        setError(null)
        toast.success("Fakultet o'chirildi")
        await refreshUniversities()
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Fakultetni o'chirib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [confirmAsync, refreshUniversities]
  )

  const handleAddProgram = useCallback(
    async (universityId: string, payload: ProgramPayload) => {
      try {
        await api.request(`/api/universities/${universityId}/programs`, {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        setError(null)
        toast.success("Dastur qo'shildi")
        await refreshUniversities()
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Dasturni qo'shib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [refreshUniversities]
  )

  const handleUpdateProgram = useCallback(
    async (universityId: string, programId: string, payload: ProgramPayload) => {
      try {
        await api.request(`/api/universities/${universityId}/programs/${programId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        setError(null)
        toast.success('Dastur yangilandi')
        await refreshUniversities()
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Dasturni yangilab bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [refreshUniversities]
  )

  const handleDeleteProgram = useCallback(
    async (universityId: string, programId: string) => {
      const confirmed = await confirmAsync({
        title: "Dasturni o'chirish",
        message: "Dasturni o'chirishni xohlaysizmi? Bog'langan arizalar bo'lsa o'chirib bo'lmaydi.",
        confirmLabel: "O'chirish",
        cancelLabel: "Bekor qilish",
        variant: "destructive",
      })
      if (!confirmed) {
        return false
      }

      try {
        await api.request(`/api/universities/${universityId}/programs/${programId}`, {
          method: 'DELETE',
        })
        setError(null)
        toast.success("Dastur o'chirildi")
        await refreshUniversities()
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Dasturni o'chirib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [confirmAsync, refreshUniversities]
  )

  const handleCreateProgramGroup = useCallback(
    async (universityId: string, payload: ProgramGroupPayload) => {
      try {
        await api.request(`/api/universities/${universityId}/program-groups`, {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        setError(null)
        toast.success("Dastur qo'shildi")
        await refreshUniversities()
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Dasturni qo'shib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [refreshUniversities]
  )

  const handleUpdateProgramGroup = useCallback(
    async (
      universityId: string,
      representativeProgramId: string,
      payload: ProgramGroupUpdatePayload
    ) => {
      try {
        await api.request(
          `/api/universities/${universityId}/program-groups/${representativeProgramId}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          }
        )
        setError(null)
        toast.success('Dastur yangilandi')
        await refreshUniversities()
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Dasturni yangilab bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [refreshUniversities]
  )

  const handleDeleteProgramGroup = useCallback(
    async (
      universityId: string,
      representativeProgramId: string,
      sourceProgramIds: string[]
    ) => {
      const confirmed = await confirmAsync({
        title: "Dasturni o'chirish",
        message: "Dasturni o'chirishni xohlaysizmi? Bog'langan arizalar bo'lsa o'chirib bo'lmaydi.",
        confirmLabel: "O'chirish",
        cancelLabel: "Bekor qilish",
        variant: "destructive",
      })
      if (!confirmed) {
        return false
      }

      try {
        await api.request(
          `/api/universities/${universityId}/program-groups/${representativeProgramId}`,
          {
            method: 'DELETE',
            body: JSON.stringify({ sourceProgramIds }),
          }
        )
        setError(null)
        toast.success("Dastur o'chirildi")
        await refreshUniversities()
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Dasturni o'chirib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [confirmAsync, refreshUniversities]
  )

  const handleCreateProgramDegree = useCallback(
    async (name: string) => {
      try {
        const data = await api.request<{ degree: ProgramDegreeOption }>('/api/program-degrees', {
          method: 'POST',
          body: JSON.stringify({ name }),
        })
        setError(null)
        toast.success("Daraja qo'shildi")
        await refreshUniversities()
        return data.degree
      } catch (error) {
        const message = getErrorMessage(error, "Darajani qo'shib bo'lmadi")
        setError(message)
        toast.error(message)
        return null
      }
    },
    [refreshUniversities]
  )

  const handleUpdateProgramDegree = useCallback(
    async (id: string, name: string) => {
      try {
        const data = await api.request<{ degree: ProgramDegreeOption }>(`/api/program-degrees/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name }),
        })
        setError(null)
        toast.success('Daraja yangilandi')
        await refreshUniversities()
        return data.degree
      } catch (error) {
        const message = getErrorMessage(error, "Darajani yangilab bo'lmadi")
        setError(message)
        toast.error(message)
        return null
      }
    },
    [refreshUniversities]
  )

  const handleDeleteProgramDegree = useCallback(
    async (id: string) => {
      const confirmed = await confirmAsync({
        title: "Darajani o'chirish",
        message: "Darajani o'chirishni xohlaysizmi?",
        confirmLabel: "O'chirish",
        cancelLabel: "Bekor qilish",
        variant: "destructive",
      })
      if (!confirmed) {
        return false
      }

      try {
        await api.request(`/api/program-degrees/${id}`, {
          method: 'DELETE',
        })
        setError(null)
        toast.success("Daraja o'chirildi")
        await refreshUniversities()
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Darajani o'chirib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [confirmAsync, refreshUniversities]
  )

  return {
    universities,
    programDegrees,
    customFieldDefinitions,
    permissions,
    loading,
    refreshing,
    error,
    refresh: () => hydrate({ silent: true }),
    handleCreate,
    handleUpdate,
    handleDelete,
    handleAddFaculty,
    handleUpdateFaculty,
    handleDeleteFaculty,
    handleCreateProgramDegree,
    handleUpdateProgramDegree,
    handleDeleteProgramDegree,
    handleAddProgram,
    handleUpdateProgram,
    handleDeleteProgram,
    handleCreateProgramGroup,
    handleUpdateProgramGroup,
    handleDeleteProgramGroup,
  }
}
