// node serve.js <dir> <port>: static server with gzip for text, like GitHub Pages
const http = require("http"), fs = require("fs"), path = require("path"), zlib = require("zlib");
const [dir, port] = process.argv.slice(2);
const T = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".avif": "image/avif", ".jpg": "image/jpeg", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json", ".json": "application/json" };
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]); if (p.endsWith("/")) p += "index.html";
  const f = path.join(dir, p);
  fs.readFile(f, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    const ext = path.extname(f), type = T[ext] || "application/octet-stream";
    const h = { "Content-Type": type, "Cache-Control": "max-age=600", "Date": new Date().toUTCString() };
    if (/text|javascript|svg|json/.test(type) && /gzip/.test(req.headers["accept-encoding"] || "")) { h["Content-Encoding"] = "gzip"; buf = zlib.gzipSync(buf); }
    h["Content-Length"] = buf.length; res.writeHead(200, h); res.end(buf);
  });
}).listen(+port, () => console.log("serving", dir, "on", port));
