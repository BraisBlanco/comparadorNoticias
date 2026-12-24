import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import { OUTLETS, RADAR_DAYS } from './config.js';
import { extractNames, isNotAHeadline, SECTIONS, sectionOf, splitKicker } from './text.js';
import { buildTopics } from './topics.js';

const SNAPSHOTS_DIR = path.resolve('docs/data/snapshots');
const RADAR_PATH = path.resolve('docs/data/radar.json');

async function loadSnapshots() {
  const files = (await fs.readdir(SNAPSHOTS_DIR)).filter((f) => f.endsWith('.json')).sort();
  const all = await Promise.all(
    files.map(async (f) => ({
      id: f.slice(0, -5),
      ...JSON.parse(await fs.readFile(path.join(SNAPSHOTS_DIR, f), 'utf8')),
    }))
  );
  const newest = Math.max(...all.map((s) => Date.parse(s.capturedAt)));
  return all.filter((s) => Date.parse(s.capturedAt) >= newest - RADAR_DAYS * 864e5);
}

/*
 * Resume todas las capturas recientes en un único fichero compacto que la web
 * filtra por periodo. Formato (claves cortas porque se repiten miles de veces):
 *   captures[] = { id, t, m: minuto, ok: [medio], rss: [medio], errors }
 *   topics     = { tema: etiqueta }
 *   items[]    = { o: medio, t: titular, u: url, s: sección, k: tema, n: [nombre],
 *                  a: [[minuto, relevancia, 1 si abrió portada], …] }
 * Nada se numera por posición: así dos versiones seguidas son casi iguales y git
 * solo guarda la diferencia, aunque haya decenas de capturas al día.
 */
const EPOCH = Date.UTC(2026, 11, 1);
const topicKey = (url) => crypto.createHash('sha1').update(url).digest('base64url').slice(0, 7);

export async function buildRadar() {
  const snapshots = await loadSnapshots();
  const byUrl = new Map();
  const captures = snapshots.map((s) => {
    const m = Math.floor((Date.parse(s.capturedAt) - EPOCH) / 6e4);
    const capture = { id: s.id, t: s.capturedAt, m, ok: [], rss: [], errors: {} };
    for (const o of s.outlets) {
      if (o.status !== 'ok' || !o.items.length) {
        capture.errors[o.outletId] = o.status;
        continue;
      }
      capture.ok.push(o.outletId);
      if (o.source === 'rss') capture.rss.push(o.outletId);
      const headlines = o.items.filter((it) => !isNotAHeadline(it));
      const opener = headlines.reduce((a, b) => (b.prominenceRank < a.prominenceRank ? b : a));
      for (const it of headlines) {
        let item = byUrl.get(it.url);
        if (!item) {
          item = { outletId: o.outletId, url: it.url, firstSeen: Date.parse(s.capturedAt), seen: [], titles: new Map() };
          byUrl.set(it.url, item);
        }
        const { title } = splitKicker(o.outletId, it.title);
        item.titles.set(title, (item.titles.get(title) || 0) + it.prominence);
        item.subtitle = it.subtitle || item.subtitle || '';
        item.seen.push(it === opener ? [m, it.prominence, 1] : [m, it.prominence]);
      }
    }
    return capture;
  });

  const items = [...byUrl.values()];
  // Los medios retocan titulares: se usa el que más peso acumuló, no el último
  for (const it of items) it.title = [...it.titles].sort((a, b) => b[1] - a[1])[0][0];
  const names = extractNames(items.map((it) => it.title));
  items.forEach((it, i) => {
    it.names = names[i];
    it.section = sectionOf(it.outletId, it.url);
    it.opinion = it.section === 'opinion';
  });

  const topics = await buildTopics(items);
  const topicOf = new Map();
  const labels = {};
  for (const t of topics) {
    const oldest = t.members.map((i) => items[i]).sort((x, y) => x.firstSeen - y.firstSeen || (x.url < y.url ? -1 : 1))[0];
    const key = topicKey(oldest.url);
    labels[key] = t.label;
    for (const i of t.members) topicOf.set(i, key);
  }

  const nameCount = new Map();
  for (const it of items) for (const n of it.names) nameCount.set(n, (nameCount.get(n) || 0) + 1);

  const radar = {
    version: 3,
    updatedAt: snapshots.at(-1).capturedAt,
    outlets: OUTLETS.map(({ id, name, short, url }) => ({ id, name, short, url })),
    sections: SECTIONS,
    captures,
    topics: labels,
    items: items.map((it, i) => ({
      o: it.outletId,
      t: it.title,
      u: it.url,
      s: it.section,
      k: topicOf.get(i),
      n: it.names.filter((n) => nameCount.get(n) >= 5),
      a: it.seen,
    })),
  };
  await fs.writeFile(RADAR_PATH, JSON.stringify(radar));
  return radar;
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  console.time('[radar]');
  const r = await buildRadar();
  console.timeEnd('[radar]');
  console.log(`${r.captures.length} capturas · ${r.items.length} titulares · ${Object.keys(r.topics).length} temas`);
}
