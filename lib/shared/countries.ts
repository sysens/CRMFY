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

/** ISO 3166-1 alpha-2. Intl.DisplayNames o'rniga ro'yxat: u muhitga qarab ZZ, EU, UK kabi kodlarni ham taniydi */
const COUNTRY_CODES: ReadonlySet<string> = new Set(
  `
  AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV
  BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES
  ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE
  IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY
  MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU
  NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM
  SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE
  VG VI VN VU WF WS YE YT ZA ZM ZW
  `
    .trim()
    .split(/\s+/)
)

export function isCountryCode(value: string): boolean {
  return COUNTRY_CODES.has(value)
}
