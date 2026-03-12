# Project Audit - 2026-03-12

## Scope

Audit qilingan yo'nalishlar:

- repo tuzilmasi va konfiguratsiya
- auth / API / security qatlamlari
- test, CI va developer experience
- service / repository / Prisma usage drift

## Verification

Quyidagi tekshiruvlar bajarildi:

- `bun run lint` - passed, taxminan 135s
- `bun run type-check` - passed, taxminan 160s
- `bun run test` - passed, 77 test file / 661 test
- `bun run build` - local sandboxda `spawn EPERM` bilan yiqildi, shuning uchun production build to'liq tasdiqlanmadi
- `bun run test:coverage` - local sandboxda `spawn EPERM` bilan ishga tushmadi

## Top Findings

### Critical

1. `telegram-service/README.md` ichida real ko'rinadigan credentiallar ochiq saqlangan.
   - `telegram-service/README.md:28` da Neon connection string bor.
   - `telegram-service/README.md:32-33` da Telegram API ID va API hash bor.
   - Bu repo read access olgan har kimga credential disclosure beradi.
   - Tavsiya: credentiallarni darhol rotate qilish, README dan olib tashlash, faqat placeholder qoldirish.

### High

2. Coverage thresholdlar konfiguratsiyada bor, lekin CI ularni umuman enforce qilmaydi.
   - `vitest.config.ts:16-35` coverage thresholdlarni belgilaydi.
   - `.github/workflows/ci.yml:34-40` esa faqat `bun run test` ni ishlatadi, `bun run test:coverage` yo'q.
   - Natija: coverage pasaysa ham CI yashil qoladi.

3. API route qamrovi past va ayniqsa xavfli endpointlar testdan tashqarida qolgan.
   - Audit vaqtida `app/api` ostida 161 ta `route.ts`, lekin atigi 18 ta `route.test.ts` topildi.
   - Faqat 6 ta Playwright spec mavjud: `e2e/auth.spec.ts`, `e2e/contacts.spec.ts`, `e2e/dashboard.spec.ts`, `e2e/inbox.spec.ts`, `e2e/leads.spec.ts`, `e2e/university.spec.ts`.
   - Testsiz qolgan sezgir yo'nalishlarga misollar: `app/api/admin/webhooks/route.ts`, `app/api/media/proxy/route.ts`, `app/api/public/telegram/webhook/[secret]/route.ts`, `app/api/cron/process-queues/route.ts`.
   - Hozirgi 661 test soni yomon emas, lekin ular route surface va integration riskni to'liq yopmayapti.

4. Alohida `telegram-service` uchun deyarli quality gate yo'q.
   - `telegram-service/package.json:4-8` da `build`, `start`, `dev` bor, lekin `test` yo'q.
   - `.github/workflows/ci.yml:28-40` root `type-check/lint/test/build` ni yuritadi, lekin `telegram-service` build/test bosqichi yo'q.
   - Messaging platforma biznes uchun kritik bo'lsa, bu release risk.

### Medium

5. Arxitektura hujjati bilan amaldagi kod orasida sezilarli drift bor.
   - `README.md:79-84` service/repository pattern va wrapper-based API qatlamini tavsiya qiladi.
   - Audit vaqtida 109 ta `app/api/**/route.ts` faylda to'g'ridan-to'g'ri `prisma.` ishlatilishi aniqlandi.
   - Misollar:
     - `app/api/contacts/route.ts:23` da route to'g'ridan-to'g'ri `prisma` import qiladi.
     - `app/api/admin/webhooks/route.ts:3` va `app/api/admin/webhooks/route.ts:28-35` da ham route ichida to'g'ridan-to'g'ri DB access bor.
   - Natija: business rule, workspace scoping, validation va permission logic handlerlarda tarqalib ketgan.

6. Markazlashtirilgan auth/API wrapper mavjud, lekin route qatlamida keng joriy qilinmagan.
   - `lib/server/api-handler.ts:4-6` wrapper barcha route lar auth, authz, CSRF va rate limitingni markazlashtirishi kerakligini aytadi.
   - Audit vaqtida faqat 45 ta route fayl `withAuth/withPublic/withOptionalAuth` wrapperlaridan foydalangani ko'rindi.
   - Manual variantlarga misollar:
     - `app/api/contacts/route.ts:82-93`
     - `app/api/admin/webhooks/route.ts:6-10`
   - Bu security bug degani emas, lekin drift va regression ehtimolini oshiradi.

7. Type-check bu repo uchun toza read-only tekshiruv emas; u tracked faylni o'zgartirib yuboradi.
   - `package.json:18-20` da `type-check:web` ichida `next typegen` ishlatiladi.
   - Auditdan keyin `next-env.d.ts:4` ga `import "./.next/types/routes.d.ts";` satri qo'shildi.
   - `scripts/cleanup-next-generated-files.mjs:9-16` faqat `.next-e2e*` importlarini tozalaydi, `.next/types/routes.d.ts` ni emas.
   - Natija: verification buyruqlaridan keyin worktree dirty bo'lib qoladi, bu DX va automation uchun yomon.

8. Security header policy ikki joyda boshqariladi, bu drift riskini oshiradi.
   - `next.config.ts:51-72` global headerlarni set qiladi.
   - `proxy.ts:170-193` yana shu qatlamning bir qismini middleware ichida set qiladi.
   - Amalda bu duplicate policy surface: XFO, XCTO, Referrer-Policy, X-XSS-Protection va CORS qoidalari.
   - Tavsiya: bir canonical layer qoldirib, qolganini olib tashlash.

### Low

9. Feedback loop og'ir.
   - Audit davomida `lint` ~135s, `type-check` ~160s, `test` ~85s bo'ldi.
   - `.github/workflows/ci.yml:14-40` verify job ichida shu uchalasi ustiga `build` ham bor.
   - CI limitiga sig'adi, lekin lokal iteratsiya va PR cycle sekinlashadi.

10. Repo workspace artefaktlarga juda to'lib ketadi.
   - Audit vaqtida `.next`, `.next-e2e`, `playwright-report`, `test-results`, `.tmp-*.log`, `.codex-lint.log`, `codex-dev.log` va boshqa runtime artefaktlar mavjud edi.
   - `gitignore` ularni asosan yashiradi, lekin kundalik debugging va signal/noise nisbatini yomonlashtiradi.

## Priority Order

1. README dagi secretlarni rotate qilish va tarixdan tozalash.
2. CI ga coverage enforcement qo'shish.
3. `telegram-service` uchun hech bo'lmaganda build + smoke test gate qo'shish.
4. API route larni wrapper + service layer ga bosqichma-bosqich ko'chirish.
5. `type-check` ni worktree-mutating qilmaydigan holatga keltirish.

## Bottom Line

Loyiha butunlay tartibsiz emas: lint, type-check va unit suite yashil, Prisma migration discipline ham ancha ongli ko'rinadi. Asosiy muammo ishlamayotgan koddan ko'ra ko'proq quyidagilarda:

- secret hygiene
- test/coverage blind spot
- arxitektura drift
- verifier buyruqlarining developer experience ni buzishi

Shu to'rtta masala hal qilinsa, loyiha ancha xavfsiz va boshqariladigan holatga keladi.
