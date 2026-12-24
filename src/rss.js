import { ESTIMATED_PROMINENCE } from './config.js';
import { tierOf } from './prominence.js';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s = '') =>
  s
    .replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1')
    .replace(/&#(x?)([\da-f]+);/gi, (_, hex, n) => String.fromCodePoint(parseInt(n, hex ? 16 : 10)))
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ENTITIES[e])
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Convierte el RSS de portada de un medio en titulares. El RSS respeta el orden
 * de la portada pero no dice cuánto ocupa cada noticia: la relevancia se estima
 * con la que suele tener ese puesto cuando sí se puede medir.
 */
export function parseFrontPageRss(xml) {
  const seen = new Set();
  const items = [];
  for (const chunk of xml.split(/<item[ >]/).slice(1)) {
    const tag = (t) => decode(chunk.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`))?.[1]);
    const title = tag('title');
    const url = tag('link');
    if (!title || !/^https?:\/\//.test(url) || /\/branded\//.test(url) || seen.has(url)) continue;
    seen.add(url);
    const order = items.length + 1;
    const prominence = ESTIMATED_PROMINENCE[order - 1];
    items.push({
      title,
      subtitle: tag('description').slice(0, 320),
      url,
      imageUrl: decode(chunk.match(/<media:content[^>]*\burl="([^"]+)"[^>]*medium="image"/)?.[1]),
      prominence,
      prominenceRank: order,
      readingOrder: order,
      tier: tierOf(prominence, order),
    });
    if (items.length === ESTIMATED_PROMINENCE.length) break;
  }
  return items;
}

export async function fetchFrontPageRss(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'radar-portadas/1.0' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`RSS HTTP ${res.status}`);
  const items = parseFrontPageRss(await res.text());
  if (items.length < 10) throw new Error(`RSS con solo ${items.length} noticias`);
  return items;
}
