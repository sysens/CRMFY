"use client"

import { useEffect } from "react"
import type { ReactNode } from "react"
import useSWR from "swr"

import { DEFAULT_ACCENT_COLOR, normalizeAccentColor } from "@/lib/theme/accent-colors"

interface ThemeAccentResponse {
  user?: {
    dashboardConfig?: {
      accentColor?: string | null
    } | null
  }
}

const ACCENT_VARIABLES = [
  "--primary",
  "--ring",
  "--chart-1",
  "--sidebar-primary",
  "--sidebar-ring",
] as const

async function fetchAccentConfig(url: string): Promise<ThemeAccentResponse> {
  const response = await fetch(url, {
    cache: "no-store",
    credentials: "include",
  })

  // Login/register sahifasi: 401 xato sifatida keshlansa, SWR kirgandan keyin menyu uchun qayta so'ramaydi
  if (response.status === 401) {
    return {}
  }

  // "/api/me" keshi menyu bilan umumiy: bo'sh obyekt qaytarish undagi ma'lumotni o'chirib yuborardi
  if (!response.ok) {
    throw new Error(`/api/me ${response.status}`)
  }

  return (await response.json()) as ThemeAccentResponse
}

function applyAccentColor(color: string): void {
  const normalizedColor = normalizeAccentColor(color)
  const root = document.documentElement

  for (const variableName of ACCENT_VARIABLES) {
    root.style.setProperty(variableName, normalizedColor)
  }

  root.dataset.accentColor = normalizedColor
}

export function ThemeAccentProvider({ children }: { children: ReactNode }) {
  const { data, mutate } = useSWR<ThemeAccentResponse>("/api/me", fetchAccentConfig, {
    revalidateOnFocus: false,
  })

  const accentColor = normalizeAccentColor(data?.user?.dashboardConfig?.accentColor ?? DEFAULT_ACCENT_COLOR)

  useEffect(() => {
    applyAccentColor(accentColor)
  }, [accentColor])

  useEffect(() => {
    const handleProfileUpdated = () => {
      // Argumentsiz: yangi javob kelguncha eski ma'lumot (menyu, rang, realtime) saqlanadi
      void mutate()
    }

    window.addEventListener("crm:profile-updated", handleProfileUpdated)
    return () => window.removeEventListener("crm:profile-updated", handleProfileUpdated)
  }, [mutate])

  return children
}
