# EduCRM — serverga ko‘chirish roadmap (qadamma-qadam)

Bu roadmap run.claw.cloud (yoki Alibaba Cloud ECS) kabi Ubuntu serverda loyihani 24/7 ishga tushirish uchun.

---

## Bosqich 1: Server tayyorgarlik

### 1.1 Tizim yangilash
```bash
sudo apt update && sudo apt upgrade -y
```

### 1.2 Node.js (LTS) o‘rnatish
```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node -v   # v20.x
npm -v
```

**Yoki Bun** (loyihada `bun` ishlatilsa):
```bash
curl -fsSL https://bun.sh/install | bash
source ~/.bashrc
bun -v
```

### 1.3 Git o‘rnatish
```bash
sudo apt install -y git
git --version
```

### 1.4 Build uchun kerakli paketlar
```bash
sudo apt install -y build-essential
```

---

## Bosqich 2: PostgreSQL va Redis

**Variant A — serverda o‘rnatish (bitta serverda hammasi):**

```bash
# PostgreSQL
sudo apt install -y postgresql postgresql-contrib
sudo systemctl start postgresql
sudo systemctl enable postgresql

# DB va foydalanuvchi yaratish
sudo -u postgres psql -c "CREATE USER educrm WITH PASSWORD 'sizning_parolingiz';"
sudo -u postgres psql -c "CREATE DATABASE educrm OWNER educrm;"

# Redis
sudo apt install -y redis-server
sudo systemctl start redis-server
sudo systemctl enable redis-server
```

`DATABASE_URL` keyin quyidagicha bo‘ladi:
```text
postgresql://educrm:sizning_parolingiz@localhost:5432/educrm
```
`REDIS_URL`:
```text
redis://localhost:6379
```

**Variant B — cloud (Neon + Redis)**  
Agar Neon va Redis dan foydalanayotgan bo‘lsangiz, faqat serverda `.env` da shu URL larni qo‘yasiz; PostgreSQL va Redis ni serverda o‘rnatish shart emas.

---

## Bosqich 3: Loyiha kodini serverga olish

### 3.1 Reponi clone qilish
```bash
cd ~
git clone https://github.com/YOUR_USERNAME/EduCRM.git
# yoki SSH: git clone git@github.com:YOUR_USERNAME/EduCRM.git
cd EduCRM
```

### 3.2 Branch va commit tekshirish
```bash
git branch
git log -1 --oneline
```

---

## Bosqich 4: Environment (.env) sozlash

### 4.1 .env yaratish
```bash
cp .env.example .env
nano .env   # yoki vim .env
```

