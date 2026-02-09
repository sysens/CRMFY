# EduCRM — VDS serverga ko‘chirish roadmap

**Server:** 185.157.46.149  
**Loyiha:** https://github.com/1sfandyor/EduCRM.git  
**Domen:** crmfy.uz  
**Veb-server:** Apache  
**Paket boshqaruv:** bun, bunx  

---

## Bosqich 1: Server tayyorgarlik

```bash
sudo apt update && sudo apt upgrade -y
```

```bash
curl -fsSL https://bun.sh/install | bash
source ~/.bashrc
bun -v
```

```bash
sudo apt install -y git build-essential
```

---

## Bosqich 2: Redis o‘rnatish

```bash
sudo apt install -y redis-server
sudo systemctl start redis-server
sudo systemctl enable redis-server
```

```bash
sudo nano /etc/redis/redis.conf
```

Qidiring: `# maxmemory`. Quyidagini qo‘shing:
```conf
maxmemory 512mb
maxmemory-policy allkeys-lru
```

Parol yaratish (terminalda):
```bash
openssl rand -hex 24
```
Chiqqan qatorni nusxalang. `redis.conf` da qo‘shing:
```conf
requirepass 3e32afe8c439c3848f69eab6e5f66402d1e43ab06268df83
```
(3e32afe8c439c3848f69eab6e5f66402d1e43ab06268df83 o‘rniga `openssl rand -hex 24` natijasini yozing.) Saqlang.

```bash
sudo systemctl restart redis-server
redis-cli -a 3e32afe8c439c3848f69eab6e5f66402d1e43ab06268df83 ping
```
Javob: `PONG`. Parolni keyingi bosqichlar uchun saqlab qo‘ying.

---

## Bosqich 3: Firewall (ufw)

```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 6379/tcp
sudo ufw enable
sudo ufw status
```

---

## Bosqich 4: Loyiha kodini serverga olish

```bash
sudo mkdir -p /var/www
sudo chown $USER:$USER /var/www
cd /var/www
git clone https://github.com/1sfandyor/EduCRM.git
cd EduCRM
git checkout main
```

---

## Bosqich 5: .env sozlash

```bash
cd /var/www/EduCRM
cp .env.example .env
```

SESSION_SECRET generatsiya:
```bash
openssl rand -hex 32
```
Chiqqan qatorni nusxalang.

```bash
nano .env
```

Quyidagilarni to‘ldiring. Boshqa qatorlarni o‘chirmang, faqat qiymatlarni almashtiring:
- `DATABASE_URL` — Neon connection string (Neon dashboard’dan).
- `REDIS_URL` — `redis://:3e32afe8c439c3848f69eab6e5f66402d1e43ab06268df83@127.0.0.1:6379` (Bosqich 2 da yozilgan parol).
- `REDIS_URL` — bo‘sh qoldiring yoki o‘chiring.
- `REDIS_URL` — bo‘sh qoldiring yoki o‘chiring.
- `SESSION_SECRET` — `openssl rand -hex 32` dan chiqqan qator.
- `APP_URL` — `https://crmfy.uz`
- `NODE_ENV` — `production`
- `TELEGRAM_REDIS_PREFIX` — `telegram:`

Saqlang (Ctrl+O, Enter, Ctrl+X).

---

## Bosqich 6: Dependency, Prisma, build

```bash
cd /var/www/EduCRM
bun install
```

```bash
bunx prisma generate --schema=prisma/schema
bunx prisma migrate deploy --schema=prisma/schema
```

```bash
bun run build
```

---

## Bosqich 7: PM2 bilan ishga tushirish

```bash
bun add -g pm2
```

```bash
cd /var/www/EduCRM
pm2 start "bun run start" --name educrm
```

```bash
pm2 save
pm2 startup
```
**Nima qilish kerak:** Ba’zan PM2 ekranda quyidagiga o‘xshash buyruq chiqaradi: `sudo env PATH=/root/.bun/bin:... systemctl enable pm2-root`. Bu buyruqni **to‘liq nusxalab** (Ctrl+C) terminalda **qayta ishga tushiring** (Ctrl+V, Enter). Maqsad — server qayta yonganida PM2 avtomatik ishga tushishi uchun systemd’ga ro‘yxatdan o‘tkazish. Agar PM2 o‘zi «Executing: systemctl enable pm2-root» deb yozib, «successfully executed» chiqarsa, qo‘shimcha buyruq bajarish shart emas; keyin faqat `pm2 save` qiling.

