# IP orqali HTTPS (self-signed) — login xavfsizlik tekshiruvi uchun

Domen ishlamaguncha IP da ham HTTPS kerak bo'lsa (login "Xavfsizlik tekshiruvi muvaffaqiyatsiz" bermasligi uchun), IP uchun **o'zingiz imzolangan** sertifikat yarating. Brauzer bir marta "Xavfsiz emas" deydi — "Davom etish" (yoki "Advanced" → "Proceed to 185.157.46.149") bosasangiz HTTPS ishlaydi.

## 1. Self-signed sertifikat (IP SAN bilan)

```bash
sudo openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout /etc/ssl/private/educrm-ip.key \
  -out /etc/ssl/certs/educrm-ip.crt \
  -subj "/CN=185.157.46.149" \
  -addext "subjectAltName=IP:185.157.46.149"
```

## 2. Apache'da 443 VirtualHost qo'shish

```bash
sudo nano /etc/apache2/sites-available/educrm.conf
```

Mavjud `<VirtualHost *:80>` blokidan **keyin** (fayl oxirida) quyidagini qo'shing:

```apache
<VirtualHost *:443>
    ServerName crmfy.uz
    ServerAlias www.crmfy.uz 185.157.46.149
    SSLEngine on
    SSLCertificateFile /etc/ssl/certs/educrm-ip.crt
    SSLCertificateKeyFile /etc/ssl/private/educrm-ip.key
    ProxyPreserveHost On
    ProxyPass / http://127.0.0.1:3000/
    ProxyPassReverse / http://127.0.0.1:3000/
    RequestHeader set X-Forwarded-Proto "https"
    RequestHeader set X-Forwarded-For "%{REMOTE_ADDR}s"
    RequestHeader set Host "%{HTTP_HOST}s"
</VirtualHost>
```

Saqlang (Ctrl+O, Enter, Ctrl+X).

## 3. Apache'ni qayta yuklash

```bash
sudo apache2ctl configtest
sudo systemctl reload apache2
```

## 4. Brauzerda tekshirish

- `https://185.157.46.149/login` oching.
- Xavfsizlik ogohlantirishi chiqsa: **Advanced** (yoki **Qo'shimcha**) → **Proceed to 185.157.46.149 (unsafe)**.
- Shundan keyin login ishlashi kerak.

Domen (crmfy.uz) ishlagach, Certbot bilan haqiqiy sertifikat olasiz va bu self-signed'ni almashtirishingiz mumkin.

---

## Login "Tizimda xatolik yuz berdi" qaytarsa

Bu xabar serverda biror exception tushganida chiqadi (masalan Redis yoki DB ulanishi). **Asl sababni server logida ko‘ring:**

```bash
pm2 logs educrm --lines 50
```

Login qilishni urinib, keyin loglarni qayta tekshiring. `Login error:` dan keyin chiqadigan matn — haqiqiy xato (masalan "Redis configuration missing", "connect ECONNREFUSED 127.0.0.1:6379", yoki Prisma xabari).

**Tekshiring:**
1. **REDIS_URL** — serverdagi `.env` da `REDIS_URL=redis://:PAROL@127.0.0.1:6379` (Redis parolingiz) borligi va Redis ishlayotgani: `redis-cli -a PAROL ping` → `PONG`.
2. **DATABASE_URL** — Neon (yoki boshqa DB) haqiqiy va serverdan ulanishi mumkin.
3. Keyin `pm2 restart educrm` va qayta login urinib ko‘ring.
