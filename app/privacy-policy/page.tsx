import Link from "next/link"
import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Maxfiylik siyosati",
  description: "EduCRM platformasining maxfiylik siyosati",
}

export default function PrivacyPolicyPage() {
  const updatedAt = "2026-02-10"

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto w-full max-w-4xl px-4 py-10 md:px-6 md:py-14">
        <div className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight md:text-4xl">Maxfiylik siyosati</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Oxirgi yangilangan sana: {updatedAt}
          </p>
        </div>

        <div className="space-y-8 text-sm leading-7 md:text-base">
          <section>
            <h2 className="text-xl font-semibold">1. Umumiy qoidalar</h2>
            <p className="mt-2 text-muted-foreground">
              Ushbu siyosat EduCRM xizmatidan foydalanganda qanday ma&apos;lumotlar yig&apos;ilishi,
              saqlanishi va qay tarzda ishlatilishini tushuntiradi.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">2. Qanday ma&apos;lumotlar yig&apos;iladi</h2>
            <p className="mt-2 text-muted-foreground">
              Biz akkaunt ma&apos;lumotlari (ism, email, telefon), CRM ichiga kiritilgan mijoz
              ma&apos;lumotlari, integratsiya ma&apos;lumotlari (masalan Instagram/Facebook/WhatsApp
              identifikatorlari) va texnik loglarni yig&apos;ishimiz mumkin.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">3. Ma&apos;lumotlardan foydalanish maqsadi</h2>
            <p className="mt-2 text-muted-foreground">
              Ma&apos;lumotlar platformani ishlatish, xabarlar oqimini ta&apos;minlash, xavfsizlikni
              oshirish, xizmat sifatini yaxshilash va texnik qo&apos;llab-quvvatlash uchun ishlatiladi.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">4. Uchinchi tomonlar bilan almashish</h2>
            <p className="mt-2 text-muted-foreground">
              Ma&apos;lumotlar faqat xizmatni taqdim etish uchun zarur bo&apos;lgan hollarda (masalan, Meta
              API, Telegram, bulut infratuzilmasi) va qonunchilik talabi mavjud bo&apos;lganda ulashilishi
              mumkin.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">5. Saqlash muddati va xavfsizlik</h2>
            <p className="mt-2 text-muted-foreground">
              Ma&apos;lumotlar xizmat ko&apos;rsatish uchun zarur muddat davomida saqlanadi. EduCRM
              ma&apos;lumotlarni himoya qilish uchun texnik va tashkiliy choralarni qo&apos;llaydi (kirishni
              cheklash, audit, shifrlash va monitoring).
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">6. Foydalanuvchi huquqlari</h2>
            <p className="mt-2 text-muted-foreground">
              Siz o&apos;zingizga tegishli ma&apos;lumotlarni ko&apos;rish, yangilash yoki o&apos;chirish bo&apos;yicha
              so&apos;rov yuborishingiz mumkin. Workspace ichidagi boshqaruv huquqlari kompaniya admini
              tomonidan belgilanadi.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">7. Cookie va texnik identifikatorlar</h2>
            <p className="mt-2 text-muted-foreground">
              Platforma autentifikatsiya, sessiya boshqaruvi va xavfsizlik uchun cookie hamda texnik
              identifikatorlardan foydalanishi mumkin.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold">8. Bog&apos;lanish</h2>
            <p className="mt-2 text-muted-foreground">
              Ushbu siyosat bo&apos;yicha savollar uchun:{" "}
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
