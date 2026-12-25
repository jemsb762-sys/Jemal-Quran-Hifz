
'use strict';

// Jemal Quran + Nabr AI proxy
// Keep NABR_API_KEY in Render Environment only.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const WebSocket = require('ws');

const PORT = Number(process.env.PORT || 3000);
const API_KEY = (process.env.NABR_API_KEY || '').trim();
const APP_DIR = __dirname;
const MAX_CONNECTIONS_PER_IP = 3;
const UPSTREAM_TIMEOUT_MS = 12000;
const activeByIp = new Map();

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

const server = http.createServer((req, res) => {
  let u;

  try {
    u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    res.writeHead(400);
    return res.end('Bad request');
  }

  let pathname;

  try {
    pathname = decodeURIComponent(
      u.pathname === '/' ? '/index.html' : u.pathname
    );
  } catch {
    res.writeHead(400);
    return res.end('Bad path');
  }

  const file = path.resolve(APP_DIR, '.' + pathname);

  if (file !== APP_DIR && !file.startsWith(APP_DIR + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(
        err.code === 'ENOENT' ? 404 : 500,
        { 'Content-Type': 'text/plain; charset=utf-8' }
      );

      return res.end(
        err.code === 'ENOENT' ? 'Not found' : 'Server error'
      );
    }

    res.writeHead(200, {
      'Content-Type':
        mime[path.extname(file).toLowerCase()] ||
        'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control':
        path.extname(file).toLowerCase() === '.html'
          ? 'no-cache'
          : 'public, max-age=3600'
    });

    res.end(data);
  });
});

const wss = new WebSocket.Server({
  noServer: true,
  maxPayload: 1024 * 1024
});

function reject(socket, status, message) {
  if (!socket.destroyed) {
    socket.write(
      `HTTP/1.1 ${status}\r\n` +
      `Connection: close\r\n` +
      `Content-Type: text/plain; charset=utf-8\r\n\r\n` +
      message
    );

    socket.destroy();
  }
}

function ipOf(req) {
  const forwarded = req.headers['x-forwarded-for'];

  return (
    typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : req.socket.remoteAddress
  ) || 'unknown';
}

server.on('upgrade', (req, socket, head) => {
  let u;

  try {
    u = new URL(
      req.url,
      `http://${req.headers.host || 'localhost'}`
    );
  } catch {
    return reject(socket, '400 Bad Request', 'Bad request');
  }

  if (u.pathname !== '/nabr') {
    return reject(socket, '404 Not Found', 'Not found');
  }

  if (!API_KEY) {
    return reject(
      socket,
      '503 Service Unavailable',
      'Nabr is not configured: NABR_API_KEY is missing'
    );
  }

  // Same-origin browser protection
  const origin = req.headers.origin;

  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.host) {
        return reject(
          socket,
          '403 Forbidden',
          'Cross-origin connection denied'
        );
      }
    } catch {
      return reject(
        socket,
        '403 Forbidden',
        'Invalid origin'
      );
    }
  }

  const ip = ipOf(req);
  const active = activeByIp.get(ip) || 0;

  if (active >= MAX_CONNECTIONS_PER_IP) {
    return reject(
      socket,
      '429 Too Many Requests',
      'Too many active Nabr sessions'
    );
  }

  const upstreamUrl = new URL('wss://api.qurani.ai/v2');

  upstreamUrl.searchParams.set('api_key', API_KEY);

  const lang = u.searchParams.get('lang') || 'en';

  upstreamUrl.searchParams.set(
    'lang',
    ['ar', 'en', 'es', 'tr', 'id', 'ur'].includes(lang)
      ? lang
      : 'en'
  );

  upstreamUrl.searchParams.set('audio_format', 'wav');

  const upstream = new WebSocket(
    upstreamUrl.toString(),
    { maxPayload: 1024 * 1024 }
  );

  let settled = false;

  const timeout = setTimeout(() => {
    if (!settled) {
      settled = true;

      try {
        upstream.terminate();
      } catch {}

      reject(
        socket,
        '504 Gateway Timeout',
        'Nabr upstream connection timed out'
      );
    }
  }, UPSTREAM_TIMEOUT_MS);

  upstream.once('open', () => {
    if (settled || socket.destroyed) {
      try {
        upstream.close();
      } catch {}
      return;
    }

    settled = true;
    clearTimeout(timeout);

    activeByIp.set(ip, active + 1);

    wss.handleUpgrade(req, socket, head, client => {
      let closed = false;

      const closeBoth = () => {
        if (closed) return;
        closed = true;

        const n = Math.max(
          0,
          (activeByIp.get(ip) || 1) - 1
        );

        if (n) {
          activeByIp.set(ip, n);
        } else {
          activeByIp.delete(ip);
        }

        try {
          if (
            client.readyState === WebSocket.OPEN ||
            client.readyState === WebSocket.CONNECTING
          ) {
            client.close();
          }
        } catch {}

        try {
          if (
            upstream.readyState === WebSocket.OPEN ||
            upstream.readyState === WebSocket.CONNECTING
          ) {
            upstream.close();
          }
        } catch {}
      };

      client.on('message', (data, isBinary) => {
        if (upstream.readyState === WebSocket.OPEN) {
          upstream.send(data, { binary: isBinary });
        }
      });

      upstream.on('message', (data, isBinary) => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(data, { binary: isBinary });
        }
      });

      client.on('close', closeBoth);
      upstream.on('close', closeBoth);
      client.on('error', closeBoth);
      upstream.on('error', closeBoth);

      wss.emit('connection', client, req);
    });
  });

  upstream.once(
    'unexpected-response',
    (_request, response) => {
      if (settled) return;

      settled = true;
      clearTimeout(timeout);

      const status = response.statusCode || 502;

      try {
        upstream.terminate();
      } catch {}

      reject(
        socket,
        '502 Bad Gateway',
        status === 401 || status === 403
          ? 'Nabr rejected the API key. Check NABR_API_KEY and subscription.'
          : `Nabr upstream rejected the connection (${status}). Check Render logs.`
      );
    }
  );

  upstream.once('error', err => {
    if (settled) return;

    settled = true;
    clearTimeout(timeout);

    console.error(
      'Nabr upstream connection error:',
      err.message
    );

    reject(
      socket,
      '502 Bad Gateway',
      'Could not connect to Nabr. Check API key, subscription, and network.'
    );
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `Jemal Quran listening on port ${PORT}; ` +
    `Nabr key configured: ${Boolean(API_KEY)}`
  );
});
