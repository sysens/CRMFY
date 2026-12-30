# CRMFY

Ko'p sohali (multi-industry) CRM platformasi: lidlar, bitimlar, kontaktlar,
omnichannel inbox (Telegram, WhatsApp, Instagram/Facebook, TikTok, Email, SMS,
telefoniya), vazifalar, analitika va avtomatlashtirish — har bir workspace uchun.

- **CRM yadrosi har doim yoqilgan.** Sohaga xos funksiyalar workspace darajasida
  ixtiyoriy **modul** sifatida yoqiladi (`lib/shared/workspace-modules.ts`):
  - `education` — universitetlar, fakultetlar, dasturlar, arizalar, viza jarayoni, talabalar;
  - `tr_residence` — Turkiya yashash ruxsatnomasi (e-ikamet randevu PDF'ini o'qish, mijoz portali).
- **Sanoat presetlari** (`industry`) yangi workspace uchun mos default modul/pipeline beradi.
- **Workspace lokalizatsiyasi:** valyuta (`defaultCurrency`), timezone, interfeys tili (`locale`), mamlakat.

## Tech Stack

- **Runtime**: Bun 1.4.5 (+ Node.js for Next.js server)
- **Framework**: Next.js 16 (App Router), Tailwind CSS, Radix UI
- **Database**: PostgreSQL 16 (compose ichida `crmfy-postgres`, yoki tashqi baza) + Prisma 7.10 (modular schema: `prisma/schema/*.prisma`)
- **Cache / queues / sessions**: Redis
- **Realtime**: Pusher
- **Storage**: Cloudflare R2
- **Messaging**: Telegram (GramJS microservice), WhatsApp (Baileys microservice, Meta Cloud API), Zernio (Instagram/Facebook), Email
- **Monitoring**: Sentry, Telegram error alerts
- **Auth**: custom session-based (Redis)

## Getting Started

### Prerequisites

