import type { Message } from '@/lib/types/inbox';

export interface MapPoint {
  lat: number;
  lng: number;
}

export interface MessageLocation {
  /** null – havolada koordinata yo'q (qisqa havola yoki yozma manzil) */
  point: MapPoint | null;
  /** Xaritani ochadigan havola */
  href: string;
  /** Xabarning qolgan matni (u ham mijoz yozgan matn, yashirilmaydi) */
  text: string;
  /** Jonli joylashuv; vaqtlar millisekundda, `endsAt: null` – o'chirilguncha */
  live?: { endsAt: number | null; movedAt: number };
}

// {0,100}: cheklanmasa, bo'sh joysiz juda uzun matn sahifani soniyalab qotirib qo'yadi.
const MAP_LINK_REGEX =
  /(?:(?:location|joylashuv|xarita):\s*)?(geo:-?[\d.]+,\s*-?[\d.]+\S*|[^\s(]{0,100}(?:maps\.google|google\.com\/maps|maps\.app\.goo\.gl)\S*)/i;
const COORDINATES = String.raw`(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)`;
const COORDINATE_PATTERNS = [
  new RegExp(`(?:[?&](?:q|query|ll|center)=|geo:|@)${COORDINATES}`, 'i'),
  new RegExp(`^${COORDINATES}$`),
];
/** Matnni telegram-service yozadi (utils.ts, describeLiveLocation) */
const LIVE_LOCATION_REGEX = /^Jonli joylashuv: ([^\s#]+)(?:#(\S*))?$/;

function findPoint(address: string): MapPoint | null {
  let decoded = address.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Buzuq havola: boricha o'qiladi
  }
  for (const pattern of COORDINATE_PATTERNS) {
    const match = decoded.match(pattern);
    const [lat, lng] = [Number(match?.[1]), Number(match?.[2])];
    if (match && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  }
  return null;
}

function toLocation(address: string, text: string): MessageLocation {
  const point = findPoint(address);
  if (point) return { point, href: `https://www.google.com/maps?q=${point.lat},${point.lng}`, text };
  const isLink = /^https?:\/\//i.test(address);
  return {
    point,
    href: isLink ? address : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`,
    text,
  };
}

export function parseLocation(message: Pick<Message, 'text' | 'mediaType' | 'mediaUrl'>): MessageLocation | null {
  const text = message.text?.trim() ?? '';
  if (!text) return null;
  if (message.mediaType?.toLowerCase() === 'location') return toLocation(text, '');
  // Rasm yoki faylning izohidagi havola: faylning o'zi ko'rinishi kerak, havola matnda bosiladi
  if (message.mediaUrl) return null;

  const live = text.match(LIVE_LOCATION_REGEX);
  if (live) {
    const details = new URLSearchParams(live[2]);
    const end = details.get('live');
    return {
      ...toLocation(live[1], ''),
      // Tafsilotsiz eski xabarlarning tugash vaqti noma'lum: tugagan deb ko'rsatiladi
      live: {
        endsAt: end === 'forever' ? null : Number(end) * 1000,
        movedAt: Number(details.get('at')) * 1000,
      },
    };
  }

  const link = text.match(MAP_LINK_REGEX);
  if (link?.[1]) {
    const rest = text.replace(link[0], '').trim();
    return toLocation(link[1].replace(/[.,!?)]+$/, ''), /[\p{L}\p{N}]/u.test(rest) ? rest : '');
  }

  const prefixed = text.match(/^(?:location|joylashuv|xarita):\s*(.+)$/i);
  return prefixed?.[1] ? toLocation(prefixed[1].trim(), text) : null;
}

/** Suhbatlar ro'yxatidagi qisqa matn: uzun havola o'rniga nomi */
export function getLocationLabel(text: string): string | null {
  const location = parseLocation({ text, mediaType: null, mediaUrl: null });
  if (!location || location.text) return null;
  return location.live ? '📍 Jonli joylashuv' : '📍 Joylashuv';
}

// ---- Xarita rasmi (OpenStreetMap plitkalari) ----

const TILE_SIZE = 256;
const ZOOM = 16;

export interface MapTile {
  url: string;
  /** Plitkaning chap yuqori burchagi: rasm markazidan necha piksel narida */
  x: number;
  y: number;
}

/** Nuqta o'rtada turadigan `width × height` rasmni qoplaydigan plitkalar (Web Mercator) */
export function getMapTiles({ lat, lng }: MapPoint, width: number, height: number): MapTile[] {
  const tileCount = 2 ** ZOOM;
  const sine = Math.sin((Math.min(Math.max(lat, -85.05), 85.05) * Math.PI) / 180);
  const centerX = ((lng + 180) / 360) * tileCount * TILE_SIZE;
  const centerY = (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * tileCount * TILE_SIZE;

  const tiles: MapTile[] = [];
  for (let row = Math.floor((centerY - height / 2) / TILE_SIZE); row * TILE_SIZE < centerY + height / 2; row += 1) {
    if (row < 0 || row >= tileCount) continue;
    for (let column = Math.floor((centerX - width / 2) / TILE_SIZE); column * TILE_SIZE < centerX + width / 2; column += 1) {
      const wrapped = ((column % tileCount) + tileCount) % tileCount;
      tiles.push({
        url: `https://tile.openstreetmap.org/${ZOOM}/${wrapped}/${row}.png`,
        x: Math.round(column * TILE_SIZE - centerX),
        y: Math.round(row * TILE_SIZE - centerY),
      });
    }
  }
  return tiles;
}
