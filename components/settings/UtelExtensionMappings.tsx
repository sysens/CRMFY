"use client"

import { useCallback, useEffect, useState } from "react"
import { Loader2, RefreshCw } from "lucide-react"

import { Button } from "@/components/ui/button"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

interface UtelMappingUser {
  id: string
  name: string | null
  email: string
  avatarUrl: string | null
}

interface UtelExtensionMappingRow {
  id: string
  extension: string
  title: string | null
  reachable: boolean | null
  userId: string | null
  user: UtelMappingUser | null
}

interface UtelExtensionsResponse {
  data?: {
    mappings: UtelExtensionMappingRow[]
    users: UtelMappingUser[]
  }
  error?: string
}

async function readJsonSafe(res: Response): Promise<UtelExtensionsResponse> {
  const text = await res.text()
  if (!text) return {}
  try {
    return JSON.parse(text) as UtelExtensionsResponse
  } catch {
    return {}
  }
}

export function UtelExtensionMappings({ enabled }: { enabled: boolean }) {
  const [mappings, setMappings] = useState<UtelExtensionMappingRow[]>([])
  const [users, setUsers] = useState<UtelMappingUser[]>([])
  const [loading, setLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const loadMappings = useCallback(async (refresh: boolean) => {
    if (!enabled) return
    setLoading(!refresh)
    setRefreshing(refresh)
    setError(null)
    try {
      const res = await fetch(`/api/utel/extensions${refresh ? "?refresh=true" : ""}`, {
        credentials: "include",
        cache: "no-store",
      })
      const body = await readJsonSafe(res)
      if (!res.ok || !body.data) {
        throw new Error(body.error || "Extension mapping yuklanmadi")
      }
      setMappings(body.data.mappings)
      setUsers(body.data.users)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Extension mapping yuklanmadi")
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [enabled])

  useEffect(() => {
    void loadMappings(false)
  }, [loadMappings])

  const updateMapping = async (mappingId: string, userId: string | null) => {
    setSavingId(mappingId)
    setError(null)
    try {
      const res = await fetchWithCsrf("/api/utel/extensions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mappingId, userId }),
      })
      const body = await readJsonSafe(res)
      if (!res.ok) {
        throw new Error(body.error || "Mapping saqlanmadi")
      }
      setMappings((current) =>
        current.map((mapping) => {
          if (mapping.id !== mappingId) return mapping
          const user = users.find((item) => item.id === userId) ?? null
          return { ...mapping, userId, user }
        }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : "Mapping saqlanmadi")
    } finally {
      setSavingId(null)
    }
  }

  if (!enabled) return null

  return (
    <div className="space-y-3 rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">Extension mapping</p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Har bir UTEL extension qaysi CRMFY hodimiga tegishli ekanini belgilang.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadMappings(true)}
          disabled={refreshing}
        >
          {refreshing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
          Yangilash
        </Button>
      </div>

      {error ? (
        <div className="rounded bg-destructive/10 px-2 py-1 text-xs text-destructive">
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-neutral-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          Yuklanmoqda...
        </div>
      ) : mappings.length === 0 ? (
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Extensionlar hali sync qilinmagan. "Yangilash" tugmasini bosing.
        </p>
      ) : (
        <div className="space-y-2">
          {mappings.map((mapping) => (
            <div
              key={mapping.id}
              className="grid gap-2 rounded-md bg-neutral-50 p-2 text-xs dark:bg-neutral-900 md:grid-cols-[5rem_minmax(0,1fr)_minmax(0,12rem)] md:items-center"
            >
              <span className="font-semibold">#{mapping.extension}</span>
              <span className="truncate text-neutral-600 dark:text-neutral-300">
                {mapping.title ?? (mapping.reachable === false ? "Offline" : "Utel user")}
              </span>
              <div className="flex items-center gap-2">
                <select
                  value={mapping.userId ?? ""}
                  onChange={(event) => void updateMapping(mapping.id, event.target.value || null)}
                  disabled={savingId === mapping.id}
                  className="h-8 w-full rounded-md border border-neutral-300 bg-white px-2 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                >
                  <option value="">Biriktirilmagan</option>
                  {users.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.name ?? user.email}
                    </option>
                  ))}
                </select>
                {savingId === mapping.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
