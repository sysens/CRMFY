'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import * as Sentry from '@sentry/nextjs'
import { toast } from 'sonner'
import { api } from '@/lib/client/api'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import {
  fetchServiceTypes,
  fetchUniversitiesForPreference,
  fetchUniversityDetails,
  type ServiceTypeOption,
  type UniversityOption,
  type UniversityDetails,
} from '@/lib/client/entity-preferences'
import { deriveProgramDegreeOptions } from '@/lib/program-degrees'
import { currencyToSelectValue, DEFAULT_CURRENCY_CODE, isSupportedCurrencyInput } from '@/lib/currency'

import type { CustomFieldDefinition, EditableCustomFieldValue } from '../types'

const FETCH_TIMEOUT_MS = 15000

interface UseCreateDealFormOptions {
  /** Ta'lim moduli yoqilmagan bo'lsa universitet/fakultet/dastur tanlovi umuman ishlatilmaydi */
  educationEnabled?: boolean
  /** Workspace asosiy valyutasi (forma uchun boshlang'ich qiymat) */
  defaultCurrency?: string | null
}

export function useCreateDealForm(options: UseCreateDealFormOptions = {}) {
  const { educationEnabled = false, defaultCurrency } = options
  const initialCurrency = currencyToSelectValue(
    isSupportedCurrencyInput(defaultCurrency) ? defaultCurrency : DEFAULT_CURRENCY_CODE,
    DEFAULT_CURRENCY_CODE
  )
  const [title, setTitle] = useState('')
  const [contactName, setContactName] = useState('')
  const [value, setValue] = useState('')
  const [currency, setCurrency] = useState(initialCurrency)
  const [stageId, setStageId] = useState('')
  const [ownerId, setOwnerId] = useState('')
  const [loading, setLoading] = useState(false)
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([])
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, EditableCustomFieldValue>>({})
  const [uploadingFieldId, setUploadingFieldId] = useState<string | null>(null)

  const [serviceTypes, setServiceTypes] = useState<ServiceTypeOption[]>([])
  const [serviceTypeId, setServiceTypeId] = useState('')
  const [universities, setUniversities] = useState<UniversityOption[]>([])
  const [selectedUniversityDetails, setSelectedUniversityDetails] = useState<UniversityDetails | null>(null)
  const [universityId, setUniversityId] = useState('')
  const [facultyId, setFacultyId] = useState('')
  const [programDegree, setProgramDegree] = useState('')
  const [programId, setProgramId] = useState('')

  const selectedServiceType = useMemo(
    () => serviceTypes.find((serviceType) => serviceType.id === serviceTypeId) ?? null,
    [serviceTypeId, serviceTypes]
  )
  const selectedServiceTypeKey = selectedServiceType?.key ?? 'general'
  const isUniversityServiceType = educationEnabled && selectedServiceTypeKey === 'university'
  const faculties = useMemo(
    () => selectedUniversityDetails?.faculties ?? [],
    [selectedUniversityDetails?.faculties]
  )
  const programs = useMemo(
    () => selectedUniversityDetails?.programs ?? [],
    [selectedUniversityDetails?.programs]
  )
  const programDegreeOptions = useMemo(() => deriveProgramDegreeOptions(programs), [programs])
  const programsByDegree = programs.filter((program) => {
    const matchesDegree = programDegree ? program.degree === programDegree : true
    const matchesFaculty = facultyId ? program.facultyId === facultyId : true
    return matchesDegree && matchesFaculty
  })

  useEffect(() => {
    void fetchServiceTypes()
      .then((types) => {
        setServiceTypes(types)
        if (types.length === 0) {
          setServiceTypeId('')
          return
        }
        const general = types.find((serviceType) => serviceType.key === 'general')
        setServiceTypeId((current) => current || general?.id || types[0].id)
      })
      .catch(() => setServiceTypes([]))
  }, [])

  useEffect(() => {
    if (!serviceTypeId) return

    const controller = new AbortController()

    const timeoutId = setTimeout(() => {
      controller.abort()
    }, FETCH_TIMEOUT_MS)

    api.request<{ definitions?: CustomFieldDefinition[] }>(
      `/api/custom-fields/definitions?entityType=deal&serviceTypeKey=${encodeURIComponent(selectedServiceTypeKey)}`,
      {
        signal: controller.signal,
      }
    )
      .then((data: { definitions?: CustomFieldDefinition[] }) => setCustomFields(data.definitions || []))
      .catch((err: unknown) => {
        if (!(err instanceof Error) || err.name !== 'AbortError') {
          Sentry.captureException(err, {
            tags: { component: 'CreateDealModal', action: 'fetch-custom-fields' },
          })
          setCustomFields([])
          toast.error("Maxsus maydonlarni yuklashda xatolik")
        }
      })
      .finally(() => clearTimeout(timeoutId))

    return () => {
      controller.abort()
      clearTimeout(timeoutId)
    }
  }, [selectedServiceTypeKey, serviceTypeId])

  useEffect(() => {
    if (!isUniversityServiceType) {
      setUniversities([])
      setSelectedUniversityDetails(null)
      setUniversityId('')
      setFacultyId('')
      setProgramDegree('')
      setProgramId('')
      return
    }

    void fetchUniversitiesForPreference()
      .then((items) => setUniversities(items))
      .catch(() => setUniversities([]))
  }, [isUniversityServiceType])

  useEffect(() => {
    if (!isUniversityServiceType || !universityId) {
      setSelectedUniversityDetails(null)
      setFacultyId('')
      setProgramDegree('')
      setProgramId('')
      return
    }

    setFacultyId('')
    setProgramDegree('')
    setProgramId('')
    void fetchUniversityDetails(universityId)
      .then((details) => setSelectedUniversityDetails(details))
      .catch(() => setSelectedUniversityDetails(null))
  }, [isUniversityServiceType, universityId])

  useEffect(() => {
    setProgramId('')
  }, [programDegree])

  const setCustomFieldValue = useCallback((fieldId: string, fieldValue: EditableCustomFieldValue) => {
    setCustomFieldValues((prev) => ({ ...prev, [fieldId]: fieldValue }))
  }, [])

  const handleFileUpload = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>, fieldId: string) => {
      const file = e.target.files?.[0]
      if (!file) return

      const formData = new FormData()
      formData.append('file', file)

      try {
        setUploadingFieldId(fieldId)
        const res = await fetchWithCsrf('/api/upload', {
          method: 'POST',
          body: formData,
        })
        if (res.ok) {
          const data = await res.json()
          setCustomFieldValues((prev) => ({ ...prev, [fieldId]: { url: data.url, text: data.text } }))
        } else {
          toast.error('Fayl yuklashda xatolik')
        }
      } catch (err) {
        Sentry.captureException(err, {
          tags: { component: 'CreateDealModal', action: 'upload-file' },
          extra: { fileName: file.name, fileSize: file.size },
        })
        toast.error('Fayl yuklashda xatolik')
      } finally {
        setUploadingFieldId(null)
      }
    },
    []
  )

  const resetForm = useCallback(() => {
    setTitle('')
    setContactName('')
    setValue('')
    setCurrency(initialCurrency)
    setStageId('')
    setOwnerId('')
    setCustomFieldValues({})
    setUniversityId('')
    setFacultyId('')
    setProgramDegree('')
    setProgramId('')
  }, [initialCurrency])

  return {
    title,
    setTitle,
    contactName,
    setContactName,
    value,
    setValue,
    currency,
    setCurrency,
    stageId,
    setStageId,
    ownerId,
    setOwnerId,
    loading,
    setLoading,
    customFields,
    customFieldValues,
    setCustomFieldValue,
    uploadingFieldId,
    handleFileUpload,
    resetForm,
    serviceTypes,
    serviceTypeId,
    setServiceTypeId,
    selectedServiceTypeKey,
    isUniversityServiceType,
    universities,
    universityId,
    setUniversityId,
    faculties,
    facultyId,
    setFacultyId,
    programDegreeOptions,
    programDegree,
    setProgramDegree,
    programsByDegree,
    programId,
    setProgramId,
  }
}
