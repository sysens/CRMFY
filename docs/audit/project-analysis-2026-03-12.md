# Project Audit - 2026-03-12

## Scope

Bu audit `lint`, `typecheck`, `build`, `test`, `e2e` natijalariga emas, kodning o'ziga qaratildi.
Fokus:

- App Router'dagi barcha `page.tsx` sahifalar
- ularning asosiy hook / component / API bog'lanishlari
- permission kontraktlari
- real UX regressiya va production risklar

## Method

- statik kod o'qildi
- sahifa -> component -> hook -> API zanjiri tekshirildi
- har bir topilma uchun real sabab va file reference yozildi

## Top Findings

### Critical / High

1. Public Sentry test sahifalari production shovqin va xarajat manbai bo'lib qolgan.
   - `app/test-sentry/page.tsx:10-34`
   - `app/sentry-example-page/page.tsx:71-89`
   - `app/api/sentry-example-api/route.ts:12-16`
   - Bu route'lar auth bilan yopilmagan va har bosishda real exception yuboradi.

2. `setup-password` oqimining birinchi foydalanuvchi branch'i amalda o'lik.
   - `app/(auth)/setup-password/page.tsx:49-53`
   - `app/api/auth/setup-password/route.ts:94-110`
   - `app/onboarding/workspace/page.tsx:26-33`
   - Backend membership va workspace yaratib bo'lgach frontend foydalanuvchini `/onboarding/workspace` ga yuboradi, lekin u route a'zolik mavjud bo'lsa darhol `/dashboard` ga redirect qiladi.

3. Public webform submit token lifecycle'i frontend bilan backend o'rtasida mos emas.
   - `app/webforms/[id]/page.tsx:157-184`
   - `lib/server/webforms/submission-token.ts:135-157`
   - `lib/server/webforms/submission-token.ts:217-220`
   - Token bir martalik consume qilinadi, minimal yoshi ham bor, frontend esa tokenni refresh qilmaydi. Natija: tez submit yoki shu sessiyadagi ikkinchi submit `Invalid submission token` bilan yiqilishi mumkin.

4. Universitet talabalar sahifasi UI aytgan permission bilan emas, boshqa permission bilan ochiladi.
   - `app/(dashboard)/university/[universityId]/students/page.tsx:31-77`
   - `app/api/universities/[id]/route.ts:31-34`
   - Sahifa avval universitetni olib keladi, bu esa `universities:view` talab qiladi; UI esa `applications:view` yetadi degan copy beradi.

5. Dashboard widget tartibi reload'dan keyin saqlanmaydi.
   - `components/DashboardPage.tsx:209-221`
   - `components/dashboard/hooks/useDashboardConfig.ts:9-17`
   - `components/dashboard/hooks/useDashboardConfig.ts:38-40`
   - `app/api/me/dashboard-config/route.ts:44-50`
   - Frontend tartiblangan massivni saqlaydi, lekin `mergeWithDefault()` serverdan kelgan orderni tashlab yuborib yana `DEFAULT_CONFIG` tartibiga qaytaradi.

6. Lead board'da cross-column drag muvaffaqiyatli PATCH bo'lsa ham UI yangilanmaydi.
   - `components/leads/LeadsBoard.tsx:422-430`
   - Kod avval snapshotni tiklaydi, keyin PATCH qiladi, success holatda esa na board state yangilanadi na `fetchBoard()` ishlaydi.

7. `Webhook jurnallari` sahifasi workspace-admin bo'lib ko'rinadi, lekin API faqat global adminni qabul qiladi.
   - `app/(dashboard)/admin/page.tsx:22-25`
   - `app/(dashboard)/admin/webhooks/page.tsx:37-60`
   - `app/api/admin/webhooks/route.ts:6-10`
   - Shu bo'lim ichidagi auth semantics bir xil emas: UI workspace boshqaruvi deyapti, endpoint esa `auth.user.isAdmin` talab qiladi.

8. Administrator paneldagi "Kompaniya nomi" aslida user nomiga yoziladi va workspace nomi ham noto'g'ri generatsiya qilinadi.
   - `components/administrator/UserCreateForm.tsx:35-49`
   - `lib/server/services/admin/admin-user.service.ts:37-50`
   - Natija: admin kiritgan kompaniya nomi `user.name` bo'lib ketadi, workspace esa ``${name}'s Workspace`` ko'rinishida yaratiladi.

