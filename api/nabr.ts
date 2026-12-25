import { createServer } from "node:http";
import WebSocket, { WebSocketServer } from "ws";

const server = createServer();
const wss = new WebSocketServer({
  server,
  path: "/api/nabr",
  maxPayload: 1024 * 1024,
});

wss.on("connection", (client, request) => {
  const requestUrl = new URL(request.url || "/", "https://vercel.invalid");
  const apiKey = process.env.NABR_API_KEY;
  if (!apiKey) {
    client.close(1011, "Nabr server is not configured: NABR_API_KEY is missing");
    return;
  }

  const langParam = requestUrl.searchParams.get("lang") || "en";
  const lang = ["ar", "en", "es", "tr", "id", "ur"].includes(langParam)
    ? langParam
    : "en";

  const upstreamUrl = new URL("wss://api.qurani.ai/v2");
  upstreamUrl.searchParams.set("api_key", apiKey);
  upstreamUrl.searchParams.set("lang", lang);
  upstreamUrl.searchParams.set("audio_format", "wav");

  const upstream = new WebSocket(upstreamUrl.toString(), {
    maxPayload: 1024 * 1024,
    handshakeTimeout: 15000,
  });
  const queue = [];
  let closing = false;
  let upstreamOpened = false;
  const closeWithUpstreamError = (message) => {
    const safe = String(message || "Unknown upstream error")
      .replace(/[\\r\\n]+/g, " ")
      .slice(0, 100);
    console.error("[Nabr upstream]", safe);
    closeBoth(1011, "Qurani.ai: " + safe);
  };

  const closeBoth = (code = 1000, reason = "Connection closed") => {
    if (closing) return;
    closing = true;
    const validCode = code === 1000 || (code >= 3000 && code <= 4999) ? code : 1011;
    const safeReason = String(reason || "Connection closed").slice(0, 120);
    try {
      if (client.readyState === WebSocket.OPEN) client.close(validCode, safeReason);
      else if (client.readyState === WebSocket.CONNECTING) client.terminate();
    } catch {}
    try {
      if (upstream.readyState === WebSocket.OPEN) upstream.close(validCode, safeReason);
      else if (upstream.readyState === WebSocket.CONNECTING) upstream.terminate();
    } catch {}
  };

  client.on("message", (data, isBinary) => {
    if (upstream.readyState === WebSocket.OPEN) {
      upstream.send(data, { binary: isBinary });
    } else if (upstream.readyState === WebSocket.CONNECTING) {
      if (queue.length >= 40) {
        closeBoth(1013, "Upstream is not ready");
        return;
      }
      queue.push({ data, binary: isBinary });
    }
  });

  upstream.on("open", () => {
    upstreamOpened = true;
    console.log("[Nabr upstream] Connected to Qurani.ai");
    while (queue.length && client.readyState === WebSocket.OPEN) {
      const item = queue.shift();
      upstream.send(item.data, { binary: item.binary });
    }
  });

  upstream.on("message", (data, isBinary) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data, { binary: isBinary });
    }
  });

  upstream.on("unexpected-response", (_request, response) => {
    let body = "";
    response.setEncoding("utf8");
    response.on("data", (chunk) => {
      if (body.length < 500) body += chunk;
    });
    response.on("end", () => {
      closeWithUpstreamError(
        "HTTP " + response.statusCode + (body.trim() ? " " + body.trim() : "")
      );
    });
  });
  upstream.on("error", (error) => {
    closeWithUpstreamError(
      (upstreamOpened ? "socket error: " : "connect error: ") +
      (error && error.message ? error.message : "unknown")
    );
  });
  client.on("error", () => closeBoth(1011, "Client WebSocket error"));
  client.on("close", () => closeBoth());
  upstream.on("close", (code, reason) => {
    if (!closing && client.readyState === WebSocket.OPEN) {
      closeBoth(code || 1011, reason.toString() || "Qurani.ai connection closed");
    }
  });
});

export default server;