```bash
pm2 status
curl -I http://127.0.0.1:3000
```

---

## Bosqich 8: DNS (crmfy.uz)

Domen registrar panelida (crmfy.uz qayerda ro‘yxatdan o‘tgan bo‘lsa) DNS bo‘limiga kiring.

**A record** qo‘shing:
- Name: `@`
- Type: A
- Value: `185.157.46.149`
- TTL: 3600

**A record** (www uchun):
- Name: `www`
- Type: A
- Value: `185.157.46.149`
- TTL: 3600

Saqlang. Tarqalish 5–30 daqiqa kutish kerak.

---

## Bosqich 9: Apache o‘rnatish va reverse proxy

```bash
sudo apt install -y apache2
sudo a2enmod proxy proxy_http headers rewrite ssl
```

Global ServerName (AH00558 ogohlantirishini yo‘qotish uchun):
```bash
echo 'ServerName crmfy.uz' | sudo tee /etc/apache2/conf-available/servername.conf
sudo a2enconf servername
sudo systemctl restart apache2
```

```bash
sudo nano /etc/apache2/sites-available/educrm.conf
```

Quyidagini yozing (IP — domen ishlamaguncha test uchun):
```apache
<VirtualHost *:80>
    ServerName crmfy.uz
    ServerAlias www.crmfy.uz 185.157.46.149
    ProxyPreserveHost On
    ProxyPass / http://127.0.0.1:3000/
    ProxyPassReverse / http://127.0.0.1:3000/
    RequestHeader set X-Forwarded-Proto "http"
    RequestHeader set X-Forwarded-For "%{REMOTE_ADDR}s"
    RequestHeader set Host "%{HTTP_HOST}s"
</VirtualHost>
```
Saqlang.

```bash
sudo a2ensite educrm.conf
sudo apache2ctl configtest
sudo systemctl reload apache2
```

**IP orqali kirganda "It works!" chiqsa:** `ServerAlias` qatorida IP (185.157.46.149) ham bo‘lishi kerak (yuqoridagi kabi). O‘zgartirib saqlang, keyin `sudo systemctl reload apache2`. Shundan keyin http://185.157.46.149 ilovangizga yo‘naltiradi.

---

## Bosqich 10: HTTPS (Let’s Encrypt)

```bash
sudo apt install -y certbot python3-certbot-apache
sudo certbot --apache -d crmfy.uz -d www.crmfy.uz
```

Email kiriting va shartnomani qabul qiling. Certbot Apache’ni HTTPS ga sozlaydi.

---

## Bosqich 11: APP_URL va PM2 restart

```bash
cd /var/www/EduCRM
nano .env
```
`APP_URL` qatorini tekshiring: `APP_URL=https://crmfy.uz` bo‘lishi kerak. Saqlang.

```bash
pm2 restart educrm
```

---

## Bosqich 12: Render (telegram-service) — Redis

Render Dashboard → telegram-service → Environment.

`REDIS_URL` qo‘shing yoki o‘zgartiring:
```
redis://:3e32afe8c439c3848f69eab6e5f66402d1e43ab06268df83@crmfy.uz:6379
```
(3e32afe8c439c3848f69eab6e5f66402d1e43ab06268df83 — Bosqich 2 da yozilgan Redis parol.) Saqlang va servisni redeploy qiling.

---

## Tekshirish

- Redis: `redis-cli -a 3e32afe8c439c3848f69eab6e5f66402d1e43ab06268df83 ping` → PONG
- DB: `cd /var/www/EduCRM && bunx prisma migrate status --schema=prisma/schema`
- Ilova: `curl -I http://127.0.0.1:3000` va `curl -I https://crmfy.uz`
- Render: Telegram’dan xabar yuborib CRM Inbox’da ko‘rinishini tekshiring


