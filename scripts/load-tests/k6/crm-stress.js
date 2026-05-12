/**
 * EduCRM K6 stress test
 * --------------------
 * Cel: 1k → 10k → 50k → 100k mijozdan kelayotgan webhook / web-form
 * trafigida tizim qotib qolmasligi, DDOS holatiga aylanmasligi va
 * malumotlar yoqolmasligini tasdiqlash.
 *
 * Endpoints sinaladi:
 *   - POST /api/public/webform/{WEBFORM_ID}     (web-form lead)
 *   - POST /api/public/zernio/webhook           (chat platforma webhook)
 *   - POST /api/load-tests/telegram/inbound     (sintetik telegram payload)
 *
 * Ishga tushirish:
 *   $ k6 run -e BASE_URL=https://staging.example.com \
 *            -e WEBFORM_ID=cmxxxxxx \
 *            -e WEBFORM_TOKEN=...  \
 *            -e MODE=stress  scripts/load-tests/k6/crm-stress.js
 *
 * Mode'lar:
 *   smoke   — 50 VU dan past, qisqa (5 daqiqa) — bosma test
 *   average — 1000 VU, 15 daqiqa — odatiy yuk
 *   stress  — 1k → 10k → 50k → 100k bosqichli, 90 daqiqa
 *   spike   — birdaniga 50k VU, 5 daqiqa
 *   soak    — 5000 VU, 4 soat — xotira oqimini aniqlash
 *
 * Threshold'lar:
 *   - p95 latency < 500ms
 *   - http_req_failed < 1% (success rate > 99%)
 *   - cron-yacheng tushib qolmasligi: dropped iterations < 0.5%
 */

import http from 'k6/http'
import { check, sleep, group } from 'k6'
import { Counter, Rate, Trend } from 'k6/metrics'
import { randomString, randomIntBetween } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js'

// ============================================================================
// Custom metrics
// ============================================================================
const leadsCreatedCounter = new Counter('leads_created')
const webformSuccessRate = new Rate('webform_success_rate')
const webhookSuccessRate = new Rate('webhook_success_rate')
const webformLatency = new Trend('webform_latency_ms', true)
const webhookLatency = new Trend('webhook_latency_ms', true)
const droppedIterations = new Counter('iterations_dropped')

// ============================================================================
// Env config
// ============================================================================
const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000'
const WEBFORM_ID = __ENV.WEBFORM_ID || ''
const WEBFORM_TOKEN = __ENV.WEBFORM_TOKEN || ''
const LOAD_TEST_SECRET = __ENV.LOAD_TEST_SECRET || ''
const CHANNEL_ACCOUNT_ID = __ENV.CHANNEL_ACCOUNT_ID || ''
const MODE = (__ENV.MODE || 'stress').toLowerCase()
const REQUEST_TIMEOUT = __ENV.REQUEST_TIMEOUT || '30s'

// ============================================================================
// Scenario / stages selection per mode
// ============================================================================
//
// K6 "ramping-arrival-rate" executor — server tomonida RPS bo'yicha
// yuklashni kafolatlaydi (VU sonidan qat'iy nazar). Bu real-world DDOS
// scenariy uchun mosroq, chunki client sekinlashganda ham yuk pasaymaydi.
//
function buildScenarios() {
  if (MODE === 'smoke') {
    return {
      smoke: {
        executor: 'constant-arrival-rate',
        rate: 50,
        timeUnit: '1s',
        duration: '5m',
        preAllocatedVUs: 200,
        maxVUs: 500,
        exec: 'mixedTraffic',
      },
    }
  }

  if (MODE === 'average') {
    return {
      average: {
        executor: 'ramping-arrival-rate',
        startRate: 100,
        timeUnit: '1s',
        preAllocatedVUs: 2000,
        maxVUs: 4000,
        stages: [
          { duration: '2m', target: 500 },
          { duration: '10m', target: 1000 },
          { duration: '3m', target: 100 },
        ],
        exec: 'mixedTraffic',
      },
    }
  }

  if (MODE === 'spike') {
    return {
      spike: {
        executor: 'ramping-arrival-rate',
        startRate: 100,
        timeUnit: '1s',
        preAllocatedVUs: 5000,
        maxVUs: 15000,
        stages: [
          { duration: '30s', target: 100 },
          { duration: '30s', target: 10000 }, // tezda 10k RPS gacha ko'tariladi
          { duration: '2m', target: 10000 },
          { duration: '1m', target: 100 },
          { duration: '1m', target: 0 },
        ],
        exec: 'mixedTraffic',
      },
    }
  }

  if (MODE === 'soak') {
    return {
      soak: {
        executor: 'constant-arrival-rate',
        rate: 500,
        timeUnit: '1s',
        duration: '4h',
        preAllocatedVUs: 1500,
        maxVUs: 3000,
        exec: 'mixedTraffic',
      },
    }
  }

  // 'stress' — bosqichli yuklash: 1k → 10k → 50k → 100k mijoz
  return {
    stress: {
      executor: 'ramping-arrival-rate',
      startRate: 100,
      timeUnit: '1s',
      preAllocatedVUs: 5000,
      maxVUs: 25000,
      stages: [
        // Bosqich 1: 1000 RPS ga olib chiqamiz (~ 1k mijoz/soniyada)
        { duration: '3m', target: 1000 },
        { duration: '5m', target: 1000 },

        // Bosqich 2: 10k RPS
        { duration: '5m', target: 10000 },
        { duration: '10m', target: 10000 },

        // Bosqich 3: 50k RPS — bu yerda 429 / circuit breaker boshlanadi
        { duration: '10m', target: 50000 },
        { duration: '15m', target: 50000 },

        // Bosqich 4: 100k RPS — peak load test
        { duration: '10m', target: 100000 },
        { duration: '15m', target: 100000 },

        // Cooldown
        { duration: '5m', target: 1000 },
        { duration: '2m', target: 0 },
      ],
      exec: 'mixedTraffic',
    },
  }
}

