"use client"

import { Loader2, Phone, PhoneIncoming, PhoneOff, Power, X } from "lucide-react"
import { usePathname } from "next/navigation"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import { UtelDialpad } from "./UtelDialpad"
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
  // Inbox'da o'ng pastki burchakda "Yuborish" tugmasi turadi; telefon uni yopmasligi kerak.
  const position = usePathname()?.startsWith("/inbox") ? "bottom-32" : "bottom-5"

  if (!visible) {
    if (!softphone.config?.enabled) return null
    return (
      <div className={cn("fixed right-5 z-50", position)}>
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
  const showDialpad = softphone.status !== "connecting"

  if (softphone.status === "ringing") {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="utel-incoming-call-title"
          className="w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-primary/30 bg-neutral-50 p-5 shadow-2xl dark:bg-neutral-950"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                <PhoneIncoming className="h-6 w-6 animate-pulse" />
              </div>
              <div className="min-w-0">
                <p id="utel-incoming-call-title" className="text-base font-semibold">
                  Kiruvchi qo'ng'iroq
                </p>
                <p className="mt-1 truncate text-sm text-neutral-500">
                  {softphone.activeNumber ?? "Noma'lum raqam"}
                </p>
                <p className="mt-1 text-xs text-neutral-500">
                  {softphone.config?.enabled ? `Extension ${softphone.config.extension}` : "UTEL WebRTC"}
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-9 w-9 rounded-full text-neutral-500 hover:bg-neutral-200 hover:text-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
              onClick={() => void softphone.reject()}
              title="Rad etish"
              aria-label="Rad etish"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          {softphone.error ? (
            <p
              role="alert"
              className="mt-4 rounded-md bg-red-500/10 px-2 py-1 text-xs leading-5 text-red-600 dark:text-red-300"
            >
              {softphone.error}
            </p>
          ) : null}

          <div className="mt-6 grid grid-cols-2 gap-3">
            <Button
              type="button"
              size="lg"
              variant="outline"
              className="h-12 rounded-xl border-red-500/40 text-red-600 hover:bg-red-500/10 hover:text-red-700 dark:text-red-300"
              onClick={() => void softphone.reject()}
            >
              <PhoneOff className="mr-2 h-4 w-4" />
              Rad etish
            </Button>
            <Button
              type="button"
              size="lg"
              className="h-12 rounded-xl bg-emerald-500 text-white hover:bg-emerald-600"
              onClick={() => void softphone.answer()}
            >
              <Phone className="mr-2 h-4 w-4" />
              Javob berish
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      className={cn(
        "fixed right-5 z-50 max-h-[calc(100dvh-9rem)] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-border bg-neutral-50/95 p-3 shadow-2xl backdrop-blur dark:bg-neutral-950/95",
        position,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "h-2.5 w-2.5 rounded-full",
                softphone.status === "ready" && "bg-emerald-500",
                (softphone.status === "connecting" || softphone.status === "calling") && "bg-amber-500",
                softphone.status === "in-call" && "bg-orange-500",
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
            <p
              role="alert"
              className="mt-2 rounded-md bg-red-500/10 px-2 py-1 text-xs leading-5 text-red-600 dark:text-red-300"
            >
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

      {showDialpad ? <UtelDialpad /> : null}

      <div className="mt-3 flex items-center justify-end gap-2">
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
