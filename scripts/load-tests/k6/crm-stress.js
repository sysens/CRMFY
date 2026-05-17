/**
 * EduCRM K6 stress test
 * --------------------
 * Source-by-source load test: webform, Zernio webhook, Telegram, WhatsApp Web,
 * TikTok yoki hammasini bir vaqtda alohida 100% rate bilan tekshiradi.
 *
 * Misollar:
 *   k6 run -e BASE_URL=https://staging.crmfy.uz -e TARGET=webform \
 *     -e WEBFORM_ID=cmxxxx -e LOAD_TEST_SECRET=... -e MODE=average \
 *     scripts/load-tests/k6/crm-stress.js
 *
 *   k6 run -e BASE_URL=https://staging.crmfy.uz -e TARGET=all \
 *     -e TARGETS=webform,zernio-instagram,zernio-facebook,telegram,whatsapp-web,tiktok \
 *     -e LOAD_TEST_SECRET=... -e ZERNIO_WEBHOOK_SECRET=... \
 *     scripts/load-tests/k6/crm-stress.js
 *
 * TARGET:
 *   mixed             - eski production-like mix
 *   webform           - 100% public webform webhook
 *   zernio            - 100% Zernio Instagram alias
 *   zernio-instagram  - 100% Zernio Instagram webhook
 *   zernio-facebook   - 100% Zernio Facebook webhook
 *   zernio-tiktok     - 100% Zernio TikTok webhook
 *   telegram          - 100% test-only Telegram inbound
 *   whatsapp-web      - 100% test-only WhatsApp Web inbound
 *   tiktok            - 100% native TikTok webhook
 *   all               - TARGETS ichidagi har bir source uchun alohida 100% scenario
 */

import crypto from 'k6/crypto'
import http from 'k6/http'
import { check, group, sleep } from 'k6'
import { Counter, Rate, Trend } from 'k6/metrics'
import { randomIntBetween, randomString } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js'

// ============================================================================
// Custom metrics
// ============================================================================
const ingestionSuccessRate = new Rate('ingestion_success_rate')
const ingestionLatency = new Trend('ingestion_latency_ms', true)
const droppedIterations = new Counter('iterations_dropped')
const ingestionStatus0 = new Counter('ingestion_status_0')
const ingestionStatus2xx = new Counter('ingestion_status_2xx')
const ingestionStatus3xx = new Counter('ingestion_status_3xx')
const ingestionStatus4xx = new Counter('ingestion_status_4xx')
const ingestionStatus5xx = new Counter('ingestion_status_5xx')
const ingestionStatus400 = new Counter('ingestion_status_400')
const ingestionStatus401 = new Counter('ingestion_status_401')
const ingestionStatus403 = new Counter('ingestion_status_403')
const ingestionStatus404 = new Counter('ingestion_status_404')
const ingestionStatus409 = new Counter('ingestion_status_409')
const ingestionStatus422 = new Counter('ingestion_status_422')
const ingestionStatus429 = new Counter('ingestion_status_429')
const ingestionStatus500 = new Counter('ingestion_status_500')
const ingestionStatus502 = new Counter('ingestion_status_502')
const ingestionStatus503 = new Counter('ingestion_status_503')
const ingestionStatus504 = new Counter('ingestion_status_504')

const webformAttempted = new Counter('webform_attempted')
const webformAccepted = new Counter('webform_accepted')
const webformFailed = new Counter('webform_failed')
const webformSuccessRate = new Rate('webform_success_rate')
const webformLatency = new Trend('webform_latency_ms', true)

const zernioInstagramAttempted = new Counter('zernio_instagram_attempted')
const zernioInstagramAccepted = new Counter('zernio_instagram_accepted')
const zernioInstagramFailed = new Counter('zernio_instagram_failed')
const zernioInstagramSuccessRate = new Rate('zernio_instagram_success_rate')
const zernioInstagramLatency = new Trend('zernio_instagram_latency_ms', true)

const zernioFacebookAttempted = new Counter('zernio_facebook_attempted')
const zernioFacebookAccepted = new Counter('zernio_facebook_accepted')
const zernioFacebookFailed = new Counter('zernio_facebook_failed')
const zernioFacebookSuccessRate = new Rate('zernio_facebook_success_rate')
const zernioFacebookLatency = new Trend('zernio_facebook_latency_ms', true)

const zernioTikTokAttempted = new Counter('zernio_tiktok_attempted')
const zernioTikTokAccepted = new Counter('zernio_tiktok_accepted')
const zernioTikTokFailed = new Counter('zernio_tiktok_failed')
const zernioTikTokSuccessRate = new Rate('zernio_tiktok_success_rate')
const zernioTikTokLatency = new Trend('zernio_tiktok_latency_ms', true)

