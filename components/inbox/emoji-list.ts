import emojiGroups from 'unicode-emoji-json/data-by-group.json';

interface Emoji {
  emoji: string;
  name: string;
}

export interface EmojiGroup {
  id: string;
  title: string;
  emojis: Emoji[];
}

/** Bundan yangi emojilar ko'p kompyuterda bo'sh katak bo'lib chiqadi */
const MAX_EMOJI_VERSION = 15.1;

const GROUPS = [
  { id: 'smileys', title: 'Kulgichlar va odamlar', sources: ['Smileys & Emotion', 'People & Body'] },
  { id: 'nature', title: 'Hayvonlar va tabiat', sources: ['Animals & Nature'] },
  { id: 'food', title: 'Taom va ichimliklar', sources: ['Food & Drink'] },
  { id: 'travel', title: 'Sayohat va joylar', sources: ['Travel & Places'] },
  { id: 'activity', title: "Mashg'ulotlar", sources: ['Activities'] },
  { id: 'objects', title: 'Buyumlar', sources: ['Objects'] },
  { id: 'symbols', title: 'Belgilar', sources: ['Symbols'] },
  { id: 'flags', title: 'Bayroqlar', sources: ['Flags'] },
];

export const EMOJI_GROUPS: EmojiGroup[] = GROUPS.map(({ id, title, sources }) => ({
  id,
  title,
  emojis: emojiGroups
    .filter(({ name }) => sources.includes(name))
    .flatMap(({ emojis }) => emojis)
    .filter(({ emoji_version }) => Number(emoji_version) <= MAX_EMOJI_VERSION)
    .map(({ emoji, name }) => ({ emoji, name })),
}));

/** Emoji nomlari inglizcha: ko'p qidiriladigan o'zbekcha so'zlarning mosi */
const UZBEK_WORDS: [word: string, english: string[]][] = [
  ['kulgi', ['joy', 'grin', 'laugh', 'smil']],
  ['kulish', ['joy', 'grin', 'laugh', 'smil']],
  ['tabassum', ['smil']],
  ['yurak', ['heart']],
  ['sevgi', ['heart', 'love', 'kiss']],
  ["o'pich", ['kiss']],
  ['yig', ['cry', 'tear']],
  ['xafa', ['sad', 'disappoint', 'pensive', 'frown']],
  ['jahl', ['angry', 'enraged', 'pouting']],
  ['hayron', ['astonish', 'surprise', 'hushed', 'open mouth']],
  ["qo'l", ['hand', 'wav', 'thumb', 'clap']],
  ['salom', ['wav']],
  ['rahmat', ['folded hands']],
  ['iltimos', ['folded hands', 'pleading']],
  ['zor', ['thumbs up', 'ok hand', 'hundred']],
  ['qarsak', ['clap']],
  ['olov', ['fire']],
  ['yulduz', ['star']],
  ['gul', ['flower', 'rose', 'blossom', 'tulip', 'bouquet']],
  ['quyosh', ['sun']],
  ['tug', ['birthday', 'balloon', 'party']],
  ['bayram', ['party', 'confetti', 'balloon', 'tree']],
  ["sovg'a", ['gift']],
  ['pul', ['money', 'dollar', 'coin', 'bank']],
  ['telefon', ['phone', 'telephone']],
  ['kitob', ['book']],
  ['maktab', ['school', 'graduation', 'backpack']],
  ['talaba', ['student', 'graduation']],
  ['samolyot', ['airplane']],
  ['mashina', ['automobile', 'car', 'vehicle']],
  ['uy', ['house', 'home']],
  ['choy', ['tea', 'teacup']],
  ['ovqat', ['food', 'pot', 'plate', 'rice']],
  ['vaqt', ['clock', 'watch', 'hourglass']],
  ['soat', ['clock', 'watch']],
  ['xat', ['envelope', 'letter', 'mail']],
  ['togri', ['check mark']],
  ['belgi', ['check mark', 'button']],
  ['xato', ['cross mark', 'warning']],
  ['mushuk', ['cat']],
  ['it', ['dog']],
];

const simplify = (text: string) => text.toLowerCase().replace(/[‘’ʻʼ`]/g, "'").trim();

export function searchEmojis(search: string): Emoji[] {
  const query = simplify(search);
  const words = [query, ...UZBEK_WORDS.flatMap(([word, english]) => (word.startsWith(query) || (word.length > 2 && query.startsWith(word)) ? english : []))];
  return EMOJI_GROUPS.flatMap(({ emojis }) => emojis).filter(
    ({ emoji, name }) => emoji === query || words.some((word) => name.includes(word))
  );
}

const RECENT_KEY = 'inbox-recent-emojis';
const RECENT_LIMIT = 24;
const DEFAULT_RECENT = ['😂', '❤️', '👍', '😊', '🙏', '🔥', '👏', '😍'];

export function getRecentEmojis(): string[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? 'null');
    if (Array.isArray(saved)) return saved.filter((emoji) => typeof emoji === 'string').slice(0, RECENT_LIMIT);
  } catch {
    // Xotira yopiq yoki buzilgan: odatdagi ro'yxat ko'rinadi
  }
  return DEFAULT_RECENT;
}

export function rememberEmoji(emoji: string): void {
  try {
    const recent = [emoji, ...getRecentEmojis().filter((item) => item !== emoji)].slice(0, RECENT_LIMIT);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
  } catch {
    // Xotira yopiq: emoji baribir yoziladi, faqat eslab qolinmaydi
  }
}
