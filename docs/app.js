import {
  againstOthers, hydrate, nameTable, pickCaptures, sectionTable, selectPeriod, similarOutlets, topicTable,
} from './metrics.js?v=3';
import { ago, formatDate, h, link, pct, pct1, plural } from './dom.js?v=3';
import { renderPortadas } from './portadas.js?v=3';

const ACTIONS_URL = 'https://github.com/BraisBlanco/comparadorNoticias/actions/workflows/collect.yml';
const VIEWS = ['temas', 'medios', 'agenda', 'portadas'];
const PAGE = 20;

const state = {
  radar: null,
  view: 'temas',
  hours: 24,
  opinion: true,
  outlet: null, // medio elegido en "Medio a medio"
  sort: 'peso',
  without: '',
  search: '',
  open: undefined, // fila desplegada; undefined = la primera
  limit: PAGE,
  live: false, // servidor local con captura en directo
};
const $ = (id) => document.getElementById(id);
const outletName = (id) => state.radar.outlets.find((o) => o.id === id).name;
const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/* ---------- Mapa de calor (temas, secciones y nombres comparten componente) ---------- */

const STEPS = [1, 2.5, 5, 10, 18];
const level = (share) => 1 + STEPS.filter((s) => share >= s).length;

function cellNode(cell, outlet) {
  if (cell.state === 'nodata') {
    return h('td', { class: 'cell nodata', 'data-tip': `${outletName(outlet)}|Sin datos: no se pudo capturar su portada en esos momentos` }, h('span', { class: 'sr' }, 'sin datos'));
  }
  if (cell.state === 'no') {
    return h('td', { class: 'cell absent', 'data-tip': `${outletName(outlet)}|No detectado en su portada` }, h('span', { 'aria-label': 'no detectado' }, '–'));
  }
  const opened = cell.openings ? ` · abrió con ello en ${plural(cell.openings, 'captura', 'capturas')}` : '';
  return h(
    'td',
    {
      class: `cell heat l${level(cell.share)}`,
      'data-tip': `${pct(cell.share)} % de la portada de ${outletName(outlet)}|${plural(cell.items.length, 'titular', 'titulares')}${opened}|«${cell.items[0].t}»`,
    },
    pct(cell.share),
    cell.openings > 0 && h('span', { class: 'opened', 'aria-label': 'abrió portada' }, '★')
  );
}

function detailCell(cell, outlet) {
  const body =
    cell.state === 'nodata'
      ? h('p', { class: 'muted' }, 'Sin datos de su portada')
      : cell.state === 'no'
        ? h('p', { class: 'muted' }, 'No detectado en su portada')
        : [
            // El cuerpo de letra refleja el peso que tuvo el titular en su portada
            h('p', { class: 'headline', style: { '--size': `${0.85 + (cell.items[0].peak / 100) * 0.28}rem` } }, link(cell.items[0].u, cell.items[0].t)),
            cell.openings > 0 && h('p', { class: 'tagline' }, '★ Abrió portada'),
            cell.items.length > 1 &&
              h(
                'details',
                {},
                h('summary', {}, `${cell.items.length - 1} más`),
                h('ul', {}, cell.items.slice(1, 13).map((it) => h('li', {}, link(it.u, it.t), it.s === 'opinion' && h('span', { class: 'kind' }, ' Opinión'))))
              ),
          ];
  return h('td', { class: `dcell ${cell.state}` }, h('span', { class: 'dname' }, outletName(outlet)), body);
}

