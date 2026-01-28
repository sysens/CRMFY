# PDF Parse Import Fix ✅

## 🐛 Muammo

```
"(0, __TURBOPACK__imported__module__...).default) is not a function"
```

Next.js 16 (Turbopack) bilan `pdf-parse` (CommonJS module) import qilishda xatolik.

## 🔧 Yechim

### 1. Dynamic Import
```typescript
// ✅ TO'G'RI:
const pdfParse = await import('pdf-parse').then(mod => mod.default || mod);
const data = await pdfParse(pdfBuffer);
```

### 2. serverExternalPackages
`next.config.ts`'da allaqachon qo'shilgan:
```typescript
serverExternalPackages: ['pdf-parse']
```

## 🧪 Test

1. **Sahifani yangilang** (Ctrl+R)
2. **PDF fayl yuklang**
3. **Tekshirish tugmasini bosing**

### Kutilgan Natija:
```json
{
  "success": true,
  "extractedData": {
    "registrationNumber": "2026-11-0040386",
    "documentNumber": "FA9081227",
    "phone": "5010088801",
    "email": "informer@gmail.com"
  }
}
```

## 📝 Qo'shimcha

Agar hali ham xatolik bo'lsa:

### Option 1: pdf-parse'ni qayta o'rnatish
```bash
bun remove pdf-parse
bun add pdf-parse
```

### Option 2: Alternative library
```bash
bun add pdf.js-extract
```

## ✅ Status

- [x] Dynamic import qo'shildi
- [x] serverExternalPackages configured
- [x] Error handling improved

**Test qiling va natijani yuboring!** 🚀
