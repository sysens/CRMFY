# Cron jadvali (`crmfy-cron`)

`/api/cron/*` route'lari endi `crmfy-cron` compose servisi tomonidan chaqiriladi
(`scripts/cron-runner.mjs`, app image'ining o'zida, tashqi dependency'siz).
Har bir so'rov `Authorization: Bearer $CRON_SECRET` bilan yuboriladi
(`lib/server/cron-auth.ts`). Jadval workspace'ga bog'liq emas — har bir route
o'zi barcha workspace'larni qayta ishlaydi.

Bitta kompyuterda `bun run local` / `bun run dev` shu runner'ni o'zi ishga tushiradi
(`CRON_TARGET_URL` avtomatik `http://127.0.0.1:3000` bo'ladi); `.env` da `CRON_SECRET` bo'lishi kifoya.

> **Talab:** `proxy.ts` `/api/cron/*` ni session'siz o'tkazishi kerak (auth route ichida
> `verifyCronAuth` bilan tekshiriladi). Aks holda runner `401` oladi va logda
> `hint` bilan ko'rsatadi.

## Jadval (default, `CRON_TIMEZONE=UTC`)

| Job | Route | Jadval | Izoh |
|-----|-------|--------|------|
| `sla-check` | `/api/cron/sla-check` | `* * * * *` | har daqiqa |
| `task-reminders` | `/api/cron/task-reminders` | `* * * * *` | har daqiqa; worker ham ishlatadi, eslatmalar `dedupeKey` bilan takrorlanmaydi; tugashiga 3 kun qolgan ariza muddatlari uchun `deadline.approaching` eventini ham chiqaradi |
| `process-queues` | `/api/cron/process-queues` | `* * * * *` | worker ishlamay qolsa fallback; route `maxDuration=240s` |
| `check-stale-leads` | `/api/cron/check-stale-leads` | `0 * * * *` | har soat |
| `cleanup` | `/api/cron/cleanup` | `0 3 * * *` | **opt-in** (`CRON_ENABLE_CLEANUP=true`) |
| `weekly-reports` | `/api/cron/weekly-reports` | `0 8-12 * * 1` | dushanba 08:00; 12:00 gacha har soat faqat xat yetib bormagan administratorlarga qayta yuboriladi |

`cleanup` — xavfsiz retention: muddati o'tgan sessiya/tokenlar, 30+ kunlik PROCESSED outbox
eventlari, 90+ kunlik o'qilgan bildirishnomalar va eski webhook loglarini partiyalab o'chiradi.
Mijoz tarixi (TimelineEvent) va trash'dagi yozuvlarga **tegmaydi** (trash'ni worker'dagi
`purgeOldTrash` bog'liqliklarni tekshirib tozalaydi). Default o'chiq — retention siyosati
tasdiqlangach `CRON_ENABLE_CLEANUP=true` bilan yoqing (tavsiya etiladi).

## Sozlash

| Env | Default | Izoh |
|-----|---------|------|
| `CRON_SECRET` | — | majburiy, web bilan bir xil |
| `CRON_TARGET_URL` | `http://crmfy-web:3000` | ichki tarmoq orqali |
| `CRON_TIMEZONE` | `UTC` | IANA timezone (masalan `Asia/Tashkent`) |
| `CRON_DISABLED_JOBS` | — | vergul bilan, masalan `process-queues,task-reminders` |
| `CRON_ENABLE_CLEANUP` | `false` | destructive cleanup'ni yoqish |
| `CRON_SCHEDULE_<JOB>` | — | jadvalni almashtirish, masalan `CRON_SCHEDULE_WEEKLY_REPORTS="0 9 * * 1"` |

Xatti-harakat:

- Bir job oldingi ishga tushirish tugamaguncha qayta boshlanmaydi (overlap guard).
- Xato bo'lsa retry qilinmaydi (route'lar idempotent bo'lmasligi mumkin) — keyingi jadvalda qayta.
- Har bir natija JSON log qatori sifatida stdout'ga yoziladi (`job`, `status`, `durationMs`).
- Healthcheck: runner har ≤30s heartbeat fayl yozadi; `scripts/container-healthcheck.mjs cron`.
- `SIGTERM`: yangi job boshlanmaydi, ishlayotganlari 30s gacha kutiladi.

## Qo'lda ishga tushirish

```bash
docker compose exec crmfy-web sh -c \
  'wget -qO- --header "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/sla-check'
```
