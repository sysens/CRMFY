# Railway build (Railpack)

Railway da **Nixpacks** endi "Deprecated". Loyiha uchun **Railpack** (yoki ixtiyoriy **Dockerfile**) ishlatiladi.

## Nima uchun Nixpacks olib tashlandi?

- Avval `nixpacks.toml` bor edi: install/build/start ni boshqarish va `npm warn config production` xabarini bartaraf etish uchun (`bun install --omit=dev`).
- Railway Nixpacksni deprecated qildi va yangi default builder sifatida **Railpack** ni tavsiya qiladi.

## Nima qilish kerak

1. **Railway dashboard** → Service → **Settings** → **Build** bo‘limida builder sifatida **Railpack** (yoki **Dockerfile**) tanlang. Nixpacks ni tanlamang.
2. Railpack loyihani avtomatik aniqlaydi (`package.json`, Next.js), `build` va `start` skriptlari ishlatiladi.
3. Agar deploy logda `npm warn config production` chiqsa, Railway **Variables** da quyidagini qo‘shing:
   - `NPM_CONFIG_OMIT=dev` (yoki `NPM_CONFIG_PRODUCTION=true`)

Loyihadagi `nixpacks.toml` olib tashlangan; build endi Railpack (yoki Dockerfile) orqali ishlaydi.
