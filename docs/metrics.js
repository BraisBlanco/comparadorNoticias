/**
 * Cálculos sobre radar.json. Sin DOM: se usa en la web y en los tests.
 *
 * Medida central: "% de portada" = de toda la relevancia visual (posición +
 * tamaño) que un medio repartió en el periodo, qué parte fue para un asunto.
 * Al ser un reparto, permite comparar medios con portadas de distinto tamaño.
 */

/** Pasa los minutos de radar.json a posiciones de captura y anota las aperturas. */
export function hydrate(raw) {
  const index = new Map(raw.captures.map((c, i) => [c.m, i]));
  const captures = raw.captures.map((c) => ({ ...c, opener: {} }));
  const items = raw.items.map((it, id) => ({
    ...it,
    a: it.a.map(([m, p, opened]) => {
      const c = index.get(m);
      if (opened) captures[c].opener[it.o] = id;
      return [c, p];
    }),
  }));
  return { ...raw, captures, items };
}

export function pickCaptures(radar, hours) {
  const last = Date.parse(radar.captures.at(-1).t);
  const all = radar.captures.map((_, i) => i);
  if (!hours) return all.slice(-1);
  return all.filter((i) => Date.parse(radar.captures[i].t) > last - hours * 36e5);
}

const byOutlet = (radar, fn) => Object.fromEntries(radar.outlets.map((o) => [o.id, fn(o.id)]));
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Titulares presentes en las capturas elegidas, con su relevancia acumulada. */
export function selectPeriod(radar, captures, { opinion = true } = {}) {
  const chosen = new Set(captures);
  const items = [];
  const total = byOutlet(radar, () => 0);
  radar.items.forEach((it, id) => {
    if (!opinion && it.s === 'opinion') return;
    const seen = it.a.filter(([c]) => chosen.has(c));
    if (!seen.length) return;
    const weight = seen.reduce((n, [, p]) => n + p, 0);
    total[it.o] += weight;
    items.push({ ...it, id, seen, weight, peak: Math.max(...seen.map(([, p]) => p)) });
  });
  const valid = byOutlet(radar, (o) => captures.filter((c) => radar.captures[c].ok.includes(o)));
  return { radar, captures, items, total, valid };
}

/**
 * Cruza un criterio de agrupación (tema, sección, nombre…) con los medios.
 * Cada celda queda en uno de tres estados:
 *   'yes'    lo llevó en portada
 *   'no'     tuvimos su portada mientras otros lo llevaban, y no estaba
 *   'nodata' no tenemos su portada de esos momentos: no se puede afirmar nada
 */
export function crossTab(period, keysOf) {
  const { radar, items, total, valid } = period;
  const rows = new Map();
  for (const it of items) {
    for (const key of keysOf(it)) {
      if (!rows.has(key)) rows.set(key, { key, items: [], live: new Set() });
      const r = rows.get(key);
      r.items.push(it);
      for (const [c] of it.seen) r.live.add(c);
    }
  }
  return [...rows.values()].map((r) => {
    const cells = byOutlet(radar, (o) => {
      const own = r.items.filter((it) => it.o === o).sort((a, b) => b.peak - a.peak || b.weight - a.weight);
      const ids = new Set(own.map((it) => it.id));
      const state = own.length ? 'yes' : valid[o].some((c) => r.live.has(c)) ? 'no' : 'nodata';
      return {
        state,
        items: own,
        share: total[o] ? (own.reduce((n, it) => n + it.weight, 0) / total[o]) * 100 : 0,
        openings: valid[o].filter((c) => ids.has(radar.captures[c].opener[o])).length,
      };
    });
    const known = Object.values(cells).filter((c) => c.state !== 'nodata').map((c) => c.share);
    const mean = avg(known);
    return {
      key: r.key,
      cells,
      coverage: Object.values(cells).filter((c) => c.state === 'yes').length,
      known: known.length,
      mean,
      spread: Math.sqrt(avg(known.map((s) => (s - mean) ** 2))),
    };
  });
}

export const topicTable = (period) =>
  crossTab(period, (it) => [it.k]).map((r) => ({ ...r, label: period.radar.topics[r.key] }));

export const sectionTable = (period) =>
  crossTab(period, (it) => [it.s]).map((r) => ({
    ...r,
    label: period.radar.sections.find((s) => s.id === r.key).name,
  }));

export const nameTable = (period) =>
  crossTab(period, (it) => it.n).map((r) => ({ ...r, label: r.key }));

/** Diferencia entre un medio y la media de los demás medios con datos. */
export function againstOthers(rows, outlet) {
  return rows
    .filter((r) => r.cells[outlet].state !== 'nodata')
    .map((r) => {
      const others = Object.entries(r.cells)
        .filter(([o, c]) => o !== outlet && c.state !== 'nodata')
        .map(([, c]) => c.share);
      return { ...r, own: r.cells[outlet].share, others: avg(others), peers: others.length };
    })
    .filter((r) => r.peers >= 2)
    .map((r) => ({ ...r, diff: r.own - r.others }));
}

/**
 * Parecido de prioridades (−1 a 1) entre un medio y los demás, de más a menos.
 * Compara cómo se aparta cada uno de la media, no sus portadas en bruto: la
 * noticia del día la llevan todos y haría que cualquier pareja pareciese afín.
 */
export function similarOutlets(rows, outlet, period) {
  if (!period.valid[outlet].length) return [];
  return period.radar.outlets
    .filter((o) => o.id !== outlet && period.valid[o.id].length)
    .map((o) => {
      let ab = 0;
      let aa = 0;
      let bb = 0;
      for (const { cells, mean } of rows) {
        if (cells[outlet].state === 'nodata' || cells[o.id].state === 'nodata') continue;
        const a = cells[outlet].share - mean;
        const b = cells[o.id].share - mean;
        ab += a * b;
        aa += a * a;
        bb += b * b;
      }
      return { ...o, score: ab / (Math.sqrt(aa * bb) || 1) };
    })
    .sort((a, b) => b.score - a.score);
}
