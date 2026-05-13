## Project Summary
CRMFY - Yuqori unumdorlikka ega, ko'p kanalli xabarlashuv tizimi bilan integratsiyalashgan ta'lim CRM platformasi.

## Tech Stack
- Runtime: Bun
- Frontend: Next.js 16 (App Router), Tailwind CSS, Radix UI
- Database: Neon (PostgreSQL) + Prisma (Modular schema)
- Caching: Redis 
- Messaging: Telegram (GramJS), WhatsApp (Baileys), Meta API
- Monitoring: Sentry

## Architecture
- Service/Repository Pattern
- Dependency Injection (tsyringe)
- Modular Prisma Schema
- Multi-channel Messaging Bridge

## User Preferences
- Clean Architecture tamoyillari
- Katta e'tibor xavfsizlikka (CSP, Validation)
- Performance optimizatsiyasi (Caching)
- `bun run e2e` yoki Playwright E2E testlarini assistant o'zi ishga tushirmaydi; foydalanuvchi ishga tushiradi va natijani yuboradi. Assistant E2E natijasi asosida fix qiladi.
- Lint va type-check commandlarini foydalanuvchi aniq so'ramasa assistant ishga tushirmaydi, chunki ular ko'p vaqt oladi.
- Agar foydalanuvchi lint yoki type-check ishga tushirishni so'rasa, 30 daqiqalik timeout bilan ishga tushirish kerak.
- Instagram va Facebook uchun Zernio integratsiyasi bo'yicha tahlil yoki fix qilinayotganda Meta Instagram Platform / Facebook Graph API hujjatlariga tayanish taqiqlanadi; faqat Zernio hujjatlari, imkon bo'lsa Context7 orqali, source-of-truth hisoblanadi.
