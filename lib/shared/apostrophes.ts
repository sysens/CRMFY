/** O' va G' harflarida uchraydigan apostroflarning hammasi. Client va server qidiruvi uchun umumiy */
export const APOSTROPHE_PATTERN = /['\u02BB\u02BC\u2018\u2019`]/g

/** Brauzerdagi qidiruv uchun: harf katta-kichikligi va apostrof turi farq qilmasin ("Gʻulom" = "g'ulom") */
export function toSearchText(value: string): string {
  return value.toLocaleLowerCase("uz-UZ").replace(APOSTROPHE_PATTERN, "'")
}
