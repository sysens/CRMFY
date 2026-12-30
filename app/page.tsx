import Image from "next/image"
import Link from "next/link"
import type { ReactNode } from "react"
import ThemeToggle from "@/components/ThemeToggle"
import HeroPreviewSwap from "@/components/landing/HeroPreviewSwap"
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@/components/ui/accordion"
import { AiFillInstagram, AiFillTikTok } from "react-icons/ai";
import { SiFacebook, SiTelegram  } from "react-icons/si";
import { IoLogoWhatsapp } from "react-icons/io";

const valueCards = [
  {
    title: "Ko'p kanalli Inbox",
    description:
      "Instagram, Facebook, WhatsApp, Telegram va TikTokdan kelgan xabarlarni bitta Inbox ichida boshqaring.",
  },
  {
    title: "Har qanday soha uchun",
    description:
      "Savdo, xizmat ko'rsatish, ko'chmas mulk, B2B yoki ta'lim — soha presetini tanlang va kerakli modullarni yoqing.",
  },
  {
    title: "Operatsion boshqaruv",
    description:
      "Vazifalar, analitika, hisobotlar, workflow va xodim rollari orqali jamoa ishini standartlashtiring.",
  },
]

const workflowSteps = [
  {
    title: "Workspace va jamoani sozlang",
    description: "Kompaniya workspace yarating, xodimlarni taklif qiling va rollarni taqsimlang.",
  },
  {
    title: "CRM strukturani tayyorlang",
    description: "Voronka, bosqich, lid manbasi, custom maydonlar va avtomatik qoidalarni belgilang.",
  },
  {
    title: "Kanal va jarayonlarni ishga tushiring",
    description: "Messengerlar va telefoniyani ulang, lid va bitim oqimini boshqaring, xabarlarni CRM ichidan yuriting.",
  },
]

const moduleCards = [
  {
    title: "Inbox",
    description: "Telegram, WhatsApp, Instagram, Facebook va TikTok chatlarini bitta joyda boshqaring.",
  },
  {
    title: "Bitimlar",
    description: "Voronkalar, bosqichlar, drag-drop va avtomatlashtirish bilan savdo jarayonini yuriting.",
  },
  {
    title: "Kontaktlar",
    description: "Kontaktlar bazasi, identifikatorlar, manbalar va arxivni bitta CRM ichida ushlang.",
  },
  {
    title: "Vazifalar va avtomatlashtirish",
    description: "Bosqich robotlari, biznes-jarayonlar, eslatmalar va SLA bilan jamoa ishini tartibga soling.",
  },
  {
    title: "Soha modullari",
    description: "Ixtiyoriy modullar: masalan, ta'lim konsaltingi uchun universitetlar, arizalar va viza jarayoni.",
  },
  {
    title: "Analitika",
    description: "Dashboard, KPI, hisobot va workflow bilan qaror qabul qilishni tezlashtiring.",
  },
]

const socLogos = [
  {
    node: <AiFillInstagram className="hover:text-pink-500" />,
    title: "Instagram",
    href: "https://instagram.com",
  },
  {
    node: <SiFacebook className="hover:text-[#1877F2]" />,
    title: "Facebook",
    href: "https://facebook.com",
  },
  {
    node: <IoLogoWhatsapp className="hover:text-[#25D366]" />,
    title: "WhatsApp",
    href: "https://whatsapp.com",
  },
  {
    node: <SiTelegram className="hover:text-[#0088cc]" />,
    title: "Telegram",
    href: "https://telegram.org",
  },
  {
    node: <AiFillTikTok className="hover:text-[#524c4c]" />,
    title: "TikTok",
    href: "https://tiktok.com",
  },
]

const tariffFeatures = [
  "Inbox, kontaktlar, bitimlar va lidlar",
  "Telefoniya, omnikanal inbox va webformalar",
  "Asosiy analitika va jamoa boshqaruvi",
  "Bosqich robotlari va biznes-jarayonlar",
  "Ixtiyoriy soha modullari (ta'lim konsaltingi va boshqalar)",
  "Avtomatik hisobotlar yaratish",
  "Filial/bo'lim/rol bo'yicha kengaytirilgan boshqaruv",
]

