"use client"

import { useState, useEffect, useRef } from "react"
import { MessageCircle, Loader2, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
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
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

interface WhatsAppStatus {
  connected: boolean
  phoneNumber?: string
  name?: string
  connectedAt?: string
}

export function WhatsAppWebSettings() {
  const [status, setStatus] = useState<WhatsAppStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  const [qrCode, setQrCode] = useState<string | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const pollRef = useRef<NodeJS.Timeout | null>(null)

  useEffect(() => {
    fetchStatus()
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [])

  const fetchStatus = async () => {
    try {
      const res = await fetch("/api/integrations/whatsapp-web/status")
      if (res.ok) {
        const data = await res.json()
        setStatus(data)
        if (data.connected) {
          setQrCode(null)
          setModalOpen(false)
          if (pollRef.current) clearInterval(pollRef.current)
        }
      }
    } catch (error) {
      console.error("Failed to fetch WhatsApp status:", error)
    } finally {
      setLoading(false)
    }
  }

  const startPolling = () => {
    if (pollRef.current) clearInterval(pollRef.current)
    pollRef.current = setInterval(fetchStatus, 3000)
  }

  const handleConnectQR = async () => {
    setConnecting(true)
    setQrCode(null)
    try {
      const connectRes = await fetchWithCsrf("/api/integrations/whatsapp-web/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
      if (!connectRes.ok) {
        const err = await connectRes.json()
        console.error("Failed to start connection:", err)
        setConnecting(false)
        return
      }
      startPolling()
      for (let i = 0; i < 60; i++) {
        await new Promise(r => setTimeout(r, 1000))
        const qrRes = await fetch("/api/integrations/whatsapp-web/qr")
        if (qrRes.ok) {
          const data = await qrRes.json()
          if (data.qrCode) {
            const qrDataUrl = await QRCode.toDataURL(data.qrCode, { width: 256, margin: 2 })
            setQrCode(qrDataUrl)
            setConnecting(false)
            return
          }
          if (data.status === "connected") {
            setModalOpen(false)
            await fetchStatus()
            setConnecting(false)
            return
          }
        }
      }
      setConnecting(false)
    } catch (error) {
      console.error("Failed to get QR code:", error)
      setConnecting(false)
    }
  }

  const handleDisconnect = async () => {
    setDisconnecting(true)
    try {
      const res = await fetchWithCsrf("/api/integrations/whatsapp-web/disconnect", { method: "POST" })
      if (res.ok) {
        setStatus({ connected: false })
        setQrCode(null)
        setModalOpen(false)
      }
    } catch (error) {
      console.error("Failed to disconnect WhatsApp:", error)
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
  const whatsappDescription = isConnected
    ? (status?.phoneNumber || status?.name || 'Ulangan')
    : 'QR kod orqali ulang'

  const openQRModal = () => {
    setModalOpen(true)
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
        onDisconnect={isConnected ? handleDisconnect : undefined}
        onAction={!isConnected ? openQRModal : undefined}
        actionLabel="Ulash"
        actionDisabled={connecting}
        disconnectDisabled={disconnecting}
      />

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
                className="h-[180px] w-[180px] rounded-lg border border-border object-contain"
                width={180}
                height={180}
              />
            ) : (
              <div className="flex h-[180px] w-[180px] items-center justify-center rounded-lg border border-border bg-neutral-200/30 dark:bg-neutral-800/30">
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