const telegramAttempted = new Counter('telegram_attempted')
const telegramAccepted = new Counter('telegram_accepted')
const telegramFailed = new Counter('telegram_failed')
const telegramSuccessRate = new Rate('telegram_success_rate')
const telegramLatency = new Trend('telegram_latency_ms', true)

const whatsappWebAttempted = new Counter('whatsapp_web_attempted')
const whatsappWebAccepted = new Counter('whatsapp_web_accepted')
const whatsappWebFailed = new Counter('whatsapp_web_failed')
const whatsappWebSuccessRate = new Rate('whatsapp_web_success_rate')
const whatsappWebLatency = new Trend('whatsapp_web_latency_ms', true)

const tiktokAttempted = new Counter('tiktok_attempted')
const tiktokAccepted = new Counter('tiktok_accepted')
const tiktokFailed = new Counter('tiktok_failed')
const tiktokSuccessRate = new Rate('tiktok_success_rate')
const tiktokLatency = new Trend('tiktok_latency_ms', true)

const metricByTarget = {
  webform: {
    attempted: webformAttempted,
    accepted: webformAccepted,
    failed: webformFailed,
    successRate: webformSuccessRate,
    latency: webformLatency,
  },
  'zernio-instagram': {
    attempted: zernioInstagramAttempted,
    accepted: zernioInstagramAccepted,
    failed: zernioInstagramFailed,
    successRate: zernioInstagramSuccessRate,
    latency: zernioInstagramLatency,
  },
  'zernio-facebook': {
    attempted: zernioFacebookAttempted,
    accepted: zernioFacebookAccepted,
    failed: zernioFacebookFailed,
    successRate: zernioFacebookSuccessRate,
    latency: zernioFacebookLatency,
  },
  'zernio-tiktok': {
    attempted: zernioTikTokAttempted,
    accepted: zernioTikTokAccepted,
    failed: zernioTikTokFailed,
    successRate: zernioTikTokSuccessRate,
    latency: zernioTikTokLatency,
  },
  telegram: {
    attempted: telegramAttempted,
    accepted: telegramAccepted,
    failed: telegramFailed,
    successRate: telegramSuccessRate,
    latency: telegramLatency,
  },
  'whatsapp-web': {
    attempted: whatsappWebAttempted,
    accepted: whatsappWebAccepted,
    failed: whatsappWebFailed,
    successRate: whatsappWebSuccessRate,
    latency: whatsappWebLatency,
  },
  tiktok: {
    attempted: tiktokAttempted,
    accepted: tiktokAccepted,
    failed: tiktokFailed,
    successRate: tiktokSuccessRate,
    latency: tiktokLatency,
  },
}

