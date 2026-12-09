import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import type { OfficeMessage } from '../../../frontend/src/office3d/realtime/contract';

/**
 * Servidor do escritório: entrega a página (frontend/dist) e transmite os eventos
 * por WebSocket em /office. Somente leitura: mensagens recebidas são ignoradas.
 */

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

export interface OfficeServer {
  broadcast(m: OfficeMessage): void;
  clients(): number;
  close(): Promise<void>;
  url: string;
}

export function startOfficeServer(opts: { host: string; port: number; staticDir: string; snapshot: () => OfficeMessage }): Promise<OfficeServer> {
  const root = path.resolve(opts.staticDir);
  const hasUi = fs.existsSync(path.join(root, 'index.html'));

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, mode: 'PAPER', clients: wss.clients.size }));
      return;
    }
    if (!hasUi) {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Motor PAPER rodando. O escritório ainda não foi compilado: rode "npm start" na raiz do projeto.\n');
      return;
    }
    let file = path.resolve(root, `.${decodeURIComponent(url.pathname)}`);
    if (!file.startsWith(root + path.sep) && file !== root) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    const type = MIME[path.extname(file)] ?? 'application/octet-stream';
    const cache = file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache';
    res.writeHead(200, { 'content-type': type, 'cache-control': cache });
    fs.createReadStream(file).pipe(res);
  });

  const wss = new WebSocketServer({ server, path: '/office' });
  wss.on('connection', (socket: WebSocket) => {
    socket.send(JSON.stringify(opts.snapshot()));
    socket.on('message', () => {
      /* somente leitura */
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port, opts.host, () => {
      resolve({
        url: `http://${opts.host === '0.0.0.0' ? 'localhost' : opts.host}:${opts.port}`,
        broadcast(m) {
          const data = JSON.stringify(m);
          for (const c of wss.clients) if (c.readyState === c.OPEN) c.send(data);
        },
        clients: () => wss.clients.size,
        close: () =>
          new Promise<void>((done) => {
            for (const c of wss.clients) c.terminate();
            wss.close(() => server.close(() => done()));
          }),
      });
    });
  });
}
