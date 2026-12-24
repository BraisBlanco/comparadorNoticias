import fs from 'node:fs/promises';
import path from 'node:path';
import { collectAllOutlets } from './collect.js';
import { HISTORY_DAYS } from './config.js';
import { buildRadar } from './radar.js';

const SNAPSHOTS_DIR = path.resolve('docs/data/snapshots');

/** 2026-12-13T21:00:05.000Z → 2026-12-13T21-00Z */
const snapshotId = (iso) => iso.slice(0, 16).replace(':', '-') + 'Z';
const timeOf = (id) => Date.parse(id.replace(/T(\d\d)-(\d\d)Z$/, 'T$1:$2:00Z'));

async function pruneOldSnapshots(now) {
  for (const f of await fs.readdir(SNAPSHOTS_DIR)) {
    const age = now - timeOf(path.basename(f, '.json'));
    if (age > HISTORY_DAYS * 864e5) await fs.rm(path.join(SNAPSHOTS_DIR, f));
  }
}

export async function runPipeline() {
  console.log('[pipeline] Capturando portadas…');
  const snapshot = await collectAllOutlets();
  for (const o of snapshot.outlets) {
    console.log(
      `[collect] ${o.name}: ${o.status}${o.source ? ` por ${o.source}` : ''} (${o.itemCount} titulares, ${o.durationMs} ms)${o.error ? ` — ${o.error}` : ''}`
    );
  }
  const total = snapshot.outlets.reduce((n, o) => n + o.itemCount, 0);
  if (!total) throw new Error('Ningún medio devolvió titulares; no se guarda la captura.');

  const id = snapshotId(snapshot.capturedAt);
  await fs.mkdir(SNAPSHOTS_DIR, { recursive: true });
  await fs.writeFile(path.join(SNAPSHOTS_DIR, `${id}.json`), JSON.stringify(snapshot));
  await pruneOldSnapshots(Date.parse(snapshot.capturedAt));

  const radar = await buildRadar();
  console.log(
    `[pipeline] ${id}: ${total} titulares. Radar: ${radar.captures.length} capturas, ${radar.items.length} noticias, ${Object.keys(radar.topics).length} temas.`
  );
  return { id, capturedAt: snapshot.capturedAt, totalItems: total };
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  await runPipeline();
}
