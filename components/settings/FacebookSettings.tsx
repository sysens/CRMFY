"use client"

import { useState, useEffect } from "react"
import { Facebook, CheckCircle2, ExternalLink, Loader2, AlertCircle, Unplug } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { t } from "@/lib/i18n/uz"

interface FacebookPage {
  id: string
  name: string
  connectedAt: string
}

interface FacebookStatus {
  connected: boolean
  page?: FacebookPage
}

export function FacebookSettings() {
  const [status, setStatus] = useState<FacebookStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)

  useEffect(() => {
    fetchStatus()
  }, [])

  const fetchStatus = async () => {
    try {
      const res = await fetch("/api/integrations/facebook/status")
      if (res.ok) {
        const data = await res.json()
        setStatus(data)
      }
    } catch (error) {
      console.error("Failed to fetch Facebook status:", error)
    } finally {
      setLoading(false)
    }
  }

  const handleConnect = async () => {
    setConnecting(true)
    try {
      const res = await fetch("/api/integrations/facebook/connect")
      if (res.ok) {
        const data = await res.json()
        if (data.authUrl) {
          window.location.href = data.authUrl
        }
      }
    } catch (error) {
      console.error("Failed to connect Facebook:", error)
    } finally {
      setConnecting(false)
    }
  }

  const handleDisconnect = async () => {
    setDisconnecting(true)
    try {
      const res = await fetch("/api/integrations/facebook/disconnect", {
        method: "POST"
      })
      if (res.ok) {
        setStatus({ connected: false })
      }
    } catch (error) {
      console.error("Failed to disconnect Facebook:", error)
    } finally {
      setDisconnecting(false)
    }
  }

  const isConnected = status?.connected

  return (
    <div className={cn(
      "group relative overflow-hidden rounded-2xl border transition-all duration-300",
      "bg-linear-to-br from-white to-gray-50/50 dark:from-gray-900 dark:to-gray-900/50",
      isConnected 
        ? "border-blue-200 dark:border-blue-900/50 shadow-lg shadow-blue-500/5" 
        : "border-gray-200 dark:border-gray-800 hover:border-blue-300 dark:hover:border-blue-800"
    )}>
      <div className={cn(
        "absolute inset-0 opacity-0 transition-opacity duration-300",
        "bg-linear-to-br from-blue-500/5 to-blue-600/5",
        !isConnected && "group-hover:opacity-100"
      )} />
      
      <div className="relative p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className={cn(
              "flex h-14 w-14 items-center justify-center rounded-2xl transition-all duration-300",
              "bg-linear-to-br from-blue-500 to-blue-600",
              "shadow-lg shadow-blue-500/25"
            )}>
              <Facebook className="h-7 w-7 text-white" />
            </div>
            
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-gray-900 dark:text-white">Facebook</h3>
                {isConnected && (
                  <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-900/30 dark:text-blue-300">
                    <CheckCircle2 className="mr-1 h-3 w-3" />
                    Ulangan
                  </Badge>
                )}
              </div>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {t("settings.facebook.description")}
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
              {t("settings.facebook.disconnect")}
            </Button>
          ) : (
            <Button
              onClick={handleConnect}
              disabled={connecting}
              className="bg-linear-to-r from-blue-500 to-blue-600 text-white shadow-lg shadow-blue-500/25 transition-all hover:shadow-xl hover:shadow-blue-500/30"
            >
              {connecting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <ExternalLink className="mr-2 h-4 w-4" />
              )}
              {t("settings.facebook.connect")}
            </Button>
          )}
        </div>

        {isConnected && status.page && (
          <div className="mt-6 rounded-xl border border-blue-100 bg-blue-50/50 p-4 dark:border-blue-900/30 dark:bg-blue-900/10">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-linear-to-br from-blue-500 to-blue-600 text-sm font-medium text-white">
                {status.page.name.charAt(0).toUpperCase()}
              </div>
              <div>
                <p className="font-medium text-gray-900 dark:text-white">
                  {status.page.name}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {t("settings.facebook.connectedSince", {
                    date: new Date(status.page.connectedAt).toLocaleDateString("uz-UZ")
                  })}
                </p>
              </div>
            </div>
          </div>
        )}

        {!isConnected && !loading && (
          <div className="mt-6 flex items-start gap-3 rounded-xl border border-gray-100 bg-gray-50/50 p-4 dark:border-gray-800 dark:bg-gray-800/50">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-gray-400" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {t("settings.facebook.ctaTitle")}
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t("settings.facebook.ctaDescription")}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
