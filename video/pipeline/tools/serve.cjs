// node tools/serve.cjs <dir> [port] : minimal static server so record_site.cjs can load the built site (apps/site/dist)
const http = require('http'); const fs = require('fs'); const path = require('path')
const root = path.resolve(process.argv[2] || '.'); const port = +(process.argv[3] || 8771)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.wasm': 'application/wasm', '.ico': 'image/x-icon' }
http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html'
  const f = path.join(root, p); if (!f.startsWith(root)) { res.writeHead(403); return res.end() }
  fs.readFile(f, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found') }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }); res.end(buf)
  })
}).listen(port, '127.0.0.1', () => console.log('serving', root, 'on', port))
