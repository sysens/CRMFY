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
type MeResponse = {
  membership?: {
    role?: string | null
  }
}

type PermissionsResponse = {
  permissions?: PermissionMatrix
}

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

function sortUniversities(universities: University[]): University[] {
  return [...universities].sort((left, right) => left.name.localeCompare(right.name))
}

function upsertUniversity(universities: University[], university: University): University[] {
  const existingIndex = universities.findIndex((item) => item.id === university.id)
  if (existingIndex === -1) {
    return sortUniversities([...universities, university])
  }

  return universities.map((item) => (item.id === university.id ? university : item))
}

function removeUniversity(universities: University[], universityId: string): University[] {
  return universities.filter((item) => item.id !== universityId)
}

function sortProgramDegrees(degrees: ProgramDegreeOption[]): ProgramDegreeOption[] {
  return [...degrees].sort((left, right) => {
    if (left.order !== right.order) {
      return left.order - right.order
    }

    return left.name.localeCompare(right.name)
  })
}

function upsertProgramDegree(
  degrees: ProgramDegreeOption[],
  degree: ProgramDegreeOption
): ProgramDegreeOption[] {
  const nextDegrees = degrees.some((item) => item.id === degree.id)
    ? degrees.map((item) => (item.id === degree.id ? degree : item))
    : [...degrees, degree]

  return sortProgramDegrees(nextDegrees)
}

function removeProgramDegree(degrees: ProgramDegreeOption[], degreeId: string): ProgramDegreeOption[] {
  return degrees.filter((item) => item.id !== degreeId)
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
      api.request<MeResponse>('/api/me'),
      api.request<PermissionsResponse>('/api/me/permissions'),
    ])

    return mapPermissions(
      meData.membership?.role === 'admin',
      permissionData.permissions
    )
  }, [])

  const loadUniversities = useCallback(async () => {
    const data = await api.request<{ universities?: University[] }>(
      '/api/universities?includeInactive=true&summary=true'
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

  const refreshUniversityById = useCallback(
    async (universityId: string) => {
      const data = await api.request<{ university: University }>(`/api/universities/${universityId}`)
      setUniversities((prev) => upsertUniversity(prev, data.university))
      return data.university
    },
    []
  )

  const handleCreate = useCallback(async (payload: CreateUniversityPayload) => {
    try {
      const data = await api.request<{ university: University }>('/api/universities', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      setError(null)
      setUniversities((prev) => upsertUniversity(prev, data.university))
      toast.success("Universitet muvaffaqiyatli qo'shildi")
      return true
    } catch (error) {
      const message = getErrorMessage(error, "Universitetni yaratib bo'lmadi")
      setError(message)
      toast.error(message)
      return false
    }
  }, [])

  const handleUpdate = useCallback(
    async (id: string, payload: UpdateUniversityPayload) => {
      try {
        const data = await api.request<{ university: University }>(`/api/universities/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        setError(null)
        setUniversities((prev) => upsertUniversity(prev, data.university))
        toast.success('Universitet yangilandi')
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Universitetni yangilab bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    []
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
        setUniversities((prev) => removeUniversity(prev, id))
        toast.success("Universitet o'chirildi")
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Universitetni o'chirib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [confirmAsync]
  )

  const handleAddFaculty = useCallback(
    async (universityId: string, payload: FacultyPayload) => {
      try {
        await api.request(`/api/universities/${universityId}/faculties`, {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        setError(null)
        await refreshUniversityById(universityId)
        toast.success("Fakultet qo'shildi")
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Fakultetni qo'shib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [refreshUniversityById]
  )

  const handleUpdateFaculty = useCallback(
    async (universityId: string, facultyId: string, payload: FacultyPayload) => {
      try {
        await api.request(`/api/universities/${universityId}/faculties/${facultyId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        setError(null)
        await refreshUniversityById(universityId)
        toast.success('Fakultet yangilandi')
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Fakultetni yangilab bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [refreshUniversityById]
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
        await refreshUniversityById(universityId)
        toast.success("Fakultet o'chirildi")
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Fakultetni o'chirib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [confirmAsync, refreshUniversityById]
  )

  const handleAddProgram = useCallback(
    async (universityId: string, payload: ProgramPayload) => {
      try {
        await api.request(`/api/universities/${universityId}/programs`, {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        setError(null)
        await refreshUniversityById(universityId)
        toast.success("Dastur qo'shildi")
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Dasturni qo'shib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [refreshUniversityById]
  )

  const handleUpdateProgram = useCallback(
    async (universityId: string, programId: string, payload: ProgramPayload) => {
      try {
        await api.request(`/api/universities/${universityId}/programs/${programId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        setError(null)
        await refreshUniversityById(universityId)
        toast.success('Dastur yangilandi')
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Dasturni yangilab bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [refreshUniversityById]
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
        await refreshUniversityById(universityId)
        toast.success("Dastur o'chirildi")
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Dasturni o'chirib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [confirmAsync, refreshUniversityById]
  )

  const handleCreateProgramGroup = useCallback(
    async (universityId: string, payload: ProgramGroupPayload) => {
      try {
        await api.request(`/api/universities/${universityId}/program-groups`, {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        setError(null)
        await refreshUniversityById(universityId)
        toast.success("Dastur qo'shildi")
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Dasturni qo'shib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [refreshUniversityById]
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
        await refreshUniversityById(universityId)
        toast.success('Dastur yangilandi')
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Dasturni yangilab bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [refreshUniversityById]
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
        await refreshUniversityById(universityId)
        toast.success("Dastur o'chirildi")
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Dasturni o'chirib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [confirmAsync, refreshUniversityById]
  )

  const handleCreateProgramDegree = useCallback(
    async (name: string) => {
      try {
        const data = await api.request<{ degree: ProgramDegreeOption }>('/api/program-degrees', {
          method: 'POST',
          body: JSON.stringify({ name }),
        })
        setError(null)
        setProgramDegrees((prev) => upsertProgramDegree(prev, data.degree))
        toast.success("Daraja qo'shildi")
        return data.degree
      } catch (error) {
        const message = getErrorMessage(error, "Darajani qo'shib bo'lmadi")
        setError(message)
        toast.error(message)
        return null
      }
    },
    []
  )

  const handleUpdateProgramDegree = useCallback(
    async (id: string, name: string) => {
      try {
        const previousDegree = programDegrees.find((item) => item.id === id)
        const data = await api.request<{ degree: ProgramDegreeOption }>(`/api/program-degrees/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name }),
        })
        setError(null)
        setProgramDegrees((prev) => upsertProgramDegree(prev, data.degree))
        if (previousDegree && previousDegree.name !== data.degree.name) {
          setUniversities((prev) =>
            prev.map((university) => ({
              ...university,
              programs: university.programs.map((program) =>
                program.degree === previousDegree.name
                  ? { ...program, degree: data.degree.name }
                  : program
              ),
            }))
          )
        }
        toast.success('Daraja yangilandi')
        return data.degree
      } catch (error) {
        const message = getErrorMessage(error, "Darajani yangilab bo'lmadi")
        setError(message)
        toast.error(message)
        return null
      }
    },
    [programDegrees]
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
        setProgramDegrees((prev) => removeProgramDegree(prev, id))
        toast.success("Daraja o'chirildi")
        return true
      } catch (error) {
        const message = getErrorMessage(error, "Darajani o'chirib bo'lmadi")
        setError(message)
        toast.error(message)
        return false
      }
    },
    [confirmAsync]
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
    refreshUniversityById,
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
