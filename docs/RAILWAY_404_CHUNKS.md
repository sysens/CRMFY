# Railway loglaridagi 404 chunk xabarlari

Railway (yoki boshqa production) loglarida `/_next/static/chunks/*.js.map` uchun **404 Not Found** ko‘rinsa, bu **kutilgan** holat.

## Nima uchun 404?

- **`.js.map`** — JavaScript **source map** fayllari. Ular minified/bundled kodni asl manbaga bog‘lash uchun ishlatiladi (brauzer devtools’da asl kodni ko‘rsatish).
- Ko‘p production deploylarda source map’lar **serverga yuklanmaydi**:
  - Deploy hajmini kichiklashtirish
  - Asl manba kodini public qilmaslik (ixtiyoriy)
- Brauzer yoki devtools `*.js.map` ni avtomatik so‘raydi; serverda bo‘lmasa 404 qaytadi.

## Ta’siri

- **Ilova ishlashiga ta’sir qilmaydi.** Faqat production’da brauzerda “original source” orqali debug qilish qiyinlashadi.
- Xohlasangiz, `next.config.js` da `productionBrowserSourceMaps: true` qilib source map’larni deploy qilish mumkin (hajm oshadi).

## Xulosa

Bunday 404’lar **xato emas**, tuzatish talab qilinmaydi.
