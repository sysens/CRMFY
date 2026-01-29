# Telegram xabarlar Inbox’da ko‘rinmasa (Railway)

Agar Redis monitor’da telegram-service dan kelayotgan loglar chiqsa, lekin CRM Inbox sahifasida xabar ko‘rinmasa, asosiy sabab odatda **asosiy ilovada (Railway) REDIS_URL o‘rnatilmagan** bo‘ladi.

## Sabab

- **telegram-service** (Render) kiruvchi xabarlarni Redis **pub/sub** orqali `telegram:message` kanaliga yuboradi.
- **Asosiy ilova** (Railway) shu kanalga **obuna bo‘lishi** kerak (Telegram bridge subscriber). Subscriber faqat **REDIS_URL** (TCP ulanish) bor bo‘lsa ishga tushadi.
- Agar Railway’da faqat **UPSTASH_REDIS_REST_URL** va **UPSTASH_REDIS_REST_TOKEN** bo‘lsa, navbat/cache ishlaydi, lekin **pub/sub ishlamaydi** – Telegram bridge subscriber ishga tushmaydi va Inbox’ga xabar tushmaydi.

## Yechim

1. **Railway** → Loyihangiz (asosiy ilova) → **Variables**.
2. **REDIS_URL** qo‘shing (yoki mavjud bo‘lsa, to‘g‘rilang).
3. Qiymat: **Upstash** da xuddi telegram-service (Render) ishlatadigan **TCP Redis URL**.
   - Upstash Dashboard → tanlangan Redis → **Redis URL** (masalan: `rediss://default:...@....upstash.io:6379`).
   - **REST URL** (`https://...`) emas, **Redis URL** (`rediss://...` yoki `redis://...`) bo‘lishi kerak.
4. **TELEGRAM_REDIS_PREFIX** telegram-service bilan bir xil bo‘lishi kerak (masalan `telegram:`). Ikki tomonda ham bir xil qiymat bo‘lsa, kanal nomi mos keladi.
5. **Redeploy** qiling.

Tekshirish: deploy log’larida `[telegram] Bridge started (listening to microservice)` chiqishi kerak. Agar `Redis not configured, skipping message subscriber` yoki `Telegram bridge not initialized: Redis not configured` ko‘rinsa, REDIS_URL hali ishlatilmayapti yoki noto‘g‘ri.