// ============================================================================
// Env config
// ============================================================================
const BASE_URL = trimTrailingSlash(__ENV.BASE_URL || 'http://localhost:3000')
const ORIGIN_IP = (__ENV.ORIGIN_IP || '').trim()
const ORIGIN_HOST = (__ENV.ORIGIN_HOST || hostFromUrl(BASE_URL)).trim()
const LOAD_TEST_WORKSPACE_ID = (__ENV.LOAD_TEST_WORKSPACE_ID || '').trim()
const WEBFORM_ID = __ENV.WEBFORM_ID || ''
const LOAD_TEST_SECRET = __ENV.LOAD_TEST_SECRET || ''
const CHANNEL_ACCOUNT_ID = __ENV.CHANNEL_ACCOUNT_ID || ''
const TELEGRAM_CHANNEL_ACCOUNT_ID = __ENV.TELEGRAM_CHANNEL_ACCOUNT_ID || CHANNEL_ACCOUNT_ID
const WHATSAPP_CHANNEL_ACCOUNT_ID = __ENV.WHATSAPP_CHANNEL_ACCOUNT_ID || CHANNEL_ACCOUNT_ID
const ZERNIO_WEBHOOK_SECRET = __ENV.ZERNIO_WEBHOOK_SECRET || ''
const ZERNIO_ACCOUNT_ID = __ENV.ZERNIO_ACCOUNT_ID || CHANNEL_ACCOUNT_ID
const ZERNIO_SOCIAL_ACCOUNT_ID = __ENV.ZERNIO_SOCIAL_ACCOUNT_ID || ZERNIO_ACCOUNT_ID
const ZERNIO_INSTAGRAM_ACCOUNT_ID = __ENV.ZERNIO_INSTAGRAM_ACCOUNT_ID || ZERNIO_ACCOUNT_ID
const ZERNIO_INSTAGRAM_SOCIAL_ACCOUNT_ID = __ENV.ZERNIO_INSTAGRAM_SOCIAL_ACCOUNT_ID || ZERNIO_SOCIAL_ACCOUNT_ID
const ZERNIO_FACEBOOK_ACCOUNT_ID = __ENV.ZERNIO_FACEBOOK_ACCOUNT_ID || ZERNIO_ACCOUNT_ID
const ZERNIO_FACEBOOK_SOCIAL_ACCOUNT_ID = __ENV.ZERNIO_FACEBOOK_SOCIAL_ACCOUNT_ID || ZERNIO_SOCIAL_ACCOUNT_ID
const ZERNIO_TIKTOK_ACCOUNT_ID = __ENV.ZERNIO_TIKTOK_ACCOUNT_ID || ZERNIO_ACCOUNT_ID
const ZERNIO_TIKTOK_SOCIAL_ACCOUNT_ID = __ENV.ZERNIO_TIKTOK_SOCIAL_ACCOUNT_ID || ZERNIO_SOCIAL_ACCOUNT_ID
const TIKTOK_WEBHOOK_SECRET = __ENV.TIKTOK_WEBHOOK_SECRET || __ENV.TIKTOK_CLIENT_SECRET || ''
const TIKTOK_ACCOUNT_ID = __ENV.TIKTOK_ACCOUNT_ID || CHANNEL_ACCOUNT_ID
const MODE = (__ENV.MODE || 'stress').toLowerCase()
const TARGET = normalizeTarget(__ENV.TARGET || __ENV.SOURCE || 'mixed')
const ALL_TARGETS = parseTargets(__ENV.TARGETS || __ENV.ALL_TARGETS || 'webform,zernio-instagram,zernio-facebook,telegram,whatsapp-web,tiktok')
const REQUEST_TIMEOUT = __ENV.REQUEST_TIMEOUT || '30s'
const WEBFORM_PAYLOAD_MODE = (__ENV.WEBFORM_PAYLOAD_MODE || __ENV.LOAD_TEST_WEBFORM_PAYLOAD_MODE || 'json').toLowerCase()
const RAW_RUN_ID = __ENV.K6_RUN_ID || `k6-${Date.now()}`
const RUN_ID = sanitizeRunId(RAW_RUN_ID)
const RUN_TOKEN = RUN_ID.replace(/[^A-Za-z0-9_-]/g, '_')
const RUN_PHONE_OFFSET = positiveInteger(__ENV.PHONE_OFFSET, stableNumericHash(RUN_TOKEN))
const MESSAGE_START = positiveInteger(__ENV.MESSAGE_START, Math.floor(Date.now() / 1000) * 100000)
const CUSTOM_RATE = positiveInteger(__ENV.RATE || __ENV.RPS, 0)
const CUSTOM_DURATION = __ENV.DURATION || '1m'
const CUSTOM_PRE_ALLOCATED_VUS = firstPositiveInteger(
  [__ENV.PRE_ALLOCATED_VUS, __ENV.PRE_VUS],
  defaultPreAllocatedVUs(CUSTOM_RATE)
)
const CUSTOM_MAX_VUS = firstPositiveInteger(
  [__ENV.MAX_VUS, __ENV.MAX_VU, __ENV.VUS],
  defaultMaxVUs(CUSTOM_RATE)
)

const targetExec = {
  mixed: 'mixedTraffic',
  webform: 'webformTraffic',
  zernio: 'zernioInstagramTraffic',
  'zernio-instagram': 'zernioInstagramTraffic',
  'zernio-facebook': 'zernioFacebookTraffic',
  'zernio-tiktok': 'zernioTikTokTraffic',
  telegram: 'telegramTraffic',
  'whatsapp-web': 'whatsappWebTraffic',
  tiktok: 'tiktokTraffic',
}

const summarySources = [
  { key: 'webform', label: 'Webform', attempted: 'webform_attempted', accepted: 'webform_accepted', failed: 'webform_failed' },
  { key: 'zernioInstagram', label: 'Zernio Instagram', attempted: 'zernio_instagram_attempted', accepted: 'zernio_instagram_accepted', failed: 'zernio_instagram_failed' },
  { key: 'zernioFacebook', label: 'Zernio Facebook', attempted: 'zernio_facebook_attempted', accepted: 'zernio_facebook_accepted', failed: 'zernio_facebook_failed' },
  { key: 'zernioTikTok', label: 'Zernio TikTok', attempted: 'zernio_tiktok_attempted', accepted: 'zernio_tiktok_accepted', failed: 'zernio_tiktok_failed' },
  { key: 'telegram', label: 'Telegram', attempted: 'telegram_attempted', accepted: 'telegram_accepted', failed: 'telegram_failed' },
  { key: 'whatsappWeb', label: 'WhatsApp Web', attempted: 'whatsapp_web_attempted', accepted: 'whatsapp_web_accepted', failed: 'whatsapp_web_failed' },
  { key: 'tiktok', label: 'TikTok', attempted: 'tiktok_attempted', accepted: 'tiktok_accepted', failed: 'tiktok_failed' },
]

