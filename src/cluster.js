import { pipeline as hfPipeline } from '@huggingface/transformers';
import {
  CLUSTER_SIMILARITY_THRESHOLD,
  EMBEDDING_MODEL,
  OUTLETS,
} from './config.js';

let extractorPromise = null;

async function getExtractor() {
  if (!extractorPromise) {
    console.log(`[cluster] Cargando modelo de embeddings: ${EMBEDDING_MODEL}`);
    extractorPromise = hfPipeline('feature-extraction', EMBEDDING_MODEL, {
      dtype: 'q8',
    });
  }
  return extractorPromise;
}

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function buildEmbeddingText(item) {
  const title = (item.title || '').trim();
  const sub = (item.subtitle || '').trim().slice(0, 150);
  return sub ? `${title}. ${sub}` : title;
}

/**
 * Agrupamiento jerárquico aglomerativo (average-linkage + control de mínimo)
 * para evitar efecto cadena y mantener clústeres temáticos limpios.
 */
function agglomerativeCluster(vectors, threshold) {
  const n = vectors.length;
  if (n === 0) return [];

  // Matriz de similitud coseno (los vectores ya vienen normalizados L2)
  const sim = Array.from({ length: n }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    sim[i][i] = 1;
    for (let j = i + 1; j < n; j++) {
      const s = dot(vectors[i], vectors[j]);
      sim[i][j] = s;
      sim[j][i] = s;
    }
  }

  let clusters = Array.from({ length: n }, (_, i) => [i]);
  const minLinkFloor = Math.max(0.55, threshold - 0.08);

  while (clusters.length > 1) {
    let bestI = -1;
    let bestJ = -1;
    let bestAvg = -1;

    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        let sum = 0;
        let minPair = 1;
        const ci = clusters[i];
        const cj = clusters[j];
        for (const a of ci) {
          for (const b of cj) {
            const s = sim[a][b];
            sum += s;
            if (s < minPair) minPair = s;
          }
        }
        const avg = sum / (ci.length * cj.length);
        if (avg >= threshold && minPair >= minLinkFloor && avg > bestAvg) {
          bestAvg = avg;
          bestI = i;
          bestJ = j;
        }
      }
    }

    if (bestI === -1) break;

    clusters[bestI] = clusters[bestI].concat(clusters[bestJ]);
    clusters.splice(bestJ, 1);
  }

  return { clusters, sim };
}

export async function clusterSnapshot(rawSnapshot, threshold = CLUSTER_SIMILARITY_THRESHOLD) {
  const allItems = [];
  for (const outlet of rawSnapshot.outlets) {
    for (const item of outlet.items) {
      allItems.push(item);
    }
  }

  if (allItems.length === 0) {
    return {
      ...rawSnapshot,
      clustering: {
        model: EMBEDDING_MODEL,
        threshold,
        totalItems: 0,
        clusterCount: 0,
        sharedClusterCount: 0,
      },
      clusters: [],
    };
  }

  const extractor = await getExtractor();
  const texts = allItems.map(buildEmbeddingText);

  // Calcular embeddings por lotes para controlar memoria
  const vectors = [];
  const batchSize = 32;
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const out = await extractor(batch, { pooling: 'mean', normalize: true });
    const dim = out.dims[out.dims.length - 1];
    for (let b = 0; b < batch.length; b++) {
      vectors.push(out.data.slice(b * dim, (b + 1) * dim));
    }
  }

  const { clusters: indexGroups, sim } = agglomerativeCluster(vectors, threshold);
  // Solo contar como "omisión" a los medios que sí devolvieron titulares en esta captura
  const availableOutletIds = rawSnapshot.outlets
    .filter((o) => o.status === 'ok' && o.items.length > 0)
    .map((o) => o.outletId);

  const clusters = indexGroups.map((indices, groupIdx) => {
    const members = indices.map((idx) => allItems[idx]);

    // Agrupar miembros por periódico (ordenados por relevancia desc)
    const byOutlet = {};
    for (const m of members) {
      if (!byOutlet[m.outletId]) byOutlet[m.outletId] = [];
      byOutlet[m.outletId].push(m);
    }
    for (const oid of Object.keys(byOutlet)) {
      byOutlet[oid].sort((a, b) => b.prominence - a.prominence);
    }

    const outletIds = Object.keys(byOutlet);
    const missingOutletIds = availableOutletIds.filter((oid) => !byOutlet[oid]);

    // Métricas del clúster usando el titular principal de cada medio
    const primaryPerOutlet = outletIds.map((oid) => byOutlet[oid][0]);
    const totalImpact = primaryPerOutlet.reduce((acc, m) => acc + m.prominence, 0);
    const maxProminence = Math.max(...primaryPerOutlet.map((m) => m.prominence));
    const avgProminence = Math.round(totalImpact / primaryPerOutlet.length);

    // Similitud media interna (confianza de agrupación)
    let avgSimilarity = 1;
    if (indices.length > 1) {
      let sSum = 0;
      let pairs = 0;
      for (let a = 0; a < indices.length; a++) {
        for (let b = a + 1; b < indices.length; b++) {
          sSum += sim[indices[a]][indices[b]];
          pairs++;
        }
      }
      avgSimilarity = Number((sSum / pairs).toFixed(2));
    }

    // Elegir título representativo: mejor combinación de centralidad semántica + prominencia
    let bestRepIdx = indices[0];
    let bestRepScore = -Infinity;
    for (const idx of indices) {
      let centrality = 1;
      if (indices.length > 1) {
        let s = 0;
        for (const other of indices) {
          if (other !== idx) s += sim[idx][other];
        }
        centrality = s / (indices.length - 1);
      }
      const item = allItems[idx];
      const lenBonus = item.title.length >= 42 && item.title.length <= 130 ? 0.06 : 0;
      const repScore = centrality * 0.65 + (item.prominence / 100) * 0.35 + lenBonus;
      if (repScore > bestRepScore) {
        bestRepScore = repScore;
        bestRepIdx = idx;
      }
    }

    const repItem = allItems[bestRepIdx];

    return {
      id: `c-${groupIdx + 1}`,
      topicTitle: repItem.title,
      representativeOutletId: repItem.outletId,
      coverageCount: outletIds.length,
      outletIds,
      missingOutletIds,
      totalItems: members.length,
      totalImpact,
      avgProminence,
      maxProminence,
      avgSimilarity,
      byOutlet,
    };
  });

  // Ordenar clústeres: primero por cobertura compartida + impacto total
  clusters.sort((a, b) => {
    if (b.coverageCount !== a.coverageCount) {
      // Priorizar temas cubiertos por varios medios, pero una apertura gigante también destaca
      if (a.coverageCount >= 2 && b.coverageCount >= 2) {
        return b.totalImpact - a.totalImpact;
      }
      return b.coverageCount - a.coverageCount;
    }
    return b.totalImpact - a.totalImpact;
  });

  const sharedClusterCount = clusters.filter((c) => c.coverageCount >= 2).length;

  return {
    capturedAt: rawSnapshot.capturedAt,
    viewport: rawSnapshot.viewport,
    outlets: rawSnapshot.outlets,
    clustering: {
      model: EMBEDDING_MODEL,
      threshold,
      totalItems: allItems.length,
      clusterCount: clusters.length,
      sharedClusterCount,
    },
    clusters,
  };
}