9. Inbox pagination order'i noto'g'ri: "load more" eski conversationlarni yuqoriga olib chiqadi.
   - `components/inbox/hooks/use-inbox-conversations.ts:71-94`
   - `components/inbox/hooks/use-inbox-conversations.ts:182-193`
   - `mergeConversations(existing, incoming)` refresh uchun to'g'ri, pagination uchun noto'g'ri.

### Medium

10. Settings bootstrap fetch'lari xatoni "permission yo'q" holatiga aylantirib yuboradi.
    - `components/settings/SettingsPage.tsx:119-142`
    - `components/settings/SettingsPage.tsx:165-189`
    - `res.ok` tekshirilmaydi; 401/403/500 paytida UI ko'pincha empty permission matrix bilan render bo'ladi.

11. Settings `others` tab'i coarse-grained gate bilan ochiladi, lekin ichidagi webhook subscription actionlari undan kuchliroq permission talab qiladi.
    - `components/settings/SettingsPage.tsx:217-225`
    - `app/api/webhook-subscriptions/route.ts:39-43`
    - `app/api/webhook-subscriptions/route.ts:69-77`
    - `app/api/webhook-subscriptions/[id]/route.ts:48-50`
    - `app/api/webhook-subscriptions/[id]/route.ts:80-86`
    - `app/api/webhook-subscriptions/[id]/route.ts:140-147`

12. Audit sahifasidagi `RESTORE` filter amalda ishlamaydi.
    - `app/api/admin/trash/restore/route.ts:37-44`
    - `lib/server/audit-logger.ts:49-59`
    - `app/(dashboard)/admin/audit/page.tsx:106-113`
    - `app/(dashboard)/admin/audit/page.tsx:169-178`
    - Restore oqimi auditga `RESTORE` emas, `UPDATE` yozadi.

13. Universitetlar sahifasi permission endpoint xatosini false-deny ga aylantiradi.
    - `components/universities/useUniversities.ts:95-103`
    - `components/universities/useUniversities.ts:121-142`
    - `app/(dashboard)/university/page.tsx:95`
    - `/api/me/permissions` yiqilsa hook bo'sh permission qaytaradi va foydalanuvchiga "kirish huquqi yo'q" deb ko'rsatadi.

14. Universitetlar listi jadval uchun keragidan ko'p ma'lumot va uncached branchni tortadi.
    - `components/universities/useUniversities.ts:106-111`
    - `app/api/universities/route.ts:95-113`
    - `components/universities/UniversitiesTable.tsx:38-60`
    - `includeInactive=true` bo'lgani uchun faculties/programs bilan to'liq `findMany` har safar ishlaydi.

15. Contacts pagination filter bilan sinadi.
    - `components/contacts/hooks/useContacts.ts:69-82`
    - `components/contacts/hooks/useContacts.ts:102-110`
    - `app/api/contacts/list-with-metadata/route.ts:25-26`
    - Filter/search setterlari `page` ni reset qilmaydi; API ham `skip` ni clamp qilmaydi.

16. Contacts `select all` hidden selectionlar mavjud bo'lsa noto'g'ri ishlaydi.
    - `components/contacts/hooks/useContacts.ts:173-179`
    - `components/contacts/ContactsList.tsx:127`
    - `components/contacts/ContactsList.tsx:280-286`

17. Deals export active board filterlarni hisobga olmaydi.
    - `components/deals/components/BoardToolbar.tsx:138`
    - `app/api/deals/export/route.ts:57-61`
    - `app/api/deals/export/route.ts:158-162`

18. Deals bulk delete non-2xx holatda foydalanuvchiga aniq feedback bermaydi.
    - `components/deals/hooks/useBulkActions.ts:59-80`

19. Tasks cross-column drag server xatosida optimistic UI'ni rollback qilmaydi.
    - `components/tasks/components/TaskColumns.tsx:277-313`

20. Dashboard stats xatosi uchun dedicated error state yo'q; API 403/500 bo'lsa sahifa bo'sh widgetlar bilan render bo'ladi.
    - `app/api/dashboard/stats/route.ts:62-66`
    - `components/dashboard/hooks/useDashboardData.ts:33-48`
    - `components/DashboardPage.tsx:245-286`

21. Analytics sahifasi uch data source'dan bittasi yiqilsa butun sahifani yiqitadi.
    - `app/(dashboard)/analytics/page.tsx:189-207`

22. Analytics CSV export weekday labelini bir kun siljitib yuboradi.
    - `app/api/analytics/activity-heatmap/route.ts:76-86`
    - `app/(dashboard)/analytics/page.tsx:228`

23. Trash sahifasi non-OK javobni empty state sifatida ko'rsatishi mumkin.
    - `app/(dashboard)/admin/trash/page.tsx:45-57`
    - `app/(dashboard)/admin/trash/page.tsx:237-241`

