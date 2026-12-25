
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const WebSocket = require('ws');

const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.NABR_API_KEY;
const ACCESS_CODE = process.env.APP_ACCESS_CODE;

// App files are in the repository root
const APP_DIR = __dirname;

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav'
};

const server = http.createServer((req, res) => {
  let u;

  try {
    u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch (error) {
    res.writeHead(400);
    return res.end('Bad request');
  }

  let pathname;

  try {
    pathname = decodeURIComponent(u.pathname);
  } catch (error) {
    res.writeHead(400);
    return res.end('Invalid URL');
  }

  if (pathname === '/') pathname = '/index.html';

  const file = path.resolve(APP_DIR, '.' + pathname);
  const relative = path.relative(APP_DIR, file);

  // Prevent access outside the application directory
  if (
    relative.startsWith('..') ||
    path.isAbsolute(relative)
  ) {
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

    const ext = path.extname(file).toLowerCase();

    res.writeHead(200, {
      'Content-Type': mime[ext] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control':
        ext === '.html'
          ? 'no-cache'
          : 'public, max-age=3600'
    });

    res.end(data);
  });
});

// Nabr WebSocket connection
const wss = new WebSocket.Server({
  noServer: true,
  maxPayload: 1024 * 1024
});

server.on('upgrade', (req, socket, head) => {
  let u;

  try {
    u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch (error) {
    socket.destroy();
    return;
  }

  if (u.pathname !== '/nabr') {
    socket.destroy();
    return;
  }

  if (!API_KEY || !ACCESS_CODE) {
    socket.write(
      'HTTP/1.1 503 Service Unavailable\r\n\r\nNabr server is not configured'
    );
    socket.destroy();
    return;
  }

  if (u.searchParams.get('access_code') !== ACCESS_CODE) {
    socket.write(
      'HTTP/1.1 401 Unauthorized\r\n\r\nInvalid access code'
    );
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, client => {
    wss.emit('connection', client, u);
  });
});

wss.on('connection', (client, u) => {
  const upstreamUrl = new URL('wss://api.qurani.ai/v2');

  upstreamUrl.searchParams.set('api_key', API_KEY);

  const lang = u.searchParams.get('lang');

  upstreamUrl.searchParams.set(
    'lang',
    ['ar', 'en', 'es', 'tr', 'id', 'ur'].includes(lang)
      ? lang
      : 'en'
  );

  upstreamUrl.searchParams.set('audio_format', 'wav');

  const upstream = new WebSocket(upstreamUrl.toString(), {
    maxPayload: 1024 * 1024
  });

  const queue = [];

  client.on('message', (data, isBinary) => {
    if (upstream.readyState === WebSocket.OPEN) {
      upstream.send(data, { binary: isBinary });
    } else if (upstream.readyState === WebSocket.CONNECTING) {
      queue.push([data, isBinary]);
    }
  });

  upstream.on('open', () => {
    while (
      queue.length &&
      client.readyState === WebSocket.OPEN
    ) {
      const [data, isBinary] = queue.shift();
      upstream.send(data, { binary: isBinary });
    }
  });

  upstream.on('message', (data, isBinary) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data, { binary: isBinary });
    }
  });

  const closeBoth = () => {
    try {
      if (
        client.readyState === WebSocket.OPEN ||
        client.readyState === WebSocket.CONNECTING
      ) {
        client.close();
      }
    } catch (error) {}

    try {
      if (
        upstream.readyState === WebSocket.OPEN ||
        upstream.readyState === WebSocket.CONNECTING
      ) {
        upstream.close();
      }
    } catch (error) {}
  };

  client.on('close', closeBoth);
  upstream.on('close', closeBoth);
  client.on('error', closeBoth);
  upstream.on('error', closeBoth);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Jemal Quran listening on ${PORT}`);
});
