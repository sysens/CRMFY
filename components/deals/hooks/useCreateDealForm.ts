'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import * as Sentry from '@sentry/nextjs'
import { toast } from 'sonner'
import { api } from '@/lib/client/api'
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
  /** `id` bo'sh bo'lsa — bazada yo'q, yozilgan yangi mijoz */
  const [contact, setContact] = useState<{ id: string; name: string | null } | null>(null)
  const [value, setValue] = useState('')
  // Foydalanuvchi tanlamaguncha workspace valyutasi ishlatiladi (sozlamalar kech yuklansa ham)
  const [chosenCurrency, setChosenCurrency] = useState<string | null>(null)
  const currency = chosenCurrency ?? initialCurrency
  const [stageId, setStageId] = useState('')
  const [ownerId, setOwnerId] = useState('')
  const [loading, setLoading] = useState(false)
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([])
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, EditableCustomFieldValue>>({})
  const [uploadingCount, setUploadingCount] = useState(0)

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
      .catch(() => {
        setServiceTypes([])
        toast.error("Xizmat yo'nalishlarini yuklashda xatolik. Oynani yopib, qayta oching.")
      })
  }, [])

  useEffect(() => {
    if (!serviceTypeId) return

    const controller = new AbortController()

    // Sababi AbortError emas: vaqt tugasa, quyida xato xabari ko'rsatiladi
    const timeoutId = setTimeout(() => {
      controller.abort(new DOMException('Timeout', 'TimeoutError'))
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

  // Xizmat turi yoki universitet almashsa, unga bog'liq tanlovlar tozalanadi
  const universityKey = isUniversityServiceType ? universityId : null
  const [prevUniversityKey, setPrevUniversityKey] = useState(universityKey)
  if (universityKey !== prevUniversityKey) {
    setPrevUniversityKey(universityKey)
    if (universityKey === null) {
      setUniversities([])
      setUniversityId('')
    }
    setSelectedUniversityDetails(null)
    setFacultyId('')
    setProgramDegree('')
    setProgramId('')
  }

  useEffect(() => {
    if (!isUniversityServiceType) return

    void fetchUniversitiesForPreference()
      .then((items) => setUniversities(items))
      .catch(() => setUniversities([]))
  }, [isUniversityServiceType])

  useEffect(() => {
    if (!isUniversityServiceType || !universityId) return

    // Universitet almashtirilsa, oldingisining kechikkan javobi qo'llanmaydi
    let cancelled = false
    void fetchUniversityDetails(universityId)
      .then((details) => {
        if (!cancelled) setSelectedUniversityDetails(details)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isUniversityServiceType, universityId])

  const changeProgramDegree = useCallback((degree: string) => {
    setProgramDegree(degree)
    setProgramId('')
  }, [])

  const setCustomFieldValue = useCallback((fieldId: string, fieldValue: EditableCustomFieldValue) => {
    setCustomFieldValues((prev) => ({ ...prev, [fieldId]: fieldValue }))
  }, [])

  const handleUploadingChange = useCallback((started: boolean) => {
    setUploadingCount((count) => count + (started ? 1 : -1))
  }, [])

  const resetForm = useCallback(() => {
    setTitle('')
    setContact(null)
    setValue('')
    setChosenCurrency(null)
    setStageId('')
    setOwnerId('')
    setCustomFieldValues({})
    setUniversityId('')
    setFacultyId('')
    setProgramDegree('')
    setProgramId('')
  }, [])

  return {
    title,
    setTitle,
    contact,
    setContact,
    value,
    setValue,
    currency,
    setCurrency: setChosenCurrency,
    stageId,
    setStageId,
    ownerId,
    setOwnerId,
    loading,
    setLoading,
    customFields,
    customFieldValues,
    setCustomFieldValue,
    uploading: uploadingCount > 0,
    handleUploadingChange,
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
    setProgramDegree: changeProgramDegree,
    programsByDegree,
    programId,
    setProgramId,
  }
}
