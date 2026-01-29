# Railway build (Railpack)

Railway da **Nixpacks** endi "Deprecated". Loyiha uchun **Railpack** (yoki ixtiyoriy **Dockerfile**) ishlatiladi.

## Nima uchun Nixpacks olib tashlandi?

- Avval `nixpacks.toml` bor edi: install/build/start ni boshqarish va `npm warn config production` xabarini bartaraf etish uchun (`bun install --omit=dev`).
- Railway Nixpacksni deprecated qildi va yangi default builder sifatida **Railpack** ni tavsiya qiladi.

## Railpack konfiguratsiyasi (Nixpacks kabi fayl)

Railpack da ham Nixpacksdagi kabi loyiha ildizida konfig fayl yoziladi: **`railpack.json`**.

Loyihada mavjud `railpack.json` da:

- **install:** `npm install --omit=dev` — dev dependencies o‘rnatilmaydi, `npm warn config production` chiqmaydi.
- **deploy.startCommand:** `node scripts/start-server.js` — konteyner ishga tushganda shu buyruq ishlatiladi.

Build (masalan `next build`) Railpack tomonidan `package.json` dan avtomatik olinadi. Bun ishlatmoqchi bo‘lsangiz, `steps.install.commands` ni `["bun install --omit=dev"]` qilib o‘zgartiring yoki Railway **Variables** da `RAILPACK_INSTALL_CMD=bun install --omit=dev` qo‘ying.

## Nima qilish kerak

1. **Railway dashboard** → Service → **Settings** → **Build** bo‘limida builder sifatida **Railpack** (yoki **Dockerfile**) tanlang. Nixpacks ni tanlamang.
2. Loyiha ildizidagi `railpack.json` tufayli install va start buyruqlari shu fayldan olinadi; build esa `package.json` dan.
3. Agar deploy logda yana `npm warn config production` chiqsa, Railway **Variables** da `NPM_CONFIG_OMIT=dev` qo‘shing.

Loyihadagi `nixpacks.toml` olib tashlangan; build endi **Railpack** va `railpack.json` orqali ishlaydi.

## Build timeout ("Canceled: context canceled")

Railway da build odatda **5 daqiqa** dan ortiq davom etsa **"failed to solve: Canceled: context canceled"** chiqadi. Playwright va Puppeteer production’da kerak emas (e2e faqat lokal/CI da), shuning uchun ular **devDependencies** ga ko‘chirilgan – `npm install --omit=dev` ularni o‘rnatmaydi, build tezlashadi va timeout kam bo‘ladi. Agar yana timeout bo‘lsa: **Redeploy** qiling (vaqtincha tarmoq/build muammosi bo‘lishi mumkin); yoki Railway **Settings** da build timeout oshiriladimi tekshiring.

## Chiquvchi xabarlar (Telegram/WhatsApp va boshqalar)

CRMdan yozilgan xabarlar avval navbatga qo‘yiladi va `/api/cron/process-queues` orqali qayta ishlanadi. **Xabar yozilgach** process-queues avtomatik trigger qilinadi (agar `APP_URL` va `CRON_SECRET` o‘rnatilgan bo‘lsa), shuning uchun tashqi cron bo‘lmasa ham xabar odatda darhol ketadi.

### APP_URL

- **Lokal (.env):** `APP_URL=http://localhost:3000` — lokal ishlatish uchun; shunday qoldiring.
- **Railway:** Birinchi marta deploy qilganda public URL bo‘lmasa ham deploy qilishingiz mumkin. Deploy tugagach Railway **Service → Settings → Networking** (yoki **Deployments**) orqali ilovaga berilgan public manzilni ko‘rasiz (masalan `https://your-app.up.railway.app`). Shu manzilni **Variables** da `APP_URL` sifatida qo‘shing. Ya’ni `APP_URL` ni deploy *oldin* emas, deploy *keyin*, public URL chiqqach **Variables** da o‘rnatishingiz kifoya.
- **Muhim:** `APP_URL` ni **oxiridagi slash siz** qo‘ying: `https://crmpro.up.railway.app` (oxirida `/` bo‘lmasin). Trailing slash (`...app/`) realtime yangilanishlar yoki session muammolariga olib kelishi mumkin — shu sabab Telegramdan kelgan xabarlar CRM’da ko‘rinmasligi mumkin. Agar hozir `https://crmpro.up.railway.app/` qilib qo‘ygan bo‘lsangiz, **Variables** da uni `https://crmpro.up.railway.app` qilib o‘zgartiring va deployni qayta ishga tushiring.

### CRON_SECRET

- **Nima:** Cron endpoint (`/api/cron/process-queues`) uchun parol; ruxsatsiz chaqirishni oldini oladi.
- **Qanday yaratish:** Tasodifiy, kuchli string (masalan 64 belgili hex). Terminalda:
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```
  Chiqqan qiymatni nusxalab oling.
- **Qayerga saqlash:**
  - **Railway:** **Variables** bo‘limida `CRON_SECRET` nomi bilan qo‘shing (qiymati — yuqoridagi string).
  - **Lokal:** `.env` da `CRON_SECRET=...` qo‘shish ixtiyoriy (lokalda trigger kerak bo‘lsa).

Agar `APP_URL` yoki `CRON_SECRET` Railway’da bo‘lmasa, xabar navbatda qoladi va **tashqi cron** (cron-job.org, UptimeRobot, yoki Railway cron) `/api/cron/process-queues` ni 1–2 daqiqada bir marta chaqirishi kerak (`GET`, header: `Authorization: Bearer <CRON_SECRET>`).

## Realtime va Telegram xabarlari CRM’da ko‘rinishi

Agar **realtime** ma’lumotlar olinmay qolsa yoki **Telegramdan yuborilgan xabarlar** CRM’da ko‘rinmasa:

1. **APP_URL** — oxiridagi slash **siz** bo‘lishi kerak: `https://crmpro.up.railway.app` (`...app/` emas).
2. **Pusher (realtime):** Railway **Variables** da quyidagilar bo‘lishi kerak: `NEXT_PUBLIC_PUSHER_KEY`, `NEXT_PUBLIC_PUSHER_CLUSTER`, `PUSHER_APP_ID`, `PUSHER_SECRET`. Ularsiz realtime yangilanishlar (jumladan yangi Telegram xabarlari) brauzerga yetmaydi.
3. **Telegram kiruvchi:** Railway’da `REDIS_URL` (Upstash TCP URL, masalan `rediss://...`) va kerak bo‘lsa `TELEGRAM_REDIS_PREFIX` (Railway va Render’da bir xil qiymat, masalan `prod:`) o‘rnatilgan bo‘lishi kerak. Telegram bridge shu orqali Redis’dan xabarlarni oladi va Pusher orqali brauzerga yuboradi.
