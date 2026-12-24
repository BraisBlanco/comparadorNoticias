import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env, pipeline as hfPipeline } from '@huggingface/transformers';
import {
  CLUSTER_THRESHOLD,
  EMBEDDING_MODEL,
  MERGE_THRESHOLD,
  SEMANTIC_BASELINE,
  SEMANTIC_WEIGHT,
} from './config.js';
import { isStopword, norm, tokenWeights } from './text.js';

const CACHE_DIR = path.resolve('.cache');
const VECTORS_PATH = path.join(CACHE_DIR, 'embeddings.json');
env.cacheDir = path.join(CACHE_DIR, 'models');

const embeddingText = (it) =>
  it.subtitle ? `${it.title}. ${it.subtitle.slice(0, 200)}` : it.title;
const keyOf = (text) => crypto.createHash('sha1').update(text).digest('base64url').slice(0, 16);

/**
 * Un vector normalizado (int8) por texto. Los ya calculados salen de `.cache/`,
 * así cada captura solo procesa los titulares nuevos.
 */
async function embed(items) {
  let cache = {};
  try {
    const saved = JSON.parse(await fs.readFile(VECTORS_PATH, 'utf8'));
    if (saved.model === EMBEDDING_MODEL) cache = saved.vectors;
  } catch {
    // Primera ejecución o caché ilegible: se recalcula todo
  }

  const texts = items.map(embeddingText);
  const keys = texts.map(keyOf);
  const textByKey = new Map(keys.map((k, i) => [k, texts[i]]));
  const pending = [...textByKey.keys()]
    .filter((k) => !cache[k])
    .sort((a, b) => textByKey.get(a).length - textByKey.get(b).length); // menos relleno por lote

  console.log(`[topics] ${pending.length} titulares nuevos por vectorizar (${textByKey.size} en total)`);
  if (pending.length) {
    const extractor = await hfPipeline('feature-extraction', EMBEDDING_MODEL, { dtype: 'q8' });
    for (let i = 0; i < pending.length; i += 32) {
      const batch = pending.slice(i, i + 32);
      const out = await extractor(batch.map((k) => textByKey.get(k)), {
        pooling: 'mean',
        normalize: true,
      });
      const dim = out.dims.at(-1);
      batch.forEach((k, b) => {
        const v = Int8Array.from(out.data.slice(b * dim, (b + 1) * dim), (x) =>
          Math.max(-127, Math.min(127, Math.round(x * 400)))
        );
        cache[k] = Buffer.from(v.buffer).toString('base64');
      });
    }
  }

  const vectors = Object.fromEntries([...textByKey.keys()].map((k) => [k, cache[k]]));
  await fs.mkdir(CACHE_DIR, { recursive: true });
  await fs.writeFile(VECTORS_PATH, JSON.stringify({ model: EMBEDDING_MODEL, vectors }));

  return keys.map((k) => {
    const raw = Buffer.from(cache[k], 'base64');
    const v = Float32Array.from(new Int8Array(raw.buffer, raw.byteOffset, raw.length));
    const n = Math.hypot(...v) || 1;
    return v.map((x) => x / n);
  });
}

function tfidf(items) {
  const bags = items.map((it) => {
    const bag = tokenWeights(it.title);
    for (const [k, w] of tokenWeights(it.subtitle || '')) {
      bag.set(k, Math.max(bag.get(k) || 0, w * 0.5));
    }
    return bag;
  });
  const df = new Map();
  for (const b of bags) for (const k of b.keys()) df.set(k, (df.get(k) || 0) + 1);
  return bags.map((bag) => {
    let sum = 0;
    for (const [k, w] of bag) {
      // Restar 1 hace que "Sánchez" o "Feijóo", omnipresentes, apenas unan titulares
      const x = w * Math.max(0.05, Math.log(items.length / df.get(k)) - 1);
      bag.set(k, x);
      sum += x * x;
    }
    const n = Math.sqrt(sum) || 1;
    for (const [k, x] of bag) bag.set(k, x / n);
    return bag;
  });
}

const dot = (a, b) => {
  let s = 0;
  for (let k = 0; k < a.length; k++) s += a[k] * b[k];
  return s;
};

const sparseDot = (a, b) => {
  const [small, big] = a.size < b.size ? [a, b] : [b, a];
  let s = 0;
  for (const [k, x] of small) s += x * (big.get(k) || 0);
  return s;
};

