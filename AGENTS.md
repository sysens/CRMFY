## Project Summary
EduCRM - Yuqori unumdorlikka ega, ko'p kanalli xabarlashuv tizimi bilan integratsiyalashgan ta'lim CRM platformasi.

## Tech Stack
- Runtime: Bun
- Frontend: Next.js 16 (App Router), Tailwind CSS, Radix UI
- Database: Neon (PostgreSQL) + Prisma (Modular schema)
- Caching: Redis (Upstash)
- Messaging: Telegram (GramJS), WhatsApp (Baileys), Meta API
- Monitoring: Sentry
- Workflows: Inngest

## Architecture
- Service/Repository Pattern
- Dependency Injection (tsyringe)
- Modular Prisma Schema
- Multi-channel Messaging Bridge

## User Preferences
- Clean Architecture tamoyillari
- Katta e'tibor xavfsizlikka (CSP, Validation)
- Performance optimizatsiyasi (Caching)
