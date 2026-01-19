"use client"

import { useState, useEffect } from "react"
import { Music2, CheckCircle2, ExternalLink, Loader2, AlertCircle, Unplug } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

interface TikTokAccount {
  id: string
  username: string
  displayName?: string
  connectedAt: string
}

interface TikTokStatus {
  connected: boolean
  account?: TikTokAccount
}

export function TikTokSettings() {
  const [status, setStatus] = useState<TikTokStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)

  useEffect(() => {
    fetchStatus()
  }, [])

  const fetchStatus = async () => {
    try {
      const res = await fetch("/api/integrations/tiktok/status")
      if (res.ok) {
        const data = await res.json()
        setStatus(data)
      }
    } catch (error) {
      console.error("Failed to fetch TikTok status:", error)
    } finally {
      setLoading(false)
    }
  }

  const handleConnect = async () => {
    setConnecting(true)
    try {
      const res = await fetch("/api/integrations/tiktok/connect")
      if (res.ok) {
        const data = await res.json()
        if (data.authUrl) {
          window.location.href = data.authUrl
        }
      }
    } catch (error) {
      console.error("Failed to connect TikTok:", error)
    } finally {
      setConnecting(false)
    }
  }

  const handleDisconnect = async () => {
    setDisconnecting(true)
    try {
      const res = await fetch("/api/integrations/tiktok/disconnect", {
        method: "POST"
      })
      if (res.ok) {
        setStatus({ connected: false })
      }
    } catch (error) {
      console.error("Failed to disconnect TikTok:", error)
    } finally {
      setDisconnecting(false)
    }
  }

  const isConnected = status?.connected

  return (
    <div className={cn(
      "group relative overflow-hidden rounded-2xl border transition-all duration-300",
      "bg-gradient-to-br from-white to-gray-50/50 dark:from-gray-900 dark:to-gray-900/50",
      isConnected 
        ? "border-gray-300 dark:border-gray-700 shadow-lg shadow-gray-500/5" 
        : "border-gray-200 dark:border-gray-800 hover:border-gray-400 dark:hover:border-gray-600"
    )}>
      <div className={cn(
        "absolute inset-0 opacity-0 transition-opacity duration-300",
        "bg-gradient-to-br from-pink-500/5 via-gray-500/5 to-cyan-500/5",
        !isConnected && "group-hover:opacity-100"
      )} />
      
      <div className="relative p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className={cn(
              "flex h-14 w-14 items-center justify-center rounded-2xl transition-all duration-300",
              "bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 dark:from-white dark:via-gray-100 dark:to-white",
              "shadow-lg shadow-gray-900/25 dark:shadow-white/25"
            )}>
              <Music2 className="h-7 w-7 text-white dark:text-gray-900" />
            </div>
            
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-gray-900 dark:text-white">TikTok</h3>
                {isConnected && (
                  <Badge variant="outline" className="border-gray-300 bg-gray-100 text-gray-700 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300">
                    <CheckCircle2 className="mr-1 h-3 w-3" />
                    Ulangan
                  </Badge>
                )}
              </div>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                TikTok biznes akkaunti bilan integratsiya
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
          ) : (
            <Button
              onClick={handleConnect}
              disabled={connecting}
              className="bg-gradient-to-r from-gray-900 to-gray-800 text-white shadow-lg shadow-gray-900/25 transition-all hover:shadow-xl hover:shadow-gray-900/30 dark:from-white dark:to-gray-100 dark:text-gray-900"
            >
              {connecting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <ExternalLink className="mr-2 h-4 w-4" />
              )}
              Ulash
            </Button>
          )}
        </div>

        {isConnected && status.account && (
          <div className="mt-6 rounded-xl border border-gray-200 bg-gray-50/50 p-4 dark:border-gray-700 dark:bg-gray-800/50">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-gray-900 to-gray-800 text-sm font-medium text-white dark:from-white dark:to-gray-100 dark:text-gray-900">
                {status.account.username.charAt(0).toUpperCase()}
              </div>
              <div>
                <p className="font-medium text-gray-900 dark:text-white">
                  @{status.account.username}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {new Date(status.account.connectedAt).toLocaleDateString("uz-UZ")} dan beri ulangan
                </p>
              </div>
            </div>
          </div>
        )}

        {!isConnected && !loading && (
          <div className="mt-6 flex items-start gap-3 rounded-xl border border-amber-100 bg-amber-50/50 p-4 dark:border-amber-900/30 dark:bg-amber-900/10">
            <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-500" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-amber-800 dark:text-amber-200">
                TikTok Business akkaunti kerak
              </p>
              <p className="text-xs text-amber-600 dark:text-amber-400">
                TikTok Business Center akkaunti va TikTok Developer hisobingiz bo'lishi kerak.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
