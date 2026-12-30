/** Universitet davlati erkin matn: bitta davlatning turli yozilishlari shu yerda bitta nomga keltiriladi. */
const KNOWN_COUNTRIES = [
  { name: "Turkiya", flag: "🇹🇷", aliases: ["turkey", "turkiye"] },
  { name: "AQSh", flag: "🇺🇸", aliases: ["usa", "us", "united states", "united states of america", "amerika"] },
  { name: "O'zbekiston", flag: "🇺🇿", aliases: ["uzbekistan"] },
  { name: "Avstraliya", flag: "🇦🇺", aliases: ["australia"] },
  { name: "Kanada", flag: "🇨🇦", aliases: ["canada"] },
  { name: "Germaniya", flag: "🇩🇪", aliases: ["germany"] },
  { name: "Buyuk Britaniya", flag: "🇬🇧", aliases: ["britaniya", "uk", "united kingdom", "great britain", "angliya", "england"] },
] as const

function toKey(value: string): string {
  // Harf ustidagi belgilar, apostroflar va nuqtalar solishtirishga ta'sir qilmaydi (Türkiye, O‘zbekiston, U.S.A.)
  return value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f'`‘’ʻʼ.]/g, "")
}

const COUNTRY_BY_KEY = new Map(
  KNOWN_COUNTRIES.flatMap((country) =>
    [country.name, ...country.aliases].map((alias) => [toKey(alias), country] as const)
  )
)

export function resolveCountry(value: string): { name: string; flag: string } {
  const known = COUNTRY_BY_KEY.get(toKey(value))
  return known ? { name: known.name, flag: known.flag } : { name: value.trim(), flag: "🌐" }
}
