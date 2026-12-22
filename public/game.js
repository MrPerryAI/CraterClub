export const messages = ["Nice shot", "Close!", "Good game", "Good luck"];
export const colors = [
  "#ff6955",
  "#46dbff",
  "#ffe158",
  "#89ee76",
  "#ff99cd",
  "#ffa44a",
  "#bfbaff",
  "#ffffff",
];
export const gear = [
  ["Pit Pip", 0, "Small shell with unlimited shots", 27, 47],
  ["Quarry Bell", 100, "Heavy blast", 43, 75],
  ["Trident Rain", 145, "Three shells split at the peak", 23, 36],
  ["Root Rat", 95, "Burrows under the surface", 38, 66],
  ["Sod Pop", 45, "Raises a mound", 45, 0],
  ["Skipjack", 70, "Bounces once", 34, 56],
  ["Gully Nut", 80, "Rolls downhill", 34, 58],
  ["Sun Stitch", 110, "Straight beam, 175 pixels", 19, 82],
  ["Tin Mantle", 110, "Adds 40 armour next round"],
  ["Silk Brake", 45, "Stops one damaging fall"],
  ["Track Juice", 50, "Adds 30 pixels of travel"],
];
export const branches = [
  [
    "Firepower",
    ["Hot Wick", "+10% weapon damage"],
    ["Wide Bore", "+4 px blast radius"],
    ["Forked Fuse", "Trident Rain fires 5 shells"],
    ["Core Charge", "Weapon damage rises to +20%"],
  ],
  [
    "Armour",
    ["Hull Stitch", "Start with 115 HP"],
    ["Rivet Wrap", "+15 armour each round"],
    ["Deep Hull", "Start with 140 HP"],
    ["Plate Loom", "Start with 35 extra armour"],
  ],
  [
    "Mobility",
    ["Spare Drum", "+20 px travel each round"],
    ["Soft Axle", "Halve fall damage"],
    ["Ridge Teeth", "Climb 12 px steps instead of 5"],
    ["Long Treads", "+60 px travel per round instead of 20"],
  ],
  [
    "Tactics",
    ["Sight Wire", "Preview 22 steps of a shot"],
    ["Range Spool", "Extend preview to 44 steps"],
    ["Scrap Ledger", "Save 25% on gear"],
    ["Arc Atlas", "Preview the full main path"],
  ],
];
export const costs = [100, 175, 250, 325];
export const price = (p, w) =>
  Math.ceil(gear[w][1] * (p.skills[3] >= 3 ? 0.75 : 1));