function heatTable({ rows, period, firstCol, openKey, onToggle }) {
  const outlets = state.radar.outlets;
  const n = period.captures.length;
  return h(
    'table',
    { class: 'heatmap' },
    h(
      'thead',
      {},
      h(
        'tr',
        {},
        h('th', { scope: 'col', class: 'first' }, firstCol),
        outlets.map((o) => {
          const v = period.valid[o.id].length;
          const est = period.valid[o.id].filter((c) => state.radar.captures[c].rss.includes(o.id)).length;
          return h(
            'th',
            { scope: 'col', class: v ? '' : 'off' },
            h('span', { class: 'long' }, o.name),
            h('span', { class: 'short' }, o.short),
            v < n && h('small', {}, v ? `${v} de ${n} capturas` : 'sin datos'),
            est > 0 && h('small', { title: 'Su web bloqueó la captura: orden real según su RSS, tamaño estimado' }, `${est === v ? 'todas' : est} por RSS`)
          );
        })
      )
    ),
    h(
      'tbody',
      {},
      rows.flatMap((r) => {
        const open = r.key === openKey;
        const main = h(
          'tr',
          { class: `row${open ? ' open' : ''}`, onclick: () => onToggle(open ? null : r.key) },
          h(
            'th',
            { scope: 'row', class: 'first' },
            h('button', { type: 'button', 'aria-expanded': String(open) }, r.label)
          ),
          outlets.map((o) => cellNode(r.cells[o.id], o.id))
        );
        return open
          ? [main, h('tr', { class: 'detail' }, h('td', { class: 'first' }, h('p', { class: 'muted' }, 'Su titular más destacado sobre esto')), outlets.map((o) => detailCell(r.cells[o.id], o.id)))]
          : [main];
      })
    )
  );
}

const legend = () =>
  h(
    'p',
    { class: 'legend' },
    h('span', {}, '% de portada: menos ', ...[1, 2, 3, 4, 5, 6].map((l) => h('i', { class: `sw l${l}` })), ' más'),
    h('span', {}, h('b', {}, '★'), ' abrió portada con ello'),
    h('span', {}, h('b', {}, '–'), ' no detectado'),
    h('span', {}, h('i', { class: 'sw nodata' }), ' sin datos')
  );

/* ---------- Vista: Temas ---------- */

function renderTemas(root, period) {
  const all = topicTable(period);
  const shared = all.filter((r) => r.coverage >= 2);
  const q = fold(state.search.trim());
  let rows = q
    ? all.filter((r) => fold([r.label, ...Object.values(r.cells).flatMap((c) => c.items.map((i) => i.t))].join(' ')).includes(q))
    : shared;
  if (state.without) rows = rows.filter((r) => r.cells[state.without].state === 'no');
  rows.sort(state.sort === 'peso' ? (a, b) => b.mean - a.mean : (a, b) => b.spread - a.spread);
  if (state.open === undefined) state.open = rows[0]?.key ?? null;

  const select = h(
    'select',
    { id: 'without', onchange: (e) => update({ without: e.target.value, open: undefined, limit: PAGE }) },
    h('option', { value: '' }, 'cualquiera'),
    state.radar.outlets.map((o) => h('option', { value: o.id, selected: o.id === state.without }, o.name))
  );
  const seg = (id, text) =>
    h('button', { type: 'button', 'aria-pressed': String(state.sort === id), onclick: () => update({ sort: id, open: undefined, limit: PAGE }) }, text);

  root.append(
    h('div', { class: 'intro' }, h('h2', {}, 'A qué da importancia cada portada'), h('p', {}, 'Cuanto más intenso el color, más espacio le dedica. Pulsa un tema para comparar los titulares.')),
    h(
      'div',
      { class: 'tools' },
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Orden' }, seg('peso', 'Más importantes'), seg('spread', 'Más desiguales')),
      h('label', {}, 'Falta en ', select),
      h('input', {
        type: 'search', id: 'search', placeholder: 'Buscar tema o palabra', 'aria-label': 'Buscar tema o palabra', value: state.search,
        oninput: (e) => update({ search: e.target.value, open: undefined, limit: PAGE }),
      })
    )
  );
  if (!rows.length) {
    root.append(h('p', { class: 'empty' }, 'Ningún tema coincide con estos filtros.'));
    return;
  }
  root.append(
    legend(),
    heatTable({ rows: rows.slice(0, state.limit), period, firstCol: q ? 'Tema' : 'Tema (en 2 medios o más)', openKey: state.open, onToggle: (open) => update({ open }) }),
    rows.length > state.limit
      ? h('button', { type: 'button', class: 'more', onclick: () => update({ limit: state.limit + PAGE }) }, `Ver más temas (${rows.length - state.limit})`)
      : ''
  );
}

