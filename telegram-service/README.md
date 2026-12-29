# Telegram Microservice

CRMFY uchun Telegram userbot (MTProto, GramJS) xizmati. Ulangan Telegram
akkauntlarining sessiyalarini saqlaydi, kiruvchi xabarlarni Redis pub/sub orqali
asosiy ilovaga uzatadi va chiquvchi xabarlar / media yuklab olish so'rovlarini
bajaradi.

## Production (Dokploy / Docker Compose)

Xizmat alohida deploy qilinmaydi: u asosiy ilova image'idan (`APP_IMAGE`,
masalan `ghcr.io/sysens/crmfy:<git-sha>`) `crmfy-telegram` compose servisi
sifatida ishga tushadi (`docker-compose.yml`). Image build vaqtida
`telegram-service/dist` kompilyatsiya qilinadi va container ichida
`node telegram-service/dist/server.js` ishlaydi.

- Port: `3002` (faqat ichki tarmoq, tashqariga ochilmaydi)
- Readiness: `GET /ready` (Redis ulanmagan bo'lsa `503`)
- Liveness: `GET /health` (auth'siz minimal javob; `x-telegram-service-key` header bilan to'liq payload)
- `SIGTERM` olganda barcha GramJS clientlar uziladi va Redis yopiladi
  (compose'da `init: true` + `stop_grace_period` sozlangan).

Free-tier hostinglardagi "keep-alive" ping (UptimeRobot, cron-job.org va h.k.)
endi kerak emas — container doimiy ishlaydi.

## Environment

Qiymatlarni hech qachon repo'ga yozmang. Production'da Dokploy Environment
(yoki secret manager) orqali bering. Placeholder'lar:

```env
DATABASE_URL=postgresql://<user>:<password>@<host>:5432/<db>?sslmode=require
REDIS_URL=redis://:<redis-password>@<redis-host>:6379
TELEGRAM_API_ID=<numeric-api-id-from-my.telegram.org>
TELEGRAM_API_HASH=<api-hash-from-my.telegram.org>
TELEGRAM_ENCRYPTION_KEY=<64-hex-chars>
TELEGRAM_SERVICE_API_KEY=<random-secret>
R2_ACCOUNT_ID=<cloudflare-account-id>
R2_ACCESS_KEY_ID=<r2-access-key-id>
R2_SECRET_ACCESS_KEY=<r2-secret-access-key>
R2_BUCKET_NAME=<bucket>
PORT=3002
```

To'liq ro'yxat va izohlar: `telegram-service/.env.example` va ildizdagi
`.env.example`.

Secret generatsiya qilish:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

`TELEGRAM_API_ID` / `TELEGRAM_API_HASH` https://my.telegram.org → *API development tools*
bo'limidan olinadi.

## Prisma client

Xizmat o'zining minimal Prisma schema nusxasidan foydalanadi:
`telegram-service/prisma/schema.prisma`. Bu fayl canonical schema
(`prisma/schema/*.prisma`) ning qat'iy **subset**'i bo'lishi shart — enumlar
(masalan `Provider`) va ishlatilayotgan model maydonlari canonical bilan bir xil
bo'lishi kerak. CI `node scripts/check-telegram-prisma-schema.mjs` orqali buni
tekshiradi; canonical schema o'zgarsa, shu faylni ham yangilang.

`prisma` va `@prisma/client` versiyalari ildiz `package.json` bilan bir xil
(aniq) versiyada pin qilingan.

## Local development

Ildiz katalogdan:

```bash
bun install
(cd telegram-service && bun install)
bun run dev:telegram     # yoki: bun run dev (web + telegram birga)
```

Xizmat `.env` ni joriy katalogdan yoki bir daraja yuqoridan o'qiydi.

## Monitoring

- Error/fatal loglar `TELEGRAM_ERROR_ALERT_*` sozlangan bo'lsa Telegram botga yuboriladi.
- Container loglari: Dokploy → Compose → `crmfy-telegram` → Logs.
