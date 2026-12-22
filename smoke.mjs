import { chromium } from "playwright-core";
let browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  headless: true,
  args: [
    "--disable-gpu",
    "--disable-software-rasterizer",
    "--single-process",
    "--no-zygote",
    "--no-sandbox",
    "--disable-crash-reporter",
    "--disable-crashpad",
  ],
});
import { create } from "./server.js";
import { aim, active } from "./public/game.js";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
let server = create(mkdtempSync(tmpdir() + "/club-"));
server.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
let url = "http://127.0.0.1:" + server.address().port;
let context = await browser.newContext(),
  errors = [];
async function page(name) {
  let p = await context.newPage();
  p.setDefaultTimeout(6000);
  p.on("pageerror", (e) => errors.push(e));
  p.on("websocket", (s) =>
    s.on("framereceived", (e) => {
      let m = JSON.parse(e.payload);
      if (m.g) p.state = m;
    }),
  );
  await p.goto(url);
  await p.fill("#name", name);
  return p;
}
async function controls(state) {
  const p = await context.newPage();
  p.setDefaultTimeout(5000);
  let socket,
    sent = [];
  await p.routeWebSocket("**/*", (ws) => {
    socket = ws;
    ws.onMessage((data) => sent.push(JSON.parse(data)));
  });
  await p.goto(url);
  let { g } = state,
    tank = active(g);
  tank.stock[10] = 150;
  g.h.fill(tank.y);
  socket.send(JSON.stringify(state));
  await p.getByRole("button", { name: "Drive right" }).focus();
  for (let i = 0; i < 30; i++) await p.keyboard.down("Enter");
  await p.keyboard.up("Enter");
  await p.waitForTimeout(150);
  assert.equal(sent.length, 1);
  for (let key of ["a", "d"]) {
    sent = [];
    for (let i = 0; i < 30; i++) {
      await p.keyboard.down(key);
      await p.waitForTimeout(25);
    }
    await p.keyboard.up(key);
    assert.ok(sent.length >= 2 && sent.length <= 15);
    assert.ok(
      sent.every((m) => m.type === "drive" && m.dir === (key === "a" ? -1 : 1)),
    );
  }
  tank.x = 4;
  g.h[5] = tank.y - 6;
  socket.send(JSON.stringify(state));
  await p.waitForTimeout(150);
  sent = [];
  await p.keyboard.press("a");
  await p.keyboard.press("d");
  await click(p, "Drive left");
  await p.waitForTimeout(100);
  assert.deepEqual(sent, []);
  await p.close();
}
let click = (p, label) =>
  p.getByRole("button", { name: label, exact: true }).click();