/* ---------- Vista: Medio a medio ---------- */

function compareBars(rows, outlet, max, empty) {
  if (!rows.length) return h('p', { class: 'muted' }, empty);
  const bar = (cls, value, label) =>
    h('div', { class: `bar ${cls}` }, value > 0 && h('span', { class: 'fill', style: { '--w': `${(value / max) * 100}%` } }), h('span', { class: 'val' }, `${pct1(value)} %`), h('span', { class: 'sr' }, label));
  return h(
    'ul',
    { class: 'bars' },
    rows.map((r) =>
      h(
        'li',
        {},
        h('button', { type: 'button', class: 'linkish', onclick: () => goToTopic(r.key) }, r.label),
        bar('own', r.own, outletName(outlet)),
        bar('rest', r.others, 'media del resto')
      )
    )
  );
}

function renderMedios(root, period) {
  const { outlets } = state.radar;
  const id = outlets.some((o) => o.id === state.outlet) ? state.outlet : (outlets.find((o) => period.valid[o.id].length) || outlets[0]).id;
  const name = outletName(id);
  root.append(
    h('div', { class: 'intro' }, h('h2', {}, 'En qué se diferencia cada medio'), h('p', {}, 'Su portada frente a la media de los demás.')),
    h('div', { class: 'seg outlets', role: 'group', 'aria-label': 'Medio' }, outlets.map((o) => h('button', { type: 'button', 'aria-pressed': String(o.id === id), onclick: () => update({ outlet: o.id }) }, o.name)))
  );
  if (!period.valid[id].length) {
    root.append(h('p', { class: 'empty' }, `No hay ninguna portada de ${name} en este periodo. Prueba con uno más largo.`));
    return;
  }

  const rows = topicTable(period);
  const shared = rows.filter((r) => r.coverage >= 2);
  const diff = againstOthers(shared, id);
  const more = diff.filter((r) => r.diff > 0.3).sort((a, b) => b.diff - a.diff).slice(0, 7);
  const less = diff.filter((r) => r.diff < -0.3).sort((a, b) => a.diff - b.diff).slice(0, 7);
  const max = Math.max(1, ...[...more, ...less].flatMap((r) => [r.own, r.others]));
  const only = rows
    .filter((r) => r.coverage === 1 && r.cells[id].state === 'yes' && r.known >= 3)
    .sort((a, b) => b.cells[id].share - a.cells[id].share)
    .slice(0, 8);
  const similar = similarOutlets(shared, id, period);

  // Con menos de 3 días, una sola noticia decide el parecido
  if (state.hours >= 72 && similar.length > 1 && similar[0].score > 0.1 && similar.at(-1).score < -0.1) {
    root.append(
      h('p', { class: 'lede' }, 'Las prioridades más parecidas a las suyas son las de ', h('strong', {}, similar[0].name), '; las más distintas, las de ', h('strong', {}, similar.at(-1).name), '.')
    );
  }
  root.append(
    h('p', { class: 'legend' }, h('span', {}, h('i', { class: 'sw own' }), ` ${name}`), h('span', {}, h('i', { class: 'sw rest' }), ' Media del resto'), h('span', {}, '% de portada')),
    h(
      'div',
      { class: 'cols' },
      h('section', {}, h('h3', {}, 'Le da más espacio que el resto'), compareBars(more, id, max, 'Nada destaca en este periodo.')),
      h('section', {}, h('h3', {}, 'Le da menos espacio, o ninguno'), compareBars(less, id, max, 'Nada destaca en este periodo.'))
    ),
    h(
      'div',
      { class: 'cols' },
      h(
        'section',
        {},
        h('h3', {}, 'Solo está en su portada'),
        only.length
          ? h('ul', { class: 'list' }, only.map((r) => h('li', {}, link(r.cells[id].items[0].u, r.cells[id].items[0].t), r.cells[id].items[0].s === 'opinion' && h('span', { class: 'kind' }, ' Opinión'))))
          : h('p', { class: 'muted' }, 'Ningún tema propio en este periodo.')
      ),
      h(
        'section',
        {},
        h('h3', {}, 'De quién habla más que el resto'),
        compareNames(period, id)
      )
    )
  );
}

