"use client"

import { logger } from "@/lib/server/logger"
/**
 * New Relic Browser Agent — brauzerda performance/errors monitoring.
 * Sozlash: .env da NEXT_PUBLIC_NEW_RELIC_LICENSE_KEY va NEXT_PUBLIC_NEW_RELIC_APPLICATION_ID (New Relic NerdGraph'dan).
 */
import { useEffect } from "react"

const licenseKey = process.env.NEXT_PUBLIC_NEW_RELIC_LICENSE_KEY
const applicationId = process.env.NEXT_PUBLIC_NEW_RELIC_APPLICATION_ID

export function NewRelicBrowserAgent() {
  useEffect(() => {
    if (typeof window === "undefined" || !licenseKey || !applicationId) return

    import("@newrelic/browser-agent/loaders/browser-agent")
      .then(({ BrowserAgent }) => {
        logger.info("New Relic Browser Agent initialization started")
        const options = {
          info: {
            licenseKey,
            applicationID: applicationId,
          },
          init: {},
          loader_config: {},
        }
        new BrowserAgent(options)
        logger.info("New Relic Browser Agent initialization completed")
      })
      .catch(() => {
        logger.error("New Relic Browser Agent initialization failed")
      })
  }, [])

  return null
}
