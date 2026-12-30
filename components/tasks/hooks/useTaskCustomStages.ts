/**
 * Task Custom Stages Hook
 *
 * Kunlik ko'rinish uchun custom bosqichlarni localStorage'da saqlaydi.
 */

"use client"

import { useCallback, useMemo, useSyncExternalStore } from "react"
import { toast } from "sonner"
import type { CustomTaskStage } from "../types"
import { MIN_TASK_DATE } from "../utils/validation"

const STORAGE_KEY = "crmfy:tasks:custom-stages:v1"
const MAX_CUSTOM_STAGES = 20
const EMPTY_CUSTOM_STAGES: CustomTaskStage[] = []
let cachedStagesRaw: string | null = null
let cachedStagesSnapshot: CustomTaskStage[] = EMPTY_CUSTOM_STAGES

interface AddCustomStageInput {
  title: string
  date: string
}

interface UseTaskCustomStagesReturn {
  customStages: CustomTaskStage[]
  /** false — bosqich qabul qilinmadi (sababi toast'da) */
  addCustomStage: (input: AddCustomStageInput) => boolean
  removeCustomStage: (stageId: string) => void
}

const subscribers = new Set<() => void>()

function emitStageChange() {
  subscribers.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  subscribers.add(listener)

  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      listener()
    }
  }

  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage)
  }

  return () => {
    subscribers.delete(listener)
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage)
    }
  }
}

function getStagesSnapshot(): CustomTaskStage[] {
  if (typeof window === "undefined") {
    return EMPTY_CUSTOM_STAGES
  }

  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (raw === cachedStagesRaw) {
    return cachedStagesSnapshot
  }

  cachedStagesRaw = raw
  cachedStagesSnapshot = parseFromStorage(raw)
  return cachedStagesSnapshot
}

function saveStages(stages: CustomTaskStage[]): void {
  if (typeof window === "undefined") {
    return
  }

  const normalizedStages = sortStages(stages)
  const raw = JSON.stringify(normalizedStages)
  window.localStorage.setItem(STORAGE_KEY, raw)
  cachedStagesRaw = raw
  cachedStagesSnapshot = normalizedStages
  emitStageChange()
}

function isValidDateInput(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= MIN_TASK_DATE
}

function sortStages(stages: CustomTaskStage[]): CustomTaskStage[] {
  return [...stages].sort((a, b) => {
    const dateSort = a.date.localeCompare(b.date)
    if (dateSort !== 0) {
      return dateSort
    }
    return a.title.localeCompare(b.title, "uz")
  })
}

function normalizeTitle(title: string): string {
  const trimmed = title.trim()
  if (!trimmed) {
    return ""
  }
  return trimmed.slice(0, 80)
}

function parseFromStorage(raw: string | null): CustomTaskStage[] {
  if (!raw) {
    return []
  }

  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) {
      return []
    }

    const cleaned: CustomTaskStage[] = []
    for (const item of parsed) {
      if (!item || typeof item !== "object") {
        continue
      }

      const candidate = item as { id?: unknown; title?: unknown; date?: unknown }
      if (
        typeof candidate.id !== "string" ||
        typeof candidate.title !== "string" ||
        typeof candidate.date !== "string"
      ) {
        continue
      }

      if (!candidate.id.startsWith("date-")) {
        continue
      }

      if (!isValidDateInput(candidate.date)) {
        continue
      }

      const normalizedTitle = normalizeTitle(candidate.title)
      if (!normalizedTitle) {
        continue
      }

      cleaned.push({
        id: candidate.id as `date-${string}`,
        title: normalizedTitle,
        date: candidate.date,
      })
    }

    return sortStages(cleaned)
  } catch {
    return []
  }
}

export function useTaskCustomStages(): UseTaskCustomStagesReturn {
  const customStages = useSyncExternalStore(subscribe, getStagesSnapshot, () => EMPTY_CUSTOM_STAGES)

  const addCustomStage = useCallback((input: AddCustomStageInput) => {
    const normalizedTitle = normalizeTitle(input.title)
    if (!normalizedTitle) {
      toast.error("Bosqich nomini kiriting")
      return false
    }

    if (!isValidDateInput(input.date)) {
      toast.error("Bosqich uchun to'g'ri sana tanlang")
      return false
    }

    const stageId = `date-${input.date}` as `date-${string}`
    const existingIndex = customStages.findIndex((stage) => stage.id === stageId)
    if (existingIndex >= 0) {
      const updated = [...customStages]
      updated[existingIndex] = { ...updated[existingIndex], title: normalizedTitle }
      saveStages(updated)
      toast.success("Bosqich yangilandi")
      return true
    }

    if (customStages.length >= MAX_CUSTOM_STAGES) {
      toast.error(`Maksimal ${MAX_CUSTOM_STAGES} ta bosqich qo'shish mumkin`)
      return false
    }

    saveStages([
      ...customStages,
      {
        id: stageId,
        title: normalizedTitle,
        date: input.date,
      },
    ])
    toast.success("Bosqich qo'shildi")
    return true
  }, [customStages])

  const removeCustomStage = useCallback((stageId: string) => {
    saveStages(customStages.filter((stage) => stage.id !== stageId))
  }, [customStages])

  return useMemo(
    () => ({
      customStages,
      addCustomStage,
      removeCustomStage,
    }),
    [customStages, addCustomStage, removeCustomStage],
  )
}
