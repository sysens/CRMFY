# Randevu Service Refactoring Plan

## 🎯 Maqsad
`randevu-optimized.ts` faylini Clean Architecture tamoyillariga muvofiq qayta tuzish.

## 📋 Bosqichlar

### 1. Type Definitions (✅ Tayyor)
- `lib/types/randevu.d.ts` - mavjud
- Qo'shimcha type'lar kerak:
  - `SessionData`
  - `CaptchaSolveResult`
  - `RandevuConfig`

### 2. Service Layer
```
lib/services/randevu/
├── randevu.service.ts          # Asosiy service
├── session.service.ts          # Session management
├── captcha.service.ts          # Captcha solving
├── openrouter.service.ts       # AI API client
└── status.service.ts           # Status parsing
```

### 3. Repository Layer
```
lib/repositories/randevu/
├── randevu.repository.ts       # HTTP requests
└── cache.repository.ts         # Redis caching
```

### 4. Utils
```
lib/utils/randevu/
├── cookie-parser.ts            # Cookie utilities
├── html-parser.ts              # HTML parsing
└── image-processor.ts          # Sharp wrapper
```

### 5. Configuration
```typescript
// lib/config/randevu.config.ts
export const randevuConfig = {
  apiKeys: process.env.OPENROUTER_API_KEYS?.split(',') || [],
  baseUrl: 'https://e-ikamet.goc.gov.tr',
  parallelSessions: 1,
  cache: {
    ttl: 5 * 60 * 1000, // 5 minutes
    max: 100
  },
  retry: {
    attempts: 3,
    delay: 1000
  }
};
```

## 🔒 Xavfsizlik

### Environment Variables
```env
# .env.example
OPENROUTER_API_KEYS=sk-or-v1-xxx,sk-or-v1-yyy
RANDEVU_BASE_URL=https://e-ikamet.goc.gov.tr
RANDEVU_PARALLEL_SESSIONS=1
```

### Validation
- Zod schema bilan input validation
- Rate limiting
- Request sanitization

## 📊 Monitoring

### Sentry Integration
```typescript
import * as Sentry from '@sentry/node';

try {
  await randevuService.checkStatus(data);
} catch (error) {
  Sentry.captureException(error, {
    tags: { service: 'randevu' },
    extra: { applicationNo: data.basvuruNo }
  });
  throw error;
}
```

### Performance Tracking
```typescript
const transaction = Sentry.startTransaction({
  name: 'randevu.checkStatus',
  op: 'randevu'
});

const span = transaction.startChild({
  op: 'captcha.solve',
  description: 'AI Captcha Solving'
});

// ... code ...

span.finish();
transaction.finish();
```

## 🧪 Testing

### Unit Tests
```
lib/services/randevu/__tests__/
├── randevu.service.test.ts
├── captcha.service.test.ts
└── session.service.test.ts
```

### Integration Tests
```
e2e/randevu/
└── randevu-flow.spec.ts
```

## 📦 Dependencies

### Yangi dependencies
```json
{
  "zod": "^3.22.4",
  "ioredis": "^5.3.2"
}
```

### Mavjud dependencies (saqlanadi)
- undici
- sharp
- lru-cache
- p-retry
- node-html-parser

## 🚀 Migration Strategy

### Phase 1: Type Safety (1 kun)
1. Type definitions'ni to'ldirish
2. Inline type'larni olib tashlash
3. Import qilish

### Phase 2: Service Layer (2 kun)
1. Service class'larni yaratish
2. Dependency Injection qo'shish
3. Error handling yaxshilash

### Phase 3: Repository Layer (1 kun)
1. HTTP client'ni ajratish
2. Redis caching qo'shish
3. Cache invalidation

### Phase 4: Configuration (0.5 kun)
1. Environment variables
2. Config validation
3. Secrets management

### Phase 5: Monitoring (1 kun)
1. Sentry integration
2. Performance tracking
3. Logging

### Phase 6: Testing (2 kun)
1. Unit tests
2. Integration tests
3. E2E tests

## 📈 Expected Improvements

### Code Quality
- ✅ Type safety: 100%
- ✅ Test coverage: >80%
- ✅ Maintainability: A grade

### Performance
- ✅ Redis caching: -30% response time
- ✅ Connection pooling: -20% latency
- ✅ Parallel processing: maintained

### Security
- ✅ No hardcoded secrets
- ✅ Input validation
- ✅ Rate limiting

### Monitoring
- ✅ Error tracking
- ✅ Performance metrics
- ✅ Alerting

## 🎯 Success Criteria

1. ✅ Barcha type'lar to'g'ri
2. ✅ Service/Repository pattern
3. ✅ Dependency Injection
4. ✅ Environment variables
5. ✅ Sentry integration
6. ✅ Redis caching
7. ✅ Unit tests >80%
8. ✅ E2E tests
9. ✅ Documentation
10. ✅ Performance maintained

## 📝 Notes

- Hozirgi funksionallik saqlanadi
- Backward compatibility ta'minlanadi
- Migration bosqichma-bosqich amalga oshiriladi
- Har bir bosqichdan keyin testing