const faqItems = [
  {
    id: 1,
    question: "CRMFY faqat Inbox uchunmi?",
    answer:
      "Yo'q. Inboxdan tashqari lidlar, bitimlar, kontaktlar, vazifalar, telefoniya, hisobot va workflow modullari ham bor.",
  },
  {
    id: 2,
    question: "CRMFY mening sohamga mos keladimi?",
    answer:
      "Ha. Ro'yxatdan o'tishda sohangizni tanlaysiz — voronka bosqichlari shunga moslab yaratiladi. Sohaga xos qo'shimcha modullar (masalan, ta'lim konsaltingi uchun universitetlar va arizalar) sozlamalarda yoqiladi.",
  },
  {
    id: 3,
    question: "Jamoa va ruxsatlarni boshqarish mumkinmi?",
    answer:
      "Ha. Admin xodimlarni taklif qiladi, rollar/ruxsatlarni belgilaydi, filial va bo'limlar bo'yicha ishlashni sozlaydi.",
  },
  {
    id: 4,
    question: "Tariflar qanday belgilanadi?",
    answer: "Tariflar kompaniya hajmi va ehtiyojga qarab individual kelishiladi.",
  },
]

const DEFAULT_SALES_CONTACT_URL = "mailto:support@crmfy.uz"
const salesContactUrl = process.env.NEXT_PUBLIC_CONTACT_URL?.trim() || DEFAULT_SALES_CONTACT_URL

