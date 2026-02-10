import Link from 'next/link'

export default function LandingPage() {
  return (
    <div className="flex flex-col min-h-screen bg-background text-foreground">
      <header className="px-4 lg:px-6 h-16 flex items-center border-b border-border">
        <Link className="flex items-center justify-center" href="/">
          <span className="font-bold text-2xl text-primary">CRM Pro</span>
        </Link>
          <nav className="ml-auto flex gap-4 sm:gap-6 items-center">
            <Link className="text-sm font-medium hover:underline underline-offset-4" href="/login">
              Kirish
            </Link>
          </nav>
      </header>
      <main className="flex-1">
        <section className="w-full py-12 md:py-24 lg:py-32 xl:py-48 bg-muted">
          <div className="container px-4 md:px-6 mx-auto text-center">
            <div className="space-y-4 max-w-3xl mx-auto">
              <h1 className="text-3xl font-bold tracking-tighter sm:text-4xl md:text-5xl lg:text-6xl/none">
                Sizning barcha mijozlaringiz bir joyda
              </h1>
              <p className="text-muted-foreground md:text-xl">
                CRM Pro orqali savdolaringizni tartibga soling, mijozlar bilan aloqalarni yaxshilang va biznesingizni yangi bosqichga olib chiqing.
              </p>
                <div className="flex flex-col gap-2 min-[400px]:flex-row justify-center mt-6">
                  <Link
                    className="inline-flex h-11 items-center justify-center rounded-md bg-primary px-8 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90"
                    href="/login"
                  >
                    Tizimga kirish
                  </Link>
                <Link
                  className="inline-flex h-11 items-center justify-center rounded-md border border-border bg-background px-8 text-sm font-medium shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground"
                  href="#pricing"
                >
                  Narxlar bilan tanishing
                </Link>
              </div>
            </div>
          </div>
        </section>
        
        <section id="features" className="w-full py-12 md:py-24 lg:py-32">
          <div className="container px-4 md:px-6 mx-auto">
            <h2 className="text-3xl font-bold text-center mb-12">Nima uchun CRM Pro?</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="p-6 border border-border rounded-lg shadow-sm bg-card">
                <h3 className="text-xl font-bold mb-2">Deal-larni boshqarish</h3>
                <p className="text-muted-foreground">Sotuv voronkasini kuzatib boring va har bir bitimni nazorat qiling.</p>
              </div>
              <div className="p-6 border border-border rounded-lg shadow-sm bg-card">
                <h3 className="text-xl font-bold mb-2">Kontaktlar bazasi</h3>
                <p className="text-muted-foreground">Mijozlaringiz haqida barcha ma'lumotlarni xavfsiz saqlang.</p>
              </div>
              <div className="p-6 border border-border rounded-lg shadow-sm bg-card">
                <h3 className="text-xl font-bold mb-2">Vazifalar va eslatmalar</h3>
                <p className="text-muted-foreground">Hech qachon muhim uchrashuv yoki qo'ng'iroqni o'tkazib yubormang.</p>
              </div>
            </div>
          </div>
        </section>

        <section id="pricing" className="w-full py-12 md:py-24 lg:py-32 bg-muted">
          <div className="container px-4 md:px-6 mx-auto">
            <h2 className="text-3xl font-bold text-center mb-12">Shaffof narxlar</h2>
            <div className="max-w-md mx-auto p-8 border border-border rounded-lg bg-card shadow-lg text-center">
              <h3 className="text-2xl font-bold mb-4">Professional Plan</h3>
              <p className="text-4xl font-bold mb-4">$49<span className="text-sm font-normal text-muted-foreground">/oy</span></p>
              <ul className="text-left space-y-3 mb-8">
                <li className="flex items-center">✓ Cheksiz kontaktlar</li>
                <li className="flex items-center">✓ Hamkorlikda ishlash</li>
                <li className="flex items-center">✓ Avtomatlashtirish</li>
                <li className="flex items-center">✓ Shaxsiy yordamchi</li>
              </ul>
              <p className="text-sm text-muted-foreground mb-6">Narxni yuzma-yuz kelishib, o'zingizga qulay usulda to'lang.</p>
              <Link
                className="inline-flex w-full h-11 items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90"
                href="https://t.me/your_telegram_handle"
              >
                Biz bilan bog'laning
              </Link>
            </div>
          </div>
        </section>
      </main>
      <footer className="flex flex-col gap-2 sm:flex-row py-6 w-full shrink-0 items-center px-4 md:px-6 border-t border-border font-sans">
        <p className="text-xs text-muted-foreground">© 2025 CRM Pro Inc. Barcha huquqlar himoyalangan.</p>
        <nav className="sm:ml-auto flex gap-4 sm:gap-6">
          <Link className="text-xs hover:underline underline-offset-4" href="/terms-of-service">
            Foydalanish shartlari
          </Link>
          <Link className="text-xs hover:underline underline-offset-4" href="/privacy-policy">
            Maxfiylik siyosati
          </Link>
        </nav>
      </footer>
    </div>
  )
}
