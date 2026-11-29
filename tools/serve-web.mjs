import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', 'app', 'src', 'main', 'assets');
const port = Number(process.env.PORT || 8080);

const mime = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.png':'image/png', '.jpg':'image/jpeg',
  '.jpeg':'image/jpeg', '.webp':'image/webp', '.gif':'image/gif', '.svg':'image/svg+xml', '.glb':'model/gltf-binary',
  '.gltf':'model/gltf+json', '.bin':'application/octet-stream', '.wasm':'application/wasm', '.mp3':'audio/mpeg',
  '.wav':'audio/wav', '.ogg':'audio/ogg', '.mp4':'video/mp4', '.woff':'font/woff', '.woff2':'font/woff2', '.ttf':'font/ttf'
};

function safe(p) {
  const d = decodeURIComponent(p.split('?')[0]);
  const rel = d === '/' ? '/index.html' : d;
  const full = path.resolve(root, '.' + rel);
  if (!full.startsWith(root)) return null;
  return full;
}

const server = http.createServer((req, res) => {
  const file = safe(req.url || '/');
  if (!file) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.stat(file, (err, st) => {
    let f = file;
    if (!err && st.isDirectory()) f = path.join(file, 'index.html');
    fs.readFile(f, (e, buf) => {
      if (e) { res.writeHead(404, {'Content-Type':'text/plain; charset=utf-8'}); res.end('Not found'); return; }
      const ext = path.extname(f).toLowerCase();
      res.writeHead(200, {
        'Content-Type': mime[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(buf);
    });
  });
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Last Standing dev server running at http://localhost:${port}`);
  console.log(`Serving: ${root}`);
});