// ============================================================================
// Scenario / stages selection per mode
// ============================================================================
function buildScenario(execName, scenarioTarget) {
  const tags = { traffic_target: scenarioTarget }

  if (CUSTOM_RATE > 0) {
    return {
      executor: 'constant-arrival-rate',
      rate: CUSTOM_RATE,
      timeUnit: '1s',
      duration: CUSTOM_DURATION,
      preAllocatedVUs: CUSTOM_PRE_ALLOCATED_VUS,
      maxVUs: CUSTOM_MAX_VUS,
      exec: execName,
      tags,
    }
  }

  if (MODE === 'smoke') {
    return {
      executor: 'constant-arrival-rate',
      rate: 50,
      timeUnit: '1s',
      duration: '5m',
      preAllocatedVUs: 200,
      maxVUs: 500,
      exec: execName,
      tags,
    }
  }

  if (MODE === 'average') {
    return {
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
      exec: execName,
      tags,
    }
  }

  if (MODE === 'spike') {
    return {
      executor: 'ramping-arrival-rate',
      startRate: 100,
      timeUnit: '1s',
      preAllocatedVUs: 5000,
      maxVUs: 15000,
      stages: [
        { duration: '30s', target: 100 },
        { duration: '30s', target: 10000 },
        { duration: '2m', target: 10000 },
        { duration: '1m', target: 100 },
        { duration: '1m', target: 0 },
      ],
      exec: execName,
      tags,
    }
  }

  if (MODE === 'soak') {
    return {
      executor: 'constant-arrival-rate',
      rate: 500,
      timeUnit: '1s',
      duration: '4h',
      preAllocatedVUs: 1500,
      maxVUs: 3000,
      exec: execName,
      tags,
    }
  }

  return {
    executor: 'ramping-arrival-rate',
    startRate: 100,
    timeUnit: '1s',
    preAllocatedVUs: 5000,
    maxVUs: 25000,
    stages: [
      { duration: '3m', target: 1000 },
      { duration: '5m', target: 1000 },
      { duration: '5m', target: 10000 },
      { duration: '10m', target: 10000 },
      { duration: '10m', target: 50000 },
      { duration: '15m', target: 50000 },
      { duration: '10m', target: 100000 },
      { duration: '15m', target: 100000 },
      { duration: '5m', target: 1000 },
      { duration: '2m', target: 0 },
    ],
    exec: execName,
    tags,
  }
}

function buildScenarios() {
  if (TARGET === 'all') {
    const scenarios = {}
    for (const target of ALL_TARGETS) {
      const execName = targetExec[target]
      if (!execName || target === 'mixed' || target === 'all') continue
      const name = `${MODE}_${target.replace(/[^a-z0-9]+/g, '_')}`
      scenarios[name] = buildScenario(execName, target)
    }
    return scenarios
  }

  return {
    [`${MODE}_${TARGET.replace(/[^a-z0-9]+/g, '_')}`]: buildScenario(targetExec[TARGET], TARGET),
  }
}

export const options = {
  scenarios: buildScenarios(),
  hosts: buildHostsOverride(),
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500', 'p(99)<1500'],
    ingestion_success_rate: ['rate>0.99'],
    ingestion_latency_ms: ['p(95)<500', 'p(99)<1500'],
    dropped_iterations: ['count<1000'],
    iterations_dropped: ['count<1000'],
  },
  noConnectionReuse: false,
  insecureSkipTLSVerify: true,
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
}

// ============================================================================
// Helpers
// ============================================================================
function trimTrailingSlash(value) {
  return value.replace(/\/+$/, '')
}

function hostFromUrl(value) {
  try {
    return new URL(value).hostname
  } catch {
    return ''
  }
}

function buildHostsOverride() {
  if (!ORIGIN_IP || !ORIGIN_HOST) return {}
  return { [ORIGIN_HOST]: ORIGIN_IP }
}

function sanitizeRunId(value) {
  const cleaned = String(value).replace(/[^A-Za-z0-9._:-]/g, '_').slice(0, 80)
  return cleaned || `k6-${Date.now()}`
}

function positiveInteger(value, fallback) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback
}

function firstPositiveInteger(values, fallback) {
  for (const value of values) {
    const parsed = positiveInteger(value, 0)
    if (parsed > 0) return parsed
  }
  return fallback
}

function defaultPreAllocatedVUs(rate) {
  if (rate <= 0) return 10
  return Math.max(10, Math.ceil(rate * 1.5))
}

function defaultMaxVUs(rate) {
  if (rate <= 0) return 50
  return Math.max(50, Math.ceil(rate * 3))
}

function stableNumericHash(value) {
  const text = String(value || '')
  let hash = 0
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) % 8999999
  }
  return hash
}