/**
 * Parecido = mitad significado (embeddings) + mitad nombres y palabras poco
 * frecuentes en común. Solo con significado, "las Navidades de Feijóo" y "la
 * Navidad de un explorador en la Antártida" acababan juntas.
 */
const affinity = (a, b) =>
  SEMANTIC_WEIGHT * Math.max(0, (dot(a.vector, b.vector) - SEMANTIC_BASELINE) / (1 - SEMANTIC_BASELINE)) +
  (1 - SEMANTIC_WEIGHT) * sparseDot(a.words, b.words);

export function similarityMatrix(points) {
  const n = points.length;
  const M = Array.from({ length: n }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      // Dos titulares separados por muchos días rara vez son la misma noticia
      const days = Math.abs(points[i].time - points[j].time) / 864e5;
      const decay = days > 2 ? Math.max(0, 1 - (days - 2) * 0.08) : 1;
      M[i][j] = M[j][i] = decay && affinity(points[i], points[j]) * decay;
    }
  }
  return M;
}

function centroid(members, points) {
  const vector = new Float32Array(points[members[0]].vector.length);
  const words = new Map();
  let time = 0;
  for (const i of members) {
    points[i].vector.forEach((x, k) => (vector[k] += x));
    for (const [k, x] of points[i].words) words.set(k, (words.get(k) || 0) + x);
    time += points[i].time / members.length;
  }
  const vn = Math.hypot(...vector) || 1;
  const wn = Math.hypot(...words.values()) || 1;
  for (const [k, x] of words) words.set(k, x / wn);
  return { members, vector: vector.map((x) => x / vn), words, time };
}

/** Une grupos (≥3 titulares) cuyo vocabulario medio trata el mismo asunto. */
export function mergeGroups(groups, points, threshold) {
  const small = groups.filter((g) => g.length < 3);
  const big = groups.filter((g) => g.length >= 3).map((g) => centroid(g, points));
  for (;;) {
    let top = threshold;
    let pair = null;
    for (let i = 0; i < big.length; i++) {
      for (let j = i + 1; j < big.length; j++) {
        if (Math.abs(big[i].time - big[j].time) > 4 * 864e5) continue;
        const s = affinity(big[i], big[j]);
        if (s > top) {
          top = s;
          pair = [i, j];
        }
      }
    }
    if (!pair) return [...big.map((g) => g.members), ...small];
    const [i, j] = pair;
    big[i] = centroid([...big[i].members, ...big[j].members], points);
    big.splice(j, 1);
  }
}

/** Agrupación jerárquica por enlace medio. Devuelve listas de índices. */
export function cluster(M, threshold) {
  const n = M.length;
  const D = M.map((r) => Float32Array.from(r));
  const size = new Int32Array(n).fill(1);
  const alive = new Uint8Array(n).fill(1);
  const members = Array.from({ length: n }, (_, i) => [i]);
  const nearest = new Int32Array(n);
  const nearestSim = new Float32Array(n);
  const refresh = (i) => {
    nearest[i] = -1;
    nearestSim[i] = -1;
    for (let j = 0; j < n; j++) {
      if (alive[j] && j !== i && D[i][j] > nearestSim[i]) {
        nearestSim[i] = D[i][j];
        nearest[i] = j;
      }
    }
  };
  for (let i = 0; i < n; i++) refresh(i);

  for (;;) {
    let i = -1;
    let top = threshold;
    for (let k = 0; k < n; k++) {
      if (alive[k] && nearest[k] >= 0 && nearestSim[k] >= top) {
        top = nearestSim[k];
        i = k;
      }
    }
    if (i < 0) break;
    const j = nearest[i];
    for (let k = 0; k < n; k++) {
      if (alive[k] && k !== i && k !== j) {
        D[i][k] = D[k][i] = (D[i][k] * size[i] + D[j][k] * size[j]) / (size[i] + size[j]);
      }
    }
    size[i] += size[j];
    alive[j] = 0;
    members[i].push(...members[j]);
    refresh(i);
    for (let k = 0; k < n; k++) {
      if (!alive[k] || k === i) continue;
      if (nearest[k] === i || nearest[k] === j) refresh(k);
      else if (D[k][i] > nearestSim[k]) {
        nearest[k] = i;
        nearestSim[k] = D[k][i];
      }
    }
  }
  return members.filter((_, i) => alive[i]);
}

/**
 * Etiqueta neutra con los términos que más medios comparten ("García Ortiz ·
 * indulto"), en vez de adoptar el titular —y el enfoque— de uno de ellos.
 * Devuelve '' si los titulares no tienen ningún término en común.
 */
