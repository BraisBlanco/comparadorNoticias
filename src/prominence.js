import { VIEWPORT } from './config.js';

const VIEWPORT_AREA = VIEWPORT.width * VIEWPORT.height;

export function tierOf(prominence, rank) {
  if (rank === 1) return 'apertura';
  if (prominence >= 60) return 'destacada';
  return prominence >= 36 ? 'secundaria' : 'breve';
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Calcula métricas normalizadas de posición, tamaño y relevancia (0-100)
 * para los titulares capturados de un mismo periódico.
 */
export function scoreOutletItems(rawItems) {
  if (!rawItems.length) return [];

  // Orden inicial de lectura visual (arriba a abajo, izquierda a derecha en bandas de 60px)
  const sorted = [...rawItems].sort((a, b) => {
    const bandA = Math.floor(a.box.y / 60);
    const bandB = Math.floor(b.box.y / 60);
    if (bandA !== bandB) return bandA - bandB;
    return a.box.x - b.box.x;
  });

  const minY = Math.min(...sorted.map((it) => it.box.y));
  const areas = sorted.map((it) => Math.max(1, it.box.width * it.box.height));
  const sqrtAreas = areas.map((a) => Math.sqrt(a));
  const maxSqrtArea = Math.max(...sqrtAreas, 1);

  const fontSizes = sorted.map((it) => it.fontSize || 16);
  const minFont = Math.min(...fontSizes);
  const maxFont = Math.max(...fontSizes);
  const fontRange = Math.max(maxFont - minFont, 1);

  const scored = sorted.map((item, idx) => {
    const relY = Math.max(0, Math.round(item.box.y - minY));
    const cardArea = Math.max(1, item.box.width * item.box.height);
    const screenSharePct = Number(((cardArea / VIEWPORT_AREA) * 100).toFixed(1));

    // 1) Score de posición (0-100): decaimiento suave desde el arranque de portada
    const posDecay = Math.exp(-relY / 1650);
    const aboveFoldBonus = relY < VIEWPORT.height * 0.85 ? 0.08 : 0;
    const positionScore = Math.round(clamp((posDecay + aboveFoldBonus) * 100, 1, 100));

    // 2) Score de tamaño (0-100): área del módulo + cuerpo de tipografía + foto
    const areaNorm = clamp(Math.sqrt(cardArea) / maxSqrtArea, 0, 1);
    const fontNorm =
      maxFont === minFont
        ? 0.5
        : clamp((item.fontSize - minFont) / fontRange, 0, 1);
    const imgNorm = item.imageArea
      ? clamp(Math.sqrt(item.imageArea) / 480, 0, 1)
      : 0;

    const sizeScore = Math.round(
      clamp((0.46 * areaNorm + 0.39 * fontNorm + 0.15 * imgNorm) * 100, 1, 100)
    );

    // 3) Relevancia combinada (posición 55% + tamaño 45%)
    const prominence = Math.round(
      clamp(0.55 * positionScore + 0.45 * sizeScore, 1, 100)
    );

    return {
      ...item,
      relY,
      screenSharePct,
      positionScore,
      sizeScore,
      prominence,
      readingOrder: idx + 1,
    };
  });

  // Ordenar por relevancia (desempate por posición superior) para asignar rank y tier
  const byProminence = [...scored].sort((a, b) => {
    if (b.prominence !== a.prominence) return b.prominence - a.prominence;
    return a.relY - b.relY;
  });

  const rankMap = new Map();
  byProminence.forEach((it, idx) => {
    rankMap.set(it.url, idx + 1);
  });

  return scored.map((item) => {
    const prominenceRank = rankMap.get(item.url) || item.readingOrder;
    const tier =
      item.prominence >= 80 && item.relY < 450 ? 'apertura' : tierOf(item.prominence, prominenceRank);

    return {
      ...item,
      prominenceRank,
      tier,
    };
  });
}
