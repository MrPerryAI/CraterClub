import { randomUUID } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import {
  mkdtempSync,
  existsSync,
  writeFileSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { WebSocket } from "ws";
import { create, allowed } from "./server.js";
import { colors } from "./public/game.js";
async function fixture(t) {
  let dir = mkdtempSync(tmpdir() + "/club-test-"),
    old = dir + "/2000-01-01.jsonl";
  writeFileSync(old, "");
  const password = randomUUID();
  let server = create(dir, password);
  assert.ok(!existsSync(old));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  let url = "http://127.0.0.1:" + server.address().port;
  let sockets = [];
  t.after(() => {
    for (let s of sockets) s.terminate();
    server.close();
  });
  async function client(ip = "192.0.2.10") {
    let s = new WebSocket(url, {
      headers: { "X-Forwarded-For": ip },
    });
    sockets.push(s);
    let messages = [],
      wake;
    s.on("message", (buf) => {
      messages.push(JSON.parse(buf));
      wake?.();
    });
    s.take = async (filter) => {
      while (true) {
        let m = messages.shift();
        if (!m) await new Promise((resolve) => (wake = resolve));
        else if (filter(m)) return m;
      }
    };
    s.post = (type, data = {}) => s.send(JSON.stringify({ type, ...data }));
    await s.take((m) => m.items);
    return s;
  }
  let headers = {
    authorization:
      "Basic " + Buffer.from("admin:" + password).toString("base64"),
    "x-club": "admin",
  };
  return {
    client,
    url,
    headers,
    logs: () =>
      readFileSync(dir + "/" + readdirSync(dir)[0], "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
  };
}
test(
  "WebSocket validation, ownership, pass on disconnect and resume",
  { timeout: 5000 },
  async (t) => {
    let { client } = await fixture(t),
      a = await client(),
      b = await client();
    a.send("bad json");
    await a.take((m) => m.error);
    a.post("create", { name: "a", color: colors[0] });
    await a.take((m) => m.error);
    a.post("create", { name: "North", color: colors[0] });
    let { code, token, id } = await a.take((m) => m.g);
    assert.match(code, /^[A-Z]{4}$/);
    b.post("join", { code, name: "South", color: colors[1] });
    let state = await b.take((m) => m.g);
    assert.ok(!JSON.stringify(state).includes(token));
    assert.ok(!JSON.stringify(state).includes("192.0.2.10"));
    b.post("start");
    await b.take((m) => m.error);
    a.post("start");
    await b.take((m) => m.g?.phase === "turn");
    b.post("fire", { angle: 45, power: 30, w: 0, move: 1 });
    await b.take((m) => m.error);
    a.close();
    await b.take((m) => m.g?.turn === 1);
    let c = await client();
    c.post("resume", { code, token: "wrong" });
    await c.take((m) => m.left);
    c.post("resume", { code, token });
    let resumed = await c.take((m) => m.g);
    assert.equal(resumed.id, id);
    assert.equal(resumed.g.players[0].hp, 100);
    assert.equal(resumed.g.turn, 1);
  },
);
test(
  "rate window resets and excess messages close socket",
  { timeout: 5000 },
  async (t) => {
    let s = {};
    for (let i = 0; i < 20; i++) assert.ok(allowed(s, 0));
    assert.ok(!allowed(s, 999));
    assert.ok(allowed(s, 1000));
    let { client } = await fixture(t),
      a = await client(),
      closed = once(a, "close");
    for (let i = 0; i < 21; i++) a.post("unknown");
    assert.equal((await closed)[0], 1008);
  },
);
test(
  "admin auth, IP, kick, room close and daily log records",
  { timeout: 5000 },
  async (t) => {
    let { client, url, headers, logs } = await fixture(t),
      a = await client(),
      b = await client();
    a.post("create", { name: "West", color: colors[0] });
    let { code } = await a.take((m) => m.g);
    b.post("join", { code, name: "East", color: colors[1] });
    let { id } = await b.take((m) => m.g);
    for (let path of ["/admin", "/rooms"])
      assert.equal((await fetch(url + path)).status, 401);
    let admin = async (suffix) =>
      (
        await fetch(url + "/rooms" + suffix, {
          headers,
          method: suffix ? "POST" : "GET",
        })
      ).json();
    assert.equal((await admin(""))[0].players[0].ip, "192.0.2.10");
    a.post("chat", { text: "arbitrary text" });
    await a.take((m) => m.error);
    a.post("chat", { text: "Nice shot" });
    await b.take((m) => m.chat === "West · Nice shot");
    a.post("start");
    await b.take((m) => m.g?.phase === "turn");
    assert.equal(
      (await admin("?code=" + code + "&id=" + id))[0].players.length,
      1,
    );
    await b.take((m) => m.left);
    await a.take((m) => m.g?.phase === "end");
    assert.deepEqual(await admin("?code=" + code), []);
    let lines = logs();
    for (let event of [
      "created",
      "join",
      "leave",
      "admin",
      "closed",
      "results",
      "chat",
    ])
      assert.ok(lines.some((l) => l.event === event));
    assert.equal(lines.find((l) => l.event === "leave").name, "East");
  },
);
test(
  "an expired seat cannot be reclaimed after two minutes",
  { timeout: 5000 },
  async (t) => {
    let { client, logs } = await fixture(t);
    let a = await client(),
      b = await client();
    a.post("create", { name: "North", color: colors[0] });
    let { code, token } = await a.take((m) => m.g);
    b.post("join", { code, name: "South", color: colors[1] });
    await b.take((m) => m.g);
    a.close();
    await b.take((m) => m.g?.players[0].online === false);
    const now = Date.now();
    t.mock.method(Date, "now", () => now + 120001);
    await b.take((m) => m.g?.players.length === 1);
    let c = await client();
    c.post("resume", { code, token });
    await c.take((m) => m.left);
    assert.ok(logs().some((l) => l.reason === "expired"));
  },
);

test(
  "room limit follows the creator through proxy and disconnect",
  { timeout: 5000 },
  async (t) => {
    const { client } = await fixture(t);
    async function createRoom(ip) {
      let s = await client(ip);
      s.post("create", { name: "North", color: colors[0] });
      let result = await s.take((m) => m.g || m.error);
      s.close();
      await once(s, "close");
      return result;
    }
    for (let i = 0; i < 5; i++) assert.ok((await createRoom()).g);
    assert.match(
      (await createRoom("192.0.2.11, 192.0.2.10")).error,
      /Too many rooms/,
    );
    assert.ok((await createRoom("192.0.2.11")).g);
  },
);
