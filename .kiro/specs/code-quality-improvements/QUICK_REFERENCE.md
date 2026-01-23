# Quick Reference - Tezkor Ma'lumotnoma

## 🚀 Tezkor Buyruqlar

### Migration Muammosini Hal Qilish (YANGILANDI)
```cmd
# Windows - Baseline Migration (Tavsiya etiladi)
cd .kiro\specs\code-quality-improvements
resolve-migration-baseline.bat

# Linux/Mac
./resolve-migration-baseline.sh

# Yoki qo'lda (empty baseline yaratish)
mkdir prisma\migrations\20250123000000_baseline_existing_database
echo -- Baseline migration > prisma\migrations\20250123000000_baseline_existing_database\migration.sql
npx prisma migrate resolve --applied baseline_existing_database --schema=prisma/schema
npx prisma migrate status --schema=prisma/schema
```

### Spec Fayllarini Ko'rish
```cmd
# README
type .kiro\specs\code-quality-improvements\README.md

# Talablar
type .kiro\specs\code-quality-improvements\requirements.md

# Vazifalar
type .kiro\specs\code-quality-improvements\tasks.md

# Migration qo'llanmasi
type .kiro\specs\code-quality-improvements\migration-guide.md
```

### Prisma Buyruqlari
```cmd
# Migration statusini tekshirish
npx prisma migrate status --schema=prisma/schema

# Schema o'zgarishlarini qo'llash (development)
npx prisma db push --schema=prisma/schema

# Migration yaratish
npx prisma migrate dev --schema=prisma/schema

# Prisma Client yaratish
npx prisma generate --schema=prisma/schema

# Prisma Studio ochish
npx prisma studio --schema=prisma/schema
```

## 📋 Keyingi Vazifalar (Prioritet bo'yicha)

### 🔴 Critical (Zudlik bilan)
1. **Task 2.5** - Migration drift ni hal qilish
2. **Task 5.1.1** - Service layer uchun unit testlar (40h)
3. **Task 5.2.1** - API routes uchun integration testlar (40h)
4. **Task 4.2.3** - Error logging va monitoring (8h)
5. **Task 7.1.1** - Input validation audit (16h)
6. **Task 7.1.2** - Rate limiting (8h)
7. **Task 7.3.1** - npm audit va fix (4h)

### 🟡 High (Muhim)
1. **Task 3.1.1** - Redis caching (contacts) - 4h
2. **Task 3.1.2** - Redis caching (deals) - 4h
3. **Task 3.1.3** - Cache invalidation strategy - 6h
4. **Task 3.2.1** - Connection pooling - 2h
5. **Task 3.2.2** - Cursor-based pagination - 8h
6. **Task 4.1.3** - CRUD va business logic ajratish - 12h
7. **Task 4.2.1** - Custom error classes - 4h
8. **Task 4.2.2** - Global error handler - 6h

### 🟢 Medium/Low (Uzoq muddatli)
1. **Task 3.2.3** - SELECT query optimization - 6h
2. **Task 3.3.1** - Response compression - 2h
3. **Task 3.3.2** - Request batching - 8h
4. **Task 4.1.1** - Service files ni bo'lish - 12h
5. **Task 4.1.2** - Repository Pattern - 16h

## 📊 Progress Ko'rsatkichlari

### Bajarilgan
- ✅ Phase 1: 5/5 vazifa (100%)
- ✅ Phase 2: 4/5 vazifa (80%)
- **Jami:** 9/47 vazifa (19%)

### Rejalashtirilgan
- ⏳ Phase 3: 0/8 vazifa (0%)
- ⏳ Phase 4: 0/6 vazifa (0%)
- ⏳ Phase 5: 0/6 vazifa (0%)
- ⏳ Phase 6: 0/6 vazifa (0%)
- ⏳ Phase 7: 0/6 vazifa (0%)

### Umumiy
- **Bajarilgan:** 9 vazifa
- **Qolgan:** 38 vazifa
- **Jami:** 47 vazifa
- **Taxminiy vaqt:** ~400 soat

## 🎯 Success Metrics

### Code Quality
- ✅ Type Safety: 0 `any` types
- ⏳ Test Coverage: 20% → 80% (Target)
- ⏳ Code Duplication: < 3%
- ⏳ Cyclomatic Complexity: < 10

### Performance
- ⏳ API Response: P95 < 200ms
- ⏳ DB Query: P95 < 50ms
- ⏳ Cache Hit Rate: > 80%

