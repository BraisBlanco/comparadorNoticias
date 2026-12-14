import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { runPipeline } from './pipeline.js';

const DOCS_DIR = path.resolve('docs');
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

let activeRefresh = null;

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
    const pathname = decodeURIComponent(reqUrl.pathname);

    if (pathname === '/api/status' && req.method === 'GET') {
      return sendJson(res, 200, {
        canRefresh: true,
        running: Boolean(activeRefresh),
      });
    }

    if (pathname === '/api/refresh' && req.method === 'POST') {
      try {
        if (!activeRefresh) {
          activeRefresh = runPipeline().finally(() => {
            activeRefresh = null;
          });
        }
        const snapshot = await activeRefresh;
        return sendJson(res, 200, {
          ok: true,
          id: snapshot.id,
          capturedAt: snapshot.capturedAt,
          totalItems: snapshot.clustering.totalItems,
          clusterCount: snapshot.clustering.clusterCount,
          sharedClusterCount: snapshot.clustering.sharedClusterCount,
        });
      } catch (err) {
        console.error('[serve] Error en /api/refresh:', err);
        return sendJson(res, 500, {
          ok: false,
          error: err.message || 'Error ejecutando la captura',
        });
      }
    }

    let relPath = pathname;
    if (relPath === '/') relPath = '/index.html';

    const fullPath = path.resolve(DOCS_DIR, `.${relPath}`);
    if (!fullPath.startsWith(DOCS_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    const data = await fs.readFile(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
    };
    if (relPath.startsWith('/data/')) {
      headers['Cache-Control'] = 'no-store';
    }
    res.writeHead(200, headers);
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Radar de Portadas disponible en http://localhost:${PORT}`);
});