function normalizeTarget(value) {
  const normalized = String(value || '').toLowerCase().trim()
  if (normalized === 'zernio') return 'zernio'
  if (normalized === 'webform') return 'webform'
  if (normalized === 'zernio-instagram') return 'zernio-instagram'
  if (normalized === 'zernio-facebook') return 'zernio-facebook'
  if (normalized === 'zernio-tiktok') return 'zernio-tiktok'
  if (normalized === 'telegram') return 'telegram'
  if (normalized === 'whatsapp-web') return 'whatsapp-web'
  if (normalized === 'tiktok') return 'tiktok'
  if (normalized === 'all') return 'all'
  return 'mixed'
}

function parseTargets(value) {
  const targets = String(value || '')
    .split(',')
    .map((item) => normalizeTarget(item))
    .filter((item) => item !== 'mixed' && item !== 'all')
  return targets.length > 0 ? targets : ['webform']
}

function uzbekPhone(vu, iter) {
  const prefixes = ['90', '91', '93', '94', '97', '98', '99']
  const prefix = prefixes[(RUN_PHONE_OFFSET + vu + iter) % prefixes.length]
  const suffix = String(1000000 + ((RUN_PHONE_OFFSET + vu * 100003 + iter) % 8999999))
  return `+998${prefix}${suffix}`
}

function syntheticName(seed) {
  const first = ['Ali', 'Vali', 'Salim', 'Aziz', 'Dilshod', 'Nodir', 'Maxsud']
  const last = ['Karimov', 'Yusupov', 'Aliyev', 'Rasulov', 'Sodiqov', 'Toirov']
  return `${first[seed % first.length]} ${last[(seed * 13) % last.length]}`
}

function eventKey(vu, iter) {
  return `${RUN_ID}:${vu}:${iter}:${randomString(4)}`
}

function numericMessageId(vu, iter) {
  return MESSAGE_START + vu * 1000000 + iter
}

function zernioAccountFor(platform) {
  if (platform === 'facebook') {
    return {
      accountId: ZERNIO_FACEBOOK_ACCOUNT_ID,
      socialAccountId: ZERNIO_FACEBOOK_SOCIAL_ACCOUNT_ID,
    }
  }
  if (platform === 'tiktok') {
    return {
      accountId: ZERNIO_TIKTOK_ACCOUNT_ID,
      socialAccountId: ZERNIO_TIKTOK_SOCIAL_ACCOUNT_ID,
    }
  }
  return {
    accountId: ZERNIO_INSTAGRAM_ACCOUNT_ID,
    socialAccountId: ZERNIO_INSTAGRAM_SOCIAL_ACCOUNT_ID,
  }
}

function webformEventId(vu, iter) {
  const key = eventKey(vu, iter)
  return `webform:${key}`
}

function webformPayload(vu, iter) {
  const key = eventKey(vu, iter)
  return JSON.stringify({
    name: syntheticName(vu + iter),
    phone: uzbekPhone(vu, iter),
    email: `k6+${RUN_TOKEN}.${vu}.${iter}.${randomString(6)}@example.com`,
    comment: `K6 webform load-test run=${RUN_ID} event=${key}`,
    k6RunId: RUN_ID,
    k6EventId: webformEventId(vu, iter),
    source: 'k6_webform',
  })
}

function zernioWebhookPayload(platform, vu, iter) {
  const key = eventKey(vu, iter)
  const eventId = `zernio:${RUN_ID}:${platform}:${key}`
  const account = zernioAccountFor(platform)
  const participantId = `k6-${platform}-${vu}-${iter}`

  return JSON.stringify({
    id: eventId,
    runId: RUN_ID,
    event: 'message.received',
    platform,
    account: {
      _id: account.accountId,
      id: account.accountId,
      accountId: account.socialAccountId,
      platformAccountId: account.socialAccountId,
      platform,
    },
    conversation: {
      id: `k6-zernio-conv:${RUN_ID}:${platform}:${vu}:${iter}`,
      participantId,
      participantName: `K6 ${platform} ${vu}-${iter}`,
      participantUsername: `k6_${platform}_${vu}_${iter}`,
    },
    message: {
      id: `k6-zernio-msg:${RUN_ID}:${platform}:${vu}:${iter}:${randomString(4)}`,
      text: `K6 Zernio ${platform} load-test run=${RUN_ID}`,
      direction: 'incoming',
      createdAt: new Date().toISOString(),
    },
  })
}

function telegramInboundPayload(vu, iter) {
  const chatId = 2000000000 + vu * 1000000 + iter
  return JSON.stringify({
    channelAccountId: TELEGRAM_CHANNEL_ACCOUNT_ID,
    chatId,
    firstName: `K6 ${vu}`,
    lastName: `Telegram ${iter}`,
    username: `k6_${RUN_TOKEN}_${vu}_${iter}`,
    text: `K6 Telegram load-test run=${RUN_ID}`,
    messageId: numericMessageId(vu, iter),
    messageAt: new Date().toISOString(),
    runId: RUN_ID,
  })
}

