# Loyiha auditi va tuzatishlar — 2026-10-02

## Qamrov va usul

- 34 ta sahifa (`page.tsx`), 228 ta API route, ~220 ming qator TypeScript (app, components, lib,
  telegram-service, workers, scripts), 9 ta Prisma sxema fayli va 60+ migratsiya.
- 8 yo'nalish bo'yicha parallel statik audit (xavfsizlik, CRM yadrosi, dashboard/vazifalar,
  inbox/messaging, sozlamalar/avtomatlashtirish, DevOps, ma'lumotlar bazasi, universallashtirish),
  so'ng 7 ta parallel tuzatish oqimi (har biri o'z fayl hududida).
- Tekshiruv: maqsadli unit testlar (vitest), lokal vaqtinchalik PostgreSQL 18 klasterida barcha
  migratsiyalarni toza bazaga qo'llash va `prisma migrate diff`. **Lint, type-check, build va e2e
  ishga tushirilmadi** (loyiha qoidasi) — ularni deploydan oldin ishga tushirish shart.
- Oldingi audit: [`project-analysis-2026-03-12.md`](./project-analysis-2026-03-12.md). Undagi
  topilmalarning aksariyati tuzatilgan edi; qolganlari quyida yopildi.

## ⚠️ Inson tomonidan zudlik bilan bajarilishi kerak

Git tarixida quyidagi sirlar va shaxsiy ma'lumotlar bor. Fayllar indeksdan olib tashlandi, lekin
**tarixda qoladi** — rotatsiya va tarixni tozalash (`git filter-repo` + force push) kerak:

