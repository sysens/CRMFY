# Randevu PDF Integration - Implementation Complete

## 📋 Qisqacha Ma'lumot

Turkiya e-ikamet randevu holatini PDF fayl orqali tekshirish funksiyasi muvaffaqiyatli implement qilindi. Clean Architecture tamoyillariga rioya qilgan holda, Service/Repository pattern va Dependency Injection yordamida yaratildi.

## ✅ Bajarilgan Ishlar

### 1. Backend Services (Service Layer)

#### 1.1 PDF Parser Service
**Fayl:** `lib/services/pdf/pdf-parser.service.ts`

- PDF'dan Turkiya ikamet arizasi ma'lumotlarini extract qilish
- Registration Number, Document Number, Phone, Email ni olish
- Validation funksiyasi
- Sentry monitoring integratsiyasi

#### 1.2 Randevu Service (Refactored)
**Fayllar:**
- `lib/services/randevu/randevu.service.ts` - Asosiy service
- `lib/services/randevu/session.service.ts` - Session boshqaruvi
- `lib/services/randevu/captcha.service.ts` - AI captcha yechish
- `lib/services/randevu/container.ts` - DI container setup
- `lib/services/randevu/index.ts` - Export file

**Xususiyatlar:**
- ✅ Hard-coded API key'lar environment variable'ga ko'chirildi
- ✅ Monolithic kod service'larga bo'lingan
- ✅ Dependency Injection (tsyringe) qo'shildi
- ✅ Proper error handling va Sentry integration
- ✅ Logger integration (pino)
- ✅ Rate limiting support
- ✅ Multiple API key rotation

### 2. API Endpoints

#### 2.1 Randevu PDF Check API
**Fayl:** `app/api/randevu/check-pdf/route.ts`

**Endpoint:** `POST /api/randevu/check-pdf`

**Request:**
```typescript
FormData {
  file: File (PDF)
  checkType: 'email' | 'phone'
}
```

**Response:**
```typescript
{
  success: boolean
  extractedData: {
    registrationNumber: string
    documentNumber: string
    phone?: string
    email?: string
  }
  checkType: 'email' | 'phone'
  randevuStatus?: {
    status?: string
    permitType?: string
    dates?: string
    pttBarcode?: string
  }
  error?: string
  attempts?: number
}
```

**Xususiyatlar:**
- ✅ Rate limiting (5 requests / 5 minutes per user)
- ✅ File validation (PDF only, max 10MB)
- ✅ Security scanning
- ✅ Proper error handling
- ✅ Sentry monitoring

### 3. Frontend Components

#### 3.1 Deal Modal - Randevu Upload
**Fayl:** `components/deals/components/RandevuPdfUpload.tsx`

**Xususiyatlar:**
- PDF fayl yuklash
- Fayl turi tanlash (Randevu / Boshqa)
- Tekshirish turi tanlash (Phone / Email)
- Real-time status ko'rsatish
- Extracted data display
- Error handling

**Integration:**
- `components/deals/components/DealPeopleSection.tsx` - Shaxslar bo'limiga qo'shildi

#### 3.2 Contact Modal - Randevu Upload
**Fayl:** `components/contacts/RandevuPdfUpload.tsx`

**Xususiyatlar:**
- Compact design (modal uchun optimallashtirilgan)
- Auto-fill phone va email
- Same functionality as deal modal

**Integration:**
- `components/contacts/ContactModal.tsx` - Contact yaratish/tahrirlash modaliga qo'shildi

### 4. Configuration

#### 4.1 Environment Variables
**Fayl:** `.env.example`

```bash
# Randevu Service (Turkey E-Ikamet)
# Multiple API keys separated by commas for rotation
OPENROUTER_API_KEYS=sk-or-v1-key1,sk-or-v1-key2,sk-or-v1-key3
```

## 🚀 Ishga Tushirish

### 1. Environment Setup

`.env` faylini yarating va quyidagi o'zgaruvchilarni qo'shing:

```bash
# OpenRouter API keys (vergul bilan ajratilgan)
OPENROUTER_API_KEYS=sk-or-v1-your-key-1,sk-or-v1-your-key-2

# App URL (captcha service uchun)
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

### 2. Dependencies Install

```bash
bun install
```

Kerakli package'lar allaqachon `package.json`da mavjud:
- `undici` - HTTP/2 client
- `sharp` - Image processing
- `node-html-parser` - HTML parsing
- `pdf-parse` - PDF text extraction
- `lru-cache` - Caching
- `p-retry` - Retry logic
- `tsyringe` - Dependency Injection

### 3. Prisma Generate

```bash
bun run prisma:generate
```

### 4. Run Development Server

```bash
bun run dev
```

## 📖 Foydalanish

### Deal Modal'da

1. Deal detail modal'ni oching
2. "Shaxslar" (People) bo'limida "PDF Yuklash" qismini toping
3. Fayl turini tanlang: **Randevu** yoki **Boshqa**
4. Agar Randevu tanlangan bo'lsa, tekshirish turini tanlang: **Telefon** yoki **Email**
5. PDF faylni yuklang
6. "Tekshirish" tugmasini bosing
7. Natijani ko'ring

### Contact Modal'da

1. Contact yaratish/tahrirlash modal'ni oching
2. "PDF Yuklash (Randevu)" qismini toping
3. Xuddi yuqoridagi qadamlarni bajaring
4. Agar muvaffaqiyatli bo'lsa, phone va email avtomatik to'ldiriladi

## 🏗️ Architecture

### Service Layer Structure

```
lib/services/
├── pdf/
│   └── pdf-parser.service.ts          # PDF parsing
└── randevu/
    ├── randevu.service.ts              # Main service
    ├── session.service.ts              # Session management
    ├── captcha.service.ts              # AI captcha solving
    ├── container.ts                    # DI container
    └── index.ts                        # Exports
