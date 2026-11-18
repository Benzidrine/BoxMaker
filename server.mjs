import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync, writeFileSync } from 'node:fs';
import { toBinarySTL, openEdges } from './stl.mjs';
import { makeModel, describe } from './models.mjs';

const PORT = Number(process.env.PORT) || 4321;
// Set BUILDER_ONLY=1 to serve the three-field builder at / instead of the full
// tuning page — that is the whole app when the tool is deployed on its own.
const BUILDER_ONLY = process.env.BUILDER_ONLY === '1';

// The page asks for the mesh and the info separately for the same settings;
// keep the last few builds so a slider change is only computed once.
const cache = new Map();
async function getModel(shape, params) {
  const key = `${shape}:${JSON.stringify(params)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 30000) return hit.value;
  const value = await makeModel(shape, params);
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 8) cache.delete(cache.keys().next().value);
  return value;
}

const json = (res, code, body) => {
  const s = JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(s) });
  res.end(s);
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const params = Object.fromEntries(url.searchParams);
  const shape = ['box', 'flush', 'edge', 'square', 'vase'].includes(params.shape)
    ? params.shape
    : 'cup';
  delete params.shape;
  const partId = params.part;
  delete params.part;

  try {
    const page = url.pathname === '/builder' || url.pathname === '/builder.html'
      || (BUILDER_ONLY && (url.pathname === '/' || url.pathname === '/index.html'))
      ? './builder.html'
      : (url.pathname === '/' || url.pathname === '/index.html' ? './index.html' : null);

    if (page) {
      const html = await readFile(new URL(page, import.meta.url));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(html);
    }

    if (url.pathname === '/api/info') {
      const model = await getModel(shape, params);
      return json(res, 200, describe(model));
    }

    if (url.pathname === '/api/model' || url.pathname === '/api/download') {
      const model = await getModel(shape, params);
      const part = model.parts.find((p) => p.id === partId) || model.parts[0];
      const holes = openEdges(part.mesh);
      if (holes.open || holes.over) {
        console.error(`${part.filename}: not watertight `
          + `(${holes.open} open edges, ${holes.over} over-used)`);
        return json(res, 500, {
          error: `${part.filename} came out with ${holes.open} open edges — `
            + 'try a different size or turn the panel anchor off.',
        });
      }
      const buf = toBinarySTL(part.mesh, part.filename);
      if (url.pathname === '/api/download') {
        mkdirSync('out', { recursive: true });
        writeFileSync(`out/${part.filename}`, buf);
        console.log(`saved out/${part.filename}`);
      }
      res.writeHead(200, {
        'Content-Type': 'model/stl',
        'Content-Length': buf.length,
        'Content-Disposition': `attachment; filename="${part.filename}"`,
      });
      return res.end(buf);
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  } catch (err) {
    if (url.pathname.startsWith('/api/')) return json(res, 400, { error: err.message });
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(err.message);
  }
});

server.listen(PORT, () => {
  console.log(`part generator on http://localhost:${PORT}`);
});
