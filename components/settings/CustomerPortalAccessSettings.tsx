"use client"

import { useCallback, useEffect, useState } from "react"
import { Check, RefreshCw, ShieldCheck, X } from "lucide-react"
import { toast } from "sonner"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { fetchWithNetworkError } from "@/lib/client/error-handling"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { cn } from "@/lib/utils"
import { CustomerPortalAccessStatus, type CustomerPortalAccessStatus as AccessStatus } from "@/lib/shared/prisma-enums"
import { formatUzDate } from "@/lib/shared/uz-date"

type PortalContact = {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  avatarUrl: string | null
}

type PortalRequest = {
  id: string
  contactId: string
  externalApp: string
  externalUserId: string
  externalUserEmail: string | null
  status: AccessStatus
  requestedAt: string
  decidedAt: string | null
  decidedByUserId: string | null
  contact: PortalContact
}

type PortalRequestList = {
  requests: PortalRequest[]
  total: number
  pendingCount: number
}

type PortalRequestsResponse = Partial<PortalRequestList> & {
  error?: string
}

async function fetchPortalPage(page: number): Promise<PortalRequestList> {
  const response = await fetchWithNetworkError(`/api/customer-portal/admin/access-requests?page=${page}`, {
    credentials: "include",
    cache: "no-store",
  })
  const body = (await response.json().catch(() => ({ error: "So'rovlarni o'qib bo'lmadi" }))) as PortalRequestsResponse

  if (!response.ok || !body.requests) {
    throw new Error(body.error || "So'rovlar yuklanmadi")
  }

  return { requests: body.requests, total: body.total ?? 0, pendingCount: body.pendingCount ?? 0 }
}

/** Holat o'zgarganda so'rov boshqa sahifaga ko'chadi, shuning uchun ochilgan sahifalar birga yangilanadi. */
async function fetchPortalRequests(pageCount: number): Promise<PortalRequestList> {
  const pages = await Promise.all(Array.from({ length: pageCount }, (_, index) => fetchPortalPage(index + 1)))
  const byId = new Map(pages.flatMap((page) => page.requests).map((request) => [request.id, request]))
  return { requests: [...byId.values()], total: pages[0]?.total ?? 0, pendingCount: pages[0]?.pendingCount ?? 0 }
}

function initials(label: string): string {
  return label
    .split(" ")
    .map((part) => part[0])
    .filter(Boolean)
    .join("")
    .slice(0, 2)
    .toUpperCase() || "M"
}

function statusLabel(status: AccessStatus): string {
  switch (status) {
    case CustomerPortalAccessStatus.approved:
      return "Ruxsat berilgan"
    case CustomerPortalAccessStatus.rejected:
      return "Rad etilgan"
    case CustomerPortalAccessStatus.revoked:
      return "Bekor qilingan"
    case CustomerPortalAccessStatus.pending:
    default:
      return "Kutilmoqda"
  }
}

function statusClass(status: AccessStatus): string {
  switch (status) {
    case CustomerPortalAccessStatus.approved:
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
    case CustomerPortalAccessStatus.rejected:
      return "border-destructive/40 bg-destructive/10 text-destructive"
    case CustomerPortalAccessStatus.revoked:
      return "border-neutral-500/40 bg-neutral-500/10 text-neutral-600 dark:text-neutral-300"
    case CustomerPortalAccessStatus.pending:
    default:
      return "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
  }
}

/** Ozpermit API'ga eski "bitrx" nomi bilan ulanadi, admin uchun u notanish */
function externalAppLabel(externalApp: string): string {
  return externalApp === "bitrx" ? "Ozpermit" : externalApp
}

function formatDate(value: string): string {
  return formatUzDate(value, { time: true, year: true })
}

