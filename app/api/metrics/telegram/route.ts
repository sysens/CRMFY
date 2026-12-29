import { NextRequest, NextResponse } from "next/server"
import { getMetricsHandler, getMetricsJSONHandler } from "@/lib/server/telegram-metrics"
import { logger } from "@/lib/server/logger"
import { telegramCircuitBreaker, redisCircuitBreaker } from "@/lib/server/circuit-breaker"
import { userInfoCache, chatCache, mediaMetadataCache } from "@/lib/server/multi-level-cache"
import { sessionManager } from "@/lib/server/telegram-session-manager"
import { chatValidator } from "@/lib/server/telegram-chat-validator"
import { cacheWarmer } from "@/lib/server/telegram-cache-warmer"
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
      const baseMetrics = getMetricsJSONHandler()
      
      // ✅ Add new metrics
      const enhancedMetrics = {
        ...baseMetrics,
        circuit_breakers: {
          telegram: telegramCircuitBreaker.getMetrics(),
          redis: redisCircuitBreaker.getMetrics()
        },
        caches: {
          user_info: userInfoCache.getStats(),
          chat: chatCache.getStats(),
          media_metadata: mediaMetadataCache.getStats()
        },
        session_manager: sessionManager.getMetrics(),
        chat_validator: chatValidator.getMetrics(),
        cache_warmer: cacheWarmer.getMetrics()
      }
      
      return NextResponse.json(enhancedMetrics)
    }
    
    // Default: Prometheus format
    const baseMetrics = getMetricsHandler()
    
    // ✅ Add circuit breaker metrics
    const cbTelegram = telegramCircuitBreaker.getMetrics()
    const cbRedis = redisCircuitBreaker.getMetrics()
    
    const cbMetrics = `
# HELP telegram_circuit_breaker_state Circuit breaker state (0=CLOSED, 1=OPEN, 2=HALF_OPEN)
# TYPE telegram_circuit_breaker_state gauge
telegram_circuit_breaker_state{name="${cbTelegram.name}"} ${cbTelegram.state === 'CLOSED' ? 0 : cbTelegram.state === 'OPEN' ? 1 : 2}
telegram_circuit_breaker_state{name="${cbRedis.name}"} ${cbRedis.state === 'CLOSED' ? 0 : cbRedis.state === 'OPEN' ? 1 : 2}

# HELP telegram_circuit_breaker_failures Circuit breaker failure count
# TYPE telegram_circuit_breaker_failures gauge
telegram_circuit_breaker_failures{name="${cbTelegram.name}"} ${cbTelegram.failure_count}
telegram_circuit_breaker_failures{name="${cbRedis.name}"} ${cbRedis.failure_count}
`
    
    // ✅ Add cache metrics
    const userInfoStats = userInfoCache.getStats()
    const chatStats = chatCache.getStats()
    
    const cacheMetrics = `
# HELP telegram_cache_l1_size L1 cache size
# TYPE telegram_cache_l1_size gauge
telegram_cache_l1_size{cache="${userInfoStats.prefix}"} ${userInfoStats.l1Size}
telegram_cache_l1_size{cache="${chatStats.prefix}"} ${chatStats.l1Size}

# HELP telegram_cache_hits_total Cache hits by level
# TYPE telegram_cache_hits_total counter
telegram_cache_hits_total{cache="${userInfoStats.prefix}",level="L1"} ${userInfoStats.l1Hits}
telegram_cache_hits_total{cache="${userInfoStats.prefix}",level="L2"} ${userInfoStats.l2Hits}
telegram_cache_hits_total{cache="${chatStats.prefix}",level="L1"} ${chatStats.l1Hits}
telegram_cache_hits_total{cache="${chatStats.prefix}",level="L2"} ${chatStats.l2Hits}

# HELP telegram_cache_misses_total Cache misses
# TYPE telegram_cache_misses_total counter
telegram_cache_misses_total{cache="${userInfoStats.prefix}"} ${userInfoStats.misses}
telegram_cache_misses_total{cache="${chatStats.prefix}"} ${chatStats.misses}
`
    
    // ✅ Add session manager metrics
    const sessionStats = sessionManager.getMetrics()
    
    const sessionMetrics = `
# HELP telegram_sessions_total Total sessions
# TYPE telegram_sessions_total gauge
telegram_sessions_total ${sessionStats.total_sessions}

# HELP telegram_sessions_valid Valid sessions
# TYPE telegram_sessions_valid gauge
telegram_sessions_valid ${sessionStats.valid_sessions}
`
    
    const allMetrics = baseMetrics + cbMetrics + cacheMetrics + sessionMetrics
    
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