function whatsappWebPayload(vu, iter) {
  const sender = 998900000000 + vu * 1000000 + iter
  const key = eventKey(vu, iter)
  return JSON.stringify({
    channelAccountId: WHATSAPP_CHANNEL_ACCOUNT_ID,
    senderJid: `${sender}@s.whatsapp.net`,
    senderName: `K6 WhatsApp ${vu}-${iter}`,
    text: `K6 WhatsApp Web load-test run=${RUN_ID}`,
    externalMessageId: `wa-web-load:${RUN_ID}:${key}`,
    messageAt: new Date().toISOString(),
  })
}

function tiktokPayload(vu, iter) {
  const key = eventKey(vu, iter)
  const messageId = `tt-load:${RUN_ID}:${key}`
  const senderOpenId = `tt-user-${RUN_TOKEN}-${vu}-${iter}`
  const now = Math.floor(Date.now() / 1000)

  return JSON.stringify({
    event: 'message.created',
    event_type: 'message.created',
    message_id: messageId,
    data: {
      business_id: TIKTOK_ACCOUNT_ID,
      conversation_id: `tt-conv:${RUN_ID}:${vu}:${iter}`,
      sender_open_id: senderOpenId,
      recipient_open_id: TIKTOK_ACCOUNT_ID,
      message_id: messageId,
      create_time: now,
      text: `K6 TikTok load-test run=${RUN_ID}`,
      sender: {
        open_id: senderOpenId,
        display_name: `K6 TikTok ${vu}-${iter}`,
      },
      recipient: {
        open_id: TIKTOK_ACCOUNT_ID,
      },
    },
  })
}

function commonHeaders(extra) {
  const base = {
    'Content-Type': 'application/json',
    'User-Agent': 'k6-crm-stress/2.0',
    'X-K6-Run': RUN_ID,
    'X-CRMFY-Load-Test': 'true',
  }

  if (LOAD_TEST_WORKSPACE_ID) {
    base['X-Load-Test-Workspace-Id'] = LOAD_TEST_WORKSPACE_ID
  }

  if (LOAD_TEST_SECRET) {
    base['x-load-test-secret'] = LOAD_TEST_SECRET
  }

  return Object.assign(base, extra || {})
}

function webformHeaders(vu, iter) {
  if (WEBFORM_PAYLOAD_MODE === 'header') {
    return commonHeaders({
      'X-K6-Event-Id': webformEventId(vu, iter),
    })
  }

  return commonHeaders()
}

function webformRequestBody(vu, iter) {
  return WEBFORM_PAYLOAD_MODE === 'header' ? '' : webformPayload(vu, iter)
}

function zernioHeaders(body) {
  const signature = crypto.hmac('sha256', ZERNIO_WEBHOOK_SECRET, body, 'hex')
  return commonHeaders({
    'X-Zernio-Signature': signature,
    'X-Zernio-Event-Id': JSON.parse(body).id,
  })
}

function tiktokHeaders(body) {
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signature = crypto.hmac('sha256', TIKTOK_WEBHOOK_SECRET, `${timestamp}.${body}`, 'hex')
  return commonHeaders({
    'TikTok-Signature': `t=${timestamp},s=${signature}`,
  })
}

function postJson(url, body, headers, target) {
  const started = Date.now()
  const res = http.post(url, body, {
    headers,
    timeout: REQUEST_TIMEOUT,
    tags: { endpoint: target },
  })
  const latency = Date.now() - started
  recordHttpStatus(res.status)
  const ok = check(res, {
    [`${target} accepted`]: (r) => r.status >= 200 && r.status < 300,
    [`${target} not 5xx`]: (r) => r.status < 500,
  })

  recordResult(target, ok, latency)
  return res
}

function recordAttempt(target) {
  const metrics = metricByTarget[target]
  metrics.attempted.add(1)
}

function recordResult(target, ok, latency) {
  const metrics = metricByTarget[target]
  metrics.latency.add(latency)
  metrics.successRate.add(ok)
  ingestionLatency.add(latency)
  ingestionSuccessRate.add(ok)

  if (ok) {
    metrics.accepted.add(1)
  } else {
    metrics.failed.add(1)
  }
}

