# CRMFY - Education CRM System

Education sector uchun professional CRM tizimi. Talabalar, arizalar, visa jarayonlari va universitetlar bilan ishlash uchun mo'ljallangan.

## Tech Stack

- **Framework**: Next.js 16 (App Router)
- **Database**: PostgreSQL (Neon / Supabase / Self-hosted)
- **ORM**: Prisma
- **Cache**: Redis
- **Realtime**: Pusher
- **Storage**: Cloudflare R2
- **Messaging**: Telegram, WhatsApp, Email
- **Monitoring**: Sentry
- **Auth**: Custom session-based (Redis)

## Getting Started

### Prerequisites

- Node.js 18+
- Bun 1.3.9

### Installation

1. Clone the repository
2. Install dependencies:
   ```bash
   bun install
   ```

3. Copy environment file:
   ```bash
   cp .env.example .env
   ```

4. Set up database:
   ```bash
   bunx prisma generate
   bun run migrate:deploy
   bun run create-admin
   ```
   Canonical migration path is `prisma/schema/migrations`. Do not use `prisma db push` for normal setup.

5. Run development server:
   ```bash
   bun run dev
   ```

   Bu buyruq localda `web` va `telegram-service` ni birga ishga tushiradi.
   Faqat bittasini alohida ko'tarmoqchi bo'lsangiz:
   ```bash
   bun run dev:web
   bun run dev:telegram
   ```

## Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `DATABASE_URL` | PostgreSQL runtime URL (pooler tavsiya) | Yes |
| `DIRECT_URL` | PostgreSQL direct URL (Prisma migrations) | Yes |
| `DATABASE_USE_PGBOUNCER` | Pooler mode yoqish (`true/false`) | Optional |
| `DATABASE_SSLMODE` | Default sslmode (`require/disable`) | Optional |
| `REDIS_URL` | Redis connection URL | Yes |
| `SESSION_SECRET` | 64-char hex secret for sessions | Yes |
| `APP_URL` | Application URL | Yes |
| `PUSHER_APP_ID` | Pusher app ID | Yes |
| `PUSHER_SECRET` | Pusher secret | Yes |
| `NEXT_PUBLIC_PUSHER_KEY` | Pusher public key | Yes |
| `NEXT_PUBLIC_PUSHER_CLUSTER` | Pusher cluster | Yes |
| `R2_*` | Cloudflare R2 credentials | For file uploads |
| `TELEGRAM_*` | Telegram API credentials | For Telegram integration |
| `TELEGRAM_*` | Telegram API credentials | For Telegram integration |
| `SMTP_*` | SMTP email credentials | For email sending |

## Architecture

CRMFY uses a **hybrid modular service architecture**:
- **Domain Services**: Core business logic lives in `lib/server/services/{domain}/`.
- **Repository Pattern**: Critical data-access logic is being centralized behind repositories/services, but some legacy/admin routes still use direct Prisma queries and are migrated incrementally.
- **API Handler Wrappers**: Newer protected routes should prefer `withAuth` / `withPublic` wrappers from `lib/server/api-handler.ts` for auth, CSRF, rate limiting, and workspace-scoped access.
- **Event-Driven**: Redis Pub/Sub is used for cross-service communication (for example Telegram bridge and realtime jobs).
- **Modular Prisma Schema**: Database models remain split by domain under `prisma/schema/`.

## Project Structure

```
app/
  (auth)/         # Auth pages (login, register)
  (dashboard)/    # Dashboard pages
  api/            # API routes
    auth/         # Auth endpoints
    contacts/     # Contact CRUD
    deals/        # Deal CRUD
    dashboard/    # Dashboard stats
    ...

components/
  dashboard/      # Dashboard components
  contacts/       # Contact components
  deals/          # Deal components
  inbox/          # Inbox components
  ui/             # Shared UI components

lib/
  server/         # Server-side utilities
    auth/         # Authentication
    core/         # Core utilities (db, cache, logger)
    messaging/    # Pusher, Telegram, Email
    services/     # Business logic services
  client/         # Client-side utilities
  validations/    # Zod schemas

prisma/
  schema/         # Prisma schema files
```

## API Documentation

API endpoints follow REST conventions:

- `GET /api/contacts` - List contacts
- `POST /api/contacts` - Create contact
- `GET /api/contacts/[id]` - Get contact
- `PATCH /api/contacts/[id]` - Update contact
- `DELETE /api/contacts/[id]` - Delete contact

All authenticated endpoints require a valid session cookie.

## Development

### Type Checking
```bash
bun run type-check
```

### Linting
```bash
bun run lint
```

### Testing
```bash
bun run test
```

## Deployment

Production deployment uchun repo quyidagi best-practice oqimni kutadi:
- immutable image tag bilan deploy qiling (`APP_IMAGE=ghcr.io/...:<sha-or-release-tag>`)
- runtime containerlar ishga tushishidan oldin `crmfy-migrate` orqali `prisma migrate deploy` ishlasin
- WhatsApp Web clientlar alohida `whatsapp-service` processida yursin
- Redis TLS proxy faqat certlar tayyor bo'lsa yoqilsin

Dokploy + self-hosted Supabase cutover qo'llanmasi:
- `docs/deployment/dokploy-supabase-cutover.md`

Runtime va migration oqimi bo'yicha canonical qo'llanma:
- `prisma/MIGRATE_README.md`

## License

Private - All rights reserved
