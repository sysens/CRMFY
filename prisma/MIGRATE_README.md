# Prisma migrate – canonical oqim

Bu loyihada yagona canonical schema yo'li:

```bash
--schema=prisma/schema
```

Shunga mos ravishda Prisma migrationlar faqat shu yerda saqlanadi:

```text
prisma/schema/migrations
```

Legacy tarixiy migratsiyalar alohida saqlanadi:

```text
.archive/prisma-migration-archive
```

Kundalik ishda Prisma faqat `prisma/schema/migrations` daraxtidan foydalanadi.

## Asosiy qoida

- Schema o'zgarishi faqat Prisma migration orqali qilinadi
- Bootstrap/seed scriptlar faqat row yaratadi
- `create-admin` schema tuzatmaydi va `ALTER TABLE` bajarmaydi

## To'g'ri ish tartibi

### Lokal yoki production muhit

1. Migrationlarni qo'llang:

```bash
bun run migrate:deploy
```

2. Kerak bo'lsa admin yarating:

```bash
bun run create-admin
```

### E2E yoki disposable test DB

1. Avval schema tayyor bo'lishi kerak
2. Keyin `ensureAdminFixture()` yoki `bun run create-admin`

E2E bootstrap schema yaratmasligi kerak. Agar schema tayyor bo'lmasa test fail qilishi kerak.

## `create-admin` haqida

`create-admin` hozirgi holatda faqat quyidagilarni seed qiladi:

- `user`
- `workspace`
- `workspaceMember`
- default `pipeline`
- default `stage`

Agar schema tayyor bo'lmasa u quyidagi aniq xato bilan to'xtaydi:

```text
Database schema is not ready for admin bootstrap. Run bun run migrate:deploy before bun run create-admin.
```

Bu intentional. Bootstrap migration tizimini chetlab o'tmasligi kerak.

## Recovery scriptlar

Quyidagi scriptlar oddiy bootstrap oqimining qismi emas:

- `bun run apply-message-status-read`
- `bun run fix-prisma-migration-checksums`

Ular incident/recovery uchun. Oddiy development yoki production deploy oqimida ishlatilmaydi.

## Drift haqida

Agar drift ko'rsangiz:

1. Avval canonical schema yo'lini ishlatayotganingizni tekshiring:

```bash
bunx prisma migrate status --schema=prisma/schema
```

2. Migrationlarni deploy qiling:

```bash
bun run migrate:deploy
```

3. Shundan keyin ham drift bo'lsa, bu bootstrap bilan emas, tarixiy schema yoki qo'lda qilingan DDL bilan bog'liq bo'ladi.

## Tavsiya etilgan buyruqlar

```bash
bun run prisma:generate
bun run migrate:deploy
bun run create-admin
```