function recordHttpStatus(status) {
  if (!status) {
    ingestionStatus0.add(1)
    return
  }

  if (status >= 200 && status < 300) ingestionStatus2xx.add(1)
  else if (status >= 300 && status < 400) ingestionStatus3xx.add(1)
  else if (status >= 400 && status < 500) ingestionStatus4xx.add(1)
  else if (status >= 500) ingestionStatus5xx.add(1)

  if (status === 400) ingestionStatus400.add(1)
  else if (status === 401) ingestionStatus401.add(1)
  else if (status === 403) ingestionStatus403.add(1)
  else if (status === 404) ingestionStatus404.add(1)
  else if (status === 409) ingestionStatus409.add(1)
  else if (status === 422) ingestionStatus422.add(1)
  else if (status === 429) ingestionStatus429.add(1)
  else if (status === 500) ingestionStatus500.add(1)
  else if (status === 502) ingestionStatus502.add(1)
  else if (status === 503) ingestionStatus503.add(1)
  else if (status === 504) ingestionStatus504.add(1)
}

function dropIteration(reason) {
  droppedIterations.add(1, { reason })
}

// ============================================================================
// Scenarios
// ============================================================================
export function mixedTraffic() {
  const vu = __VU
  const iter = __ITER
  const roll = (vu + iter) % 10

  if (roll < 6) {
    submitWebform(vu, iter)
  } else if (roll < 8) {
    sendZernioWebhook('instagram', vu, iter)
  } else if (roll < 9) {
    sendZernioWebhook('facebook', vu, iter)
  } else {
    sendTelegramInbound(vu, iter)
  }

  sleep(randomIntBetween(0, 1) * 0.05)
}

export function webformTraffic() {
  submitWebform(__VU, __ITER)
}

export function zernioInstagramTraffic() {
  sendZernioWebhook('instagram', __VU, __ITER)
}

export function zernioFacebookTraffic() {
  sendZernioWebhook('facebook', __VU, __ITER)
}

export function zernioTikTokTraffic() {
  sendZernioWebhook('tiktok', __VU, __ITER)
}

export function telegramTraffic() {
  sendTelegramInbound(__VU, __ITER)
}

export function whatsappWebTraffic() {
  sendWhatsAppWebInbound(__VU, __ITER)
}

export function tiktokTraffic() {
  sendTikTokWebhook(__VU, __ITER)
}

function submitWebform(vu, iter) {
  const target = 'webform'
  if (!WEBFORM_ID) {
    dropIteration('missing_webform_id')
    return
  }

  recordAttempt(target)
  group('webform_submit', () => {
    const url = `${BASE_URL}/api/public/webforms/${WEBFORM_ID}/webhook`
    postJson(url, webformRequestBody(vu, iter), webformHeaders(vu, iter), target)
  })
}

function sendZernioWebhook(platform, vu, iter) {
  const target = `zernio-${platform}`
  const account = zernioAccountFor(platform)
  if (!ZERNIO_WEBHOOK_SECRET || !account.accountId || !account.socialAccountId) {
    dropIteration(`missing_${target}_config`)
    return
  }

  recordAttempt(target)
  group(target, () => {
    const url = `${BASE_URL}/api/public/zernio/webhook`
    const body = zernioWebhookPayload(platform, vu, iter)
    postJson(url, body, zernioHeaders(body), target)
  })
}

function sendTelegramInbound(vu, iter) {
  const target = 'telegram'
  if (!LOAD_TEST_SECRET || !TELEGRAM_CHANNEL_ACCOUNT_ID) {
    dropIteration('missing_telegram_config')
    return
  }

  recordAttempt(target)
  group('telegram_inbound', () => {
    const url = `${BASE_URL}/api/load-tests/telegram/inbound`
    postJson(url, telegramInboundPayload(vu, iter), commonHeaders(), target)
  })
}

function sendWhatsAppWebInbound(vu, iter) {
  const target = 'whatsapp-web'
  if (!LOAD_TEST_SECRET || !WHATSAPP_CHANNEL_ACCOUNT_ID) {
    dropIteration('missing_whatsapp_web_config')
    return
  }

  recordAttempt(target)
  group('whatsapp_web_inbound', () => {
    const url = `${BASE_URL}/api/load-tests/whatsapp-web/inbound`
    postJson(url, whatsappWebPayload(vu, iter), commonHeaders(), target)
  })
}

function sendTikTokWebhook(vu, iter) {
  const target = 'tiktok'
  if (!TIKTOK_WEBHOOK_SECRET || !TIKTOK_ACCOUNT_ID) {
    dropIteration('missing_tiktok_config')
    return
  }

  recordAttempt(target)
  group('tiktok_webhook', () => {
    const url = `${BASE_URL}/api/public/tiktok/webhook`
    const body = tiktokPayload(vu, iter)
    postJson(url, body, tiktokHeaders(body), target)
  })
}

// ============================================================================
// Summary export
// ============================================================================
export function handleSummary(data) {
  const ingestion = ingestionSummary(data)
  return {
    stdout: textSummary(data, ingestion),
    'k6-summary.json': JSON.stringify(data, null, 2),
    'k6-ingestion-summary.json': JSON.stringify(ingestion, null, 2),
  }
}

