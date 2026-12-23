import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { createServer as createNetServer } from "node:net";
import { pipeline } from "node:stream/promises";
import { Duplex, Transform } from "node:stream";
import { pathToFileURL } from "node:url";

const CREDIT_BYTES = 2_000_000;
const IDLE_TIMEOUT = 120_000;
const hopHeaders = new Set([
  "connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection",
  "te", "trailer", "transfer-encoding", "upgrade",
]);

class ProxyError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function parseCredentials(request) {
  const auth = request.headers["proxy-authorization"];
  const encoded = typeof auth === "string" && /^Basic ([A-Za-z0-9+/]+=*)$/i.exec(auth);
  const plain = encoded ? Buffer.from(encoded[1], "base64").toString("utf8") : "";
  const slotMatch = /^dmproxy(?:-([A-Z]{2}))?-slot-([1-9][0-9]{0,4}):(dmr_[a-f0-9]{32})$/i.exec(plain);
  if (slotMatch) {
    return {
      country: slotMatch[1]?.toUpperCase(),
      slot: Number.parseInt(slotMatch[2], 10),
      apiKey: slotMatch[3],
    };
  }
  const match = /^dmproxy(?:-([A-Z]{2}))?(?:-session-([A-Za-z0-9_-]{1,64}))?:(dmr_[a-f0-9]{32})$/i.exec(plain);
  if (!match) throw new ProxyError(407, "Proxy authentication required");
  return { country: match[1]?.toUpperCase(), session: match[2] || undefined, apiKey: match[3] };
}

function proxyAuthorization(upstream) {
  return "Basic " + Buffer.from(upstream.username + ":" + upstream.password).toString("base64");
}

function forwardedHeaders(headers) {
  const connectionHeaders = String(headers.connection ?? "").toLowerCase().split(",").map(name => name.trim());
  return Object.fromEntries(Object.entries(headers).filter(
    ([name]) => !hopHeaders.has(name) && !connectionHeaders.includes(name),
  ));
}

// Each stream draws from the same per-order database balance. Credits from a
// grant are charged before forwarding; shutdown returns unspent credits.
function createMeter(call, orderId, apiKey, expiresAt) {
  const sessionId = randomUUID();
  let remaining = 0;
  let spent = 0;
  let creditRequested = false;
  let stopped = false;
  let queue = Promise.resolve();

  function transform() {
    return new Transform({
      transform(chunk, _encoding, callback) {
        const transfer = queue.then(async () => {
          let offset = 0;
          while (offset < chunk.length) {
            if (stopped || Date.now() >= expiresAt) throw new ProxyError(403, "Validity has ended");
            if (remaining === 0) {
              creditRequested = true;
              const result = await call({ action: "grant", orderId, sessionId, apiKey, bytes: CREDIT_BYTES });
              if (!Number.isSafeInteger(result.bytes) || result.bytes < 0 || result.bytes > CREDIT_BYTES) {
                throw new ProxyError(502, "Invalid bandwidth grant");
              }
              remaining = result.bytes;
              if (remaining === 0) throw new ProxyError(403, "Bandwidth limit reached");
              if (stopped || Date.now() >= expiresAt) throw new ProxyError(403, "Validity has ended");
            }
            const length = Math.min(remaining, chunk.length - offset);
            remaining -= length;
            spent += length;
            this.push(chunk.subarray(offset, offset + length));
            offset += length;
          }
        });
        queue = transfer.catch(() => {});
        transfer.then(() => callback(), callback);
      },
    });
  }

  async function close() {
    stopped = true;
    await queue;
    if (!creditRequested) return;
    const payload = { action: "close", orderId, sessionId, bytes: spent };
    try {
      await call(payload);
    } catch {
      // Close is idempotent, including when the first response timed out.
      await call(payload).catch(() => console.error("Rotating meter could not return unused credits."));
    }
  }

  return { transform, close };
}

function reportError(response, error) {
  if (response.headersSent) {
    response.destroy();
    return;
  }
  const status = error instanceof ProxyError ? error.statusCode : 502;
  const headers = { "content-type": "text/plain; charset=utf-8", connection: "close" };
  if (status === 407) headers["proxy-authenticate"] = 'Basic realm="DMProxy"';
  response.writeHead(status, headers);
  response.end(error instanceof ProxyError ? error.message : "Proxy connection failed");
}

function reportTunnelError(socket, error) {
  const status = error instanceof ProxyError ? error.statusCode : 502;
  const authHeader = status === 407 ? 'Proxy-Authenticate: Basic realm="DMProxy"\r\n' : "";
  socket.end("HTTP/1.1 " + status + " Proxy request failed\r\n" + authHeader + "Connection: close\r\nContent-Length: 0\r\n\r\n");
}

