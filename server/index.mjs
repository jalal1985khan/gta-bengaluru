// The multiplayer server on its own, for when the game itself is hosted elsewhere (for example on Vercel).
// PORT, DATA_DIR: set by the host. ALLOWED_ORIGINS: comma separated addresses of the game. TRUST_PROXY=1: behind the host's proxy.
import http from 'node:http';
import { createHub } from './hub.mjs';
const port = +process.env.PORT || 3211, origins = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim().replace(/\/+$/, '').toLowerCase()).filter(Boolean), dir = process.env.DATA_DIR || './data';
if (!origins.length) console.warn('ALLOWED_ORIGINS is empty: browsers on another address will be refused.');
const hub = createHub({ dir, port, origins, share: false, proxy: process.env.TRUST_PROXY === '1' });
const srv = http.createServer((q, s) => { s.setHeader('content-type', 'text/plain'); if (q.url !== '/healthz' && q.url !== '/') s.statusCode = 404; s.end(s.statusCode === 404 ? 'not found' : 'ok'); });
srv.on('upgrade', (q, sock, head) => { sock.on('error', () => {}); let p = ''; try { p = new URL(q.url, 'http://x').pathname; } catch { } if (p === '/ws') hub.upgrade(q, sock, head); else sock.destroy(); });
srv.listen(port, '0.0.0.0', () => console.log(`Multiplayer server on port ${port}, data in ${dir}, allowed: ${origins.join(', ') || 'none'}`));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { hub.flush(); process.exit(0); });
