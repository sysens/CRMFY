"use client"

import { useEffect, useState } from "react"
import { Loader2, PhoneCall, RefreshCw } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { fetchWithNetworkError } from "@/lib/client/error-handling"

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
  sipUsername: string | null
  sipState: string | null
  softphoneEnabled: boolean
  hasSipPassword: boolean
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

function softphoneHint(mapping: UtelExtensionMappingRow): string {
  if (!mapping.userId) return "Avval xodim biriktiring"
  if (!mapping.sipUsername || !mapping.hasSipPassword) return "SIP credential topilmadi"
  return mapping.softphoneEnabled ? "CRM ichida qo'ng'iroq qilish yoqilgan" : "CRM ichida qo'ng'iroq qilish o'chirilgan"
}

export function UtelExtensionMappings({ enabled }: { enabled: boolean }) {
  const [mappings, setMappings] = useState<UtelExtensionMappingRow[]>([])
  const [users, setUsers] = useState<UtelMappingUser[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Utel uzilib qayta ulansa, eski ro'yxat emas, yana yuklanish ko'rinadi
  const [prevEnabled, setPrevEnabled] = useState(enabled)
  if (prevEnabled !== enabled) {
    setPrevEnabled(enabled)
    setLoading(true)
    setRefreshing(false)
    setError(null)
  }

  const fetchMappings = (refresh: boolean) =>
    fetchWithNetworkError(`/api/utel/extensions${refresh ? "?refresh=true" : ""}`, {
      credentials: "include",
      cache: "no-store",
    }).then(async (res) => {
      const body = await readJsonSafe(res)
      if (!res.ok || !body.data) {
        throw new Error(body.error || "Extension mapping yuklanmadi")
      }
      setMappings(body.data.mappings)
      setUsers(body.data.users)
    }).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Extension mapping yuklanmadi")
    }).finally(() => {
      setLoading(false)
      setRefreshing(false)
    })

  useEffect(() => {
    if (enabled) void fetchMappings(false)
  }, [enabled])

  const handleRefresh = () => {
    setLoading(false)
    setRefreshing(true)
    setError(null)
    void fetchMappings(true)
  }

  const updateMapping = async (mappingId: string, patch: { userId?: string | null; softphoneEnabled?: boolean }) => {
    setSavingId(mappingId)
    setError(null)
    try {
      const res = await fetchWithCsrf("/api/utel/extensions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mappingId, ...patch }),
      })
      const body = await readJsonSafe(res)
      if (!res.ok) {
        if (res.status === 524) {
          throw new Error("Server javobi kechikdi. Bir necha soniyadan keyin qayta urinib ko'ring.")
        }
        throw new Error(body.error || "Mapping saqlanmadi")
      }
      setMappings((current) =>
        current.map((mapping) => {
          if (mapping.id !== mappingId) {
            // Server bitta xodimga bitta extension qoldiradi: avvalgi qatori bo'shatiladi
            return patch.userId && mapping.userId === patch.userId
              ? { ...mapping, userId: null, user: null, softphoneEnabled: false }
              : mapping
          }
          const userId = Object.prototype.hasOwnProperty.call(patch, "userId") ? patch.userId ?? null : mapping.userId
          const user = userId ? users.find((item) => item.id === userId) ?? null : null
          return {
            ...mapping,
            userId,
            user,
            softphoneEnabled:
              Object.prototype.hasOwnProperty.call(patch, "userId") && !userId
                ? false
                : typeof patch.softphoneEnabled === "boolean"
                  ? patch.softphoneEnabled
                  : mapping.softphoneEnabled,
          }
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
    <div className="space-y-3 rounded-xl border border-neutral-200 bg-white/60 p-3 dark:border-neutral-800 dark:bg-neutral-950/40">
      <div className="space-y-3">
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-semibold">Extension mapping</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 shrink-0 px-2"
              onClick={handleRefresh}
              disabled={refreshing}
            >
              {refreshing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
              Yangilash
            </Button>
          </div>
        </div>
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
              className="space-y-2 rounded-lg border border-neutral-200 bg-neutral-50 p-2.5 text-xs dark:border-neutral-800 dark:bg-neutral-900/70"
            >
              <div className="flex min-w-0 items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                    #{mapping.extension}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                    {mapping.title ?? (mapping.reachable === false ? "Offline" : "UTEL user")}
                  </p>
                </div>
                <span className="inline-flex max-w-[8.5rem] shrink-0 items-center gap-1 truncate rounded-full border border-neutral-200 bg-white px-2 py-1 text-[11px] text-neutral-600 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300">
                  <PhoneCall className="h-3 w-3 shrink-0" />
                  <span className="truncate">{mapping.sipUsername ?? "SIP yo'q"}</span>
                </span>
              </div>

              <div className="space-y-1">
                <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">Xodim</p>
                <select
                  aria-label={`#${mapping.extension}: xodim`}
                  value={mapping.userId ?? ""}
                  onChange={(event) => void updateMapping(mapping.id, { userId: event.target.value || null })}
                  disabled={savingId === mapping.id}
                  className="h-9 w-full rounded-md border border-neutral-300 bg-white px-2 text-xs outline-none transition-colors focus:border-primary dark:border-neutral-700 dark:bg-neutral-950"
                >
                  <option value="">Operator biriktirilmagan</option>
                  {users.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.name ?? user.email}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center justify-between gap-3 rounded-md border border-neutral-200 bg-white px-2.5 py-2 dark:border-neutral-800 dark:bg-neutral-950">
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold">CRM softphone</span>
                  <span className="block truncate text-[11px] text-neutral-500">
                    {softphoneHint(mapping)}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {savingId === mapping.id ? <Loader2 className="h-4 w-4 animate-spin text-neutral-500" /> : null}
                  <Switch
                    checked={mapping.softphoneEnabled}
                    disabled={savingId === mapping.id || !mapping.userId || !mapping.sipUsername || !mapping.hasSipPassword}
                    onCheckedChange={(checked) => void updateMapping(mapping.id, { softphoneEnabled: checked })}
                  />
                </span>
              </label>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
