// A static file server, for previewing box.html the way a host would serve it —
// no geometry, no API routes, just files.
//
//   node serve-static.mjs            → http://localhost:4322/box.html
//
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';

const PORT = Number(process.env.PORT) || 4322;
const ROOT = process.cwd();
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.stl': 'model/stl',
};

http.createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const rel = normalize(path).replace(/^([/\\.])+/, '');
  const file = join(ROOT, rel || 'index.html');
  if (!file.startsWith(ROOT + sep) && file !== ROOT) {
    res.writeHead(403).end('outside the folder');
    return;
  }
  try {
    const body = await readFile(extname(file) ? file : join(file, 'index.html'));
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  }
}).listen(PORT, () => {
  console.log(`static host on http://localhost:${PORT}/box.html`);
});
