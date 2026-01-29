# Telegram integratsiyasi – yaxshilanishlar va tavsiyalar

## Backend da amalga oshirilgan

1. **Real-time chiquvchi xabarlar** – Worker 300ms poll, cron fallback.
2. **Read receipts** – UpdateReadHistoryOutbox, DB `read` status, `message.read` real-time.
3. **Media guruhlar** – `groupedId` saqlanadi va frontend ga uzatiladi.
4. **User online status** – UpdateUserStatus → real-time.
5. **Profil rasmi yuklash** – `download-profile-photo` handler (R2).

---

## Loyihada allaqachon mavjud (UI)

| # | Funksiya | Qayerda | Izoh |
|---|----------|---------|------|
| 1 | **Voice message UI** | `MessageBubble.tsx` | `audio/` mediaType uchun `<audio controls>`, "Ovozli xabar" label, yuklab olish. |
| 2 | **Media guruh UI** | `MessageList.tsx`, `MessageBubble.tsx` | `mediaGroupId` bo'yicha guruhlash, grid (1–3+ rasm/video) bitta blokda. |
| 3 | **Profil rasmi UI** | `ChatHeader`, `ConversationItem`, `ChatDetailsPanel` | `contact.avatarUrl \|\| contact.photoUrl` – Avatar komponenti, fallback harflar. |
| 4 | **Read receipt UI** | `MessageBubble.tsx` | `sent` = bitta check, `read` = ikki check (CheckCheck), `pending` = loader, `failed` = X. |

**Read receipt real-time:** `use-realtime-events.ts` da `message.read` eventi qabul qilinadi, conversation qayta yuklanadi – xabarlar `read` statusi bilan yangilanadi.

---

## To'ldirish kerak bo'lganlar (ixtiyoriy)

| # | Yaxshilanish | Tavsif |
|---|--------------|--------|
| 1 | **Telegram profil rasmini contact ga yozish** | Kiruvchi xabar/contact yaratilganda yoki chat ochilganda `download-profile-photo` so'rov yuborib, olingan URL ni contact.avatarUrl ga saqlash – hozir UI avatarUrl ni ko'rsatadi, manba yozilishi kerak. |
| 2 | **UpdateReadHistoryInbox** | CRM da kiruvchi xabarni ko'rganda Telegramga `markAsRead` chaqirish. |
| 3 | **Typing indicator** | UpdateUserTyping → CRM da "yozmoqda..." ko'rsatish. |
| 4 | **Retry failed** | Failed xabarlar uchun "Qayta yuborish" tugmasi. |
| 5 | **Rate limiting** | Telegram API limitlariga mos xabar yuborish tezligi. |

---

## Deploy tavsiyalari

- **Worker:** Railway da alohida service – `Start Command`: `bun run worker`.
- **Cron:** Vercel Cron yoki Inngest – `/api/cron/process-queues` har 1–2 daqiqada (worker ishlamasa).
- **TELEGRAM_REDIS_PREFIX:** CRM va telegram-service da bir xil qiymat bo'lsin.
