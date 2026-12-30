import Link from "next/link"
import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Foydalanish shartlari",
  description: "CRMFY foydalanish shartlari (Terms of Service)",
}

export default function TermsOfServicePage() {
  const updatedAt = "2026-02-10"

  return (
    <main className="min-h-screen bg-neutral-50 dark:bg-neutral-950 text-neutral-950 dark:text-neutral-50">
      <div className="mx-auto w-full max-w-4xl px-4 py-10 md:px-6 md:py-14">
        <div className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight md:text-4xl">Foydalanish shartlari</h1>
          <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">
            Oxirgi yangilangan sana: {updatedAt}
          </p>
        </div>

        <div className="space-y-8 text-sm leading-7 md:text-base">
          <section>
            <h2 className="text-xl font-semibold">1. Shartlarni qabul qilish</h2>
            <p className="mt-2 text-neutral-500 dark:text-neutral-400">
              CRMFY&apos;dan foydalanish orqali siz ushbu shartlarga rozilik bildirasiz.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">2. Xizmat tavsifi</h2>
            <p className="mt-2 text-neutral-500 dark:text-neutral-400">
              CRMFY mijozlar bilan ishlash, lead/deal boshqaruvi va ko&apos;p kanalli xabarlashuv
              integratsiyalarini taqdim etuvchi CRM platformadir.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">3. Akkaunt va javobgarlik</h2>
            <p className="mt-2 text-neutral-500 dark:text-neutral-400">
              Foydalanuvchi login ma&apos;lumotlari maxfiyligini saqlashi shart. Workspace ichidagi
              foydalanuvchi rollari va ruxsatlari kompaniya admini tomonidan boshqariladi.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">4. Taqiqlangan foydalanish</h2>
            <p className="mt-2 text-neutral-500 dark:text-neutral-400">
              Qonunga zid faoliyat, spam, firibgarlik, tizimga zarar yetkazish, ruxsatsiz kirish
              yoki uchinchi tomon huquqlarini buzish qat&apos;iyan taqiqlanadi.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">5. Uchinchi tomon servislar</h2>
            <p className="mt-2 text-neutral-500 dark:text-neutral-400">
              Instagram, Facebook, WhatsApp va boshqa integratsiyalar uchinchi tomon qoidalari asosida
              ishlaydi. Ularning API cheklovlari va narxlari alohida qo&apos;llaniladi.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">6. Xizmatdagi o&apos;zgarishlar</h2>
            <p className="mt-2 text-neutral-500 dark:text-neutral-400">
              CRMFY funksiyalar, tariflar va texnik parametrlarni yangilash huquqini saqlab qoladi.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">7. Javobgarlikni cheklash</h2>
            <p className="mt-2 text-neutral-500 dark:text-neutral-400">
              Xizmatdan foydalanish natijasidagi bilvosita zararlar bo&apos;yicha javobgarlik amaldagi
              qonunchilik doirasida cheklanadi.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">8. Bog&apos;lanish</h2>
            <p className="mt-2 text-neutral-500 dark:text-neutral-400">
              Shartlar bo&apos;yicha savollar uchun:{" "}
              <a className="underline underline-offset-4" href="mailto:support@crmfy.uz">
                support@crmfy.uz
              </a>
            </p>
          </section>
        </div>

        <div className="mt-10">
          <Link className="text-sm underline underline-offset-4" href="/">
            Bosh sahifaga qaytish
          </Link>
        </div>
      </div>
    </main>
  )
}
