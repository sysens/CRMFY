"use client"

import { ArrowDownLeft, ArrowUpRight, Phone, PhoneMissed } from "lucide-react"

import { siteFileUrl } from "@/lib/client/file-url"
import { formatUzDate } from "@/lib/shared/uz-date"
import {
  CUSTOMER_PROFILE_CALL_LIMIT,
  type CustomerProfile,
  type CustomerProfileCall,
} from "@/lib/types/customer-profile"
import { cn } from "@/lib/utils"

function formatDate(value: string): string {
  return formatUzDate(value, { time: true })
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0 s"
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return minutes > 0 ? `${minutes} min ${rest} s` : `${rest} s`
}

function statusLabel(status: string, isOutgoing: boolean): string {
  if (status === "answered") return "Javob berilgan"
  if (status === "missed") return isOutgoing ? "Javob berilmagan" : "O'tkazib yuborilgan"
  if (status === "ended") return "Yakunlangan"
  if (status === "ringing") return "Jiringlamoqda"
  if (status === "busy") return "Band"
  if (status === "failed") return "Ulanmadi"
  if (status === "unknown") return "Natijasi noma'lum"
  return status
}

/** Umumiy davomiylikka jiringlash vaqti ham kiradi, shuning uchun u faqat javob berilgan qo'ng'iroqda olinadi. */
function talkSeconds(call: CustomerProfileCall): number {
  const answered = call.status === "answered" || call.status === "ended"
  return call.conversationSeconds || (answered ? call.durationSeconds : 0)
}

export function CustomerCallsTab({ profile }: { profile: CustomerProfile }) {
  if (profile.calls.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500 dark:border-neutral-800">
        Bu mijoz bo'yicha qo'ng'iroqlar hali yo'q.
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {profile.calls.length >= CUSTOMER_PROFILE_CALL_LIMIT ? (
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Oxirgi {CUSTOMER_PROFILE_CALL_LIMIT} ta qo'ng'iroq ko'rsatilgan.
        </p>
      ) : null}
      {profile.calls.map((call) => {
        const isOutgoing = call.direction === "outgoing"
        const isMissed = call.status === "missed" || call.status === "failed"
        const Icon = isMissed ? PhoneMissed : isOutgoing ? ArrowUpRight : ArrowDownLeft
        const playableUrl = siteFileUrl(call.recordingUrl)
        return (
          <article
            key={call.id}
            className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-950"
          >
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div className="flex min-w-0 gap-3">
                <div
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
                    isMissed
                      ? "bg-red-500/10 text-red-500"
                      : isOutgoing
                        ? "bg-orange-500/10 text-orange-500"
                        : "bg-emerald-500/10 text-emerald-500",
                  )}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-neutral-950 dark:text-neutral-50">
                      {isOutgoing ? "Chiquvchi qo'ng'iroq" : "Kiruvchi qo'ng'iroq"}
                    </h3>
                    <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-600 dark:bg-neutral-900 dark:text-neutral-300">
                      {statusLabel(call.status, isOutgoing)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                    {call.callerNumber} → {call.calledNumber}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                    <span>{formatDate(call.startedAt)}</span>
                    <span>{formatDuration(talkSeconds(call))}</span>
                    {call.extension ? <span>Ext: {call.extension}</span> : null}
                    {call.owner?.name || call.owner?.email ? <span>{call.owner.name ?? call.owner.email}</span> : null}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
                <Phone className="h-4 w-4" />
                <span>{call.externalNumber ?? "Utel"}</span>
              </div>
            </div>
            {playableUrl ? (
              <audio controls preload="none" src={playableUrl} className="mt-4 w-full" />
            ) : call.recordingUtelUrl ? (
              <p className="mt-4 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                Yozuv UTEL'da bor, lekin hali CRMFY'ga yuklanmagan.
              </p>
            ) : null}
          </article>
        )
      })}
    </div>
  )
}
