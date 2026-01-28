# PDF Upload & Text Extraction Analysis

## 📋 Hozirgi Implementatsiya

### 1. Upload Flow

```
User → ContactModal → /api/upload → Inngest → PDF Parse → (Save skipped)
```

### 2. Asosiy Komponentlar

#### A. Frontend: `components/contacts/ContactModal.tsx`

**File Upload Field (line 238-279):**
```typescript
case 'file':
  const fileValue = value as { url: string; text: string } | null;
  const isUploading = uploadingFieldId === field.id;
  
  return (
    <div className="space-y-2">
      {fileValue?.url ? (
        // Yuklangan fayl ko'rsatish
        <div className="flex items-center justify-between">
          <a href={fileValue.url}>Fayl nomi</a>
          <button onClick={() => delete file}>X</button>
        </div>
      ) : (
        // Fayl yuklash input
        <input
          type="file"
          accept=".pdf,.png,.jpg,.jpeg"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            const formData = new FormData();
            formData.append('file', file);
            
            const res = await fetch('/api/upload', {
              method: 'POST',
              body: formData
            });
            
            const data = await res.json();
            // { url: string, text: string } saqlanadi
            setCustomValues(prev => ({ 
              ...prev, 
              [field.id]: { url: data.url, text: data.text } 
            }));
          }}
        />
      )}
    </div>
  );
```

**Key Points:**
- ✅ PDF va rasm fayllarni qabul qiladi
- ✅ Upload paytida loading state
- ✅ Yuklangan faylni ko'rsatadi va o'chirish mumkin
- ✅ `{ url, text }` formatida saqlanadi

#### B. Backend: `app/api/upload/route.ts`

**Upload Handler:**
```typescript
export const POST = withAuth(async (req, auth) => {
  // 1. Rate limiting
  const limiter = await rateLimit({
    key: `upload:${auth.user.id}:${ip}`,
    limit: 10,
    windowSeconds: 60,
  });

  // 2. File validation
  const file = formData.get("file") as File;
  
  // Size check (max 10MB)
  if (file.size > MAX_FILE_SIZE) {
    return NextResponse.json({ error: "File too large" }, { status: 400 });
  }

  // MIME type check
  const ALLOWED_MIME_TYPES = [
    "image/jpeg", "image/png", "image/gif", "image/webp",
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    // ...
  ];

  // 3. Security scan
  const scan = await scanFile(buffer, file.name);
  if (!scan.safe) {
    return NextResponse.json({ error: "Faylda xavf aniqlandi" }, { status: 400 });
  }

  // 4. Upload to storage
  const filename = `uploads/${auth.workspace?.id}/${Date.now()}-${sanitizedName}`;
  const url = await uploadFile(buffer, filename, file.type);

  // 5. Trigger PDF processing (Inngest)
  if (file.type === "application/pdf" && entityType && entityId) {
    await inngest.send({
      name: "crm/file.process-pdf",
      data: {
        workspaceId: auth.workspace.id,
        fileUrl: url,
        fileName: file.name,
        entityType: entityType as "contact" | "deal" | "lead",
        entityId,
        fieldDefinitionId: fieldDefinitionId || undefined,
      },
    });
  }

  return NextResponse.json({ 
    url, 
    processing: file.type === "application/pdf" 
  });
});
```

**Security Features:**
- ✅ Rate limiting (10 req/min per user)
- ✅ File size limit (10MB)
- ✅ MIME type validation
- ✅ Dangerous extension blocking (.html, .exe, .js, etc.)
- ✅ Virus/malware scanning
- ✅ Filename sanitization

#### C. Background Processing: `lib/server/inngest/functions.ts`

**PDF Text Extraction (line 165-205):**
```typescript
inngest.createFunction(
  { id: "process-pdf-file" },
  { event: "crm/file.process-pdf" },
  async ({ event, step }) => {
    const { workspaceId, fileUrl, fileName, entityType, entityId, fieldDefinitionId } = event.data;

    // 1. Extract text from PDF
    const extractedText = await step.run("extract-pdf-text", async () => {
      const response = await fetch(fileUrl);
      const buffer = Buffer.from(await response.arrayBuffer());

      try {
        const { createRequire } = await import("module");
        const require = createRequire(import.meta.url);
        const pdfModule = require("pdf-parse");

        if (typeof pdfModule === "function") {
          const data = await pdfModule(buffer);
          return data.text || "";
        }
        return "";
      } catch (err) {
        logger.error({ err }, "PDF extraction failed");
        return "";
      }
    });

    // 2. Save extracted text (CURRENTLY SKIPPED!)
    if (extractedText && fieldDefinitionId) {
      await step.run("save-extracted-text", async () => {
        logger.info(
          { workspaceId, entityType, entityId, fieldDefinitionId, textLength: extractedText.length }, 
          "PDF text extracted - CustomFieldValue save skipped (model not available)"
        );
        
        // ❌ MUAMMO: Bu yerda text saqlanmaydi!
        // Sabab: CustomFieldValue model'ga access yo'q
      });
    }

    return { success: true, textLength: extractedText.length };
  }
);
```