export function labelTopic(items, idf, isCommonWord) {
  const cands = new Map();
  const add = (text, outlet, i, boost) => {
    const key = norm(text);
    if (!cands.has(key)) cands.set(key, { forms: new Map(), outlets: new Set(), hits: new Set(), boost });
    const c = cands.get(key);
    c.forms.set(text, (c.forms.get(text) || 0) + 1);
    c.outlets.add(outlet);
    c.hits.add(i);
  };
  items.forEach((it, i) => {
    for (const n of it.names) add(n, it.outletId, i, 1.5);
    const words = it.title.match(/[\p{L}\d]+/gu) || [];
    words.forEach((w, k) => {
      if (isStopword(w) || /^\d+$/.test(w)) return;
      if (/^\p{Lu}/u.test(w) && (k > 0 || !isCommonWord(w))) return; // ya cubierto por los nombres
      add(w.toLowerCase(), it.outletId, i, 0.9);
      const next = words[k + 1];
      if (next && !isStopword(next) && /^\p{Ll}/u.test(next) && it.title.includes(`${w} ${next}`)) {
        add(`${w.toLowerCase()} ${next}`, it.outletId, i, 1.35);
      }
    });
  });

  const ranked = [...cands.values()]
    .map((c) => {
      const text = [...c.forms].sort((a, b) => b[1] - a[1])[0][0];
      const rarity = Math.max(...text.split(' ').map((w) => (isStopword(w) ? 0 : idf(w))));
      return { text, hits: c.hits.size, outlets: c.outlets.size, score: (c.hits.size + 1.5 * c.outlets.size) * rarity * c.boost };
    })
    .sort((a, b) => b.score - a.score);

  const outletCount = new Set(items.map((it) => it.outletId)).size;
  const chosen = [];
  const stem = (w) => norm(w).slice(0, 5);
  for (const c of ranked) {
    if (c.hits < (chosen.length ? Math.max(2, items.length * 0.2) : 2)) continue;
    if (!chosen.length && outletCount > 1 && c.outlets < 2) continue;
    const stems = c.text.split(' ').filter((w) => !isStopword(w)).map(stem);
    if (chosen.some((o) => o.split(' ').map(stem).some((s) => stems.includes(s)))) continue;
    chosen.push(c.text);
    if (chosen.length === 3) break;
  }
  const label = chosen.join(' · ');
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Agrupa titulares (con `names` y `firstSeen`) en temas. */
export async function buildTopics(items) {
  if (!items.length) return [];
  const vectors = await embed(items);
  const words = tfidf(items);
  const points = items.map((it, i) => ({ vector: vectors[i], words: words[i], time: it.firstSeen }));
  const M = similarityMatrix(points);
  const groups = mergeGroups(cluster(M, CLUSTER_THRESHOLD), points, MERGE_THRESHOLD);

  const df = new Map();
  for (const it of items) {
    for (const w of new Set((it.title.match(/[\p{L}\d]+/gu) || []).map(norm))) {
      df.set(w, (df.get(w) || 0) + 1);
    }
  }
  const lower = new Set(items.flatMap((it) => it.title.match(/(?<![\p{L}\d])\p{Ll}[\p{L}\d]*/gu) || []));
  const isCommonWord = (w) => lower.has(w.toLowerCase());
  const idf = (w) => Math.log(items.length / (df.get(norm(w)) || 1));

  const labelled = groups.flatMap((idx) => {
    const label = idx.length > 1 ? labelTopic(idx.map((i) => items[i]), idf, isCommonWord) : '';
    // Dos o tres titulares que solo comparten una palabra suelta ("Madrid",
    // "juez") no son la misma noticia: se separan
    const weak = idx.length > 1 && idx.length <= 3 && !/ /.test(label);
    return weak ? idx.map((i) => ({ idx: [i], label: '' })) : [{ idx, label }];
  });

  return labelled.map(({ idx, label }) => {
    // Titular de ejemplo: el más central, prefiriendo información a opinión
    const central = idx
      .map((i) => ({
        i,
        s: idx.reduce((sum, j) => sum + M[i][j], 0) / Math.max(1, idx.length - 1) - (items[i].opinion ? 1 : 0),
      }))
      .sort((a, b) => b.s - a.s)[0].i;
    return {
      members: idx,
      example: central,
      label: label || items[central].title,
    };
  });
}
