import {
  canDrive,
  branches,
  costs,
  price,
  maxHealth,
  radius,
  trace,
  messages,
  addBot,
  gear,
  colors,
  choices,
  defaults,
  room,
  settings,
  add,
  action,
  active,
  tick,
  duration,
  clamp,
} from "./game.js";
const $ = (s) => document.querySelector(s),
  ui = $("#ui"),
  cv = $("canvas"),
  ctx = cv.getContext("2d");
let g,
  id,
  code,
  local = false,
  socket,
  items = [],
  color = colors[0],
  name = "",
  offset = 0,
  noticeTimer,
  angle = 45,
  power = 70,
  w = 0,
  lastMove,
  started,
  exploded,
  words = [];
const loaded = fetch("/words.json")
  .then((r) => r.json())
  .then((a) => (words = a));
function warn(s) {
  $("#notice").textContent = s;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => ($("#notice").textContent = ""), 3500);
}
let audio,
  muted = false;
try {
  muted = localStorage.mute === "yes";
} catch {}
function soundLabel() {
  $("#sound").textContent = muted ? "Unmute" : "Mute";
}
soundLabel();
document.addEventListener("pointerdown", () => {
  audio ??= new AudioContext();
  audio.resume();
});
$("#sound").onclick = () => {
  muted = !muted;
  try {
    localStorage.mute = muted ? "yes" : "no";
  } catch {}
  soundLabel();
};
function tone(from, to, length, type = "sine", delay = 0) {
  if (!audio || muted) return;
  let o = audio.createOscillator(),
    v = audio.createGain(),
    t = audio.currentTime + delay;
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + length);
  v.gain.setValueAtTime(0.085, t);
  v.gain.exponentialRampToValueAtTime(0.001, t + length);
  o.connect(v).connect(audio.destination);
  o.start(t);
  o.stop(t + length);
}
$("#chat").innerHTML =
  '<option value="">Quick chat</option>' +
  messages.map((m) => "<option>" + m + "</option>").join("");
