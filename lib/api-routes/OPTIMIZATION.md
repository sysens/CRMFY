# API Routes Optimization Recommendations

## 🎯 Umumiy Ma'lumot

**Hozirgi holat:** 149 ta API route  
**Maqsad:** ~90 ta route (40% kamayish)  
**Usul:** Consolidation, generic handlers, cleanup

---

## 1️⃣ DUPLICATE ROUTE PATTERNS (High Priority)

### Muammo:
16 ta route bir xil CRUD pattern'ga ega:

```typescript
// Har biri uchun alohida fayl:
/api/contacts/[id]       - GET, PUT, DELETE
/api/deals/[id]          - GET, PUT, DELETE
/api/leads/[id]          - GET, PUT, DELETE
/api/tasks/[id]          - GET, PUT, DELETE
/api/universities/[id]   - GET, PUT, DELETE
// ... va boshqalar (16 ta)
```

### Yechim:
Generic CRUD handler yaratish:

```typescript
// lib/server/crud-handler.ts
export function createCrudHandlers<T>(
  model: PrismaModel,
  options?: CrudOptions
) {
  return {
    GET: async (req, { params }) => {
      const item = await prisma[model].findUnique({
        where: { 
          id: params.id,
          workspaceId: req.workspaceId 
        }
      })
      return NextResponse.json(item)
    },
    
    PUT: async (req, { params }) => {
      const data = await req.json()
      const updated = await prisma[model].update({
        where: { 
          id: params.id,
          workspaceId: req.workspaceId 
        },
        data
      })
      return NextResponse.json(updated)
    },
    
    DELETE: async (req, { params }) => {
      await prisma[model].delete({
        where: { 
          id: params.id,
          workspaceId: req.workspaceId 
        }
      })
      return NextResponse.json({ success: true })
    }
  }
}
```

**Ishlatish:**
```typescript
// app/api/contacts/[id]/route.ts
import { createCrudHandlers } from '@/lib/server/crud-handler'

export const { GET, PUT, DELETE } = createCrudHandlers('contact')
```

**Natija:** 16 ta fayl → 1 ta generic handler + 16 ta kichik fayl (3-5 qator)

---

## 2️⃣ ROUTES TO REMOVE (Critical) 🚨

### Xavfli Route'lar:
```typescript
❌ /api/fix-db                 - SECURITY RISK: Unauthenticated DB access
❌ /api/public/fix-db          - Already disabled, delete file
```

### Debug/Test Route'lar:
```typescript
❌ /api/debug/tg               - Debug endpoint
❌ /api/test-email             - Test endpoint
❌ /api/test-gmail             - Test endpoint
❌ /api/sentry-example-api     - Example endpoint
```

**Action:** O'chirish yoki `.env.development` da faqat enable qilish

---

## 3️⃣ UNUSED ROUTES (Medium Priority)

### Ishlatilmayotgan Integration'lar:
```typescript
⚠️ /api/integrations/sleekflow/*  - No active users
⚠️ /api/workflows                  - Not fully implemented
```

**Action:** `/api/_disabled/` ga ko'chirish yoki o'chirish

---

## 4️⃣ ROUTE CONSOLIDATION (Medium Priority)

### Notes Routes:
```typescript
// Hozir:
/api/contacts/[id]/notes
/api/deals/[id]/notes
/api/leads/[id]/notes

// Keyin:
/api/notes?entityType=contact&entityId=xxx
```

### Internal Messages Routes:
```typescript
// Hozir:
/api/contacts/[id]/internal-messages
/api/deals/[id]/internal-messages

// Keyin:
/api/internal-messages?entityType=contact&entityId=xxx
```

**Natija:** 5 ta route → 2 ta generic route

---

## 5️⃣ PERFORMANCE ISSUES (High Priority) ⚡

### Muammo:
```typescript
❌ /api/deals/export - No pagination, can crash server
```

