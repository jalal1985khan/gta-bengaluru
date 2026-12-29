// Serves the game and the multiplayer hub from one port. PORT and DATA_DIR can be set by the host.
import http from 'node:http';
import { EventEmitter } from 'node:events';
import next from 'next';
import { createHub } from './server/hub.mjs';
const dev = process.argv.includes('--dev'), port = +process.env.PORT || 3210;
if (!dev) process.env.NODE_ENV = 'production';
const bus = new EventEmitter(), app = next({ dev, port, httpServer: bus }); // Next gets a stand-in so it does not claim our /ws upgrades
await app.prepare();
const page = app.getRequestHandler(), hub = createHub({ dir: process.env.DATA_DIR || './data', port });
const srv = http.createServer((q, s) => (q.url === '/healthz' ? s.end('ok') : page(q, s)));
srv.on('upgrade', (q, sock, head) => { sock.on('error', () => {}); if (new URL(q.url, 'http://x').pathname === '/ws') hub.upgrade(q, sock, head); else if (!bus.emit('upgrade', q, sock, head)) sock.destroy(); });
srv.listen(port, () => console.log(`Namma Speed on http://localhost:${port}`));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { hub.flush(); process.exit(0); });
