"use strict";

const http = require("node:http");

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const hold = Number(url.searchParams.get("hold") || "0");
  if (Number.isFinite(hold) && hold > 0) await new Promise((resolve) => setTimeout(resolve, hold));
  const draining = globalThis.__sabbaqDraining === true && url.pathname === "/api/health";
  const body = JSON.stringify({ status: draining ? "draining" : "ok", path: url.pathname });
  res.writeHead(draining ? 503 : 200, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(body);
});

server.listen(Number(process.env.PORT), "127.0.0.1");