| Nima | Qayerda edi | Harakat |
|---|---|---|
| Production Postgres paroli (10.88.0.1, pooler) | `.claude/settings.local.json` | Parolni almashtiring |
| Neon DB URL (parol bilan), Telegram API_ID/API_HASH | `telegram-service/README.md` | Rotatsiya |
| Telegram bot tokeni + server IP | `checker.py` | BotFather'da tokenni revoke qiling |
| 5 ta WhatsApp sessiyasi (`creds.json`, pre-key'lar) | `.whatsapp-sessions/**` (3286 fayl) | Telefonlarda "Linked devices" dan chiqaring |
| 4 ta OpenRouter API kaliti | `randevu-optimized.ts` | Kalitlarni o'chiring |
| Default super-admin `anonymed@duck.com` / ma'lum parol | `scripts/lib/create-admin-fixture.ts`, CI, Playwright | Prod'da bu akkaunt bo'lsa parolni darhol almashtiring |
| Real shaxsning pasport/ariza ma'lumotlari | `randevu-optimized.ts`, `basvuru/*.pdf` | Ma'lumotlarni himoya qilish majburiyatlarini tekshiring |

Qo'shimcha: `main` branch'ni himoyalash (required checks: `verify`, `migrations`, `secret-scan`),
GitHub `production` environment, Dokploy'da `APP_URL` borligini tekshirish (endi majburiy),
`NODE_OPTIONS` da `@opentelemetry/...` qolmaganini tekshirish, `crmfy-backup` ni yoqish.

## Universallashtirish (AmoCRM/Bitrix24 yo'nalishi)

### Qilingan ishlar

1. **Modul tizimi** — `lib/shared/workspace-modules.ts`, `lib/server/workspace-settings.ts`.
   - `education` (universitetlar, fakultetlar, dasturlar, arizalar, viza, talabalar) va
     `tr_residence` (e-ikamet randevu, mijoz randevu ma'lumotlari, Ozpermit portali) — ixtiyoriy.
   - Gate'lar: 45 ta API handler (`withAuth({ requiredModule })` → `403 MODULE_DISABLED`), sahifa
     layout'lari, RBAC (`hasResourceActionForAuth`, `/api/me/permissions`), Sidebar, avtomatlashtirish
     katalogi, workflow trigger'lari, custom field turi, hisobot filtrlari, kontakt/lid/bitim
     formalari, inbox'dan avtomatik ariza yaratish, "Hujjatchi" rol preseti, "Hujjatlar" voronkasi.
   - Mavjud workspace'lar migratsiyada `education_consulting` + ikkala modul yoqilgan holda
     qoladi (xatti-harakat o'zgarmaydi), timezone `Asia/Tashkent`.
2. **Workspace lokalizatsiyasi** — `industry`, `enabledModules`, `defaultCurrency`, `timezone`
   (IANA), `locale`, `country`. "Modullar va lokalizatsiya" sozlamalar sahifasi.
3. **Soha presetlari** — umumiy biznes, ta'lim konsaltingi, xizmatlar, savdo/e-commerce,
   ko'chmas mulk, B2B. Onboarding va ro'yxatdan o'tishda soha tanlanadi, voronka shunga mos
   bosqichlar bilan yaratiladi.
4. **Hardcode'lar olib tashlandi**: faqat gmail/mail.ru/duck.com email cheklovi (endi har qanday
   domen, disposable'lardan tashqari; `EMAIL_ALLOWED_DOMAINS`/`EMAIL_BLOCKED_DOMAINS`), "Operator"/
   "Sotuvchi" rol nomiga bog'langan biznes qoidalari (endi ruxsatlarga asoslangan), voronka
   maqsadini nomdan taxmin qilish (endi `Pipeline.entityType`), `Asia/Tashkent` hardcode, 5 ta
   valyuta (endi 11 ta), +90/+998 telefon taxminlari (yagona `lib/shared/phone.ts` normalizatori
   workspace davlati bilan), landing/metadata'dagi "Ta'lim agentliklari uchun CRM".
5. **Pul summalari** — `INTEGER` (UZS'da ~$1.7k'dan katta bitim yiqilardi) → `DOUBLE PRECISION`
   (2^53 gacha aniq). Dashboard/analitika endi turli valyutalarni aralashtirmaydi.

### Hali yo'q (yo'l xaritasi)

| # | Imkoniyat | Izoh |
|---|---|---|
| 1 | **Kompaniyalar (B2B Account)** | Contact↔Company, bitimda bir nechta kontakt va rollar |
| 2 | **Mahsulot katalogi + bitim qatorlari** | Product, PriceBook, DealProduct (hozir `productsJson`) |
| 3 | **Taklif / buyurtma / hisob-faktura** | Raqamlash, soliq, PDF, to'lov bog'lanishi |
| 4 | **Ko'p tilli UI (i18n)** | 218 ta komponentda o'zbekcha matn hardcode; `next-intl` + kalitlarga ajratish |
| 5 | **Public REST API (API kalitlar / OAuth)** | Hozir faqat sessiya + CSRF |
| 6 | **CSV/Excel import, dublikatlarni birlashtirish** | Faqat eksport bor |
| 7 | **Valyuta kurslari** | Hozir default valyuta bo'yicha yig'indi |
| 8 | **Foydalanuvchi timezone/locale** | Hozir workspace darajasida |
| 9 | Kalendar (Google/Outlook sync), takrorlanuvchi vazifalar, checklist'lar | |
| 10 | Field-level ruxsatlar, rol "shifti" | |
| 11 | Ombor, xaridlar, loyihalar, HR | ERP darajasi |
| 12 | Mobil / PWA | |
| 13 | Ta'lim modulini fizik ajratish | Contact/Lead/Deal'dagi university/faculty/program ustunlarini side-table'ga; deprecated `Contact.randevu*` ustunlarini olib tashlash |

## Sahifama-sahifa tahlil

Belgi: ✅ tuzatildi · ◐ qisman · ○ qoldi

### Ommaviy va autentifikatsiya

| Sahifa | Asosiy topilmalar | Holat |
|---|---|---|
| `/` landing | Faqat ta'lim agentliklari uchun matn | ✅ universal matn |
| `/login` | `returnUrl` sanitizer'ni `/\evil.com`, `/%09/...` aylanib o'tardi; login vaqti orqali email mavjudligi aniqlanardi; IP rate limit `Forwarded` sarlavhasi bilan aylanib o'tilardi | ✅ same-origin tekshiruv, haqiqiy dummy bcrypt, faqat ishonchli XFF hop + email bo'yicha throttling |
| `/register` | Faqat 3 ta email domeni; "User already exists" orqali enumeratsiya; voronkasiz workspace | ✅ |
| `/forgot-password`, `/reset-password` | Host sarlavhasidan link yasalishi (APP_URL bo'lmasa) | ✅ prod'da APP_URL majburiy |
| `/setup-password` | Rate limit yo'q, CSRF ixtiyoriy, sessiya id `cuid()` | ✅ |
| `/onboarding/workspace` | Soha/valyuta/timezone tanlovi yo'q | ✅ soha kartalari |
| `/webforms/[id]` | Anonim forma mavjud kontakt emailini almashtirardi; webhook endpoint autentifikatsiyasiz va open redirect | ✅ HMAC/secret, default o'chiq, faqat bo'sh maydonlar to'ldiriladi |
| `/docs` | Admin-only | ✅ (o'zgarishsiz) |
| `/sentry-example-page`, `/test-sentry` | Env flag bilan yopilgan | ✅ (avvalroq) |
| Ommaviy to'lov sahifasi | Istalgan link egasi hisobni "to'landi" qila olardi | ✅ `PUBLIC_PAYMENT_TEST_MODE` |
| Ommaviy hujjat imzolash | Qabul qiluvchi jo'natuvchi nomidan imzolay olardi | ◐ public token faqat recipient; jo'natuvchi uchun autentifikatsiyali route yo'q |

### Dashboard va analitika

| Sahifa | Asosiy topilmalar | Holat |
|---|---|---|
| `/dashboard` | `deals:view_all` bilan boshqa xodimlarning davomat va xom audit payload'lari ochilardi; kalendar yilning birinchi 500 vazifasini olardi; trendlar to'liq bo'lmagan davrni to'liq davr bilan solishtirardi; valyutalar aralashardi; widget tartibi qayta tiklanardi; har bir bitim yozilganda Redis'da 4 ta SCAN | ✅ alohida ruxsatlar, oylik kalendar endpoint, versiyali kesh, default valyuta |
| `/analytics` | Bitta widget xatosi butun sahifani yiqitardi; heatmap/ROI barcha xabar/bitimlarni xotiraga yuklardi; N+1; cheklangan foydalanuvchi uchun noto'g'ri ROI | ✅ SQL GROUP BY, davr filtri, kesh, widget xatolari |
| Sotuv rejasi (Reja va haqiqat) | Faqat platforma admini sozlay olardi; soxta grafik | ✅ |
| Haftalik hisobot | PDF biriktirilmasdi, barcha a'zolarga, inglizcha, takroriy | ✅ |

### CRM yadrosi

| Sahifa | Asosiy topilmalar | Holat |
|---|---|---|
| `/deals` | **Board voronka bo'yicha ~51 ta bitimdan ortig'ini ko'rsatmasdi**; tartiblash egasiz bitimlarni "egallab olardi"; kesh eskirgan holatda stage/status buzardi; ommaviy ko'chirish status/closedAt/event'larni o'tkazib yuborardi; optimistik lock ishlamasdi; eksport filtrlarni e'tiborsiz qoldirardi | ✅ ustun bo'yicha sahifalash, alohida reorder endpoint, tranzaksiyalar, event'lar, cursor eksport |
| `/leads` | Board cheklovsiz (barcha vazifa/xabarlar bilan); lid→bitim konversiyasi ikki marta bajarilishi mumkin edi; CONVERTED ustuniga tashlash bitimsiz status o'zgartirardi | ✅ |
| `/contacts`, `/contacts/[id]` | POST upsert boshqaning kontaktini egallab olishga imkon berardi; qidiruv owner bo'yicha cheklanmagan; ism/sarlavhalar HTML-encode qilinib saqlanardi (`G&#x27;ulom`); kontakt qattiq o'chirilardi (500 + qisman o'chirish); notes/timeline ruxsatsiz | ✅ 409 CONTACT_EXISTS, soft delete, ma'lumotlarni decode qiluvchi migratsiya |
| Global qidiruv | `view_all` siz foydalanuvchi hammaning yozuvini topardi | ✅ |

### Inbox va kommunikatsiya

| Sahifa | Asosiy topilmalar | Holat |
|---|---|---|
| `/inbox` | **Kesh kaliti filterning 30 baytini olardi — cheklangan operator admin'ning butun inbox'ini ko'rardi**; xabar qidiruvi kanal sirlarini qaytarardi; admin bo'lmaganlarga realtime yo'q edi; har render'da Pusher qayta obuna; uchta turli kirish qoidasi; xabar tarixi `localStorage`da; o'qilmaganlar soni siljirdi | ✅ |
| Outbound | Qayta urinishlar ishlamasdi; muvaffaqiyatli yuborilgan xabar "failed" bo'lib dublikat yuborilardi; navbat 30s'dan uzun job'larni qayta ishga tushirardi | ✅ atomik claim, backoff, lease |
| WhatsApp | Oflayn paytdagi xabarlar tashlanardi; auth state buzilishi; bitta akkauntga ikki socket; media yuborilmasdi; Cloud API yuborolmasdi | ✅ |
| Telegram | Pub/sub yo'qotishlari, catch-up yo'q, katta media butun servisni yiqitishi mumkin edi; bot webhook boshqa tenant'ga tushishi mumkin edi | ✅ (bot webhook endi faqat "bot" turidagi akkauntga — quyida eslatma) |
| Meta/Zernio | Xatoda 200 qaytarib xabar yo'qotilardi; 100 tadan ortiq akkaunt ko'rinmasdi; dublikat kontaktlar | ✅ |
| Telefoniya (Utel/SIP) | Recording URL va PBX URL orqali SSRF; qo'ng'iroq avtomatizatsiyasi har webhook'da (7 martagacha) | ✅ |
| Integratsiyani uzish | **Butun chat/qo'ng'iroq tarixini cascade o'chirardi**, Operator ham qila olardi | ✅ soft-disconnect, `settings:edit`, NO ACTION FK |

### Vazifalar va ish vaqti

| Sahifa | Asosiy topilmalar | Holat |
|---|---|---|
| `/tasks` | **Tahrirlash assignee va eslatmani o'chirardi**; **drag-and-drop ustundagi barcha vazifalar vaqtini qayta yozardi**; assignee o'z vazifasini ko'rolmasdi; eslatma bir marta va ikki marta; "bugun" server vaqtida | ✅ `sortOrder`, workspace timezone |
| `/presence/history` | "Bugun" daqiqalari hech qachon nolga tushmasdi; ikki marta CLOCK_IN sessiyani yo'qotardi; mijoz XFF qiymati saqlanardi | ✅ |
| Bildirishnomalar | DB'da saqlanardi, lekin hech qayerda o'qilmasdi (reload'dan keyin bo'sh) | ✅ `/api/notifications` |

### Sozlamalar va admin

| Sahifa | Asosiy topilmalar | Holat |
|---|---|---|
| `/settings` → a'zolar | **Menejer o'zini admin qila olardi**; taklif API'si setup-link'ni taklif qiluvchiga qaytarardi (hisobni oldindan egallash); mentions barcha email/rollarni ochardi | ✅ |
| `/settings` → rollar | Admin rolini qayta yozish mumkin edi; preset rollar har 5 daqiqada qayta tiklanardi (~250 yozuv) | ✅ |
| `/settings` → avtomatlashtirish | **Kechiktirilgan job'lar umuman ishlamasdi**; robotlar boshqa voronkalardagi bitimlarni tortib olardi; cheksiz rekursiya; SMS platforma kalitidan; lid robotlari ishlamasdi | ✅ chuqurlik/qayta-ishga-tushish himoyasi, voronka doirasi |
| `/settings` → webhook obunalari | Redirect orqali SSRF, replay, sir navbatda | ✅ |
| `/settings` → workspace | Bir a'zoning roli keshda boshqalarga ko'rsatilardi | ✅ |
| `/settings` → profil | Parol joriy parolsiz o'zgarardi, boshqa sessiyalar yashab qolardi | ✅ |
| `/settings` → sotuv skriptlari | Tahrirlash/o'chirish doim 404 | ✅ |
| `/settings` → Modullar | Yo'q edi | ✅ yangi |
| `/admin/trash` | Voronka tozalanganda jonli bitimlar o'chardi; barcha jadvallar xotiraga yuklanardi | ✅ |
| `/admin/audit`, `/admin/webhooks` | Oldingi audit topilmalari | ✅ (avvalroq) |
| `/administrator` | Foydalanuvchini o'chirish uning vazifa/izohlarini, "yetim" workspace'larni o'chirardi | ✅ a'zolik olib tashlanadi |
| `/applications`, `/university/**`, `/admin/students`, `/settings/universities` | Modulga bog'lanmagan | ✅ `education` moduli |

## Backend va ma'lumotlar bazasi

- **Toza o'rnatish buzilgan edi**: `prisma migrate deploy` bo'sh bazada `20260422234500` da yiqilardi
  (`Pipeline.departmentId` hech qaysi migratsiyada yaratilmagan). ✅ repair migratsiya; endi barcha
  66 ta migratsiya toza bazaga qo'llanadi, CI'da blocking `migrations` job.
- **Kompozit FK `SET NULL`** NOT NULL `workspaceId`ni ham NULL qilishga urinardi → OrgUnit/Branch/
  Department'ni o'chirib bo'lmasdi. ✅ PG15+ `SET NULL ("col")` (sinovdan o'tkazildi).
- Cascade xavflari: voronka/bosqich → bitim, universitet/dastur → ariza, kanal akkaunti → chat.
  ✅ `NO ACTION` (workspace o'chirish ishlayveradi, bevosita o'chirish bloklanadi — sinovdan o'tdi).
- Cleanup cron barcha tenant'larning 90 kunlik timeline tarixini o'chirardi. ✅ xavfsiz retention.
- 26 ta yetishmayotgan/"issiq yo'l" indeksi, ortiqcha `Workspace_id_idx`. ✅
- Tenant izolyatsiyasi kesh kalitlarida (inbox, bitim, workspace a'zoligi). ✅
- ○ Qoldi: Prisma `scoped` extension barcha modellarni qamramaydi; ~40 ta ortiqcha indeks (ro'yxat
  DB auditida); jadval `REINDEX`/`VACUUM FULL` (k6 tozalashidan keyingi bloat — ops vazifasi);
  `Session.id` xeshlanmagan; ochiq R2 bucket (kalitlar endi taxmin qilib bo'lmaydigan, lekin
  bucket private + presigned URL'ga o'tishi kerak).

## DevOps

- ✅ Graceful shutdown (`exec`, `init: true`, `stop_grace_period`), resurs limitlari, log rotatsiya,
  worker healthcheck, ClamAV pin, Redis parol/maxmemory/AOF, web faqat migrate+redis'ga bog'liq.
- ✅ Deploy: bitta POST, sog'liq tekshiruvi, rollback ko'rsatmasi, `cancel-in-progress: false`,
  production environment, yetishmagan `NEXT_PUBLIC_*` build arg'lar.
- ✅ CI: `permissions`, Bun kesh, SHA-pinned action'lar, Dependabot, gitleaks, toza bazada migratsiya.
- ✅ Docker: production-only `node_modules`, `.next/cache` yo'q, npm yo'q.
- ✅ Cron xizmati (`crmfy-cron`) — ilgari 4 ta cron route umuman chaqirilmasdi.
- ✅ Backup hujjati va ixtiyoriy `crmfy-backup` xizmati (ilgari backup yo'q edi).
- ✅ ~30 ta ishlatilmaydigan paket, pm2 konfiguratsiyasi, o'lik skriptlar, repo'dagi keraksiz fayllar.

## Xatti-harakat o'zgarishlari (deploydan oldin bilish kerak)

1. Production'da `APP_URL` majburiy — bo'lmasa web/worker ishga tushmaydi.
2. Cloudflare orqasida bo'lsangiz `TRUST_CLOUDFLARE=true` (yoki to'g'ri `TRUSTED_PROXY_HOPS`),
   aks holda login limiti barcha foydalanuvchilarni bitta IP sifatida ko'radi.
3. Parolni o'zgartirish endi joriy parolni talab qiladi.
4. Telegram **bot** webhook'i faqat `credentials.accountType="bot"` bo'lgan akkauntga bog'lanadi
   (`TELEGRAM_WEBHOOK_CHANNEL_ACCOUNT_ID` bilan aniq belgilash mumkin).
5. Webform webhook'lari default o'chiq; ilgari webhook orqali kelgan formalar "legacy" rejimda
   ishlaydi — admin secret generatsiya qilishi kerak.
6. Lid SLA monitori (avtomatik JUNK'ga o'tkazish) faqat `education_consulting` sohasida yoqiq.
7. `call.inbound/outbound` avtomatizatsiya event'lari qo'ng'iroq tugaganda bir marta chiqadi.
8. Bitim/lid mas'uli bo'lish uchun rolda `edit` yoki `edit_all` ruxsati kerak (rol nomi emas).
9. Cleanup cron opt-in (`CRON_ENABLE_CLEANUP=true`).

## Deploydan oldingi tekshiruv ro'yxati

```bash
bun run type-check   # 30 daqiqa timeout bilan
bun run lint
bun run test
bun run build
bun run e2e
```

Keyin staging'da `bun run migrate:deploy` va asosiy oqimlar: login, bitim/lid board, inbox,
integratsiyani ulash/uzish, onboarding (yangi workspace), Sozlamalar → Modullar.
