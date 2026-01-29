# EduCRM – Render’ga deploy qilish qo‘llanmasi

Bu qo‘llanma EduCRM loyihasini **Render** da Web Service sifatida deploy qilish bo‘yicha ketma-ket ko‘rsatma.

---

## 1. Tayyorgarlik

### 1.1. Render hisobi
- [render.com](https://render.com) ga kiring.
- **Sign Up** → GitHub (yoki GitLab) bilan ro‘yxatdan o‘ting.

### 1.2. Repozitoriyani GitHub’ga yuklash
- Loyiha `C:\Users\isfan\Desktop\EduCRM` da bo‘lsa, uni GitHub’da yangi repo ochib, push qiling.
- Agar repo allaqachon GitHub’da bo‘lsa, keyingi qadamga o‘ting.

---

## 2. Render’da yangi Web Service yaratish

### 2.1. Service qo‘shish
1. Render Dashboard → **New** → **Web Service**.
2. **Connect a repository** bo‘limida GitHub’ni ulang (agar birinchi marta bo‘lsa).
3. Repozitoriyani tanlang (masalan, `EduCRM` yoki loyiha nomi).
4. **Connect** ni bosing.

### 2.2. Asosiy sozlamalar

| Maydon | Qiymat |
|--------|--------|
| **Name** | `educrm` (yoki xohlagan nom) |
| **Region** | Singapore yoki Yevropaga yaqin (traffik bo‘yicha) |
| **Branch** | `main` (yoki asosiy branch) |
| **Runtime** | **Node** |
| **Build Command** | `npm install && npx prisma generate --schema=prisma/schema && npm run build` |
| **Start Command** | `npm run start` |
| **Instance Type** | **Free** (bepul) yoki **Starter** (pullik, tezroq) |

**Eslatma:** Agar loyihada **Bun** ishlatilsa:
- Build: `bun install && bun run prisma:generate && bun run build`
- Start: `bun run start`

Render bepul tier’da **Node 18/20** qo‘llab-quvvatlaydi. Node versiyasini aniqlamoqchi bo‘lsangiz, loyiha ildizida `.node-version` yoki `package.json` ichida `engines.node` qo‘yishingiz mumkin.

---

## 3. Environment Variables (muhit o‘zgaruvchilari)

Render Dashboard → **Environment** bo‘limida quyidagi o‘zgaruvchilarni qo‘shing.  
Qiymatlarni o‘zingizning DB, Redis, Telegram va boshqa xizmatlaringizdan oling.

### 3.1. Majburiy (ilova ishlashi uchun)

| O‘zgaruvchi | Tavsif | Misol |
|-------------|--------|--------|
| `DATABASE_URL` | PostgreSQL (Neon yoki boshqa) connection string | `postgresql://user:pass@host:5432/db?sslmode=require` |
| `UPSTASH_REDIS_REST_URL` | Upstash Redis REST URL | `https://xxx.upstash.io` |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis REST token | `AXXX...` |
| `SESSION_SECRET` | Session shifrlash uchun (64 belgi hex) | `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `NODE_ENV` | `production` | `production` |
| `APP_URL` | Render’dagi ilova manzili | `https://educrm.onrender.com` |

### 3.2. Ilova uchun qo‘shimcha (kerak bo‘lsa)

| O‘zgaruvchi | Tavsif |
|-------------|--------|
| `TELEGRAM_API_ID` | Telegram API id (my.telegram.org) |
| `TELEGRAM_API_HASH` | Telegram API hash |
| `TELEGRAM_ENCRYPTION_KEY` | 64 belgi hex (session shifrlash) |
| `TELEGRAM_SERVICE_API_KEY` | Telegram microservice API kaliti |
| `TELEGRAM_SERVICE_URL` | Telegram-service manzili (Render’da alohida service bo‘lsa) |
| `TELEGRAM_REDIS_PREFIX` | Masalan `telegram:` |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_DOMAIN` | R2/Cloudflare storage |
| `PUSHER_APP_ID`, `PUSHER_SECRET`, `NEXT_PUBLIC_PUSHER_KEY`, `NEXT_PUBLIC_PUSHER_CLUSTER` | Pusher (realtime) |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, va boshqalar | Sentry |
| `CRON_SECRET` | Cron endpoint’lar uchun |

`APP_URL` ni **deploy tugagach** Render beradigan URL (masalan, `https://educrm.onrender.com`) qilib o‘rnating; keyin qayta deploy qilishingiz mumkin.

---

## 4. Prisma va migratsiya

- **Build Command** da `prisma generate` allaqachon bor:  
  `npx prisma generate --schema=prisma/schema`
- Migratsiyalarni **birinchi marta** Render’da ishlatish uchun ikkita yo‘l bor:

**Variant A – Build’da migrate (avtomatik):**  
Build command’ni quyidagicha qiling:
```bash
npm install && npx prisma generate --schema=prisma/schema && npx prisma migrate deploy --schema=prisma/schema && npm run build
```
(Bunda `DATABASE_URL` build vaqtida ishlatiladi.)

**Variant B – Migratsiyani lokalda/boshqa joyda:**  
Lokalda `prisma migrate deploy` ni production `DATABASE_URL` bilan bir marta ishlatib, keyin Render’da faqat:
```bash
npm install && npx prisma generate --schema=prisma/schema && npm run build
```

---

## 5. Deploy

1. **Environment** bo‘limida barcha kerakli o‘zgaruvchilarni saqlang.
2. **Create Web Service** (yoki **Save** qilib keyin **Manual Deploy** → **Deploy latest commit**) ni bosing.
3. Build va start loglarini **Logs** orqali kuzating.
4. Xato bo‘lsa, odatda:
   - `DATABASE_URL`, `UPSTASH_REDIS_REST_*` noto‘g‘ri
   - `prisma generate` yoki `prisma migrate` xato
   - Node versiyasi mos kelmasa (`.node-version` yoki `engines` tekshirish)

Deploy muvaffaqiyatli bo‘lsa, sizga berilgan URL (masalan, `https://educrm.onrender.com`) orqali ilovaga kirish mumkin.

---

## 6. Bepul tier cheklovlari (Render Free)

- **Spin down:** ~15 daqiqa inactivity’dan keyin service to‘xtaydi; birinchi so‘rov sekin (cold start) bo‘lishi mumkin.
- **Oylik vaqt:** Bepul tier’da oyiga ma’lum soat limit bor; limitdan oshsa service oy oxirigacha ishlamay qolishi mumkin.
- **Timeout:** Web Service’da request timeout Render tomonida aniq (odatda 30s atrofida); serverless’dagi 10s kabi qattiq limit yo‘q.

Agar Telegram integration va boshqa API’lar uzoqroq ishlashi kerak bo‘lsa, Render’da Web Service (server model) Vercel serverless’dan timeout jihatidan yaxshiroq.

---

## 7. Telegram-service alohida (ixtiyoriy)

Agar Telegram microservice (GramJS) ni ham Render’da ishlatmoqchi bo‘lsangiz:

1. Render’da yana bir **Web Service** yarating.
2. **Root Directory** ni `telegram-service` qiling (yoki telegram-service kodi joylashgan papka).
3. **Build:** `npm install` (yoki `bun install`) va kerak bo‘lsa `npx prisma generate`.
4. **Start:** `node server.js` yoki `bun run server.ts` (telegram-service’dagi kirish fayliga qarab).
5. **Environment:**  
   `REDIS_URL` (ioredis uchun – telegram-service odatda boshqa Redis URL ishlatadi),  
   `TELEGRAM_ENCRYPTION_KEY`, `TELEGRAM_SERVICE_API_KEY`,  
   R2 va boshqa kerakli o‘zgaruvchilar.
6. Shu service’ning URL’ini asosiy loyiha env’ida `TELEGRAM_SERVICE_URL` qilib qo‘ying.

---

## 8. Tezkor xulosa

1. Render → New → Web Service → GitHub repo ulash.
2. Build: `npm install && npx prisma generate --schema=prisma/schema && npm run build`  
   Start: `npm run start`.
3. `DATABASE_URL`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `SESSION_SECRET`, `NODE_ENV=production`, `APP_URL` ni to‘ldiring.
4. Migratsiya: build’da `prisma migrate deploy` qo‘shish yoki boshqa joyda bir marta ishlatish.
5. Deploy → Logs orqali xatolarni tekshirish.
6. Telegram va boshqa xizmatlar uchun qo‘shimcha env’lar va kerak bo‘lsa alohida Telegram Web Service.

Bu qo‘llanma ketma-ketligi bo‘yicha amalga oshirsangiz, EduCRM Render’da ishlaydi.
