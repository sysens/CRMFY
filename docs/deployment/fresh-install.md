# Yangi serverga noldan o'rnatish

Bo'sh server → ishlaydigan CRMFY. Baza (`crmfy-postgres`), Redis va antivirus compose ichida —
Supabase yoki boshqa tashqi baza kerak emas.

> Eski o'rnatishdagi parol va kalitlarni qayta ishlatmang: ularning bir qismi git tarixida qolgan.
> Eski Telegram bot tokeni, Telegram API hash va OpenRouter kalitlarini provayderda bekor qiling.

## 1. Oldindan tayyorlanadiganlar

| Nima | Nega |
|------|------|
| Server: tavsiya 16 GB RAM, 4 yadro, 80+ GB disk | Servislar xotira limitlari jami ~13 GB. Kichikroq serverda `*_MEMORY_LIMIT` ni kamaytiring; yadro 2 tadan kam bo'lsa `*_CPU_LIMIT` ni ham |
| Domen (`crmfy.uz`) | Boshqa domen bo'lsa `docker-compose.yml` dagi ``Host(`crmfy.uz`)`` ni almashtiring |
| [Pusher](https://pusher.com) app | Realtime. Usiz web ishga tushmaydi |
| Cloudflare R2 bucket + API token + public domen | Fayllar. Usiz Telegram servisi ishga tushmaydi |
| Telegram API ID / hash ([my.telegram.org](https://my.telegram.org)) | Usiz compose umuman ishga tushmaydi |
| Resend API kaliti (tavsiya) | Parol tiklash, taklif va tasdiqlash emaillari |
| Cloudflare Turnstile (tavsiya) | Public webformlar. Ishlatmasangiz `WEBFORM_REQUIRE_TURNSTILE=false` |

## 2. Server va domen

1. Dokploy'ni o'rnating: <https://docs.dokploy.com>. U `dokploy-network` va Traefik'ni o'zi yaratadi.
2. Domen A yozuvini server IP'siga yo'naltiring. Birinchi deploy'gacha Cloudflare'da **DNS only** qoldiring
   (Let's Encrypt sertifikati olinsin), keyin proxy'ni yoqib SSL rejimini **Full (strict)** qiling.
3. Firewall: tashqariga faqat 22, 80, 443. Dokploy paneli (3000) uchun domen qo'ying yoki faqat o'z IP'ingizga oching.
   Postgres va Redis portlari tashqariga ochilmaydi.

## 3. Dokploy'da compose yaratish

1. Project → **Create Service → Compose** (turi: Docker Compose, Stack emas).
2. Provider: **Raw**. `docker-compose.yml` matnini GitHub Actions har deploy'da o'zi yuboradi;
   GitHub provider tanlansa yuborilgan fayl ishlatilmaydi.
3. **Settings → Registry**: `ghcr.io`, GitHub username va `read:packages` huquqli token (image yopiq).
4. **Environment** ga quyidagini to'ldiring:

```env
APP_URL=https://crmfy.uz

# 3.1-banddagi buyruq chiqargan qatorlar shu yerga
POSTGRES_PASSWORD=
REDIS_PASSWORD=
SESSION_SECRET=
INTERNAL_SECRET=
CRON_SECRET=
CHANNEL_ENCRYPTION_KEY=
HEALTHCHECK_SECRET=
WEBFORM_SUBMISSION_SECRET=
EMAIL_TRACKING_SECRET=
TELEGRAM_ENCRYPTION_KEY=
TELEGRAM_SERVICE_API_KEY=

PUSHER_APP_ID=
PUSHER_SECRET=
NEXT_PUBLIC_PUSHER_KEY=
NEXT_PUBLIC_PUSHER_CLUSTER=

R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET_NAME=
R2_PUBLIC_DOMAIN=https://cdn.example.com

TELEGRAM_API_ID=
TELEGRAM_API_HASH=

RESEND_API_KEY=
RESEND_FROM=
WEBFORM_REQUIRE_TURNSTILE=true
TURNSTILE_SECRET_KEY=

# Faqat sayt Cloudflare proxy orqasida bo'lsa va server 80/443 ni faqat Cloudflare IP'laridan qabul qilsa.
TRUST_CLOUDFLARE=false
```

- `DATABASE_URL`, `DIRECT_URL`, `REDIS_URL`, `TELEGRAM_SERVICE_URL`, `WHATSAPP_SERVICE_URL` ni **qo'ymang** —
  compose ularni o'zi tuzadi. `.env.example` ni butunlay ko'chirmang: undagi namuna `DATABASE_URL` ichki baza o'rnini egallaydi.
- `APP_IMAGE` ni deploy o'zi yozadi.
- Qolgan ixtiyoriy sozlamalar: [`.env.example`](../../.env.example).

### 3.1 Maxfiy kalitlarni yaratish

Serverda (natijani Environment'ga ko'chiring va parol menejerida saqlang):

```bash
for k in POSTGRES_PASSWORD REDIS_PASSWORD SESSION_SECRET INTERNAL_SECRET CRON_SECRET CHANNEL_ENCRYPTION_KEY \
  HEALTHCHECK_SECRET WEBFORM_SUBMISSION_SECRET EMAIL_TRACKING_SECRET TELEGRAM_ENCRYPTION_KEY TELEGRAM_SERVICE_API_KEY; do
  echo "$k=$(openssl rand -hex 32)"
done
```

`SESSION_SECRET`, `CHANNEL_ENCRYPTION_KEY` va `TELEGRAM_ENCRYPTION_KEY` yo'qolsa, ulangan kanallarni qayta ulashga to'g'ri keladi.

## 4. GitHub sozlamalari

Settings → Secrets and variables → Actions.

**Secrets** (eskilarini almashtiring):

- `DOKPLOY_API_URL` — `https://<dokploy-domen>/api`
- `DOKPLOY_API_KEY` — Dokploy → Profile → API/CLI
- `DOKPLOY_COMPOSE_ID` — compose sahifasi URL'idagi ID
- `HEALTHCHECK_SECRET` — Environment'dagi bilan bir xil
- `DOKPLOY_DEPLOY_WEBHOOK_URL` — o'chiring (zaxira yo'l, shart emas)
- `NEXT_PUBLIC_PUSHER_KEY`, `NEXT_PUBLIC_PUSHER_CLUSTER`, `R2_PUBLIC_DOMAIN` — yangi qiymatlar.
  Ular image ichiga build vaqtida yoziladi: o'zgartirsangiz qayta deploy qiling.
- Sentry ishlatilsa `SENTRY_*`, `NEXT_PUBLIC_SENTRY_DSN`; Turnstile ishlatilsa `NEXT_PUBLIC_TURNSTILE_SITE_KEY`.

**Variables**: domen `crmfy.uz` bo'lmasa `APP_URL`.

## 5. Birinchi deploy

`main` ga merge → `CI` → `Deploy To Dokploy` (yoki Actions → Deploy → **Run workflow**, `main`).
Tartib: `crmfy-postgres` → `crmfy-migrate` (jadvallarni yaratadi) → web va qolgan servislar.
ClamAV birinchi marta virus bazasini yuklaydi — bir necha daqiqa.

## 6. Birinchi admin

Default admin yo'q. Serverda SSH orqali (parol kamida 12 belgi, 3 xil belgi turi; ekranda va tarixda ko'rinmaydi):

```bash
WEB=$(docker ps --filter label=com.docker.compose.service=crmfy-web --format '{{.Names}}' | head -1)
read -rsp 'Admin paroli: ' ADMIN_PASSWORD; echo; export ADMIN_PASSWORD
docker exec -e ADMIN_EMAIL=you@example.com -e ADMIN_PASSWORD "$WEB" bun run create-admin
unset ADMIN_PASSWORD
```

"My Workspace" va boshlang'ich sotuv voronkasi ham yaratiladi. Kirgach Sozlamalar'da nom, soha, vaqt zonasi
(default `UTC`) va valyutani (default `USD`) o'zgartiring.

## 7. Tekshirish

- `docker ps` — `crmfy-*` konteynerlar `healthy` (`crmfy-migrate` bir marta ishlab to'xtaydi — bu normal).
- `https://crmfy.uz/healthz` javob beradi, admin bilan kirish ishlaydi.
- Kontakt, lid, bitim va vazifa yarating; fayl yuklang (R2); ikkinchi oynada realtime yangilanishni ko'ring (Pusher).

## 8. Darhol backup yoqing

Baza faqat shu serverda. Server yo'qolsa ma'lumot ham yo'qoladi: birinchi haqiqiy mijoz ma'lumotidan **oldin**
[`backups.md`](backups.md) bo'yicha kunlik R2 backup'ni yoqing va bir marta sinab ko'ring.

## Eslatmalar

- **Baza parolini almashtirish:** env'ni o'zgartirish yetarli emas. Avval `docker exec -it <crmfy-postgres> psql -U crmfy`
  ichida `\password crmfy`, keyin `POSTGRES_PASSWORD` ni yangilab deploy qiling.
- **Dokploy'da compose'ni o'chirishda** "delete volumes" ni belgilamang: `postgres_data` — butun baza.
- **PostgreSQL major versiyasini** (16 → 17) tag almashtirib yangilab bo'lmaydi: dump → bo'sh volume → restore.
