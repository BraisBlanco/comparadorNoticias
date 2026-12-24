import { formatDate, h, link, safeUrl } from './dom.js?v=3';

const VW = 1440;
const VH = 900;
const local = { capture: null, mode: 'escala' };
const cache = new Map();

const loadSnapshot = (id) => {
  if (!cache.has(id)) {
    cache.set(
      id,
      fetch(`./data/snapshots/${id}.json`).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
    );
  }
  return cache.get(id);
};

const photo = (item, cls) => {
  if (!item.imageUrl) return '';
  return h('img', { class: cls, src: safeUrl(item.imageUrl), alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() });
};

/** Apertura de cada medio, todas reducidas con la misma escala. */
function scaled(opener, board) {
  const { box, imageBox } = opener;
  const beside = Boolean(imageBox) && box.width >= 700 && imageBox.width < box.width * 0.62;
  return h(
    'a',
    {
      class: `scaled${beside ? ' beside' : ''}`, href: safeUrl(opener.url), target: '_blank', rel: 'noopener noreferrer',
      style: {
        '--bw': `${(box.width / board) * 100}cqw`, '--bh': `${(box.height / board) * 100}cqw`,
        '--fs': `${(opener.fontSize / board) * 100}cqw`, '--ih': imageBox ? `${(imageBox.height / board) * 100}cqw` : 'auto',
      },
    },
    photo(opener),
    h('span', {}, opener.title)
  );
}

/** Primera pantalla del medio con la apertura en su sitio y el resto en gris. */
function screen(items, opener) {
  const top = Math.min(...items.map((it) => it.box.y));
  const place = ({ box }) => ({
    left: `${(box.x / VW) * 100}%`, top: `${((box.y - top) / VH) * 100}%`,
    width: `${(box.width / VW) * 100}%`, height: `${(box.height / VH) * 100}%`,
  });
  return h(
    'div',
    { class: 'screen' },
    items.filter((it) => it !== opener && it.box.y - top < VH).map((it) => h('i', { style: place(it) })),
    h('a', { href: safeUrl(opener.url), target: '_blank', rel: 'noopener noreferrer', style: place(opener) }, photo(opener), h('span', {}, opener.title))
  );
}

/** Portada leída por RSS: sabemos con qué abre, pero no a qué tamaño. */
const unmeasured = (opener) =>
  h(
    'a',
    { class: 'unmeasured', href: safeUrl(opener.url), target: '_blank', rel: 'noopener noreferrer' },
    photo(opener),
    h('span', {}, opener.title, h('small', {}, 'Tamaño sin medir: su web bloqueó la captura'))
  );

const fullList = (items) =>
  h('ol', { class: 'full' }, items.map((it) => h('li', { style: { '--p': `${it.prominence}%`, '--size': `${0.82 + (it.prominence / 100) * 0.4}rem` } }, link(it.url, it.title))));

export function renderPortadas(root, radar, goToTopic) {
  const known = radar.captures.some((c) => c.id === local.capture);
  if (!known) local.capture = null;
  const id = local.capture || radar.captures.at(-1).id;
  const rerender = () => {
    const holder = document.createElement('div');
    renderPortadas(holder, radar, goToTopic);
    document.getElementById('view').replaceChildren(...holder.childNodes);
  };
  const mode = (key, text) =>
    h('button', { type: 'button', 'aria-pressed': String(local.mode === key), onclick: () => { local.mode = key; rerender(); } }, text);

  const hints = {
    escala: 'La noticia principal de cada medio, con el tamaño que ocupa en su web. Todas a la misma escala.',
    pantalla: 'La primera pantalla de cada medio en un ordenador, con su noticia principal en el sitio exacto.',
    completa: 'Todos los titulares, de arriba abajo. La barra y la letra indican su relevancia.',
  };
  const grid = h('div', { class: `fronts ${local.mode}` }, h('p', { class: 'empty' }, 'Cargando…'));
  root.append(
    h('div', { class: 'intro' }, h('h2', {}, local.mode === 'completa' ? 'Portada completa de cada medio' : 'Con qué abre cada medio'), h('p', {}, hints[local.mode])),
    h(
      'div',
      { class: 'tools' },
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Representación' }, mode('escala', 'A escala'), mode('pantalla', 'En pantalla'), mode('completa', 'Portada completa')),
      h(
        'label',
        {},
        'Captura ',
        h(
          'select',
          { id: 'capture', onchange: (e) => { local.capture = e.target.value; rerender(); } },
          [...radar.captures].reverse().map((c) => h('option', { value: c.id, selected: c.id === id }, formatDate(c.t)))
        )
      )
    ),
    grid
  );

  const captureIndex = radar.captures.findIndex((c) => c.id === id);
  const topicByUrl = new Map(radar.items.map((it) => [it.u, it.k]));
  const reach = new Map();
  for (const it of radar.items) {
    if (!it.a.some(([c]) => c === captureIndex)) continue;
    if (!reach.has(it.k)) reach.set(it.k, new Set());
    reach.get(it.k).add(it.o);
  }

  loadSnapshot(id).then(
    (snap) => {
      const fronts = snap.outlets.map((o) => ({
        ...o,
        info: radar.outlets.find((x) => x.id === o.outletId),
        opener: o.items.find((it) => it.prominenceRank === 1) || o.items[0],
      }));
      const board = Math.max(...fronts.filter((f) => f.opener?.box).map((f) => f.opener.box.width), 700);
      if (local.mode === 'escala') {
        const area = (f) => (f.opener?.box ? f.opener.box.width * f.opener.box.height : f.opener ? 0 : -1);
        fronts.sort((a, b) => area(b) - area(a));
      }
      grid.replaceChildren(
        ...fronts.map((f) => {
          if (!f.opener) {
            return h('article', {}, h('h3', {}, link(f.info.url, f.info.name)), h('p', { class: 'gap' }, f.status === 'blocked' ? 'Su web bloqueó la captura automática.' : 'No se pudo capturar su portada.'));
          }
          const topic = topicByUrl.get(f.opener.url);
          const others = (reach.get(topic)?.size || 1) - 1;
          return h(
            'article',
            {},
            h('h3', {}, link(f.info.url, f.info.name), f.opener.box
              ? local.mode !== 'completa' && h('small', {}, `${Math.round(f.opener.screenSharePct)} % de la pantalla`)
              : h('small', {}, 'Leída por RSS')),
            local.mode === 'completa' ? fullList(f.items) : !f.opener.box ? unmeasured(f.opener) : local.mode === 'escala' ? scaled(f.opener, board) : screen(f.items, f.opener),
            local.mode !== 'completa' &&
              (others > 0
                ? h('button', { type: 'button', class: 'linkish', onclick: () => goToTopic(topic) }, `También en ${others === 1 ? 'otro medio' : `otros ${others} medios`}: comparar`)
                : h('p', { class: 'muted' }, 'Ningún otro medio lleva este tema'))
          );
        })
      );
    },
    (err) => grid.replaceChildren(h('p', { class: 'empty' }, `No se pudo cargar esta captura (${err.message}).`))
  );
}
