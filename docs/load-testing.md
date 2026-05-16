# CRMFY Load Testing Runbook

Bu runbook 100000 ta mijozdan keladigan webhook bosimini xavfsiz tekshirish uchun. Production’ga birdaniga 100000 request yuborilmaydi; avval staging yoki past rate bilan ramp test qilinadi.

## Nima o'lchanadi

- Webhook HTTP barqarorligi: 2xx/4xx/5xx statuslar.
- Latency: p50, p95, p99, max.
- DB/Redis bosimi: Dokploy loglarida pool timeout, Redis timeout, worker backlog.
- Messaging flow: inbound xabar saqlanishi, conversation yaratilishi, realtime cache invalidation.
- Ingestion sanog'i: K6 nechta accepted request olganini DB'dagi saqlangan yozuvlar bilan solishtirish.

## Katta ingestion test uchun env

K6 bitta yoki bir nechta IP'dan katta yuk beradi. Webform/Zernio/TikTok public webhook'lar normal holatda rate-limit ostida, shuning uchun load-test paytida maxsus secret-gated bypass ishlatiladi.

Dokploy env:

```env
LOAD_TEST_ENABLED=true
LOAD_TEST_SECRET=uzoq-random-secret
ZERNIO_WEBHOOK_SECRET=zernio-webhook-secret
```

Test tugagach `LOAD_TEST_ENABLED=false` qiling yoki env'dan olib tashlang.

## K6 100% source testlari

K6 script har bir source uchun alohida 100% trafik yubora oladi. `TARGET=all` ishlatilsa `TARGETS` ichidagi har bir source o'zining 100% scenario'sini oladi; ya'ni `MODE=average` 1000 rps bo'lsa, 5 ta source tanlansa umumiy HTTP bosim taxminan 5000 rps bo'ladi.

Lokal yoki staging diagnostika uchun `RATE` va `DURATION` bersangiz `MODE`dagi default rate override qilinadi. Masalan `-e RATE=5 -e DURATION=1m` aniq 5 rps yuboradi.

PowerShell:

```powershell
$env:BASE_URL="https://staging.crmfy.uz"
$env:K6_RUN_ID="campaign-2026-05-15-01"
$env:LOAD_TEST_SECRET="uzoq-random-secret"

# 100% webform
k6 run -e BASE_URL="$env:BASE_URL" -e K6_RUN_ID="$env:K6_RUN_ID" -e LOAD_TEST_SECRET="$env:LOAD_TEST_SECRET" -e TARGET=webform -e MODE=average -e WEBFORM_ID="WEBFORM_ID" scripts/load-tests/k6/crm-stress.js

# 100% webform, past rate diagnostika
k6 run -e BASE_URL="$env:BASE_URL" -e K6_RUN_ID="$env:K6_RUN_ID" -e LOAD_TEST_SECRET="$env:LOAD_TEST_SECRET" -e TARGET=webform -e RATE=5 -e DURATION=1m -e WEBFORM_ID="WEBFORM_ID" scripts/load-tests/k6/crm-stress.js

# 100% Zernio Instagram webhook, imzo bilan
$env:ZERNIO_WEBHOOK_SECRET="zernio-webhook-secret"
k6 run -e BASE_URL="$env:BASE_URL" -e K6_RUN_ID="$env:K6_RUN_ID" -e LOAD_TEST_SECRET="$env:LOAD_TEST_SECRET" -e TARGET=zernio-instagram -e MODE=average -e ZERNIO_WEBHOOK_SECRET="$env:ZERNIO_WEBHOOK_SECRET" -e ZERNIO_ACCOUNT_ID="ZERNIO_ACCOUNT_ID" -e ZERNIO_SOCIAL_ACCOUNT_ID="ZERNIO_SOCIAL_ACCOUNT_ID" scripts/load-tests/k6/crm-stress.js

# 100% Telegram test endpoint
k6 run -e BASE_URL="$env:BASE_URL" -e K6_RUN_ID="$env:K6_RUN_ID" -e LOAD_TEST_SECRET="$env:LOAD_TEST_SECRET" -e TARGET=telegram -e MODE=average -e TELEGRAM_CHANNEL_ACCOUNT_ID="TELEGRAM_CHANNEL_ACCOUNT_ID" scripts/load-tests/k6/crm-stress.js

# Hammasi parallel 100% source rate bilan
k6 run -e BASE_URL="$env:BASE_URL" -e K6_RUN_ID="$env:K6_RUN_ID" -e LOAD_TEST_SECRET="$env:LOAD_TEST_SECRET" -e TARGET=all -e TARGETS=webform,zernio-instagram,zernio-facebook,telegram,whatsapp-web,tiktok -e MODE=smoke -e WEBFORM_ID="WEBFORM_ID" -e ZERNIO_WEBHOOK_SECRET="$env:ZERNIO_WEBHOOK_SECRET" -e ZERNIO_INSTAGRAM_ACCOUNT_ID="IG_ZERNIO_ACCOUNT_ID" -e ZERNIO_INSTAGRAM_SOCIAL_ACCOUNT_ID="IG_SOCIAL_ID" -e ZERNIO_FACEBOOK_ACCOUNT_ID="FB_ZERNIO_ACCOUNT_ID" -e ZERNIO_FACEBOOK_SOCIAL_ACCOUNT_ID="FB_SOCIAL_ID" -e TELEGRAM_CHANNEL_ACCOUNT_ID="TELEGRAM_CHANNEL_ACCOUNT_ID" -e WHATSAPP_CHANNEL_ACCOUNT_ID="WHATSAPP_CHANNEL_ACCOUNT_ID" -e TIKTOK_WEBHOOK_SECRET="TIKTOK_SECRET" -e TIKTOK_ACCOUNT_ID="TIKTOK_ACCOUNT_ID" scripts/load-tests/k6/crm-stress.js
```

Script `k6-ingestion-summary.json` yaratadi. K6 accepted requestlar DB'ga tushganini solishtirish:

```powershell
bun run load:verify -- --run-id="$env:K6_RUN_ID" --summary=k6-ingestion-summary.json --webform-id="WEBFORM_ID"
```

Solishtirish nimani sanaydi:

- Webform: `WebformSubmission.payloadJson.k6RunId`.
- Zernio Instagram/Facebook/TikTok: `WebhookLog.externalEventId` bo'yicha webhook qabul qilinganini sanaydi. Zernio webhook payloadi leadni bevosita yaratmaydi; route webhookni qabul qilib real Zernio inbox sync'ni boshlaydi.
- Telegram: load-test endpoint xabarni persist qilgandan keyin `WebhookLog` yozadi.
- WhatsApp Web/TikTok: `Message.externalMessageId` prefixi bo'yicha saqlangan xabarni sanaydi.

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
