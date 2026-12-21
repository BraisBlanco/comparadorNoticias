const state = {
  index: null,
  snapshot: null,
  canRefresh: false,
  isRefreshing: false,
  view: 'aperturas', // 'aperturas' | 'matrix' | 'outlets'
  aperturasMode: 'scale', // 'scale' | 'viewport'
  aperturasSort: 'size', // 'size' | 'outlets'
  coverageFilter: 'shared', // 'shared' | 'consensus' | 'all' | 'exclusive'
  omittedBy: '',
  sortBy: 'impact', // 'impact' | 'coverage' | 'maxProminence'
  search: '',
  outletSort: 'reading', // 'reading' | 'prominence'
  outletsSearch: '',
};

let statusTimer = null;

const ACTIONS_WORKFLOW_URL =
  'https://github.com/BraisBlanco/comparadorNoticias/actions/workflows/collect.yml';

function showStatus(message, type = 'info', autoHideMs = 0, html = false) {
  const banner = document.getElementById('statusBanner');
  if (!banner) return;
  if (statusTimer) {
    clearTimeout(statusTimer);
    statusTimer = null;
  }
  if (html) {
    banner.innerHTML = message;
  } else {
    banner.textContent = message;
  }
  banner.className = `status-banner ${type}`;
  if (autoHideMs > 0) {
    statusTimer = setTimeout(() => {
      banner.classList.add('hidden');
    }, autoHideMs);
  }
}

const TIER_LABELS = {
  apertura: 'Apertura',
  destacada: 'Destacada',
  secundaria: 'Secundaria',
  breve: 'Breve',
};

const dateFmt = new Intl.DateTimeFormat('es-ES', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Madrid',
});

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '#';
  } catch {
    return '#';
  }
}

function formatDate(iso) {
  if (!iso) return '—';
  try {
    return dateFmt.format(new Date(iso));
  } catch {
    return iso;
  }
}

async function fetchJson(url) {
  const sep = url.includes('?') ? '&' : '?';
  const res = await fetch(`${url}${sep}t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} al cargar ${url}`);
  return await res.json();
}

function populateSnapshotSelect() {
  const select = document.getElementById('snapshotSelect');
  const snapshots = state.index?.snapshots || [];
  if (!snapshots.length) {
    select.innerHTML = '<option value="">Sin capturas todavía</option>';
    return;
  }
  select.innerHTML = snapshots
    .map(
      (s, i) =>
        `<option value="${esc(s.file)}">${i === 0 ? 'Última · ' : ''}${esc(
          formatDate(s.capturedAt)
        )} (${s.sharedClusterCount} temas comp.)</option>`
    )
    .join('');
}

function populateOmittedSelect() {
  const select = document.getElementById('omittedBySelect');
  const outlets = state.snapshot?.outlets || state.index?.outlets || [];
  const current = state.omittedBy;
  select.innerHTML =
    '<option value="">Omitido por: cualquiera</option>' +
    outlets
      .map(
        (o) =>
          `<option value="${esc(o.outletId || o.id)}">Omitido por: ${esc(
            o.name
          )}</option>`
      )
      .join('');
  select.value = current;
}

function renderKpis() {
  const el = document.getElementById('kpiStrip');
  const snap = state.snapshot;
  if (!snap) {
    el.innerHTML = '';
    return;
  }

  const consensusCount = snap.clusters.filter((c) => c.coverageCount >= 3).length;

  const outletPills = snap.outlets
    .map((o) => {
      const isErr = o.status !== 'ok';
      const statusLabel =
        o.status === 'blocked'
          ? 'bloqueado'
          : isErr
            ? 'sin datos'
            : `${o.itemCount}`;
      return `<span class="outlet-pill ${isErr ? 'error' : ''}" title="${esc(
        o.error || `${o.itemCount} titulares capturados en ${o.durationMs}ms`
      )}">
        <span class="outlet-dot" style="background:${esc(o.color)}"></span>
        <strong>${esc(o.name)}</strong>
        <span>${statusLabel}</span>
      </span>`;
    })
    .join('');

  el.innerHTML = `
    <div class="kpi-cards">
      <div class="kpi-card">
        <span class="kpi-value">${esc(formatDate(snap.capturedAt))}</span>
        <span class="kpi-label">Captura (Madrid)</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-value">${snap.clustering.totalItems}</span>
        <span class="kpi-label">Titulares en portada</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-value">${snap.clustering.sharedClusterCount}</span>
        <span class="kpi-label">Temas compartidos (≥2)</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-value">${consensusCount}</span>
        <span class="kpi-label">Consenso amplio (≥3)</span>
      </div>
    </div>
    <div class="outlet-status-pills">${outletPills}</div>
  `;
}