**Key Points:**
- ✅ `pdf-parse` library ishlatiladi
- ✅ Background job (Inngest)
- ✅ Retry mechanism (3 attempts)
- ✅ Concurrency control
- ❌ **MUAMMO:** Extracted text saqlanmaydi!

#### D. Search: `app/api/contacts/search/route.ts`

**Current Search Implementation:**
```typescript
export async function GET(req: NextRequest) {
  const { q, page, limit } = validation.data;
  
  if (!q) {
    // Return all contacts
  }

  // Full-text search
  const query = q.split(/\s+/).filter(Boolean).join(" | ");

  const contacts = await prisma.contact.findMany({
    where: {
      workspaceId: auth.workspace.id,
      archivedAt: null,
      OR: [
        { name: { search: query } },      // ✅ Name search
        { phone: { search: query } },     // ✅ Phone search
        { email: { search: query } },     // ✅ Email search
        // ❌ PDF text search YO'Q!
      ],
    },
  });

  return NextResponse.json({ contacts });
}
```

**Key Points:**
- ✅ Full-text search (PostgreSQL)
- ✅ Name, phone, email bo'yicha qidirish
- ❌ **MUAMMO:** PDF text bo'yicha qidirish yo'q!

## ❌ Muammolar

### 1. PDF Text Saqlanmaydi
```typescript
// lib/server/inngest/functions.ts (line 199)
logger.info("PDF text extracted - CustomFieldValue save skipped (model not available)")
```

**Sabab:** CustomFieldValue model'ga access yo'q yoki intentional skip

### 2. Search PDF Text'ni Ko'rmaydi
```typescript
// app/api/contacts/search/route.ts
OR: [
  { name: { search: query } },
  { phone: { search: query } },
  { email: { search: query } },
  // PDF text yo'q!
]
```

### 3. Frontend Text'ni Ko'rsatmaydi
```typescript
// components/contacts/ContactModal.tsx
const fileValue = value as { url: string; text: string } | null;

// ✅ url saqlanadi va ko'rsatiladi
// ❌ text saqlanadi lekin ko'rsatilmaydi va ishlatilmaydi
```

## ✅ Yechim

### Option 1: CustomFieldValue'da Saqlash (Recommended)

```typescript
// lib/server/inngest/functions.ts
if (extractedText && fieldDefinitionId) {
  await step.run("save-extracted-text", async () => {
    await prisma.customFieldValue.upsert({
      where: {
        workspaceId_entityType_entityId_fieldId: {
          workspaceId,
          entityType: entityType as CustomFieldEntityType,
          entityId,
          fieldId: fieldDefinitionId
        }
      },
      update: {
        valueText: extractedText, // ✅ Text saqlanadi
        valueJson: { url: fileUrl, text: extractedText }
      },
      create: {
        workspaceId,
        entityType: entityType as CustomFieldEntityType,
        entityId,
        fieldId: fieldDefinitionId,
        valueText: extractedText,
        valueJson: { url: fileUrl, text: extractedText }
      }
    });
  });
}
```

### Option 2: Alohida Table (Better for Large Text)

```prisma
// prisma/schema/document.prisma
model DocumentText {
  id          String   @id @default(cuid())
  workspaceId String
  entityType  String   // contact, deal, lead
  entityId    String
  fileUrl     String
  extractedText String @db.Text // ✅ Large text
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  @@unique([workspaceId, entityType, entityId, fileUrl])
  @@index([workspaceId, entityType, entityId])
  @@index([extractedText]) // Full-text search index
}
```

### Option 3: Search Enhancement

```typescript
// app/api/contacts/search/route.ts
const contacts = await prisma.contact.findMany({
  where: {
    workspaceId: auth.workspace.id,
    archivedAt: null,
    OR: [
      { name: { search: query } },
      { phone: { search: query } },
      { email: { search: query } },
      // ✅ PDF text search
      {
        customFields: {
          some: {
            valueText: { search: query }
          }
        }
      }
    ],
  },
});
```

## 🎯 Randevu Integration Uchun

Siz Randevu service'ni shu PDF upload qismiga o'xshash qilmoqchimisiz?

### Variant 1: Custom Field sifatida
```typescript
// Randevu ma'lumotlarini custom field'da saqlash
{
  type: 'file',
  label: 'Ikamet Arizasi',
  value: {
    url: 'https://e-ikamet.goc.gov.tr/...',
    text: 'Ariza holati: Onaylandı\nTur: Öğrenci İkamet İzni\n...',
    metadata: {
      basvuruNo: '2026-11-0040386',
      holat: 'Onaylandı',
      ikametIzniTuru: 'Öğrenci İkamet İzni',
      muddat: '01.01.2024 - 01.01.2025',
      pttBarkod: 'RB123456789TR'
    }
  }
}
```

### Variant 2: Alohida Entity
```prisma
model RandevuApplication {
  id              String   @id @default(cuid())
  workspaceId     String
  contactId       String
  basvuruNo       String
  holat           String?
  ikametIzniTuru  String?
  muddat          String?
  pttBarkod       String?
  lastChecked     DateTime @default(now())
  
  contact         Contact  @relation(fields: [contactId], references: [id])
  
  @@unique([workspaceId, contactId, basvuruNo])
}
```

Qaysi variantni tanlamoqchisiz?
