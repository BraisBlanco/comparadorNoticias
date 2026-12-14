import fs from 'node:fs/promises';
import path from 'node:path';
import { collectAllOutlets } from './collect.js';
import { clusterSnapshot } from './cluster.js';
import { MAX_HISTORY_SNAPSHOTS, OUTLETS } from './config.js';

const DATA_DIR = path.resolve('docs/data');
const SNAPSHOTS_DIR = path.join(DATA_DIR, 'snapshots');
const INDEX_PATH = path.join(DATA_DIR, 'index.json');
const LATEST_PATH = path.join(DATA_DIR, 'latest.json');

function makeSnapshotId(isoDate) {
  // ej: 2026-12-13T21-00Z
  return isoDate.slice(0, 16).replace(/:/g, '-') + 'Z';
}

async function loadIndex() {
  try {
    const raw = await fs.readFile(INDEX_PATH, 'utf8');
    return JSON.parse(raw);
  } catch {
    return {
      updatedAt: null,
      outlets: OUTLETS.map(({ id, name, url, color }) => ({ id, name, url, color })),
      snapshots: [],
    };
  }
}

export async function runPipeline() {
  console.log('[pipeline] Iniciando captura de portadas...');
  const raw = await collectAllOutlets();

  for (const o of raw.outlets) {
    console.log(
      `[collect] ${o.name}: ${o.status} (${o.itemCount} titulares, ${o.durationMs}ms)${o.error ? ' — ' + o.error : ''}`
    );
  }

  console.log('[pipeline] Calculando embeddings y agrupando temas...');
  const snapshot = await clusterSnapshot(raw);
  const id = makeSnapshotId(snapshot.capturedAt);
  snapshot.id = id;

  await fs.mkdir(SNAPSHOTS_DIR, { recursive: true });

  const fileName = `${id}.json`;
  const snapshotPath = path.join(SNAPSHOTS_DIR, fileName);
  const serialized = JSON.stringify(snapshot);

  await fs.writeFile(snapshotPath, serialized, 'utf8');
  await fs.writeFile(LATEST_PATH, serialized, 'utf8');

  const index = await loadIndex();
  index.updatedAt = snapshot.capturedAt;
  index.outlets = OUTLETS.map(({ id: oid, name, url, color }) => ({
    id: oid,
    name,
    url,
    color,
  }));

  const summary = {
    id,
    capturedAt: snapshot.capturedAt,
    file: `snapshots/${fileName}`,
    totalItems: snapshot.clustering.totalItems,
    clusterCount: snapshot.clustering.clusterCount,
    sharedClusterCount: snapshot.clustering.sharedClusterCount,
    outletCounts: Object.fromEntries(
      snapshot.outlets.map((o) => [o.outletId, o.itemCount])
    ),
  };

  // Reemplazar si ya existía ese mismo minuto o anteponer
  index.snapshots = [
    summary,
    ...index.snapshots.filter((s) => s.id !== id),
  ];

  // Limpiar snapshots antiguos si se supera el límite de histórico
  if (index.snapshots.length > MAX_HISTORY_SNAPSHOTS) {
    const removed = index.snapshots.slice(MAX_HISTORY_SNAPSHOTS);
    index.snapshots = index.snapshots.slice(0, MAX_HISTORY_SNAPSHOTS);
    for (const old of removed) {
      const oldPath = path.join(DATA_DIR, old.file);
      await fs.rm(oldPath, { force: true }).catch(() => {});
    }
  }

  await fs.writeFile(INDEX_PATH, JSON.stringify(index, null, 2), 'utf8');

  console.log(
    `[pipeline] Listo! Snapshot ${id}: ${summary.totalItems} titulares → ${summary.clusterCount} temas (${summary.sharedClusterCount} compartidos por ≥2 medios).`
  );
  return snapshot;
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(new URL(import.meta.url).pathname);

if (isDirectRun) {
  await runPipeline();
}