### 4.2 Majburiy o‘zgaruvchilarni to‘ldirish
- `DATABASE_URL` — PostgreSQL ulanish (Bosqich 2 da yozilgan yoki Neon URL)
- `REDIS_URL` — Redis (lokaldagi yoki Redis)
- `REDIS_URL` va `REDIS_URL` (agar Redis ishlatilsa)
- `SESSION_SECRET` — `openssl rand -hex 32` orqali yaratish
- `APP_URL` — masalan `https://yourdomain.com` yoki `http://SERVER_IP:3000`
- `NODE_ENV=production`
- Telegram kerak bo‘lsa: `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, `TELEGRAM_ENCRYPTION_KEY`, `TELEGRAM_REDIS_PREFIX`, `TELEGRAM_SERVICE_API_KEY`
- R2/S3 kerak bo‘lsa: R2_* yoki S3 o‘zgaruvchilari

### 4.3 telegram-service uchun .env
```bash
cp telegram-service/.env.example telegram-service/.env
nano telegram-service/.env
```
Bu yerdagi `DATABASE_URL` va `REDIS_URL` asosiy loyiha bilan bir xil bo‘lishi kerak. `TELEGRAM_REDIS_PREFIX` production da bir xil (masalan `telegram:`).

---

## Bosqich 5: Dependency va build

### 5.1 Paketlar o‘rnatish
```bash
cd ~/EduCRM
npm install
# yoki: bun install
```

### 5.2 Prisma generate va migratsiya
```bash
npx prisma generate --schema=prisma/schema
npx prisma migrate deploy --schema=prisma/schema
```
Agar DB bo‘sh yangi bo‘lsa, kerakli jadvallar shu orqali yaratiladi.

### 5.3 Next.js build
```bash
npm run build
# yoki: bun run build
```

### 5.4 (Ixtiyoriy) Admin va default pipeline
```bash
bun run create-admin       # agar skript bor bo‘lsa
bun run create-default-pipeline
```

---

## Bosqich 6: PM2 bilan 24/7 ishga tushirish

### 6.1 PM2 o‘rnatish
```bash
sudo npm install -g pm2
```

### 6.2 Asosiy ilova (Next.js)
```bash
cd ~/EduCRM
pm2 start npm --name "educrm" -- start
# yoki: pm2 start "bun run start" --name educrm
```

### 6.3 telegram-service
```bash
cd ~/EduCRM/telegram-service
npm install   # yoki bun install
npm run build # TypeScript → dist/server.js
pm2 start npm --name "telegram-service" -- run start
```

### 6.4 Workers (ixtiyoriy)
```bash
cd ~/EduCRM
pm2 start "bun run worker" --name educrm-worker
# package.json da: "worker": "bun run workers/worker.ts"
# whatsapp kerak bo‘lsa alohida script bo‘yicha pm2 start qiling
```

### 6.5 Server qayta yonganida avtostart
```bash
pm2 save
pm2 startup
# Chiqgan buyruqni (sudo env ...) nusxalab bajarish kerak
```

### 6.6 Holatni tekshirish
```bash
pm2 status
pm2 logs educrm --lines 50
```

---

## Bosqich 7: Nginx (reverse proxy) — ixtiyoriy

Domain yoki 80/443 port orqali kirish uchun:

### 7.1 Nginx o‘rnatish
```bash
sudo apt install -y nginx
```

### 7.2 Site konfiguratsiyasi
```bash
sudo nano /etc/nginx/sites-available/educrm
```

**HTTP (80) uchun misol:**
```nginx
server {
    listen 80;
    server_name yourdomain.com;  # yoki server IP
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/educrm /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

### 7.3 SSL (HTTPS) — Certbot
```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d yourdomain.com
```

---

## Bosqich 8: Tekshirish va monitoring

### 8.1 Ilova ishlayaptimi
```bash
curl -I http://localhost:3000
# yoki domain: curl -I https://yourdomain.com
```

### 8.2 PM2 monitoring
```bash
pm2 monit
pm2 logs
```

### 8.3 Xotira va disk
```bash
free -h
df -h
```

---

## Qisqa buyruqlar ro‘yxati (eslatma)

| Qadam | Buyruq / harakat |
|-------|-------------------|
| 1 | `sudo apt update && sudo apt upgrade -y` |
| 2 | Node 20 yoki Bun o‘rnatish |
| 3 | PostgreSQL + Redis (yoki Neon + Redis) |
| 4 | `git clone ... && cd EduCRM` |
| 5 | `cp .env.example .env` va to‘ldirish |
| 6 | `npm install && npx prisma generate && npx prisma migrate deploy && npm run build` |
| 7 | `pm2 start npm --name educrm -- start` |
| 8 | telegram-service va workers uchun `pm2 start ...` |
| 9 | `pm2 save && pm2 startup` |
| 10 | Nginx + SSL (ixtiyoriy) |

---

## Muammolarda tekshirish

- **Build xatosi:** `npm run build` chiqishini o‘qib, yetishmayotgan env yoki dependency ni to‘ldiring.
- **DB ulanish:** `DATABASE_URL` to‘g‘riligini `npx prisma db pull` yoki `npx prisma migrate status` bilan tekshiring.
- **Redis:** `redis-cli ping` → `PONG` bo‘lishi kerak.
- **Port band:** `sudo lsof -i :3000` — 3000 portda nima ishlayotganini ko‘rsatadi.
- **PM2 log:** `pm2 logs educrm` — xatolarni ko‘rish uchun.

Ushbu roadmap bo‘yicha ketilsa, loyiha serverda 24/7 ishlaydi.


