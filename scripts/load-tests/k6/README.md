# EduCRM K6 stress test

Bu papka K6 yordamida CRM tizimining yuk ostida ishlash chidamliligini
sinash uchun yozilgan skriptlarni saqlaydi.

## Talablar

1. K6 o'rnatilgan: <https://k6.io/docs/get-started/installation/>
   - Windows: `winget install k6`
   - macOS: `brew install k6`
2. Test stagingda yoki dedicated load-test environmentda ishga tushiriladi.
   **Production'da hech qachon ishga tushirmang** — `BASE_URL` faqat
   staging yoki local dev'ga ko'rsatishi kerak.

## Ishga tushirish

```bash
# Smoke test (oz miqdordagi RPS, taxminan 5 daqiqa)
k6 run -e MODE=smoke \
       -e BASE_URL=http://localhost:3000 \
       -e WEBFORM_ID=cmxxxxxxxxxxxx \
       -e WEBFORM_TOKEN=... \
       scripts/load-tests/k6/crm-stress.js

# Stress test (1k → 10k → 50k → 100k RPS, ~90 daqiqa)
k6 run -e MODE=stress \
       -e BASE_URL=https://staging.crmfy.uz \
       -e WEBFORM_ID=cmxxxxxxxxxxxx \
       -e WEBFORM_TOKEN=... \
       -e LOAD_TEST_SECRET=$LOAD_TEST_SECRET \
       -e CHANNEL_ACCOUNT_ID=$CHANNEL_ACCOUNT_ID \
       scripts/load-tests/k6/crm-stress.js
```

## Mode'lar

| Mode | Davomiyligi | Yuk | Foydalanish |
|------|--------|-----|-------------|
| `smoke` | 5 min | 50 RPS | Sanity check |
| `average` | 15 min | 100–1000 RPS | Odatiy ishchi yuk |
| `stress` | 90 min | 1k → 10k → 50k → 100k RPS | Tizim chegaralarini topish |
| `spike` | 5 min | 100 → 10k RPS, sudden | Burst handling |
| `soak` | 4 h | 500 RPS | Xotira / connection leak |

## Threshold'lar (SLO)

Skript quyidagi shartlarni avtomatik tekshiradi:

- `http_req_failed < 1%` — barcha so'rovlarning 99%+ muvaffaqiyatli
- `http_req_duration p95 < 500ms` — javob vaqti
- `http_req_duration p99 < 1500ms`
- 5xx error rate < 0.1% (5xx — bu server tomondagi xato, qabul qilinmaydi)
- 429 (rate limit) — kutilgan reaktsiya, hisobga olinadi

Threshold'lar buzilsa, K6 exit code 99 bilan chiqadi (CI integration uchun).

## Backend tayyorlash

100k RPS gacha chiqarish uchun:

1. **PostgreSQL connection pool** — `DATABASE_URL` da `?connection_limit=100`
   (yoki PgBouncer transaction mode).
2. **Redis** — Bull queue uchun yetarli xotira (1GB+ recommended).
3. **Next.js app** — bir nechta replica, `pm2` yoki Docker scale.
4. **Rate limiter** — `app/api/public/*` endpoint'larda IP-asosli rate
   limiting yoqilgan bo'lishi kerak (429 javobi DDOS bloklash signali).

## Baseline o'lchash uchun escape hatch

Webform submit/webhook endpoint'larida side-effect'lar (Pusher, Redis recent
buffer, automation event) endi DB transaction'dan keyin background'da
ishlaydi — javob darhol qaytadi. Lekin background ishi server resource'larini
yeyaverdi va Pusher rate-limit'iga urilishi mumkin.

Sof DB ingestion tezligini o'lchash uchun:

```bash
LOAD_TEST_SKIP_REALTIME=true bun run start
```

Bu flag bilan `broadcastToWorkspace` hech qachon Pusher'ga so'rov yubormaydi
(early return). Realtime UI yangilanmaydi, lekin webhook latency'si toza
DB+Redis bo'ladi. **Production'da hech qachon yoqmang** — UI sinadi.

## Natijani saqlash

```bash
mkdir -p reports
k6 run --out json=reports/raw.json scripts/load-tests/k6/crm-stress.js
```

Skript `reports/k6-summary.json` ham yozadi — bu Grafana / DataDog'ga
yuborish uchun mos format.
