# Prisma Optimize – loyihaga integratsiya (qadamma-qadam)

## 1. Loyihangizdagi Prisma tahlili

### Hozirgi tuzilma
- **Prisma Client** yaratiladigan joy: `lib/server/db/client.ts` (funksiya `createPrismaClient()`).
- **Eksport:** `lib/server/db.ts` orqali butun loyiha `prisma` ni `@/lib/server/db` dan oladi.
- **Baza:** Neon (PostgreSQL), `DATABASE_URL` orqali, connection pooling bilan.
- **Versiya:** `@prisma/client` 6.19.2 (Prisma 6 – Optimize uchun mos).

### Prisma Optimize nima?
- So‘rovlarni tahlil qiladi va sekin/og‘ir query’larni ko‘rsatadi.
- AI orqali “qanday yaxshilash” bo‘yicha takliflar beradi.
- **Connection pooler qo‘shmaydi** – faqat tahlil (Accelerate dan farqli).

---

## 2. Qadam 1: Paketlarni o‘rnatish

Loyiha rootida (EduCRM papkasida) terminalda:

```bash
npm install @prisma/extension-optimize @prisma/instrumentation@^6
```

Yoki bun ishlatilsa:

```bash
bun add @prisma/extension-optimize @prisma/instrumentation@^6
```

**Eslatma:** `@prisma/client@^6` va `prisma@^6` allaqachon bor, ularni qayta o‘rnatish shart emas.

---

## 3. Qadam 2: API kalitini .env ga qo‘shish

1. [Prisma Data Platform](https://console.prisma.io) da hisobingizga kiring.
2. Optimize yoqilgan project tanlang (yoki yangi project) → **Settings** → **API Keys**.
3. **Optimize** uchun API key yarating va nusxalang.
4. Loyiha rootidagi `.env` faylida qator qo‘shing:

```env
# Prisma Optimize (ixtiyoriy – bo‘lmasa Optimize ishlatilmaydi)
OPTIMIZE_API_KEY=your_optimize_api_key_here
```

`your_optimize_api_key_here` o‘rniga haqiqiy kalitni yozing. Kalit bo‘lmasa ham loyiha ishlayveradi (Optimize extension faqat kalit borida yoqiladi).

---

## 4. Qadam 3: Prisma Client’ni Optimize bilan kengaytirish

`lib/server/db/client.ts` da:

1. **Import** qo‘shing (fayl boshiga):

```ts
import { withOptimize } from "@prisma/extension-optimize"
```

2. **createPrismaClient** ichida `new PrismaClient(...)` dan keyin `.$extends(withOptimize(...))` qo‘llang.

Ya’ni: avval oddiy `PrismaClient` yaratasiz, keyin faqat `OPTIMIZE_API_KEY` mavjud bo‘lsa, shu client’ni `withOptimize` bilan extend qilib, aynan shu extended client’ni return qilasiz. `$connect` va warmup ni **base** client’da qoldirasiz (extend qilingan client ham shu base’dan foydalanadi).

---

## 5. Qadam 4: Prisma Client’ni qayta generatsiya qilish

O‘zgarishlardan keyin:

```bash
npx prisma generate --schema=prisma/schema
```

yoki loyihada odatda ishlatiladigan buyruq:

```bash
bun run prisma:generate
```

---

## 6. Tekshirish

1. Loyihani ishga tushiring: `bun run dev` yoki `npm run dev`.
2. Bir nechta sahifa/API’lardan foydalanib DB so‘rovlari chiqaring.
3. [Prisma Console](https://console.prisma.io) → tanlangan project → **Optimize** bo‘limida so‘rovlar va takliflar paydo bo‘lishi kerak.

---

## 7. Qisqa xulosa

| Qadam | Harakat |
|-------|---------|
| 1 | `@prisma/extension-optimize` va `@prisma/instrumentation@^6` o‘rnatish |
| 2 | `.env` ga `OPTIMIZE_API_KEY=...` qo‘shish |
| 3 | `lib/server/db/client.ts` da `withOptimize` import va `createPrismaClient` da extend qilish |
| 4 | `npx prisma generate --schema=prisma/schema` (yoki `bun run prisma:generate`) |
| 5 | Loyihani ishga tushirib, Console’da Optimize natijalarini ko‘rish |

Optimize faqat **tahlil** qiladi: ulanishlar soni o‘zgarmaydi, boshqa kod o‘zgartirish talab qilmaydi (faqat client yaratiladigan joyda extend qo‘shiladi).
