# PostgreSQL backup va restore drill

Hozirgacha avtomatik DB backup yo'q edi. `docker-compose.yml` dagi ixtiyoriy
`crmfy-backup` servisi (compose profile `backup`) har kuni `pg_dump` oladi va uni
S3-mos storage'ga (default: Cloudflare R2) yuklaydi, eski nusxalarni retention bo'yicha o'chiradi.

> Self-hosted Supabase'ning o'z backup mexanizmi bo'lsa ham, bu mustaqil, off-site
> (boshqa provayderdagi) nusxa — server yoki volume yo'qolganda ham tiklash mumkin.

## 1. Sozlash

1. R2'da alohida bucket yarating (masalan `crmfy-backups`) — app media bucket'idan alohida.
   - Bucket'ga public access bermang.
   - Faqat shu bucket uchun **Object Read & Write** API token yarating.
   - (Tavsiya) Bucket'da Object Lock / versioning yoqing — tasodifiy yoki zararli o'chirishdan himoya.
2. Dokploy → Environment ga qo'shing:

```env
COMPOSE_PROFILES=backup
BACKUP_S3_PROVIDER=Cloudflare
BACKUP_S3_BUCKET=crmfy-backups
BACKUP_S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
BACKUP_S3_PREFIX=crmfy/postgres
BACKUP_S3_ACCESS_KEY_ID=<r2-token-access-key>
BACKUP_S3_SECRET_ACCESS_KEY=<r2-token-secret>
BACKUP_RETENTION_DAYS=14
BACKUP_HOUR_UTC=2
BACKUP_ENCRYPTION_PASSPHRASE=<long-random-passphrase>   # tavsiya: dump'lar shifrlanadi
```

- `BACKUP_DATABASE_URL` faqat tashqi baza uchun kerak (direct URL, pooler emas). Bo'sh bo'lsa `DIRECT_URL`, u ham
  bo'sh bo'lsa compose ichidagi `crmfy-postgres` ishlatiladi (Prisma-specific `schema=`, `pgbouncer=` parametrlari olib tashlanadi).
- `pg_dump` versiyasi server versiyasidan past bo'lmasligi kerak: Postgres 17 server uchun `BACKUP_POSTGRES_IMAGE=postgres:17-alpine`.
- Shifrlash passphrase'ini parol menejerida alohida saqlang — usiz backup'ni tiklab bo'lmaydi.

3. Deploy qiling. Birinchi tekshiruv uchun bir martalik backup:

```bash
docker compose --profile backup run --rm -e BACKUP_RUN_ONCE=true crmfy-backup
```

Loglarda `[backup] uploaded crmfy-<timestamp>.dump(.enc) ...` ko'rinishi kerak.

## 2. Qanday ishlaydi

- Har 5 daqiqada vaqt tekshiriladi; `BACKUP_HOUR_UTC` soatida kuniga bir marta backup olinadi
  (xato bo'lsa shu soat ichida 5 daqiqadan keyin qayta urinadi).
- `pg_dump --format=custom --no-owner --no-privileges` → `pg_restore --list` bilan arxiv yaxlitligi tekshiriladi
  → (ixtiyoriy) `openssl enc -aes-256-cbc -pbkdf2` → `rclone copyto` → `rclone delete --min-age <retention>d`.
- Fayl nomi: `crmfy-YYYYMMDDTHHMMSSZ.dump[.enc]`.

Monitoring: `crmfy-backup` loglarida kunlik `uploaded` qatori bo'lmasa alert qiling
(masalan, R2 bucket'dagi oxirgi obyekt yoshi > 26 soat).

## 3. Restore drill (har oy / har katta migratsiyadan oldin)

Maqsad: backup haqiqatan tiklanishini va RTO'ni o'lchash. **Production DB'ga emas**, vaqtinchalik DB'ga tiklang.

```bash
# 1) Oxirgi backup'ni yuklab olish (rclone env'lari crmfy-backup bilan bir xil)
rclone lsf backup:crmfy-backups/crmfy/postgres | sort | tail -1
rclone copyto backup:crmfy-backups/crmfy/postgres/<file> ./restore.dump.enc

# 2) Shifrdan chiqarish (agar shifrlangan bo'lsa)
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_ENCRYPTION_PASSPHRASE \
  -in restore.dump.enc -out restore.dump

# 3) Vaqtinchalik Postgres
docker run -d --name crmfy-restore-drill -e POSTGRES_PASSWORD=drill -p 55432:5432 postgres:16-alpine
pg_restore --no-owner --no-privileges --dbname=postgresql://postgres:drill@127.0.0.1:55432/postgres restore.dump

# 4) Tekshiruv: migratsiya holati va asosiy jadvallar soni
DIRECT_URL=postgresql://postgres:drill@127.0.0.1:55432/postgres \
DATABASE_URL=postgresql://postgres:drill@127.0.0.1:55432/postgres \
  bunx prisma migrate status --schema=prisma/schema
psql postgresql://postgres:drill@127.0.0.1:55432/postgres -c 'select count(*) from "Workspace";'

# 5) Tozalash
docker rm -f crmfy-restore-drill && rm -f restore.dump restore.dump.enc
```

Drill natijasini (sana, backup yoshi, tiklash vaqti, muammolar) qayd qiling.

## 4. Haqiqiy tiklash (incident)

1. Yozuvlarni to'xtating: `crmfy-web`, `crmfy-worker`, `crmfy-whatsapp`, `crmfy-telegram`, `crmfy-cron` ni stop qiling.
2. Joriy (buzilgan) DB'dan ham `pg_dump` oling — forensics uchun.
3. Yangi bo'sh DB'ga `pg_restore` qiling (yuqoridagi 1–3 qadamlar), so'ng `DATABASE_URL`/`DIRECT_URL` ni unga yo'naltiring.
4. `crmfy-migrate` ni ishga tushiring (backup'dan keyingi migratsiyalar qo'llanadi), keyin qolgan servislar.
5. Redis'dagi sessiyalar/queue'lar DB bilan mos kelmasligi mumkin — kerak bo'lsa `bun run clear-cache --flush-everything --yes` (barcha navbat va sessiyalarni ham o'chiradi; `--yes` ning o'zi faqat keshni tozalaydi).
