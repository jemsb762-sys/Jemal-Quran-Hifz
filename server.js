'use strict';
// Jemal Quran + Nabr AI secure server proxy
// IMPORTANT: Set NABR_API_KEY in Render Environment.
// Never put the API key in frontend JavaScript.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const WebSocket = require('ws');
const PORT = Number(process.env.PORT || 3000);
const API_KEY = String(process.env.NABR_API_KEY || '').trim();
const APP_DIR = __dirname;
const MAX_CONNECTIONS_PER_IP = 3;
const UPSTREAM_TIMEOUT_MS = 15000;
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
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    res.writeHead(400);
    return res.end('Bad request');
  }
  if (url.pathname === '/health') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    return res.end(JSON.stringify({
      status: 'ok',
      nabrConfigured: Boolean(API_KEY)
    }));
  }
  let pathname;
  try {
    pathname = decodeURIComponent(
      url.pathname === '/' ? '/index.html' : url.pathname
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
  if (socket.destroyed) return;
  socket.write(
    `HTTP/1.1 ${status}\r\n` +
    'Connection: close\r\n' +
    'Content-Type: text/plain; charset=utf-8\r\n\r\n' +
    message
  );
  socket.destroy();
}
function ipOf(req) {
  // Render runs behind a proxy. Use the first forwarded IP.
  const forwarded = req.headers['x-forwarded-for'];
  return (
    typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : req.socket.remoteAddress
  ) || 'unknown';
}
server.on('upgrade', (req, socket, head) => {
  let url;
  try {
    url = new URL(
      req.url,
      `http://${req.headers.host || 'localhost'}`
    );
  } catch {
    return reject(socket, '400 Bad Request', 'Bad request');
  }
  if (url.pathname !== '/nabr') {
    return reject(socket, '404 Not Found', 'Not found');
  }
  if (!API_KEY) {
    console.error('Nabr connection refused: NABR_API_KEY is missing');
    return reject(
      socket,
      '503 Service Unavailable',
      'Nabr is not configured on the server'
    );
  }
  // Only allow same-origin browser connections.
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
  const requestedLang = url.searchParams.get('lang') || 'en';
  upstreamUrl.searchParams.set(
    'lang',
    ['ar', 'en', 'es', 'tr', 'id', 'ur'].includes(requestedLang)
      ? requestedLang
      : 'en'
  );
  upstreamUrl.searchParams.set('audio_format', 'wav');
  let upstream;
  try {
    upstream = new WebSocket(upstreamUrl.toString(), {
      maxPayload: 1024 * 1024,
      handshakeTimeout: UPSTREAM_TIMEOUT_MS
    });
  } catch (error) {
    console.error('Nabr WebSocket creation failed:', error.message);
    return reject(
      socket,
      '502 Bad Gateway',
      'Could not create Nabr connection'
    );
  }
  let settled = false;
  let upgraded = false;
  let client = null;
  let closed = false;
  const timeout = setTimeout(() => {
    if (settled) return;
    settled = true;
    console.error('Nabr upstream connection timed out');
    try {
      upstream.terminate();
    } catch {}
    reject(
      socket,
      '504 Gateway Timeout',
      'Nabr upstream connection timed out'
    );
  }, UPSTREAM_TIMEOUT_MS);
  const cleanupTimeout = () => {
    clearTimeout(timeout);
  };
  const closeBoth = () => {
    if (closed) return;
    closed = true;
    cleanupTimeout();
    if (upgraded) {
      const count = Math.max(
        0,
        (activeByIp.get(ip) || 1) - 1
      );
      if (count > 0) {
        activeByIp.set(ip, count);
      } else {
        activeByIp.delete(ip);
      }
    }
    try {
      if (
        client &&
        (client.readyState === WebSocket.OPEN ||
         client.readyState === WebSocket.CONNECTING)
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
      } else if (upstream.readyState !== WebSocket.CLOSED) {
        upstream.terminate();
      }
    } catch {}
  };
  upstream.once('open', () => {
    if (settled || socket.destroyed) {
      try {
        upstream.close();
      } catch {}
      return;
    }
    settled = true;
    cleanupTimeout();
    try {
      wss.handleUpgrade(req, socket, head, ws => {
        client = ws;
        upgraded = true;
        activeByIp.set(ip, (activeByIp.get(ip) || 0) + 1);
        client.on('message', (data, isBinary) => {
          if (upstream.readyState === WebSocket.OPEN) {
            upstream.send(data, { binary: isBinary }, error => {
              if (error) {
                console.error('Nabr client-to-upstream send error:', error.message);
                closeBoth();
              }
            });
          }
        });
        upstream.on('message', (data, isBinary) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(data, { binary: isBinary }, error => {
              if (error) {
                console.error('Nabr upstream-to-client send error:', error.message);
                closeBoth();
              }
            });
          }
        });
        client.on('close', closeBoth);
        upstream.on('close', closeBoth);
        client.on('error', error => {
          console.error('Nabr client socket error:', error.message);
          closeBoth();
        });
        upstream.on('error', error => {
          console.error('Nabr upstream socket error:', error.message);
          closeBoth();
        });
        client.on('ping', data => {
          if (upstream.readyState === WebSocket.OPEN) {
            upstream.ping(data);
          }
        });
        upstream.on('ping', data => {
          if (client.readyState === WebSocket.OPEN) {
            client.ping(data);
          }
        });
        wss.emit('connection', client, req);
      });
    } catch (error) {
      console.error('Nabr client upgrade failed:', error.message);
      closeBoth();
    }
  });
  upstream.once('unexpected-response', (_request, response) => {
    if (settled) return;
    settled = true;
    cleanupTimeout();
    const status = response.statusCode || 502;
    console.error('Nabr upstream rejected connection:', status);
    try {
      upstream.terminate();
    } catch {}
    reject(
      socket,
      '502 Bad Gateway',
      status === 401 || status === 403
        ? 'Nabr rejected the server API key. Check the key and subscription.'
        : `Nabr upstream rejected the connection (${status}).`
    );
  });
  upstream.once('error', error => {
    if (settled) {
      if (upgraded) {
        console.error('Nabr upstream error:', error.message);
        closeBoth();
      }
      return;
    }
    settled = true;
    cleanupTimeout();
    console.error('Nabr upstream connection error:', error.message);
    reject(
      socket,
      '502 Bad Gateway',
      'Could not connect to Nabr. Check server configuration and network.'
    );
  });
  socket.on('error', error => {
    console.error('Nabr browser socket error:', error.message);
    closeBoth();
  });
});
server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `Jemal Quran listening on port ${PORT}; ` +
    `Nabr key configured: ${Boolean(API_KEY)}`
  );
});
process.on('unhandledRejection', error => {
  console.error('Unhandled promise rejection:', error);
});
process.on('uncaughtException', error => {
  console.error('Uncaught exception:', error);
});