function replayForTls(socket, firstChunk) {
  // TLSSocket reads directly from a net.Socket's C++ _handle and would miss
  // bytes already pulled into JS. Wrapping in a Duplex without _handle makes
  // TLSSocket consume firstChunk and all subsequent socket data cleanly.
  const stream = new Duplex({
    read() {
      socket.resume();
    },
    write(chunk, encoding, callback) {
      if (socket.destroyed) return callback(new Error("Socket destroyed"));
      socket.write(chunk, encoding, callback);
    },
    final(callback) {
      socket.end(callback);
    },
    destroy(error, callback) {
      socket.destroy(error ?? undefined);
      callback(error);
    },
  });
  stream.remoteAddress = socket.remoteAddress;
  stream.remotePort = socket.remotePort;
  stream.remoteFamily = socket.remoteFamily;
  stream.setTimeout = (ms, cb) => { socket.setTimeout(ms, cb); return stream; };
  stream.setKeepAlive = (...args) => { socket.setKeepAlive(...args); return stream; };
  stream.setNoDelay = (...args) => { socket.setNoDelay(...args); return stream; };
  stream.ref = () => { socket.ref(); return stream; };
  stream.unref = () => { socket.unref(); return stream; };
  stream.push(firstChunk);
  socket.on("data", (chunk) => {
    if (!stream.push(chunk)) socket.pause();
  });
  socket.on("end", () => stream.push(null));
  socket.on("error", (error) => stream.destroy(error));
  socket.on("close", () => { if (!stream.destroyed) stream.destroy(); });
  return stream;
}