function renderStoryCard(items) {
  const main = items[0];
  const extras = items.slice(1);
  const tier = main.tier || 'breve';
  const tierLabel = TIER_LABELS[tier] || tier;

  const extraHtml = extras.length
    ? `<details class="extra-related">
        <summary>+${extras.length} relacionada${extras.length > 1 ? 's' : ''} en portada</summary>
        <ul>
          ${extras
            .map(
              (ex) => `<li>
                <a href="${esc(safeUrl(ex.url))}" target="_blank" rel="noopener noreferrer">
                  [${ex.prominence}] ${esc(ex.title)}
                </a>
              </li>`
            )
            .join('')}
        </ul>
      </details>`
    : '';

  const tooltip = `Relevancia ${main.prominence}/100 · Posición: ${main.positionScore}/100 (y=${main.box.y}px) · Tamaño: ${main.sizeScore}/100 (${main.box.width}×${main.box.height}px, fuente ${main.fontSize}px, ${main.screenSharePct}% pantalla)`;

  return `
    <div class="story-cell" title="${esc(tooltip)}">
      <div class="story-header">
        <span class="tier-badge tier-${esc(tier)}">${esc(tierLabel)} ${main.prominence}</span>
        <span class="rank-tag">#${main.prominenceRank}</span>
      </div>
      <div class="prominence-bar-track">
        <div class="prominence-bar-fill fill-${esc(tier)}" style="width:${main.prominence}%"></div>
      </div>
      <a class="story-link" href="${esc(safeUrl(main.url))}" target="_blank" rel="noopener noreferrer">
        ${esc(main.title)}
      </a>
      <div class="story-metrics">
        <span>Pos ${main.positionScore}</span>
        <span>Tam ${main.sizeScore}</span>
        <span>${main.fontSize}px</span>
        <span>${main.screenSharePct}%</span>
        ${main.hasImage ? '<span>📷</span>' : ''}
      </div>
      ${extraHtml}
    </div>
  `;
}

