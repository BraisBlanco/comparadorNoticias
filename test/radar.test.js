import test from 'node:test';
import assert from 'node:assert/strict';
import { againstOthers, hydrate, pickCaptures, selectPeriod, topicTable } from '../docs/metrics.js';
import { extractNames, sectionOf, splitKicker } from '../src/text.js';
import { cluster } from '../src/topics.js';
import { parseFrontPageRss } from '../src/rss.js';

const radar = hydrate({
  outlets: ['a', 'b', 'c'].map((id) => ({ id })),
  topics: { 0: 'T0', 1: 'T1', 2: 'T2' },
  sections: [],
  captures: [
    { t: '2026-12-20T08:00:00Z', m: 100, ok: ['a', 'b'] },
    { t: '2026-12-24T08:00:00Z', m: 200, ok: ['a', 'b', 'c'] },
  ],
  items: [
    { o: 'a', k: 0, s: 'espana', n: [], a: [[100, 90, 1], [200, 60, 1]] },
    { o: 'a', k: 1, s: 'opinion', n: [], a: [[100, 50]] },
    { o: 'b', k: 0, s: 'espana', n: [], a: [[200, 100, 1]] },
    { o: 'c', k: 2, s: 'espana', n: [], a: [[200, 40]] },
  ],
});

test('el periodo cuenta hacia atrás desde la última captura', () => {
  assert.deepEqual(pickCaptures(radar, 0), [1]);
  assert.deepEqual(pickCaptures(radar, 24), [1]);
  assert.deepEqual(pickCaptures(radar, 24 * 7), [0, 1]);
});

test('distingue omitir un tema de no tener datos del medio', () => {
  const rows = topicTable(selectPeriod(radar, [0, 1]));
  const row = (k) => rows.find((r) => r.key === k).cells;
  assert.equal(row(0).c.state, 'no'); // c tenía portada mientras T0 estaba vivo
  assert.equal(row(1).c.state, 'nodata'); // T1 solo existió cuando c estaba bloqueado
  assert.equal(row(1).b.state, 'no');
});

test('el % de portada reparte 100 por medio y cuenta aperturas', () => {
  const rows = topicTable(selectPeriod(radar, [0, 1]));
  for (const o of ['a', 'b', 'c']) {
    assert.ok(Math.abs(rows.reduce((n, r) => n + r.cells[o].share, 0) - 100) < 1e-9);
  }
  const t0 = rows.find((r) => r.key === 0);
  assert.equal(t0.cells.a.share, 75);
  assert.equal(t0.cells.a.openings, 2);
});

test('sin opinión, desaparece del reparto', () => {
  const rows = topicTable(selectPeriod(radar, [0, 1], { opinion: false }));
  assert.equal(rows.some((r) => r.key === 1), false);
  assert.equal(rows.find((r) => r.key === 0).cells.a.share, 100);
});

test('la comparación con el resto ignora a los medios sin datos', () => {
  const rows = againstOthers(topicTable(selectPeriod(radar, [0, 1])), 'a');
  assert.equal(rows.some((r) => r.key === 1), false); // solo queda un medio comparable
  assert.equal(rows.find((r) => r.key === 0).others, 50); // b=100, c=0
});

test('separa la etiqueta de Vozpópuli sin tocar otros medios', () => {
  assert.equal(splitKicker('vozpopuli', 'Calendario. Las Navidades de Feijóo').title, 'Las Navidades de Feijóo');
  assert.equal(splitKicker('abc', 'Calendario. Las Navidades').title, 'Calendario. Las Navidades');
});

test('sección y opinión a partir de la URL', () => {
  assert.equal(sectionOf('elconfidencial', 'https://www.elconfidencial.com/espana/2026-12-24/x_1/'), 'espana');
  assert.equal(sectionOf('elconfidencial', 'https://www.elconfidencial.com/espana/matacan/2026-12-24/x_1/'), 'opinion');
  assert.equal(sectionOf('elconfidencial', 'https://www.elconfidencial.com/espana/madrid/2026-12-24/x_1/'), 'espana');
  assert.equal(sectionOf('eldiario', 'https://www.eldiario.es/opinion/zona-critica/x_1.html'), 'opinion');
});

test('unifica las variantes de un nombre', () => {
  const names = extractNames([
    'El PP de Alberto Núñez Feijóo gana',
    'La decisión de Feijóo',
    'Según Feijóo, no habrá pacto',
    'Hoy decide Feijóo',
  ]);
  for (const n of names) assert.ok(n.includes('Feijóo'), JSON.stringify(names));
});

test('agrupa lo parecido y respeta el umbral', () => {
  const M = [[0, 0.9, 0.1], [0.9, 0, 0.1], [0.1, 0.1, 0]].map((r) => Float32Array.from(r));
  assert.deepEqual(cluster(M, 0.5).map((g) => g.sort()).sort(), [[0, 1], [2]]);
});

test('lee el RSS de portada en orden y descarta publicidad y repetidos', () => {
  const item = (title, url, extra = '') =>
    `<item><title>${title}</title><link>${url}</link><description>Entradilla</description>${extra}</item>`;
  const items = parseFrontPageRss(
    '<rss><channel><title>Portada</title>' +
      item('Uno &amp; medio', 'https://x.es/a', '<media:content url="https://x.es/f.jpg?a=1&amp;b=2" type="image/jpeg" medium="image"/>') +
      item('Anuncio', 'https://x.es/sociedad/branded/b') +
      item('Uno repetido', 'https://x.es/a') +
      item('<![CDATA[Dos <3]]>', 'https://x.es/c') +
      '</channel></rss>'
  );
  assert.deepEqual(items.map((i) => i.title), ['Uno & medio', 'Dos <3']);
  assert.equal(items[0].imageUrl, 'https://x.es/f.jpg?a=1&b=2');
  assert.equal(items[0].tier, 'apertura');
  assert.ok(items[0].prominence > items[1].prominence);
});
