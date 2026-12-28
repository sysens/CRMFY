# Contributing to CRMFY

## Development process

1. `main` dan branch oching; `main` ga to'g'ridan-to'g'ri push qilmang — faqat Pull Request orqali.
2. Kod o'zgarsa test qo'shing yoki yangilang (`bun run test`).
3. API o'zgarsa `docs/API.md` / `docs/openapi.yaml` ni yangilang.
4. Schema o'zgarishi faqat Prisma migration orqali (`prisma/MIGRATE_README.md`); `prisma db push` ishlatilmaydi.
5. Yangi env o'zgaruvchi qo'shsangiz — `.env.example` (izoh + required/optional) va kerak bo'lsa
   `scripts/validate-runtime-env.ts` ni yangilang.
6. PR'da CI yashil bo'lishi kerak: secret scan (gitleaks), type-check, lint, tests (coverage gate), build,
   fresh-DB migration gate.

## Secrets

- Hech qachon secret, token, parol, DB URL yoki shaxsiy ma'lumot (pasport, ariza formalari va h.k.)
  commit qilmang. Hujjatlarda faqat placeholder ishlating (`<password>`, `your_api_key`).
- Test fixture'lari `docs/fixtures/` da bo'lsin va shaxsiy ma'lumotsiz bo'lsin.
- Tasodifan commit qilingan secret darhol **rotate** qilinadi (faqat o'chirish yetarli emas — git tarixida qoladi).

## Bug reports

Yaxshi bug report'da: qisqa tavsif, qadamba-qadam takrorlash, kutilgan va haqiqiy natija,
loglar (secretlarsiz) va muhit (browser, workspace modullari).

## License

Private — All rights reserved. Bu repository'ga qo'shilgan hissalar loyiha egasining mulki hisoblanadi.
