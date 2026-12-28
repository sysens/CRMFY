# Dokploy: Self-hosted Supabase'ga ko'chirish (CRMFY)

> **Bu yo'l ixtiyoriy.** Default holatda baza compose'ning o'zida (`crmfy-postgres`) —
> yangi serverga o'rnatish: [`fresh-install.md`](fresh-install.md).
> `crmfy-internal` tarmog'ini endi compose o'zi yaratadi, shuning uchun Supabase konteynerlarini unga ulash kerak:
> `docker network connect <compose-nomi>_crmfy-internal <supabase-db konteyneri>` (pooler uchun ham).

Bu yo'riqnoma Dokploy panelidagi real UI qadamlar + migratsiya komandalarini beradi.

## 1) Dokploy ichida Supabase service yaratish

Sizdagi UI oqimi to'g'ri:
- `Create Service` ichida alohida `Compose` va `Templates` tablari bor.
- Supabase `Templates` ichidan tanlanadi.

1. Dokploy panelga kiring.
2. Mavjud `CRMFY` projectingizni oching (yangi project shart emas).
3. `Create Service` tugmasini bosing.
4. `Templates` tabini tanlang.
5. `Supabase` templatega bosing.
6. Service nomini kiriting (masalan: `supabase`), keyin `Create`.
7. Service ichida `Environment` tabini oching.
8. Supabase template so'ragan barcha envlarni to'ldiring (kamida:
    `POSTGRES_PASSWORD`, `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY`,
    `SITE_URL`, `API_EXTERNAL_URL`, `SUPABASE_PUBLIC_URL`).
9. `Save` ni bosing.
10. O'ng yuqoridan `Deploy` ni bosing.
11. `Logs` tabda barcha containerlar `healthy` bo'lganini tekshiring.

Izoh:
- `crmfy-compose` ichiga service qo'shilmaydi.
- Yangi `supabase` service shu projectning yonida (parallel) turadi.

## 2) Supabase env dublikatlarini tozalash (muhim)

Supabase template envida bir xil kalitlar bir necha marta bo'lsa, odatda oxirgi qiymat ishlaydi.
Shu sabab bu kalitlar faqat 1 martadan qolishi kerak:
- `SITE_URL`
- `ADDITIONAL_REDIRECT_URLS`
- `API_EXTERNAL_URL`
- `SUPABASE_PUBLIC_URL`
- `STUDIO_DEFAULT_ORGANIZATION`
- `STUDIO_DEFAULT_PROJECT`
- `FUNCTIONS_VERIFY_JWT`
- `LOGFLARE_API_KEY`

`localhost` yoki `traefik.me` qiymatlari qolib ketmasin, prod domenlarda qoldiring.

## 3) CRMFY envlarini Supabase uchun tayyorlash

CRMFY compose (`crmfy-web`, `crmfy-worker`, `crmfy-whatsapp`, `crmfy-telegram`, `crmfy-cron`) uchun Dokploy `Environment` da:

- `APP_IMAGE`:
  immutable GHCR tag ishlating (GitHub Actions `Deploy` workflow avtomatik qo'yadi). Misol:
  `ghcr.io/sysens/crmfy:<git-sha>`

- `DATABASE_URL`:
  pooler URL (runtime querylar uchun). Misol:
  `postgresql://postgres:<password>@supabase-pooler:6543/postgres?pgbouncer=true&sslmode=disable`
- `DIRECT_URL`:
  direct Postgres URL (migratsiya uchun). Misol:
  `postgresql://postgres:<password>@supabase-db:5432/postgres?sslmode=disable`
- `DATABASE_USE_PGBOUNCER=true` (agar pooler ishlatsangiz)
- `DATABASE_SSLMODE=disable` (ichki tarmoq/TLS yo'q bo'lsa)

Izoh:
- Agar TLS bilan ishlatsangiz `sslmode=require` qiling.
- `DATABASE_URL` va `DIRECT_URL` barcha servislar uchun bir xil `.env` dan olinadi.
- `APP_URL` production'da majburiy (aks holda web/worker ishga tushmaydi).

## 4) Data migration (Neon -> Supabase)

### 3.1 Maintenance
1. CRMFY yozuvlarini vaqtincha to'xtating:
   - `crmfy-web`, `crmfy-worker`, `crmfy-whatsapp`, `crmfy-telegram`, `crmfy-cron` ni stop qiling
   - yoki maintenance page yoqing

### 3.2 Dump olish
Serverda envlarni bering:

```bash
export NEON_DIRECT_URL='postgresql://...'
export SUPABASE_DIRECT_URL='postgresql://...'
```

Dump:

```bash
bun run scripts/migrate-neon-to-supabase.ts --mode=dump --dump-file=./backups/crmfy.dump
```

### 3.3 Restore

```bash
bun run scripts/migrate-neon-to-supabase.ts --mode=restore --dump-file=./backups/crmfy.dump --yes
```

### 3.4 Count tekshiruvi

```bash
bun run scripts/verify-db-cutover.ts
```

## 5) Prisma migration deploy

Odatda qo'lda kerak emas: har deploy'da `crmfy-migrate` servisi boshqa servislardan oldin
`bun run migrate:deploy` ni bajaradi. Qo'lda ishga tushirish kerak bo'lsa:

```bash
docker compose run --rm crmfy-migrate
```

## 6) Cutover

1. CRMFY service envlarida Supabase URLlar saqlanganini qayta tekshiring.
2. Compose'ni `Deploy` qiling (yoki servislarni `Restart`).
3. Smoke-test:
   - login
   - dashboard
   - deals/leads/contacts CRUD
   - inbox realtime
   - worker queue

## 7) Rollback (zarur bo'lsa)

1. Dokploy envlarda `DATABASE_URL` va `DIRECT_URL` ni Neon qiymatiga qaytaring.
2. Service'larni qayta deploy qiling.
3. Muammo bartaraf etilgach Supabase cutoverni qayta urinib ko'ring.

## 8) Cutover'dan keyin

- Kunlik backup'ni yoqing: `docs/deployment/backups.md` (`crmfy-backup`, profile `backup`).
- Cron jadvali: `docs/deployment/cron.md` (`crmfy-cron`).
