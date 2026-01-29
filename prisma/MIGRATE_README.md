# Prisma migrate – schema papkasi bilan

`--schema=prisma/schema` ishlatilganda Prisma migrationlarni **prisma/schema/migrations** dan qidiradi. Shuning uchun migrationlar shu yerda bo‘lishi kerak.

## `prisma migrate dev` ishlashi uchun

Hozir "modified after applied" va "Drift" tufayli `prisma migrate dev` ishlamayapti. Ikki yo‘l:

| Ma’lumot saqlanadimi? | Buyruq |
|------------------------|--------|
| **Yo‘q** (dev, barcha ma’lumot o‘chashi mumkin) | `bunx prisma migrate reset --schema=prisma/schema` — barcha jadvallar qayta yaratiladi, keyin `prisma migrate dev` normal ishlaydi. |
| **Ha** (production yoki ma’lumot kerak) | Reset ishlatmaslik. Yangi o‘zgarishlar uchun SQL ni qo‘lda/skript bilan bajaring, keyin `prisma migrate resolve --applied <migration_nomi> --schema=prisma/schema` va `prisma generate`. `prisma migrate dev` ni ishlatib bo‘lmaydi. |

## Nima uchun scriptdan keyin ham "modified after applied" va "Drift" chiqadi?

`apply-message-status-read` skripti **faqat** yangi migration (`20260129120000_add_message_status_read`) bilan ishlaydi:
- DB da `MessageStatus` ga `read` qo‘shadi
- Shu migrationni "applied" deb belgilaydi
- Prisma client ni yangilaydi

Xato esa **eski** ikki migrationdan keladi:

1. **"The migration … was modified after it was applied"**  
   `20251213145222_add_webhook_log_sse_sentry` va `20251213195043_add_telegram_session` biror paytda DB ga qo‘llangan. Keyin ularning `migration.sql` fayllari o‘zgartirilgan (branch merge, qo‘lda tahrir va h.k.). Prisma har bir migration uchun checksum saqlaydi; fayl o‘zgargach checksum mos kelmaydi va Prisma "modified after applied" deb xabar beradi. Skript bu ikki migrationni tekshirmaydi.

2. **"Drift detected"**  
   Bazadagi jadval/enumlar va migration fayllaridan "kutilayotgan" schema bir-biriga to‘g‘ri kelmaydi (bazada ko‘p jadval/qatorlar bor, migrationlar esa boshqa holatni ko‘rsatadi). Bu drift ni ham skript tuzatmaydi.

**Xulosa:** Skriptdan keyin `prisma migrate dev` ishlatganda xato qaytishi normal, chunki eski migrationlar "o‘zgartirilgan" va umumiy drift bor. Ma’lumotni saqlab qolish uchun quyidagi "Drift xabari chiqsa" bo‘limidagi 2-variantdan foydalaning; faqat yangi o‘zgarishlar (masalan, `read`) uchun skript yetarli.

## Drift xabari chiqsa

Agar `prisma migrate dev --schema=prisma/schema` da **"Drift detected"** chiqsa:

### 1-variant: Migrate dev ni qayta ishlatish

Migrationlar endi `prisma/schema/migrations` da. Avvalo qayta urinib ko‘ring:

```bash
bunx prisma migrate dev --schema=prisma/schema
```

Agar faqat yangi migration (20260129120000_add_message_status_read) qo‘llanadigan bo‘lsa, Prisma uni DB ga qo‘llaydi.

### 2-variant: Reset **qilmaslik** (ma’lumot saqlanadi)

**`prisma migrate reset` ishlatmasangiz** – barcha ma’lumot o‘chadi.

Agar drift baribir chiqsa va reset xohlamasangiz:

1. Yangi migration SQL ni qo‘lda ishlating (faqat MessageStatus ga `read` qo‘shish uchun):

```sql
ALTER TYPE "MessageStatus" ADD VALUE 'read';
```

(Neon dashboard yoki `psql` / `bunx prisma db execute --stdin` orqali.)

2. Keyin migrationni "qo‘llangan" deb belgilang:

```bash
bunx prisma migrate resolve --applied 20260129120000_add_message_status_read --schema=prisma/schema
```

3. Prisma client ni yangilang:

```bash
bun run prisma:generate
```

### 3-variant: Reset (faqat development, ma’lumot yo‘qoladi)

Agar bu development DB va ma’lumotni saqlab qolish shart emas bo‘lsa:

```bash
bunx prisma migrate reset --schema=prisma/schema
```

Barcha jadvallar qayta yaratiladi, barcha ma’lumot o‘chadi.

---

## "Modified after applied" ni qanday tuzatish mumkin?

Eski migration fayllari o‘zgartirilgan bo‘lsa, ikkita amaliy yo‘l bor:

- **Reset islamasa:** `prisma migrate dev` ni yangi migrationlar uchun ishlatib bo‘lmaydi. Har safar yangi o‘zgarish kerak bo‘lsa, migration SQL ni qo‘lda bajaring (yoki skript yozing), keyin `prisma migrate resolve --applied <migration_name> --schema=prisma/schema` va `prisma generate` bajarın. `apply-message-status-read` skripti shu usulning namunasidir.

- **Reset mumkin bo‘lsa (dev, ma’lumot kerak emas):** `bunx prisma migrate reset --schema=prisma/schema` bajarın. Barcha migrationlar noldan qo‘llanadi, checksum va drift muammosi yo‘qoladi.
