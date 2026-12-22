import http from "node:http";
import fs from "node:fs";
import { randomInt, randomUUID } from "node:crypto";
import { WebSocketServer } from "ws";
import {
  room,
  add,
  action,
  tick,
  settings,
  check,
  messages,
  addBot,
} from "./public/game.js";
const words = JSON.parse(fs.readFileSync("public/words.json"));
export function logger(dir) {
  fs.mkdirSync(dir, { recursive: true });
  function clean() {
    for (let f of fs.readdirSync(dir))
      if (
        /^\d{4}-\d\d-\d\d\.jsonl$/.test(f) &&
        Date.parse(f.slice(0, 10)) <
          Date.parse(new Date().toISOString().slice(0, 10)) - 89 * 86400000
      )
        fs.unlinkSync(dir + "/" + f);
  }
  clean();
  setInterval(clean, 3600000).unref();
  return (event, data) => {
    let time = new Date().toISOString();
    fs.appendFileSync(
      dir + "/" + time.slice(0, 10) + ".jsonl",
      JSON.stringify({ time, event, ...data }) + "\n",
    );
  };
}
export function allowed(s, now) {
  if (!s.until || now >= s.until) {
    s.until = now + 1000;
    s.count = 0;
  }
  return ++s.count <= 20;
}
export function create(
  dir = "/data/logs",
  password = process.env.ADMIN_PASSWORD,
) {
  let rooms = new Map(),
    log = logger(dir),
    ws = new WebSocketServer({ noServer: true, maxPayload: 2048 });
  const send = (s, data) => {
    if (s?.readyState === 1) {
      if (s.bufferedAmount > 250000) return s.terminate();
      s.send(JSON.stringify(data));
    }
  };
  const list = () => {
    let items = [...rooms.values()]
      .filter((r) => r.g.phase === "lobby" && r.g.players.length < 8)
      .map(({ g, code }) => ({
        code,
        n: g.players.length,
        host: g.players.find((p) => p.id === g.host)?.name,
        used: g.players.map((p) => p.color),
      }));
    for (let s of ws.clients) if (!s.r) send(s, { items });
  };
  function update(r) {
    let { g, code } = r;
    if (g.phase === "end" && !r.done) {
      r.done = true;
      log("results", {
        code,
        players: g.players.map(({ name, score, wins }) => ({
          name,
          score,
          wins,
        })),
      });
    }
    for (let [p, c] of r.links)
      send(c.s, { g, code, id: p.id, token: c.token, now: Date.now() });
    if (r.last !== g.phase || g.phase === "lobby") list();
    r.last = g.phase;
  }
  function detach(s, error) {
    if (s) {
      s.r = s.p = null;
      send(s, { left: true, error });
    }
  }
  function close(r, reason) {
    rooms.delete(r.code);
    log("closed", { code: r.code, reason });
    for (let [p, c] of r.links) {
      log("leave", { code: r.code, name: p.name, ip: c.ip, reason });
      detach(c.s, "Room closed.");
    }
    list();
  }
  function remove(r, p, reason) {
    let { g, code } = r,
      c = r.links.get(p);
    log("leave", { code, name: p.name, ip: c?.ip, reason });
    detach(c?.s, reason === "kick" ? "Removed from room." : undefined);
    r.links.delete(p);
    p.online = false;
    p.gone = true;
    p.hp = 0;
    p.ready = true;
    if (["lobby", "end"].includes(g.phase))
      g.players = g.players.filter((q) => q !== p);
    if (!r.links.size) return close(r, "empty");
    if (g.host === p.id) g.host = [...r.links.keys()][0].id;
    if (g.phase === "turn" && g.players.filter((q) => q.hp).length <= 1)
      g.deadline = 0;
    update(r);
    list();
  }
  function connect(r, s, p, c) {
    s.r = r;
    s.p = p;
    c.s = s;
    c.ip = s.ip;
    p.online = true;
    r.links.set(p, c);
    log("join", { code: r.code, name: p.name, ip: s.ip });
    update(r);
  }
  function handle(s, m) {
    check(m && typeof m.type === "string");
    let r = s.r,
      p = s.p;
    if (!r) {
      if (m.type === "resume") {
        r = rooms.get(m.code);
        if (r)
          for (let [q, c] of r.links)
            if (
              c.token === m.token &&
              (!c.expires || c.s || c.expires > Date.now())
            ) {
              if (c.s) {
                detach(c.s, "Connected elsewhere.");
                c.s.close();
              }
              return connect(r, s, q, c);
            }
        return send(s, { left: true, error: "Room or seat expired." });
      }
      check(["create", "join"].includes(m.type));
      let fresh = m.type === "create";
      if (fresh) {
        check(rooms.size < 100, "Room limit reached.");
        check(
          [...rooms.values()].filter((q) => q.ip === s.ip).length < 5,
          "Too many rooms from this computer.",
        );
        let code;
        do {
          code = Array.from({ length: 4 }, () =>
            String.fromCharCode(65 + randomInt(26)),
          ).join("");
        } while (rooms.has(code));
        r = { code, ip: s.ip, g: room(), links: new Map() };
      } else r = rooms.get(m.code);
      check(r, "Room not found.");
      p = add(r.g, m.name, m.color, words);
      if (fresh) {
        r.g.host = p.id;
        rooms.set(r.code, r);
        log("created", { code: r.code, ip: s.ip });
      }
      return connect(r, s, p, { token: randomUUID() });
    }
    let g = r.g;
    if (m.type === "chat") {
      let c = r.links.get(p);
      check(messages.includes(m.text), "Choose a quick message.");
      check(!(Date.now() < c.nextChat), "Wait a moment before sending again.");
      c.nextChat = Date.now() + 3000;
      log("chat", { code: r.code, name: p.name, ip: s.ip, text: m.text });
      for (let { s } of r.links.values())
        send(s, { chat: p.name + " · " + m.text });
      return;
    }
    if (m.type === "leave") return remove(r, p, "left");
    if (["bot", "remove", "start", "settings"].includes(m.type))
      check(g.host === p.id, "Host only.");
    if (m.type === "settings") {
      check(g.phase === "lobby");
      g.options = settings(m.options);
    } else if (m.type === "bot") addBot(g, m.level, words);
    else if (m.type === "remove") {
      let q = g.players.find((q) => q.id === m.id);
      check(g.phase === "lobby" && q?.level);
      return remove(r, q, "removed");
    } else {
      action(g, p, m);
      if (m.type === "start") r.done = false;
    }
    update(r);
  }
  ws.on("connection", (s, req) => {
    s.ip =
      req.headers["x-forwarded-for"]?.split(",").at(-1).trim() ||
      req.socket.remoteAddress;
    s.on("error", () => {});
    s.on("pong", () => (s.alive = true));
    s.on("message", (buf, binary) => {
      if (!allowed(s, Date.now())) return s.close(1008, "Rate limit");
      try {
        check(!binary);
        handle(s, JSON.parse(buf));
      } catch (e) {
        send(s, {
          error: e instanceof SyntaxError ? "Invalid message." : e.message,
        });
      }
    });
    s.on("close", () => {
      if (s.r) {
        let c = s.r.links.get(s.p);
        c.s = null;
        c.expires = Date.now() + 120000;
        s.p.online = false;
        log("leave", {
          code: s.r.code,
          name: s.p.name,
          ip: s.ip,
          reason: "disconnect",
        });
        update(s.r);
      }
    });
    list();
  });
  let loop = setInterval(() => {
    for (let r of rooms.values()) {
      for (let [p, c] of r.links)
        if (!c.s && Date.now() >= c.expires) remove(r, p, "expired");
      if (r.links.size && tick(r.g)) update(r);
    }
  }, 100).unref();
  let ping = setInterval(() => {
    for (let s of ws.clients) {
      if (s.alive === false) s.terminate();
      else {
        s.alive = false;
        s.ping();
      }
    }
  }, 15000).unref();
  let server = http.createServer((req, res) => {
    let path = req.url.split("?")[0];
    res.setHeader("Cache-Control", "no-store");
    if (path === "/admin" || path === "/rooms") {
      let auth = Buffer.from(
        (req.headers.authorization || "").slice(6),
        "base64",
      ).toString();
      if (!password || auth !== "admin:" + password) {
        res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Crater Club"' });
        return res.end("Administrator login required.");
      }
      if (path === "/rooms") {
        res.setHeader("Content-Type", "application/json");
        if (req.method === "POST") {
          if (req.headers["x-club"] !== "admin") {
            res.writeHead(403);
            return res.end();
          }
          let args = new URL(req.url, "http://localhost").searchParams,
            r = rooms.get(args.get("code"));
          if (r) {
            let id = args.get("id"),
              p = r.g.players.find((q) => String(q.id) === id);
            if (!id || p) {
              log("admin", {
                code: r.code,
                action: id ? "kick" : "close",
                name: p?.name,
                ip: req.headers["x-forwarded-for"] || req.socket.remoteAddress,
              });
              if (p) remove(r, p, "kick");
              else close(r, "admin");
            }
          }
        }
        return res.end(
          JSON.stringify(
            [...rooms.values()].map((r) => ({
              code: r.code,
              players: r.g.players
                .filter((p) => !p.gone)
                .map((p) => ({
                  id: p.id,
                  name: p.name,
                  ip: r.links.get(p)?.ip || p.level,
                })),
            })),
          ),
        );
      }
      path = "/admin.html";
    } else if (path === "/favicon.ico" || path === "/favicon.svg")
      path = "/favicon.svg";
    else if (path === "/") path = "/index.html";
    else if (
      !["/style.css", "/app.js", "/game.js", "/words.json"].includes(path)
    ) {
      res.writeHead(404);
      return res.end();
    }
    res.setHeader(
      "Content-Type",
      {
        html: "text/html",
        svg: "image/svg+xml",
        css: "text/css",
        js: "text/javascript",
        json: "application/json",
      }[path.split(".").pop()] + "; charset=utf-8",
    );
    res.end(fs.readFileSync("public" + path));
  });
  server.on("upgrade", (req, s, head) => {
    if (
      req.url !== "/" ||
      (req.headers.origin &&
        !["http://" + req.headers.host, "https://" + req.headers.host].includes(
          req.headers.origin,
        ))
    )
      return s.destroy();
    ws.handleUpgrade(req, s, head, (c) => ws.emit("connection", c, req));
  });
  server.on("close", () => {
    clearInterval(loop);
    clearInterval(ping);
  });
  return server;
}
if (import.meta.main)
  create(process.env.LOG_DIR).listen(
    Number(process.env.PORT || 8000),
    "0.0.0.0",
  );
