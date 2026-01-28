# Deal Modal Loading Issue - Debug Guide

## 🐛 Muammo

Modal ochilganda faqat "Ma'lumotlar yuklanmoqda" ko'rsatiladi va ma'lumotlar hech qachon yuklanmaydi.

## 🔍 Debug Qo'shildi

### Console Log'lar

Quyidagi log'lar console'da ko'rinishi kerak:

```
[useDealData] useEffect triggered: { dealId: "xxx" }
[useDealData] fetchDeal called: { currentDealId: "xxx", isMounted: true, fetchInProgress: false }
[useDealData] Finally block: { currentRequestId: 1, latestRequestId: 1, isMounted: true, willSetLoadingFalse: true }
```

## 🧪 Test Qilish

1. **Browser console'ni oching** (F12)
2. **Deal'ga bosing**
3. **Console log'larni kuzating**

### Kutilgan Natija:
```javascript
// 1. useEffect ishga tushadi
[useDealData] useEffect triggered: { dealId: "cmkwv4f940007jr04xki86knf" }

// 2. fetchDeal chaqiriladi
[useDealData] fetchDeal called: {
  currentDealId: "cmkwv4f940007jr04xki86knf",
  isMounted: true,
  fetchInProgress: false
}

// 3. Finally block ishga tushadi
[useDealData] Finally block: {
  currentRequestId: 1,
  latestRequestId: 1,
  isMounted: true,
  willSetLoadingFalse: true  // ✅ Bu true bo'lishi kerak!
}
```

### Agar Muammo Bo'lsa:

#### Scenario 1: fetchDeal chaqirilmaydi
```javascript
[useDealData] useEffect triggered: { dealId: "xxx" }
[useDealData] Early return - conditions not met
```
**Sabab:** `isMountedRef`, `dealIdRef` yoki `fetchInProgressRef` noto'g'ri

#### Scenario 2: Finally block ishlamaydi
```javascript
[useDealData] fetchDeal called: { ... }
// Finally block log'i yo'q
```
**Sabab:** Fetch error yuz berdi va catch block'da return qilindi

#### Scenario 3: willSetLoadingFalse = false
```javascript
[useDealData] Finally block: {
  currentRequestId: 1,
  latestRequestId: 2,  // ❌ Farq bor!
  willSetLoadingFalse: false
}
```
**Sabab:** Yangi request boshlanib, eski request ignore qilindi

## 🔧 Potensial Muammolar

### 1. API Endpoint Xatosi
```javascript
// Console'da qidiring:
Failed to fetch
HTTP error! status: 404
```

### 2. CORS Xatosi
```javascript
Access to fetch at '...' has been blocked by CORS policy
```

### 3. Timeout
```javascript
// 30 soniyadan keyin:
AbortError
```

### 4. Race Condition
```javascript
// Bir nechta request ketma-ket:
[useDealData] fetchDeal called: { currentDealId: "123" }
[useDealData] fetchDeal called: { currentDealId: "456" }
[useDealData] Finally block: { currentRequestId: 1, latestRequestId: 2, willSetLoadingFalse: false }
```

## 📊 Network Tab Tekshiruvi

1. **Network tab'ni oching** (F12 → Network)
2. **Deal'ga bosing**
3. **Quyidagi request'larni qidiring:**

```
GET /api/deals/[dealId]
GET /api/custom-field-definitions?entityType=deal
GET /api/pipelines/[pipelineId]/stages
```

### Har bir request uchun tekshiring:
- ✅ Status: 200 OK
- ✅ Response: JSON data
- ✅ Time: < 30s

## 🎯 Keyingi Qadamlar

Console log'larni yuboring va men aniq muammoni topaman!

### Log Format:
```
1. useEffect log
2. fetchDeal log
3. Finally block log
4. Network tab screenshot (agar mumkin bo'lsa)
```