24. Trash API pagination va server-side filtering qilmaydi.
    - `app/api/admin/trash/route.ts:19-31`
    - `app/(dashboard)/admin/trash/page.tsx:118-122`

25. Login `returnUrl` sanitizatsiyasi hamma redirect yo'lida bir xil emas.
    - `app/(auth)/login/page.tsx:18-20`
    - `app/(auth)/login/components/LoginForm.tsx:49-58`
    - `app/(auth)/login/hooks/useSessionCheck.ts:49-53`
    - `app/(auth)/login/hooks/useMultiTabSync.ts:23-26`
    - `app/(auth)/login/hooks/useLoginSubmit.ts:287-296`

## Page-by-Page Audit

### Public / Auth

#### `app/page.tsx`

- Jiddiy functional bug topilmadi.
- Kamchilik: pricing copy bir-biriga mos emas (`50$/oy` va `3 oy oldindan: 450$` bir xil emas).
- Kamchilik: Telegram link `telegram.com` ga ketadi, `telegram.org` emas.

#### `app/docs/page.tsx`

- Risk: non-production muhitlarning hammasida docs hammaga ochiq.
- Reference: `app/docs/page.tsx:6-9`

#### `app/privacy-policy/page.tsx`

- Kodiy bug topilmadi.
- Faqat static legal copy, dynamic source yoki versioning yo'q.

#### `app/terms-of-service/page.tsx`

- Kodiy bug topilmadi.
- Faqat static legal copy, dynamic source yoki versioning yo'q.

#### `app/test-sentry/page.tsx`

- Production risk: public Sentry event generator.
- Reference: `app/test-sentry/page.tsx:10-34`

#### `app/sentry-example-page/page.tsx`

- Production risk: public frontend + API error generator.
- Reference: `app/sentry-example-page/page.tsx:71-89`

#### `app/webforms/[id]/page.tsx`

- Asosiy bug: submission token bir martalik consume qilinadi, frontend esa tokenni yangilamaydi.
- Asosiy bug: minimal token age sabab juda tez submit yiqilishi mumkin.
- Reference: `app/webforms/[id]/page.tsx:157-184`, `lib/server/webforms/submission-token.ts:217-220`

#### `app/onboarding/workspace/page.tsx`

- Asosiy bug: `setup-password` yaratgan yangi a'zo uchun route amalda unreachable.
- Reference: `app/onboarding/workspace/page.tsx:26-33`

#### `app/(auth)/login/page.tsx`

- Asosiy bug: `returnUrl` faqat manual submitda sanitize qilinadi; auto redirect branchlarda emas.
- Kamchilik: "remember me" emaili `sessionStorage`da, shuning uchun browser restartdan keyin yo'qoladi.

#### `app/(auth)/register/page.tsx`

- Asosiy kamchilik: successdan keyin `/` ga push qiladi, holbuki session va workspace allaqachon yaratilgan.
- Reference: `app/(auth)/register/page.tsx:54-62`, `app/api/auth/register/route.ts:68-112`

#### `app/(auth)/forgot-password/page.tsx`

- Jiddiy bug topilmadi.
- Kamchilik: frontend cooldown `60s` ga hardcode qilingan, backend rate limit oynasi bilan bog'lanmagan.

#### `app/(auth)/reset-password/page.tsx`

- Jiddiy bug topilmadi.
- Bu flow `setup-password` ga qaraganda backend bilan yaxshiroq mos.

#### `app/(auth)/setup-password/page.tsx`

- Asosiy bug: non-invited branch noto'g'ri route'ga yuboradi.
- Kamchilik: password-strength / min-length UX `reset-password` dagidek kuchli emas.

### Dashboard Pages

#### `app/(dashboard)/dashboard/page.tsx`

- Asosiy bug: widget order reload'dan keyin saqlanmaydi.
- Asosiy kamchilik: dashboard stats API xatolarida explicit error state yo'q, bo'sh widget render bo'ladi.

#### `app/(dashboard)/analytics/page.tsx`

- Asosiy bug: CSV export weekday labeli off-by-one.
- Kamchilik: uch SWR source'dan bittasi yiqilsa butun ekran error holatiga o'tadi.

#### `app/(dashboard)/contacts/page.tsx`

- Asosiy bug: `select all` hidden selectionlar bilan noto'g'ri ishlaydi.
- Asosiy bug: search/archive/source filterlari pagination'ni reset qilmaydi.

#### `app/(dashboard)/deals/page.tsx`

