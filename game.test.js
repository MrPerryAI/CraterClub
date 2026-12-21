import test from "node:test";
import assert from "node:assert/strict";
import {
  room,
  add,
  colors,
  choices,
  branches,
  costs,
  settings,
  action,
  active,
  tick,
  gear,
  aim,
  distance,
  trace,
  impact,
  carve,
  settle,
  buy,
  terrain,
} from "./public/game.js";
function setup(seed = 47, flat = true) {
  let g = room(seed),
    p = add(g, "Green", colors[0], []),
    q = add(g, "Blue", colors[1], []);
  action(g, p, { type: "start" }, 0);
  if (flat) {
    g.h.fill(200);
    p.y = q.y = 200;
    g.wind = 0;
  }
  return { g, p, q };
}
test("seeded terrain and trajectory; off, steady and gusty wind", () => {
  for (let terrainName of choices.terrain) {
    let g = room(123);
    g.options.terrain = terrainName;
    assert.deepEqual(terrain(structuredClone(g)), terrain(g));
  }
  let { g, p } = setup(),
    shot = () => trace(g, p, 45, 40, 0);
  let f = shot();
  assert.deepEqual(shot(), f);
  assert.equal(Math.round(f.hits[0][0]), 304);
  g.wind = 10;
  assert.ok(shot().hits[0][0] > 305);
  tick(g, g.deadline);
  assert.equal(g.wind, 10);
  g.options.wind = "Gusty";
  tick(g, g.deadline);
  assert.notEqual(g.wind, 10);
  g.options.gravity = "Heavy";
  assert.ok(shot().hits[0][0] < 300);
});
test("crater settles columns, including subsurface and edge blasts", () => {
  let h = Array(640).fill(100);
  carve(h, 0, 100, 20);
  assert.equal(h[0], 120);
  assert.equal(h[20], 100);
  carve(h, 639, 150, 20);
  assert.equal(h[639], 140);
  assert.equal(h.length, 640);
});
test("light, heavy, splitter, burrow, dirt, bounce, roller and beam", () => {
  let { g, p, q } = setup(),
    fire = (w) => trace(g, p, 45, 40, w);
  let small = fire(0),
    heavy = fire(1);
  impact(g, p, small);
  let y = g.h[304];
  assert.ok(y > 220);
  g.h.fill(200);
  impact(g, p, heavy);
  assert.ok(g.h[304] > y);
  g.h.fill(200);
  let split = fire(2);
  assert.equal(split.hits.length, 3);
  assert.ok(split.paths[0].at(-1)[1] < 170);
  assert.ok(fire(3).hits[0][1] > 210);
  impact(g, p, fire(4));
  assert.ok(g.h[304] < 170);
  g.h.fill(200);
  assert.equal(fire(5).paths.length, 2);
  assert.ok(fire(5).hits[0][0] > 355);
  for (let i = 305; i < 380; i++) g.h[i] += i - 304;
  assert.ok(fire(6).hits[0][0] > 360);
  assert.equal(trace(g, p, 0, 100, 7).hits.length, 0);
  q.x = p.x + 100;
  let beam = trace(g, p, 0, 1, 7);
  assert.equal(beam.hits.length, 1);
  impact(g, p, beam);
  assert.ok(q.hp < 50);
  assert.ok(p.score > 50);
});
test("purchases, armour, chute and fuel apply once, no overspend", () => {
  let { g, p, q } = setup();
  p.cash = 205;
  for (let w of [8, 9, 10]) buy(p, w);
  assert.equal(p.cash, 0);
  assert.throws(() => buy(p, 1));
  q.hp = 0;
  tick(g, g.deadline);
  assert.equal(p.cash, 150);
  assert.equal(p.score, 100);
  tick(g, g.deadline);
  assert.equal(p.armour, 40);
  g.h.fill(200);
  p.y = 150;
  settle(g, q);
  assert.equal(p.stock[9], 0);
  assert.equal(p.armour, 40);
  p.y = 150;
  settle(g, q);
  assert.equal(p.armour, 21);
  assert.equal(p.hp, 100);
  tick(g, g.deadline);
  let x = p.x;
  action(g, p, { type: "drive", move: g.move, dir: 1 }, g.deadline - 1);
  assert.equal(p.x, x + 5);
  assert.equal(p.stock[10], 25);
});
test("turn ownership, shot lock, inventory and timeout", () => {
  let { g, p, q } = setup(),
    m = { type: "fire", move: 1, angle: 45, power: 40, w: 1 };
  assert.throws(() => action(g, q, m, 1));
  for (let bad of [
    { w: 7 },
    { power: 101 },
    { angle: -1 },
    { power: "40" },
    { move: 2 },
  ])
    assert.throws(() => action(g, p, { ...m, ...bad }, 1));
  action(g, p, m, 1);
  assert.throws(() => action(g, p, m, 2));
  assert.equal(p.stock[1], 0);
  tick(g, g.deadline);
  assert.equal(active(g), q);
  tick(g, g.deadline);
  assert.equal(active(g), p);
  p.online = false;
  tick(g, g.deadline - 10);
  assert.equal(active(g), q);
});
test("round rewards, ready lock, final standings and reset", () => {
  let { g, p, q } = setup();
  g.options.rounds = 2;
  q.hp = 1;
  impact(g, p, { w: 1, hits: [[q.x, q.y]] });
  assert.equal(p.score, 51);
  tick(g, g.deadline);
  assert.equal(p.score, 151);
  let now = g.deadline - 1;
  action(g, p, { type: "buy", w: 1 }, now);
  assert.equal(p.cash, 351);
  for (let player of [p, q]) action(g, player, { type: "ready" }, now);
  assert.throws(() => action(g, p, { type: "buy", w: 1 }, now));
  tick(g, now);
  p.hp = 0;
  tick(g, g.deadline);
  assert.equal(g.phase, "end");
  action(g, p, { type: "start" });
  assert.equal(p.score, 0);
  assert.equal(p.stock[1], 1);
});
test("bot error falls with difficulty over 100 wind and hill layouts", () => {
  let means = choices.level.map((level) => {
    let sum = 0;
    for (let i = 0; i < 100; i++) {
      let { g, p, q } = setup(i, false);
      p.level = level;
      let m = aim(g, p),
        hit = trace(g, p, m.angle, m.power, m.w).hits[0];
      sum += hit ? Math.min(200, distance(q, ...hit)) : 200;
    }
    return sum / 100;
  });
  assert.ok(
    means[0] > means[1] && means[1] > means[2] && means[2] < 12,
    means.join(","),
  );
});
test("filter, roster size, colours, settings", () => {
  let g = room();
  for (let name of ["a", "12345678901234567", "b_a D", "<script>"])
    assert.throws(() => add(g, name, colors[0], ["bad"]));
  colors.forEach((c, i) => add(g, "Test " + i, c, []));
  assert.throws(() => add(g, "Extra", colors[0], []));
  for (let patch of [
    { rounds: 21 },
    { money: -1 },
    { wind: "anything" },
    { seconds: 0 },
  ])
    assert.throws(() => settings({ ...g.options, ...patch }));
  assert.equal(gear.length, 11);
});
test("shop enforces tier, funds, timing and ready state; rematch clears upgrades", () => {
  const { g, p, q } = setup();
  const purchase = (branch, tier) =>
    action(g, p, { type: "upgrade", branch, tier, cost: 0 }, g.deadline - 1);
  assert.throws(() => purchase(0, 1));
  q.hp = 0;
  tick(g, g.deadline);
  for (const bad of [
    [-1, 1],
    [4, 1],
    [0, 2],
    [0, "1"],
    ["0", 1],
  ])
    assert.throws(() => purchase(...bad));
  purchase(1, 1);
  assert.equal(p.cash, 300);
  assert.throws(() => purchase(1, 1));
  purchase(1, 2);
  assert.equal(p.cash, 125);
  assert.throws(() => purchase(1, 3));
  action(g, p, { type: "ready" }, g.deadline - 1);
  assert.throws(() => purchase(0, 1));
  tick(g, g.deadline);
  assert.equal(p.hp, 115);
  assert.equal(p.armour, 15);
  assert.equal(q.hp, 100);
  q.hp = 0;
  tick(g, g.deadline);
  tick(g, g.deadline);
  assert.equal(p.hp, 115);
  q.hp = 0;
  tick(g, g.deadline);
  action(g, p, { type: "start" });
  assert.deepEqual(p.skills, [0, 0, 0, 0]);
  assert.equal(p.hp, 100);
});
test("top tiers affect actual shots, gear prices and round supplies", () => {
  const { g, p, q } = setup();
  p.skills = [3, 3, 1, 3];
  assert.equal(trace(g, p, 45, 40, 2).paths.length, 6);
  impact(g, p, { w: 0, hits: [[q.x, q.y - 5]] });
  assert.equal(q.hp, 43); // 52 blast damage plus 5 from falling
  assert.ok(g.h[q.x + 29] > 200);
  impact(g, p, { w: 1, hits: [[q.x, q.y - 5]] });
  assert.equal(p.kills, 1);
  tick(g, g.deadline);
  p.cash = 75;
  action(g, p, { type: "buy", w: 1 }, g.deadline - 1);
  assert.equal(p.cash, 0);
  tick(g, g.deadline);
  assert.equal(p.hp, 140);
  assert.equal(p.stock[10], 20);
});
test("computer spending follows difficulty and stays within budget", () => {
  for (const [index, level] of choices.level.entries()) {
    const { g, p, q } = setup();
    g.options.rounds = 6;
    q.level = level;
    q.hp = 0;
    tick(g, g.deadline);
    assert.deepEqual(
      q.skills,
      [
        [0, 1, 0, 0],
        [1, 0, 0, 0],
        [1, 1, 0, 0],
      ][index],
    );
    assert.ok(q.ready && q.cash >= 0);
  }
});
test("each branch charges the exact tier price and requires every prior node", () => {
  assert.deepEqual(costs, [100, 175, 250, 325]);
  assert.deepEqual(
    branches.map(([name]) => name),
    ["Firepower", "Armour", "Mobility", "Tactics"],
  );
  for (const [branch, nodes] of branches.entries()) {
    assert.equal(nodes.length, 5);
    const { g, p, q } = setup();
    q.hp = 0;
    tick(g, g.deadline);
    const purchase = (tier) =>
      action(g, p, { type: "upgrade", branch, tier, cost: 0 }, g.deadline - 1);
    for (const [i, cost] of costs.entries()) {
      p.cash = 1000;
      assert.throws(() => purchase(i + 2));
      p.cash = cost - 1;
      assert.throws(() => purchase(i + 1));
      assert.equal(p.cash, cost - 1);
      p.cash++;
      purchase(i + 1);
      assert.equal(p.cash, 0);
      assert.equal(p.skills[branch], i + 1);
      p.cash = 1000;
      assert.throws(() => purchase(i + 1));
    }
  }
});
test("mobility supplies travel, softens drops and clears steep steps", () => {
  const { g, p, q } = setup();
  p.skills[2] = 4;
  q.hp = 0;
  tick(g, g.deadline);
  assert.equal(q.cash, 325);
  tick(g, g.deadline);
  assert.equal(p.stock[10], 60);
  g.turn = 0;
  const x = p.x;
  g.h.fill(190);
  p.y = 200;
  action(g, p, { type: "drive", dir: 1, move: g.move }, g.deadline - 1);
  assert.equal(p.x, x + 5);
  assert.equal(p.stock[10], 55);
  g.h[p.x] = 228;
  settle(g, p);
  assert.equal(p.hp, 94);
});
test("long-match bots finish useful paths and reserve cash for gear", () => {
  for (const [i, level] of choices.level.entries()) {
    const { g, q } = setup();
    g.options.rounds = 10;
    q.level = level;
    for (let round = 1; round < 10; round++) {
      q.hp = 0;
      tick(g, g.deadline);
      assert.ok(q.cash >= 0);
      tick(g, g.deadline);
    }
    assert.deepEqual(
      q.skills,
      [
        [1, 2, 0, 0],
        [2, 3, 0, 0],
        [2, 3, 0, 0],
      ][i],
    );
    assert.ok(q.stock[1] > 1 || q.stock[9] > 0);
  }
});
test("a five-round match funds a third tier or a mixed build even without hits", () => {
  const { g, q } = setup();
  g.options.rounds = 5;
  for (let round = 1; round <= 4; round++) {
    q.hp = 0;
    tick(g, g.deadline);
    if (round < 4) tick(g, g.deadline);
  }
  assert.equal(q.cash, 550);
  for (const path of [
    [0, 0, 0],
    [1, 1, 2, 2],
  ]) {
    const match = structuredClone(g),
      player = match.players[1];
    for (const branch of path)
      action(
        match,
        player,
        { type: "upgrade", branch, tier: player.skills[branch] + 1 },
        match.deadline - 1,
      );
    assert.ok(player.cash < 100);
  }
});
