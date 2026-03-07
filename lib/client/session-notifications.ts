"use client"

import type { ReactNode } from "react"
import { sileo, type SileoPosition, type SileoState } from "sileo"

type SessionNotificationAction = {
  label: string
  onClick: () => void
}

interface SessionNotificationOptions {
  key: string
  title: string
  description?: ReactNode | string
  type?: SileoState
  duration?: number | null
  position?: SileoPosition
  action?: SessionNotificationAction
}

const SESSION_KEY_PREFIX = "crmfy:session-notification:"
const runtimeShownKeys = new Set<string>()

function getStorageKey(key: string): string {
  return `${SESSION_KEY_PREFIX}${key}`
}

function canUseSessionStorage(): boolean {
  return typeof window !== "undefined" && typeof window.sessionStorage !== "undefined"
}

export function hasShownSessionNotification(key: string): boolean {
  if (runtimeShownKeys.has(key)) {
    return true
  }

  if (!canUseSessionStorage()) {
    return false
  }

  return window.sessionStorage.getItem(getStorageKey(key)) === "1"
}

export function markSessionNotificationShown(key: string): void {
  runtimeShownKeys.add(key)

  if (!canUseSessionStorage()) {
    return
  }

  window.sessionStorage.setItem(getStorageKey(key), "1")
}

export function clearSessionNotification(key: string): void {
  runtimeShownKeys.delete(key)

  if (!canUseSessionStorage()) {
    return
  }

  window.sessionStorage.removeItem(getStorageKey(key))
}

export function showSessionNotification({
  key,
  title,
  description,
  type = "info",
  duration = 7000,
  position = "top-center",
  action,
}: SessionNotificationOptions): boolean {
  if (hasShownSessionNotification(key)) {
    return false
  }

  markSessionNotificationShown(key)

  const sharedOptions = {
    title,
    description,
    duration,
    position,
    button: action
      ? {
          title: action.label,
          onClick: action.onClick,
        }
      : undefined,
  }

  switch (type) {
    case "success":
      sileo.success(sharedOptions)
      break
    case "error":
      sileo.error(sharedOptions)
      break
    case "warning":
      sileo.warning(sharedOptions)
      break
    case "action":
      sileo.action(sharedOptions)
      break
    case "loading":
      sileo.show({ ...sharedOptions, type: "loading" })
      break
    default:
      sileo.info(sharedOptions)
      break
  }

  return true
}