- Bun 1.4.5 (`bun.lock` shu versiya formatida, Bun 1.3 uni o'qiy olmaydi), Node.js 24.15+ yoki 26+
- PostgreSQL 15+ va Redis 7+

### Installation

```bash
bun install
cp .env.example .env          # qiymatlarni to'ldiring (izohlarda required/optional ko'rsatilgan)
bun run migrate:deploy        # canonical migratsiyalar: prisma/schema/migrations
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='<strong-password>' bun run create-admin
bun run dev                   # web + whatsapp + telegram + worker + cron
```

### Windows'da lokal ishga tushirish

Kerak: Bun 1.4.5, Node.js 24.15+ yoki 26+, PowerShell 7, PostgreSQL va Redis (Windows'da Memurai) — oxirgi ikkisi ishlab turgan bo'lsin.

```powershell
bun install
bun install --cwd telegram-service
# .env ni joylang: DATABASE_URL, DIRECT_URL, REDIS_URL 127.0.0.1 ga qarasin, CRON_SECRET to'ldirilgan bo'lsin
pwsh -File scripts/local-setup.ps1   # bir marta: baza, jadvallar, birinchi admin
bun run build                        # bir marta va har kod o'zgarishidan keyin
bun run local                        # http://localhost:3000
```

`bun run local` yig'ilgan variantni, `bun run dev` esa kod yozish rejimini ishga tushiradi (sekinroq, xotirani ko'p oladi).
Ikkalasi ham web, whatsapp, telegram, worker va cron'ni birga ko'taradi. Web to'xtasa hammasi to'xtaydi, qolganlari yiqilsa
o'zi qayta ishga tushadi. `CRON_SECRET` bo'lmasa cron ishlamaydi: SLA ogohlantirishlari va haftalik hisobotlar kelmaydi.

- `prisma db push` ishlatilmaydi — schema o'zgarishi faqat migration orqali (`prisma/MIGRATE_README.md`).
- Default admin akkaunt yo'q: `create-admin` uchun `ADMIN_EMAIL` va `ADMIN_PASSWORD` majburiy.
  Mavjud admin paroli faqat `ADMIN_RESET_PASSWORD=true` bo'lsa qayta yoziladi.

Alohida servislar:

```bash
bun run dev:web
bun run dev:telegram
bun run dev:whatsapp
bun run worker
```

## Environment Variables

To'liq va izohli ro'yxat: [`.env.example`](.env.example). Runtime tekshiruv har bir container
ishga tushishida `scripts/validate-runtime-env.ts` (web uchun `scripts/start-runtime.mjs`) orqali bajariladi.

| Variable | Description | Required |
|----------|-------------|----------|
| `POSTGRES_PASSWORD` | Compose ichidagi `crmfy-postgres` paroli (faqat harf/raqam) | Yes (compose) |
| `DATABASE_URL` / `DIRECT_URL` | Runtime (pooler) va migration (direct) Postgres URL. Compose'da bo'sh bo'lsa `crmfy-postgres` ishlatiladi | Local dev yoki tashqi baza uchun |
| `REDIS_URL`, `REDIS_PASSWORD` | Redis | Yes |
| `SESSION_SECRET`, `INTERNAL_SECRET`, `CRON_SECRET` | Session / ichki servis / cron secretlari | Yes |
| `APP_URL` | Public URL (production'da majburiy) | Yes (prod) |
| `PUSHER_*`, `NEXT_PUBLIC_PUSHER_*` | Realtime | Yes |
| `R2_*` | Cloudflare R2 (`R2_PUBLIC_DOMAIN` absolute https URL) | Yes |
| `TELEGRAM_*` | Telegram userbot / bot / alerts | Telegram uchun |
| `CHANNEL_ENCRYPTION_KEY` | Kanal sirlari uchun alohida shifrlash kaliti (≥32) | Recommended |
| `HEALTHCHECK_SECRET` | `/api/health` detailed rejimi va deploy verify | Recommended |
| `WEBFORM_SUBMISSION_SECRET`, `EMAIL_TRACKING_SECRET` | HMAC secretlari | Recommended |
| `ZERNIO_WEBHOOK_SECRET`, `*_APP_SECRET` | Webhook imzo tekshiruvi | Integratsiya uchun |
| `EMAIL_ALLOWED_DOMAINS` / `EMAIL_BLOCKED_DOMAINS` | Ro'yxatdan o'tish email siyosati | Optional |
| `TRUST_PROXY_HEADERS`, `TRUSTED_PROXY_HOPS`, `TRUST_CLOUDFLARE` | Client IP aniqlash (rate limit) | Optional |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_RESET_PASSWORD` | `create-admin` bootstrap | create-admin uchun |
| `CRON_*` | `crmfy-cron` jadvali | Optional |
| `BACKUP_*` | `crmfy-backup` (pg_dump → R2) | Optional |

## Architecture

- **Service / Repository pattern**: biznes logika `lib/server/services/{domain}/`, data-access repository'lar orqali.
- **Dependency Injection**: tsyringe.
- **API handler wrappers**: `withAuth` / `withPublic` (`lib/server/api-handler.ts`) — auth, CSRF, rate limit, workspace scope.
- **Event-driven**: Redis queue/pub-sub (Telegram bridge, outbound/inbound xabarlar, automation, webhooks).
- **Modular Prisma schema**: `prisma/schema/` (domen bo'yicha bo'lingan).

Production process'lari (bitta image, turli rollar — `CRMFY_PROCESS_ROLE`):

| Servis | Vazifa |
|--------|--------|
| `crmfy-migrate` | `prisma migrate deploy` (one-shot, boshqa servislardan oldin) |
| `crmfy-web` | Next.js (UI + API) |
| `crmfy-worker` | Queue consumer'lar, automation, SLA, salary va boshqa background job'lar |
| `crmfy-whatsapp` | WhatsApp Web (Baileys) sessiyalari |
| `crmfy-telegram` | Telegram userbot microservice (`telegram-service/`) |
| `crmfy-cron` | `/api/cron/*` jadvali (`scripts/cron-runner.mjs`) |
| `crmfy-postgres`, `crmfy-redis`, `crmfy-clamav` | Baza, Redis va antivirus |
| `crmfy-backup` (profile `backup`) | Kunlik `pg_dump` → R2 |

## Development

```bash
bun run type-check
bun run lint
bun run test            # vitest
bun run test:coverage
bun run e2e             # Playwright (alohida `<baza>_e2e` bazasida)
```

## Deployment

GitHub Actions: `CI` (secret scan, type-check, lint, tests, build, fresh-DB migration gate) →
`Deploy To Dokploy` (GHCR image `ghcr.io/sysens/crmfy:<git-sha>` → Dokploy compose sync →
deploy → health verification).

- Immutable image tag bilan deploy qiling (`APP_IMAGE=ghcr.io/sysens/crmfy:<sha>`), `latest` emas.
- Graceful shutdown: compose servislari `init: true`, exec-form buyruqlar, `stop_grace_period`.
- Cron jadvali: [`docs/deployment/cron.md`](docs/deployment/cron.md)
- Backup va restore drill: [`docs/deployment/backups.md`](docs/deployment/backups.md)
- **Yangi serverga noldan o'rnatish**: [`docs/deployment/fresh-install.md`](docs/deployment/fresh-install.md)
- Tashqi baza sifatida self-hosted Supabase (ixtiyoriy): [`docs/deployment/dokploy-supabase-cutover.md`](docs/deployment/dokploy-supabase-cutover.md)
- Migration oqimi: [`prisma/MIGRATE_README.md`](prisma/MIGRATE_README.md)

## License

Private - All rights reserved
