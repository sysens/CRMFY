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

  if (!response.ok) {
    return {}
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
    shouldRetryOnError: false,
  })

  const accentColor = normalizeAccentColor(data?.user?.dashboardConfig?.accentColor ?? DEFAULT_ACCENT_COLOR)

  useEffect(() => {
    applyAccentColor(accentColor)
  }, [accentColor])

  useEffect(() => {
    const handleProfileUpdated = () => {
      void mutate(undefined, { revalidate: true })
    }

    window.addEventListener("crm:profile-updated", handleProfileUpdated)
    return () => window.removeEventListener("crm:profile-updated", handleProfileUpdated)
  }, [mutate])

  return children
}
