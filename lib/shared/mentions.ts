export interface MentionedMember {
  id: string
  name: string
}

const MENTION_PATTERN = /@\[([^\]]+)\]\(([^)]+)\)/g

/** Eslatma matnini ko'rsatish uchun: `@[Ism](userId)` → `@Ism` (ichki ID foydalanuvchiga ko'rinmasin). */
export function formatMentions(body: string): string {
  return body.replace(MENTION_PATTERN, "@$1")
}

export function parseMentions(body: string): MentionedMember[] {
  return Array.from(body.matchAll(MENTION_PATTERN), ([, name, id]) => ({ id: id!, name: name! }))
}

/** Tanlangan xodimni qo'shadi. Matndan o'chirilgan ismdoshi ro'yxatda qolsa, xabar unga ketib qolardi. */
export function addMention(members: MentionedMember[], text: string, member: MentionedMember): MentionedMember[] {
  const kept = text.includes(`@${member.name}`) ? members : members.filter(({ name }) => name !== member.name)
  return [...kept, member]
}

/** Yozish maydonida `@Ism` turadi, saqlashdan oldin u yana `@[Ism](userId)` ga aylanadi. */
export function encodeMentions(text: string, members: MentionedMember[]): string {
  // Uzun ism oldin: "@Ali Valiyev" ichidagi "@Ali" boshqa xodim deb olinmasin
  return [...members]
    .sort((a, b) => b.name.length - a.name.length)
    .reduce((result, { id, name }) => {
      const mention = `@${name}`
      const escaped = mention.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      // "@Aliga" ham "@Ali" belgisi, "@Alisher" esa boshqa so'z
      const whole = new RegExp(`${escaped}(?=(?:lar)?(?:ga|ka|qa|ni|ning|da|dan)?(?![\\p{L}\\p{N}]))`, "u").exec(result)
      const index = whole?.index ?? result.indexOf(mention)
      return index < 0 ? result : `${result.slice(0, index)}@[${name}](${id})${result.slice(index + mention.length)}`
    }, text)
}