function SalesContactLink({
  className,
  children,
}: {
  className: string
  children: ReactNode
}) {
  const isProtocolLink = /^[a-z][a-z0-9+.-]*:/i.test(salesContactUrl)
  const isExternalHttpLink = /^https?:\/\//i.test(salesContactUrl)

  if (isProtocolLink || isExternalHttpLink) {
    return (
      <a
        href={salesContactUrl}
        className={className}
        rel={isExternalHttpLink ? "noreferrer" : undefined}
        target={isExternalHttpLink ? "_blank" : undefined}
      >
        {children}
      </a>
    )
  }

  return (
    <Link href={salesContactUrl} className={className}>
      {children}
    </Link>
  )
}

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950 text-neutral-950 dark:text-neutral-50">
      <header className="sticky top-0 z-40 border-b border-border/40 bg-neutral-50/70 dark:bg-neutral-950/70 shadow-sm backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center px-4 md:px-6">
          <Link className="flex items-center gap-2 font-black text-2xl tracking-tight text-orange-500" href="/">
            <Image src="/logo.png" alt="CRMFY" width={32} height={32} className="w-8 h-8" />
            <span>CRMFY</span>
          </Link>
          <nav className="ml-auto flex items-center gap-3 sm:gap-4">
            <Link className="hidden text-sm text-neutral-500 dark:text-neutral-400 transition-colors hover:text-neutral-950 dark:hover:text-neutral-50 sm:inline" href="#imkoniyatlar">
              Imkoniyatlar
            </Link>
            <Link className="hidden text-sm text-neutral-500 dark:text-neutral-400 transition-colors hover:text-neutral-950 dark:hover:text-neutral-50 sm:inline" href="#modullar">
              Modullar
            </Link>
            <Link className="hidden text-sm text-neutral-500 dark:text-neutral-400 transition-colors hover:text-neutral-950 dark:hover:text-neutral-50 sm:inline" href="#jarayon">
              Jarayon
            </Link>
            <Link className="hidden text-sm text-neutral-500 dark:text-neutral-400 transition-colors hover:text-neutral-950 dark:hover:text-neutral-50 sm:inline" href="#narx">
              Narxlar
            </Link>     
            <ThemeToggle />
            <Link
              className="inline-flex h-10 items-center justify-center rounded-md bg-orange-500 px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-orange-500/90"
              href="/login"
            >
              Kirish
            </Link>
          </nav>
        </div>
        </header>

        <main>
        <section className="relative -mt-16 overflow-hidden border-b border-border/60 bg-neutral-50 dark:bg-neutral-950 pt-16">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,hsl(var(--primary)/0.12),transparent_55%)]" />
          <div className="relative z-10 mx-auto grid w-full max-w-7xl grid-cols-1 gap-10 px-4 py-16 md:px-6 md:py-24 lg:grid-cols-2 lg:py-28">
            <div className="relative">
              <h1 className="mt-5 text-4xl font-extrabold tracking-tight sm:text-5xl lg:text-6xl">
                Chatlar, bitimlar va mijozlarni bir joyda boshqaring
              </h1>
              <p className="mt-5 max-w-xl text-base text-neutral-500 dark:text-neutral-400 sm:text-lg">
                CRMFY nafaqat inbox, balki savdo voronkalari, telefoniya, vazifalar, avtomatlashtirish,
                analitika va soha modullarini bitta tizimda markazlashtiradi.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link
                  className="inline-flex h-11 items-center justify-center rounded-md bg-orange-500 px-8 text-sm font-semibold text-white shadow transition-colors hover:bg-orange-500/90"
                  href="/register"
                >
                  Hozir boshlash
                </Link>
                <Link
                  className="inline-flex h-11 items-center justify-center rounded-md border border-border bg-neutral-50 px-8 text-sm font-semibold transition-colors hover:bg-neutral-200 dark:bg-neutral-800"
                  href="#narx"
                >
                  Tariflarni ko'rish
                </Link>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-neutral-500 dark:text-neutral-400">
                <span className="font-medium">Huquqiy hujjatlar:</span>
                <Link className="underline underline-offset-4 hover:text-neutral-950 dark:hover:text-neutral-50" href="/terms-of-service">
                  Foydalanish shartlari
                </Link>
                <Link className="underline underline-offset-4 hover:text-neutral-950 dark:hover:text-neutral-50" href="/privacy-policy">
                  Maxfiylik siyosati
                </Link>
              </div>
            </div>

            <HeroPreviewSwap />

          </div>
        </section>

        <section id="imkoniyatlar" className="mx-auto w-full max-w-7xl px-4 py-14 md:px-6 md:py-20">
          <div className="mb-10 text-center">
            <h2 className="text-3xl font-bold tracking-tight md:text-4xl">Nima uchun CRMFY?</h2>
            <p className="mx-auto mt-3 max-w-2xl text-neutral-500 dark:text-neutral-400">
              Platforma front-office (xabarlar, qo'ng'iroqlar) va back-office (bitimlar, vazifalar, hisobotlar) ishlarini birlashtirib,
              jamoa ishini tez va nazorat qilinadigan holatga olib keladi.
            </p>
          </div>
          <div className="grid gap-5 md:grid-cols-3">
            {valueCards.map((card) => (
              <article key={card.title} className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-6 shadow-sm">
                <h3 className="text-xl font-semibold">{card.title}</h3>
                <p className="mt-3 text-sm leading-6 text-neutral-500 dark:text-neutral-400">{card.description}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="modullar" className="border-y border-border/60 bg-neutral-200/45 dark:bg-neutral-800/45">
          <div className="mx-auto w-full max-w-7xl px-4 py-14 md:px-6 md:py-20">
            <div className="mb-10 text-center">
              <h2 className="text-3xl font-bold tracking-tight md:text-4xl">Loyihadagi asosiy modullar</h2>
              <p className="mx-auto mt-3 max-w-3xl text-neutral-500 dark:text-neutral-400">
                CRMFY ichida amalda ishlayotgan biznes funksiyalar. Bu bo'limlar tizimdagi real modullar asosida
                ko'rsatilgan.
              </p>
            </div>
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {moduleCards.map((card) => (
                <article key={card.title} className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-5 shadow-sm">
                  <h3 className="text-lg font-semibold">{card.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-neutral-500 dark:text-neutral-400">{card.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="jarayon" className="border-y border-border/60 bg-neutral-200/45 dark:bg-neutral-800/45">
          <div className="mx-auto w-full max-w-7xl px-4 py-14 md:px-6 md:py-20">
            <div className="mb-10 text-center">
              <h2 className="text-3xl font-bold tracking-tight md:text-4xl">Qanday ishlaydi?</h2>
              <p className="mx-auto mt-3 max-w-2xl text-neutral-500 dark:text-neutral-400">
                Tizimga kirishdan boshlab kundalik operatsiyalar to'liq CRM ichida yuritiladigan ish oqimi.
              </p>
            </div>
            <div className="grid gap-5 md:grid-cols-3">
              {workflowSteps.map((step, index) => (
                <article key={step.title} className="rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900 p-6">
                  <div className="mb-4 inline-flex h-8 w-8 items-center justify-center rounded-full bg-orange-500/15 text-sm font-bold text-orange-500">
                    {index + 1}
                  </div>
                  <h3 className="text-lg font-semibold">{step.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-neutral-500 dark:text-neutral-400">{step.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-7xl px-4 py-14 md:px-6 md:py-20">
          <div className="rounded-2xl border border-border p-6 md:p-10">
            <h2 className="text-2xl text-center font-bold tracking-tight md:text-3xl">Qo'llab-quvvatlanadigan kanallar</h2>
            <p className="mt-2 mb-4 text-sm text-neutral-500 dark:text-neutral-400 text-center">
              Siz ishlatadigan asosiy messenger va ijtimoiy tarmoqlarni CRMFYga ulash mumkin.
            </p>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {socLogos.map((logo) => (
                <a
                  key={logo.title}
                  href={logo.href}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-3 rounded-xl border border-border bg-neutral-50 px-4 py-4 text-sm font-medium transition-colors hover:bg-neutral-200 dark:bg-neutral-800"
                >
                  <span className="text-2xl text-orange-500">{logo.node}</span>
                  <span>{logo.title}</span>
                </a>
              ))}
            </div>
          </div>
        </section>

        <section id="narx" className="border-y border-border/60 bg-neutral-200/45 dark:bg-neutral-800/45">
          <div className="mx-auto w-full max-w-7xl px-4 py-14 md:px-6 md:py-20">
            <div className="mb-10 text-center">
              <h2 className="text-3xl font-bold tracking-tight md:text-4xl">Tariflar</h2>
              <p className="mx-auto mt-3 max-w-2xl text-neutral-500 dark:text-neutral-400">
                Kompaniya hajmi, xodimlar soni va kerakli modullar to'plamiga qarab optimal paket tanlanadi.
              </p>
            </div>

            <div className="grid gap-6 md:grid-cols-3 md:gap-8 justify-items-center">
              {/* 1: Oylik — 3 kishi, 3 oy oldindan 150$ */}
              <article className="flex min-h-105 w-full max-w-sm flex-col overflow-hidden rounded-3xl border border-border bg-neutral-50/85 dark:bg-neutral-900/65 shadow-xl shadow-black/5 dark:shadow-black/20">
                <div className="px-8 pt-8 pb-6">
                  <p className="inline-flex items-center gap-2 rounded-full bg-orange-500/10 px-3 py-1 text-xs font-medium text-orange-500">
                    Oylik
                  </p>
                  <h3 className="mt-4 text-2xl font-bold tracking-tight">Oylik to'lov</h3>
                  <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">
                    3 kishi uchun 3 oylik oldindan to'lov. Keyingi oylar xodimlar soniga qarab hisoblanadi.
                  </p>
                  <ul className="mt-6 space-y-2 text-sm text-neutral-500 dark:text-neutral-400">
                    {tariffFeatures.map((text) => (
                      <li key={text} className="flex items-start gap-2">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500" />
                        <span>{text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="mt-auto flex items-center justify-between border-t border-border/60 bg-orange-500 px-8 py-5 text-white">
                  <div>
                    <p className="text-2xl font-bold tracking-tight">50$ <span className="text-base font-normal opacity-90">/ oy</span></p>
                    <p className="text-xs opacity-90">3 oy oldindan: 150$</p>
                  </div>
                  <SalesContactLink className="inline-flex items-center justify-center rounded-full bg-neutral-50 dark:bg-neutral-950 px-5 py-2 text-sm font-semibold text-orange-500 shadow-sm transition-colors hover:bg-neutral-50">
                    Aloqa
                  </SalesContactLink>
                </div>
              </article>

              {/* 2: 3 oyga 150$ */}
              <article className="flex min-h-105 w-full max-w-sm flex-col overflow-hidden rounded-3xl border border-border bg-neutral-50/85 dark:bg-neutral-900/65 shadow-xl shadow-black/5 dark:shadow-black/20">
                <div className="px-8 pt-8 pb-6">
                  <p className="inline-flex items-center gap-2 rounded-full bg-orange-500/10 px-3 py-1 text-xs font-medium text-orange-500">
                    3 oy
                  </p>
                  <h3 className="mt-4 text-2xl font-bold tracking-tight">3 oylik to'lov</h3>
                  <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">
                    Bir martalik 3 oy uchun to'lov. Barcha imkoniyatlar bir xil.
                  </p>
                  <ul className="mt-6 space-y-2 text-sm text-neutral-500 dark:text-neutral-400">
                    {tariffFeatures.map((text) => (
                      <li key={text} className="flex items-start gap-2">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500" />
                        <span>{text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="mt-auto flex items-center justify-between border-t border-border/60 bg-orange-500 px-8 py-5 text-white">
                  <div>
                    <p className="text-2xl font-bold tracking-tight">150$</p>
                    <p className="text-xs opacity-90">3 oy davomida</p>
                  </div>
                  <SalesContactLink className="inline-flex items-center justify-center rounded-full bg-neutral-50 dark:bg-neutral-950 px-5 py-2 text-sm font-semibold text-orange-500 shadow-sm transition-colors hover:bg-neutral-50">
                    Aloqa
                  </SalesContactLink>
                </div>
              </article>

              {/* 3: Bir martalik 2100$ */}
              <article className="flex min-h-105 w-full max-w-sm flex-col overflow-hidden rounded-3xl border border-orange-500/30 bg-neutral-50/85 dark:bg-neutral-900/65 shadow-xl shadow-black/5 dark:shadow-black/20">
                <div className="px-8 pt-8 pb-6">
                  <p className="inline-flex items-center gap-2 rounded-full bg-orange-500/10 px-3 py-1 text-xs font-medium text-orange-500">
                    Business
                  </p>
                  <h3 className="mt-4 text-2xl font-bold tracking-tight">Bir martalik tarif</h3>
                  <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">
                    Ko'proq operator, murakkab jarayon va nazorat talab qiladigan jamoalar uchun kengaytirilgan paket.
                  </p>
                  <ul className="mt-6 space-y-2 text-sm text-neutral-500 dark:text-neutral-400">
                    {tariffFeatures.map((text) => (
                      <li key={text} className="flex items-start gap-2">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500" />
                        <span>{text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="mt-auto flex items-center justify-between border-t border-border/60 bg-orange-500 px-8 py-5 text-white">
                  <div>
                    <p className="text-2xl font-bold tracking-tight">2100$</p>
                    <p className="text-xs opacity-90">To'lov bir marta amalga oshiriladi</p>
                  </div>
                  <SalesContactLink className="inline-flex items-center justify-center rounded-full bg-neutral-50 dark:bg-neutral-950 px-5 py-2 text-sm font-semibold text-orange-500 shadow-sm transition-colors hover:bg-neutral-50">
                    Aloqa
                  </SalesContactLink>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-7xl px-4 py-14 md:px-6 md:py-20">
          <div className="mb-10 text-center">
            <h2 className="text-3xl font-bold tracking-tight md:text-4xl">Ko'p so'raladigan savollar</h2>
          </div>
          <div className="mx-auto max-w-3xl">
            <Accordion type="single" collapsible>
              {faqItems.map((item) => (
                <AccordionItem key={item.id} value={item.id.toString()}>
                  <AccordionTrigger className="text-base font-semibold">
                    {item.question}
                  </AccordionTrigger>
                  <AccordionContent className="text-sm leading-6 text-neutral-500 dark:text-neutral-400">
                    {item.answer}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </section>
        
      </main>

      <footer className="border-t border-border/70 bg-neutral-200/30 dark:bg-neutral-800/30">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-4 py-6 text-sm md:flex-row md:items-center md:px-6">
          <p className="text-neutral-500 dark:text-neutral-400">© 2026 CRMFY. Barcha huquqlar himoyalangan.</p>
          <div className="md:ml-auto flex items-center gap-4">
            <Link className="text-neutral-500 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-50 hover:underline" href="/terms-of-service">
              Foydalanish shartlari
            </Link>
            <Link className="text-neutral-500 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-50 hover:underline" href="/privacy-policy">
              Maxfiylik siyosati
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