```

### API Layer

```
app/api/
└── randevu/
    └── check-pdf/
        └── route.ts                    # PDF check endpoint
```

### Component Layer

```
components/
├── deals/
│   └── components/
│       ├── RandevuPdfUpload.tsx       # Deal modal component
│       └── DealPeopleSection.tsx      # Integration point
└── contacts/
    ├── RandevuPdfUpload.tsx           # Contact modal component
    └── ContactModal.tsx               # Integration point
```

## 🔒 Security Features

1. **Rate Limiting**: 5 requests per 5 minutes per user
2. **File Validation**: PDF only, max 10MB
3. **File Scanning**: Malware/virus check
4. **Environment Variables**: API keys in .env
5. **Error Handling**: Proper error messages, no sensitive data leak
6. **Sentry Monitoring**: All errors tracked

## 🎯 Performance Optimizations

1. **API Key Rotation**: Multiple keys for high availability
2. **Retry Logic**: Automatic retry on captcha failure (max 5 attempts)
3. **HTTP/2**: Using undici for better performance
4. **Caching**: LRU cache for sessions (not yet implemented in new version)
5. **Parallel Processing**: Ready for parallel captcha solving

## 📊 Monitoring

### Sentry Integration

- PDF parsing errors
- Randevu check failures
- API errors
- Breadcrumbs for debugging

### Logging (Pino)

- Session creation
- Captcha solving
- Login attempts
- Status retrieval
- All errors

## 🧪 Testing

### Manual Testing

1. **Test PDF**: `c:\Users\Zx\Desktop\EduCRM\Basvuru_Formu-Application_Form.pdf`
2. Test data:
   - Registration Number: 2026-11-0040386
   - Document Number: FA9081227
   - Phone: 5010088801
   - Email: (PDF'da mavjud bo'lsa)

### Test Scenarios

- ✅ PDF upload with phone check
- ✅ PDF upload with email check
- ✅ Invalid PDF (no data)
- ✅ Rate limiting
- ✅ API key rotation
- ✅ Error handling

## 🔄 Migration from Old Code

### Old Code Issues (randevu-optimized.ts)

❌ Hard-coded API keys
❌ Monolithic structure (1000+ lines)
❌ No dependency injection
❌ Inline types
❌ No proper error handling
❌ No rate limiting

### New Code Benefits

✅ Environment variables
✅ Modular services
✅ Dependency injection
✅ Proper types
✅ Comprehensive error handling
✅ Rate limiting
✅ Security scanning
✅ Monitoring integration

## 📝 Next Steps (Optional Improvements)

1. **Database Storage**: Randevu check natijalarini saqlash
2. **Caching**: Session va result caching
3. **Webhook**: Status o'zgarganda notification
4. **Batch Processing**: Ko'p PDF'larni bir vaqtda tekshirish
5. **Custom Fields**: Randevu ma'lumotlarini custom field'larga saqlash
6. **Analytics**: Randevu check statistikasi
7. **Queue System**: Bull/BullMQ bilan background processing

## 🐛 Known Issues

1. **API Limit**: OpenRouter free tier limit mavjud
2. **Captcha Accuracy**: AI captcha yechish 100% aniq emas
3. **Session Timeout**: Session 5 daqiqadan keyin expire bo'ladi

## 📚 Documentation

- [Randevu Variant Comparison](./RANDEVU_VARIANT_COMPARISON.md)
- [Randevu Refactoring Plan](./RANDEVU_REFACTORING_PLAN.md)
- [Randevu Integration Guide](./RANDEVU_INTEGRATION_GUIDE.md)
- [PDF Upload Analysis](./PDF_UPLOAD_ANALYSIS.md)

## 👥 Support

Muammolar yoki savollar bo'lsa:
1. Sentry dashboard'ni tekshiring
2. Server logs'ni ko'ring (pino)
3. Browser console'ni tekshiring
4. API response'ni debug qiling

---

**Status**: ✅ Implementation Complete
**Date**: 2026-01-27
**Version**: 1.0.0