export const options = {
  scenarios: buildScenarios(),
  thresholds: {
    // Asosiy SLO'lar
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500', 'p(99)<1500'],

    // Endpoint-specific
    webform_success_rate: ['rate>0.99'],
    webhook_success_rate: ['rate>0.99'],
    webform_latency_ms: ['p(95)<400'],
    webhook_latency_ms: ['p(95)<400'],

    // Tushib qolish (dropped iterations)
    dropped_iterations: ['count<1000'],

    // Status-code distribution: 429 rate limit — kutilgan, lekin 5xx — yo'q
    'http_req_failed{status_class:5xx}': ['rate<0.001'],
  },
  noConnectionReuse: false,
  insecureSkipTLSVerify: true,
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
}

// ============================================================================
// Helpers
// ============================================================================
function uzbekPhone() {
  const prefixes = ['90', '91', '93', '94', '97', '98', '99']
  const prefix = prefixes[randomIntBetween(0, prefixes.length - 1)]
  const rest = String(randomIntBetween(1_000_000, 9_999_999))
  return `+998${prefix}${rest}`
}

function syntheticName(seed) {
  const first = ['Ali', 'Vali', 'Salim', 'Aziz', 'Dilshod', 'Nodir', 'Maxsud']
  const last = ['Karimov', 'Yusupov', 'Aliyev', 'Rasulov', 'Sodiqov', 'Toirov']
  return `${first[seed % first.length]} ${last[(seed * 13) % last.length]}`
}

function webformPayload(vu, iter) {
  return JSON.stringify({
    name: syntheticName(vu + iter),
    phone: uzbekPhone(),
    email: `test+${vu}-${iter}-${randomString(6)}@example.com`,
    comment: `K6 stress test — VU ${vu} iter ${iter}`,
    submissionToken: WEBFORM_TOKEN,
  })
}

function zernioWebhookPayload(vu, iter) {
  return JSON.stringify({
    event: 'message.received',
    accountId: CHANNEL_ACCOUNT_ID || 'k6-account',
    platform: 'instagram',
    conversation: {
      id: `k6-conv-${vu}-${iter}`,
      participantId: `${1_000_000 + vu * 1000 + iter}`,
      participantName: `K6 User ${vu}-${iter}`,
    },
    message: {
      id: `k6-msg-${vu}-${iter}-${randomString(4)}`,
      text: 'Salom, K6 test xabari',
      direction: 'incoming',
      createdAt: new Date().toISOString(),
    },
  })
}

function telegramInboundPayload(vu, iter) {
  return JSON.stringify({
    channelAccountId: CHANNEL_ACCOUNT_ID || 'k6-tg-account',
    senderId: 1_000_000 + vu * 1000 + iter,
    chatId: 2_000_000 + vu * 1000 + iter,
    messageId: vu * 100000 + iter,
    text: 'k6 stress inbound',
    sentAt: new Date().toISOString(),
  })
}

function commonHeaders(extra) {
  return Object.assign(
    {
      'Content-Type': 'application/json',
      'User-Agent': 'k6-crm-stress/1.0',
      'X-K6-Run': __ENV.K6_RUN_ID || 'local',
    },
    extra || {}
  )
}

function postJson(url, body, headers, tag) {
  const params = {
    headers,
    timeout: REQUEST_TIMEOUT,
    tags: { endpoint: tag },
  }
  const res = http.post(url, body, params)
  return res
}

// ============================================================================
// Scenarios
// ============================================================================

