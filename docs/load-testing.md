# CRMFY Load Testing Runbook

Bu runbook 100000 ta mijozdan keladigan webhook bosimini xavfsiz tekshirish uchun. Production’ga birdaniga 100000 request yuborilmaydi; avval staging yoki past rate bilan ramp test qilinadi.

## Nima o'lchanadi

- Webhook HTTP barqarorligi: 2xx/4xx/5xx statuslar.
- Latency: p50, p95, p99, max.
- DB/Redis bosimi: Dokploy loglarida pool timeout, Redis timeout, worker backlog.
- Messaging flow: inbound xabar saqlanishi, conversation yaratilishi, realtime cache invalidation.

## Telegram ramp testi

```powershell
bun run load:webhook -- --provider=telegram --url="https://staging.crmfy.uz/api/public/telegram/webhook/SECRET" --total=1000 --unique-users=1000 --concurrency=25 --rate=50
bun run load:webhook -- --provider=telegram --url="https://staging.crmfy.uz/api/public/telegram/webhook/SECRET" --total=10000 --unique-users=10000 --concurrency=100 --rate=200
bun run load:webhook -- --provider=telegram --url="https://staging.crmfy.uz/api/public/telegram/webhook/SECRET" --total=100000 --unique-users=100000 --concurrency=250 --rate=500
```

Production URL `crmfy.uz` bo'lsa script `--allow-production` talab qiladi. Bu flagni faqat staging ramp testlar yashil bo'lgandan keyin qo'shing.

## WhatsApp/Instagram/Facebook

Meta webhooklar imzo talab qiladi. App secretni command history’da saqlamaslik uchun PowerShell env orqali bering.

```powershell
$env:META_APP_SECRET="***"
bun run load:webhook -- --provider=whatsapp --url="https://staging.crmfy.uz/api/public/whatsapp/webhook" --meta-app-secret="$env:META_APP_SECRET" --total=10000 --unique-users=10000 --concurrency=100 --rate=200
```

`instagram` va `facebook` providerlari ham shu `--meta-app-secret` bilan ishlaydi.

## Qachon test muvaffaqiyatli hisoblanadi

- 5xx = 0 yoki aniq tashqi provider sababli izohlangan bo'lishi kerak.
- p95 latency 1-2 soniyadan oshmasligi kerak.
- DB loglarda `pool timeout`, `Unable to check out process from the pool`, `P2024` ko'paymasligi kerak.
- Redis timeout bo'lsa ham auth/login’dan tashqari umumiy API yiqilmasligi kerak.
- Worker va webhook loglarda duplicate/idempotency xatolari normal dedupe sifatida qolishi kerak, fatal alert bo'lmasligi kerak.

## 100000 user uchun amaliy tekshiruv tartibi

1. Staging’da 1000 request, 50 rps.
2. Staging’da 10000 request, 200 rps.
3. Staging’da 100000 request, 500 rps.
4. Production’da faqat past rate smoke: 1000 request, 20-50 rps, `--allow-production`.
5. Metrikalarga qarab DB pool, Redis, worker concurrency va webhook rate-limit qiymatlari sozlanadi.