export function createRotatingGateway({ appUrl, secret, tls }) {
  const controlUrl = new URL("/api/rotating/gateway", appUrl);

  async function call(payload) {
    const response = await fetch(controlUrl, {
      method: "POST",
      headers: { "content-type": "application/json", "x-rotating-gateway-secret": secret },
      body: JSON.stringify(payload),
      redirect: "error",
      signal: AbortSignal.timeout(25_000),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new ProxyError(response.status === 401 && payload.action === "connect" ? 407 : response.status,
        data.error ?? "Rotating gateway unavailable");
    }
    return data;
  }

  async function authorize(request) {
    const credentials = parseCredentials(request);
    const session = await call({ action: "connect", ...credentials });
    const meter = createMeter(call, session.orderId, credentials.apiKey, session.expiresAt);
    return { ...session, meter };
  }

  async function forwardHttp(request, response) {
    let connection;
    let outbound;
    let timer;
    try {
      let target;
      try { target = new URL(request.url); } catch { throw new ProxyError(400, "Expected an absolute proxy URL"); }
      if (target.protocol !== "http:" || target.username || target.password || target.hash) {
        throw new ProxyError(400, "Use HTTP absolute form or CONNECT for HTTPS");
      }
      connection = await authorize(request);
      if (request.destroyed || response.destroyed) return;
      const { upstream, meter, expiresAt } = connection;
      const headers = forwardedHeaders(request.headers);
      headers.host = target.host;
      headers["proxy-authorization"] = proxyAuthorization(upstream);
      outbound = httpRequest({ hostname: upstream.host, port: upstream.port, method: request.method, path: target.href, headers });
      outbound.setTimeout(IDLE_TIMEOUT, () => outbound.destroy());
      timer = setTimeout(() => outbound.destroy(), Math.max(1, expiresAt - Date.now()));
      const result = new Promise((resolve, reject) => {
        outbound.once("response", resolve);
        outbound.once("error", reject);
      });
      const upload = pipeline(request, meter.transform(), outbound);
      const download = result.then((incoming) => {
        if (incoming.statusCode === 407) {
          incoming.destroy();
          throw new ProxyError(502, "Upstream proxy declined authentication");
        }
        response.writeHead(incoming.statusCode, forwardedHeaders(incoming.headers));
        return pipeline(incoming, meter.transform(), response);
      });
      try {
        await Promise.all([upload, download]);
      } catch (error) {
        outbound.destroy();
        await Promise.allSettled([upload, download]);
        throw error;
      }
    } catch (error) {
      reportError(response, error);
    } finally {
      clearTimeout(timer);
      await connection?.meter.close();
    }
  }

  async function forwardTunnel(request, client, head) {
    let connection;
    let outgoing;
    let upstreamSocket;
    let timer;
    let established = false;
    client.on("error", () => {});
    client.setTimeout(IDLE_TIMEOUT, () => client.destroy());
    try {
      let target;
      try { target = new URL("http://" + request.url); } catch { throw new ProxyError(400, "Invalid CONNECT authority"); }
      const port = /:(\d+)$/.exec(request.url)?.[1];
      if (!port || Number(port) < 1 || Number(port) > 65535
          || target.pathname !== "/" || target.username || target.password || target.hash || target.search) {
        throw new ProxyError(400, "Invalid CONNECT authority");
      }
      connection = await authorize(request);
      if (client.destroyed) return;
      const { meter, expiresAt, upstream } = connection;
      outgoing = httpRequest({
        hostname: upstream.host, port: upstream.port, method: "CONNECT", path: request.url,
        headers: { host: request.url, "proxy-authorization": proxyAuthorization(upstream) },
      });
      timer = setTimeout(() => { client.destroy(); outgoing.destroy(); upstreamSocket?.destroy(); },
        Math.max(1, expiresAt - Date.now()));
      outgoing.setTimeout(IDLE_TIMEOUT, () => outgoing.destroy());
      const tunnel = new Promise((resolve, reject) => {
        outgoing.once("connect", (response, socket, buffered) => {
          socket.on("error", () => {});
          if (response.statusCode === 200) resolve({ socket, buffered });
          else { socket.destroy(); reject(new ProxyError(502, "Upstream proxy declined the tunnel")); }
        });
        outgoing.once("error", reject);
      });
      outgoing.end();
      const { socket, buffered } = await tunnel;
      upstreamSocket = socket;
      if (client.destroyed) return;
      client.allowHalfOpen = false;
      upstreamSocket.allowHalfOpen = false;
      client.once("close", () => upstreamSocket.destroy());
      upstreamSocket.once("close", () => client.destroy());
      upstreamSocket.setTimeout(IDLE_TIMEOUT, () => upstreamSocket.destroy());
      if (head.length) client.unshift(head);
      if (buffered.length) upstreamSocket.unshift(buffered);
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      established = true;
      const upload = pipeline(client, meter.transform(), upstreamSocket);
      const download = pipeline(upstreamSocket, meter.transform(), client);
      try {
        await Promise.all([upload, download]);
      } catch {
        client.destroy();
        upstreamSocket.destroy();
        await Promise.allSettled([upload, download]);
      }
    } catch (error) {
      if (!established && !client.destroyed) reportTunnelError(client, error);
    } finally {
      clearTimeout(timer);
      upstreamSocket?.destroy();
      await connection?.meter.close();
    }
  }

  const httpServer = createHttpServer();
  httpServer.on("request", forwardHttp);
  httpServer.on("connect", forwardTunnel);
  if (!tls) return httpServer;

  const httpsServer = createHttpsServer(tls);
  httpsServer.on("secureConnection", (tlsSocket) => tlsSocket.setMaxListeners(20));
  httpsServer.on("request", forwardHttp);
  httpsServer.on("connect", forwardTunnel);

  // Accept both HTTPS (TLS) and plain HTTP proxy clients on the same port.
  // Byte 0x16 (22) starts a TLS handshake record (ClientHello); everything else
  // is routed to the plain HTTP proxy server for compatibility with tools that
  // only speak HTTP proxies.
  const server = createNetServer((socket) => {
    socket.on("error", () => {});
    socket.setTimeout(IDLE_TIMEOUT, () => socket.destroy());
    socket.once("data", (chunk) => {
      socket.pause();
      socket.setTimeout(0);
      if (chunk[0] === 0x16) {
        httpsServer.emit("connection", replayForTls(socket, chunk));
      } else {
        socket.unshift(chunk);
        httpServer.emit("connection", socket);
        socket.resume();
      }
    });
  });
  server.on("close", () => {
    httpServer.close();
    httpsServer.close();
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const secret = process.env.ROTATING_GATEWAY_SECRET?.trim();
  if (!secret || secret.length < 32) throw new Error("ROTATING_GATEWAY_SECRET must be at least 32 characters");
  const endpoint = new URL(process.env.ROTATING_GATEWAY_URL ?? "http://localhost:3128");
  const appUrl = new URL(process.env.ROTATING_GATEWAY_APP_URL ?? "http://localhost:3000");
  const host = process.env.ROTATING_GATEWAY_BIND ?? "127.0.0.1";
  const port = Number(process.env.ROTATING_GATEWAY_PORT ?? (endpoint.port || (endpoint.protocol === "https:" ? 443 : 80)));
  let tls;
  if (endpoint.protocol === "https:") {
    const cert = process.env.ROTATING_GATEWAY_TLS_CERT_PEM
      || (process.env.ROTATING_GATEWAY_TLS_CERT && readFileSync(process.env.ROTATING_GATEWAY_TLS_CERT));
    const key = process.env.ROTATING_GATEWAY_TLS_KEY_PEM
      || (process.env.ROTATING_GATEWAY_TLS_KEY && readFileSync(process.env.ROTATING_GATEWAY_TLS_KEY));
    if (!cert || !key) throw new Error("The HTTPS gateway requires a TLS certificate and private key");
    tls = { cert, key };
  }
  if (!tls && !["127.0.0.1", "::1", "localhost"].includes(host)) {
    throw new Error("External gateway listeners require TLS");
  }
  createRotatingGateway({ appUrl, secret, tls }).listen(port, host, () => {
    console.log("Rotating gateway listening on " + host + ":" + port);
  });
}