function compareNames(period, id) {
  const rows = againstOthers(nameTable(period), id).filter((r) => r.diff > 0.3 && r.cells[id].items.length >= 2).sort((a, b) => b.diff - a.diff).slice(0, 7);
  const max = Math.max(1, ...rows.flatMap((r) => [r.own, r.others]));
  const node = compareBars(rows, id, max, 'Nadie destaca en este periodo.');
  node.querySelectorAll?.('button').forEach((b, i) => b.replaceWith(h('span', {}, rows[i].label)));
  return node;
}

function goToTopic(key) {
  const label = state.radar.topics[key];
  Object.assign(state, { search: label, without: '', open: key, limit: PAGE });
  location.hash = 'temas';
}

/* ---------- Vista: Quién y qué ---------- */

function renderAgenda(root, period) {
  const names = nameTable(period).filter((r) => r.coverage >= 2).sort((a, b) => b.mean - a.mean).slice(0, 18);
  const order = new Map(state.radar.sections.map((s, i) => [s.id, i]));
  const sections = sectionTable(period).sort((a, b) => order.get(a.key) - order.get(b.key));
  const keyed = (prefix, rows) => rows.map((r) => ({ ...r, key: `${prefix}:${r.key}` }));
  const onToggle = (open) => update({ open });
  root.append(
    h('div', { class: 'intro' }, h('h2', {}, 'De quién hablan'), h('p', {}, 'Parte de la portada cuyos titulares nombran a cada persona, partido o institución. Pulsa una fila para leerlos.')),
    legend(),
    heatTable({ rows: keyed('n', names), period, firstCol: 'Nombre', openKey: state.open, onToggle }),
    h('div', { class: 'intro' }, h('h2', {}, 'De qué hablan'), h('p', {}, 'Reparto de cada portada por secciones, según las clasifica el propio medio.')),
    heatTable({ rows: keyed('s', sections), period, firstCol: 'Sección', openKey: state.open, onToggle })
  );
}

/* ---------- Estructura común ---------- */

function renderFreshness(period) {
  const last = state.radar.captures.at(-1);
  const n = period.captures.length;
  $('freshness').textContent = `Última captura: ${formatDate(last.t)} (${ago(last.t)})${n > 1 && state.view !== 'portadas' ? ` · ${n} capturas en el periodo` : ''}`;
}