try {
  for (const path of ["/favicon.ico", "/favicon.svg"]) {
    const response = await context.request.get(url + path);
    assert.equal(response.status(), 200);
    assert.match(response.headers()["content-type"], /^image\/svg\+xml/);
  }
  const blocked = await context.newPage();
  await blocked.addInitScript(() => {
    for (const key of ["localStorage", "sessionStorage"])
      Object.defineProperty(window, key, {
        get() {
          throw new DOMException("Blocked", "SecurityError");
        },
      });
  });
  blocked.setDefaultTimeout(5000);
  await blocked.goto(url);
  await click(blocked, "Mute");
  await click(blocked, "Unmute");
  await blocked.fill("#name", "West");
  await click(blocked, "Create room");
  await blocked.waitForSelector("#rounds");
  await click(blocked, "Leave");
  await blocked.waitForSelector("#name");
  await blocked.close();
  const desktop = await context.newPage();
  desktop.setDefaultTimeout(5000);
  await desktop.goto(url + "/words.json");
  await desktop.setContent(
    `<iframe src="${url}" width="800" height="500"></iframe>`,
  );
  const frame = desktop.frameLocator("iframe");
  await frame.locator("#name").fill("WWWWWWWWWWWWWWW1");
  await click(frame, "Play on one PC");
  await frame.locator("#level").selectOption("Hard");
  await frame.locator('[data-cmd="bot"]').dblclick();
  await frame.getByText("Rover 3").waitFor();
  assert.equal(await frame.locator("#level").inputValue(), "Hard");
  for (let i = 4; i <= 8; i++) {
    await frame.locator("#name").fill("WWWWWWWWWWWWWWW" + i);
    await click(frame, "Add player");
  }
  await click(frame, "Start match");
  for (let [width, height] of [
    [800, 500],
    [1366, 768],
    [1920, 1080],
  ]) {
    await desktop
      .locator("iframe")
      .evaluate((el, size) => Object.assign(el, size), { width, height });
    const bounds = await frame
      .locator("main")
      .evaluate((el) => [el.scrollWidth, el.scrollHeight]);
    console.log(width, height, bounds);
    assert.ok(bounds[0] <= width && bounds[1] <= height);
    assert.equal(await frame.locator(".roster tbody tr").count(), 8);
  }
  await frame.locator("#w").focus();
  await desktop.keyboard.press("ArrowUp");
  assert.equal(await frame.locator("#power").inputValue(), "71");
  await frame.locator("#sound").focus();
  await desktop.keyboard.press("Space");
  await frame.getByText(/fires Pit Pip/).waitFor();
  await desktop.close();
  let a = await page("North"),
    b = await page("South");
  await click(a, "Create room");
  await a.fill("#rounds", "2");
  await a.press("#rounds", "Tab");
  await a.waitForTimeout(150);
  await click(b, "Blue");
  await click(b, "Join");
  await a.getByText("South").waitFor();
  await a.selectOption("#level", "Hard");
  await click(a, "Add computer");
  await a.getByText("Rover 3").waitFor();
  await click(a, "Start match");
  await a.waitForSelector("#angle");
  await controls(structuredClone(a.state));
  await a.screenshot({ path: tmpdir() + "/crater-field.png" });
  let shops = 0;
  for (let i = 0; i < 60; i++) {
    let g = a.state.g;
    if (g.phase === "end") break;
    if (g.phase === "shop") {
      shops++;
      await a.locator('[data-cmd="upgrade:1:1"]').click();
      await a.locator(".owned").waitFor();
      const preview = await context.newPage();
      await preview.setContent('<iframe width="800" height="500"></iframe>');
      const shopMarkup = await a.locator("main").evaluate((el) => el.outerHTML);
      await preview
        .locator("iframe")
        .evaluate(
          (el, html) => (el.srcdoc = html),
          `<!doctype html><style>${readFileSync(new URL("./public/style.css", import.meta.url), "utf8")}</style>${shopMarkup}`,
        );
      const tree = preview.frameLocator("iframe").locator(".tree");
      await tree.waitFor();
      for (const [width, height] of [
        [800, 500],
        [1366, 768],
      ]) {
        await preview
          .locator("iframe")
          .evaluate((el, size) => Object.assign(el, size), { width, height });
        assert.equal(await tree.locator("button").count(), 16);
        assert.ok(
          await tree.evaluate((el) => {
            const nodes = [...el.querySelectorAll("button")];
            return (
              el.getBoundingClientRect().right <=
                el.ownerDocument.documentElement.clientWidth &&
              nodes.every(
                (b) =>
                  b.scrollWidth <= b.clientWidth &&
                  b.scrollHeight <= b.clientHeight,
              ) &&
              ["Owned", "Locked", "Buy"].every((label) =>
                el.innerText.includes(label),
              )
            );
          }),
        );
      }
      await preview.close();
      await a.locator('[data-cmd="buy:8"]').click();
      await a.getByText(/armour next round · 1 owned/).waitFor();
      await click(a, "Ready");
      await click(b, "Ready");
      await b.waitForSelector("#angle");
      assert.equal(b.state.g.players[0].hp, 115);
      continue;
    }
    assert.equal(g.phase, "turn");
    let tank = active(g);
    console.log(
      g.move,
      tank.name,
      g.players.map((p) => p.hp),
    );
    if (!tank.level) {
      let p = tank.name === "North" ? a : b;
      let shot = aim(g, Object.assign(tank, { level: "Hard" }));
      for (let key of ["angle", "power"])
        await p.locator("#" + key).evaluate((el, v) => {
          el.value = v;
          el.dispatchEvent(new Event("input"));
        }, shot[key]);
      await p.selectOption("#w", String(shot.w));
      await click(p, "Fire");
    }
    for (let j = 0; j < 100; j++) {
      await a.waitForTimeout(80);
      if (
        ["shop", "end"].includes(a.state.g.phase) ||
        a.state.g.move !== g.move
      )
        break;
    }
  }
  assert.equal(shops, 1);
  await b.getByText("Final standings").waitFor();
  await click(a, "Rematch");
  await a.waitForSelector("#angle");
  await click(a, "Leave");
  await click(a, "Play on one PC");
  await a.fill("#name", "West");
  await click(a, "Add player");
  await click(a, "Start match");
  await a.keyboard.press("ArrowLeft");
  await a.keyboard.press("Space");
  await a.getByText(/West · Your turn/).waitFor();
  assert.deepEqual(errors, []);
  console.log("Browser round, rematch and hot-seat passed");
} finally {
  await browser.close();
  server.close();
}