export default function CustomerPortalAccessSettings({ canEdit }: { canEdit: boolean }) {
  const [{ requests, total, pendingCount }, setList] = useState<PortalRequestList>({ requests: [], total: 0, pendingCount: 0 })
  const [pageCount, setPageCount] = useState(1)
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const loadRequests = useCallback(async (nextPageCount: number) => {
    setLoading(true)
    setError(null)

    try {
      setList(await fetchPortalRequests(nextPageCount))
      setPageCount(nextPageCount)
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : "So'rovlar yuklanmadi"
      setError(message)
      // Xato bloki uzun ro'yxat tepasida, pastdagi tugmani bosgan odam uni ko'rmaydi
      toast.error(message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    fetchPortalRequests(1)
      .then((nextList) => {
        if (cancelled) return
        setList(nextList)
        setLoading(false)
      })
      .catch((requestError) => {
        if (cancelled) return
        setError(requestError instanceof Error ? requestError.message : "So'rovlar yuklanmadi")
        setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  const updateStatus = useCallback(
    async (requestId: string, status: AccessStatus) => {
      setSavingId(requestId)

      try {
        const response = await fetchWithCsrf(`/api/customer-portal/admin/access-requests/${requestId}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status }),
        })
        const body = (await response.json().catch(() => ({ error: "So'rov yangilanmadi" }))) as { error?: string }

        if (!response.ok) {
          toast.error(body.error || "So'rov holatini o'zgartirib bo'lmadi")
          return
        }

        await loadRequests(pageCount)
      } catch {
        toast.error("So'rov holatini o'zgartirib bo'lmadi. Internet aloqasini tekshirib, qayta urinib ko'ring.")
      } finally {
        setSavingId(null)
      }
    },
    [loadRequests, pageCount]
  )

  return (
    <Card className="rounded-xl border-border bg-neutral-50 shadow-sm dark:bg-neutral-900">
      <CardHeader className="gap-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Ozpermit ruxsat so'rovlari
            </CardTitle>
            <CardDescription>Ozpermit foydalanuvchilariga mijoz ma&apos;lumotlarini ko&apos;rish uchun ruxsat.</CardDescription>
          </div>
          <Button variant="outline" onClick={() => void loadRequests(pageCount)} disabled={loading}>
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
            Yangilash
          </Button>
        </div>
        {/* Ro'yxat yuklanmagan bo'lsa, "0 ta" so'rov yo'qligini bildirib qo'yardi */}
        {requests.length > 0 || (!loading && !error) ? (
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary">{total} ta so'rov</Badge>
            <Badge variant="outline">{pendingCount} ta kutilmoqda</Badge>
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        ) : null}

        {loading && requests.length === 0 ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-20 rounded-lg" />
            ))}
          </div>
        ) : null}

        {!loading && !error && requests.length === 0 ? (
          <div className="rounded-md border border-dashed border-border px-3 py-8 text-center text-sm text-neutral-500 dark:text-neutral-400">
            Ruxsat so'rovlari yo'q
          </div>
        ) : null}

        {requests.map((request) => {
              const contactName = request.contact.name || request.contact.email || request.contact.phone || "Nomsiz mijoz"
              const saving = savingId === request.id
              return (
                <div key={request.id} className="flex flex-col gap-3 rounded-lg border border-border/70 px-3 py-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <Avatar className="h-10 w-10 shrink-0">
                      {request.contact.avatarUrl ? <AvatarImage src={request.contact.avatarUrl} alt={contactName} /> : null}
                      <AvatarFallback>{initials(contactName)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="truncate text-sm font-semibold text-neutral-950 dark:text-neutral-50">{contactName}</div>
                        <Badge variant="outline" className={statusClass(request.status)}>
                          {statusLabel(request.status)}
                        </Badge>
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">
                        CRMFY ID: <span className="font-mono">{request.contactId}</span>
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">
                        {externalAppLabel(request.externalApp)} · {request.externalUserEmail || request.externalUserId} · {formatDate(request.requestedAt)}
                      </div>
                    </div>
                  </div>

                  {canEdit ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        onClick={() => void updateStatus(request.id, CustomerPortalAccessStatus.approved)}
                        disabled={saving || request.status === CustomerPortalAccessStatus.approved}
                      >
                        <Check className="h-4 w-4" />
                        Ruxsat berish
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void updateStatus(request.id, CustomerPortalAccessStatus.rejected)}
                        disabled={saving || request.status === CustomerPortalAccessStatus.rejected}
                      >
                        <X className="h-4 w-4" />
                        Rad etish
                      </Button>
                      {request.status === CustomerPortalAccessStatus.approved ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void updateStatus(request.id, CustomerPortalAccessStatus.revoked)}
                          disabled={saving}
                        >
                          Bekor qilish
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )
            })}

        {requests.length < total ? (
          <Button variant="outline" className="w-full" onClick={() => void loadRequests(pageCount + 1)} disabled={loading}>
            {loading ? "Yuklanmoqda..." : "Yana yuklash"}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  )
}
