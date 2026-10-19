"use strict";

/**
 * PID 1 for the standalone server. Next's own SIGTERM handler closes and exits
 * immediately, which is too fast for Traefik. This process keeps serving for
 * SHUTDOWN_DRAIN_MS (default 9s) with /api/health at 503, then closes.
 */
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const net = require("node:net");
const path = require("node:path");

process.env.NEXT_MANUAL_SIG_HANDLE = "true";

const FORCE_MS = 25_000;
const DEFAULT_DRAIN_MS = 9_000;
const HEALTH_PATHS = new Set(["/api/health", "/health"]);

function drainMs() {
  const raw = process.env.SHUTDOWN_DRAIN_MS;
  if (raw == null || String(raw).trim() === "") return DEFAULT_DRAIN_MS;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return DEFAULT_DRAIN_MS;
  return value;
}

const servers = new Set();

function watch(proto) {
  const listen = proto.listen;
  if (!listen || listen.__sabbaqWrapped) return;
  function wrapped(...args) {
    servers.add(this);
    if (!this.__sabbaqEmit) {
      this.__sabbaqEmit = true;
      const emit = this.emit;
      this.emit = function (event, ...eventArgs) {
        if (event === "request" && globalThis.__sabbaqDraining === true) {
          const req = eventArgs[0];
          const res = eventArgs[1];
          const pathname = String(req?.url || "").split("?")[0];
          if (req?.method === "GET" && HEALTH_PATHS.has(pathname) && res && !res.headersSent && !res.writableEnded) {
            const body = JSON.stringify({ status: "draining" });
            res.writeHead(503, {
              "content-type": "application/json; charset=utf-8",
              "cache-control": "no-store",
              "content-length": Buffer.byteLength(body),
            });
            res.end(body);
            return true;
          }
        }
        return emit.call(this, event, ...eventArgs);
      };
    }
    return listen.apply(this, args);
  }
  wrapped.__sabbaqWrapped = true;
  proto.listen = wrapped;
}

for (const Proto of [net.Server, http.Server, https.Server]) watch(Proto.prototype);

let shuttingDown = false;

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  globalThis.__sabbaqDraining = true;
  const drain = drainMs();
  console.log(`[shutdown] draining for ${drain}ms`);
  setTimeout(() => process.exit(0), FORCE_MS);
  setTimeout(() => {
    const list = [...servers];
    if (list.length === 0) process.exit(0);
    let pending = list.length;
    const finished = () => {
      pending -= 1;
      if (pending <= 0) process.exit(0);
    };
    for (const server of list) {
      try {
        server.close(() => finished());
        if (typeof server.closeIdleConnections === "function") server.closeIdleConnections();
      } catch {
        finished();
      }
    }
  }, drain);
}

const originalOn = process.on.bind(process);
const originalOnce = process.once.bind(process);
const originalPrepend = process.prependListener.bind(process);
const originalPrependOnce = process.prependOnceListener.bind(process);

function swallow(event) {
  return event === "SIGTERM" || event === "SIGINT";
}

process.on = function on(event, listener) {
  if (swallow(event)) return process;
  return originalOn(event, listener);
};
process.addListener = process.on;
process.once = function once(event, listener) {
  if (swallow(event)) return process;
  return originalOnce(event, listener);
};
process.prependListener = function prepend(event, listener) {
  if (swallow(event)) return process;
  return originalPrepend(event, listener);
};
process.prependOnceListener = function prependOnce(event, listener) {
  if (swallow(event)) return process;
  return originalPrependOnce(event, listener);
};

originalOn("SIGTERM", shutdown);
originalOn("SIGINT", shutdown);

function findServer() {
  const candidates = [
    process.env.STANDALONE_SERVER,
    path.join(__dirname, "server.js"),
    path.join(__dirname, "../.next/standalone/server.js"),
    path.join(process.cwd(), "server.js"),
    path.join(process.cwd(), ".next/standalone/server.js"),
  ].filter(Boolean);
  return candidates.find((file) => fs.existsSync(file)) || "";
}

const serverPath = findServer();
if (!serverPath) {
  console.error("standalone server.js not found");
  process.exit(1);
}
process.chdir(path.dirname(path.resolve(serverPath)));
require(path.resolve(serverPath));
