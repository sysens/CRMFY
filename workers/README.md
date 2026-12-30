# Workers

Barcha background process'lar asosiy app image'idan alohida compose servislari
sifatida ishlaydi (`docker-compose.yml`). Har biri `init: true` (tini) va exec-form
buyruq bilan ishga tushadi — `SIGTERM` to'g'ridan-to'g'ri processga yetadi va
quyidagi shutdown handlerlar ishlaydi.

## Asosiy worker (`worker.ts`) — `crmfy-worker`

**Ishga tushirish:** `bun run worker` (entry: `scripts/run-worker.ts`, `CRMFY_PROCESS_ROLE=worker`)

Navbatlar va background job'lar:
- **outbound-messages** — Telegram/WhatsApp va boshqa kanallar orqali chiquvchi xabarlar (real-time)
- inbound-messages, webhook delivery, app-events, time-based / delayed automation, workflow resume, sms-broadcast (ommaviy SMS), sip-recording (SIP/Sipuni qo'ng'iroq yozuvlari), stored-file-cleanup (butunlay o'chirilgan yozuvlarning ombordagi fayllari), utel-webhook-retry (saqlab bo'lmagan Utel webhook'lari), whatsapp-incoming-retry (saqlab bo'lmagan WhatsApp Web xabarlari)
- Interval job'lar: Zernio inbox sync, task reminders, trash purge, lead distribution drain,
  lead SLA monitor, eskirgan ish sessiyalarini yopish (presence), salary late-penalty / daily accrual,
  Telegram health check / bridge

Shutdown: `SIGTERM`/`SIGINT` → yangi job olinmaydi, bajarilayotgan job, outbox va interval ishlar (trash purge'dan tashqari) 50s gacha
kutiladi (`stop_grace_period` 60s), so'ng Telegram bridge va baza ulanishi yopiladi, keyin `exit(0)`.

Healthcheck: `scripts/run-worker.ts` har 15s event-loop heartbeat faylini yozadi
(`/tmp/crmfy-worker.heartbeat`); `scripts/container-healthcheck.mjs worker` fayl 120s dan eski bo'lsa
container'ni `unhealthy` deb belgilaydi.

Fatal xatolar: `uncaughtException` / `unhandledRejection` `lib/server/logger.ts` da fatal
sifatida loglanadi (+ Telegram alert) va process `exit(1)` qiladi; compose uni qayta ko'taradi.

## WhatsApp microservice (`whatsapp-service.ts`) — `crmfy-whatsapp`

**Ishga tushirish:** `bun run whatsapp-service` (entry: `scripts/run-whatsapp-service.ts`, port `3001`)

- Baileys (WhatsApp Web) sessiyalari; auth state DB'da shifrlangan holda saqlanadi
  (`lib/server/whatsapp-auth-state.ts`) — fayl/volume kerak emas.
- Ichki API `x-internal-secret: $INTERNAL_SECRET` bilan himoyalangan; faqat ichki tarmoqda.
- Health: `GET /health`.
- `unhandledRejection` default faqat fatal log + alert (`CRMFY_EXIT_ON_UNHANDLED_REJECTION=false`
  compose'da) — bitta sessiyadagi xato barcha sessiyalarni qayta ulamasligi uchun.

## Cron

`/api/cron/*` route'lari `crmfy-cron` servisi tomonidan chaqiriladi — `docs/deployment/cron.md`.
Worker ishlamay qolsa `process-queues` cron'i navbatlarni fallback sifatida ishlaydi.

## Local

```bash
bun run worker
bun run whatsapp-service
```
