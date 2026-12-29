/* 贪吃蛇 · 生存大逃杀 — 手机重制版
 * Original SnakeGame (Banch101/SnakeGame) is left untouched.
 * This is a new HTML5 remake with touch controls and room-based online duels.
 */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const TAU = Math.PI * 2;
  const BROKER = "wss://broker.emqx.io:8084/mqtt";
  const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const MAX_ROOM_INPUT = 4;

  const R0 = 340;
  const RMIN = 160;
  const SPACING = 4.4;
  const HEAD_R = 12.5;
  const BODY_R = 10.5;
  const TURN_RATE = 4.4;
  const AI_TURN_RATE = 3.8;
  const PLAYER_SPEED = 134;
  const AI_SPEED = 121;
  const ZONE_START = 15;
  const ZONE_SPEED = 3.3;
  const START_LEN = 48;

  const SKINS = [
    { name: "翡翠", main: "#65eab0", deep: "#1d7c67", light: "#f4ffbb" },
    { name: "赤焰", main: "#ff7c8f", deep: "#9c2545", light: "#ffe2c8" },
    { name: "星蓝", main: "#66dcff", deep: "#1a608b", light: "#d9f7ff" },
    { name: "葡萄", main: "#c18cff", deep: "#60409a", light: "#f3d9ff" },
    { name: "蜜桃", main: "#ffa0c5", deep: "#a53261", light: "#ffe5ef" },
    { name: "金柠", main: "#ffd166", deep: "#95691c", light: "#fff8c6" },
  ];

  const FOODS = [
    { name: "红果", points: 10, grow: 18, color: "#ff5d75" },
    { name: "金果", points: 30, grow: 28, color: "#ffd166" },
    { name: "蓝晶", points: 15, grow: 14, color: "#66dcff" },
    { name: "紫晶", points: 20, grow: 22, color: "#c18cff" },
  ];
  const FOOD_WEIGHTS = [60, 8, 19, 13];

  const KEY_DIRS = {
    KeyW: [0, -1], ArrowUp: [0, -1],
    KeyS: [0, 1], ArrowDown: [0, 1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0],
    KeyD: [1, 0], ArrowRight: [1, 0],
  };

  const BEST_KEY = "snakeArenaBest_v1";
  const SKIN_KEY = "snakeArenaSkin_v1";
  const SOUND_KEY = "snakeArenaSound_v1";

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const wrapAngle = (a) => {
    a = (a + Math.PI) % TAU;
    if (a < 0) a += TAU;
    return a - Math.PI;
  };
  const rand = (a, b) => a + Math.random() * (b - a);
  const safeStore = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem(key);
        return v === null ? fallback : JSON.parse(v);
      } catch (_) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {}
    },
  };

  /* ---------- small sound kit (no external audio) ---------- */
  let audioCtx = null;
  let soundOn = safeStore.get(SOUND_KEY, true) !== false;
  function audio() {
    if (!soundOn) return null;
    if (!audioCtx) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
      catch (_) { return null; }
    }
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  }
  function tone(freq, dur = 0.08, type = "sine", vol = 0.055, delay = 0) {
    const ac = audio();
    if (!ac) return;
    const o = ac.createOscillator();
    const g = ac.createGain();
    const t0 = ac.currentTime + delay;
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t0); o.stop(t0 + dur + 0.03);
  }
  function sfx(kind) {
    if (!soundOn) return;
    if (kind === "eat") { tone(620, .06, "sine", .045); tone(930, .07, "sine", .035, .035); }
    else if (kind === "gold") { tone(760, .07, "triangle", .045); tone(1020, .09, "triangle", .04, .045); tone(1320, .1, "sine", .03, .09); }
    else if (kind === "death") { tone(190, .18, "sawtooth", .05); tone(95, .25, "triangle", .06, .05); }
    else if (kind === "go") { tone(540, .07, "sine", .045); tone(720, .1, "sine", .035, .055); }
    else if (kind === "click") { tone(520, .035, "sine", .025); }
  }

  /* ---------- DOM refs ---------- */
  const menuScreen = $("#menuScreen");
  const lobbyScreen = $("#lobbyScreen");
  const gameScreen = $("#gameScreen");
  const rulesModal = $("#rulesModal");
  const toastEl = $("#toast");

  const canvas = $("#gameCanvas");
  const ctx = canvas.getContext("2d");
  const gameOverlay = $("#gameOverlay");
  const countdownBig = $("#countdownBig");
  const joystick = $("#joystick");
  const joyKnob = $("#joyKnob");
  const hudScore = $("#hudScore");
  const hudLen = $("#hudLen");
  const hudAux = $("#hudAux");
  const hudAuxLabel = $("#hudAuxLabel");
  const hudTime = $("#hudTime");
  const duelStrip = $("#duelStrip");
  const hudDuelMe = $("#hudDuelMe");
  const hudDuelThem = $("#hudDuelThem");
  const controlTip = $("#controlTip");
  const onlineTip = $("#onlineTip");
  const btnPauseGame = $("#btnPauseGame");
  const gameModeLabel = $("#gameModeLabel");
  const roomCodeInput = $("#roomCodeInput");
  const lobbyStatus = $("#lobbyStatus");
  const lobbyCreatePanel = $("#lobbyCreatePanel");
  const lobbyJoinPanel = $("#lobbyJoinPanel");
  const lobbyWaitingPanel = $("#lobbyWaitingPanel");
  const lobbyMakeActions = $(".lobby-wait-actions");
  const roomCodeBig = $("#roomCodeBig");
  const lobbyWaitEyebrow = $("#lobbyWaitEyebrow");
  const lobbyWaitStatus = $("#lobbyWaitStatus");
  const lobbyWaitNote = $("#lobbyWaitNote");
  const skinPickerEl = $("#skinPicker");
  const skinNameEl = $("#skinName");
  const bestScoreEl = $("#bestScore");
  const bestTimeEl = $("#bestTime");
  const soundBtn = $("#btnSound");

  /* ---------- app state ---------- */
  const app = {
    screen: "menu",
    mode: null,          // "single" | "online"
    role: null,          // "host" | "guest" for online
    game: null,          // authoritative Game for single or online host
    netView: null,       // latest host snapshot transformed into a view (guest)
    online: null,
    paused: false,
    endShown: false,
    fx: [],
    skin: clamp(safeStore.get(SKIN_KEY, 0) | 0, 0, SKINS.length - 1),
    guestAngle: Math.PI / 2,
    guestSkin: 1,
    lastFrame: 0,
    canvasCssW: 0,
    toastTimer: 0,
    lastInputSent: 0,
  };

  let overlayActions = [];
  let toastTimeout = 0;
  let hostSeq = 0; // monotonic across rematches; guests use it to discard stale snapshots
  function toast(msg, ms = 2400) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => toastEl.classList.remove("show"), ms);
  }

  /* ---------- Game simulation ---------- */
  class Game {
    constructor({ mode = "single", countdown = 2.4, round = 1, skin = 0, guestSkin = 1 } = {}) {
      this.mode = mode;
      this.round = round;
      this.phase = mode === "online" ? "countdown" : "countdown";
      this.countdown = countdown;
      this.t = 0;
      this.arenaR = R0;
      this.winnerId = null;
      this.snakes = [];
      this.foods = [];
      this.events = [];
      this.grace = 1.2;
      this.zoneTimer = 0;
      this.seq = 0;
      this.setup(skin, guestSkin);
    }

    makeSnake(id, x, y, angle, skin, opts = {}) {
      const s = {
        id, x, y, angle, targetAngle: angle, skin, bot: !!opts.bot,
        speed: opts.speed || (opts.bot ? AI_SPEED : PLAYER_SPEED),
        alive: true, score: 0, eaten: 0, bodyLen: START_LEN,
        acc: 0, trail: [], aiTimer: Math.random() * 0.08, rank: null, cause: null,
        deathAt: 0,
      };
      const n = Math.max(4, Math.ceil(START_LEN / SPACING));
      for (let i = 1; i <= n; i++) {
        s.trail.push({ x: x - Math.cos(angle) * SPACING * i, y: y - Math.sin(angle) * SPACING * i });
      }
      return s;
    }

    setup(skin, guestSkin) {
      if (this.mode === "online") {
        this.snakes.push(this.makeSnake(0, -90, 230, -Math.PI / 2, skin));
        this.snakes.push(this.makeSnake(1, 90, -230, Math.PI / 2, guestSkin));
      } else {
        this.snakes.push(this.makeSnake(0, 0, 250, -Math.PI / 2, skin));
        const baseTheta = Math.PI / 2;
        for (let i = 1; i <= 4; i++) {
          const theta = baseTheta + i * TAU / 5;
          const r = i === 3 ? 235 : 265;
          this.snakes.push(this.makeSnake(
            i, Math.cos(theta) * r, Math.sin(theta) * r,
            wrapAngle(theta + Math.PI / 2),
            (skin + i) % SKINS.length,
            { bot: true, speed: AI_SPEED + i * 2.5 }
          ));
        }
      }
      for (let i = 0; i < (this.mode === "single" ? 26 : 22); i++) this.addFood();
    }

    targetFoodCount() {
      if (this.arenaR >= R0) return this.mode === "single" ? 26 : 22;
      return Math.max(10, Math.round((this.mode === "single" ? 26 : 22) * Math.pow(this.arenaR / R0, 2)));
    }

    pickFoodType() {
      const total = FOOD_WEIGHTS.reduce((a, b) => a + b, 0);
      let r = Math.random() * total;
      for (let i = 0; i < FOOD_WEIGHTS.length; i++) {
        r -= FOOD_WEIGHTS[i];
        if (r <= 0) return i;
      }
      return 0;
    }

    addFood() {
      let x = 0, y = 0;
      const lim = Math.max(26, this.arenaR - 24);
      for (let attempt = 0; attempt < 40; attempt++) {
        const a = Math.random() * TAU;
        const r = Math.sqrt(Math.random()) * lim;
        x = Math.cos(a) * r; y = Math.sin(a) * r;
        let ok = true;
        for (const s of this.snakes) {
          if (!s.alive) continue;
          if (Math.hypot(x - s.x, y - s.y) < 56) { ok = false; break; }
          for (let k = 0; k < s.trail.length; k += 2) {
            const p = s.trail[k];
            if (Math.hypot(x - p.x, y - p.y) < BODY_R + 18) { ok = false; break; }
          }
          if (!ok) break;
        }
        if (ok) break;
      }
      this.foods.push({ x, y, type: this.pickFoodType(), phase: Math.random() * TAU });
    }

    ensureFoods() {
      this.foods = this.foods.filter(f => Math.hypot(f.x, f.y) < this.arenaR - 11);
      let guard = 0;
      while (this.foods.length < this.targetFoodCount() && guard++ < 30) this.addFood();
    }

    updateZone(dt) {
      const before = this.arenaR;
      if (this.t > ZONE_START) this.arenaR = Math.max(RMIN, R0 - (this.t - ZONE_START) * ZONE_SPEED);
      this.zoneTimer -= dt;
      if (this.arenaR < before || this.zoneTimer <= 0) {
        if (this.arenaR < before) this.zoneTimer = 0.35;
        if (this.zoneTimer <= 0) {
          this.zoneTimer = 0.45;
          this.ensureFoods();
        }
      }
    }

    aiThink(s) {
      let food = null, bestVal = -Infinity;
      for (const f of this.foods) {
        const d = Math.hypot(f.x - s.x, f.y - s.y);
        const val = (FOODS[f.type].points + 6) / (d + 36);
        if (val > bestVal) { bestVal = val; food = f; }
      }
      let desired = food ? Math.atan2(food.y - s.y, food.x - s.x) : s.angle;
      const rr = Math.hypot(s.x, s.y);
      if (rr > this.arenaR * 0.80) {
        desired = Math.atan2(-s.y, -s.x) + Math.sin(this.t * .8 + s.id) * .2;
      }
      let bestA = s.angle, bestCost = Infinity;
      for (let j = -8; j <= 8; j++) {
        const a = desired + j * 0.16;
        let cost = Math.abs(j) * 0.1;
        outer: for (const d of [15, 32, 54, 78]) {
          const x = s.x + Math.cos(a) * d;
          const y = s.y + Math.sin(a) * d;
          if (Math.hypot(x, y) > this.arenaR - 6) {
            cost += 60 + (90 - d) * 1.6;
            break;
          }
          for (const o of this.snakes) {
            if (o === s || !o.alive) continue;
            if (Math.hypot(x - o.x, y - o.y) < HEAD_R * 1.4 + 8) { cost += 125; break outer; }
            for (let k = 1; k < o.trail.length; k += 1) {
              const p = o.trail[k];
              const dx = x - p.x, dy = y - p.y;
              if (dx * dx + dy * dy < Math.pow(HEAD_R + BODY_R + 7, 2)) { cost += 155; break outer; }
            }
          }
        }
        cost += Math.random() * 0.03;
        if (cost < bestCost) { bestCost = cost; bestA = a; }
      }
      s.targetAngle = wrapAngle(bestA);
    }

    update(dt) {
      if (this.phase === "countdown") {
        this.countdown -= dt;
        if (this.countdown <= 0) {
          this.phase = "playing";
          this.countdown = 0;
          this.grace = 1.2;
          this.events.push({ type: "go" });
        }
        return;
      }
      if (this.phase !== "playing") return;

      this.t += dt;
      this.grace = Math.max(0, this.grace - dt);
      this.updateZone(dt);

      for (const s of this.snakes) {
        if (!s.alive) continue;
        if (s.bot) {
          s.aiTimer -= dt;
          if (s.aiTimer <= 0) {
            s.aiTimer = 0.09 + Math.random() * 0.04;
            this.aiThink(s);
          }
        }
        const diff = wrapAngle(s.targetAngle - s.angle);
        const rate = s.bot ? AI_TURN_RATE : TURN_RATE;
        s.angle = wrapAngle(s.angle + clamp(diff, -rate * dt, rate * dt));
        const move = s.speed * dt;
        s.x += Math.cos(s.angle) * move;
        s.y += Math.sin(s.angle) * move;
        s.acc += move;
        while (s.acc >= SPACING) {
          s.trail.unshift({ x: s.x, y: s.y });
          s.acc -= SPACING;
        }
        const maxPts = Math.max(8, Math.floor(s.bodyLen / SPACING));
        if (s.trail.length > maxPts) s.trail.length = maxPts;
      }

      // Eat food after movement.
      for (const s of this.snakes) {
        if (!s.alive) continue;
        for (let i = this.foods.length - 1; i >= 0; i--) {
          const f = this.foods[i];
          if (Math.hypot(s.x - f.x, s.y - f.y) < HEAD_R + 7.5) {
            const food = FOODS[f.type];
            s.score += food.points;
            s.bodyLen += food.grow;
            s.eaten += 1;
            this.events.push({ type: "eat", id: s.id, x: f.x, y: f.y, kind: f.type, points: food.points });
            this.foods.splice(i, 1);
          }
        }
      }
      this.ensureFoods();

      // Collision pass.
      if (this.grace <= 0) {
        const aliveBefore = this.snakes.filter(s => s.alive).length;
        const dead = new Set();
        const causes = new Map();
        for (const s of this.snakes) {
          if (!s.alive) continue;
          if (Math.hypot(s.x, s.y) > this.arenaR + 0.5) {
            dead.add(s.id); causes.set(s.id, "zone");
          }
        }
        for (let i = 0; i < this.snakes.length; i++) {
          const a = this.snakes[i];
          if (!a.alive) continue;
          for (let j = i + 1; j < this.snakes.length; j++) {
            const b = this.snakes[j];
            if (!b.alive) continue;
            if (Math.hypot(a.x - b.x, a.y - b.y) < HEAD_R * 1.42) {
              dead.add(a.id); dead.add(b.id);
              causes.set(a.id, "head"); causes.set(b.id, "head");
            }
          }
          for (const b of this.snakes) {
            if (b === a || !b.alive) continue;
            for (let k = 2; k < b.trail.length; k++) {
              const p = b.trail[k];
              if (Math.hypot(a.x - p.x, a.y - p.y) < HEAD_R + BODY_R * 0.84) {
                dead.add(a.id); causes.set(a.id, "body");
                break;
              }
            }
          }
        }
        if (dead.size) {
          for (const s of this.snakes) {
            if (dead.has(s.id) && s.alive) {
              s.alive = false;
              s.rank = aliveBefore;
              s.cause = causes.get(s.id) || "body";
              s.deathAt = this.t;
              this.events.push({ type: "death", id: s.id, x: s.x, y: s.y, skin: s.skin });
            }
          }
        }
      }
      this.checkEnd();
    }

    checkEnd() {
      if (this.phase !== "playing") return;
      const alive = this.snakes.filter(s => s.alive);
      const playerDead = this.mode === "single" && !this.snakes[0].alive;
      if (alive.length > 1 && !playerDead) return;
      this.phase = "over";
      this.winnerId = alive.length === 1 ? alive[0].id : null;
      if (this.winnerId !== null) {
        const w = this.snakes.find(s => s.id === this.winnerId);
        w.rank = 1;
      }
      if (this.mode === "single") {
        const p = this.snakes[0];
        if (p.alive) p.rank = 1;
      }
      this.events.push({ type: "over" });
    }
  }

  /* ---------- utilities for game views ---------- */
  function youId() {
    if (app.mode === "single") return 0;
    return app.role === "guest" ? 1 : 0;
  }

  function countAlive(view) {
    return view.snakes ? view.snakes.filter(s => s.alive).length : 0;
  }
  function lengthOf(s) {
    return Math.max(3, Math.round((s.bodyLen || 0) / SPACING));
  }

  function drainGameEvents(g) {
    for (const ev of g.events) {
      if (ev.type === "eat") {
        addFx(ev.x, ev.y, FOODS[ev.kind].color, ev.points);
        sfx(ev.kind === 1 ? "gold" : "eat");
      } else if (ev.type === "death") {
        addBurst(ev.x, ev.y, SKINS[ev.skin].main);
        sfx("death");
      } else if (ev.type === "go") {
        sfx("go");
      }
    }
    g.events.length = 0;
  }

  function addFx(x, y, color, points) {
    app.fx.push({ x, y, color, text: "+" + points, life: 0.85, t: 0, vy: -26 });
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * TAU, sp = rand(25, 80);
      app.fx.push({ x, y, color, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(.25, .55), t: 0, r: rand(1.5, 3.4) });
    }
  }
  function addBurst(x, y, color) {
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * TAU, sp = rand(25, 130);
      app.fx.push({ x, y, color, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(.35, .8), t: 0, r: rand(2, 4.5) });
    }
  }
  function updateFx(dt) {
    for (const f of app.fx) {
      f.t += dt;
      if (f.vx !== undefined) { f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= .97; f.vy *= .97; }
      if (f.text) f.y += f.vy * dt;
    }
    app.fx = app.fx.filter(f => f.t < f.life);
  }

  /* ---------- Canvas rendering ---------- */
  function resizeCanvas() {
    const cw = Math.max(1, Math.round(canvas.clientWidth));
    if (cw === app.canvasCssW) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    app.canvasCssW = cw;
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(cw * dpr);
  }

  function drawStar(c, r1, r2, points, fill) {
    c.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const a = -Math.PI / 2 + i * Math.PI / points;
      const r = i % 2 ? r2 : r1;
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  }

  function drawFood(c, f, idx, now) {
    const colors = ["#ff5d75", "#ffd166", "#66dcff", "#c18cff"];
    const col = colors[f.type];
    const pulse = 1 + Math.sin(now * 3.2 + (f.phase || idx) * 1.7) * 0.08;
    c.save();
    c.translate(f.x, f.y);
    c.scale(pulse, pulse);
    c.globalAlpha = .18;
    c.beginPath(); c.arc(0, 0, f.type === 1 ? 15 : 13, 0, TAU); c.fillStyle = col; c.fill();
    c.globalAlpha = 1;
    if (f.type === 0) {
      c.beginPath(); c.arc(0, 1, 7.3, 0, TAU); c.fillStyle = col; c.fill();
      c.beginPath(); c.ellipse(-2, -2.3, 2.8, 1.5, -.5, 0, TAU); c.fillStyle = "#ffc0cb"; c.fill();
      c.beginPath(); c.ellipse(1.5, -7.5, 3.7, 1.9, -.65, 0, TAU); c.fillStyle = "#83df9c"; c.fill();
    } else if (f.type === 1) {
      drawStar(c, 10.8, 4.8, 5, col);
      c.beginPath(); c.arc(-2, -2, 2.2, 0, TAU); c.fillStyle = "rgba(255,255,255,.62)"; c.fill();
    } else if (f.type === 2) {
      c.save(); c.rotate(Math.PI / 4);
      c.beginPath(); c.rect(-6.2, -6.2, 12.4, 12.4); c.fillStyle = col; c.fill();
      c.restore();
      c.beginPath(); c.moveTo(-1.5, -5); c.lineTo(2.5, -1); c.lineTo(0, 0); c.lineTo(2.2, 5); c.lineTo(-2.7, .8); c.lineTo(-.2, -.4); c.closePath(); c.fillStyle = "rgba(255,255,255,.68)"; c.fill();
    } else {
      c.save(); c.rotate(Math.PI / 4);
      c.beginPath(); c.rect(-6, -6, 12, 12); c.fillStyle = col; c.fill();
      c.restore();
      c.beginPath(); c.arc(-1.5, -1.4, 2.5, 0, TAU); c.fillStyle = "rgba(255,255,255,.5)"; c.fill();
    }
    c.restore();
  }

  function drawSnake(c, s, isYou, now) {
    const sk = SKINS[s.skin] || SKINS[0];
    const alive = s.alive !== false;
    const trail = s.trail || [];
    if (!alive) c.globalAlpha = .34;
    if (trail.length > 1) {
      c.lineCap = "round"; c.lineJoin = "round";
      c.beginPath();
      c.moveTo(trail[trail.length - 1].x, trail[trail.length - 1].y);
      for (let i = trail.length - 2; i >= 0; i--) c.lineTo(trail[i].x, trail[i].y);
      c.lineTo(s.x, s.y);
      c.strokeStyle = "rgba(3,8,10,.88)";
      c.lineWidth = BODY_R * 2 + 5;
      c.stroke();
      c.strokeStyle = sk.main;
      c.lineWidth = BODY_R * 2;
      c.stroke();
      c.strokeStyle = "rgba(255,255,255,.18)";
      c.lineWidth = BODY_R * .66;
      c.stroke();
      if (alive) {
        c.fillStyle = "rgba(255,255,255,.14)";
        for (let i = 2; i < trail.length; i += 3) {
          c.beginPath(); c.arc(trail[i].x, trail[i].y, BODY_R * .38, 0, TAU); c.fill();
        }
      }
    }
    c.save();
    c.translate(s.x, s.y);
    c.rotate(s.angle || 0);
    if (isYou && alive) {
      c.beginPath(); c.arc(0, 0, HEAD_R + 6.5, 0, TAU);
      c.strokeStyle = "rgba(255,244,206,.9)"; c.lineWidth = 1.6; c.stroke();
    }
    c.beginPath(); c.arc(0, 0, HEAD_R, 0, TAU);
    const g = c.createRadialGradient(-3.5, -5, 1, 0, 0, HEAD_R * 1.55);
    g.addColorStop(0, sk.light); g.addColorStop(.48, sk.main); g.addColorStop(1, sk.deep);
    c.fillStyle = g; c.fill();
    c.lineWidth = 2.2; c.strokeStyle = "rgba(3,10,12,.85)"; c.stroke();
    // eyes
    for (const ey of [-4.9, 4.9]) {
      c.beginPath(); c.ellipse(4, ey, 3.2, 3.9, 0, 0, TAU); c.fillStyle = "#fffaf0"; c.fill();
      c.beginPath(); c.arc(5.4, ey, 1.8, 0, TAU); c.fillStyle = "#07100e"; c.fill();
      c.beginPath(); c.arc(6.1, ey - .8, .65, 0, TAU); c.fillStyle = "rgba(255,255,255,.85)"; c.fill();
    }
    if (alive && Math.sin(now * 8 + s.id) > .25) {
      c.beginPath(); c.moveTo(HEAD_R - 2, 0); c.lineTo(HEAD_R + 8, 0);
      c.moveTo(HEAD_R + 8, 0); c.lineTo(HEAD_R + 13, -4);
      c.moveTo(HEAD_R + 8, 0); c.lineTo(HEAD_R + 13, 4);
      c.strokeStyle = "#ff5b78"; c.lineWidth = 1.8; c.lineCap = "round"; c.stroke();
    } else if (!alive) {
      // little x eyes
      c.strokeStyle = "#ffd9df"; c.lineWidth = 1.7; c.lineCap = "round";
      for (const ey of [-4.9, 4.9]) {
        c.beginPath(); c.moveTo(2.5, ey - 2.5); c.lineTo(5.5, ey + 2.5);
        c.moveTo(5.5, ey - 2.5); c.lineTo(2.5, ey + 2.5); c.stroke();
      }
    }
    c.restore();
    c.globalAlpha = 1;
  }

  function drawGame(view, now) {
    if (!view) return;
    resizeCanvas();
    const W = canvas.width, H = canvas.height;
    if (!W || !H) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const cx = W / 2, cy = H / 2;
    const rad = Math.min(W, H) / (2 * (R0 + 20));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#070c0f";
    ctx.fillRect(0, 0, W, H);

    // Arena backdrop in screen coordinates.
    const aR = (view.arenaR || R0) * rad;
    const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, aR * 1.2);
    bg.addColorStop(0, "#0e1c21");
    bg.addColorStop(.74, "#0b161b");
    bg.addColorStop(1, "#080f13");
    ctx.beginPath(); ctx.arc(cx, cy, aR, 0, TAU); ctx.fillStyle = bg; ctx.fill();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rad, rad);

    // map grid
    for (let r = 100; r <= R0; r += 100) {
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU);
      ctx.strokeStyle = "rgba(255,255,255,.035)"; ctx.lineWidth = 1; ctx.stroke();
    }
    ctx.strokeStyle = "rgba(255,255,255,.03)";
    for (let i = 0; i < 12; i++) {
      const a = i * TAU / 12;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * 60, Math.sin(a) * 60);
      ctx.lineTo(Math.cos(a) * 340, Math.sin(a) * 340); ctx.stroke();
    }
    // faint star-field dots
    ctx.fillStyle = "rgba(255,255,255,.17)";
    for (let i = 0; i < 46; i++) {
      const a = i * 2.399963, r = Math.sqrt((i + 1) / 46) * 320;
      ctx.beginPath(); ctx.arc(Math.cos(a) * r, Math.sin(a) * r, .75, 0, TAU); ctx.fill();
    }

    // zone ring
    const inZone = view.t <= ZONE_START;
    const ringColor = inZone ? "rgba(152,241,204,.42)" : "rgba(255,92,112,.9)";
    ctx.beginPath(); ctx.arc(0, 0, view.arenaR || R0, 0, TAU);
    ctx.strokeStyle = ringColor; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, view.arenaR || R0, 0, TAU);
    ctx.strokeStyle = inZone ? "rgba(101,234,176,.07)" : "rgba(255,78,100,.14)"; ctx.lineWidth = 16; ctx.stroke();

    for (let i = 0; i < (view.foods || []).length; i++) drawFood(ctx, view.foods[i], i, now);

    const sod = [...(view.snakes || [])].sort((a, b) => {
      if (a.id === youId()) return 1;
      if (b.id === youId()) return -1;
      return (a.alive === false ? 0 : 1) - (b.alive === false ? 0 : 1);
    });
    for (const s of sod) drawSnake(ctx, s, s.id === youId(), now);

    // Fx
    for (const f of app.fx) {
      const k = clamp(1 - f.t / f.life, 0, 1);
      if (f.text) {
        ctx.globalAlpha = k;
        ctx.font = "800 20px sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
        ctx.globalAlpha = 1;
      } else {
        ctx.globalAlpha = k;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r || 2, 0, TAU);
        ctx.fillStyle = f.color; ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();

    // Canvas-level border focuses attention when the zone gets dangerous.
    if (!inZone) {
      ctx.save();
      ctx.globalAlpha = .2 + .08 * Math.sin(now * 3);
      ctx.lineWidth = 16 * dpr;
      ctx.strokeStyle = "#ff4f67";
      ctx.beginPath(); ctx.arc(cx, cy, aR, 0, TAU); ctx.stroke();
      ctx.restore();
    }
  }

  /* ---------- overlays ---------- */
  function hideOverlay() { gameOverlay.hidden = true; overlayActions = []; }
  function statHtml(label, value) {
    return '<div><b>' + String(value) + '</b><span>' + label + '</span></div>';
  }
  function showOverlay({ eyebrow = "", title, desc = "", stats = [], actions = [] }) {
    $("#ovEyebrow").textContent = eyebrow;
    $("#ovTitle").textContent = title;
    $("#ovDesc").textContent = desc;
    $("#ovStats").innerHTML = stats.map(s => statHtml(s[0], s[1])).join("");
    const wrap = $("#ovActions");
    wrap.replaceChildren();
    overlayActions = actions;
    for (const a of actions) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn " + (a.className || "btn-outline");
      btn.textContent = a.label;
      btn.addEventListener("click", () => { sfx("click"); a.onClick(); });
      wrap.appendChild(btn);
    }
    gameOverlay.hidden = false;
  }

  function togglePause(force) {
    if (app.mode !== "single" || !app.game || app.game.phase === "over") return;
    const next = typeof force === "boolean" ? force : !app.paused;
    if (next === app.paused) return;
    app.paused = next;
    btnPauseGame.textContent = app.paused ? "▶ 继续" : "Ⅱ 暂停";
    if (app.paused) {
      const g = app.game, p = g.snakes[0];
      showOverlay({
        eyebrow: "PAUSED",
        title: "先喘口气",
        desc: "安全圈也暂停了。准备好了再回来。",
        stats: [["得分", p.score], ["长度", lengthOf(p)], ["存活", Math.floor(g.t) + "s"]],
        actions: [
          { label: "继续游戏", className: "btn-primary", onClick: () => togglePause(false) },
          { label: "重新开始", onClick: () => startSingle() },
          { label: "回首页", onClick: () => exitToMenu() },
        ],
      });
    } else hideOverlay();
  }

  function updateBestUI() {
    const best = safeStore.get(BEST_KEY, { score: 0, time: 0 });
    bestScoreEl.textContent = String(best.score || 0);
    bestTimeEl.textContent = Math.floor(best.time || 0) + "s";
  }

  function saveBest(score, time) {
    const best = safeStore.get(BEST_KEY, { score: 0, time: 0 });
    const newScore = score > (best.score || 0);
    const newTime = time > (best.time || 0);
    if (newScore) best.score = score;
    if (newTime) best.time = time;
    safeStore.set(BEST_KEY, best);
    updateBestUI();
    return { newScore, newTime };
  }

  function applySkin() {
    const sk = SKINS[app.skin] || SKINS[0];
    const root = document.documentElement.style;
    root.setProperty("--skin-main", sk.main);
    root.setProperty("--skin-deep", sk.deep);
    root.setProperty("--skin-light", sk.light);
    skinNameEl.textContent = sk.name;
    $$(".skin-dot").forEach((b, i) => b.classList.toggle("is-active", i === app.skin));
  }
  function buildSkinPicker() {
    skinPickerEl.replaceChildren();
    SKINS.forEach((sk, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "skin-dot";
      b.title = sk.name;
      b.setAttribute("aria-label", "选择皮肤：" + sk.name);
      b.style.background = "radial-gradient(circle at 34% 28%, " + sk.light + ", " + sk.main + " 48%, " + sk.deep + ")";
      b.addEventListener("click", () => {
        app.skin = i; safeStore.set(SKIN_KEY, i); applySkin(); sfx("click");
      });
      skinPickerEl.appendChild(b);
    });
    applySkin();
  }

  /* ---------- single player ---------- */
  function setupChrome(mode) {
    if (mode === "single") {
      gameModeLabel.textContent = "单人生存 · 大逃杀";
      duelStrip.hidden = true;
      btnPauseGame.hidden = false;
      btnPauseGame.textContent = "Ⅱ 暂停";
      onlineTip.hidden = true;
      hudAuxLabel.textContent = "剩蛇";
      controlTip.textContent = "吃豆变长，别撞上其它蛇和红圈。";
    } else {
      gameModeLabel.textContent = app.role === "host" ? "双人联机 · 你是房主" : "双人联机 · 你是挑战者";
      duelStrip.hidden = false;
      btnPauseGame.hidden = true;
      onlineTip.hidden = false;
      hudAuxLabel.textContent = "安全圈";
      onlineTip.textContent = "联机同步中 · 请保持页面在前台";
    }
  }

  function startSingle(opts = {}) {
    cleanupOnline();
    app.mode = "single";
    app.role = null;
    app.paused = false;
    app.endShown = false;
    app.fx = [];
    app.netView = null;
    app.lastInputSent = 0;
    app.game = new Game({ mode: "single", countdown: opts.countdown ?? 2.4, skin: app.skin });
    resetJoystick();
    setupChrome("single");
    hideOverlay();
    showScreen("game");
  }

  function startHostRound(round) {
    app.mode = "online";
    app.role = "host";
    app.paused = false;
    app.endShown = false;
    app.fx = [];
    app.game = new Game({
      mode: "online", round, countdown: 3, skin: app.skin, guestSkin: app.guestSkin,
    });
    resetJoystick();
    setupChrome("online");
    hideOverlay();
    showScreen("game");
  }

  function showSingleResult() {
    const g = app.game;
    const p = g.snakes[0];
    const won = p.alive;
    const rank = p.rank || (won ? 1 : g.snakes.length);
    const sec = Math.floor(g.t);
    const rec = saveBest(p.score, sec);
    let desc;
    if (won) desc = "四条野蛇全部出局。你活到了最后！";
    else if (p.cause === "zone") desc = "安全圈缩到了你脚下…下次记得往圈心靠。";
    else if (p.cause === "head") desc = "蛇头正面对撞。绕半圈，再来一局？";
    else desc = "撞上了别的蛇。贴着尾巴走，或者早点绕开。";
    if (rec.newScore) desc += " 新纪录！";
    const actions = [
      { label: "再来一局", className: "btn-primary", onClick: () => startSingle() },
      { label: "回首页", onClick: () => exitToMenu() },
    ];
    showOverlay({
      eyebrow: won ? "SURVIVOR · WINNER" : "SURVIVAL OVER",
      title: won ? "吃鸡了！" : "被淘汰了",
      desc,
      stats: [["得分", p.score], ["存活", sec + "s"], ["排名", rank + "/" + g.snakes.length], ["吃豆", p.eaten]],
      actions,
    });
  }

  function exitToMenu() {
    cleanupOnline();
    app.game = null; app.netView = null; app.mode = null; app.role = null; app.paused = false;
    app.fx = [];
    hideOverlay();
    showScreen("menu");
    updateBestUI();
  }

  function showScreen(name) {
    menuScreen.hidden = name !== "menu";
    lobbyScreen.hidden = name !== "lobby";
    gameScreen.hidden = name !== "game";
    app.screen = name;
    if (name !== "game") countdownBig.hidden = true;
    try { window.scrollTo(0, 0); } catch (_) {}
  }

  /* ---------- online duel (public MQTT relay) ---------- */
  function validRoom(s) { return /^[A-Z2-9]{4}$/.test(s); }
  function makeRoomCode() {
    let out = "";
    for (let i = 0; i < 4; i++) out += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
    return out;
  }
  function inviteLink(code) {
    const u = new URL(location.href);
    u.search = "?room=" + code;
    u.hash = "";
    return u.href;
  }
  function copyText(txt, okMsg) {
    const done = () => toast(okMsg || "已复制");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done).catch(() => fallbackCopy(txt, done));
    } else fallbackCopy(txt, done);
  }
  function fallbackCopy(txt, done) {
    const ta = document.createElement("textarea");
    ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.focus(); ta.select();
    try { document.execCommand("copy"); done(); } catch (_) { prompt("复制这个链接：", txt); }
    ta.remove();
  }

  function setLobbyStatus(msg, ok = false) {
    lobbyStatus.textContent = msg || "";
    lobbyStatus.classList.toggle("is-ok", !!ok);
  }
  function setLobbyTab(tab) {
    const create = tab === "create";
    $("#tabCreate").classList.toggle("is-active", create);
    $("#tabJoin").classList.toggle("is-active", !create);
    lobbyCreatePanel.hidden = !create;
    lobbyJoinPanel.hidden = create;
    lobbyWaitingPanel.hidden = true;
    setLobbyStatus("");
    if (tab === "join") setTimeout(() => { try { roomCodeInput.focus(); } catch (_) {} }, 80);
  }
  function showLobby(tab = "create") {
    hideOverlay();
    setLobbyTab(tab);
    showScreen("lobby");
  }
  function showWaitingHost(code) {
    lobbyCreatePanel.hidden = true;
    lobbyJoinPanel.hidden = true;
    lobbyWaitingPanel.hidden = false;
    lobbyMakeActions.style.display = "flex";
    lobbyWaitEyebrow.textContent = "ROOM CREATED";
    roomCodeBig.textContent = code;
    lobbyWaitStatus.innerHTML = '<span class="pulse-dot"></span>正在连接房间……';
    lobbyWaitNote.textContent = "把链接发给好友；他打开后点“双人联机 → 输入房间码”就能进来。";
    setLobbyStatus("");
  }
  function showWaitingGuest(code) {
    lobbyCreatePanel.hidden = true;
    lobbyJoinPanel.hidden = true;
    lobbyWaitingPanel.hidden = false;
    lobbyMakeActions.style.display = "none";
    lobbyWaitEyebrow.textContent = "JOINING ROOM";
    roomCodeBig.textContent = code;
    lobbyWaitStatus.innerHTML = '<span class="pulse-dot"></span>正在敲门，寻找房主……';
    lobbyWaitNote.textContent = "请确认朋友已经生成房间并保持页面在前台。找到房主后会自动开始。";
    setLobbyStatus("");
  }
  function setWaitingText(text) {
    lobbyWaitStatus.innerHTML = '<span class="pulse-dot"></span>' + text;
  }

  function cleanupOnline(graceful = false) {
    const o = app.online;
    if (!o) return;
    clearInterval(o.timer);
    if (o.timeout) clearTimeout(o.timeout);
    if (o.client) {
      try {
        o.client.end(!graceful);
        if (graceful) setTimeout(() => { try { o.client.end(true); } catch (_) {} }, 900);
      } catch (_) {}
    }
    app.online = null;
  }
  function leaveRoom(announce = false) {
    const o = app.online;
    if (o && announce && o.client && o.client.connected) {
      try { o.client.publish(o.role === "host" ? o.hostTopic : o.guestTopic, JSON.stringify({ t: "bye" }), { qos: 0 }); } catch (_) {}
      // Keep the socket alive briefly so the "bye" packet actually reaches the broker.
      clearInterval(o.timer);
      if (o.timeout) clearTimeout(o.timeout);
      app.online = null;
      const closingClient = o.client;
      setTimeout(() => { try { closingClient.end(true); } catch (_) {} }, 1200);
    } else {
      cleanupOnline();
    }
    app.game = null; app.netView = null; app.mode = null; app.role = null; app.paused = false;
    app.endShown = false; app.fx = [];
    hideOverlay(); showLobby("create"); updateBestUI();
  }
  function handlePeerGone(msg) {
    if (!app.online) return;
    cleanupOnline();
    app.game = null; app.netView = null; app.mode = null; app.role = null; app.endShown = false;
    hideOverlay(); showScreen("menu");
    toast(msg || "对方已离开房间", 3400);
  }
  function publishNet(o, topic, obj) {
    if (o.client && o.client.connected) {
      try { o.client.publish(topic, JSON.stringify(obj), { qos: 0, retain: false }); } catch (_) {}
    }
  }

  function packTrail(trail, max = 30) {
    if (trail.length <= max) return trail.map(p => [Math.round(p.x), Math.round(p.y)]);
    const out = [];
    for (let i = 0; i < max; i++) {
      const p = trail[Math.round(i * (trail.length - 1) / (max - 1))];
      out.push([Math.round(p.x), Math.round(p.y)]);
    }
    return out;
  }
  function makeState(g) {
    return {
      t: "state", v: 1, seq: ++hostSeq, round: g.round, phase: g.phase,
      cd: +g.countdown.toFixed(2), time: +g.t.toFixed(1), r: Math.round(g.arenaR),
      winner: g.winnerId,
      s: g.snakes.map(s => ({
        id: s.id, x: +s.x.toFixed(1), y: +s.y.toFixed(1), a: +s.angle.toFixed(2),
        sc: s.score, bl: +s.bodyLen.toFixed(0), al: s.alive ? 1 : 0,
        sk: s.skin, tr: packTrail(s.trail, 30),
      })),
      f: g.foods.map(f => [Math.round(f.x), Math.round(f.y), f.type]),
    };
  }
  function viewFromState(m) {
    return {
      phase: m.phase, countdown: m.cd, t: m.time, arenaR: m.r, round: m.round,
      winnerId: m.winner,
      snakes: m.s.map(s => ({
        id: s.id, x: s.x, y: s.y, angle: s.a, score: s.sc, bodyLen: s.bl,
        alive: s.al === 1, skin: s.sk, trail: s.tr.map(p => ({ x: p[0], y: p[1] })),
      })),
      foods: m.f.map(f => ({ x: f[0], y: f[1], type: f[2] })),
    };
  }

  function wireMqtt(role, code) {
    if (!window.mqtt) { setLobbyStatus("MQTT 脚本未加载，请刷新重试。"); return; }
    const base = "snakearena/v1/" + code;
    const o = {
      role, code, base, hostTopic: base + "/host", guestTopic: base + "/guest",
      client: null, timer: 0, waiting: role === "host", subscribed: false,
      sawState: false, lastSeq: -1, lastStateAt: 0, inGame: false, shownOverRound: -1,
      timeout: 0, connecting: true, lostShown: false,
    };
    app.online = o;
    let client;
    try {
      client = mqtt.connect(BROKER, {
        clientId: "snake_" + role + "_" + Math.random().toString(36).slice(2, 10),
        clean: true, reconnectPeriod: 0, connectTimeout: 12000, keepalive: 30,
      });
    } catch (err) {
      setLobbyStatus("无法连接联机中继，请刷新后重试。");
      return;
    }
    o.client = client;
    client.on("connect", () => {
      if (app.online !== o) return;
      o.connecting = false;
      o.subscribed = true;
      const subTopic = role === "host" ? o.guestTopic : o.hostTopic;
      client.subscribe(subTopic, { qos: 0 }, (err) => {
        if (app.online !== o) return;
        if (err) { setLobbyStatus("订阅房间失败，请重试。"); return; }
        if (role === "host") {
          o.waiting = true;
          setWaitingText("等待对手加入…");
          lobbyWaitNote.textContent = "把链接发给好友；他打开后点“双人联机 → 输入房间码”就能进来。";
        } else {
          setWaitingText("正在敲门，寻找房主……");
          publishNet(o, o.guestTopic, { t: "join", v: 1, skin: app.skin });
        }
        startNetTimer(o);
      });
    });
    client.on("message", (topic, payload) => {
      if (app.online !== o) return;
      let m;
      try { m = JSON.parse(payload.toString()); } catch (_) { return; }
      if (role === "host") {
        if (topic !== o.guestTopic) return;
        o.lastGuestAt = Date.now();
        if (m.t === "join") {
          if (!o.waiting || app.game) return;
          o.waiting = false;
          let guestSkin = Number.isInteger(m.skin) && m.skin >= 0 && m.skin < SKINS.length ? m.skin : 1;
          // Keep the two snakes visually distinct even if both phones picked the same favorite.
          if (guestSkin === app.skin) guestSkin = (guestSkin + 1) % SKINS.length;
          app.guestSkin = guestSkin;
          sfx("go");
          startHostRound(1);
          toast("对手已加入，开战！", 1800);
        } else if (m.t === "input") {
          if (app.game && Number.isFinite(m.a)) {
            const gs = app.game.snakes[1];
            if (gs) gs.targetAngle = m.a;
          }
        } else if (m.t === "rematch") {
          if (app.game && app.game.phase === "over") startHostRound(app.game.round + 1);
        } else if (m.t === "bye" || m.t === "leave") {
          handlePeerGone("对手已离开，房间已关闭。");
        }
      } else {
        if (topic !== o.hostTopic) return;
        if (m.t === "lobby") {
          if (!o.sawState) setWaitingText("找到房主了，正在加入房间……");
        } else if (m.t === "state") {
          onGuestState(o, m);
        } else if (m.t === "bye" || m.t === "leave") {
          handlePeerGone("房主已离开，房间已关闭。");
        }
      }
    });
    client.on("error", () => {
      if (app.online !== o) return;
      setLobbyStatus("联机中继连接失败，请检查网络后重试。");
    });
    client.on("close", () => {
      if (app.online !== o) return;
      if (o.inGame) handlePeerGone("联机连接已断开。");
      else if (!o.connecting) setLobbyStatus("连接已断开，请返回重试。");
    });
  }

  function startNetTimer(o) {
    clearInterval(o.timer);
    o.timer = setInterval(() => {
      if (app.online !== o || !o.client || !o.client.connected) return;
      if (o.role === "host") {
        if (o.waiting) publishNet(o, o.hostTopic, { t: "lobby", v: 1, skin: app.skin });
        else if (app.game) {
          publishNet(o, o.hostTopic, makeState(app.game));
          if (o.lastGuestAt && Date.now() - o.lastGuestAt > 10000 && !o.lostShown) {
            o.lostShown = true;
            handlePeerGone("对手连接中断，房间已关闭。");
          }
        }
      } else {
        if (!o.sawState) publishNet(o, o.guestTopic, { t: "join", v: 1, skin: app.skin });
        if (app.mode === "online" && app.screen === "game") {
          publishNet(o, o.guestTopic, { t: "input", v: 1, a: app.guestAngle });
        }
        if (o.sawState && Date.now() - o.lastStateAt > 9000 && !o.lostShown) {
          o.lostShown = true;
          handlePeerGone("连接中断，房主可能已离开。");
        }
      }
    }, 60);
    if (o.role === "guest") {
      o.timeout = setTimeout(() => {
        if (app.online !== o || o.sawState) return;
        setLobbyStatus("暂时没找到这个房间。确认房间码，或让朋友先点“开一间房”。");
      }, 8000);
    }
  }

  function onGuestState(o, m) {
    if (!m || m.t !== "state" || !Array.isArray(m.s)) return;
    if (Number.isFinite(m.seq) && m.seq <= o.lastSeq) return;
    if (o.lastRoundSeen !== m.round) {
      // A fresh round must not inherit last round's held steering angle.
      o.lastRoundSeen = m.round;
      app.guestAngle = Math.PI / 2;
      resetJoystick();
    }
    o.lastSeq = m.seq;
    o.lastStateAt = Date.now();
    o.sawState = true;
    if (o.timeout) { clearTimeout(o.timeout); o.timeout = 0; }
    const view = viewFromState(m);
    app.netView = view;
    app.mode = "online";
    app.role = "guest";
    if (!o.inGame) {
      o.inGame = true;
      setupChrome("online");
      resetJoystick();
      showScreen("game");
      hideOverlay();
    }
    if (view.phase === "over") {
      if (o.shownOverRound !== view.round) {
        o.shownOverRound = view.round;
        showOnlineResult(view);
      }
    } else {
      o.shownOverRound = -1;
      if (!gameOverlay.hidden) hideOverlay();
    }
  }

  function showOnlineResult(view) {
    const role = app.role;
    const myId = role === "guest" ? 1 : 0;
    const me = view.snakes.find(s => s.id === myId);
    const them = view.snakes.find(s => s.id !== myId);
    const win = view.winnerId === myId;
    const draw = view.winnerId === null || view.winnerId === undefined;
    let title = draw ? "同归于尽 · 平局" : win ? "你赢了！" : "对手赢了";
    let desc = draw ? "两颗蛇头撞在了一起。再来一局分个高下？" : win ? "最后一条活着的蛇，是你。" : "就差一点。下一局绕到它侧面去。";
    const actions = [];
    if (role === "host") {
      actions.push({ label: "再来一局", className: "btn-primary", onClick: () => startHostRound((app.game?.round || 1) + 1) });
    } else {
      actions.push({ label: "请求再来一局", className: "btn-primary", onClick: () => {
        const o = app.online;
        if (o) publishNet(o, o.guestTopic, { t: "rematch", v: 1 });
        toast("已请求房主再来一局", 1800);
      } });
    }
    actions.push({ label: "离开房间", onClick: () => leaveRoom(true) });
    showOverlay({
      eyebrow: "ONLINE DUEL · ROUND " + (view.round || 1),
      title, desc,
      stats: [["你的得分", me ? me.score : 0], ["对手得分", them ? them.score : 0], ["本局用时", Math.floor(view.t || 0) + "s"]],
      actions,
    });
  }

  function createRoom() {
    cleanupOnline();
    const code = makeRoomCode();
    app.mode = "online"; app.role = "host";
    app.game = null; app.netView = null;
    showWaitingHost(code);
    wireMqtt("host", code);
  }
  function joinRoom(codeRaw) {
    const code = String(codeRaw || "").trim().toUpperCase();
    if (!validRoom(code)) { setLobbyStatus("请输入 4 位房间码（字母或数字）。"); return; }
    cleanupOnline();
    app.mode = "online"; app.role = "guest";
    app.game = null; app.netView = null;
    app.guestAngle = Math.PI / 2;
    showWaitingGuest(code);
    wireMqtt("guest", code);
  }

  function sendRematch() {
    const o = app.online;
    if (o && o.role === "guest") publishNet(o, o.guestTopic, { t: "rematch", v: 1 });
  }

  /* ---------- input ---------- */
  function setControlAngle(angle) {
    if (app.screen !== "game" || !app.mode) return;
    if (app.paused) return;
    if (app.mode === "single" && app.game) {
      app.game.snakes[0].targetAngle = angle;
    } else if (app.role === "host" && app.game) {
      app.game.snakes[0].targetAngle = angle;
    } else if (app.role === "guest") {
      app.guestAngle = angle;
    }
  }

  let joyPid = null;
  function joyUpdate(e) {
    const r = joystick.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const max = r.width * 0.33;
    const m = Math.hypot(dx, dy);
    if (m > max) { dx *= max / m; dy *= max / m; }
    joyKnob.style.transform = "translate(calc(-50% + " + dx.toFixed(1) + "px), calc(-50% + " + dy.toFixed(1) + "px))";
    if (m / max > 0.17) setControlAngle(Math.atan2(dy, dx));
  }
  function resetJoystick() {
    joyPid = null;
    joyKnob.style.transform = "translate(-50%, -50%)";
    dragPid = null;
    keys.clear();
  }
  joystick.addEventListener("pointerdown", (e) => {
    if (app.screen !== "game") return;
    joyPid = e.pointerId;
    try { joystick.setPointerCapture(e.pointerId); } catch (_) {}
    joyUpdate(e); e.preventDefault();
  });
  joystick.addEventListener("pointermove", (e) => {
    if (e.pointerId !== joyPid) return;
    joyUpdate(e); e.preventDefault();
  });
  const joyEnd = (e) => {
    if (e.pointerId !== joyPid) return;
    joyPid = null;
    joyKnob.style.transform = "translate(-50%, -50%)";
  };
  joystick.addEventListener("pointerup", joyEnd);
  joystick.addEventListener("pointercancel", joyEnd);
  joystick.addEventListener("lostpointercapture", joyEnd);

  let dragPid = null, dragX = 0, dragY = 0;
  canvas.addEventListener("pointerdown", (e) => {
    if (app.screen !== "game" || app.paused) return;
    dragPid = e.pointerId; dragX = e.clientX; dragY = e.clientY;
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    e.preventDefault();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerId !== dragPid) return;
    const dx = e.clientX - dragX, dy = e.clientY - dragY;
    if (Math.hypot(dx, dy) > 11) {
      setControlAngle(Math.atan2(dy, dx));
      dragX = e.clientX; dragY = e.clientY;
    }
    e.preventDefault();
  });
  const dragEnd = (e) => { if (e.pointerId === dragPid) dragPid = null; };
  canvas.addEventListener("pointerup", dragEnd);
  canvas.addEventListener("pointercancel", dragEnd);

  const keys = new Set();
  function keyAngle() {
    let x = 0, y = 0;
    for (const code of keys) {
      const d = KEY_DIRS[code];
      if (d) { x += d[0]; y += d[1]; }
    }
    if (x || y) setControlAngle(Math.atan2(y, x));
  }

  window.addEventListener("keydown", (e) => {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName || "")) return;
    if (e.code === "KeyP" && app.screen === "game") { e.preventDefault(); togglePause(); return; }
    if (app.screen !== "game") return;
    if (KEY_DIRS[e.code]) {
      e.preventDefault();
      if (!keys.has(e.code)) { keys.add(e.code); keyAngle(); }
    }
  });
  window.addEventListener("keyup", (e) => {
    if (keys.delete(e.code)) keyAngle();
  });
  window.addEventListener("blur", () => {
    keys.clear(); joyPid = null; dragPid = null;
    joyKnob.style.transform = "translate(-50%, -50%)";
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && app.mode === "single" && app.screen === "game" && !app.paused && app.game && app.game.phase === "playing") {
      togglePause(true);
    }
  });

  /* ---------- main loop ---------- */
  function isPausedForLoop() {
    if (app.mode === "single") return app.paused;
    return false;
  }
  function syncHud(view) {
    if (!view) return;
    const me = view.snakes.find(s => s.id === youId()) || view.snakes[0];
    if (!me) return;
    hudScore.textContent = String(me.score ?? 0);
    hudLen.textContent = String(lengthOf(me));
    hudTime.textContent = Math.floor(view.t || 0) + "s";
    if (app.mode === "single") {
      hudAux.textContent = String(view.snakes.filter(s => s.alive).length) + "条";
    } else {
      hudAux.textContent = Math.round((view.arenaR || R0) / R0 * 100) + "%";
      const them = view.snakes.find(s => s.id !== youId());
      hudDuelMe.textContent = String(me.score ?? 0);
      hudDuelThem.textContent = String(them ? them.score : 0);
    }
    if (app.mode === "single") {
      const left = Math.ceil(Math.max(0, ZONE_START - (view.t || 0)));
      controlTip.textContent = left > 0 ? "吃豆变长 · 安全圈 " + left + " 秒后收缩" : "安全圈正在收缩 · 别出红圈";
    }
    if (view.phase === "countdown") {
      countdownBig.hidden = false;
      countdownBig.textContent = String(Math.max(1, Math.ceil(view.countdown || 0)));
    } else {
      countdownBig.hidden = true;
    }
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - app.lastFrame) / 1000 || 0);
    app.lastFrame = now;
    if (app.screen === "game") {
      if (app.mode === "single" && app.game) {
        if (!app.paused) {
          app.game.update(dt);
          drainGameEvents(app.game);
          updateFx(dt);
          if (app.game.phase === "over" && !app.endShown) {
            app.endShown = true;
            showSingleResult();
          }
        }
        drawGame(app.game, now / 1000);
        syncHud(app.game);
      } else if (app.mode === "online" && app.role === "host" && app.game) {
        app.game.update(dt);
        drainGameEvents(app.game);
        updateFx(dt);
        if (app.game.phase === "over" && !app.endShown) {
          app.endShown = true;
          showOnlineResult(app.game);
        }
        drawGame(app.game, now / 1000);
        syncHud(app.game);
      } else if (app.mode === "online" && app.role === "guest" && app.netView) {
        updateFx(dt);
        drawGame(app.netView, now / 1000);
        syncHud(app.netView);
      }
    } else if (app.screen === "menu") {
      // Menu is pure CSS; no continuous canvas work.
    }
    requestAnimationFrame(frame);
  }

  /* ---------- event wiring ---------- */
  function bindEvents() {
    $("#btnSingle").addEventListener("click", () => { sfx("click"); startSingle(); });
    $("#btnOnline").addEventListener("click", () => { sfx("click"); showLobby("create"); });
    $("#btnRulesTop").addEventListener("click", () => openRules());
    $("#btnRulesBottom").addEventListener("click", () => openRules());
    $("#btnRulesClose").addEventListener("click", closeRules);
    $("#btnRulesOk").addEventListener("click", closeRules);
    rulesModal.addEventListener("click", (e) => { if (e.target === rulesModal) closeRules(); });
    soundBtn.addEventListener("click", () => {
      soundOn = !soundOn; safeStore.set(SOUND_KEY, soundOn); updateSoundButton(); if (soundOn) sfx("click");
    });

    $("#btnPauseGame").addEventListener("click", () => togglePause());
    $("#btnExitGame").addEventListener("click", () => {
      if (app.mode === "single") exitToMenu(); else leaveRoom(true);
    });
    $("#btnLobbyBack").addEventListener("click", () => { if (app.online) leaveRoom(true); else { cleanupOnline(); showScreen("menu"); } });
    $("#tabCreate").addEventListener("click", () => setLobbyTab("create"));
    $("#tabJoin").addEventListener("click", () => setLobbyTab("join"));
    $("#btnCreateRoom").addEventListener("click", () => { sfx("click"); createRoom(); });
    $("#btnJoinRoom").addEventListener("click", () => { sfx("click"); joinRoom(roomCodeInput.value); });
    roomCodeInput.addEventListener("input", () => {
      roomCodeInput.value = roomCodeInput.value.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, MAX_ROOM_INPUT);
    });
    roomCodeInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); joinRoom(roomCodeInput.value); } });
    $("#btnCopyInvite").addEventListener("click", () => { if (app.online) copyText(inviteLink(app.online.code), "邀请链接已复制"); });
    $("#btnCopyCode").addEventListener("click", () => { if (app.online) copyText(app.online.code, "房间码已复制"); });
    $("#btnCancelWait").addEventListener("click", () => leaveRoom(true));
    window.addEventListener("resize", () => { app.canvasCssW = 0; });
    window.addEventListener("pagehide", () => {
      if (app.online && app.online.client) {
        try { app.online.client.publish(app.online.role === "host" ? app.online.hostTopic : app.online.guestTopic, JSON.stringify({ t: "bye" }), { qos: 0 }); } catch (_) {}
      }
    });
  }

  function openRules() { rulesModal.hidden = false; }
  function closeRules() { rulesModal.hidden = true; }
  function updateSoundButton() {
    soundBtn.textContent = soundOn ? "♪" : "×";
    soundBtn.title = soundOn ? "音效：开" : "音效：关";
    soundBtn.setAttribute("aria-label", soundOn ? "关闭音效" : "开启音效");
  }

  function openRoomFromUrl() {
    const code = (new URLSearchParams(location.search).get("room") || "").toUpperCase();
    if (!validRoom(code)) return;
    showLobby("join");
    roomCodeInput.value = code;
    setLobbyStatus("已从邀请链接带入房间码，点“用房间码加入”。", true);
  }

  /* ---------- boot ---------- */
  buildSkinPicker();
  updateBestUI();
  updateSoundButton();
  bindEvents();
  openRoomFromUrl();
  requestAnimationFrame(frame);

  // Small read-only hooks used by the automated smoke tests; not required for play.
  window.__SNAKE_ARENA__ = {
    snapshot() {
      const v = app.game || app.netView;
      return {
        screen: app.screen, mode: app.mode, role: app.role,
        code: app.online ? app.online.code : null,
        connected: !!(app.online && app.online.client && app.online.client.connected),
        sawState: !!(app.online && app.online.sawState),
        phase: v ? v.phase : null,
        round: v ? v.round : null,
        winner: v ? (v.winnerId ?? null) : null,
        t: v ? v.t : 0,
        overlayOpen: !gameOverlay.hidden,
        snakes: v ? v.snakes.map(s => ({ id: s.id, score: s.score, alive: s.alive !== false, x: Math.round(s.x), y: Math.round(s.y), angle: +(+s.angle).toFixed(2) })) : [],
      };
    },
    startSingle, leaveRoom, startHostRound, sendRematch, joinRoom, createRoom,
    app,
  };
})();
