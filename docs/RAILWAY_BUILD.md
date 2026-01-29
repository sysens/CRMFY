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
