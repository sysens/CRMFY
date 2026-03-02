# Workers

## Asosiy worker (`worker.ts`) – real-time chiquvchi xabarlar

**Ishga tushirish:** `bun run worker` (yoki `node workers/worker.js`)

Bu process quyidagi navbatlarni ishlaydi:
- **outbound-messages** – Telegram/WhatsApp va boshqa kanallar orqali yuboriladigan xabarlar (poll har 300ms, tez yetkazish uchun)
- inbound-messages, webhooks, automation, app-events

**Muhim:** Chiquvchi xabarlar (CRM → Telegram) real-time yetkazish uchun worker ishlashi kerak. Worker ishlamasa, cron `/api/cron/process-queues` har 1–2 daqiqada navbatni ishlaydi (sekinroq).

**Deploy:** Railway/Vercel da worker alohida process sifatida ishga tushiriladi (masalan `bun run worker`). Vercel faqat serverless bo'lsa, cron orqali fallback ishlatiladi.

---

# WhatsApp Microservice - Railway Deployment Guide (No Docker)

Bu xizmat WhatsApp ulanishini boshqaradi va Webhook orqali asosiy CRM bilan bog'lanadi.

## Railway'da sozlash (Website orqali)

1.  **Railway Dashboard**'ga kiring va yangi loyiha yarating.
2.  **GitHub Repo**'ni ulang.
3.  **Service Settings** (Sozlamalar) bo'limiga o'ting:
    *   **Build Command**: `bun install && bunx prisma generate`
    *   **Start Command**: `bun run whatsapp-service`
    *   **Root Directory**: `/` (ildiz katalogda qolsin)
4.  **Variables** (O'zgaruvchilar) bo'limiga quyidagilarni qo'shing:
    *   `DATABASE_URL`: (Neon DB URL)
    *   `INTERNAL_SECRET`: (CRM bilan bir xil maxfiy kalit)
    *   `WEBHOOK_BASE_URL`: (Asosiy CRM'ning URL manzili, masalan: `https://crm-pro.up.railway.app`)
    *   `PORT`: `3001`
5.  **Networking** bo'limida:
    *   Service portini `3001` qilib sozlang.
    *   Railway bergan public URL'ni nusxalab oling.
6.  Asosiy CRM `.env` faylidagi `WHATSAPP_SERVICE_URL` ga ushbu URL'ni qo'ying.

## Mahalliy ishga tushirish (Local)

```bash
bun run whatsapp-service
```
