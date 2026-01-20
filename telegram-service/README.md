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

- ⚠️ **Spins down after 15 minutes of inactivity**
- ⚠️ **Cold start: 30-60 seconds**
- ✅ 750 hours/month free
- ✅ Automatic HTTPS
- ✅ Automatic deploys from Git

## Keep Alive (Optional)

To prevent spin down, add cron job in main app:

```typescript
// Vercel cron: every 10 minutes
fetch('https://your-service.onrender.com/health')
```

Or use external service like UptimeRobot (free).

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