### Security
- ✅ Password Policy: 12+ chars
- ✅ OWASP Top 10: Mitigated
- ⏳ Vulnerabilities: 0 high/critical

## 📁 Muhim Fayllar

### Spec Fayllari
```
.kiro/specs/code-quality-improvements/
├── README.md              # Umumiy ma'lumot
├── requirements.md        # Talablar
├── tasks.md              # Vazifalar
├── migration-guide.md    # Migration qo'llanmasi
├── SUMMARY.md            # Qisqacha ma'lumot
└── QUICK_REFERENCE.md    # Ushbu fayl
```

### Loyiha Hujjatlari
```
├── CODE_QUALITY_IMPROVEMENTS.md    # Phase 1
├── VERIFIED_IMPROVEMENTS.md        # Phase 2
└── README.md                       # Loyiha haqida
```

### Kod Fayllari (Yangilangan)
```
├── prisma/schema/
│   ├── 03_crm.prisma              # Deal, LeadSource
│   └── 06_automation.prisma       # CustomFieldDefinition
├── lib/server/
│   ├── cache.ts                   # Named constants
│   ├── auth/password.ts           # Password policy
│   ├── services/task/
│   │   ├── task.service.ts        # Strategy pattern
│   │   └── date-range-strategy.ts # New
│   └── types/
│       └── contact.types.ts       # New
└── app/api/contacts/route.ts      # Extract method, type safety
```

## 🔧 Development Workflow

### 1. Vazifa Tanlash
```cmd
# tasks.md ni ochish
type .kiro\specs\code-quality-improvements\tasks.md

# Prioritet bo'yicha keyingi vazifani tanlash
```

### 2. Talablarni O'qish
```cmd
# requirements.md ni ochish
type .kiro\specs\code-quality-improvements\requirements.md

# User story va acceptance criteria ni o'qish
```

### 3. Kod Yozish
```typescript
// SOLID prinsiplarini qo'llash
// TypeScript type safety (no any)
// Testlar yozish
// Hujjatlashtirish
```

### 4. Test Qilish
```cmd
# Unit testlar
npm run test

# Integration testlar
npm run test:integration

# E2E testlar
npm run test:e2e

# Coverage
npm run test:coverage
```

### 5. Commit Qilish
```cmd
git add .
git commit -m "feat: implement [task description]"

# Spec fayllarini yangilash
# tasks.md da checkbox ni belgilash
# requirements.md da statusni yangilash
```

## 💡 Maslahatlar

### Kod Yozishda
- ✅ SOLID prinsiplarini qo'llang
- ✅ TypeScript type safety (no `any`)
- ✅ Testlar yozing (unit + integration)
- ✅ JSDoc comments qo'shing
- ✅ Error handling ni to'g'ri qiling

### Performance
- ✅ Database queries ni optimize qiling
- ✅ Caching ni ishlating
- ✅ N+1 queries dan qoching
- ✅ Pagination ni qo'llang
- ✅ Index larni to'g'ri ishlating

### Security
- ✅ Input validation qiling
- ✅ Rate limiting qo'shing
- ✅ CSRF protection ishlating
- ✅ SQL injection dan himoyalang
- ✅ XSS dan himoyalang

## 🆘 Yordam

### Muammolar
1. **Migration drift** → `migration-guide.md` ni o'qing
2. **Test failures** → Diagnostics ni tekshiring
3. **Type errors** → `any` larni olib tashlang
4. **Performance issues** → Caching va indexes qo'shing

### Resurslar
- [Prisma Docs](https://www.prisma.io/docs)
- [Next.js Docs](https://nextjs.org/docs)
- [TypeScript Docs](https://www.typescriptlang.org/docs)
- [SOLID Principles](https://en.wikipedia.org/wiki/SOLID)

## 📞 Keyingi Qadamlar

1. ✅ Spec fayllarini o'qing
2. 🔴 Migration muammosini hal qiling (Task 2.5)
3. 🟡 Redis caching ni joriy qiling (Task 3.1.1)
4. 🔴 Unit testlar yozing (Task 5.1.1)
5. 🟡 Custom error classes yarating (Task 4.2.1)

---

**Oxirgi yangilanish:** 2025-01-23
**Holat:** Faol rivojlanish
**Keyingi ko'rib chiqish:** Phase 3 tugagandan keyin
