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

## QR bilan ulangan WhatsApp Web

QR orqali ulangan WhatsApp Meta Cloud API webhook’dan foydalanmaydi. Shu flow’ni test qilish uchun CRMFY’da alohida test-only endpoint bor:

```text
POST /api/load-tests/whatsapp-web/inbound
```

Bu endpoint default o‘chiq. Dokploy env’da faqat test vaqtida quyidagilarni qo‘ying:

```env
LOAD_TEST_ENABLED=true
LOAD_TEST_SECRET=uzoq-random-secret
```

Test tugagach `LOAD_TEST_ENABLED` ni olib tashlang yoki `false` qiling.

Run:

```powershell
$env:LOAD_TEST_SECRET="uzoq-random-secret"
bun run load:webhook -- --provider=whatsapp-web --url="https://crmfy.uz/api/load-tests/whatsapp-web/inbound" --channel-account-id="WHATSAPP_CHANNEL_ACCOUNT_ID" --load-test-secret="$env:LOAD_TEST_SECRET" --total=1000 --unique-users=1000 --concurrency=25 --rate=50 --allow-production
```

`WHATSAPP_CHANNEL_ACCOUNT_ID` ni DB’dagi yoki admin integratsiya ekranidagi QR bilan ulangan WhatsApp `ChannelAccount.id` qiymatidan oling. Bu test contact, conversation va message yozuvlari yaratadi; production bazada ishlatilsa test mijozlar paydo bo‘ladi.

## Telegram account bo'yicha aniq load test

Public Telegram webhook yangi fake chatlarni faqat bitta active Telegram account bo'lsa avtomatik resolve qiladi. Aniq accountga bog'lab test qilish uchun secret-gated endpoint ishlatiladi:

```text
POST /api/load-tests/telegram/inbound
```

Bu endpoint ham default o‘chiq. Dokploy env’da faqat test vaqtida quyidagilarni qo‘ying:

```env
LOAD_TEST_ENABLED=true
LOAD_TEST_SECRET=uzoq-random-secret
```

Run:

```powershell
$env:LOAD_TEST_SECRET="uzoq-random-secret"
bun run load:webhook -- --provider=telegram-web --url="https://crmfy.uz/api/load-tests/telegram/inbound" --channel-account-id="TELEGRAM_CHANNEL_ACCOUNT_ID" --load-test-secret="$env:LOAD_TEST_SECRET" --total=1000 --unique-users=1000 --concurrency=25 --rate=50 --allow-production
```

`TELEGRAM_CHANNEL_ACCOUNT_ID` bu `ChannelAccount.id`, masalan `cmmbw9y2100llrp08r4u49dof`. Production bazada ishlatilsa test contact, lead, conversation, message va timeline eventlar paydo bo‘ladi.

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