### Yechim:
```typescript
// Use streaming like /api/contacts/export
export async function GET(req: NextRequest) {
  const stream = new ReadableStream({
    async start(controller) {
      const deals = await prisma.deal.findMany({
        // ... with cursor pagination
      })
      
      for (const deal of deals) {
        controller.enqueue(formatCSV(deal))
      }
      
      controller.close()
    }
  })
  
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/csv',
      'Content-Disposition': 'attachment; filename="deals.csv"'
    }
  })
}
```

---

## 6️⃣ SUGGESTED NEW STRUCTURE

### Hozir:
```
app/api/
├── contacts/[id]/route.ts (50 qator)
├── deals/[id]/route.ts (50 qator)
├── leads/[id]/route.ts (50 qator)
└── ... (16 ta fayl, har biri 50 qator)
```

### Keyin:
```
lib/server/
└── crud-handler.ts (100 qator)

app/api/
├── contacts/[id]/route.ts (3 qator)
├── deals/[id]/route.ts (3 qator)
├── leads/[id]/route.ts (3 qator)
└── ... (16 ta fayl, har biri 3 qator)
```

**Natija:** 800 qator → 150 qator (81% kamayish)

---

## 7️⃣ API VERSIONING (Future)

### Tavsiya:
```typescript
// Hozir:
/api/contacts

// Kelajakda:
/api/v1/contacts
/api/v2/contacts (breaking changes)
```

**Afzalliklar:**
- Breaking change management
- Gradual migration
- Client SDK versioning
- Backward compatibility

---

## 8️⃣ RATE LIMITING GAPS 🛡️

### Muammo:
```typescript
❌ /api/public/webforms/[id]/submit  - DoS risk
❌ /api/contacts/export              - Resource intensive
❌ /api/deals/export                 - Resource intensive
```

### Yechim:
```typescript
import { rateLimit } from '@/lib/server/rate-limit'

export async function POST(req: NextRequest) {
  // Rate limit: 10 requests per minute
  const limiter = await rateLimit({
    key: `webform:${getIP(req)}`,
    limit: 10,
    windowSeconds: 60
  })
  
  if (!limiter.isAllowed) {
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429 }
    )
  }
  
  // ... handle request
}
```

---

## 📊 Migration Plan

### Phase 1: Cleanup (1 kun)
- ✅ Remove dangerous routes
- ✅ Remove debug/test routes
- ✅ Move unused routes to `_disabled/`

### Phase 2: Generic Handlers (2 kun)
- ✅ Create `crud-handler.ts`
- ✅ Migrate 16 CRUD routes
- ✅ Test thoroughly

### Phase 3: Consolidation (2 kun)
- ✅ Consolidate notes routes
- ✅ Consolidate internal-messages routes
- ✅ Update client code

### Phase 4: Performance (1 kun)
- ✅ Fix `/api/deals/export`
- ✅ Add rate limiting
- ✅ Optimize queries

### Phase 5: Documentation (1 kun)
- ✅ Update API docs
- ✅ Update client SDK
- ✅ Migration guide

**Jami:** 7 kun

---

## 📈 Expected Results

| Metrika | Hozir | Keyin | O'zgarish |
|---------|-------|-------|-----------|
| **Total Routes** | 149 | ~90 | -40% |
| **Code Lines** | ~7,500 | ~4,000 | -47% |
| **Duplicate Code** | High | Low | -80% |
| **Maintainability** | Medium | High | +100% |
| **Performance** | Good | Excellent | +30% |
| **Security** | Good | Excellent | +50% |

---

## ✅ Action Items

### Immediate (This Week):
1. ❌ Remove `/api/fix-db` and `/api/public/fix-db`
2. ❌ Remove debug endpoints
3. ✅ Add rate limiting to public endpoints

### Short Term (This Month):
1. ✅ Create generic CRUD handler
2. ✅ Migrate 16 routes
3. ✅ Fix `/api/deals/export`

### Long Term (Next Quarter):
1. ✅ API versioning
2. ✅ Complete consolidation
3. ✅ Performance optimization

---

**Tayyorlagan:** Kiro AI Assistant  
**Sana:** 2026-01-26  
**Status:** Ready for Implementation
