"use client"

import { siteFileUrl } from "@/lib/client/file-url"

function escapeCssUrl(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
}

function normalizeStorageKey(value: string): string | null {
  const trimmed = value.trim().replace(/^\/+/, "")
  if (trimmed.startsWith("uploads/") || trimmed.startsWith("avatars/")) {
    return trimmed
  }
  return null
}

function resolveBrowserMediaUrl(value: string): string | null {
  const trimmed = siteFileUrl(value.trim())
  if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("javascript:")) {
    return null
  }

  const storageKey = normalizeStorageKey(trimmed)
  if (storageKey) {
    return `/api/media/storage?key=${encodeURIComponent(storageKey)}`
  }

  try {
    const parsed = new URL(trimmed, window.location.origin)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null
    }

    const parsedStorageKey = normalizeStorageKey(parsed.pathname)
    if (parsed.origin === window.location.origin && parsedStorageKey) {
      return `/api/media/storage?key=${encodeURIComponent(parsedStorageKey)}`
    }

    if (parsed.hostname.endsWith(".r2.dev")) {
      return `/api/media/proxy?url=${encodeURIComponent(parsed.toString())}`
    }

    return parsed.toString()
  } catch {
    return null
  }
}

export function resolveCssUrl(value: string): string {
  const mediaUrl = resolveBrowserMediaUrl(value)
  return mediaUrl ? `url("${escapeCssUrl(mediaUrl)}")` : "none"
}
