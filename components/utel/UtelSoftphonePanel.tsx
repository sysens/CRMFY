"use client"

import { Loader2, Phone, PhoneOff, Power, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import { useUtelSoftphone } from "./UtelSoftphoneProvider"

const statusLabel = {
  offline: "Telefon o'chirilgan",
  connecting: "Ulanmoqda",
  ready: "Telefon tayyor",
  calling: "Chaqirilmoqda",
  ringing: "Kiruvchi qo'ng'iroq",
  "in-call": "Qo'ng'iroqda",
  ended: "Qo'ng'iroq tugadi",
  failed: "Ulanmadi",
} as const

export function UtelSoftphonePanel() {
  const softphone = useUtelSoftphone()
  const visible = softphone.status !== "offline" || softphone.error

  if (!visible) {
    return (
      <div className="fixed bottom-5 right-5 z-50">
        <Button
          type="button"
          size="icon"
          variant="secondary"
          className="h-11 w-11 rounded-full border border-border bg-neutral-50/90 shadow-lg backdrop-blur dark:bg-neutral-950/90"
          onClick={() => void softphone.start()}
          title="UTEL telefonni yoqish"
          aria-label="UTEL telefonni yoqish"
        >
          <Phone className="h-4 w-4" />
        </Button>
      </div>
    )
  }

  const busy = softphone.status === "connecting" || softphone.status === "calling"

  return (
    <div className="fixed bottom-5 right-5 z-50 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-border bg-neutral-50/95 p-3 shadow-2xl backdrop-blur dark:bg-neutral-950/95">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "h-2.5 w-2.5 rounded-full",
                softphone.status === "ready" && "bg-emerald-500",
                (softphone.status === "connecting" || softphone.status === "calling") && "bg-amber-500",
                (softphone.status === "ringing" || softphone.status === "in-call") && "bg-orange-500",
                softphone.status === "failed" && "bg-red-500",
                softphone.status === "ended" && "bg-neutral-400",
              )}
            />
            <p className="truncate text-sm font-semibold">{statusLabel[softphone.status]}</p>
          </div>
          <p className="mt-1 truncate text-xs text-neutral-500">
            {softphone.activeNumber ?? (softphone.config?.enabled ? `Extension ${softphone.config.extension}` : "UTEL WebRTC")}
          </p>
          {softphone.error ? (
            <p className="mt-2 rounded-md bg-red-500/10 px-2 py-1 text-xs leading-5 text-red-600 dark:text-red-300">
              {softphone.error}
            </p>
          ) : null}
        </div>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-8 w-8 rounded-md text-neutral-500 hover:bg-neutral-200 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
          onClick={() => {
            if (softphone.status === "failed" || softphone.status === "ended") {
              softphone.dismiss()
              return
            }
            void softphone.stop()
          }}
          title={softphone.status === "failed" || softphone.status === "ended" ? "Yopish" : "Telefonni o'chirish"}
          aria-label={softphone.status === "failed" || softphone.status === "ended" ? "Yopish" : "Telefonni o'chirish"}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="mt-3 flex items-center justify-end gap-2">
        {softphone.status === "ringing" ? (
          <>
            <Button type="button" size="sm" variant="outline" onClick={() => void softphone.reject()}>
              <PhoneOff className="mr-2 h-4 w-4" />
              Rad etish
            </Button>
            <Button type="button" size="sm" onClick={() => void softphone.answer()}>
              <Phone className="mr-2 h-4 w-4" />
              Javob berish
            </Button>
          </>
        ) : null}

        {softphone.status === "in-call" || softphone.status === "calling" ? (
          <Button type="button" size="sm" variant="destructive" onClick={() => void softphone.hangup()}>
            <PhoneOff className="mr-2 h-4 w-4" />
            Tugatish
          </Button>
        ) : null}

        {softphone.status === "failed" || softphone.status === "ended" ? (
          <Button type="button" size="sm" variant="outline" onClick={() => void softphone.start()}>
            <Power className="mr-2 h-4 w-4" />
            Qayta ulash
          </Button>
        ) : null}

        {busy ? <Loader2 className="h-4 w-4 animate-spin text-neutral-500" /> : null}
      </div>
    </div>
  )
}
