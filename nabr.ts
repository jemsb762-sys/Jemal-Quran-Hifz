import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import WebSocket, { WebSocketServer } from "ws";

const server = createServer();
const wss = new WebSocketServer({
  server,
  path: "/api/nabr",
  maxPayload: 1024 * 1024,
});

function safeEqual(a, b) {
  const aa = Buffer.from(a);
  const bb = Buffer.from(b);
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}

wss.on("connection", (client, request) => {
  const requestUrl = new URL(request.url || "/", "https://vercel.invalid");
  const apiKey = process.env.NABR_API_KEY;
  const accessCode = process.env.APP_ACCESS_CODE;
  const suppliedCode = requestUrl.searchParams.get("access_code") || "";

  if (!apiKey || !accessCode) {
    client.close(1011, "Nabr server is not configured");
    return;
  }
  if (!safeEqual(suppliedCode, accessCode)) {
    client.close(1008, "Invalid access code");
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
  });
  const queue = [];
  let closing = false;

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

  upstream.on("error", () => closeBoth(1011, "Qurani.ai upstream connection failed"));
  client.on("error", () => closeBoth(1011, "Client WebSocket error"));
  client.on("close", () => closeBoth());
  upstream.on("close", (code, reason) => {
    if (!closing && client.readyState === WebSocket.OPEN) {
      closeBoth(code || 1011, reason.toString() || "Qurani.ai connection closed");
    }
  });
});

export default server;