function render() {
  if (!state.radar) return;
  const root = $('view');
  const focus = document.activeElement?.id;
  const caret = document.activeElement?.selectionStart;
  const isPortadas = state.view === 'portadas';

  document.querySelectorAll('.tabs a').forEach((a) => {
    if (a.dataset.view === state.view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  document.querySelectorAll('#range button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.hours === state.hours)));
  $('range').hidden = isPortadas;
  $('opinionBox').hidden = isPortadas;

  const period = selectPeriod(state.radar, pickCaptures(state.radar, state.hours), { opinion: state.opinion });
  renderFreshness(period);
  hideTip();
  const next = document.createElement('div');
  if (isPortadas) renderPortadas(next, state.radar, goToTopic);
  else ({ temas: renderTemas, medios: renderMedios, agenda: renderAgenda })[state.view](next, period);
  root.replaceChildren(...next.childNodes);

  if (focus && focus !== document.activeElement?.id && $(focus)) {
    $(focus).focus({ preventScroll: true });
    if (focus === 'search') $(focus).setSelectionRange(caret, caret);
  }
}

function update(patch) {
  Object.assign(state, patch);
  render();
}

/* ---------- Información al pasar por una celda ---------- */

const tip = $('tip');
function hideTip() {
  tip.hidden = true;
}
document.addEventListener('pointermove', (e) => {
  const cell = e.pointerType === 'mouse' && e.target.closest?.('[data-tip]');
  if (!cell) return hideTip();
  const [title, ...lines] = cell.dataset.tip.split('|');
  tip.replaceChildren(h('strong', {}, title), ...lines.map((l) => h('span', {}, l)));
  tip.hidden = false;
  const { width, height } = tip.getBoundingClientRect();
  tip.style.left = `${Math.min(e.clientX + 14, innerWidth - width - 8)}px`;
  tip.style.top = `${e.clientY + height + 24 > innerHeight ? e.clientY - height - 12 : e.clientY + 18}px`;
});

/* ---------- Datos ---------- */

function notify(...content) {
  $('notice').replaceChildren(...content);
  $('notice').hidden = !content.length;
}

async function loadRadar() {
  const res = await fetch('./data/radar.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  state.radar = hydrate(await res.json());
}

async function refresh() {
  const btn = $('refresh');
  const before = state.radar?.updatedAt;
  btn.disabled = true;
  try {
    if (state.live) {
      notify('Capturando las portadas… tarda alrededor de medio minuto.');
      const res = await fetch('/api/refresh', { method: 'POST' });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error);
    }
    await loadRadar();
    state.open = undefined;
    render();
    if (state.radar.updatedAt !== before) notify('Portadas actualizadas.');
    else notify('Todavía no hay una captura más nueva. Para forzarla, pulsa «Run workflow» en ', link(ACTIONS_URL, 'GitHub Actions'), '.');
  } catch (err) {
    notify(`No se pudo actualizar: ${err.message}`);
  } finally {
    btn.disabled = false;
  }
}

/** Si la pestaña sigue abierta, recoge las capturas nuevas sin tener que recargar. */
async function autoUpdate() {
  if (document.hidden || !state.radar || $('refresh').disabled) return;
  const before = state.radar.updatedAt;
  try {
    await loadRadar();
  } catch {
    return; // sin conexión: se reintenta en la siguiente vuelta
  }
  if (state.radar.updatedAt !== before) {
    render();
    notify('Hay una captura nueva: datos actualizados.');
  } else {
    renderFreshness(selectPeriod(state.radar, pickCaptures(state.radar, state.hours)));
  }
}
setInterval(autoUpdate, 5 * 60e3);
document.addEventListener('visibilitychange', autoUpdate);

function readHash() {
  const view = location.hash.slice(1);
  const next = VIEWS.includes(view) ? view : 'temas';
  if (next !== state.view) {
    if (!(next === 'temas' && state.search)) state.open = next === 'temas' ? undefined : null;
    state.view = next;
    scrollTo(0, 0);
  }
  render();
}

$('range').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) update({ hours: +b.dataset.hours, limit: PAGE, open: state.view === 'temas' ? undefined : null });
});
$('opinion').addEventListener('change', (e) => update({ opinion: e.target.checked }));
$('refresh').addEventListener('click', refresh);
addEventListener('hashchange', readHash);

try {
  await loadRadar();
  readHash();
} catch (err) {
  $('view').replaceChildren(h('p', { class: 'empty' }, `No se pudieron cargar los datos (${err.message}). En local, ejecuta «npm run pipeline».`));
}
if (['localhost', '127.0.0.1'].includes(location.hostname)) {
  state.live = await fetch('/api/status').then((r) => r.ok, () => false);
  if (state.live) $('refresh').textContent = 'Capturar ahora';
}