function ingestionSummary(data) {
  const sources = {}
  for (const source of summarySources) {
    sources[source.key] = {
      attempted: metricCount(data.metrics[source.attempted]),
      accepted: metricCount(data.metrics[source.accepted]),
      failed: metricCount(data.metrics[source.failed]),
    }
  }

  return {
    runId: RUN_ID,
    mode: MODE,
    target: TARGET,
    allTargets: ALL_TARGETS,
    baseUrl: BASE_URL,
    loadTestWorkspaceId: LOAD_TEST_WORKSPACE_ID || null,
    generatedAt: new Date().toISOString(),
    sources,
  }
}

function textSummary(data, ingestion) {
  const m = data.metrics
  const lines = []
  lines.push('================================================================')
  lines.push(`  EduCRM K6 ingestion test — mode: ${MODE}, target: ${TARGET}`)
  lines.push(`  runId: ${RUN_ID}`)
  lines.push(`  load: ${loadConfigSummary()}`)
  lines.push(`  webformPayloadMode: ${WEBFORM_PAYLOAD_MODE}`)
  if (LOAD_TEST_WORKSPACE_ID) lines.push(`  loadTestWorkspaceId: ${LOAD_TEST_WORKSPACE_ID}`)
  lines.push(`  loadTestSecret: ${LOAD_TEST_SECRET ? `provided length=${LOAD_TEST_SECRET.length}` : 'missing'}`)
  lines.push('================================================================')
  lines.push(`Requests: ${formatCount(m.http_reqs)}`)
  lines.push(`Failed:   ${formatRate(m.http_req_failed)}`)
  lines.push(`p95 lat:  ${formatTrend(m.http_req_duration, 'p(95)')} ms`)
  lines.push(`p99 lat:  ${formatTrend(m.http_req_duration, 'p(99)')} ms`)
  lines.push(`Dropped:  ${formatCount(m.dropped_iterations || m.iterations_dropped)}`)
  lines.push(`Statuses: 0=${formatCount(m.ingestion_status_0)} 2xx=${formatCount(m.ingestion_status_2xx)} 3xx=${formatCount(m.ingestion_status_3xx)} 4xx=${formatCount(m.ingestion_status_4xx)} 5xx=${formatCount(m.ingestion_status_5xx)}`)
  lines.push(`Common:   400=${formatCount(m.ingestion_status_400)} 401=${formatCount(m.ingestion_status_401)} 403=${formatCount(m.ingestion_status_403)} 404=${formatCount(m.ingestion_status_404)} 409=${formatCount(m.ingestion_status_409)} 422=${formatCount(m.ingestion_status_422)} 429=${formatCount(m.ingestion_status_429)} 500=${formatCount(m.ingestion_status_500)} 502=${formatCount(m.ingestion_status_502)} 503=${formatCount(m.ingestion_status_503)} 504=${formatCount(m.ingestion_status_504)}`)
  lines.push('----------------------------------------------------------------')

  for (const source of summarySources) {
    const item = ingestion.sources[source.key]
    if (!item || item.attempted === 0) continue
    const label = source.label.padEnd(18)
    lines.push(`${label} attempted=${item.attempted} accepted=${item.accepted} failed=${item.failed}`)
  }

  lines.push('----------------------------------------------------------------')
  lines.push('DB solishtirish:')
  lines.push(`  bun run scripts/load-tests/verify-ingestion.ts -- --run-id=${RUN_ID} --summary=k6-ingestion-summary.json`)
  lines.push('================================================================')
  return lines.join('\n') + '\n'
}

function metricCount(metric) {
  if (!metric || !metric.values) return 0
  return metric.values.count || 0
}

function loadConfigSummary() {
  if (CUSTOM_RATE > 0) {
    return `custom rate=${CUSTOM_RATE}/s duration=${CUSTOM_DURATION} preAllocatedVUs=${CUSTOM_PRE_ALLOCATED_VUS} maxVUs=${CUSTOM_MAX_VUS}`
  }

  if (MODE === 'smoke') {
    return 'mode-default rate=50/s duration=5m preAllocatedVUs=200 maxVUs=500'
  }

  if (MODE === 'average') {
    return 'mode-default ramping average load'
  }

  if (MODE === 'spike') {
    return 'mode-default ramping spike load'
  }

  if (MODE === 'soak') {
    return 'mode-default rate=500/s duration=4h preAllocatedVUs=2000 maxVUs=4000'
  }

  return 'mode-default ramping stress load'
}

function formatCount(metric) {
  return String(metricCount(metric))
}

function formatRate(metric) {
  if (!metric || !metric.values) return '0.00%'
  const rate = metric.values.rate || 0
  return (rate * 100).toFixed(2) + '%'
}

function formatTrend(metric, key) {
  if (!metric || !metric.values || metric.values[key] == null) return '-'
  return metric.values[key].toFixed(1)
}