function getFilteredClusters() {
  const snap = state.snapshot;
  if (!snap) return [];

  const q = state.search.trim().toLowerCase();

  let list = snap.clusters.filter((c) => {
    if (state.coverageFilter === 'shared' && c.coverageCount < 2) return false;
    if (state.coverageFilter === 'consensus' && c.coverageCount < 3) return false;
    if (state.coverageFilter === 'exclusive' && c.coverageCount !== 1) return false;

    if (state.omittedBy) {
      // Para analizar omisiones, interesan temas que SÍ cubren otros medios pero falta el seleccionado
      if (!c.missingOutletIds.includes(state.omittedBy)) return false;
    }

    if (q) {
      const hay = [
        c.topicTitle,
        ...Object.values(c.byOutlet)
          .flat()
          .flatMap((it) => [it.title, it.subtitle || '']),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  list = [...list].sort((a, b) => {
    if (state.sortBy === 'coverage') {
      if (b.coverageCount !== a.coverageCount) return b.coverageCount - a.coverageCount;
      return b.totalImpact - a.totalImpact;
    }
    if (state.sortBy === 'maxProminence') {
      if (b.maxProminence !== a.maxProminence) return b.maxProminence - a.maxProminence;
      return b.totalImpact - a.totalImpact;
    }
    // default: impact
    if (b.totalImpact !== a.totalImpact) return b.totalImpact - a.totalImpact;
    return b.coverageCount - a.coverageCount;
  });

  return list;
}

function renderMatrix() {
  const container = document.getElementById('matrixView');
  const snap = state.snapshot;
  if (!snap) return;

  const outlets = snap.outlets;
  const clusters = getFilteredClusters();

  if (!clusters.length) {
    container.innerHTML = `<div class="empty-state">
      No hay temas que coincidan con los filtros actuales. Prueba a cambiar el filtro de cobertura o limpiar la búsqueda.
    </div>`;
    return;
  }

  const headCells = outlets
    .map(
      (o) => `<th>
        <div class="outlet-th-inner">
          <span class="outlet-dot" style="background:${esc(o.color)}"></span>
          <a href="${esc(safeUrl(o.url))}" target="_blank" rel="noopener noreferrer">${esc(o.name)}</a>
        </div>
      </th>`
    )
    .join('');

  const rowsHtml = clusters
    .map((c) => {
      const covClass =
        c.coverageCount >= 4
          ? 'coverage-high'
          : c.coverageCount >= 2
            ? 'coverage-mid'
            : '';

      const dotsHtml = outlets
        .map((o) => {
          const has = Boolean(c.byOutlet[o.outletId]);
          return `<span class="cov-dot" title="${esc(o.name)}: ${
            has ? 'En portada' : 'Omitido'
          }" style="${has ? `background:${esc(o.color)}` : ''}"></span>`;
        })
        .join('');

      const outletTds = outlets
        .map((o) => {
          const items = c.byOutlet[o.outletId];
          if (!items || !items.length) {
            if (o.status !== 'ok' || !o.itemCount) {
              const reason =
                o.status === 'blocked'
                  ? 'Bloqueado (anti-bot)'
                  : 'Sin datos en esta captura';
              return `<td><div class="omitted-cell unavailable-cell" title="${esc(
                o.error || reason
              )}">${reason}</div></td>`;
            }
            return `<td><div class="omitted-cell">No en portada</div></td>`;
          }
          return `<td>${renderStoryCard(items)}</td>`;
        })
        .join('');

      return `<tr>
        <td class="col-topic">
          <div class="topic-title">${esc(c.topicTitle)}</div>
          <div class="topic-meta">
            <span class="meta-chip ${covClass}">${c.coverageCount}/${outlets.length} medios</span>
            <span class="meta-chip">Impacto ${c.totalImpact}</span>
            ${
              c.totalItems > 1
                ? `<span class="meta-chip" title="Similitud semántica media del grupo">sim ${c.avgSimilarity}</span>`
                : ''
            }
          </div>
          <div class="coverage-dots">${dotsHtml}</div>
        </td>
        ${outletTds}
      </tr>`;
    })
    .join('');

  container.innerHTML = `
    <div class="matrix-wrap">
      <table class="matrix-table">
        <thead>
          <tr>
            <th class="col-topic">Tema (${clusters.length})</th>
            ${headCells}
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;
}

function renderOutletsView() {
  const container = document.getElementById('outletsView');
  const snap = state.snapshot;
  if (!snap) return;

  // Mapa rápido url -> cobertura del clúster
  const urlCoverage = new Map();
  for (const c of snap.clusters) {
    for (const items of Object.values(c.byOutlet)) {
      for (const it of items) {
        urlCoverage.set(it.url, c.coverageCount);
      }
    }
  }

  const q = state.outletsSearch.trim().toLowerCase();

  const colsHtml = snap.outlets
    .map((o) => {
      let items = [...(o.items || [])];
      if (q) {
        items = items.filter((it) =>
          `${it.title} ${it.subtitle || ''}`.toLowerCase().includes(q)
        );
      }
      items.sort((a, b) =>
        state.outletSort === 'prominence'
          ? b.prominence - a.prominence
          : a.readingOrder - b.readingOrder
      );

      const listHtml = items.length
        ? items
            .map((it) => {
              const cov = urlCoverage.get(it.url) || 1;
              const tier = it.tier || 'breve';
              return `<li class="outlet-col-item">
                <div class="story-header">
                  <span class="tier-badge tier-${esc(tier)}">${esc(
                    TIER_LABELS[tier] || tier
                  )} ${it.prominence}</span>
                  <span class="rank-tag">Orden #${it.readingOrder} · Rel #${it.prominenceRank}</span>
                </div>
                <div class="prominence-bar-track">
                  <div class="prominence-bar-fill fill-${esc(tier)}" style="width:${it.prominence}%"></div>
                </div>
                <a class="story-link" href="${esc(safeUrl(it.url))}" target="_blank" rel="noopener noreferrer">
                  ${esc(it.title)}
                </a>
                ${
                  it.subtitle
                    ? `<p class="item-subtitle">${esc(it.subtitle)}</p>`
                    : ''
                }
                <div class="story-metrics">
                  <span>Pos ${it.positionScore} (y:${it.box.y}px)</span>
                  <span>Tam ${it.sizeScore} (${it.box.width}×${it.box.height})</span>
                  <span>${it.fontSize}px</span>
                  <span>${it.screenSharePct}% pant.</span>
                  ${it.hasImage ? '<span>📷</span>' : ''}
                  ${
                    cov >= 2
                      ? `<span style="background:#dcfce7;color:#166534;font-weight:600">En ${cov}/${snap.outlets.length} medios</span>`
                      : ''
                  }
                </div>
              </li>`;
            })
            .join('')
        : `<li class="outlet-col-item" style="color:var(--ink-muted)">Sin titulares disponibles.</li>`;

      return `<article class="outlet-column">
        <div class="outlet-col-header" style="border-top: 3px solid ${esc(o.color)}">
          <h2>
            <span class="outlet-dot" style="background:${esc(o.color)}"></span>
            ${esc(o.name)}
          </h2>
          <span class="meta-chip">${items.length} titulares</span>
        </div>
        <ol class="outlet-col-list">${listHtml}</ol>
      </article>`;
    })
    .join('');

  container.innerHTML = `<div class="outlets-grid">${colsHtml}</div>`;
}

function getClusterForUrl(snap, url) {
  for (const c of snap.clusters) {
    for (const items of Object.values(c.byOutlet)) {
      if (items.some((it) => it.url === url)) return c;
    }
  }
  return null;
}

function renderAperturas() {
  const container = document.getElementById('aperturasView');
  const snap = state.snapshot;
  if (!snap) return;

  const vpW = snap.viewport?.width || 1440;
  const vpH = snap.viewport?.height || 900;

  // Extraer la noticia principal (#1 por relevancia) de cada periódico
  const allEntries = snap.outlets.map((o, idx) => {
    const items = o.items || [];
    if (!items.length) return { outlet: o, idx, main: null, cluster: null };
    const sorted = [...items].sort((a, b) => a.prominenceRank - b.prominenceRank);
    const main = sorted[0];
    const cluster = getClusterForUrl(snap, main.url);
    return { outlet: o, idx, main, cluster };
  });

  let entries = allEntries.filter((e) => e.main);
  const unavailableOutlets = allEntries.filter((e) => !e.main).map((e) => e.outlet);

  if (!entries.length) {
    container.innerHTML = '<div class="empty-state">No hay aperturas disponibles en esta captura.</div>';
    return;
  }

  if (state.aperturasSort === 'size') {
    entries.sort((a, b) => {
      if (b.main.screenSharePct !== a.main.screenSharePct) {
        return b.main.screenSharePct - a.main.screenSharePct;
      }
      return b.main.prominence - a.main.prominence;
    });
  } else {
    entries.sort((a, b) => a.idx - b.idx);
  }

  if (state.aperturasMode === 'viewport') {
    const cardsHtml = entries
      .map(({ outlet, main, cluster }) => {
        const cov = cluster ? cluster.coverageCount : 1;
        const items = outlet.items || [];
        const minY = Math.min(...items.map((it) => it.box.y));

        // Cajas fantasma del resto de titulares de la primera pantalla
        const ghostsHtml = items
          .filter((it) => it.url !== main.url)
          .filter((it) => it.box.y - minY < vpH * 0.92)
          .slice(0, 10)
          .map((it) => {
            const left = Math.max(0, Math.min(96, (it.box.x / vpW) * 100));
            const top = Math.max(9, Math.min(94, 9 + ((it.box.y - minY) / vpH) * 90));
            const width = Math.max(4, Math.min(100 - left, (it.box.width / vpW) * 100));
            const height = Math.max(4, Math.min(100 - top, (it.box.height / vpH) * 90));
            return `<div class="viewport-ghost" style="left:${left.toFixed(1)}%;top:${top.toFixed(1)}%;width:${width.toFixed(1)}%;height:${height.toFixed(1)}%;"></div>`;
          })
          .join('');

        const hLeft = Math.max(1, Math.min(92, (main.box.x / vpW) * 100));
        const hTop = Math.max(9.5, Math.min(82, 9.5 + ((main.box.y - minY) / vpH) * 89));
        const hWidth = Math.max(14, Math.min(99 - hLeft, (main.box.width / vpW) * 100));
        const hHeight = Math.max(14, Math.min(99 - hTop, (main.box.height / vpH) * 89));
        const imgSrc = main.imageUrl ? safeUrl(main.imageUrl) : '';

        return `<article class="viewport-card">
          <div class="apertura-head-top">
            <a class="apertura-outlet-name" href="${esc(safeUrl(outlet.url))}" target="_blank" rel="noopener noreferrer">
              <span class="outlet-dot" style="background:${esc(outlet.color)}"></span>
              ${esc(outlet.name)}
            </a>
            <span class="apertura-share-pill">${main.screenSharePct}% pantalla</span>
          </div>

          <div class="viewport-stage" title="Escala exacta sobre pantalla escritorio ${vpW}×${vpH}px">
            <div class="viewport-masthead">
              <span>${esc(outlet.name)}</span>
              <span>${vpW}×${vpH}px</span>
            </div>
            ${ghostsHtml}
            <a class="viewport-hero" href="${esc(safeUrl(main.url))}" target="_blank" rel="noopener noreferrer"
               style="left:${hLeft.toFixed(1)}%;top:${hTop.toFixed(1)}%;width:${hWidth.toFixed(1)}%;height:${hHeight.toFixed(1)}%;border-color:${esc(outlet.color)};">
              ${
                imgSrc && imgSrc !== '#'
                  ? `<img src="${esc(imgSrc)}" alt="" referrerpolicy="no-referrer" loading="lazy" onerror="this.remove()" />`
                  : ''
              }
              <div class="viewport-hero-title">${esc(main.title)}</div>
            </a>
          </div>

          <div class="viewport-caption">
            <a class="viewport-caption-link" href="${esc(safeUrl(main.url))}" target="_blank" rel="noopener noreferrer">
              ${esc(main.title)}
            </a>
            <div class="apertura-head-meta">
              <span>Relevancia ${main.prominence}/100</span>
              <span>${main.box.width}×${main.box.height}px</span>
              <span>Fuente ${main.fontSize}px</span>
              ${
                cov >= 2
                  ? `<button type="button" class="apertura-cov-btn" data-jump-topic="${esc(cluster.topicTitle.slice(0, 45))}">En ${cov}/${snap.outlets.length} medios →</button>`
                  : '<span>Solo en este medio</span>'
              }
            </div>
          </div>
        </article>`;
      })
      .join('');

    const missingViewportHtml = unavailableOutlets
      .map(
        (o) => `<article class="viewport-card">
          <div class="apertura-head-top">
            <a class="apertura-outlet-name" href="${esc(safeUrl(o.url))}" target="_blank" rel="noopener noreferrer">
              <span class="outlet-dot" style="background:${esc(o.color)}"></span>
              ${esc(o.name)}
            </a>
            <span class="apertura-share-pill" style="background:#991b1b;">Sin datos</span>
          </div>
          <div class="apertura-unavailable-card" style="flex:1;border-top:3px solid ${esc(o.color)};">
            <strong>No disponible en esta captura</strong>
            <span>${esc(
              o.error ||
                (o.status === 'blocked'
                  ? 'Bloqueado por protección anti-bot en el servidor de captura.'
                  : 'El medio no devolvió titulares en esta ejecución.')
            )}</span>
          </div>
        </article>`
      )
      .join('');

    container.innerHTML = `
      <div class="aperturas-scale-note">
        <span>Cada marco representa la primera pantalla de escritorio (<strong>${vpW}×${vpH}px</strong>) a idéntica escala. Los bloques grises muestran el resto de noticias visibles alrededor.</span>
      </div>
      <div class="viewport-grid">${cardsHtml}${missingViewportHtml}</div>
    `;
    bindAperturaJumpButtons(container);
    return;
  }

  // Modo 1 (por defecto): Tarjetas a escala real compartida
  const containerWidth = container.clientWidth || Math.min(window.innerWidth - 40, 1560);
  const maxBoxWidth = Math.max(...entries.map((e) => e.main.box.width), 600);
  const scale = Math.max(
    0.26,
    Math.min(0.54, (containerWidth - 24) / Math.max(maxBoxWidth, 950))
  );
  const scalePct = Math.round(scale * 100);
  const maxShare = Math.max(...entries.map((e) => e.main.screenSharePct), 40);

  const unitsHtml = entries
    .map(({ outlet, main, cluster }) => {
      const cov = cluster ? cluster.coverageCount : 1;
      const scaledW = Math.max(210, Math.round(main.box.width * scale));
      const scaledH = Math.max(175, Math.round(main.box.height * scale));
      const scaledFont = Math.max(13, Math.min(30, Math.round(main.fontSize * scale * 1.12)));

      const imgSrc = main.imageUrl ? safeUrl(main.imageUrl) : '';
      const hasValidImg = Boolean(imgSrc && imgSrc !== '#');

      // Detectar maquetación horizontal (ej. apertura con foto/vídeo en una columna lateral)
      const isWide =
        main.box.width >= 700 &&
        main.imageBox &&
        main.imageBox.width < main.box.width * 0.62;

      const mediaHeight = main.imageBox
        ? Math.max(95, Math.min(Math.round(scaledH * 0.66), Math.round(main.imageBox.height * scale)))
        : Math.round(scaledH * 0.5);

      const videoPill = main.isVideo
        ? '<span class="apertura-video-pill">▶ Vídeo</span>'
        : '';

      const mediaHtml = hasValidImg
        ? `<div class="apertura-media-wrap" style="${isWide ? '' : `height:${mediaHeight}px;`}">
            <img src="${esc(imgSrc)}" alt="" referrerpolicy="no-referrer" loading="lazy"
                 onerror="this.parentElement.innerHTML='<div class=&quot;apertura-media-fallback&quot;>Imagen no disponible</div>'" />
            ${videoPill}
          </div>`
        : main.hasImage
          ? `<div class="apertura-media-wrap" style="${isWide ? '' : `height:${Math.round(scaledH * 0.44)}px;`}">
              <div class="apertura-media-fallback">Vídeo / directo en portada original</div>
            </div>`
          : '';

      const shareBarPct = Math.min(100, Math.round((main.screenSharePct / maxShare) * 100));

      return `<div class="apertura-unit" style="width:${scaledW}px;">
        <div class="apertura-unit-head">
          <div class="apertura-head-top">
            <a class="apertura-outlet-name" href="${esc(safeUrl(outlet.url))}" target="_blank" rel="noopener noreferrer">
              <span class="outlet-dot" style="background:${esc(outlet.color)}"></span>
              ${esc(outlet.name)}
            </a>
            <span class="apertura-share-pill" title="Porcentaje de una pantalla de ${vpW}×${vpH}px ocupado por esta noticia">${main.screenSharePct}% pant.</span>
          </div>
          <div class="apertura-head-meta">
            <span>Rel ${main.prominence}/100</span>
            <span>${main.box.width}×${main.box.height}px</span>
            <span>${main.fontSize}px</span>
            ${
              cov >= 2
                ? `<button type="button" class="apertura-cov-btn" data-jump-topic="${esc(cluster.topicTitle.slice(0, 45))}">En ${cov}/${snap.outlets.length} medios</button>`
                : '<span>Exclusiva</span>'
            }
          </div>
        </div>

        <a class="apertura-scaled-card ${isWide ? 'is-wide' : ''}"
           href="${esc(safeUrl(main.url))}"
           target="_blank"
           rel="noopener noreferrer"
           style="width:${scaledW}px;min-height:${scaledH}px;border-top:3px solid ${esc(outlet.color)};"
           title="Tamaño original: ${main.box.width}×${main.box.height}px (${main.screenSharePct}% de pantalla) · Fuente: ${main.fontSize}px · Posición y=${main.box.y}px">
          ${mediaHtml}
          <div class="apertura-card-body">
            <h3 class="apertura-headline" style="font-size:${scaledFont}px;">${esc(main.title)}</h3>
            ${
              main.subtitle && scaledH >= 220
                ? `<p class="apertura-subtitle">${esc(main.subtitle)}</p>`
                : ''
            }
          </div>
        </a>

        <div class="apertura-unit-foot" title="Comparativa del área ocupada en portada respecto a la apertura más grande">
          <span>Pos ${main.positionScore} · Tam ${main.sizeScore}</span>
          <div class="apertura-foot-bar">
            <span style="width:${shareBarPct}%;background:${esc(outlet.color)};"></span>
          </div>
        </div>
      </div>`;
    })
    .join('');

    const missingHtml = unavailableOutlets
      .map(
        (o) => `<div class="apertura-unit" style="width:260px;">
          <div class="apertura-unit-head">
            <div class="apertura-head-top">
              <a class="apertura-outlet-name" href="${esc(safeUrl(o.url))}" target="_blank" rel="noopener noreferrer">
                <span class="outlet-dot" style="background:${esc(o.color)}"></span>
                ${esc(o.name)}
              </a>
              <span class="apertura-share-pill" style="background:#991b1b;">Sin datos</span>
            </div>
          </div>
          <div class="apertura-unavailable-card" style="border-top:3px solid ${esc(o.color)};">
            <strong>No disponible en esta captura</strong>
            <span>${esc(
              o.error ||
                (o.status === 'blocked'
                  ? 'Bloqueado por protección anti-bot en el servidor de captura.'
                  : 'El medio no devolvió titulares en esta ejecución.')
            )}</span>
          </div>
        </div>`
      )
      .join('');

    container.innerHTML = `
      <div class="aperturas-scale-note">
        <span><strong>Escala común: ${scalePct} %</strong> del tamaño real en escritorio (${vpW}×${vpH}px) — ancho, alto, imagen y cuerpo de letra están escalados con la misma proporción para los ${entries.length} medios disponibles.</span>
        <span>1.000 px reales = ${Math.round(1000 * scale)} px aquí</span>
      </div>
      <div class="aperturas-scale-board">${unitsHtml}${missingHtml}</div>
    `;

  bindAperturaJumpButtons(container);
}

function bindAperturaJumpButtons(container) {
  container.querySelectorAll('[data-jump-topic]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const snippet = btn.dataset.jumpTopic || '';
      state.coverageFilter = 'all';
      state.omittedBy = '';
      state.search = snippet;
      document.getElementById('searchInput').value = snippet;
      document.getElementById('omittedBySelect').value = '';
      document.querySelectorAll('#coveragePills .pill-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.coverage === 'all');
      });
      setActiveView('matrix');
    });
  });
}

function setActiveView(view) {
  state.view = view;
  const tabs = [
    ['tabAperturas', 'aperturas'],
    ['tabMatrix', 'matrix'],
    ['tabOutlets', 'outlets'],
  ];
  for (const [elId, key] of tabs) {
    const el = document.getElementById(elId);
    if (!el) continue;
    const active = view === key;
    el.classList.toggle('active', active);
    el.setAttribute('aria-selected', active ? 'true' : 'false');
  }
  renderAll();
}

function renderAll() {
  renderKpis();
  const isAperturas = state.view === 'aperturas';
  const isMatrix = state.view === 'matrix';
  const isOutlets = state.view === 'outlets';

  document.getElementById('aperturasControls').classList.toggle('hidden', !isAperturas);
  document.getElementById('aperturasView').classList.toggle('hidden', !isAperturas);
  document.getElementById('matrixControls').classList.toggle('hidden', !isMatrix);
  document.getElementById('matrixView').classList.toggle('hidden', !isMatrix);
  document.getElementById('outletsControls').classList.toggle('hidden', !isOutlets);
  document.getElementById('outletsView').classList.toggle('hidden', !isOutlets);

  if (isAperturas) {
    renderAperturas();
  } else if (isMatrix) {
    renderMatrix();
  } else {
    renderOutletsView();
  }

  if (state.snapshot) {
    document.getElementById('footerMeta').textContent = `Modelo: ${
      state.snapshot.clustering.model
    } · Umbral similitud: ${state.snapshot.clustering.threshold} · Viewport ${
      state.snapshot.viewport.width
    }×${state.snapshot.viewport.height}`;
  }
}

async function loadSnapshot(file) {
  const target = file ? `./data/${file}` : './data/latest.json';
  state.snapshot = await fetchJson(target);
  populateOmittedSelect();
  renderAll();
}

function bindEvents() {
  document.getElementById('snapshotSelect').addEventListener('change', (e) => {
    if (e.target.value) loadSnapshot(e.target.value);
  });

  document.getElementById('refreshBtn').addEventListener('click', handleRefresh);

  document.getElementById('tabAperturas').addEventListener('click', () => {
    setActiveView('aperturas');
  });

  document.getElementById('tabMatrix').addEventListener('click', () => {
    setActiveView('matrix');
  });

  document.getElementById('tabOutlets').addEventListener('click', () => {
    setActiveView('outlets');
  });

  document.querySelectorAll('#aperturasModePills .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.aperturasMode = btn.dataset.aperturasMode;
      document
        .querySelectorAll('#aperturasModePills .pill-btn')
        .forEach((b) => b.classList.toggle('active', b === btn));
      renderAperturas();
    });
  });

  document.querySelectorAll('#aperturasSortPills .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.aperturasSort = btn.dataset.aperturasSort;
      document
        .querySelectorAll('#aperturasSortPills .pill-btn')
        .forEach((b) => b.classList.toggle('active', b === btn));
      renderAperturas();
    });
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    if (state.view !== 'aperturas' || state.aperturasMode !== 'scale') return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => renderAperturas(), 150);
  });

  document.getElementById('toggleMethodology').addEventListener('click', () => {
    document.getElementById('methodologyBox').classList.toggle('hidden');
  });

  document.querySelectorAll('#coveragePills .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.coverageFilter = btn.dataset.coverage;
      document
        .querySelectorAll('#coveragePills .pill-btn')
        .forEach((b) => b.classList.toggle('active', b === btn));
      renderMatrix();
    });
  });

  document.getElementById('omittedBySelect').addEventListener('change', (e) => {
    state.omittedBy = e.target.value;
    renderMatrix();
  });

  document.getElementById('sortSelect').addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderMatrix();
  });

  document.getElementById('searchInput').addEventListener('input', (e) => {
    state.search = e.target.value;
    renderMatrix();
  });

  document
    .querySelectorAll('#outletsControls .pill-btn')
    .forEach((btn) => {
      btn.addEventListener('click', () => {
        state.outletSort = btn.dataset.outletSort;
        document
          .querySelectorAll('#outletsControls .pill-btn')
          .forEach((b) => b.classList.toggle('active', b === btn));
        renderOutletsView();
      });
    });

  document
    .getElementById('outletsSearchInput')
    .addEventListener('input', (e) => {
      state.outletsSearch = e.target.value;
      renderOutletsView();
    });
}

async function detectLocalApi() {
  const isLocal =
    location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (!isLocal) return false;
  try {
    const res = await fetch('/api/status', { cache: 'no-store' });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data.canRefresh);
  } catch {
    return false;
  }
}

async function handleRefresh() {
  if (state.isRefreshing) return;
  const btn = document.getElementById('refreshBtn');
  const label = btn.querySelector('.btn-label');

  state.isRefreshing = true;
  btn.disabled = true;
  btn.classList.add('is-loading');
  label.textContent = 'Actualizando…';

  try {
    // Re-comprobar si el servidor local soporta captura en vivo
    if (!state.canRefresh) {
      state.canRefresh = await detectLocalApi();
    }

    if (state.canRefresh) {
      showStatus(
        'Capturando portadas de los 6 periódicos y recalculando temas… (~20 s)',
        'info'
      );
      const res = await fetch('/api/refresh', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Error HTTP ${res.status}`);
      }

      state.index = await fetchJson('./data/index.json');
      populateSnapshotSelect();
      const firstFile = state.index.snapshots?.[0]?.file || '';
      await loadSnapshot(firstFile);

      showStatus(
        `Portadas actualizadas (${formatDate(data.capturedAt)}): ${data.totalItems} titulares · ${data.sharedClusterCount} temas compartidos.`,
        'success',
        7000
      );
    } else {
      showStatus('Comprobando si hay una captura más reciente…', 'info');
      const prevId = state.snapshot?.id || '';
      state.index = await fetchJson('./data/index.json');
      populateSnapshotSelect();
      const firstFile = state.index.snapshots?.[0]?.file || '';
      await loadSnapshot(firstFile);

      const isLocal =
        location.hostname === 'localhost' || location.hostname === '127.0.0.1';
      const newId = state.snapshot?.id || '';
      if (isLocal) {
        showStatus(
          'Datos recargados desde disco. Para capturar portadas nuevas desde este botón, reinicia `npm run serve`.',
          'info',
          7000
        );
      } else if (newId && newId !== prevId) {
        showStatus(
          `Nueva captura cargada: ${formatDate(state.snapshot?.capturedAt)}.`,
          'success',
          6000
        );
      } else {
        showStatus(
          `No hay capturas más recientes publicadas todavía (última: ${esc(
            formatDate(state.snapshot?.capturedAt)
          )}). GitHub Pages es estático; para forzar una captura nueva ahora mismo, pulsa «Run workflow» en <a href="${ACTIONS_WORKFLOW_URL}" target="_blank" rel="noopener noreferrer" style="color:inherit;font-weight:700;text-decoration:underline;">GitHub Actions</a>.`,
          'info',
          11000,
          true
        );
      }
    }
  } catch (err) {
    showStatus(`Error al actualizar: ${err.message}`, 'error', 9000);
  } finally {
    state.isRefreshing = false;
    btn.disabled = false;
    btn.classList.remove('is-loading');
    label.textContent = state.canRefresh ? 'Actualizar' : 'Recargar';
  }
}

async function init() {
  bindEvents();
  state.canRefresh = await detectLocalApi();
  const refreshBtn = document.getElementById('refreshBtn');
  if (refreshBtn) {
    const label = refreshBtn.querySelector('.btn-label');
    if (state.canRefresh) {
      label.textContent = 'Actualizar';
      refreshBtn.title = 'Capturar ahora las 6 portadas en directo y reagrupar temas';
    } else {
      label.textContent = 'Recargar';
      refreshBtn.title = 'Comprobar si hay una captura más reciente publicada por GitHub Actions';
    }
  }
  try {
    state.index = await fetchJson('./data/index.json');
    populateSnapshotSelect();
    const firstFile = state.index.snapshots?.[0]?.file || '';
    await loadSnapshot(firstFile);
  } catch (err) {
    const html = `<div class="empty-state">
      <strong>No se pudieron cargar los datos todavía.</strong><br/>
      Ejecuta <code>npm run pipeline</code> para generar la primera captura.<br/>
      <small>${esc(err.message)}</small>
    </div>`;
    document.getElementById('aperturasView').innerHTML = html;
    document.getElementById('matrixView').innerHTML = html;
  }
}

init();