export const maxHealth = (p) => [100, 115, 115, 140, 140][p.skills[1]];
export const radius = (p, w) => gear[w][3] + (p.skills[0] >= 2 ? 4 : 0);
function upgrade(p, branch, tier) {
  check(
    integer(branch, 0, branches.length - 1) &&
      integer(tier, 1, costs.length) &&
      p.skills[branch] + 1 === tier &&
      p.cash >= costs[tier - 1],
    "Check cash and earlier upgrades.",
  );
  p.cash -= costs[tier - 1];
  p.skills[branch] = tier;
}
function equipBot(p, remaining) {
  // Bots use direct shells. Prioritise permanent benefits early and ammunition late.
  const order = {
    Easy: [1, 0, 1],
    Medium: [0, 1, 1, 0, 1],
    Hard: [0, 1, 0, 1, 1, 1],
  }[p.level];
  let step = p.skills[0] + p.skills[1];
  let budget = p.level === "Hard" && remaining > 1 ? 2 : 1;
  while (step < order.length && budget--) {
    let branch = order[step],
      tier = p.skills[branch] + 1;
    if (p.cash < costs[tier - 1] || (remaining === 1 && tier > 1)) break;
    upgrade(p, branch, tier);
    step++;
  }
  for (let w of [1, 8, 1, 9]) {
    if (
      remaining > 1 &&
      step < order.length &&
      (w !== 1 || p.stock[1] || p.cash < price(p, 1) + 75)
    )
      break;
    if (p.cash >= price(p, w) && (w !== 8 || p.stock[8] < 2)) buy(p, w);
  }
}
export const defaults = {
  rounds: 3,
  money: 250,
  wind: "Steady",
  gravity: "Normal",
  terrain: "Rolling hills",
  seconds: 45,
};
export const choices = {
  wind: ["Off", "Steady", "Gusty"],
  gravity: ["Light", "Normal", "Heavy"],
  terrain: ["Rolling hills", "Mountains", "Flat-ish", "Canyon"],
  level: ["Easy", "Medium", "Hard"],
};
export function check(ok, message = "Invalid action") {
  if (!ok) throw Error(message);
}
export const integer = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
export function settings(o) {
  check(
    o &&
      integer(o.rounds, 1, 20) &&
      integer(o.money, 0, 10000) &&
      integer(o.seconds, 5, 180),
    "Check round, cash and time limits.",
  );
  return Object.fromEntries(
    Object.keys(defaults).map((k) => {
      if (choices[k]) check(choices[k].includes(o[k]));
      return [k, o[k]];
    }),
  );
}
export function room(seed = Date.now()) {
  return {
    seed: seed >>> 0,
    phase: "lobby",
    players: [],
    options: { ...defaults },
    serial: 0,
  };
}
export function random(g) {
  g.seed = (Math.imul(g.seed, 1664525) + 1013904223) >>> 0;
  return g.seed / 4294967296;
}
export function addBot(g, level, words) {
  check(choices.level.includes(level));
  let n = g.serial + 1;
  while (g.players.some((p) => p.name.toLowerCase() === "rover " + n)) n++;
  return add(
    g,
    "Rover " + n,
    colors.find((c) => !g.players.some((p) => p.color === c)),
    words,
    level,
  );
}
export function add(g, name, color, words, level) {
  check(g.phase === "lobby" && g.players.length < 8, "Room full or playing.");
  check(
    typeof name === "string" &&
      /^[a-z0-9][a-z0-9 _-]{1,15}$/i.test(name) &&
      name === name.trim() &&
      !words.some((w) =>
        name
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "")
          .includes(w),
      ),
    "Choose another name (2–16 letters or digits, spaces, - or _).",
  );
  check(
    !g.players.some((p) => p.name.toLowerCase() === name.toLowerCase()),
    "Name taken.",
  );
  check(
    colors.includes(color) && !g.players.some((p) => p.color === color),
    "Colour taken.",
  );
  check(!level || choices.level.includes(level));
  let p = { id: ++g.serial, name, color, level, online: true };
  g.players.push(p);
  return p;
}
export const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
export function terrain(g) {
  let a = random(g) * 6,
    b = random(g) * 6,
    t = g.options.terrain;
  return Array.from({ length: 640 }, (_, x) =>
    Math.round(
      200 +
        (t === "Canyon"
          ? 58 * Math.tanh((145 - Math.abs(x - 320)) / 35) +
            9 * Math.sin(x / 30 + a)
          : (t === "Mountains" ? 72 : t === "Flat-ish" ? 7 : 36) *
            (Math.sin(x / 64 + a) + 0.38 * Math.cos(x / 27 + b))) +
        2 * Math.sin(x / 8 + a),
    ),
  );
}
// Collapse each excavated column by the thickness of soil removed.
export function carve(h, x, y, r, dirt = false) {
  for (let i = Math.max(0, Math.ceil(x - r)); i <= Math.min(639, x + r); i++) {
    let half = Math.sqrt(Math.max(0, r * r - (i - x) ** 2));
    h[i] = Math.round(
      clamp(
        dirt
          ? Math.min(h[i], y - half)
          : h[i] + Math.max(0, y + half - Math.max(h[i], y - half)),
        48,
        292,
      ),
    );
  }
}
export const distance = (p, x, y) => Math.hypot(p.x - x, p.y - 5 - y);
export function trace(g, p, angle, power, w, preview = false) {
  let paths = [],
    hits = [],
    a = (angle * Math.PI) / 180,
    gravity = { Light: 0.085, Normal: 0.12, Heavy: 0.16 }[g.options.gravity];
  function fly(x, y, vx, vy, split = false) {
    let path = [];
    paths.push(path);
    for (let i = 0; i < 480; i++) {
      let ox = x,
        oy = y;
      x += vx;
      y += vy;
      if (!preview) path.push([x, y]);
      if (x < 0 || x >= 640) return;
      let ground = g.h[Math.floor(x)],
        tank = g.players.find(
          (q) => q.hp && (q !== p || i > 6) && distance(q, x, y) < 9,
        );
      if (w === 7 && i >= 34 && !tank && y < ground) return;
      if (tank || y >= ground) {
        if (w === 5 && !split && !tank) {
          fly(
            ox,
            Math.min(oy, ground - 2),
            vx * 0.72,
            -Math.max(2, Math.abs(vy) * 0.65),
            true,
          );
          return;
        }
        if (w === 3) {
          for (let j = 0; j < 5; j++) {
            x = clamp(x + vx * 0.65, 0, 639);
            y = Math.min(292, y + Math.abs(vy) * 0.55);
            path.push([x, y]);
          }
        }
        if (w === 6 && !tank) {
          for (let j = 0; j < 75; j++) {
            let k = Math.floor(x),
              d = (g.h[k + 1] ?? 0) > (g.h[k - 1] ?? 0) ? 1 : -1;
            if (g.h[k + d] === g.h[k - d]) d = Math.sign(vx);
            if (!d || !g.h[k + d] || g.h[k + d] < g.h[k]) break;
            x = k + d;
            y = g.h[x];
            path.push([x, y]);
            if (g.players.some((q) => q.hp && distance(q, x, y) < 10)) break;
          }
        }
        hits.push([x, y]);
        return;
      }
      if (w !== 7) {
        vy += gravity;
        vx += g.wind * 0.0015;
      }
      if (w === 2 && !split && vy >= 0) {
        for (let delta of p.skills[0] >= 3
          ? [-1.3, -0.65, 0, 0.65, 1.3]
          : [-0.65, 0, 0.65])
          fly(x, y, vx + delta, vy, true);
        return;
      }
    }
  }
  let speed = w === 7 ? 5 : power / 10;
  fly(p.x, p.y - 7, Math.cos(a) * speed, -Math.sin(a) * speed);
  return { paths, hits, w };
}
function hurt(p, n, source) {
  let absorbed = Math.min(p.armour, n);
  p.armour -= absorbed;
  let damage = Math.min(n - absorbed, p.hp);
  p.hp -= damage;
  if (source !== p && damage) {
    let reward = damage + (p.hp ? 0 : 50);
    if (!p.hp) source.kills++;
    source.score += reward;
    source.cash += reward;
  }
}
export function settle(g, source) {
  for (let p of g.players)
    if (p.hp) {
      let drop = g.h[p.x] - p.y;
      p.y = g.h[p.x];
      if (drop > 18) {
        if (p.stock[9]) p.stock[9]--;
        else
          hurt(
            p,
            Math.round((drop - 18) * (p.skills[2] >= 2 ? 0.3 : 0.6)),
            source,
          );
      }
    }
}
export function impact(g, p, { hits, w }) {
  let r = radius(p, w),
    n = gear[w][4] * (p.skills[0] === 4 ? 1.2 : p.skills[0] ? 1.1 : 1);
  for (let [x, y] of hits) {
    for (let q of g.players)
      if (q.hp)
        hurt(
          q,
          Math.round(n * Math.max(0, 1 - distance(q, x, y) / (r + 12))),
          p,
        );
    carve(g.h, x, y, r, w === 4);
  }
  settle(g, p);
}
export function aim(g, p) {
  let tier = choices.level.indexOf(p.level),
    best = Infinity,
    result;
  let targets = g.players.filter((q) => q !== p && q.hp);
  let w = p.stock[1] ? 1 : 0;
  for (let i = 0; i < [65, 160, 400][tier]; i++) {
    let angle = Math.round(12 + random(g) * 156),
      power = Math.round(22 + random(g) * 78);
    let hit = trace(g, p, angle, power, w, true).hits[0];
    if (!hit) continue;
    let d = Math.min(...targets.map((q) => distance(q, ...hit)));
    if (d < best) {
      best = d;
      result = { angle, power };
    }
  }
  let err = [10, 4, 0][tier],
    noise = () => Math.round((random(g) * 2 - 1) * err);
  return {
    type: "fire",
    angle: clamp((result?.angle ?? 90) + noise(), 0, 180),
    power: clamp((result?.power ?? 55) + noise(), 1, 100),
    w,
  };
}
export const active = (g) => g.players[g.turn];
function breeze(g) {
  return g.options.wind === "Off" ? 0 : Math.round(random(g) * 20 - 10);
}
function turn(g, now) {
  g.phase = "turn";
  g.move++;
  if (g.options.wind === "Gusty") g.wind = breeze(g);
  g.deadline = now + g.options.seconds * 1000;
  g.botAt = now + 1000;
}
function round(g, now) {
  g.round++;
  g.h = terrain(g);
  g.wind = breeze(g);
  g.players.forEach((p, i) => {
    p.x = Math.floor(((i + 0.5) * 640) / g.players.length);
    p.y = g.h[p.x];
    p.hp = p.gone ? 0 : maxHealth(p);
    p.armour =
      p.stock[8] * 40 + (p.skills[1] === 4 ? 35 : p.skills[1] >= 2 ? 15 : 0);
    if (p.skills[2]) p.stock[10] += p.skills[2] === 4 ? 60 : 20;
    p.stock[8] = 0;
    p.ready = false;
  });
  g.turn = (g.round - 1) % g.players.length;
  if (!active(g).hp || g.players.filter((q) => q.hp).length < 2) next(g, now);
  else turn(g, now);
}
export function buy(p, w) {
  check(
    integer(w, 1, 10) && p.cash >= price(p, w) && (w !== 8 || p.stock[8] < 2),
    "Check cash or armour limit.",
  );
  p.cash -= price(p, w);
  p.stock[w] += w === 10 ? 30 : 1;
}
function next(g, now) {
  let alive = g.players.filter((p) => p.hp);
  if (alive.length <= 1) {
    let winner = alive[0];
    g.winner = winner?.name || "Draw";
    if (winner) {
      winner.score += 100;
      winner.cash += 150;
      winner.wins++;
    }
    if (
      g.round >= g.options.rounds ||
      g.players.filter((p) => !p.gone).length < 2
    ) {
      g.phase = "end";
      return;
    }
    g.phase = "shop";
    g.deadline = now + g.options.seconds * 1000;
    for (let p of g.players) {
      // Keep a scoreless player in the shop economy without changing points.
      if (p !== winner && !p.gone) p.cash += 75;
      p.ready = !!p.level || p.gone;
      if (p.level) {
        equipBot(p, g.options.rounds - g.round);
      }
    }
    return;
  }
  do {
    g.turn = (g.turn + 1) % g.players.length;
  } while (!active(g).hp);
  turn(g, now);
}
export function canDrive(g, p, dir) {
  let x = p.x + dir;
  return (
    p.stock[10] > 0 &&
    x >= 4 &&
    x <= 635 &&
    g.h[x] >= p.y - (p.skills[2] >= 3 ? 12 : 5) &&
    !g.players.some((q) => q !== p && q.hp && Math.abs(q.x - x) < 16)
  );
}
export function action(g, p, m, now = Date.now()) {
  check(p && p.online && !p.gone);
  if (m.type === "start") {
    check(
      ["lobby", "end"].includes(g.phase) &&
        g.players.filter((q) => !q.gone).length >= 2,
      "Add at least two players.",
    );
    g.players = g.players.filter((q) => !q.gone);
    for (let q of g.players)
      Object.assign(q, {
        cash: g.options.money,
        stock: [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        skills: branches.map(() => 0),
        kills: 0,
        score: 0,
        wins: 0,
      });
    g.round = 0;
    g.move = 0;
    round(g, now);
    return;
  }
  check(now < g.deadline, "Time is up.");
  if (g.phase === "shop") {
    check(!p.ready);
    if (m.type === "upgrade") upgrade(p, m.branch, m.tier);
    else if (m.type === "buy") buy(p, m.w);
    else {
      check(m.type === "ready");
      p.ready = true;
    }
    return;
  }
  check(g.phase === "turn" && active(g) === p && m.move === g.move);
  let { angle, power, w } = m;
  if (m.type === "drive") {
    check(Math.abs(m.dir) === 1 && Number.isInteger(m.dir) && p.stock[10]);
    for (let i = 0; i < 5 && p.stock[10]; i++) {
      if (!canDrive(g, p, m.dir)) break;
      p.x += m.dir;
      p.stock[10]--;
      settle(g, p);
      if (!p.hp) {
        next(g, now);
        break;
      }
    }
    return;
  }
  check(
    m.type === "fire" &&
      integer(angle, 0, 180) &&
      integer(power, 1, 100) &&
      integer(w, 0, 7) &&
      (!w || p.stock[w] > 0),
  );
  if (w) p.stock[w]--;
  let fx = trace(g, p, angle, power, w);
  g.fx = fx;
  g.fx.angle = angle;
  g.phase = "shot";
  g.deadline = now + duration(fx) + 450;
}
export const duration = (f) =>
  f.w === 7
    ? 180
    : Math.min(
        2600,
        Math.max(
          300,
          (f.paths[0].length +
            Math.max(0, ...f.paths.slice(1).map((a) => a.length))) *
            15,
        ),
      );
export function tick(g, now = Date.now()) {
  if (g.phase === "turn") {
    let p = active(g);
    if (
      !g.players.some((q) => q.hp && q.online) &&
      g.players.filter((q) => q.hp).length > 1
    )
      return false;
    if (now >= g.deadline || !p.online || !p.hp) next(g, now);
    else if (p.level && now >= g.botAt)
      action(g, p, { ...aim(g, p), move: g.move }, now);
    else return false;
  } else if (g.phase === "shot" && now >= g.deadline) {
    impact(g, active(g), g.fx);
    delete g.fx;
    next(g, now);
  } else if (
    g.phase === "shop" &&
    (now >= g.deadline || g.players.every((p) => p.ready))
  )
    round(g, now);
  else return false;
  return true;
}
