# Prisma migrate – schema papkasi bilan

`--schema=prisma/schema` ishlatilganda Prisma migrationlarni **prisma/schema/migrations** dan qidiradi. Shuning uchun migrationlar shu yerda bo‘lishi kerak.

## Reset + create-admin dan keyin "Drift" chiqsa

Agar `prisma migrate reset` qildingiz, keyin `bun run create-admin` ishlatdingiz va shundan keyin `prisma migrate dev` "Drift detected" deb chiqsa — sabab: **create-admin** bazaga migration fayllarida yo‘q ustunlarni qo‘shadi (User.isAdmin, Workspace.expiresAt, Stage.stageType va h.k.), shuning uchun Prisma buni drift deb ko‘rsatadi.

**Yechim:** Ushbu o‘zgarishlar yangi migration sifatida qayd qilingan (`20260129120001_sync_drift_columns`). Uni "qo‘llangan" deb belgilang (SQL allaqachon create-admin orqali qo‘llangan):

```bash
bunx prisma migrate resolve --applied 20260129120001_sync_drift_columns --schema=prisma/schema
```

Shundan keyin `bunx prisma migrate dev --schema=prisma/schema` drift ko‘rsatmasligi kerak.

---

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

**Eslatma:** `resolve --applied 20260129120000_add_message_status_read` va `prisma generate` to‘g‘ri — message_status_read migrationi applied. Lekin `migrate dev` xatosi **eski ikki** migration (20251213145222, 20251213195043) va drift dan keladi. **"Modified after applied"** ni reset qilmasdan quyidagi skript bilan tuzatish mumkin; **drift** bo‘lsa, migrate dev baribir reset talab qilishi mumkin.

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

## Reset qilmasdan tuzatish (ma’lumot saqlanadi)

1. **"Modified after applied"** ni tuzatish — bazadagi checksumlarni hozirgi migration fayllariga moslashtirish:

```bash
bun run fix-prisma-migration-checksums
```

Bu skript `_prisma_migrations` jadvalidagi ikkita migration (20251213145222, 20251213195043) uchun checksumlarni hozirgi `migration.sql` fayllaridan hisoblab yangilaydi.

2. Keyin:

```bash
bunx prisma migrate dev --schema=prisma/schema
```

Agar **faqat** "modified after applied" bo‘lsa, bu qadamdan keyin `migrate dev` ishlashi kerak. Agar **drift** ham bo‘lsa, Prisma baribir "We need to reset" deb chiqishi mumkin — bunday holatda reset qilmasdan `prisma migrate dev` ni ishlatib bo‘lmaydi; yangi o‘zgarishlar uchun SQL ni qo‘lda/skript bilan bajaring va `prisma migrate resolve --applied <nom>` + `prisma generate` ishlating.

---

## "Modified after applied" ni qanday tuzatish mumkin?

Eski migration fayllari o‘zgartirilgan bo‘lsa:

- **Reset islamasa:** Avval `bun run fix-prisma-migration-checksums` ishlating (yuqorida). Keyin `prisma migrate dev`. Drift bo‘lsa, migrate dev baribir reset talab qilishi mumkin; yangi o‘zgarishlar uchun SQL ni qo‘lda bajaring va `prisma migrate resolve --applied <migration_nomi> --schema=prisma/schema` + `prisma generate`.

- **Reset mumkin bo‘lsa (dev, ma’lumot kerak emas):** `bunx prisma migrate reset --schema=prisma/schema` bajarın. Barcha migrationlar noldan qo‘llanadi, checksum va drift muammosi yo‘qoladi.
