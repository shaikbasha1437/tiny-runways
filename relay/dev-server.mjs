// Serve worker.js on http://localhost:8787 with Node (18+), for testing without a Cloudflare account:
//   node relay/dev-server.mjs   then open the site with ?relay=http://localhost:8787
import http from 'node:http'
import worker from './worker.js'

const env = { ALLOWED_ORIGINS: 'http://localhost:8765,https://shaikbasha1437.github.io', CACHE_SECONDS: '3' }
http.createServer(async (req, res) => {
  const r = await worker.fetch(new Request('http://localhost:8787' + req.url, {
    method: req.method, headers: { ...req.headers, 'cf-connecting-ip': req.socket.remoteAddress },
  }), env)
  res.writeHead(r.status, Object.fromEntries(r.headers))
  res.end(Buffer.from(await r.arrayBuffer()))
}).listen(8787, () => console.log('relay on http://localhost:8787'))