- Asosiy bug: export active board filterlarni e'tiborsiz qoldiradi.
- Kamchilik: bulk delete non-OK holatda error feedback bermaydi.
- Kamchilik: `showClosed` toggle state'i URL bilan bir xil manbadan boshqarilmaydi.

#### `app/(dashboard)/leads/page.tsx`

- Asosiy bug: cross-column drag success bo'lsa ham karta eski ustunga qaytadi.
- Kamchilik: search `email` bo'yicha qidirmaydi, modelda esa `email` bor.

#### `app/(dashboard)/tasks/page.tsx`

- Asosiy bug: cross-column drag server xatosida rollback qilinmaydi.
- Kamchilik: headerdagi qo'shimcha actionlardan biri handlerga ulangan emas.

#### `app/(dashboard)/inbox/page.tsx`

- Asosiy bug: "load more" eski conversationlarni yuqoriga chiqaradi.
- Kamchilik: local mutationlar `totalCount` va `unreadConversationCount` ni drift holatiga olib keladi.
- Kamchilik: merge strategiyasi sabab exclude bo'lishi kerak bo'lgan ayrim conversationlar keshda uzoqroq yashashi mumkin.

### Settings / Admin

#### `app/(dashboard)/settings/page.tsx`

- Asosiy bug: bootstrap fetch xatolari "permission yo'q" holatiga tushib qoladi.
- Kamchilik: `others` tab ichidagi webhook subscription actionlari bilan permission kontrakti mos emas.

#### `app/(dashboard)/settings/universities/page.tsx`

- Jiddiy bug topilmadi.
- Kamchilik: faqat redirect shim; settings konteksti yo'qoladi.

#### `app/(dashboard)/administrator/page.tsx`

- Asosiy bug: kompaniya nomi noto'g'ri domain modelga ulanib qolgan.
- Kamchilik: admin API xatolari empty-state sifatida ko'rinishi mumkin.

#### `app/(dashboard)/admin/page.tsx`

- Asosiy kamchilik: kartalar navigatsiyasiz, sahifa funksional hub emas.
- Reference: `app/(dashboard)/admin/page.tsx:43-60`

#### `app/(dashboard)/admin/audit/page.tsx`

- Asosiy bug: `RESTORE` filtri backend audit actionlari bilan mos emas.
- Kamchilik: auth / forbidden uchun dedicated state yo'q.

#### `app/(dashboard)/admin/trash/page.tsx`

- Asosiy bug: non-OK fetch empty trash sifatida ko'rinishi mumkin.
- Kamchilik: pagination va server-side filter yo'q.

#### `app/(dashboard)/admin/webhooks/page.tsx`

- Asosiy bug: UI workspace-admin bo'limi sifatida turibdi, API esa global admin talab qiladi.
- Asosiy bug: `success/error` filtri `processed/failed` real statuslari bilan mos emas.
- Kamchilik: search input ulanmagan.
- Kamchilik: `History` action button handlersiz.

### University

#### `app/(dashboard)/university/page.tsx`

- Asosiy bug: permission endpoint yiqilsa false-deny bo'ladi.
- Kamchilik: table-oriented page uchun keragidan ortiq over-fetch va uncached branch ishlaydi.

#### `app/(dashboard)/university/[universityId]/students/page.tsx`

- Asosiy bug: permission kontrakti noto'g'ri (`applications:view` copy, `universities:view` real talab).
- Asosiy bug: request race himoyasi yo'q; tez pagination/nav paytida stale response set bo'lishi mumkin.
- Kamchilik: requestlar waterfall bo'lib ketgan.

#### `app/(dashboard)/settings/universities/[universityId]/students/page.tsx`

- Jiddiy bug topilmadi.
- Kamchilik: redirect-only shim, settings context va breadcrumb yo'q.

## Bottom Line

Repo'dagi asosiy muammo sintaksis yoki test bilan ushlanadigan xatolardan ko'ra ko'proq:

- permission kontraktlarining UI va API o'rtasida mos emasligi
- optimistic UI / drag-drop rollbacklaridagi real regressiyalar
- filter / pagination state'larining noto'g'ri boshqarilishi
- admin va diagnostic route'larning noto'g'ri exposure'i

Eng avval quyidagilarni tuzatish kerak:

1. public Sentry test route'larini olib tashlash yoki qat'iy yopish
2. `setup-password` -> onboarding dead branch'ini to'g'rilash
3. webform submission token lifecycle'ini frontend bilan moslashtirish
4. dashboard widget order persistence va lead drag bugini tuzatish
5. admin/settings/university permission kontraktlarini bir xil qilish
