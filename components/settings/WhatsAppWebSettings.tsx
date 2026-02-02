"use client"

import { useState, useEffect, useRef } from "react"
import { MessageCircle, CheckCircle2, Loader2, Unplug, QrCode, Smartphone, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import QRCode from "qrcode"
import Image from "next/image"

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
  const [showQR, setShowQR] = useState(false)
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
          setShowQR(false)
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
    setShowQR(true)
    setQrCode(null)
    try {
      const connectRes = await fetch("/api/integrations/whatsapp-web/connect", {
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
      const res = await fetch("/api/integrations/whatsapp-web/disconnect", {
        method: "POST"
      })
      if (res.ok) {
        setStatus({ connected: false })
        setQrCode(null)
        setShowQR(false)
      }
    } catch (error) {
      console.error("Failed to disconnect WhatsApp:", error)
    } finally {
      setDisconnecting(false)
    }
  }

  const handleCancel = () => {
    setQrCode(null)
    setShowQR(false)
    if (pollRef.current) clearInterval(pollRef.current)
  }

  const isConnected = status?.connected

  return (
    <div className={cn(
      "group relative overflow-hidden rounded-2xl border transition-all duration-300",
      "bg-gradient-to-br from-white to-gray-50/50 dark:from-gray-900 dark:to-gray-900/50",
      isConnected 
        ? "border-green-200 dark:border-green-900/50 shadow-lg shadow-green-500/5" 
        : "border-gray-200 dark:border-gray-800 hover:border-green-300 dark:hover:border-green-800"
    )}>
      <div className={cn(
        "absolute inset-0 opacity-0 transition-opacity duration-300",
        "bg-gradient-to-br from-green-500/5 to-emerald-500/5",
        !isConnected && "group-hover:opacity-100"
      )} />
      
      <div className="relative p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className={cn(
              "flex h-14 w-14 items-center justify-center rounded-2xl transition-all duration-300",
              "bg-gradient-to-br from-green-500 to-emerald-600",
              "shadow-lg shadow-green-500/25"
            )}>
              <MessageCircle className="h-7 w-7 text-white" />
            </div>
            
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-gray-900 dark:text-white">WhatsApp</h3>
                {isConnected && (
                  <Badge variant="outline" className="border-green-200 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-900/30 dark:text-green-300">
                    <CheckCircle2 className="mr-1 h-3 w-3" />
                    Ulangan
                  </Badge>
                )}
              </div>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                WhatsApp orqali mijozlar bilan aloqa
              </p>
            </div>
          </div>

          {loading ? (
            <div className="flex h-10 w-10 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
            </div>
          ) : isConnected ? (
            <Button
              variant="outline"
              size="sm"
              onClick={handleDisconnect}
              disabled={disconnecting}
              className="border-gray-200 text-gray-600 hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-gray-700 dark:text-gray-400 dark:hover:border-red-800 dark:hover:bg-red-900/20 dark:hover:text-red-400"
            >
              {disconnecting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Unplug className="mr-2 h-4 w-4" />
              )}
              Uzish
            </Button>
          ) : null}
        </div>

        {isConnected && status.phoneNumber && (
          <div className="mt-6 rounded-xl border border-green-100 bg-green-50/50 p-4 dark:border-green-900/30 dark:bg-green-900/10">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-green-500 to-emerald-600 text-white">
                <Smartphone className="h-5 w-5" />
              </div>
              <div>
                <p className="font-medium text-gray-900 dark:text-white">
                  {status.phoneNumber}
                </p>
                {status.name && (
                  <p className="text-sm text-gray-600 dark:text-gray-400">{status.name}</p>
                )}
              </div>
            </div>
          </div>
        )}

        {!isConnected && !loading && !showQR && (
          <div className="mt-6">
            <Button
              onClick={handleConnectQR}
              disabled={connecting}
              className="w-full h-auto flex-col gap-2 bg-gradient-to-r from-green-500 to-emerald-600 py-4 hover:from-green-600 hover:to-emerald-700"
            >
              <QrCode className="h-6 w-6" />
              <span className="text-sm font-medium">QR kod bilan ulash</span>
            </Button>
          </div>
        )}

        {showQR && (
          <div className="mt-6 space-y-4">
            <div className="flex flex-col items-center rounded-xl border border-green-100 bg-white p-6 dark:border-green-900/30 dark:bg-gray-800">
              {qrCode ? (
                <Image src={qrCode} alt="WhatsApp QR" className="h-48 w-48 rounded-lg"
                  width={192}
                  height={192}
                />
              ) : (
                <div className="flex h-48 w-48 items-center justify-center">
                  <Loader2 className="h-8 w-8 animate-spin text-green-500" />
                </div>
              )}
              <p className="mt-4 text-center text-sm text-gray-500 dark:text-gray-400">
                WhatsApp ilovasida QR skaner oching va skanerlang
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={handleCancel} className="flex-1">
                Bekor qilish
              </Button>
              <Button variant="outline" onClick={handleConnectQR} className="flex-1">
                <RefreshCw className="mr-2 h-4 w-4" />
                Yangilash
              </Button>
            </div>
          </div>
        )}

        {connecting && !showQR && (
          <div className="mt-6 flex items-center justify-center gap-2 rounded-xl border border-gray-100 bg-gray-50 p-4 dark:border-gray-800 dark:bg-gray-800/50">
            <Loader2 className="h-5 w-5 animate-spin text-green-500" />
            <span className="text-sm text-gray-600 dark:text-gray-400">Tayyorlanmoqda...</span>
          </div>
        )}
      </div>
    </div>
  )
}
