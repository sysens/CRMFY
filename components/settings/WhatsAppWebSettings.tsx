"use client"

import { useCallback, useState, useEffect, useRef } from "react"
import { MessageCircle, Loader2, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { WhatsAppCard } from "@/components/ui/integration-card"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog"
import QRCode from "qrcode"
import Image from "next/image"
import { toast } from "sonner"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

interface WhatsAppStatus {
  connected: boolean
  status?: string
  account?: { phoneNumber?: string; connectedName?: string } | null
  connectBlockReason?: string | null
}

const QR_FAILED_MESSAGE = "QR kod olinmadi, qayta urinib ko'ring"

export function WhatsAppWebSettings() {
  const { confirmAsync } = useConfirmDialog()
  const [status, setStatus] = useState<WhatsAppStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  const [qrCode, setQrCode] = useState<string | null>(null)
  const [qrError, setQrError] = useState<string | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const pollRef = useRef<NodeJS.Timeout | null>(null)
  const shownQrRef = useRef<string | null>(null)

  const showQrCode = useCallback(async (code: string) => {
    if (code === shownQrRef.current) return
    shownQrRef.current = code
    setQrCode(await QRCode.toDataURL(code, { width: 256, margin: 2 }))
  }, [])

  const fetchStatus = useCallback(() =>
    fetch("/api/integrations/whatsapp-web/status").then(async (res) => {
      if (res.ok) {
        const data = await res.json()
        setStatus(data)
        if (data.connected) {
          setQrCode(null)
          setModalOpen(false)
        }
        // WhatsApp QR kodni har 20-60 soniyada almashtiradi, eskisini telefon qabul qilmaydi.
        if (data.qrCode) await showQrCode(data.qrCode)
        if (data.status === "disconnected") {
          setQrError(shownQrRef.current ? "QR muddati tugadi, yangilang" : QR_FAILED_MESSAGE)
          setQrCode(null)
        }
        if ((data.connected || data.status === "disconnected") && pollRef.current) {
          clearInterval(pollRef.current)
        }
      }
    }).catch((error: unknown) => {
      console.error("Failed to fetch WhatsApp status:", error)
    }).finally(() => {
      setLoading(false)
    }), [showQrCode])

  const startPolling = useCallback(() => {
    if (pollRef.current) clearInterval(pollRef.current)
    pollRef.current = setInterval(fetchStatus, 3000)
  }, [fetchStatus])

  useEffect(() => {
    void fetchStatus()
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [fetchStatus])

  const handleConnectQR = async () => {
    setConnecting(true)
    setQrCode(null)
    setQrError(null)
    shownQrRef.current = null
    try {
      const connectRes = await fetchWithCsrf("/api/integrations/whatsapp-web/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
      const connectData = await connectRes.json().catch(() => ({}))
      if (!connectRes.ok) {
        toast.error(connectData.error || "WhatsApp'ga ulanib bo'lmadi")
        setModalOpen(false)
        setConnecting(false)
        return
      }
      startPolling()
      if (connectData.resumed) {
        // Telefon hali bog'langan: QR kerak emas, holat polling orqali yangilanadi.
        toast.success(connectData.message)
        setModalOpen(false)
        setConnecting(false)
        await fetchStatus()
        return
      }
      // Boshqa hollarda oyna allaqachon ochilgan; so'rov paytida yopilgan bo'lsa, qayta ochmaymiz.
      if (isPaired) setModalOpen(true)
      for (let i = 0; i < 60; i++) {
        await new Promise(r => setTimeout(r, 1000))
        const qrRes = await fetch("/api/integrations/whatsapp-web/qr")
        if (qrRes.ok) {
          const data = await qrRes.json()
          if (data.qrCode) {
            await showQrCode(data.qrCode)
            setConnecting(false)
            return
          }
          if (data.status === "connected") {
            setModalOpen(false)
            await fetchStatus()
            setConnecting(false)
            return
          }
          if (data.status === "disconnected") break
        }
      }
      setQrError(QR_FAILED_MESSAGE)
      setConnecting(false)
    } catch (error) {
      console.error("Failed to get QR code:", error)
      setQrError(QR_FAILED_MESSAGE)
      setConnecting(false)
    }
  }

  const handleDisconnect = async () => {
    const confirmed = await confirmAsync({
      title: "WhatsApp'ni uzish",
      message: "WhatsApp'ni uzmoqchimisiz? Qayta ulash uchun QR kodni yana skanerlash kerak bo'ladi.",
      confirmLabel: "Uzish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    setDisconnecting(true)
    try {
      const res = await fetchWithCsrf("/api/integrations/whatsapp-web/disconnect", { method: "POST" })
      if (!res.ok) {
        toast.error("WhatsApp'ni uzib bo'lmadi. Qayta urinib ko'ring.")
        return
      }
      setStatus((current) => ({ connected: false, connectBlockReason: current?.connectBlockReason }))
      setQrCode(null)
      setModalOpen(false)
    } catch (error) {
      console.error("Failed to disconnect WhatsApp:", error)
      toast.error("WhatsApp'ni uzib bo'lmadi. Qayta urinib ko'ring.")
    } finally {
      setDisconnecting(false)
    }
  }

  const handleCloseModal = () => {
    setModalOpen(false)
    setQrCode(null)
    if (pollRef.current) clearInterval(pollRef.current)
  }

  const isConnected = status?.connected
  // Raqam QR'dan keyin saqlanadi va faqat uzilganda o'chadi, ya'ni telefon hali bog'langan.
  const isPaired =
    !isConnected && status?.status !== 'disconnected' && Boolean(status?.account?.phoneNumber)

  const connectBlockReason = !isConnected && !isPaired ? status?.connectBlockReason : null

  // Server o'zi qayta ulanadi: sahifa shu holatda ochilsa ham natija yangilanib tursin.
  useEffect(() => {
    if (isPaired) startPolling()
  }, [isPaired, startPolling])

  const whatsappDescription = isConnected
    ? (status?.account?.phoneNumber || status?.account?.connectedName || 'Ulangan')
    : status?.status === 'service_unavailable'
      ? 'Xizmat ishlamayapti'
      : isPaired
        ? (status?.status === 'error' ? 'Ulanishda xatolik' : 'Qayta ulanmoqda...')
        : connectBlockReason ? 'Ulanmagan' : 'QR kod orqali ulang'

  const openQRModal = () => {
    if (!isPaired) setModalOpen(true)
    handleConnectQR()
  }

  return (
    <>
      <WhatsAppCard
        icon={<MessageCircle className="h-4 w-4 text-white" />}
        title="WhatsApp"
        description={whatsappDescription}
        status={isConnected ? "online" : "offline"}
        loading={loading}
        onDisconnect={isConnected || isPaired ? handleDisconnect : undefined}
        onAction={!isConnected && !connectBlockReason ? openQRModal : undefined}
        actionLabel={isPaired ? "Qayta ulash" : "Ulash"}
        actionDisabled={connecting || loading}
        disconnectDisabled={disconnecting}
      >
        {connectBlockReason ? (
          <p className="text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">{connectBlockReason}</p>
        ) : null}
      </WhatsAppCard>

      <Dialog open={modalOpen} onOpenChange={(open) => !open && handleCloseModal()}>
        <DialogContent
          className="w-[320px] max-w-[calc(100vw-2rem)] p-4 gap-3"
          showCloseButton={!connecting}
        >
          <DialogHeader className="space-y-1">
            <DialogTitle className="text-base">WhatsApp ulash</DialogTitle>
            <DialogDescription className="text-xs">
              WhatsApp ilovasida QR skaner oching va kodni skanerlang
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center py-2">
            {qrCode ? (
              <Image
                src={qrCode}
                alt="WhatsApp QR"
                className="h-[180px] w-45 rounded-lg border border-border object-contain"
                width={180}
                height={180}
              />
            ) : qrError && !connecting ? (
              <p
                role="alert"
                className="flex h-[180px] w-45 items-center justify-center rounded-lg border border-border p-3 text-center text-sm text-destructive"
              >
                {qrError}
              </p>
            ) : (
              <div className="flex h-[180px] w-45 items-center justify-center rounded-lg border border-border bg-neutral-200/30 dark:bg-neutral-800/30">
                <Loader2 className="h-8 w-8 animate-spin text-green-500" />
              </div>
            )}
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" size="sm" onClick={handleCloseModal} disabled={connecting}>
              Bekor qilish
            </Button>
            <Button size="sm" onClick={handleConnectQR} disabled={connecting}>
              {connecting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              Yangilash
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