$("#chat").onchange = (e) => {
  if (e.target.value) send({ type: "chat", text: e.target.value });
  e.target.value = "";
  e.target.blur();
};
function connect() {
  socket = new WebSocket(
    (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/",
  );
  socket.onopen = () => {
    try {
      if (sessionStorage.seat && !local)
        send({ type: "resume", ...JSON.parse(sessionStorage.seat) });
    } catch {}
  };
  socket.onclose = () => {
    if (!local) {
      warn("Connection lost. Reconnecting…");
      items = [];
      rooms();
    }
    setTimeout(connect, 1500);
  };
  socket.onmessage = (e) => {
    let m = JSON.parse(e.data);
    if (m.items) {
      items = m.items;
      rooms();
      return;
    }
    if (local) return;
    if (m.chat) {
      $("#notice").style.background = "#245870";
      warn(m.chat);
      return;
    }
    if (m.error) {
      $("#notice").style.background = "";
      warn(m.error);
    }
    if (m.left) {
      try {
        sessionStorage.removeItem("seat");
      } catch {}
      g = null;
      lastMove = null;
      render();
    }
    if (m.g) {
      let unchanged =
        g?.phase === "lobby" &&
        m.g.phase === "lobby" &&
        m.id === m.g.host &&
        JSON.stringify(g.players) === JSON.stringify(m.g.players);
      g = m.g;
      id = m.id;
      code = m.code;
      offset = m.now - Date.now();
      try {
        sessionStorage.seat = JSON.stringify({ code, token: m.token });
      } catch {}
      if (!unchanged) render();
    }
  };
}
function send(m) {
  if (socket.readyState === 1) socket.send(JSON.stringify(m));
  else warn("Waiting for connection.");
}
const free = () => colors.find((c) => !g.players.some((p) => p.color === c));
const shopper = () =>
  g.players.find((p) => (local ? !p.ready && !p.level : p.id === id));
const mine = () =>
  g.phase === "turn" && (local ? !active(g).level : active(g).id === id);
let lastDrive = -Infinity;
function command(type, data = {}) {
  if (type === "drive") {
    let now = performance.now();
    if (now - lastDrive < 100 || !canDrive(g, active(g), data.dir)) return;
    lastDrive = now;
  }
  let m = { type, ...data, move: g?.move };
  if (!local) return send(m);
  try {
    if (type === "settings") {
      g.options = settings(m.options);
      return;
    } else if (type === "bot") addBot(g, m.level, words);
    else if (type === "remove")
      g.players = g.players.filter((p) => p.id !== m.id);
    else
      action(
        g,
        g.phase === "shop"
          ? shopper()
          : type === "start"
            ? g.players[0]
            : active(g),
        m,
      );
    render();
  } catch (e) {
    warn(e.message);
  }
}
$("#leave").onclick = () => {
  if (local) {
    local = false;
    g = null;
    lastMove = null;
    render();
  } else send({ type: "leave" });
};
const chip = (p) =>
  '<span class=chip style="--c:' + p.color + '"></span>' + p.name;
const button = (label, cmd, cls = "", disabled = false) =>
  '<button class="' +
  cls +
  '" data-cmd="' +
  cmd +
  '" ' +
  (disabled ? "disabled" : "") +
  ">" +
  label +
  "</button>";
function palette() {
  $(".palette").innerHTML = colors
    .map(
      (c, i) =>
        '<button style="--c:' +
        c +
        '" data-color="' +
        c +
        '" aria-label="' +
        ["Red", "Blue", "Yellow", "Green", "Pink", "Orange", "Lilac", "White"][
          i
        ] +
        '" aria-pressed="' +
        (c === color) +
        '" ' +
        (g?.players.some((p) => p.color === c) ? "disabled" : "") +
        "></button>",
    )
    .join("");
}
const identity =
  '<label>Nickname<input id=name maxlength=16 autocomplete=off placeholder="Your name"></label><div style="margin-top:16px">Tank colour</div><div class=palette></div>';
function rooms() {
  if (!$("#rooms")) return;
  $("#rooms").innerHTML =
    items
      .map(
        (r) =>
          "<div class=row><span><b>" +
          r.code +
          "</b> · " +
          r.host +
          " (" +
          r.n +
          "/8)</span>" +
          button("Join", "join:" + r.code, "small") +
          "</div>",
      )
      .join("") || "<p>No open rooms</p>";
}
function home() {
  ui.innerHTML =
    "<div class=split><div>" +
    identity +
    "<div class=row>" +
    button("Create room", "create", "primary") +
    button("Play on one PC", "local") +
    '</div><small>LAN games are logged, including nicknames and IP addresses.</small></div><div><h2>Join a room</h2><div class=row><input id=code aria-label="Room code" placeholder="Code" maxlength=4>' +
    button("Join room", "join") +
    "</div><hr><h3>Open rooms</h3><div id=rooms></div></div></div>";
  $("#name").value = name;
  palette();
  rooms();
}
const select = (key, list, current) =>
  '<select id="' +
  key +
  '">' +
  list
    .map(
      (v) =>
        "<option " + (v === current ? "selected" : "") + ">" + v + "</option>",
    )
    .join("") +
  "</select>";
function lobby() {
  let host = local || id === g.host,
    full = g.players.length >= 8;
  let level = $("#level")?.value || "Medium";
  let rows = g.players
    .map(
      (p) =>
        "<div class=row><span>" +
        chip(p) +
        (p.online ? "" : " · Away") +
        "</span>" +
        (p.level || (!local && p.id === g.host ? "Host" : "")) +
        (host && (local || p.level)
          ? button("Remove", "remove:" + p.id, "small")
          : "") +
        "</div>",
    )
    .join("");
  let opts = Object.keys(defaults)
    .map(
      (k, i) =>
        "<label>" +
        [
          "Rounds",
          "Starting cash",
          "Wind",
          "Gravity",
          "Terrain",
          "Turn seconds",
        ][i] +
        (choices[k]
          ? select(k, choices[k], g.options[k])
          : "<input type=number id=" +
            k +
            " min=" +
            [1, 0, 0, 0, 0, 5][i] +
            " max=" +
            [20, 10000, 0, 0, 0, 180][i] +
            " value=" +
            g.options[k] +
            ">") +
        "</label>",
    )
    .join("");
  ui.innerHTML =
    "<div class=split><div><h2>" +
    (local ? "One PC" : "Room " + code) +
    "</h2>" +
    (!full && host
      ? "<hr>" +
        (local ? identity + button("Add player", "human") : "") +
        "<div class=row><label>Computer" +
        select("level", choices.level, level) +
        "</label>" +
        button("Add computer", "bot") +
        "</div>"
      : "") +
    rows +
    '</div><div><h2>Match settings</h2><fieldset class=options style="border:0;padding:0;margin:0;min-width:0" ' +
    (host ? "" : "disabled") +
    ">" +
    opts +
    "</fieldset><hr>" +
    (host
      ? button("Start match", "start", "primary", g.players.length < 2)
      : "Waiting for the host to start.") +
    "</div></div>";
  if ($(".palette")) {
    color = free();
    palette();
  }
  $(".options").onchange = () => {
    let options = {};
    for (let k in defaults)
      options[k] = choices[k] ? $("#" + k).value : Number($("#" + k).value);
    try {
      settings(options);
      command("settings", { options });
    } catch (e) {
      warn(e.message);
      lobby();
    }
  };
}
const timer = "<span id=timer></span>";
function tree(p) {
  return (
    '<h3>Match upgrades</h3><div class="tree">' +
    branches
      .map(
        ([name, ...nodes], branch) =>
          "<section><h4>" +
          name +
          "</h4>" +
          nodes
            .map(([title, description], i) => {
              let cost = costs[i],
                owned = p.skills[branch] > i,
                locked = p.skills[branch] < i;
              let state = owned
                ? "Owned"
                : locked
                  ? "Locked"
                  : p.cash < cost
                    ? "Need $" + (cost - p.cash)
                    : "Buy";
              return button(
                title +
                  "<br>" +
                  state +
                  (owned ? "" : " · $" + cost) +
                  "<small>" +
                  description +
                  "</small>",
                "upgrade:" + branch + ":" + (i + 1),
                owned ? "owned" : "",
                owned || locked || p.cash < cost,
              );
            })
            .join("") +
          "</section>",
      )
      .join("") +
    "</div>"
  );
}
function shop() {
  let p = shopper();
  ui.innerHTML =
    "<div class=bar><h2>Round " +
    g.round +
    " · " +
    (g.winner === "Draw" ? "Draw" : g.winner + " wins") +
    "</h2>" +
    timer +
    "</div>" +
    (!p || p.ready
      ? "<p>Waiting for other players…</p>"
      : "<div class=bar><span>" +
        chip(p) +
        " · $" +
        p.cash +
        "</span>" +
        button("Ready", "ready", "primary") +
        "</div>" +
        tree(p) +
        "<h3>Gear</h3><div class=shop>" +
        gear
          .slice(1)
          .map(([n, , d], i) => {
            let c = price(p, i + 1);
            return button(
              n +
                " · $" +
                c +
                "<small>" +
                (i === 1 && p.skills[0] >= 3
                  ? "Five shells split at the peak"
                  : d) +
                " · " +
                p.stock[i + 1] +
                " owned</small>",
              "buy:" + (i + 1),
              "",
              p.cash < c || (i === 7 && p.stock[8] >= 2),
            );
          })
          .join("") +
        "</div>");
}
function end() {
  ui.innerHTML =
    "<h2>Final standings</h2><table><tr><th>Player</th><th>Round wins</th><th>Points</th></tr>" +
    [...g.players]
      .sort((a, b) => b.score - a.score)
      .map(
        (p) =>
          "<tr><td>" +
          chip(p) +
          "</td><td>" +
          p.wins +
          "</td><td>" +
          p.score +
          "</td></tr>",
      )
      .join("") +
    "</table>" +
    (local || id === g.host
      ? button("Rematch", "start", "primary")
      : "Waiting for host.");
}
function play() {
  let p = active(g),
    own = mine();
  if (g.move !== lastMove) {
    angle = p.x < 320 ? 45 : 135;
    power = 70;
    w = 0;
    lastMove = g.move;
  }
  ui.innerHTML =
    "<div class=bar><span>Round " +
    g.round +
    "/" +
    g.options.rounds +
    " · " +
    chip(p) +
    (g.phase === "shot"
      ? " fires " + gear[g.fx.w][0]
      : own
        ? " · Your turn"
        : " to aim") +
    "</span><span>Wind " +
    (g.wind < 0 ? "← " : g.wind > 0 ? "→ " : "") +
    Math.abs(g.wind) +
    "</span>" +
    timer +
    "</div><div class=roster>" +
    [g.players.slice(0, 4), g.players.slice(4)]
      .filter((group) => group.length)
      .map(
        (group) =>
          "<table><thead><tr><th>Player</th><th>HP</th><th>Armour</th><th>Cash</th><th>Kills</th><th>Score</th></tr></thead><tbody>" +
          group
            .map(
              (q) =>
                `<tr class="${q === p ? "current" : ""}"><td>${chip(q)}</td><td>${q.hp}</td><td>${q.armour}</td><td>$${q.cash}</td><td>${q.kills}</td><td>${q.score}</td></tr>`,
            )
            .join("") +
          "</tbody></table>",
      )
      .join("") +
    "</div>" +
    (own
      ? "<div class=controls><label><span>Angle <output id=a></output>°</span><input type=range min=0 max=180 id=angle value=" +
        angle +
        "></label><label><span>Power <output id=b></output></span><input type=range min=1 max=100 id=power value=" +
        power +
        "></label><label>Weapon<select id=w>" +
        gear
          .slice(0, 8)
          .map(([n], i) =>
            !i || p.stock[i]
              ? "<option value=" +
                i +
                " " +
                (w === i ? "selected" : "") +
                ">" +
                n +
                (i ? " ×" + p.stock[i] : "") +
                "</option>"
              : "",
          )
          .join("") +
        "</select></label>" +
        button("Fire", "fire", "primary") +
        (p.stock[10]
          ? "<div class=drive>" +
            button("Drive left", "drive:-1") +
            " " +
            button("Drive right", "drive:1") +
            " Fuel " +
            p.stock[10] +
            "</div>"
          : "") +
        "</div><p class=hint>Drag to aim · ← → angle · ↑ ↓ power · W weapon · Space fire · A / D drive with fuel</p>"
      : "");
  if (own) {
    $("#angle").oninput = () => {
      angle = +$("#angle").value;
      sync();
    };
    $("#power").oninput = () => {
      power = +$("#power").value;
      sync();
    };
    $("#w").onchange = () => {
      w = +$("#w").value;
      sync();
    };
    sync();
  }
  if (g.phase === "shot" && started === undefined) {
    started = performance.now();
    exploded = false;
    tone(165, 32, 0.26, "square");
    tone(930, 280, duration(g.fx) / 1000, "sine", 0.15);
    requestAnimationFrame(animate);
  }
}
function render() {
  let playing = ["turn", "shot"].includes(g?.phase);
  if (g?.phase !== "shot") started = undefined;
  if (!playing) lastMove = null;
  $("#chat").hidden = !g || local;
  $("#leave").hidden = !g;
  $("header strong").style.visibility = g ? "visible" : "hidden";
  $("main").classList.toggle("playing", playing);
  cv.hidden = !!g && !playing;
  cv.style.display = cv.hidden ? "none" : "block";
  cv.className = playing ? "play" : "";
  if (!g) {
    home();
    banner();
  } else if (g.phase === "lobby") lobby();
  else if (g.phase === "shop") shop();
  else if (g.phase === "end") end();
  else {
    cv.height = 300;
    play();
    draw();
  }
  clock();
}
function clock() {
  if ($("#timer"))
    $("#timer").textContent =
      g.phase === "shot"
        ? ""
        : Math.max(0, Math.ceil((g.deadline - Date.now() - offset) / 1000)) +
          " s";
}
setInterval(() => {
  if (local && tick(g)) render();
  clock();
}, 100);
ui.onclick = async (e) => {
  let b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.color) {
    color = b.dataset.color;
    palette();
    $(".palette [aria-pressed=true]").focus();
    return;
  }
  let [cmd, arg, tier] = b.dataset.cmd.split(":");
  try {
    if (["join", "create", "local", "human"].includes(cmd)) {
      let n = $("#name").value.trim();
      if (cmd === "human") {
        add(g, n, color, words);
        render();
        return;
      }
      name = n;
      if (cmd === "local") {
        await loaded;
        let temp = room();
        if (n) add(temp, n, color, words);
        g = temp;
        local = true;
        offset = 0;
        render();
        return;
      }
      let c = arg || $("#code").value.trim().toUpperCase();
      if (cmd === "join" && !/^[A-Z]{4}$/.test(c))
        return warn("Enter a four-letter code.");
      send({ type: cmd, name, color, code: c });
      return;
    }
    if (cmd === "upgrade") return command(cmd, { branch: +arg, tier: +tier });
    if (cmd === "buy") {
      tone(550, 550, 0.12);
      tone(825, 825, 0.18, "sine", 0.09);
    }
    command(cmd, {
      id: +arg,
      level: $("#level")?.value,
      dir: +arg,
      w: cmd === "buy" ? +arg : w,
      angle,
      power,
    });
  } catch (e) {
    warn(e.message);
  }
};
function sync() {
  angle = clamp(angle, 0, 180);
  power = clamp(power, 1, 100);
  $("#angle").value = $("#a").value = angle;
  $("#power").value = $("#b").value = power;
  draw();
}
document.onkeydown = (e) => {
  if (
    e.repeat &&
    ((e.key === "Enter" && e.target.matches?.("button")) ||
      e.target.matches?.("#chat, .options select, .options input"))
  ) {
    e.preventDefault();
    return;
  }
  if (
    !g ||
    !mine() ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    e.target.isContentEditable ||
    e.target.matches?.("textarea,input:not([type=range])")
  )
    return;
  let k = e.key.toLowerCase();
  if (k === "arrowleft") angle++;
  else if (k === "arrowright") angle--;
  else if (k === "arrowup") power++;
  else if (k === "arrowdown") power--;
  else if (k === " " || e.code === "Space") {
    if (!e.repeat) command("fire", { angle, power, w });
  } else if (k === "w") {
    let s = $("#w");
    s.selectedIndex = (s.selectedIndex + 1) % s.length;
    w = +s.value;
  } else if ((k === "a" || k === "d") && active(g).stock[10])
    command("drive", { dir: k === "a" ? -1 : 1 });
  else return;
  e.preventDefault();
  if (mine()) sync();
};
function drag(e) {
  if (!g || !mine()) return;
  let rect = cv.getBoundingClientRect(),
    p = active(g),
    x = (e.offsetX * 640) / rect.width - p.x,
    y = Math.max(0, p.y - 7 - (e.offsetY * 300) / rect.height);
  angle = Math.round((Math.atan2(y, x) * 180) / Math.PI);
  power = Math.round(Math.hypot(x, y));
  sync();
}
cv.onpointerdown = (e) => {
  cv.setPointerCapture(e.pointerId);
  drag(e);
};
cv.onpointermove = (e) => {
  if (cv.hasPointerCapture(e.pointerId)) drag(e);
};
function box(x, y, width, height, c) {
  ctx.fillStyle = c;
  ctx.fillRect(Math.round(x), Math.round(y), width, height);
}
function line(x, y, X, Y, c, size = 1) {
  let n = Math.max(1, Math.ceil(Math.hypot(X - x, Y - y)));
  for (let i = 0; i <= n; i++)
    box(x + ((X - x) * i) / n, y + ((Y - y) * i) / n, size, size, c);
}
function sky(h) {
  box(0, 0, 640, h, "#1c4263");
  for (let i = 0; i < 58; i++) {
    let x = (i * 137) % 640,
      y = (i * i * 39) % Math.floor(h * 0.7);
    box(x, y, 1, 1, "#add4ce");
    if (i % 8 === 0) {
      box(x - 1, y, 3, 1, "#ffefba");
      box(x, y - 1, 1, 3, "#ffefba");
    }
  }
  for (let [x, y] of [
    [-8, 39],
    [90, 18],
    [488, 27],
    [582, 59],
    [214, 94],
    [386, 84],
  ]) {
    for (let [dx, dy, width, height] of [
      [0, 9, 62, 3],
      [8, 5, 42, 5],
      [21, 0, 19, 6],
      [17, 3, 27, 5],
      [57, 14, 13, 2],
    ])
      box(x + dx, y + dy, width, height, "#72acbb");
    box(x + 21, y, 19, 2, "#c5e6dc");
    box(x + 8, y + 5, 10, 2, "#c5e6dc");
  }
  for (let i = 0; i < 2; i++)
    for (let x = 0; x < 640; x += 2) {
      let y = Math.round(
        h * (0.69 + 0.12 * i) +
          Math.abs(((x + 43 * i) % 138) - 69) * 0.42 +
          Math.sin(x * 0.065 + i) * 9 +
          Math.sin(x * 0.3) * 2 -
          23,
      );
      box(x, y, 2, h, i ? "#173349" : "#316580");
      if (!i && x % 138 < 66) box(x, y, 2, 4, "#518b99");
    }
}
function ground(map, h) {
  for (let x = 0; x < 640; x++) {
    let y = map[x];
    box(x, y, 1, h, "#402e39");
    box(x, y, 1, 12 + Math.round(3 * Math.sin(x / 13)), "#a35038");
    box(x, y, 1, 6, "#e48d42");
    box(x, y, 1, 2, "#ffda72");
    for (let i = 0; i < 5; i++) {
      let d = 18 + ((x * 79 + i * 57 + x * x) % 145);
      if (y + d < h) box(x, y + d, 2, 2, "#694047");
    }
  }
}
function tank(x, y, c, a, s = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  let dark = "#091522",
    r = (a * Math.PI) / 180;
  line(0, -8, Math.cos(r) * 14, -8 - Math.sin(r) * 14, dark, 3);
  line(0, -8, Math.cos(r) * 14, -8 - Math.sin(r) * 14, c, 2);
  box(-9, -5, 18, 4, dark);
  box(-7, -2, 14, 2, dark);
  for (let i = -6; i <= 6; i += 4) box(i, -3, 2, 2, "#84939a");
  box(-9, -7, 18, 3, c);
  box(-5, -10, 10, 4, c);
  box(-3, -11, 6, 1, c);
  box(-4, -10, 5, 1, "#fff5ce");
  box(-8, -7, 12, 1, "#fff5ce");
  box(-8, -5, 16, 1, "#0005");
  box(-2, -9, 3, 2, dark);
  ctx.restore();
}
const letters = {
  C: [15, 16, 16, 16, 16, 16, 15],
  R: [30, 17, 17, 30, 20, 18, 17],
  A: [14, 17, 17, 31, 17, 17, 17],
  T: [31, 4, 4, 4, 4, 4, 4],
  E: [31, 16, 16, 30, 16, 16, 31],
  L: [16, 16, 16, 16, 16, 16, 31],
  U: [17, 17, 17, 17, 17, 17, 14],
  B: [30, 17, 17, 30, 17, 17, 30],
};
function banner() {
  cv.height = 154;
  sky(154);
  let h = Array.from({ length: 640 }, (_, x) =>
    Math.round(111 + 24 * Math.cos((x - 320) / 86) + 3 * Math.sin(x / 20)),
  );
  ground(h, 154);
  tank(69, h[69], colors[0], 27, 3);
  tank(571, h[571], colors[1], 153, 3);
  for (let [dy, c, pad] of [
    [4, "#101827", 3],
    [3, "#b66028", 0],
    [0, "#ffdb65", 0],
  ]) {
    let x = 126;
    for (let ch of "CRATER CLUB") {
      letters[ch]?.forEach((row, y) => {
        for (let i = 0; i < 5; i++)
          if (row & (16 >> i))
            box(
              x + i * 6 - pad,
              34 + y * 6 + dy - pad,
              7 + pad * 2,
              6 + pad * 2,
              c,
            );
      });
      x += ch === " " ? 30 : 36;
    }
  }
}
function draw(showLabels = true) {
  sky(300);
  ground(g.h, 300);
  for (let p of g.players)
    if (p.hp) {
      let aim = mine() && active(g) === p;
      tank(
        p.x,
        p.y,
        p.color,
        aim
          ? angle
          : active(g) === p && g.fx
            ? g.fx.angle
            : p.x < 320
              ? 40
              : 140,
      );
      if (aim && p.skills[3]) {
        trace(g, p, angle, power, w)
          .paths[0].slice(0, [0, 22, 44, 44, Infinity][p.skills[3]])
          .forEach(([x, y], i) => {
            if (i % 2 === 0) box(x, y, 2, 2, "#fff7cc");
          });
      } else if (aim)
        for (let i = 18; i <= power; i += 6)
          box(
            p.x + Math.cos((angle * Math.PI) / 180) * i,
            p.y - 7 - Math.sin((angle * Math.PI) / 180) * i,
            2,
            2,
            "#fff7cc",
          );
    }
  if (showLabels) labels();
}
function labels() {
  ctx.save();
  ctx.font = "bold 11px Arial";
  ctx.textAlign = "center";
  const placed = [];
  for (const p of g.players.filter((q) => q.hp).sort((a, b) => a.y - b.y)) {
    const lines =
      ctx.measureText(p.name).width > 74
        ? [p.name.slice(0, 8), p.name.slice(8)]
        : [p.name];
    const width =
      Math.max(
        50,
        ...lines.map((t) => Math.min(74, Math.ceil(ctx.measureText(t).width))),
      ) + 4;
    const height = lines.length * 11 + 14;
    const x = clamp(Math.round(p.x - width / 2), 0, 640 - width);
    let y = Math.max(0, p.y - 24 - height);
    for (const other of placed.slice().sort((a, b) => b.y - a.y)) {
      if (
        x < other.right &&
        x + width > other.x &&
        y < other.bottom &&
        y + height > other.y
      )
        y = other.y - height - 1;
    }
    if (y < 0) {
      y = 0;
      while (
        placed.some(
          (o) =>
            x < o.right && x + width > o.x && y < o.bottom && y + height > o.y,
        )
      )
        y++;
    }
    placed.push({ x, y, right: x + width, bottom: y + height });
    box(x, y, width, height, "#091522");
    ctx.fillStyle = p.color;
    lines.forEach((t, i) =>
      ctx.fillText(t, x + width / 2, y + 10 + 11 * i, width - 4),
    );
    box(x + 3, y + height - 9, width - 30, 6, "#40546a");
    box(
      x + 3,
      y + height - 9,
      Math.ceil(((width - 30) * p.hp) / maxHealth(p)),
      6,
      p.color,
    );
    ctx.fillStyle = "#fff";
    ctx.fillText(p.hp, x + width - 13, y + height - 2);
    if (p === active(g))
      for (let i = 0; i < 5; i++)
        box(p.x - 4 + i, y + height + i, 9 - i * 2, 1, "#ffd15a");
  }
  ctx.restore();
}
function animate(now) {
  if (g?.phase !== "shot") return;
  let f = g.fx,
    t = (now - started) / duration(f),
    n = f.paths[0].length,
    progress = t * (n + Math.max(0, ...f.paths.slice(1).map((a) => a.length)));
  draw(false);
  f.paths.forEach((path, i) => {
    let j = Math.floor(progress) - (i ? n : 0);
    if (f.w === 7) {
      let p = active(g);
      line(p.x, p.y - 7, ...path.at(-1), "#ffed75", 2);
    } else if (path[j]) {
      for (let k = 1; k < 8; k++)
        if (path[j - k]) box(...path[j - k], 1, 1, "#b9d1d8");
      box(...path[j], 3, 3, "#fff19c");
    }
  });
  if (t >= 1 && f.hits.length) {
    if (!exploded) {
      tone(125, 18, 0.44, "sawtooth");
      tone(67, 20, 0.38, "square");
      exploded = true;
    }
    let scale = Math.sin(
      Math.min(1, (now - started - duration(f)) / 420) * Math.PI,
    );
    for (let [x, y] of f.hits)
      for (let i = -10; i <= 10; i++) {
        let r = radius(active(g), f.w) * scale,
          half = Math.round((Math.sqrt(100 - i * i) * r) / 10);
        box(
          x - half,
          y + (i * r) / 10,
          half * 2,
          Math.ceil(r / 10),
          f.w === 4 ? "#e48d42" : Math.abs(i) < 6 ? "#fff6bb" : "#ff9639",
        );
      }
  }
  labels();
  if (now - started < duration(f) + 450) requestAnimationFrame(animate);
}
render();
connect();
