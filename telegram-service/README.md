# Telegram Microservice

Telegram user-to-user messaging service for CRM.

## Render.com Free Plan Setup

### 1. Create New Web Service

1. Go to https://render.com/
2. Click "New +" → "Web Service"
3. Connect your GitHub repo
4. Select `telegram-service` folder (Root Directory: `telegram-service`)

### 2. Configure Service

**Settings:**
- Name: `crm-telegram-service`
- Environment: `Node`
- Build Command: `npm install`
- Start Command: `npm start`
- Instance Type: **Free**

### 3. Environment Variables

Add these in Render dashboard:

```
DATABASE_URL=postgresql://neondb_owner:npg_XtUro3lL1YiZ@ep-divine-mud-agjgar7u-pooler.c-2.eu-central-1.aws.neon.tech/neondb?sslmode=require

REDIS_URL=redis://default:ATUvAAIncDI4MWRlNzk5OTlmODg0NmZiOTJmMGQ3YmMzNDYwYmI1ZnAyMTM2MTU@deep-parakeet-13615.upstash.io:6379

TELEGRAM_API_ID=2309450
TELEGRAM_API_HASH=7f7473b3cd5f85fbf5e95c61b4293a53

PORT=3002
```

**Important Notes:**
- Use standard Redis URL (redis://...), NOT REST URL (https://...)
- Get Redis URL from Upstash dashboard under "Redis URL" section
- Use the SAME database as your main app (no migrations needed)

### 4. Deploy

Click "Create Web Service" - Render will automatically deploy!

### 5. Health Check

After deployment, visit:
```
https://your-service.onrender.com/health
```

Should return: `{"status":"ok","service":"telegram"}`

## Free Plan Limitations

- ⚠️ **Spins down after 15 minutes of inactivity** – xizmat o‘chganda Telegram xabarlar kelmaydi va yuborilmaydi
- ⚠️ **Cold start: 30-60 seconds**
- ✅ 750 hours/month free
- ✅ Automatic HTTPS
- ✅ Automatic deploys from Git

## Keep Alive (majburiy – xabarlar ishlashi uchun)

Render free tier ~15 daqiqa (ba’zan tezroq) faoliyat bo‘lmasa xizmatni o‘chiradi. **Telegram xabarlar ishlashi uchun** xizmatni doim "tirik" saqlash kerak.

### UptimeRobot (tavsiya etiladi, bepul)

1. https://uptimerobot.com ga kiring, hisob oching.
2. **Add New Monitor**:
   - Monitor Type: **HTTP(s)**
   - Friendly Name: `EduCRM Telegram Service`
   - URL: `https://educrm-vomi.onrender.com/health` (o‘zingizning Render URL)
   - Monitoring Interval: **5 minutes**
3. **Create Monitor** – har 5 daqiqada `/health` chaqiriladi, Render xizmatni o‘chirmaydi.

### Yoki: asosiy ilova cron orqali

Railway’dagi asosiy ilovada `TELEGRAM_SERVICE_URL` o‘rnatilgan bo‘lsa, tashqi cron (masalan cron-job.org) quyidagini har 5–10 daqiqada chaqirishi kerak:

```
GET https://YOUR-RAILWAY-APP.up.railway.app/api/cron/keep-alive
```

Bu endpoint telegram-service `/health` ni o‘zi chaqiradi.

## Local Development

```bash
cd telegram-service
npm install
cp .env.example .env
# Edit .env with your credentials
npm run dev
```

## Monitoring

Check logs in Render dashboard:
- Dashboard → Your Service → Logs
