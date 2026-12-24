import fs from 'node:fs/promises';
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

/**
 * Resume todas las capturas recientes en un único fichero compacto que la web
 * filtra por periodo. Formato (claves cortas porque se repiten miles de veces):
 *   captures[c] = { id, t, ok: [medio], opener: { medio: noticia }, errors }
 *   items[i]    = { o: medio, t: titular, u: url, s: sección, k: tema, n: [nombre],
 *                   a: [[captura, relevancia], …] }
 */
export async function buildRadar() {
  const snapshots = await loadSnapshots();
  const byUrl = new Map();
  const captures = snapshots.map((s, c) => {
    const capture = { id: s.id, t: s.capturedAt, ok: [], opener: {}, errors: {} };
    for (const o of s.outlets) {
      if (o.status !== 'ok' || !o.items.length) {
        capture.errors[o.outletId] = o.status;
        continue;
      }
      capture.ok.push(o.outletId);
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
        item.seen.push([c, it.prominence]);
        if (it === opener) capture.opener[o.outletId] = it.url;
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
  topics.forEach((t, k) => t.members.forEach((i) => topicOf.set(i, k)));

  const nameCount = new Map();
  for (const it of items) for (const n of it.names) nameCount.set(n, (nameCount.get(n) || 0) + 1);
  const topNames = [...nameCount].filter(([, n]) => n >= 5).sort((a, b) => b[1] - a[1]).slice(0, 120).map(([n]) => n);
  const nameIndex = new Map(topNames.map((n, i) => [n, i]));
  const urlIndex = new Map(items.map((it, i) => [it.url, i]));

  const radar = {
    version: 2,
    updatedAt: snapshots.at(-1).capturedAt,
    outlets: OUTLETS.map(({ id, name, short, url }) => ({ id, name, short, url })),
    sections: SECTIONS,
    names: topNames,
    captures: captures.map((c) => ({
      ...c,
      opener: Object.fromEntries(Object.entries(c.opener).map(([o, u]) => [o, urlIndex.get(u)])),
    })),
    topics: topics.map((t) => ({ label: t.label, example: t.example })),
    items: items.map((it, i) => ({
      o: it.outletId,
      t: it.title,
      u: it.url,
      s: it.section,
      k: topicOf.get(i),
      n: it.names.filter((n) => nameIndex.has(n)).map((n) => nameIndex.get(n)),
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
  console.log(`${r.captures.length} capturas · ${r.items.length} titulares · ${r.topics.length} temas`);
}
