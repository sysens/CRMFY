import { NextRequest, NextResponse } from "next/server"
import { getMetricsHandler, getMetricsJSONHandler } from "@/lib/server/telegram-metrics"
import { logger } from "@/lib/server/logger"
import { sessionManager } from "@/lib/server/telegram-session-manager"
import { getIP } from "@/lib/server/rate-limit"
import { secureCompareSecret } from "@/lib/server/telegram/secure-compare"

/**
 * Telegram Metrics Endpoint
 * 
 * GET /api/metrics/telegram - Prometheus format
 * GET /api/metrics/telegram?format=json - JSON format
 * 
 * ✅ Requires API key authentication
 */
export async function GET(req: NextRequest) {
  // ✅ API Key authentication
  const authorization = req.headers.get("authorization")
  const bearerToken =
    typeof authorization === "string" && authorization.startsWith("Bearer ")
      ? authorization.slice(7).trim()
      : null
  const apiKey = req.headers.get("x-api-key") || bearerToken
  const expectedApiKey = process.env.METRICS_API_KEY
  
  if (!expectedApiKey) {
    logger.error("METRICS_API_KEY not configured")
    return NextResponse.json(
      { error: "Metrics endpoint not configured" },
      { status: 503 }
    )
  }
  
  if (!apiKey || !secureCompareSecret(apiKey, expectedApiKey)) {
    const ip = getIP(req)
    logger.warn({ ip }, "Unauthorized metrics access attempt")
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    )
  }
  
  const format = req.nextUrl.searchParams.get("format")
  
  try {
    if (format === "json") {
      const baseMetrics = await getMetricsJSONHandler()

      return NextResponse.json({
        ...baseMetrics,
        session_manager: await sessionManager.getMetrics(),
      })
    }
    
    // Default: Prometheus format
    const baseMetrics = await getMetricsHandler()
    
    // ✅ Add session manager metrics
    const sessionStats = await sessionManager.getMetrics()
    
    const sessionMetrics = `
# HELP telegram_sessions_total Total sessions
# TYPE telegram_sessions_total gauge
telegram_sessions_total ${sessionStats.total_sessions}

# HELP telegram_sessions_valid Valid sessions
# TYPE telegram_sessions_valid gauge
telegram_sessions_valid ${sessionStats.valid_sessions}
`
    
    const allMetrics = baseMetrics + sessionMetrics
    
    return new NextResponse(allMetrics, {
      headers: {
        "Content-Type": "text/plain; version=0.0.4",
      },
    })
  } catch (error) {
    logger.error({ err: error }, "Failed to get metrics")
    return NextResponse.json(
      { error: "Failed to get metrics" },
      { status: 500 }
    )
  }
}