export function mixedTraffic() {
  const vu = __VU
  const iter = __ITER
  const roll = (vu + iter) % 10

  // 60% webform, 30% zernio webhook, 10% telegram inbound — real-life
  // proportsiyaga yaqin (form lead'lar eng ko'p).
  if (roll < 6) {
    submitWebform(vu, iter)
  } else if (roll < 9) {
    sendZernioWebhook(vu, iter)
  } else {
    sendTelegramInbound(vu, iter)
  }

  // Mijoz behavior: bo'shliq qoldirmaslik uchun bir nechta tezkor iteratsiya
  sleep(randomIntBetween(0, 1) * 0.05)
}

function submitWebform(vu, iter) {
  if (!WEBFORM_ID) {
    droppedIterations.add(1)
    return
  }

  group('webform_submit', () => {
    const url = `${BASE_URL}/api/public/webform/${WEBFORM_ID}`
    const start = Date.now()
    const res = postJson(url, webformPayload(vu, iter), commonHeaders(), 'webform')
    const latency = Date.now() - start

    webformLatency.add(latency)
    const ok = check(res, {
      'webform 2xx': (r) => r.status >= 200 && r.status < 300,
      'webform not 5xx': (r) => r.status < 500,
    })
    webformSuccessRate.add(ok)
    if (ok) leadsCreatedCounter.add(1)
  })
}

function sendZernioWebhook(vu, iter) {
  group('zernio_webhook', () => {
    const url = `${BASE_URL}/api/public/zernio/webhook`
    const start = Date.now()
    const res = postJson(
      url,
      zernioWebhookPayload(vu, iter),
      commonHeaders(
        LOAD_TEST_SECRET ? { 'X-Load-Test-Secret': LOAD_TEST_SECRET } : {}
      ),
      'zernio_webhook'
    )
    const latency = Date.now() - start
    webhookLatency.add(latency)
    const ok = check(res, {
      'zernio 2xx or 202': (r) => r.status >= 200 && r.status < 300,
      'zernio not 5xx': (r) => r.status < 500,
    })
    webhookSuccessRate.add(ok)
  })
}

function sendTelegramInbound(vu, iter) {
  group('telegram_inbound', () => {
    const url = `${BASE_URL}/api/load-tests/telegram/inbound`
    const start = Date.now()
    const res = postJson(
      url,
      telegramInboundPayload(vu, iter),
      commonHeaders(
        LOAD_TEST_SECRET ? { 'X-Load-Test-Secret': LOAD_TEST_SECRET } : {}
      ),
      'telegram_inbound'
    )
    const latency = Date.now() - start
    webhookLatency.add(latency)
    const ok = check(res, {
      'telegram 2xx': (r) => r.status >= 200 && r.status < 300,
      'telegram not 5xx': (r) => r.status < 500,
    })
    webhookSuccessRate.add(ok)
  })
}

// ============================================================================
// Summary export — pretty CI output
// ============================================================================
export function handleSummary(data) {
  return {
    stdout: textSummary(data),
    'reports/k6-summary.json': JSON.stringify(data, null, 2),
  }
}

function textSummary(data) {
  const m = data.metrics
  const lines = []
  lines.push('================================================================')
  lines.push(`  EduCRM K6 stress test — mode: ${MODE}`)
  lines.push('================================================================')
  lines.push(`Requests: ${formatCount(m.http_reqs)}`)
  lines.push(`Failed:   ${formatRate(m.http_req_failed)}`)
  lines.push(`p95 lat:  ${formatTrend(m.http_req_duration, 'p(95)')} ms`)
  lines.push(`p99 lat:  ${formatTrend(m.http_req_duration, 'p(99)')} ms`)
  lines.push(`Leads:    ${formatCount(m.leads_created)}`)
  lines.push(`Dropped:  ${formatCount(m.iterations_dropped)}`)
  lines.push('----------------------------------------------------------------')

  for (const [key, value] of Object.entries(m)) {
    if (key.startsWith('webform_') || key.startsWith('webhook_')) {
      if (value.type === 'trend') {
        lines.push(`${key.padEnd(30)} p95=${formatTrend(value, 'p(95)')} ms`)
      } else if (value.type === 'rate') {
        lines.push(`${key.padEnd(30)} rate=${formatRate(value)}`)
      }
    }
  }

  lines.push('================================================================')
  return lines.join('\n') + '\n'
}

function formatCount(metric) {
  if (!metric || !metric.values) return '0'
  return String(metric.values.count ?? 0)
}

function formatRate(metric) {
  if (!metric || !metric.values) return '0.00%'
  const rate = metric.values.rate ?? 0
  return (rate * 100).toFixed(2) + '%'
}

function formatTrend(metric, key) {
  if (!metric || !metric.values || metric.values[key] == null) return '—'
  return metric.values[key].toFixed(1)
}
