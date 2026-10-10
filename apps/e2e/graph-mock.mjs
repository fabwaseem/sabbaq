import http from "node:http";

/** Enough of Graph for manual connect, registration, and template submit. */
export function startGraphMock(port) {
  const templates = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString("utf8");
    let body = {};
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        body = {};
      }
    }
    const path = url.pathname;
    const send = (payload, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(payload));
    };
    if (path.endsWith("/debug_token")) {
      send({ data: { is_valid: true, expires_at: 0, scopes: ["whatsapp_business_management", "whatsapp_business_messaging"] } });
      return;
    }
    if (path.endsWith("/subscribed_apps")) {
      send({ success: true });
      return;
    }
    if (path.endsWith("/register")) {
      send({ success: true });
      return;
    }
    if (path.endsWith("/message_templates") && req.method === "POST") {
      templates.push({
        name: body.name ?? "",
        language: body.language ?? "",
        status: "PENDING",
        category: body.category ?? "UTILITY",
      });
      send({ status: "PENDING", id: `tmpl_${templates.length}` });
      return;
    }
    if (path.endsWith("/message_templates")) {
      send({ data: templates });
      return;
    }
    if (path.endsWith("/phone_numbers")) {
      send({ data: [{ id: "109876543210", display_phone_number: "+971 50 000 0000" }] });
      return;
    }
    if (req.method === "GET" && /\/\d+$/.test(path)) {
      send({ id: path.split("/").pop(), display_phone_number: "+971 50 000 0000", verified_name: "Harbour Realty" });
      return;
    }
    send({ error: { message: `unmocked ${req.method} ${path}`, code: 100 } }, 404);
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}
