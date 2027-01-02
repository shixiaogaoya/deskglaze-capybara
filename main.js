// 卡皮巴拉 v1.5（API 12）。带橘子动作图切分为 2048px 内 6×7/4×2 高清子图集（capy0a–e），无橘子动作图切分为 8×9/8×4 子图集（capy2a–c），动作编号均为 0–174。
// 位置一律指脚底正中间；坐标是所在屏幕的逻辑像素，左上角是 0,0。
const L = (zh, en) => (String(desk.lang || '').startsWith('zh') ? zh : en);
const any = v => v[Math.floor(Math.random() * v.length)];
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = t => t * t * (3 - 2 * t);
const grabbed = item => !!item.grab;
const time = () => Date.now() / 1000;
const n1 = v => (+v).toFixed(1);
const safeText = s => String(s).replace(/;/g, '；').replace(/[\r\n\t]+/g, ' ');

// ---------- 动作图：统一按 168×146 逻辑尺寸绘制，脚底在 140，身子连橘子宽 122、高 118 ----------
const CELL = { w: 168, h: 146, foot: 140, bw: 122, bh: 118 };
const CAPY_ORANGE_SHEETS = [
  ['capy0a.png', 6, 7],
  ['capy0b.png', 6, 7],
  ['capy0c.png', 6, 7],
  ['capy0d.png', 6, 7],
  ['capy0e.png', 4, 2],
];
const CAPY_BARE_SHEETS = [
  ['capy2a.png', 8, 9],
  ['capy2b.png', 8, 9],
  ['capy2c.png', 8, 4],
];
/** 第 n 格画在 x,y，宽 w 高 h；宽是负数就左右翻过来；可选 deg 为顺时针旋转角度 */
const frame = (x, y, w, h, n, deg = 0, bare = false) => {
  const idx = clamp(n | 0, 0, 174);
  const [file, cols, rows] = bare ? CAPY_BARE_SHEETS[(idx / 72) | 0] : CAPY_ORANGE_SHEETS[(idx / 42) | 0];
  const cell = bare ? idx % 72 : idx % 42;
  return `sprite ${n1(x)} ${n1(y)} ${(+w).toFixed(2)} ${(+h).toFixed(2)} ${cols} ${rows} ${cell} ${file}${deg ? ` ${deg}` : ''}`;
};
/** 动作：[从第几格起, 几格, 一秒几格, 只放一遍] */
const ACTS = {
  idle: [0, 24, 9], walk: [24, 16, 0], run: [40, 10, 0], turn: [50, 8, 26, 1], front: [58, 12, 8], sit: [70, 16, 6], sleep: [86, 16, 6],
  lie: [102, 6, 12, 1], crouch: [108, 1, 1, 1], land: [112, 2, 11, 1], sitting: [114, 5, 16, 1], glad: [119, 14, 12], held: [133, 12, 13], cling: [133, 4, 4], eat: [145, 12, 9], look: [157, 9, 0], shake: [166, 9, 13, 1],
};
/** 走一轮、跑一轮迈出多远（动作图上的像素）：步子跟着路程走，脚不打滑 */
const STRIDE = { walk: 27, run: 72 };

// 无橘子动作图的脑门落点 [脚底以上高度, 朝前偏移]。骑手的爪子在原图中比中心靠后 6 像素。
const STANDING = [84.5, 7.2];
const SEATS = {
  sit: [88.5, 4], idle: STANDING, walk: STANDING, run: STANDING, turn: STANDING,
  look: STANDING, shake: STANDING, glad: [86.5, 5], eat: [80.5, 10],
  sleep: [74.5, 8], lie: [79, 8], front: [84, 0], sitting: [86, 5], held: [94, 0], cling: [94, 0],
};
const lastLineIdx = new Map();
function pickLine(key, list) {
  if (!list.length) return '';
  if (list.length === 1) return list[0];
  let idx = Math.floor(Math.random() * list.length);
  if (idx === lastLineIdx.get(key)) idx = (idx + 1) % list.length;
  lastLineIdx.set(key, idx);
  return list[idx];
}
const flatSurface = at => at === 'floor' || at === 'dock' || at === 'win';
const stackSurface = at => flatSurface(at) || at === 'bar' || at === 'wall';
const isBarHangRoot = root => !!root && ((root.at === 'bar' && !space?.bar?.low)
  || (root.mode === 'held' && !!root.grab?.carryTower && root.grab.carryZone === 'bar' && !space?.bar?.low));
const isWallRoot = root => !!root && (root.at === 'wall'
  || (root.mode === 'held' && !!root.grab?.carryTower && root.grab.carryZone === 'wall'));
const hangScale = p => clamp(p.fullK * 0.68, 0.34, 0.72);

function stackSeat(host, rider, seat = {}) {
  const root = host.stackRoot();
  if (isWallRoot(root)) {
    const dir = root.wallDir || host.wallDir || -1;
    const [seatH, hostDx] = SEATS[host.act] ?? SEATS.sitting;
    const rk = rider.mode === 'stack' ? rider.k : rider.fullK;
    seat.x = host.x - dir * seatH * host.k;
    seat.y = host.y - hostDx * host.k - 6 * rk;
    return seat;
  }
  if (isBarHangRoot(root)) {
    const rk = rider.mode === 'stack' ? rider.k : hangScale(rider);
    seat.x = host.x;
    seat.y = host.y + (host === root ? 92 : 88) * rk;
    return seat;
  }
  const [seatH, hostDx] = SEATS[host.act] ?? SEATS.sitting;
  seat.x = host.x + host.face * hostDx * host.k + rider.face * 6 * rider.k;
  seat.y = host.y - seatH * host.k;
  return seat;
}
// 以落稳后的坐姿预留整段高度，塔尖还要留出皇冠的位置。
function fitsTowerAt(order, seatY, zone = 'floor') {
  if (zone === 'wall') {
    let span = 0;
    for (let i = 0; i < order.length; i++) span += (i < order.length - 1 ? SEATS.sit[0] : CELL.bh + order[i].extraOranges * 20) * order[i].fullK;
    const maxHalf = Math.max(...order.map(p => (CELL.bw * p.fullK) / 2));
    return span <= space.w * 0.82 && seatY >= barBottom(space) + maxHalf + 8 && seatY <= floorY(space) - maxHalf - 8;
  }
  if (zone === 'bar' && !space?.bar?.low) {
    let botY = seatY;
    for (let i = 1; i < order.length; i++) botY += (i === 1 ? 92 : 88) * hangScale(order[i]);
    return botY + 12 <= floorY(space) - 24;
  }
  for (let i = 0; i < order.length - 1; i++) seatY -= SEATS.sit[0] * order[i].fullK;
  const top = order[order.length - 1];
  return seatY - (CELL.bh + top.extraOranges * 20) * top.fullK >= (zone === 'bar' ? 4 : barBottom(space) + 8);
}

/** 计算罗汉塔的物理不稳定度：层数越多 + 上大下小头重脚轻越明显，抖动越强且更容易从薄弱层散架 */
function towerMetrics(root) {
  if (!root) return { n: 0, countScore: 0, topHeavyScore: 0, instability: 0, buckleHost: null };
  const tower = root.tower(), n = tower.length;
  if (n < 2) return { n, countScore: 0, topHeavyScore: 0, instability: 0, buckleHost: null };
  const countScore = n === 2 ? 0 : n === 3 ? 0.24 : n === 4 ? 0.52 : 0.88;
  let topHeavyScore = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (tower[j].fullK > tower[i].fullK * 1.03) {
        topHeavyScore += ((tower[j].fullK - tower[i].fullK) / tower[i].fullK) * (0.95 + 0.34 * (j - i));
      }
    }
  }
  let buckleHost = root, bestOver = -1;
  for (let i = 0; i < n - 1; i++) {
    let loadAbove = 0;
    for (let j = i + 1; j < n; j++) loadAbove += tower[j].fullK;
    const inverted = tower[i + 1].fullK > tower[i].fullK * 1.03;
    const ratio = (loadAbove / Math.max(0.24, tower[i].fullK)) + (inverted ? 1.5 : 0);
    if (ratio > bestOver) { bestOver = ratio; buckleHost = tower[i]; }
  }
  return { n, countScore, topHeavyScore, instability: countScore + topHeavyScore, buckleHost };
}

function scheduleTowerCollapse(root) {
  if (!root || root.stackHost) return;
  const tower = root.tower(), n = tower.length;
  if (n < 2 || !playfulPhysics() || isBarHangRoot(root) || root.at === 'bar') {
    root.collapseAt = 0;
    root.collapseWarned = false;
    root.collapseDir = 0;
    return;
  }
  const { topHeavyScore, instability } = towerMetrics(root);
  const allManual = tower.slice(1).every(p => p.manualStack);
  const unstable = allManual
    ? (n >= 5 || (n >= 3 && topHeavyScore >= 0.55) || (n === 2 && topHeavyScore >= 0.55 && phys() !== PHYS.soft))
    : (instability >= 0.46);
  if (!unstable) {
    root.collapseAt = 0;
    root.collapseWarned = false;
    root.collapseDir = 0;
    return;
  }
  const delay = clamp(rand(7.0, 12.2) / clamp(0.65 + instability * 0.55, 0.7, 2.2), 4.5, 13.5);
  const nextAt = now + delay;
  root.collapseAt = root.collapseAt > now ? Math.min(root.collapseAt, nextAt) : nextAt;
  if (!root.collapseDir) root.collapseDir = any([-1, 1]);
  if (root.collapseAt > now + 1.6) root.collapseWarned = false;
  root.next = 0;
}

function collapseTower(root) {
  if (!root || !root.stackRider) return;
  const { buckleHost, topHeavyScore } = towerMetrics(root);
  const leanDir = root.collapseDir || Math.sign(root.lastSway || 0) || root.face || 1;
  root.collapseAt = 0;
  root.collapseWarned = false;
  root.collapseDir = 0;
  root.towerFall = false;
  const pivot = buckleHost && buckleHost.stackRider ? buckleHost : root;
  const above = pivot.tower().slice(1);
  if (!above.length) return;
  pivot.stackRider = null;
  pivot.shakeOffHat();
  for (let k = 0; k < above.length; k++) {
    const p = above[k];
    p.stackHost = null;
    p.stackRider = null;
    p.manualStack = false;
    p.stackStayUntil = 0;
    p.lastHitBy = now;
    const dir = k === above.length - 1 ? leanDir : (k % 2 === 0 ? leanDir : -leanDir * 0.65);
    const vx = dir * (175 + (k + 1) * 82);
    const vy = -155 - (k + 1) * 58;
    if (root.at !== 'bar') p.popHeadOrange(vx);
    p.tumble(vx, vy);
    p.disbanding = true;
    if (playfulPhysics()) p.spinV = Math.sign(dir || 1) * (310 + (k + 1) * 72);
  }
  pivot.squash(1.30, 0.70);
  pivot.next = 0;
  spawnFx('dizzy', pivot.x, pivot.y - pivot.headH - 6);
  spawnFx('slam', pivot.x, pivot.y, { hard: false });
  if (pivot === root && root.mode === 'rest') {
    root.play(['lie', 1.1], ['lie', undefined, true], ['shake'], ['idle', 1.2]);
  }
  above[above.length - 1]?.say(topHeavyScore >= 0.28 ? L('头重脚轻——塌啦！！', 'Top-heavy—TIMBER!!') : L('救命～高塔散架咯！', 'Whoa—tower collapsed!'), 1.6, 'oops');
}

// 两套贴图的差分中心 [相对中线的横移, 离脚底高度]，让皇冠跟随原图中橘子的起伏。
const FRUIT_CENTERS = [
  8,100, 8,100, 8,100, 8,100, 8,100, 8,100, 8,100, 6,100, 6,100, 6,100, 6,100, 6,100,
  6,99, 6,99, 8,99, 8,98, 8,98, 8,98, 8,98, 8,98, 8,99, 8,99, 8,99, 8,99,
  6,100, 8,102, 9,102, 12,102, 14,100, 14,100, 12,100, 10,100, 6,100, 4,101, 2,101, 4,100, 4,99, 6,98, 6,98, 6,100,
  2,112, 0,116, 2,116, 6,112, 10,101, 14,94, 14,92, 12,94, 9,100, 4,104,
  8,99, 10,100, 10,100, 10,100, 10,100, 8,99, 4,99, 2,99,
  0,99, 2,99, 6,98, 6,98, 6,98, 2,99, 0,99, -2,99, -6,98, -6,98, -6,98, -2,99,
  4,104, 4,104, 4,104, 4,104, 4,104, 4,104, 4,104, 4,104, 4,104, 4,104, 4,103, 4,103, 4,104, 4,103, 4,103, 4,104,
  10,90, 8,90, 8,91, 8,91, 8,91, 8,91, 8,91, 8,90, 10,90, 10,89, 10,89, 10,88, 10,88, 10,88, 10,89, 10,89,
  8,99, 8,98, 8,96, 8,94, 10,92, 10,90, 13,78, 0,112, 4,106, 12,103, 16,73, 5,108,
  8,100, 6,100, 6,102, 6,102, 4,104,
  6,92, 9,100, 12,109, 12,110, 12,108, 10,106, 9,98, 6,92, 2,98, 0,108, -2,109, -2,104, 0,104, 2,97,
  0,112, 0,112, 0,114, 0,114, 0,114, 0,112, 0,112, 0,112, -2,110, -2,110, -2,110, 0,112,
  14,94, 12,95, 14,94, 16,93, 14,94, 12,95, 14,94, 16,93, 14,94, 12,95, 14,94, 16,93,
  -4,101, -2,103, 2,103, 8,100, 8,100, 8,99, 22,92, 16,92, 12,91,
  8,100, 12,100, -10,93, 20,100, 20,101, -20,86, 20,100, 16,101, -2,96,
];

// ---------- 设置与性能预算 ----------
// 严格控制在 16 块图层上限以内：最多 5 宠物 + 5 气泡 + 3 局部特效槽 + 2 物理橘子 = 15 块
// 顶栏弹窗与右键的快捷修改优先经 desk.set 双向同步到插件设置页；旧版主程序无 desk.set 时平滑降级到 storage.quick
const quick = {};
const opt = (k, d) => (quick[k] !== undefined ? quick[k] : desk.settings[k]) ?? d;
const pendingSets = new Map();
let lastSettings = { ...desk.settings };
function setOpt(k, v) {
  spotsCache.clear();
  const sv = String(v);
  if (typeof desk.set === 'function') {
    if (String(desk.settings[k]) !== sv) {
      // 主程序可能合并连续写入，也可能先回显较早的整份设置。
      const pending = pendingSets.get(k) ?? { before: String(desk.settings[k]), sent: new Set() };
      pending.sent.add(sv);
      pendingSets.set(k, pending);
      desk.settings[k] = lastSettings[k] = sv;
      desk.set(k, sv);
    }
    if (quick[k] !== undefined) { delete quick[k]; desk.storage.set('quick', quick); }
  } else {
    quick[k] = sv;
    desk.storage.set('quick', quick);
  }
}
const on = k => String(opt(k, '1')) !== '0';
const lively = () => clamp(Number(opt('lively', 1)) || 1, 0.4, 2.5);
const count = () => Math.round(clamp(Number(opt('count', 2)) || 2, 1, 5));
const FX_MODES = ['glass', 'comic', 'pastel', 'pixel', 'minimal', 'off'];
const fxMode = () => { const m = String(opt('fx', 'glass')); return FX_MODES.includes(m) ? m : 'glass'; };
const HAT_MODES = ['none', 'sprout', 'flower', 'towel', 'crown', 'mix'];
const MIX_HATS = ['crown', 'flower', 'sprout', 'towel', 'none'];
const hatMode = () => { const h = String(opt('hat', 'none')); return HAT_MODES.includes(h) ? h : 'none'; };
function petHat(i) {
  const h = hatMode();
  return h === 'mix' ? MIX_HATS[i % 5] : h;
}
const PIN_ZONES = ['free', 'dock', 'bar', 'floor', 'win', 'wall'];
const pinZone = () => { const z = String(opt('pin', 'free')); return PIN_ZONES.includes(z) ? z : 'free'; };
const petZone = p => {
  if (!p || p.mode === 'gone') return null;
  const z = p.onWall ? 'wall' : p.at;
  return PIN_ZONES.includes(z) && z !== 'free' ? z : null;
};
let lastPinChoice = desk.storage.get('lastPin', null);
function rememberPin(zone) {
  lastPinChoice = zone;
  desk.storage.set('lastPin', zone);
}
const PHYS = {
  soft:   { gain: 0.32, maxV: 2950, g: 1900, wallR: 0.48, floorR: 0.24, maxBounce: 1, bounceMin: 860, barBreak: 1480, winBreak: 1580, hardV: 1460, sq: 0.42, patSq: 0.04, wallCling: 1300, wallBounce: 2050, slideMin: 380, bowlingMin: 680, bowling: 0.52, freeze: 0.032, orangeFlingV: 1480, peelV: 2250, collapseV: 3100, towerBreakV: 1360 },
  normal: { gain: 0.38, maxV: 3350, g: 2050, wallR: 0.62, floorR: 0.35, maxBounce: 2, bounceMin: 760, barBreak: 1580, winBreak: 1680, hardV: 1540, sq: 0.72, patSq: 0.05, wallCling: 1360, wallBounce: 2250, slideMin: 320, bowlingMin: 580, bowling: 0.78, freeze: 0.042, orangeFlingV: 1260, peelV: 1950, collapseV: 2750, towerBreakV: 1440 },
  bouncy: { gain: 0.46, maxV: 3800, g: 2150, wallR: 0.76, floorR: 0.46, maxBounce: 2, bounceMin: 640, barBreak: 1680, winBreak: 1760, hardV: 1620, sq: 1.0,  patSq: 0.08, wallCling: 1260, wallBounce: 2180, slideMin: 260, bowlingMin: 480, bowling: 1.0,  freeze: 0.048, orangeFlingV: 1080, peelV: 1720, collapseV: 2480, towerBreakV: 1520 },
  off:    { gain: 0.30, maxV: 2100, g: 2000, wallR: 0.25, floorR: 0,    maxBounce: 0, bounceMin: 9e9, barBreak: 9e9,  winBreak: 9e9,  hardV: 1650, sq: 0,    patSq: 0,    wallCling: 0,    wallBounce: 0,    slideMin: 9e9, bowlingMin: 9e9, bowling: 0,    freeze: 0,     orangeFlingV: 9e9,  peelV: 9e9,  collapseV: 9e9,  towerBreakV: 1550 },
};
const phys = () => {
  const key = String(opt('physics', 'soft'));
  return Object.prototype.hasOwnProperty.call(PHYS, key) ? PHYS[key] : PHYS.soft;
};
const playfulPhysics = () => on('creative') && phys() !== PHYS.off;
// 原地滑动采样窗口，稳定采样时复用刚过期的点。
function recordMove(path, e) {
  let point;
  while (path.length && now - path[0].t >= 0.12) point = path.shift();
  point ??= {};
  point.x = e.x; point.y = e.y; point.t = now;
  path.push(point);
}
/** 拖拽出手测速：保留方向 + tanh 柔化曲线 + 45ms 防 IPC 尖峰窗口，让高 DPI/高刷鼠标轻中重力度分层更宽 */
function throwVel(path, endX, endY, gain, maxV, out = {}) {
  out.vx = out.vy = 0;
  let i = path.length;
  while (i && now - path[i - 1].t < 0.105) i--;
  const a = path[i], last = path[path.length - 1];
  if (!a || (now - last.t > 0.065 && Math.hypot(endX - last.x, endY - last.y) < 6)) return out;
  const dx = endX - a.x, dy = endY - a.y, dist = Math.hypot(dx, dy);
  if (dist < 8) return out;
  const span = Math.max(now - a.t, 0.045);
  const speed = maxV * Math.tanh(((dist / span) * gain) / maxV);
  out.vx = (dx / dist) * speed; out.vy = (dy / dist) * speed;
  return out;
}
const fpsSetting = () => {
  const v = String(opt('fps', 'auto'));
  return v === '30' || v === '60' ? v : 'auto';
};
/** 运动动画目标帧间隔（ms）；静止/待机不走这里，仍按动作本身低帧率休眠 */
function motionMs() {
  if (space?.saver) return 33;
  const f = fpsSetting();
  if (f === '30') return 33;
  if (f === '60') return 16;
  const hz = clamp(Number(space?.hz) || 60, 30, 240);
  return Math.max(4, Math.floor(1000 / hz));
}
/** 几只大小不一样，像一家子 */
const BUILD = [1, 0.72, 0.88, 0.62, 0.8];
const baseSize = i => (clamp(Number(opt('size', 112)) || 112, 40, 220) / CELL.w) * BUILD[i];

// ---------- 图层管理器：避免重复删除、杜绝 NaN ----------
const liveLayers = new Set();
const capturedLayers = new Set();
const layerZ = new Map();
const layerScr = new Map();
let zSerial = 0;
let onsenPool = null, onsenGrab = null;
function setLayer(name, v, scr) {
  if (v == null) {
    // SetCapture 依赖原窗口。保护也覆盖设置回显、全屏与省电切换的清理路径。
    if (capturedLayers.has(name)) return;
    if (onsenGrab && (name === onsenPool?.frontSlot || name === onsenPool?.backSlot)) return;
    for (const p of pets) if (p.name === name && (p.grab || p.mode === 'held')) return;
    for (const t of toys) if (t.slot === name && t.grab) return;
    if (!liveLayers.delete(name)) return;
    layerZ.delete(name);
    layerScr.delete(name);
    desk.layer(name, null);
    return;
  }
  if (!liveLayers.has(name)) {
    if (liveLayers.size >= 15) return;
    liveLayers.add(name);
    layerZ.set(name, ++zSerial);
  }
  if (scr !== undefined) {
    const targetScr = normScr(scr);
    const prevScr = layerScr.get(name);
    if (prevScr !== targetScr) {
      layerScr.set(name, targetScr);
      const out = { ...v, screen: targetScr || null };
      desk.layer(name, out);
      return;
    }
  }
  desk.layer(name, v);
}

// ---------- 软萌合成音效系统（sound 权限 + 独立 sfx 开关 + 节流与并发保护） ----------
const SFX_FILES = {
  boop: 'sfx_boop.wav',
  pop: 'sfx_pop.wav',
  chirp: 'sfx_chirp.wav',
  splash: 'sfx_splash.wav',
  chime: 'sfx_chime.wav',
};
let lastSfxAt = 0;
const sfxKindAt = new Map();
let sfxActive = 0;
function playSfx(kind, vol = 0.26) {
  if (!on('sfx') || !space || space.full || space.saver || space.idle || !layerVisible) return;
  if (typeof desk.sound?.play !== 'function') return;
  const file = SFX_FILES[kind];
  if (!file) return;
  const t = time();
  if (t - lastSfxAt < 0.14 || t - (sfxKindAt.get(kind) || 0) < 0.28 || sfxActive >= 3) return;
  lastSfxAt = t;
  sfxKindAt.set(kind, t);
  sfxActive++;
  const release = () => { sfxActive = Math.max(0, sfxActive - 1); };
  try {
    const p = desk.sound.play(file, { volume: clamp(vol, 0.05, 0.7) });
    if (p && typeof p.then === 'function') {
      p.then(() => { setTimeout(release, 420); }, release);
    } else release();
  } catch {
    release();
  }
}

// ---------- 多显示器路由上下文（API 8 space.screens；单屏零额外开销） ----------
let homeScreenId = '';
let screensById = new Map();
let screenList = [];
const normScr = id => {
  if (!id || id === homeScreenId) return '';
  return screensById.has(id) ? id : '';
};
const sameScr = (a, b) => normScr(a?.scr) === normScr(b?.scr);
const screenOf = id => {
  const k = normScr(id);
  return (k && screensById.get(k)) || space;
};
function withScreen(scr, fn) {
  const target = screenOf(scr);
  if (!target || target === space) return fn();
  const prevSpace = space, prevBoxes = spaceBoxes;
  space = target;
  spaceBoxes = target._boxes ?? (target._boxes = layoutBoxes(target));
  try { return fn(); } finally { space = prevSpace; spaceBoxes = prevBoxes; }
}
function findNeighborScreen(fromScr, edge, lx, ly) {
  if (screenList.length <= 1 || !on('multiscreen')) return null;
  const cur = screenOf(fromScr);
  if (!cur || !Number.isFinite(cur.left) || !Number.isFinite(cur.top)) return null;
  const s0 = Number(cur.scale) || 1;
  const px = cur.left + lx * s0;
  const py = cur.top + ly * s0;
  const curRight = cur.left + cur.w * s0;
  const curBot = cur.top + cur.h * s0;
  let probeX = px, probeY = py;
  if (edge === 'left') probeX = cur.left - 12;
  else if (edge === 'right') probeX = curRight + 12;
  else if (edge === 'top') probeY = cur.top - 12;
  else if (edge === 'bottom') probeY = curBot + 12;
  for (const nb of screenList) {
    if (nb === cur || nb.full || !Number.isFinite(nb.left) || !Number.isFinite(nb.top)) continue;
    const ns = Number(nb.scale) || 1;
    const nbR = nb.left + nb.w * ns, nbB = nb.top + nb.h * ns;
    if (probeX >= nb.left && probeX < nbR && probeY >= nb.top && probeY < nbB) {
      const nx = clamp((px - nb.left) / ns, 24, Math.max(24, nb.w - 24));
      const ny = clamp((py - nb.top) / ns, 24, Math.max(24, nb.h - 24));
      return { scr: normScr(nb.id), space: nb, x: nx, y: ny };
    }
  }
  return null;
}

// ---------- Dock 图标物理拨动（API 8 desk.dock.poke） ----------
const canPoke = typeof desk.dock?.poke === 'function';
const dockPokeAt = new Map();
function pokeDockItem(scr, item, dx = 0, dy = 8) {
  if (!canPoke || !item || !Number.isFinite(item.id) || !playfulPhysics()) return false;
  const t = time();
  const key = `${scr || ''}:${item.id}`;
  if (t - (dockPokeAt.get(key) || 0) < 0.28) return false;
  dockPokeAt.set(key, t);
  if (dockPokeAt.size > 64) {
    for (const [k, v] of dockPokeAt) if (t - v > 5) dockPokeAt.delete(k);
  }
  try {
    const opts = { x: clamp(Math.round(dx), -22, 22), y: clamp(Math.round(dy), -18, 18) };
    if (scr) opts.screen = scr;
    desk.dock.poke(item.id, opts);
    return true;
  } catch {
    return false;
  }
}
function pokeDockAt(scr, x, dx = 0, dy = 8) {
  const sc = screenOf(scr);
  const items = sc?.dock?.items;
  if (!items?.length || sc.dock.pos !== 0) return false;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (x >= it.x - 4 && x <= it.x + it.w + 4) return pokeDockItem(normScr(scr), it, dx, dy);
  }
  return false;
}

// 仅在松手附着或起跳落座之后调用。更新坐标不会改变宿主的窗口顺序。
function ensureStackZ(base) {
  for (let down = base, d = 0; down.stackRider && d < 4; d++) {
    const up = down.stackRider;
    if (!up.grab && !capturedLayers.has(up.name) && up.mode !== 'held' && (layerZ.get(up.name) ?? 0) <= (layerZ.get(down.name) ?? 0)) {
      setLayer(up.name, null);
      up.shown = '';
      up.draw();
      if (up.talk && up.talk.until > now) {
        setLayer(`say${up.i}`, null);
        up.drawTalk(true);
      }
    }
    down = up;
  }
}

// 精确维护四层 Z 序：onsen_back < 泡汤水豚 < onsen_front(hit:true) < say*
function ensureOnsenZ() {
  const backB = fxBursts.find(x => x.kind === 'onsen_back');
  const frontB = fxBursts.find(x => x.kind === 'onsen_front');
  if (!backB && !frontB) return;
  const bzBack = backB ? (layerZ.get(backB.slot) ?? 0) : 0;
  if (backB && frontB && !onsenGrab && !capturedLayers.has(frontB.slot)
      && (layerZ.get(frontB.slot) ?? 0) <= bzBack) {
    setLayer(frontB.slot, null);
    frontB.drawn = false;
    fxNextDraw = 0;
    stepFx();
  }
  const soaking = pets.filter(p => p.inOnsen && p.mode !== 'held' && (!backB || sameScr(p, backB)));
  if (!soaking.length) return;
  // 1. 保证所有泡汤水豚在 onsen_back 之上
  if (backB) {
    for (const p of soaking) {
      if (!p.grab && !capturedLayers.has(p.name) && (layerZ.get(p.name) ?? 0) <= bzBack) {
        setLayer(p.name, null);
        p.shown = '';
        p.draw();
      }
    }
  }
  // 2. 保证 onsen_front 在所有泡汤水豚之上（拖拽木桶或前层捕获中时不销毁捕获窗口）
  if (frontB && !onsenGrab && !capturedLayers.has(frontB.slot)) {
    const maxPetZ = Math.max(...soaking.map(p => layerZ.get(p.name) ?? 0));
    if ((layerZ.get(frontB.slot) ?? 0) <= maxPetZ) {
      setLayer(frontB.slot, null);
      frontB.drawn = false;
      fxNextDraw = 0;
      stepFx();
    }
    const newFrontZ = layerZ.get(frontB.slot) ?? 0;
    // 3. 保证同屏活动气泡在 onsen_front 之上
    for (const p of pets) {
      if (p.talk && p.talk.until > now && sameScr(p, frontB) && (layerZ.get(`say${p.i}`) ?? 0) <= newFrontZ) {
        setLayer(`say${p.i}`, null);
        p.drawTalk(true);
      }
    }
  }
}

// ---------- 布局与可站立区域 ----------
function cut(l, r, holes) {
  let v = [[l, r]];
  for (const [a, b] of holes) v = v.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, a], [b, y]].filter(([p, q]) => q > p)));
  return v.filter(([a, b]) => b - a >= 4);
}
const box = o => ({ l: o.x, r: o.x + o.w, t: o.y, b: o.y + o.h, id: o.id });
const validRect = o => o && [o.x, o.y, o.w, o.h].every(Number.isFinite) && o.w > 0 && o.h > 0;
const floorY = s => (s?.bar?.low ? s.bar.y : s?.h ?? 1080);
const barBottom = s => (s?.bar && !s.bar.low ? s.bar.y + s.bar.h : 0);
let spaceSeq = 0, spaceBoxes = null;
const spotsCache = new Map();
const noSpots = Object.freeze([]);
// 还原被主程序记为 Hit::Gap 的同分区原生任务栏监控插槽（如 Argus），保留灵动岛两侧的真实空白巡游区
function inferBarSlotBoxes(bar, islandBox) {
  const raw = (bar?.items ?? [])
    .filter(i => Number.isFinite(i?.x) && Number.isFinite(i?.w) && i.w > 0)
    .map(i => [i.x, i.x + i.w])
    .sort((a, b) => a[0] - b[0]);
  if (!raw.length) return [];
  const merged = [];
  for (const [l, r] of raw) {
    const prev = merged[merged.length - 1];
    if (prev && l <= prev[1] + 12) prev[1] = Math.max(prev[1], r);
    else merged.push([l, r]);
  }
  const boxes = merged.map(([l, r]) => box({ x: bar.x + l - 6, w: r - l + 12, y: bar.y, h: bar.h }));
  if (merged.length < 2) return boxes;
  const addSpan = (segs) => {
    if (segs.length < 2) return;
    for (let i = 1; i < segs.length; i++) {
      const gapL = segs[i - 1][1], gapR = segs[i][0];
      const gapW = gapR - gapL;
      if (gapW > 0 && gapW <= 1220) {
        boxes.push(box({ x: bar.x + gapL - 6, w: gapW + 12, y: bar.y, h: bar.h }));
      }
    }
  };
  const islandOnBar = islandBox && islandBox.b > bar.y && islandBox.t < bar.y + bar.h + 12;
  if (islandOnBar) {
    const isleL = islandBox.l - bar.x, isleR = islandBox.r - bar.x;
    addSpan(merged.filter(([, r]) => r <= isleL + 8));
    addSpan(merged.filter(([l]) => l >= isleR - 8));
    return boxes;
  }
  // 无灵动岛时按左/中/右三区归类（支持 API 8 bar.parts 精准识别右侧模块簇）
  const parts = Array.isArray(bar.parts) ? bar.parts : [];
  const RIGHT_KINDS = new Set(['tray', 'more', 'ime', 'desktop', 'control', 'clock', 'bell']);
  const segHasKind = ([l, r], kindSet) => parts.some(p => {
    if (!kindSet.has(p.kind)) return false;
    const px = p.x - bar.x;
    return px + p.w > l - 2 && px < r + 2;
  });
  const segHasOnly = ([l, r], kindSet) => {
    const hit = parts.filter(p => {
      const px = p.x - bar.x;
      return px + p.w > l - 2 && px < r + 2;
    });
    return hit.length > 0 && hit.every(p => kindSet.has(p.kind));
  };
  const L = [], C = [], R = [];
  const mid = bar.w * 0.5;
  for (const seg of merged) {
    const [l, r] = seg, sc = (l + r) * 0.5;
    const isLeft = l <= 28 || (r < mid - 12 && !segHasKind(seg, RIGHT_KINDS) && !(Math.abs(sc - mid) <= 22 && l > 28 && r < bar.w - 28));
    const isCenter = !isLeft && l > 28 && r < bar.w - 28 && Math.abs(sc - mid) <= 22;
    const isRight = !isLeft && !isCenter && (r >= bar.w - 28 || sc > mid + 10 || segHasKind(seg, RIGHT_KINDS));
    if (isLeft && !segHasOnly(seg, RIGHT_KINDS)) L.push(seg);
    else if (isCenter) C.push(seg);
    else if (isRight) R.push(seg);
  }
  addSpan(L);
  addSpan(C);
  addSpan(R);
  return boxes;
}
function layoutBoxes(s) {
  let dockBox = s.dock && box(s.dock);
  if (s.dock?.pos === 0 && validRect(s.dock.plate)) {
    const pl = s.dock.plate;
    const inset = Math.min(10, (Number(pl.radius) || 0) * 0.35);
    dockBox = box({ x: pl.x + inset, y: pl.y, w: Math.max(24, pl.w - inset * 2), h: pl.h });
  }
  const islandBox = s.island && box(s.island);
  return {
    winsBoxes: (s.windows ?? []).map(box),
    dockBox,
    islandBox,
    barItemBoxes: s.bar ? inferBarSlotBoxes(s.bar, islandBox) : [],
  };
}

/** 拖动已固定的宠物时，按各候选区域固定后的规则找支撑，真正落稳才写设置。 */
function spots(s, k, manual = false) {
  if (!s || s.full) return noSpots;
  const pinned = pinZone(), floorTop = on('floor_top'), onBar = on('onbar'), onWin = on('onwin');
  const key = `${spaceSeq}|${s.id || ''}|${Math.round(k * 10000)}|${manual ? 1 : 0}|${pinned}|${floorTop ? 1 : 0}|${onBar ? 1 : 0}|${onWin ? 1 : 0}`;
  const cached = s === space && spotsCache.get(key);
  if (cached) return cached;
  const { winsBoxes: wins, dockBox: dock, islandBox, barItemBoxes } = s === space ? spaceBoxes : layoutBoxes(s);
  const out = [], isle = islandBox ? [islandBox] : [], open = s.island?.open ? isle : [];
  const add = (at, l, r, y, sk, solid, id) => {
    const w = (CELL.bw * sk) / 2, h = CELL.bh * sk;
    const holes = solid.filter(b => b.t < y && b.b > y - h).map(b => [b.l - w, b.r + w]);
    for (const [a, b] of cut(l + w, r - w, holes)) out.push(Object.freeze({ at, id, y, l: a, r: b, k: sk }));
  };
  const top = barBottom(s), floor = floorY(s);
  const repin = manual && pinned !== 'free';
  const stayBottom = floorTop || pinned === 'floor' || repin;
  if (s.bar && s.bar.h > 2 && (onBar || pinned === 'bar' || repin)) {
    add('bar', s.bar.x, s.bar.x + s.bar.w, s.bar.y + s.bar.h, Math.min(k, (s.bar.h - 2) / CELL.bh), [...isle, ...barItemBoxes]);
  }
  const things = [...wins, ...open];
  if (dock && s.dock.pos === 0) add('dock', dock.l, dock.r, dock.t, k, (stayBottom || pinned === 'dock') ? open : things);
  // 底部置顶或固定底部模式：窗口不再把屏幕底边挖成“悬崖”，仅礼让底部 Dock 实体区域
  const floorHoles = stayBottom ? (dock && s.dock.pos === 0 ? [dock] : []) : (dock ? [...things, dock] : things);
  add('floor', 0, s.w, floor, k, floorHoles);
  if (onWin || pinned === 'win' || repin) for (const w of wins) {
    if (w.t - CELL.bh * k < top || w.t > floor - 4) continue;
    add('win', Math.max(0, w.l), Math.min(s.w, w.r), w.t, k, [...things.filter(o => o !== w), ...(dock ? [dock] : [])], w.id);
  }
  if (s === space) {
    if (spotsCache.size > 32) spotsCache.clear();
    spotsCache.set(key, Object.freeze(out));
  }
  return out;
}

const arc = (a, b, h, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t - h * 4 * t * (1 - t) });
/** 抛物线起跳高度：保证轨迹最高点高出起点与终点中较高者 lift 像素，落向目标上方 */
function jumpH(fromY, toY, lift) {
  const dy = Math.abs(fromY - toY);
  return (dy / 2 + lift + Math.sqrt(lift * (dy + lift))) / 2;
}
function clear(s, a, b, h, k) {
  if (on('floor_top') || pinZone() === 'floor' || (a.at === 'dock' && pinZone() === 'dock')) {
    // 底部置顶或固定底部模式下无需因遮挡窗口而被迫“瞬移”，只需确保不飞出屏幕上沿即可跳
    for (let i = 1; i < 12; i++) if (arc(a, b, h, i / 12).y - CELL.bh * k < 0) return false;
    return true;
  }
  const w = (CELL.bw * k) / 2 - 3, tall = CELL.bh * k;
  const wins = s === space ? spaceBoxes.winsBoxes : layoutBoxes(s).winsBoxes;
  for (let i = 1; i < 16; i++) {
    const p = arc(a, b, h, i / 16);
    if (p.y - tall < 0) return false;
    for (const o of wins) if (o.l < p.x + w && o.r > p.x - w && o.t < p.y - 3 && o.b > p.y - tall) return false;
  }
  return true;
}
const inside = (p, x, slack = 2) => x >= p.l - slack && x <= p.r + slack;

// ---------- 局部矢量特效系统（最多 3 块小包围盒图层，60 FPS 限频，用完即毁） ----------
const FX_SLOTS = ['fx0', 'fx1', 'fx2'];
const isOnsenKind = k => k === 'onsen_back' || k === 'onsen_front';
const quant4 = v => Math.max(4, Math.round(v / 4) * 4);
const fxBursts = [];
let fxNextDraw = 0;

/** 构造闭合星芒/动漫冲击徽章折线坐标（支持上下不同半径，防止顶栏处被屏幕上沿裁平） */
function starPts(cx, cy, spikes, rxOut, ryOut, rxIn, ryIn, rot = 0, jitter = null, minY = -9999) {
  const pts = [];
  const total = spikes * 2;
  for (let i = 0; i <= total; i++) {
    const idx = i % total;
    const a = rot + (idx / total) * Math.PI * 2;
    const j = jitter ? jitter[idx] : 1;
    const isOut = idx % 2 === 0;
    const rx = (isOut ? rxOut : rxIn) * j;
    const ry = (isOut ? ryOut : ryIn) * j;
    pts.push(`${n1(cx + Math.cos(a) * rx)} ${n1(Math.max(minY, cy + Math.sin(a) * ry))}`);
  }
  return pts.join(' ');
}

/** 半圆/弧形冲击波折线（用于顶栏向下扩散或地面向上扩散，避免多余半圆突进顶栏/屏幕外） */
function arcPts(cx, cy, rx, ry, a0, a1, steps = 16) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    pts.push(`${n1(cx + Math.cos(a) * rx)} ${n1(cy + Math.sin(a) * ry)}`);
  }
  return pts.join(' ');
}

/** 动漫粗描边文字（4向墨线 + 偏置硬阴影 + 亮色字芯） */
function drawComicText(draw, x, y, w, h, sz, txt, fg, ink = '#141418') {
  const s = safeText(txt);
  draw.push(`text ${n1(x + 2.4)} ${n1(y + 2.4)} ${n1(w)} ${n1(h)} ${n1(sz)} c ${ink} ${s}`);
  draw.push(`text ${n1(x - 1.5)} ${n1(y - 1.3)} ${n1(w)} ${n1(h)} ${n1(sz)} c ${ink} ${s}`);
  draw.push(`text ${n1(x + 1.5)} ${n1(y - 1.3)} ${n1(w)} ${n1(h)} ${n1(sz)} c ${ink} ${s}`);
  draw.push(`text ${n1(x - 1.5)} ${n1(y + 1.4)} ${n1(w)} ${n1(h)} ${n1(sz)} c ${ink} ${s}`);
  draw.push(`text ${n1(x + 1.5)} ${n1(y + 1.4)} ${n1(w)} ${n1(h)} ${n1(sz)} c ${ink} ${s}`);
  draw.push(`text ${n1(x)} ${n1(y)} ${n1(w)} ${n1(h)} ${n1(sz)} c ${fg} ${s}`);
}

/** 动漫锯齿拟声词冲击徽章（偏置黑影 + 亮黄/红锯齿填充 + 粗墨线描边 + 描边大字） */
function drawComicBadge(draw, cx, cy, txt, scale, fill = '#FFE600', rim = '#FF3B30') {
  if (scale < 0.15) return;
  const chars = [...txt].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 1.05 : 0.6), 0);
  const rx = Math.max(42, chars * 12 + 22) * scale;
  const ry = 25 * scale;
  const jitter = [1.06, 0.96, 1.12, 0.93, 1.04, 0.96, 1.1, 0.94, 1.05, 0.96, 1.11, 0.94, 1.04, 0.95, 1.08, 0.94, 1.06, 0.95, 1.1, 0.94];
  // 偏置漫画黑影 + 亮黄星芯 + 红边锯齿 + 粗墨外框
  draw.push(`poly ${n1(5.0 * scale)} #141418 ${starPts(cx + 3 * scale, cy + 3 * scale, 10, rx, ry, rx * 0.74, ry * 0.68, 0.14, jitter)}`);
  draw.push(`rect ${n1(cx - rx * 0.7)} ${n1(cy - ry * 0.62)} ${n1(rx * 1.4)} ${n1(ry * 1.24)} ${n1(12 * scale)} ${fill}`);
  draw.push(`poly ${n1(6.2 * scale)} ${fill} ${starPts(cx, cy, 10, rx * 0.88, ry * 0.86, rx * 0.64, ry * 0.6, 0.14, jitter)}`);
  draw.push(`poly ${n1(3.0 * scale)} ${rim} ${starPts(cx, cy, 10, rx * 0.96, ry * 0.95, rx * 0.73, ry * 0.67, 0.14, jitter)}`);
  draw.push(`poly ${n1(2.4 * scale)} #141418 ${starPts(cx, cy, 10, rx, ry, rx * 0.76, ry * 0.7, 0.14, jitter)}`);
  const sz = clamp(18.5 * scale, 9, 23);
  drawComicText(draw, cx - rx, cy - sz * 0.66, rx * 2, sz * 1.38, sz, txt, '#FFFFFF', '#141418');
}

/** 动漫/玻璃四角星芒 */
function drawSparkle4(draw, cx, cy, r, c, ink = null) {
  if (r < 2) return;
  const w = Math.max(1.1, r * 0.22);
  if (ink) {
    draw.push(`line ${n1(cx - r)} ${n1(cy)} ${n1(cx + r)} ${n1(cy)} ${n1(w + 1.8)} ${ink}`);
    draw.push(`line ${n1(cx)} ${n1(cy - r)} ${n1(cx)} ${n1(cy + r)} ${n1(w + 1.8)} ${ink}`);
  }
  draw.push(`line ${n1(cx - r)} ${n1(cy)} ${n1(cx + r)} ${n1(cy)} ${n1(w)} ${c}`);
  draw.push(`line ${n1(cx)} ${n1(cy - r)} ${n1(cx)} ${n1(cy + r)} ${n1(w)} ${c}`);
  draw.push(`circle ${n1(cx)} ${n1(cy)} ${n1(Math.max(1.2, r * 0.24))} #FFFFFF`);
}

/** 旋转三角形玻璃碎片折线 */
function shardTri(cx, cy, r, ang, aspect = 0.55) {
  const c0 = Math.cos(ang), s0 = Math.sin(ang);
  const p1 = [cx + c0 * r * 1.35, cy + s0 * r * 1.35];
  const p2 = [cx + Math.cos(ang + 2.35) * r * aspect, cy + Math.sin(ang + 2.35) * r * aspect];
  const p3 = [cx + Math.cos(ang - 2.2) * r * (aspect + 0.25), cy + Math.sin(ang - 2.2) * r * (aspect + 0.25)];
  return `${n1(p1[0])} ${n1(p1[1])} ${n1(p2[0])} ${n1(p2[1])} ${n1(p3[0])} ${n1(p3[1])} ${n1(p1[0])} ${n1(p1[1])}`;
}

const CANDY = ['#FF8FAB', '#FFC2D1', '#80ED99', '#FFE66D', '#72EFDD', '#FFFFFF'];
const ARCADE = ['#FF3B5C', '#FFD93D', '#38E54D', '#4DD2FF', '#FFFFFF'];
const PIXEL_INK = '#1A1A2E';
// 3×5 点阵。每一行的低三位从左往右读，连续像素合并成一条矩形。
const GLYPHS = {
  '1': [2, 6, 2, 2, 7], '0': [7, 5, 5, 5, 7], '+': [0, 2, 7, 2, 0],
  U: [5, 5, 5, 5, 7], P: [7, 5, 7, 4, 4], C: [7, 4, 4, 4, 7],
  R: [6, 5, 6, 5, 5], I: [7, 2, 2, 2, 7], T: [7, 2, 2, 2, 2],
  K: [5, 5, 6, 5, 5], O: [2, 5, 5, 5, 2], Z: [7, 1, 2, 4, 7],
  S: [7, 4, 7, 1, 7], L: [4, 4, 4, 4, 7], A: [2, 5, 7, 5, 5], H: [5, 5, 7, 5, 5],
  '!': [2, 2, 2, 0, 2], '?': [7, 1, 2, 0, 2],
};
const snapPixel = v => Math.round(v / 2) * 2;
function pixelRect(draw, x, y, w, h, color) {
  draw.push(`rect ${snapPixel(x)} ${snapPixel(y)} ${w} ${h} 0 ${color}`);
}

function pixelWord(draw, text, x, y, color) {
  const left = snapPixel(x) - (text.length * 8 - 2);
  for (let outline = 2; outline >= 0; outline -= 2) {
    for (let i = 0; i < text.length; i++) {
      const glyph = GLYPHS[text[i]];
      if (!glyph) continue;
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 3; col++) {
          if (!(glyph[row] & (4 >> col))) continue;
          const first = col;
          while (col < 2 && (glyph[row] & (4 >> (col + 1)))) col++;
          pixelRect(draw, left + i * 16 + first * 4 - outline, y + row * 4 - outline,
            (col - first + 1) * 4 + outline * 2, 4 + outline * 2, outline ? PIXEL_INK : color);
        }
      }
    }
  }
}

function drawPixelFx(draw, b, t) {
  const { lx, ly, kind, items } = b;
  const fade = 1 - t, travel = 1 - fade * fade;
  for (let i = 0; i < items.bits.length; i++) {
    const p = items.bits[i], r = Math.max(2, snapPixel(p.size * (1 - t * 0.8)));
    const x = snapPixel(lx + p.x * travel), y = snapPixel(ly + p.y * travel + items.gravity * t * t);
    if (kind === 'wind') {
      pixelRect(draw, x - 10, y, 20, 2, p.color);
    } else if (kind === 'steam') {
      pixelRect(draw, x - r, y - r, 2 * r, 2 * r, p.color);
    } else if (kind === 'love') {
      pixelRect(draw, x - 3 * r, y - r, 6 * r, 2 * r, PIXEL_INK);
      pixelRect(draw, x - 2 * r, y - 2 * r, 2 * r, 2 * r, ARCADE[0]);
      pixelRect(draw, x + r, y - 2 * r, r, 2 * r, ARCADE[0]);
      pixelRect(draw, x - 2 * r, y - r, 4 * r, 2 * r, ARCADE[0]);
      pixelRect(draw, x - r, y + r, 2 * r, r, ARCADE[0]);
      pixelRect(draw, x - 2 * r, y - 2 * r, r, r, '#FFFFFF');
    } else if (i % 3 === 0 || kind === 'dizzy') {
      pixelRect(draw, x - 2 * r - 2, y - 4, 4 * r + 4, 8, PIXEL_INK);
      pixelRect(draw, x - 4, y - 2 * r - 2, 8, 4 * r + 4, PIXEL_INK);
      pixelRect(draw, x - 2 * r, y - 2, 4 * r, 4, p.color);
      pixelRect(draw, x - 2, y - 2 * r, 4, 4 * r, p.color);
      pixelRect(draw, x - 2, y - 2, 4, 4, '#FFFFFF');
    } else {
      pixelRect(draw, x - r - 2, y - r - 2, 2 * r + 4, 2 * r + 4, PIXEL_INK);
      pixelRect(draw, x - r, y - r, 2 * r, 2 * r, p.color);
    }
  }
  if (items.word && t < 0.88) {
    const x = clamp(lx, 44, b.w - 44), y = clamp(ly - 26 - 30 * travel, 4, b.h - 26);
    pixelWord(draw, items.word, x, y, t < 0.15 ? '#FFFFFF' : '#FFD93D');
  }
}

function drawCandyFx(draw, b, t) {
  const { lx, ly, kind, items } = b;
  const fade = 1 - t, travel = 1 - fade * fade, broken = kind === 'break';
  for (let i = 0; i < 3; i++) {
    const f = (t - i * 0.075) / 0.75;
    if (f < 0 || f >= 1) continue;
    const radius = 8 + (broken ? 100 : 52) * (1 - (1 - f) ** 2);
    const w = n1(0.6 + 3.4 * (1 - f)), color = CANDY[i * 2];
    if (broken) draw.push(`poly ${w} ${color} ${arcPts(lx, ly, radius, radius * 0.62, 0, Math.PI)}`);
    else if (kind === 'slam') {
      draw.push(`poly ${w} ${color} ${arcPts(lx, ly - radius * 0.26, radius * 1.4, radius * 0.26, 0, 2 * Math.PI, 24)}`);
    } else draw.push(`ring ${n1(lx)} ${n1(ly)} ${n1(radius)} ${w} 1 ${color}`);
  }
  for (let i = 0; i < items.bits.length; i++) {
    const p = items.bits[i], r = p.size * (1 - t * 0.85);
    const x = lx + p.x * travel, y = ly + p.y * travel + items.gravity * t * t;
    if (i % 3 === 0) drawSparkle4(draw, x, y, r * 2, p.color);
    else if (broken) {
      const w = r * (1.7 + 0.8 * Math.cos(t * 12 + i));
      draw.push(`rect ${n1(x - w / 2)} ${n1(y - r * 0.65)} ${n1(w)} ${n1(r * 1.3)} ${n1(r * 0.44)} ${p.color}`);
    } else {
      draw.push(`circle ${n1(x)} ${n1(y)} ${n1(r)} ${p.color}`,
        `circle ${n1(x - r * 0.28)} ${n1(y - r * 0.3)} ${n1(r * 0.33)} #FFFFFF`);
    }
  }
}

function spawnFx(kind, cx, cy, extra = {}) {
  const isOnsen = isOnsenKind(kind);
  const style = fxMode();
  if (isOnsen ? (!space || space.full) : (style === 'off' || !space || space.full || space.saver || space.idle)) return;
  // 塔散开时多人同时翻滚，给撞击、星环等一次性反馈留出槽位。
  if (kind === 'wind' && fxBursts.some(b => b.kind === 'wind' && now - b.start < 0.09)) return;
  let w = 180, h = 120, dur = 0.48, anchorY = 0.5, items = [];
  const impact = kind === 'break' || kind === 'slam' || kind === 'wall' || kind === 'hit';
  if (kind === 'onsen_back') {
    const pw = quant4(extra.poolW || extra.w || 208);
    const ph = pw / 4;
    const steamPad = 24;
    w = pw;
    h = ph + steamPad;
    dur = extra.dur || 180;
    const baseOff = extra.baseOff ?? ph * (8 / 128);
    anchorY = (h - baseOff) / h;
    items = { poolW: pw, poolH: ph, steamPad, cell: extra.cell ?? 0, baseOff, waterH: extra.waterH ?? ph * (60 / 128), backRimH: extra.backRimH ?? ph * (104 / 128) };
  } else if (kind === 'onsen_front') {
    const pw = quant4(extra.poolW || extra.w || 208);
    const ph = pw / 4;
    w = pw;
    h = ph;
    dur = extra.dur || 180;
    const baseOff = extra.baseOff ?? ph * (8 / 128);
    anchorY = (h - baseOff) / h;
    items = { poolW: pw, poolH: ph, cell: extra.cell ?? 1, baseOff, waterH: extra.waterH ?? ph * (60 / 128), rimMidH: extra.rimMidH ?? ph * (39 / 128), citrusCount: extra.citrusCount ?? 2 };
  } else if (style === 'pixel' || (style === 'pastel' && impact)) {
    const broken = kind === 'break', slam = kind === 'slam', wall = kind === 'wall';
    const palette = style === 'pixel' ? ARCADE : CANDY;
    w = broken ? 284 : impact ? 216 : 150;
    h = broken ? 194 : impact ? 156 : 108;
    anchorY = broken ? 0.26 : slam || !impact ? 0.83 : 0.5;
    dur = broken ? 0.72 : impact ? 0.56 : kind === 'wind' ? 0.24 : 0.72;
    const word = broken ? '1UP!' : slam ? '+100!' : kind === 'hit' ? any(['CRIT!', 'KO!'])
      : kind === 'splash' ? 'SPLASH' : kind === 'bubble_pop' ? 'POP!' : kind === 'question' ? (extra.glyph === '!' ? '!' : '?') : kind === 'zzz' ? 'ZZ' : '';
    const bits = [], n = broken ? 18 : impact ? 12 : kind === 'love' ? 3 : kind === 'bubble_pop' ? 8 : kind === 'steam' ? 5 : 6;
    for (let i = 0; i < n; i++) {
      const a = (i + 0.5) * (impact && !broken && !slam ? 2 : 1) * Math.PI / n;
      let x = Math.cos(a) * rand(0.42, 0.9) * w / 2;
      let y = Math.sin(a) * rand(0.5, 0.9) * h * (broken ? 0.51 : slam ? 0.68 : 0.4);
      if (wall) x = Math.abs(x) * (extra.dir || 1);
      if (slam || !impact) y = -y - 12;
      if (kind === 'wind') { x = Math.sign(extra.vx || 1) * rand(12, 58); y = rand(-30, 8); }
      if (kind === 'bubble_pop') {
        const ba = (i / n) * Math.PI * 2 + rand(-0.2, 0.2), bd = rand(18, 42);
        x = Math.cos(ba) * bd; y = Math.sin(ba) * bd;
      } else if (kind === 'steam') {
        x = (i - 2) * 10 + rand(-4, 4); y = -rand(18, 52);
      } else if (kind === 'juice') {
        const ja = (i / n) * Math.PI * 2 + rand(-0.2, 0.2), jd = rand(18, 44);
        x = Math.cos(ja) * jd; y = Math.sin(ja) * jd - 10;
      }
      const color = kind === 'bubble_pop' ? any(['#4DD2FF', '#FFFFFF', '#FFD93D'])
        : kind === 'steam' ? (i % 2 ? '#FFFFFF' : '#4DD2FF')
        : kind === 'juice' ? any(['#FFD93D', '#FF9F1C', '#38E54D']) : palette[i % palette.length];
      bits.push({ x, y, size: rand(3.2, 6.4), color });
    }
    items = { bits, word, gravity: broken ? 36 : kind === 'bubble_pop' || kind === 'juice' ? 22 : impact ? 14 : 0 };
  } else if (kind === 'break') {
    if (style === 'comic') {
      w = 340; h = 215; dur = 0.7; anchorY = 0.26;
      // 1. 动漫放射集中线（向四周和下方爆射）
      const speedLines = [];
      const slCount = 16;
      for (let i = 0; i < slCount; i++) {
        const a = -0.22 + (i / (slCount - 1)) * (Math.PI + 0.44) + rand(-0.06, 0.06);
        const palette = ['#141418', '#FF3B30', '#FFE600', '#FFFFFF'];
        speedLines.push({
          a, r0: rand(14, 30), r1: rand(78, 138), w: rand(2.0, 4.4),
          c: palette[i % palette.length], delay: rand(0, 0.05),
        });
      }
      // 2. 粗墨线动漫闪电裂纹
      const cracks = [];
      for (let i = 0; i < 6; i++) {
        const baseA = 0.14 + (i / 5) * (Math.PI - 0.28) + rand(-0.08, 0.08);
        const pts = [[0, 0]];
        let px = 0, py = 0;
        for (let j = 1; j <= 3; j++) {
          const len = rand(18, 34), da = baseA + (j % 2 ? 0.34 : -0.34) + rand(-0.1, 0.1);
          px += Math.cos(da) * len; py += Math.abs(Math.sin(da)) * len;
          pts.push([px, py]);
        }
        cracks.push({ pts, w: rand(2.2, 3.2), c: i % 2 ? '#FFF24D' : '#FFFFFF' });
      }
      // 3. 漫画飞溅碎块与四角星芒
      const chunks = [];
      for (let i = 0; i < 11; i++) {
        const a = 0.08 + (i / 10) * (Math.PI - 0.16) + rand(-0.1, 0.1), sp = rand(140, 320);
        chunks.push({
          x: Math.cos(a) * rand(12, 26), y: Math.sin(a) * rand(4, 16), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.72,
          r: rand(4.2, 7.6), c: any(['#FFE600', '#FF5733', '#5AC8FA', '#FFFFFF']),
        });
      }
      const sparkles = Array.from({ length: 5 }, (_, i) => {
        const a = 0.2 + (i / 4) * (Math.PI - 0.4) + rand(-0.12, 0.12);
        return { a, dist: rand(52, 118), r: rand(6.5, 11), c: i % 2 ? '#FFE600' : '#FFFFFF', delay: rand(0.02, 0.14) };
      });
      const starJitter = Array.from({ length: 24 }, (_, i) => (i % 2 === 0 ? rand(0.86, 1.2) : rand(0.85, 1.05)));
      items = {
        speedLines, cracks, chunks, sparkles, starJitter,
        badgeOffX: rand(-14, 14),
        stamp: any([L('咔嚓!', 'CRACK!'), L('轰隆!', 'SMASH!'), L('哐当!', 'WHAM!')]),
      };
    } else if (style === 'glass') {
      w = 295; h = 190; dur = 0.72; anchorY = 0.24;
      // 蛛网状主裂纹 + 两圈环向横裂纹
      const rayCount = 8;
      const cracks = [];
      const ringPts1 = [], ringPts2 = [];
      for (let i = 0; i < rayCount; i++) {
        const baseA = 0.06 + (i / (rayCount - 1)) * (Math.PI - 0.12) + rand(-0.05, 0.05);
        const pts = [[0, 0]];
        let px = 0, py = 0;
        for (let j = 1; j <= 3; j++) {
          const len = rand(18, 34), da = baseA + rand(-0.24, 0.24);
          px += Math.cos(da) * len; py += Math.abs(Math.sin(da)) * len;
          pts.push([px, py]);
          if (j === 1) ringPts1.push([px, py]);
          if (j === 2) ringPts2.push([px, py]);
        }
        cracks.push({ pts, w: rand(1.5, 2.3), c: i % 2 ? '#D9F4FF' : '#FFFFFF' });
      }
      // 水平破口线（贴合顶栏/窗顶边缘）
      cracks.push({ pts: [[-rand(38, 62), 0], [0, 2], [rand(38, 62), 0]], w: 2.2, c: '#FFFFFF' });
      // 旋转飞溅尖角玻璃片 + 反光星芒
      const shards = [];
      for (let i = 0; i < 13; i++) {
        const a = rand(0.12, Math.PI - 0.12), sp = rand(95, 270);
        shards.push({
          x: rand(-22, 22), y: rand(-2, 10), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.75 + rand(20, 90),
          r: rand(4.5, 9.5), ang: rand(0, 6.28), vr: rand(-10, 10), aspect: rand(0.42, 0.68),
          c: any(['#FFFFFF', '#D9F4FF', '#B5E6FF', '#EEF9FF']),
        });
      }
      const glints = Array.from({ length: 4 }, () => ({ x: rand(-68, 68), y: rand(10, 66), r: rand(5, 8.5), delay: rand(0.03, 0.2) }));
      items = { cracks, webs: [ringPts1, ringPts2], shards, glints };
    } else {
      // minimal 极简：利落双色细裂纹 + 单细环 + 少量微碎屑
      w = 210; h = 130; dur = 0.44; anchorY = 0.28;
      const cracks = [];
      for (let i = 0; i < 4; i++) {
        const baseA = 0.25 + (i / 3) * (Math.PI - 0.5) + rand(-0.08, 0.08);
        const pts = [[0, 0]];
        let px = 0, py = 0;
        for (let j = 1; j <= 2; j++) {
          const len = rand(15, 25), da = baseA + rand(-0.22, 0.22);
          px += Math.cos(da) * len; py += Math.abs(Math.sin(da)) * len;
          pts.push([px, py]);
        }
        cracks.push({ pts, w: 1.5, c: '#FFFFFF' });
      }
      const shards = Array.from({ length: 5 }, () => ({
        x: rand(-18, 18), y: rand(0, 8), vx: rand(-150, 150), vy: rand(40, 190),
        r: rand(2.5, 4.2), ang: rand(0, 6.28), vr: rand(-7, 7), aspect: 0.55, c: '#FFFFFF',
      }));
      items = { cracks, shards };
    }
  } else if (kind === 'slam') {
    w = style === 'comic' ? 280 : 240; h = style === 'comic' ? 124 : 96; dur = style === 'minimal' ? 0.34 : 0.52; anchorY = 0.85;
    const n = style === 'minimal' ? 4 : style === 'comic' ? 12 : 8;
    const puffs = [];
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      puffs.push({ x: side * rand(8, 28), y: -rand(2, 10), vx: side * rand(80, 240), vy: -rand(35, 160), r: rand(3.2, style === 'comic' ? 7.8 : 5.5), c: any(style === 'comic' ? ['#FFF7D6', '#FFE066', '#FFFFFF'] : ['#F2ECE4', '#E6DDD1', '#FFFFFF']) });
    }
    const rays = style === 'comic' ? Array.from({ length: 8 }, (_, i) => ({ a: -Math.PI + 0.22 + (i / 7) * (Math.PI - 0.44), r1: rand(46, 86), c: i % 2 ? '#141418' : '#FFE600' })) : [];
    items = { puffs, rays, ring: style !== 'minimal', stamp: style === 'comic' && extra.hard ? any([L('咚!', 'THUD!'), L('嘭!', 'BAM!')]) : null };
  } else if (kind === 'wall') {
    w = style === 'comic' ? 150 : 120; h = style === 'comic' ? 150 : 120; dur = 0.34;
    const dir = extra.dir || 1, n = style === 'minimal' ? 3 : 8, sparks = [];
    for (let i = 0; i < n; i++) {
      sparks.push({ x: 0, y: rand(-18, 18), vx: dir * rand(70, 210), vy: rand(-140, 140), r: rand(2.2, style === 'comic' ? 4.8 : 4), c: any(style === 'comic' ? ['#FFE600', '#FF5733', '#FFFFFF'] : ['#FFFFFF', '#D9F4FF', '#FFE066']) });
    }
    const rays = style === 'comic' ? Array.from({ length: 6 }, (_, i) => ({ a: (dir > 0 ? 0 : Math.PI) + (-0.9 + (i / 5) * 1.8), r1: rand(34, 62), c: i % 2 ? '#141418' : '#FFE600' })) : [];
    items = { sparks, rays, dir };
  } else if (kind === 'hit') {
    w = style === 'comic' ? 190 : 150; h = style === 'comic' ? 155 : 130; dur = 0.46;
    const sparks = [];
    for (let i = 0; i < (style === 'minimal' ? 4 : 10); i++) {
      const a = (i / 10) * Math.PI * 2 + rand(-0.18, 0.18), sp = rand(95, 225);
      sparks.push({ x: 0, y: 0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: rand(2.5, 5), c: any(['#FFE600', '#FF5733', '#FFFFFF']) });
    }
    const rays = style === 'comic' ? Array.from({ length: 8 }, (_, i) => ({ a: (i / 8) * Math.PI * 2 + 0.2, r1: rand(44, 72), c: i % 2 ? '#141418' : '#FFE600' })) : [];
    items = { sparks, rays, ring: style !== 'minimal', stamp: style === 'comic' ? L('砰!', 'BONK!') : null };
  } else if (kind === 'love') {
    w = 130; h = 110; dur = 0.72;
    const glyphs = [];
    const syms = extra.combo >= 4 ? ['♥', '♪', '★', '♥'] : ['♥', '♪', '✦'];
    for (let i = 0; i < (style === 'minimal' ? 2 : syms.length); i++) {
      glyphs.push({ x: rand(-26, 26), y: rand(6, 20), vx: rand(-26, 26), vy: -rand(45, 78), s: syms[i], c: syms[i] === '♥' ? '#FF5E7E' : syms[i] === '★' ? '#FFB800' : '#FF9500' });
    }
    items = { glyphs };
  } else if (kind === 'dizzy') {
    w = 130; h = 68; dur = 0.95;
    items = { stars: [0, 2.09, 4.18] };
  } else if (kind === 'dust') {
    w = 96; h = 56; dur = 0.28;
    const puffs = Array.from({ length: style === 'minimal' ? 2 : 4 }, () => ({ x: rand(-8, 8), y: rand(-4, 4), vx: (extra.dir || 1) * rand(25, 80), vy: -rand(15, 55), r: rand(2.2, 4.4), c: '#F2ECE4' }));
    items = { puffs };
  } else if (kind === 'zzz') {
    w = 72; h = 72; dur = 1.4;
    items = { z: true };
  } else if (kind === 'sweat') {
    w = 54; h = 76; dur = 0.68; anchorY = 0.28;
    items = { dir: extra.dir || 1 };
  } else if (kind === 'spark') {
    w = 132; h = 86; dur = 0.31; anchorY = 0.82;
    items = Array.from({ length: style === 'minimal' ? 3 : 7 }, (_, i) => ({
      vx: (extra.dir || 1) * rand(36, 185), vy: -rand(60, 170), smoke: i % 3 === 0,
    }));
  } else if (kind === 'wind') {
    w = 196; h = 196; dur = 0.24;
    items = { angle: Math.atan2(-(extra.vy ?? 0), -(extra.vx ?? 1)) };
  } else if (kind === 'question') {
    w = 68; h = 74; dur = 0.72;
    items = { glyph: extra.glyph ?? any(['?', '!']) };
  } else if (kind === 'crown_pop') {
    w = 116; h = 116; dur = 0.48;
  } else if (kind === 'splash') {
    w = 152; h = 96; dur = 0.45; anchorY = 0.78;
    const dir = extra.dir || 0, n = style === 'minimal' ? 4 : 8, drops = [];
    for (let i = 0; i < n; i++) {
      const side = dir || (i % 2 ? 1 : -1);
      drops.push({
        vx: side * rand(45, 195) + rand(-35, 35),
        vy: -rand(85, 205),
        r: rand(2.3, style === 'comic' ? 4.8 : 4.1),
        c: any(['#5AC8FA', '#9EE6FF', '#FFFFFF']),
      });
    }
    items = { drops, ring: style !== 'minimal' };
  } else if (kind === 'bubble_pop') {
    w = 108; h = 108; dur = 0.46; anchorY = 0.55;
    const drops = Array.from({ length: style === 'minimal' ? 4 : 7 }, (_, i) => ({
      a: (i / 7) * Math.PI * 2 + rand(-0.22, 0.22),
      sp: rand(48, 115),
      r: rand(1.8, 3.6),
      c: style === 'pastel' ? any(['#FF8FAB', '#72EFDD', '#FFE66D', '#FFFFFF']) : any(['#BEEFFF', '#FFFFFF', '#FFE38C']),
    }));
    items = { drops };
  } else if (kind === 'steam') {
    w = 96; h = 92; dur = 0.96; anchorY = 0.84;
    const wisps = [-14, 0, 14].map((ox, i) => ({ ox, phase: i * 2.1, h: rand(34, 52) }));
    items = { wisps };
  } else if (kind === 'juice') {
    w = 116; h = 96; dur = 0.42; anchorY = 0.62;
    const n = style === 'minimal' ? 4 : 8;
    const drops = Array.from({ length: n }, (_, i) => {
      const a = -Math.PI + (i / Math.max(1, n - 1)) * Math.PI * 1.15 - 0.08 + rand(-0.18, 0.18);
      const sp = rand(65, 165);
      return {
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - rand(25, 65),
        r: rand(2.1, style === 'comic' ? 4.4 : 3.7),
        c: i === 0 ? '#6BCB4B' : any(['#FF9F1C', '#FFB830', '#FFE66D']),
      };
    });
    items = { drops, ring: style !== 'minimal' };
  } else if (kind === 'bolt') {
    w = 104; h = 96; dur = 0.78; anchorY = 0.7;
    items = { bolts: [-20, 0, 20] };
  }
  const scr = normScr(extra.scr ?? space?.id);
  const sc = screenOf(scr);
  const ox = clamp((!isOnsen && style === 'pixel') ? snapPixel(cx - w / 2) : cx - w / 2, 0, Math.max(0, sc.w - w));
  const oy = clamp((!isOnsen && style === 'pixel') ? snapPixel(cy - h * anchorY) : cy - h * anchorY, 0, Math.max(0, sc.h - h));
  let slot = (isOnsen ? FX_SLOTS.find(s => !fxBursts.some(b => b.slot === s) && !capturedLayers.has(s)) : null)
    || FX_SLOTS.find(s => !fxBursts.some(b => b.slot === s));
  if (!slot) {
    const transient = name => name === 'wind' || name === 'dust' || name === 'spark' || name === 'splash' || name === 'steam' || name === 'bubble_pop' || name === 'juice' || name === 'bolt';
    const replace = isOnsen
      ? fxBursts.findIndex(b => !isOnsenKind(b.kind))
      : fxBursts.findIndex(b => !isOnsenKind(b.kind) && (now - b.start >= b.dur || transient(b.kind)));
    if (replace < 0) return;
    slot = fxBursts.splice(replace, 1)[0].slot;
  }
  fxBursts.push({ slot, scr, kind, style: isOnsen ? 'rich' : style, x: ox, y: oy, w, h, lx: cx - ox, ly: cy - oy, start: now, dur, items, drawn: false });
}

function clearAllFx(keepOnsen = false) {
  fxNextDraw = 0;
  if (!keepOnsen) {
    fxBursts.length = 0;
    for (const s of FX_SLOTS) setLayer(s, null);
    return;
  }
  for (let i = fxBursts.length - 1; i >= 0; i--) {
    if (!isOnsenKind(fxBursts[i].kind)) {
      const s = fxBursts[i].slot;
      fxBursts.splice(i, 1);
      if (!fxBursts.some(b => b.slot === s)) setLayer(s, null);
    }
  }
  for (const s of FX_SLOTS) {
    if (!fxBursts.some(b => b.slot === s)) setLayer(s, null);
  }
}

function stepFx() {
  if (!fxBursts.length) { fxNextDraw = 0; return 1000; }
  const lowPower = !space || space.full || space.saver || space.idle;
  if (lowPower && fxBursts.every(b => isOnsenKind(b.kind) && b.drawn && liveLayers.has(b.slot))) {
    return 1000;
  }
  if (now < fxNextDraw) return Math.max(8, (fxNextDraw - now) * 1000);
  fxNextDraw = now + 0.016; // 特效绘制上限锁定 60 FPS，不随 200Hz 重复重绘矢量画布
  for (let i = fxBursts.length - 1; i >= 0; i--) {
    const b = fxBursts[i], el = now - b.start, isOnsen = isOnsenKind(b.kind);
    if (isOnsen ? (!onsenActive || !onsenPool) : (el / b.dur >= 1)) {
      setLayer(b.slot, null);
      fxBursts.splice(i, 1);
      continue;
    }
    const t = isOnsen ? 0 : el / b.dur;
    const draw = [], fade = 1 - t, { lx, ly, items } = b;
    if (b.style === 'pixel') drawPixelFx(draw, b, t);
    else if (b.style === 'pastel' && items.bits) drawCandyFx(draw, b, t);
    else if (b.kind === 'break') {
      if (b.style === 'comic') {
        // 1. 首帧动漫冲击闪光（贴合破口向下半扇炸开，绝不在屏幕上沿被裁平）
        if (t < 0.28) {
          const ft = t / 0.28, pop = Math.sin(ft * Math.PI);
          const ro = 24 + ease(Math.min(1, ft * 1.6)) * 52, ri = ro * 0.44;
          const ry = Math.min(ro * 0.72, Math.max(22, ly - 6));
          draw.push(`poly ${n1(Math.max(1.2, 4.4 * pop))} #141418 ${starPts(lx, ly + 4, 12, ro * 1.15, ry * 1.08, ri * 1.15, ry * 0.48, 0.1, items.starJitter, 5)}`);
          draw.push(`poly ${n1(Math.max(0.8, 2.8 * pop))} #FFE600 ${starPts(lx, ly + 4, 12, ro, ry, ri, ry * 0.44, 0.1, items.starJitter, 6)}`);
          if (ft < 0.65) draw.push(`circle ${n1(lx)} ${n1(ly + 4)} ${n1(16 * (1 - ft / 0.65))} #FFFFFF`);
        }
        // 1b. 向下扩散的半弧动漫冲击波
        if (t < 0.46) {
          const rt = t / 0.46, rx = 18 + ease(rt) * 76, ry = 14 + ease(rt) * 58, lw = Math.max(0.8, 4.4 * (1 - rt));
          const wave = arcPts(lx, ly + 2, rx, ry, 0.05, Math.PI - 0.05, 16);
          draw.push(`poly ${n1(lw + 2.2 * (1 - rt))} #141418 ${wave}`);
          draw.push(`poly ${n1(lw)} #FFE600 ${wave}`);
        }
        // 2. 漫画放射集中线（向外高速划出并收细）
        if (t < 0.56) {
          for (const sl of items.speedLines) {
            const st = clamp((t - sl.delay) / 0.5, 0, 1);
            if (st <= 0 || st >= 1) continue;
            const head = sl.r0 + ease(Math.min(1, st * 1.7)) * (sl.r1 - sl.r0);
            const tail = sl.r0 + ease(Math.max(0, (st - 0.18) / 0.82)) * (sl.r1 - sl.r0);
            const lw = sl.w * (1 - st * 0.72);
            if (head - tail < 3 || lw < 0.6) continue;
            draw.push(`line ${n1(lx + Math.cos(sl.a) * tail)} ${n1(Math.max(4, ly + Math.sin(sl.a) * tail))} ${n1(lx + Math.cos(sl.a) * head)} ${n1(Math.max(4, ly + Math.sin(sl.a) * head))} ${n1(lw)} ${sl.c}`);
          }
        }
        // 3. 粗墨线动漫闪电裂纹（黑底 + 亮黄/白芯，深浅壁纸皆高对比）
        if (t < 0.82) {
          const grow = Math.min(1, t * 5.2), cf = 1 - Math.max(0, (t - 0.42) / 0.4);
          for (const cr of items.cracks) {
            const coords = cr.pts.map(([px, py]) => `${n1(lx + px * grow)} ${n1(ly + py * grow)}`).join(' ');
            const lw = cr.w * cf;
            if (lw < 0.5) continue;
            draw.push(`poly ${n1(lw + 2.4 * cf)} #141418 ${coords}`);
            draw.push(`poly ${n1(lw)} ${cr.c} ${coords}`);
          }
        }
        // 4. 粗墨边漫画方块碎块 + 四角动漫星芒
        for (const s of items.chunks) {
          const sx = lx + s.x + s.vx * el, sy = ly + s.y + s.vy * el + 520 * el * el;
          const sr = s.r * (1 - t * 0.85);
          if (sr < 1.4 || sx < -10 || sx > b.w + 10 || sy > b.h + 10) continue;
          const bw = sr * 1.9, bh = sr * 1.45;
          draw.push(`rect ${n1(sx - bw / 2 - 1.4)} ${n1(sy - bh / 2 - 1.4)} ${n1(bw + 2.8)} ${n1(bh + 2.8)} 2 #141418`);
          draw.push(`rect ${n1(sx - bw / 2)} ${n1(sy - bh / 2)} ${n1(bw)} ${n1(bh)} 1.2 ${s.c}`);
        }
        for (const sp of items.sparkles) {
          const st = clamp((t - sp.delay) / 0.52, 0, 1);
          if (st <= 0 || st >= 1) continue;
          const sr = sp.r * Math.sin(st * Math.PI);
          const dist = sp.dist * (0.55 + 0.45 * ease(st));
          drawSparkle4(draw, lx + Math.cos(sp.a) * dist, ly + Math.sin(sp.a) * dist, sr, sp.c, '#141418');
        }
        // 5. 弹性弹出的动漫拟声词锯齿冲击徽章
        if (items.stamp && t >= 0.02 && t < 0.78) {
          const bt = (t - 0.02) / 0.76;
          const sc = bt < 0.18 ? (0.35 + ease(bt / 0.18) * 0.82)
            : bt < 0.34 ? (1.17 - ((bt - 0.18) / 0.16) * 0.17)
            : bt < 0.74 ? 1.0
            : Math.max(0, 1 - (bt - 0.74) / 0.26);
          const bx = clamp(lx + items.badgeOffX, 64, b.w - 64);
          const by = clamp(ly + 66 - ease(Math.min(1, bt * 2.6)) * 12, 36, b.h - 34);
          drawComicBadge(draw, bx, by, items.stamp, sc);
        }
      } else if (b.style === 'glass') {
        // 破玻璃：冲击白光 + 向下半弧冲击波 + 蛛网双色裂纹 + 旋转尖角玻璃碎片 + 晶芒
        const grow = Math.min(1, t * 5.0);
        if (t < 0.16) {
          const ft = 1 - t / 0.16;
          draw.push(`circle ${n1(lx)} ${n1(ly + 2)} ${n1(13 * ft)} #FFFFFF`);
        }
        if (t < 0.46) {
          const rt = t / 0.46, rx = 14 + ease(rt) * 72, ry = 10 + ease(rt) * 52, lw = Math.max(0.7, 3.4 * (1 - rt));
          draw.push(`poly ${n1(lw + 1.2)} #1D2D3D ${arcPts(lx + 1, ly + 2, rx, ry, 0.04, Math.PI - 0.04, 16)}`);
          draw.push(`poly ${n1(lw)} #D9F4FF ${arcPts(lx, ly + 1, rx, ry, 0.04, Math.PI - 0.04, 16)}`);
        }
        if (t < 0.88) {
          const cf = 1 - Math.max(0, (t - 0.46) / 0.42);
          // 蛛网环向横裂纹
          for (const web of items.webs) {
            if (web.length < 2) continue;
            const sh = web.map(([px, py]) => `${n1(lx + px * grow + 1)} ${n1(ly + py * grow + 1)}`).join(' ');
            const fg = web.map(([px, py]) => `${n1(lx + px * grow)} ${n1(ly + py * grow)}`).join(' ');
            draw.push(`poly ${n1(Math.max(0.5, 1.5 * cf))} #1D2D3D ${sh}`);
            draw.push(`poly ${n1(Math.max(0.4, 1.0 * cf))} #CFF0FF ${fg}`);
          }
          // 主放射裂纹
          for (const cr of items.cracks) {
            const sh = cr.pts.map(([px, py]) => `${n1(lx + px * grow + 1.1)} ${n1(ly + py * grow + 1.1)}`).join(' ');
            const fg = cr.pts.map(([px, py]) => `${n1(lx + px * grow)} ${n1(ly + py * grow)}`).join(' ');
            draw.push(`poly ${n1(Math.max(0.7, (cr.w + 1.1) * cf))} #1D2D3D ${sh}`);
            draw.push(`poly ${n1(Math.max(0.5, cr.w * cf))} ${cr.c} ${fg}`);
          }
        }
        for (const s of items.shards) {
          const sx = lx + s.x + s.vx * el, sy = ly + s.y + s.vy * el + 490 * el * el;
          const sr = s.r * (1 - t * 0.8);
          if (sr < 1.1 || sx < -10 || sx > b.w + 10 || sy > b.h + 10) continue;
          const ang = s.ang + s.vr * el;
          draw.push(`poly ${n1(Math.max(0.7, sr * 0.28))} #1D2D3D ${shardTri(sx + 0.9, sy + 0.9, sr, ang, s.aspect)}`);
          draw.push(`poly ${n1(Math.max(0.6, sr * 0.24))} ${s.c} ${shardTri(sx, sy, sr, ang, s.aspect)}`);
        }
        for (const g of items.glints) {
          const gt = clamp((t - g.delay) / 0.36, 0, 1);
          if (gt <= 0 || gt >= 1) continue;
          drawSparkle4(draw, lx + g.x, ly + g.y, g.r * Math.sin(gt * Math.PI), '#FFFFFF');
        }
      } else {
        // minimal 极简破屏：利落向下半弧 + 双色细裂纹 + 少量微碎屑
        const grow = Math.min(1, t * 4.8);
        if (t < 0.45) {
          const rt = t / 0.45, rx = 10 + ease(rt) * 48, ry = 8 + ease(rt) * 34;
          draw.push(`poly ${n1(Math.max(0.6, 2.4 * (1 - rt)))} #26303C ${arcPts(lx + 0.8, ly + 1, rx, ry, 0.06, Math.PI - 0.06, 14)}`);
          draw.push(`poly ${n1(Math.max(0.5, 1.8 * (1 - rt)))} #FFFFFF ${arcPts(lx, ly, rx, ry, 0.06, Math.PI - 0.06, 14)}`);
        }
        if (t < 0.8) {
          const cf = 1 - Math.max(0, (t - 0.38) / 0.42);
          for (const cr of items.cracks) {
            const sh = cr.pts.map(([px, py]) => `${n1(lx + px * grow + 0.8)} ${n1(ly + py * grow + 0.8)}`).join(' ');
            const fg = cr.pts.map(([px, py]) => `${n1(lx + px * grow)} ${n1(ly + py * grow)}`).join(' ');
            draw.push(`poly ${n1(Math.max(0.5, 1.8 * cf))} #26303C ${sh}`);
            draw.push(`poly ${n1(Math.max(0.4, 1.2 * cf))} ${cr.c} ${fg}`);
          }
        }
        for (const s of items.shards) {
          const sx = lx + s.x + s.vx * el, sy = ly + s.y + s.vy * el + 430 * el * el, sr = s.r * fade;
          if (sr >= 0.8 && sx >= -6 && sx <= b.w + 6 && sy <= b.h + 6) draw.push(`poly ${n1(Math.max(0.6, sr * 0.35))} ${s.c} ${shardTri(sx, sy, sr, s.ang + s.vr * el, s.aspect)}`);
        }
      }
    } else if (b.kind === 'slam') {
      const gy = b.h - 16;
      if (items.ring && t < 0.48) {
        const rt = t / 0.48, rx = 14 + ease(rt) * 66, ry = 10 + ease(rt) * 34;
        const wave = arcPts(lx, gy, rx, ry, -Math.PI + 0.06, -0.06, 14);
        if (b.style === 'comic') draw.push(`poly ${n1(Math.max(1.0, 5.0 * (1 - rt)))} #141418 ${wave}`);
        draw.push(`poly ${n1(Math.max(0.7, 3.2 * (1 - rt)))} ${b.style === 'comic' ? '#FFE600' : '#FFF4D6'} ${wave}`);
      }
      if (b.style === 'comic' && t < 0.42) {
        const rt = t / 0.42;
        for (const ray of items.rays) {
          const h1 = 16 + ease(Math.min(1, rt * 1.6)) * ray.r1, t1 = 14 + ease(Math.max(0, (rt - 0.2) / 0.8)) * ray.r1;
          if (h1 - t1 > 3) draw.push(`line ${n1(lx + Math.cos(ray.a) * t1)} ${n1(gy + Math.sin(ray.a) * t1)} ${n1(lx + Math.cos(ray.a) * h1)} ${n1(gy + Math.sin(ray.a) * h1)} ${n1(Math.max(0.8, 3 * (1 - rt)))} ${ray.c}`);
        }
      }
      for (const p of items.puffs) {
        const px = lx + p.x + p.vx * el, py = gy + p.y + p.vy * el + 270 * el * el, r = p.r * fade;
        if (r >= 0.8) {
          if (b.style === 'comic') draw.push(`circle ${n1(px)} ${n1(py)} ${n1(r + 1.4)} #141418`);
          draw.push(`circle ${n1(px)} ${n1(py)} ${n1(r)} ${p.c}`);
        }
      }
      if (items.stamp && t < 0.68) {
        const bt = t / 0.68;
        const sc = bt < 0.2 ? (0.4 + ease(bt / 0.2) * 0.72) : bt < 0.72 ? 0.96 : Math.max(0, 1 - (bt - 0.72) / 0.28);
        drawComicBadge(draw, clamp(lx, 56, b.w - 56), clamp(gy - 52 - ease(Math.min(1, bt * 2)) * 10, 30, gy - 22), items.stamp, sc * 0.86, '#FFE600', '#FF6B2B');
      }
    } else if (b.kind === 'wall' || b.kind === 'hit') {
      if (items.ring && t < 0.52) {
        const rt = t / 0.52;
        if (b.style === 'comic') draw.push(`ring ${n1(lx)} ${n1(ly)} ${n1(8 + ease(rt) * 44)} ${n1(Math.max(1.0, 4.6 * (1 - rt)))} 1 #141418`);
        draw.push(`ring ${n1(lx)} ${n1(ly)} ${n1(8 + ease(rt) * 42)} ${n1(Math.max(0.7, 3.0 * (1 - rt)))} 1 #FFE600`);
      }
      if (items.rays?.length && t < 0.5) {
        const rt = t / 0.5;
        for (const ray of items.rays) {
          const h1 = 8 + ease(Math.min(1, rt * 1.6)) * ray.r1, t1 = 6 + ease(Math.max(0, (rt - 0.2) / 0.8)) * ray.r1;
          if (h1 - t1 > 2) draw.push(`line ${n1(lx + Math.cos(ray.a) * t1)} ${n1(ly + Math.sin(ray.a) * t1)} ${n1(lx + Math.cos(ray.a) * h1)} ${n1(ly + Math.sin(ray.a) * h1)} ${n1(Math.max(0.8, 2.8 * (1 - rt)))} ${ray.c}`);
        }
      }
      for (const s of items.sparks) {
        const sx = lx + s.x + s.vx * el, sy = ly + s.y + s.vy * el, r = s.r * fade;
        if (r >= 0.8) {
          if (b.style === 'comic') draw.push(`circle ${n1(sx)} ${n1(sy)} ${n1(r + 1.3)} #141418`);
          draw.push(`circle ${n1(sx)} ${n1(sy)} ${n1(r)} ${s.c}`);
        }
      }
      if (items.stamp && t < 0.72) {
        const bt = t / 0.72;
        const sc = bt < 0.2 ? (0.4 + ease(bt / 0.2) * 0.72) : bt < 0.72 ? 0.96 : Math.max(0, 1 - (bt - 0.72) / 0.28);
        drawComicBadge(draw, clamp(lx, 52, b.w - 52), clamp(ly - 8 - ease(Math.min(1, bt * 2)) * 8, 28, b.h - 28), items.stamp, sc * 0.84, '#FFE600', '#FF3B30');
      }
    } else if (b.kind === 'love') {
      for (const g of items.glyphs) {
        const gx = lx + g.x + g.vx * el, gy = ly + g.y + g.vy * el, sz = 14 * (0.65 + 0.55 * fade);
        if (sz >= 7) draw.push(`text ${n1(gx - 12)} ${n1(gy - 12)} 24 24 ${n1(sz)} c ${g.c} ${g.s}`);
      }
    } else if (b.kind === 'dizzy') {
      const ang = el * 7.5;
      for (const a0 of items.stars) {
        const a = ang + a0, sx = lx + Math.cos(a) * 34, sy = ly + Math.sin(a) * 11, sz = 11 + Math.sin(a) * 2.5;
        draw.push(`text ${n1(sx - 10)} ${n1(sy - 10)} 20 20 ${n1(sz * (0.4 + 0.6 * fade))} c #FFB800 ★`);
      }
    } else if (b.kind === 'dust') {
      for (const p of items.puffs) {
        const px = lx + p.x + p.vx * el, py = ly + p.y + p.vy * el, r = p.r * fade;
        if (r >= 0.7) draw.push(`circle ${n1(px)} ${n1(py)} ${n1(r)} ${p.c}`);
      }
    } else if (b.kind === 'sweat') {
      const x = lx + items.dir * Math.sin(t * Math.PI) * 6, y = ly + t * t * 38;
      const r = 5 * Math.sin(Math.PI * Math.min(0.99, t * 0.8 + 0.18));
      draw.push(`line ${n1(x)} ${n1(y - r * 1.6)} ${n1(x)} ${n1(y)} ${n1(r)} #68C9FF`,
        `circle ${n1(x)} ${n1(y)} ${n1(r)} #42AEF5`, `circle ${n1(x - r * 0.35)} ${n1(y - r * 0.4)} ${n1(r * 0.33)} #FFFFFF`);
    } else if (b.kind === 'spark') {
      for (const p of items) {
        const x = lx + p.vx * el, y = ly + p.vy * el + 115 * el * el;
        if (p.smoke) draw.push(`circle ${n1(x)} ${n1(y)} ${n1(1 + 5 * fade)} #FFFFFF`);
        else drawSparkle4(draw, x, y, 5 * fade, '#FFBD48');
      }
    } else if (b.kind === 'wind') {
      const c = Math.cos(items.angle), s = Math.sin(items.angle);
      for (const side of [-1, 0, 1]) {
        const pts = [];
        for (let j = 0; j <= 6; j++) {
          const dx = 6 + 45 * t + j * 7 * fade, dy = side * (13 + j * j * 0.24);
          pts.push(n1(lx + dx * c - dy * s), n1(ly + dx * s + dy * c));
        }
        draw.push(`poly ${n1(0.6 + 1.6 * fade)} ${side ? '#FFFFFF' : '#BEEFFF'} ${pts.join(' ')}`);
      }
    } else if (b.kind === 'question') {
      // text 原语不能旋转，用斜折线画问号或惊叹号。
      const x = lx + Math.sin(t * 5) * 4, y = ly - t * 16, k = 0.75 + 0.4 * fade;
      const shape = items.glyph === '?' ? [[-6,-6], [-4,-10], [2,-11], [6,-8], [5,-3], [0,1], [0,4]] : [[0,-11], [0,4]];
      const pts = shape.map(([u, v]) => `${n1(x + (u - v * 0.24) * k)} ${n1(y + v * k)}`).join(' ');
      for (const [w, color] of [[6, '#624028'], [3, '#FFE686']]) {
        draw.push(`poly ${n1(w * k)} ${color} ${pts}`, `circle ${n1(x - 2.4 * k)} ${n1(y + 10 * k)} ${n1(w * k * 0.53)} ${color}`);
      }
    } else if (b.kind === 'crown_pop') {
      const r = 6 + 36 * (1 - fade * fade);
      draw.push(`ring ${n1(lx)} ${n1(ly)} ${n1(r)} ${n1(0.5 + 2.4 * fade)} 1 #FFC34D`);
      for (let j = 0; j < 5; j++) {
        const a = j * Math.PI * 0.4 + t;
        drawSparkle4(draw, lx + Math.cos(a) * r, ly + Math.sin(a) * r, 7 * fade, '#FFE38C');
      }
    } else if (b.kind === 'zzz') {
      const rise = t * 34, sz1 = 10 + t * 5, sz2 = 8 + t * 4;
      draw.push(`text ${n1(lx - 12 + Math.sin(t * 5) * 4)} ${n1(b.h - 24 - rise)} 24 20 ${n1(sz1)} c #FFFFFF Z`);
      if (t > 0.25) draw.push(`text ${n1(lx + 4 - Math.sin(t * 5) * 4)} ${n1(b.h - 14 - rise * 0.7)} 20 18 ${n1(sz2)} c #E3EDF8 z`);
    } else if (b.kind === 'splash') {
      if (items.ring && t < 0.55) {
        const rt = t / 0.55, rx = 10 + ease(rt) * 44, ry = 4 + ease(rt) * 14;
        const wave = arcPts(lx, ly + 6, rx, ry, 0.08, Math.PI - 0.08, 12);
        if (b.style === 'comic') draw.push(`poly ${n1(Math.max(0.9, 3.6 * (1 - rt)))} #141418 ${wave}`);
        draw.push(`poly ${n1(Math.max(0.6, 2.2 * (1 - rt)))} #8CE0FF ${wave}`);
      }
      for (const d of items.drops) {
        const dx = lx + d.vx * el, dy = ly + d.vy * el + 340 * el * el, r = d.r * (0.35 + 0.65 * fade);
        if (r < 0.9 || dx < -8 || dx > b.w + 8 || dy > b.h + 8) continue;
        if (b.style === 'comic') draw.push(`circle ${n1(dx)} ${n1(dy)} ${n1(r + 1.1)} #141418`);
        draw.push(`circle ${n1(dx)} ${n1(dy)} ${n1(r)} ${d.c}`,
          `circle ${n1(dx - r * 0.28)} ${n1(dy - r * 0.3)} ${n1(r * 0.34)} #FFFFFF`);
      }
    } else if (b.kind === 'bubble_pop') {
      if (t < 0.26) {
        const bt = t / 0.26, r = 10 + ease(bt) * 14, lw = Math.max(0.8, 2.6 * (1 - bt * 0.5));
        const ringColor = b.style === 'pastel' ? '#72EFDD' : '#8CE0FF';
        if (b.style === 'comic') draw.push(`ring ${n1(lx)} ${n1(ly)} ${n1(r)} ${n1(lw + 1.4)} 1 #141418`);
        draw.push(`ring ${n1(lx)} ${n1(ly)} ${n1(r)} ${n1(lw)} 1 ${ringColor}`);
        draw.push(`poly ${n1(Math.max(0.8, 1.8 * (1 - bt * 0.4)))} #FFFFFF ${arcPts(lx, ly, r * 0.68, r * 0.68, -2.5, -1.2, 6)}`);
        draw.push(`circle ${n1(lx + 2)} ${n1(ly + 1)} ${n1(Math.max(1.5, 4.2 * (1 - bt * 0.3)))} #FFB84D`);
      }
      if (t >= 0.2) {
        const pt = (t - 0.2) / 0.8, pfade = 1 - pt;
        for (const d of items.drops) {
          const dist = 12 + d.sp * (pt * 0.42);
          const dx = lx + Math.cos(d.a) * dist, dy = ly + Math.sin(d.a) * dist + 18 * pt * pt;
          const r = d.r * pfade;
          if (r >= 0.8) {
            if (b.style === 'comic') draw.push(`circle ${n1(dx)} ${n1(dy)} ${n1(r + 1)} #141418`);
            draw.push(`circle ${n1(dx)} ${n1(dy)} ${n1(r)} ${d.c}`);
          }
        }
        if (pt < 0.72) {
          const sr = 6.2 * Math.sin((pt / 0.72) * Math.PI);
          drawSparkle4(draw, lx - 14 - pt * 10, ly - 12 - pt * 8, sr, b.style === 'pastel' ? '#FF8FAB' : '#FFFFFF', b.style === 'comic' ? '#141418' : null);
          drawSparkle4(draw, lx + 15 + pt * 10, ly - 8 - pt * 10, sr * 0.85, '#FFE38C', b.style === 'comic' ? '#141418' : null);
        }
      }
    } else if (b.kind === 'steam') {
      const env = Math.sin(t * Math.PI);
      const lw = Math.max(0.7, (b.style === 'minimal' ? 1.8 : 2.8) * env);
      const col = b.style === 'pastel' ? '#FFD6E0' : '#EEF6FF';
      for (const wisp of items.wisps) {
        const pts = [];
        for (let j = 0; j <= 4; j++) {
          const px = lx + wisp.ox + Math.sin(t * 5 + wisp.phase + j * 0.8) * (4.5 * fade);
          const py = ly - t * 24 - (j / 4) * wisp.h;
          pts.push(`${n1(px)} ${n1(py)}`);
        }
        if (b.style === 'comic') draw.push(`poly ${n1(lw + 1.4)} #141418 ${pts.join(' ')}`);
        draw.push(`poly ${n1(lw)} ${col} ${pts.join(' ')}`);
      }
    } else if (b.kind === 'onsen_back') {
      // 3D 桧木柚子温泉后景层（onsen.png 1×4 精灵表 cell 0/2：桶后壁 + 发光乳白浅碧暖泉 + 水豚背后轻蒸汽）
      const pw = items.poolW, ph = items.poolH, padTop = items.steamPad || 24;
      const waterY = padTop + ph - items.baseOff - items.waterH;
      draw.push(`sprite 0 ${n1(padTop)} ${n1(pw)} ${n1(ph)} 1 4 ${items.cell} onsen.png`);
      // 水面柔和呼吸微澜线
      const wavePts = [];
      const inset = pw * 0.14;
      for (let s = 0; s <= 10; s++) {
        const px = inset + (s / 10) * (pw - inset * 2);
        const py = waterY - 4 + Math.sin(el * 2.1 + s * 0.9) * 0.85;
        wavePts.push(`${n1(px)} ${n1(py)}`);
      }
      draw.push(`poly 1.2 #FFFFFF68 ${wavePts.join(' ')}`);
      // 水豚背后缓缓升起的 2–3 缕暖白蒸汽
      const wispCount = pw >= 230 ? 3 : 2;
      for (let wi = 0; wi < wispCount; wi++) {
        const phase = (el * 0.36 + wi * 0.37) % 1;
        const baseX = pw * (wispCount === 3 ? (0.24 + wi * 0.26) : (0.31 + wi * 0.38));
        const wh = 16 + (wi % 2) * 8;
        const pts = [];
        for (let j = 0; j <= 4; j++) {
          const jt = j / 4;
          const sx = baseX + Math.sin(el * 1.6 + wi * 2.1 + jt * 3.1) * 3.2;
          const sy = padTop + 10 - phase * 12 - jt * wh;
          pts.push(`${n1(sx)} ${n1(Math.max(2, sy))}`);
        }
        draw.push(`poly 2.2 #FFFFFF38 ${pts.join(' ')}`);
      }
    } else if (b.kind === 'onsen_front') {
      // 3D 桧木柚子温泉前景层（onsen.png 1×4 cell 1/3：半透明水下浸润层 + 3D 桶腹 + 双竹铜箍 + 水波纹 + 水面柚子 + 拖拽白手套）
      const pw = items.poolW, ph = items.poolH;
      const inGlove = !!onsenGrab?.dragged && Number.isFinite(onsenGrab.curX) && Number.isFinite(onsenGrab.curY);
      const gs = 50;
      let bx = 0, by = 0, drawX = b.x, drawY = b.y, drawW = b.w, drawH = b.h, gx = 0, gy = 0;
      if (inGlove) {
        const px = onsenGrab.curX, py = onsenGrab.curY;
        const gL = px - gs * 0.45 - 2, gT = py - gs * 0.84 - 2;
        const gR = px + gs * 0.55 + 2, gB = py + gs * 0.16 + 2;
        drawX = Math.min(b.x, gL);
        drawY = Math.min(b.y, gT);
        drawW = Math.ceil(Math.max(b.x + b.w, gR) - drawX);
        drawH = Math.ceil(Math.max(b.y + b.h, gB) - drawY);
        bx = b.x - drawX;
        by = b.y - drawY;
        gx = px - drawX - gs * 0.45;
        gy = py - drawY - gs * 0.84;
      }
      // 1. 半透明水下浸润层 + 3D 桧木前桶壁 + 双道竹铜箍 + 贴地底影
      draw.push(`sprite ${n1(bx)} ${n1(by)} ${n1(pw)} ${n1(ph)} 1 4 ${items.cell} onsen.png`);
      const waterLocalY = by + ph - items.baseOff - items.waterH;
      // 2. 每只泡汤水豚胸口呼吸水波纹（在前壁之上、水面处）
      const bathers = pets.filter(p => p.inOnsen && !p.removed && !p.grab && sameScr(p, b));
      for (let bi = 0; bi < bathers.length; bi++) {
        const p = bathers[bi];
        const px = bx + (p.x - b.x);
        const rw = clamp(p.half * 0.72, 16, 30);
        const breath = Math.sin(el * 2.4 + p.i * 1.4) * 0.7;
        const wy = waterLocalY + 0.6 + breath;
        draw.push(`poly 1.5 #FFFFFFB8 ${arcPts(px, wy, rw, 2.8, 0.22, Math.PI - 0.22, 10)}`);
        draw.push(`poly 1.1 #C8F6FF78 ${arcPts(px, wy + 2.0, rw * 1.18, 3.6, 0.34, Math.PI - 0.34, 10)}`);
      }
      // 3. 水面漂浮小柚子（orange.png 必须在前桶壁之后绘制，完整浮在左右桶肩水面！）
      const cCount = items.citrusCount || 2;
      const citrusXs = cCount >= 2 ? [pw * 0.16, pw * 0.84] : [pw * 0.84];
      for (let ci = 0; ci < citrusXs.length; ci++) {
        const cs = ci === 0 ? clamp(pw * 0.072, 12.5, 16) : clamp(pw * 0.065, 11.5, 14.5);
        const bob = Math.sin(el * 1.85 + ci * 2.2) * 1.05;
        const cx = bx + citrusXs[ci], cy = waterLocalY - 0.8 + bob;
        draw.push(`sprite ${n1(cx - cs * 0.5)} ${n1(cy - cs * 0.45)} ${n1(cs)} ${n1(cs)} 1 1 0 orange.png`);
        draw.push(`line ${n1(cx - cs * 0.58)} ${n1(cy + cs * 0.27)} ${n1(cx + cs * 0.58)} ${n1(cy + cs * 0.27)} 1.2 #FFFFFFB8`);
      }
      // 4. 整桶拖拽白手套抓握帧
      if (inGlove) {
        draw.push(`sprite ${n1(gx)} ${n1(gy)} ${gs} ${gs} 2 2 1 glove.png`);
      }
      setLayer(b.slot, { x: drawX, y: drawY, w: drawW, h: drawH, hit: true, draw }, b.scr);
      b.drawn = liveLayers.has(b.slot);
      continue;
    } else if (b.kind === 'bolt') {
      const fadeB = 1 - t;
      for (let k = 0; k < items.bolts.length; k++) {
        const bx = lx + items.bolts[k] + Math.sin(t * 9 + k) * 4;
        const by = ly - t * 34 - k * 4;
        const sc = 0.7 + 0.45 * fadeB;
        draw.push(`poly ${n1(Math.max(0.8, 2.6 * fadeB))} #FFE600 ${n1(bx + 2 * sc)} ${n1(by - 8 * sc)} ${n1(bx - 4 * sc)} ${n1(by)} ${n1(bx + 1 * sc)} ${n1(by)} ${n1(bx - 3 * sc)} ${n1(by + 8 * sc)}`);
        drawSparkle4(draw, bx, by - 4, 4.8 * fadeB, '#FFFFFF');
      }
    } else if (b.kind === 'juice') {
      if (items.ring && t < 0.45) {
        const rt = t / 0.45, r = 7 + ease(rt) * 28, lw = Math.max(0.7, 2.5 * (1 - rt));
        if (b.style === 'comic') draw.push(`ring ${n1(lx)} ${n1(ly)} ${n1(r)} ${n1(lw + 1.2)} 1 #141418`);
        draw.push(`ring ${n1(lx)} ${n1(ly)} ${n1(r)} ${n1(lw)} 1 ${b.style === 'pastel' ? '#FFE66D' : '#FFB830'}`);
      }
      for (const d of items.drops) {
        const dx = lx + d.vx * el, dy = ly + d.vy * el + 310 * el * el, r = d.r * (0.35 + 0.65 * fade);
        if (r < 0.9 || dx < -8 || dx > b.w + 8 || dy > b.h + 8) continue;
        if (b.style === 'comic') draw.push(`circle ${n1(dx)} ${n1(dy)} ${n1(r + 1.1)} #141418`);
        draw.push(`circle ${n1(dx)} ${n1(dy)} ${n1(r)} ${d.c}`,
          `circle ${n1(dx - r * 0.28)} ${n1(dy - r * 0.28)} ${n1(r * 0.34)} #FFFFFF`);
      }
    }
    if (draw.length) {
      setLayer(b.slot, { x: b.x, y: b.y, w: b.w, h: b.h, hit: b.kind === 'onsen_front', draw }, b.scr);
      b.drawn = liveLayers.has(b.slot);
    } else {
      setLayer(b.slot, null);
      b.drawn = false;
    }
  }
  if (!fxBursts.length) { fxNextDraw = 0; return 1000; }
  return fxBursts.every(b => b.kind === 'onsen_back' || b.kind === 'onsen_front') ? 66 : 16;
}

// ---------- 可追逐、可拨动的物理橘子（按宠物数动态最多 5 颗，严守总图层 <= 15/16） ----------
const TOY_SLOTS = ['toy0', 'toy1', 'toy2', 'toy3', 'toy4'];
const toys = [];
// 逗引成功时橘子已被吃掉，但承接鼠标的透明窗口要一直保留到 up/cancel。
const caughtSlots = new Set();
const maxToys = (n = pets.length) => Math.max(0, clamp(15 - n * 2 - FX_SLOTS.length, 2, TOY_SLOTS.length) - caughtSlots.size);
function orangeRadius() {
  return clamp(Math.round(14.5 * baseSize(0)), 8, 14);
}

function trimOranges(cap = maxToys(), peerOnly = false) {
  cap = Math.max(0, cap);
  while (toys.length > cap) {
    // 联动空投在满容量时只淘汰旧的空投橘子，不挤掉用户本地扔出的橘子
    const victim = toys.filter(t => !t.grab && (!peerOnly || t.fromPeer)).sort((a, b) => {
      const pa = a.fromPeer ? 0 : 1, pb = b.fromPeer ? 0 : 1;
      const ca = pets.some(p => p.chaseToy === a && Math.abs(p.x - a.x) < 160) ? 1 : 0;
      const cb = pets.some(p => p.chaseToy === b && Math.abs(p.x - b.x) < 160) ? 1 : 0;
      return pa - pb || ca - cb || a.born - b.born;
    })[0];
    if (!victim) break; // 鼠标捕获中的逗引橘子或仅剩本地橘子时不能被挤掉
    removeOrange(victim);
  }
}

function spawnOrange(x, y, vx, vy, fromPeer = false, scr = '') {
  const targetScr = normScr(scr || space?.id);
  const sc = screenOf(targetScr);
  if (!sc || sc.full) return null;
  trimOranges(maxToys() - 1, fromPeer);
  if (toys.length >= maxToys()) return null;
  const slot = TOY_SLOTS.find(s => !caughtSlots.has(s) && !toys.some(t => t.slot === s));
  if (!slot) return null;
  const r = orangeRadius();
  // 连续点扔多颗橘子时尽量错开落点，避免叠在同一处
  let sx = x;
  if (sx == null) {
    let bestX = rand(sc.w * 0.16, sc.w * 0.84), bestGap = -1;
    for (let i = 0; i < 6; i++) {
      const cand = rand(sc.w * 0.14, sc.w * 0.86);
      const minGap = toys.length ? Math.min(...toys.filter(t => (t.scr || '') === targetScr).map(t => Math.abs(t.x - cand))) : 9999;
      if (minGap > bestGap) { bestGap = minGap; bestX = cand; }
      if (minGap > 180) break;
    }
    sx = bestX;
  }
  const sy = y ?? (barBottom(sc) + 24);
  const origin = clamp(sx, r + 8, sc.w - r - 8);
  for (let i = 0; i <= 2 * toys.length; i++) {
    const offset = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (2 * r + 2);
    sx = clamp(origin + offset, r + 8, sc.w - r - 8);
    if (toys.every(t => (t.scr || '') !== targetScr || Math.hypot(sx - t.x, sy - t.y) >= r + t.r + 1)) break;
  }
  const o = {
    slot, scr: targetScr, r,
    x: sx, y: sy, rally: 0, lastPasser: null, juggles: 0, lastJuggleAt: 0,
    vx: vx ?? rand(-320, 320),
    vy: vy ?? rand(-140, 40),
    rot: 0, rotBin: 0, born: now, groundedAt: null, kicks: 0, grab: null, last: now, drawn: false, move: {}, fromPeer: !!fromPeer, flicked: false,
    golden: false, challenge: false, curveSpin: 0, superBounce: 0, lastTapAt: 0, nextTrailAt: 0, sumoDone: false,
  };
  toys.push(o);
  drawOrange(o, true);
  return o;
}

function orangeArt(cx, cy, r, rotRad) {
  const d = r * 2.28;
  const deg = ((Math.round(((rotRad * 180) / Math.PI) / 4) * 4) % 360 + 360) % 360;
  return [`sprite ${n1(cx - d / 2)} ${n1(cy - d * 0.54)} ${n1(d)} ${n1(d)} 1 1 0 orange.png${deg ? ` ${deg}` : ''}`];
}

// 以对应帧的橘心为原点，在宠物的局部坐标里画装扮。墙面、翻滚和面板共用一套图形。
function hatArt(kind, cx, cy, k, deg, hasFruit) {
  const draw = [];
  if (kind === 'none') return draw;
  const rad = deg * Math.PI / 180, c = Math.cos(rad) * k, s = Math.sin(rad) * k;
  const base = hasFruit ? (kind === 'towel' ? -11 : -10) : 12;
  const xy = (x, y) => `${n1(cx + x * c - (y + base) * s)} ${n1(cy + x * s + (y + base) * c)}`;
  const stroke = (w, color, ...points) => {
    let path = `poly ${n1(w * k)} ${color}`;
    for (let i = 0; i < points.length; i += 2) path += ' ' + xy(points[i], points[i + 1]);
    draw.push(path);
  };
  const dot = (x, y, r, color) => draw.push(`circle ${xy(x, y)} ${n1(r * k)} ${color}`);
  if (kind === 'sprout') {
    stroke(2.8, '#4D9E36', 0, 1, -1, -5, 1, -12);
    stroke(6.6, '#6BCB4B', -1, -7, -6, -11, -11, -12);
    stroke(6.8, '#8CE063', 1, -10, 5, -14, 11, -15);
    stroke(1.6, '#4D9E36', -8, -11, -1, -7, 1, -10, 7, -14);
    dot(8, -16, 1.3, '#E7FFBE');
  } else if (kind === 'flower') {
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 0.4 - Math.PI / 2;
      dot(6.4 * Math.cos(a), -8 + 6.4 * Math.sin(a), 5, '#FF9EBB');
    }
    dot(0, -8, 4.1, '#FFE066');
    dot(-1, -9, 1.4, '#FFF5D0');
  } else if (kind === 'towel') {
    // 水平时用圆角 rect 画轻巧叠放在橘子顶/脑门顶的小折巾，旋转时用描边跟随角度。
    if (Math.abs(deg) < 2) {
      const tw = 24 * k, th = 10.5 * k, tx = cx - tw / 2, ty = cy + (base - 5.2) * k;
      draw.push(`rect ${n1(tx - 1.1 * k)} ${n1(ty - 1.1 * k)} ${n1(tw + 2.2 * k)} ${n1(th + 2.2 * k)} ${n1(4.2 * k)} #6E5340`);
      draw.push(`rect ${n1(tx)} ${n1(ty)} ${n1(tw)} ${n1(th)} ${n1(3.4 * k)} #FFFDF9`);
      draw.push(`rect ${n1(tx + 2.2 * k)} ${n1(ty + 1.4 * k)} ${n1(tw - 4.4 * k)} ${n1(2 * k)} ${n1(1 * k)} #FFFFFFCC`);
      draw.push(`rect ${n1(tx + 4 * k)} ${n1(ty)} ${n1(2.2 * k)} ${n1(th)} ${n1(0.8 * k)} #7CC6FE`);
      draw.push(`rect ${n1(tx + tw - 6.2 * k)} ${n1(ty)} ${n1(2.2 * k)} ${n1(th)} ${n1(0.8 * k)} #7CC6FE`);
      draw.push(`rect ${n1(tx + 1.5 * k)} ${n1(ty + th * 0.56)} ${n1(tw - 3 * k)} ${n1(1.3 * k)} ${n1(0.6 * k)} #C7D7E2AA`);
    } else {
      stroke(10, '#6E5340', -11, 0, 11, 0);
      stroke(7.5, '#FFFDF9', -11, 0, 11, 0);
      stroke(2, '#7CC6FE', -7.5, -3, -7.5, 3);
      stroke(2, '#7CC6FE', 7.5, -3, 7.5, 3);
      stroke(1.4, '#C7D7E2AA', -6, 1.2, 9, 1.2);
    }
  } else if (kind === 'crown') {
    const rim = [-10, 0, -13, -13, -6, -7, 0, -17, 6, -7, 13, -13, 10, 0, -10, 0];
    stroke(4.5, '#5C3D08', ...rim);
    stroke(6.5, '#FFD13B', -8, -4, 8, -4);
    stroke(3.5, '#FFD13B', -3, -7, 0, -12, 3, -7);
    stroke(2, '#FFD13B', ...rim);
    dot(-7, -4, 2, '#4DD2FF');
    dot(0, -6, 2.7, '#FF4D6D');
    dot(7, -4, 2, '#4DD2FF');
  }
  return draw;
}

function drawOrange(o, force = false) {
  const inGlove = !!o.grab;
  const gCell = inGlove && (now - o.grab.holdStart < 0.075) ? 0 : 1;
  const golden = !!o.golden || Math.abs(o.curveSpin || 0) > 0.25;
  if (!force && o.drawn && o.drawX === o.x && o.drawY === o.y && o.drawRot === o.rot && o.inGlove === inGlove && o.wasGolden === golden && (!inGlove || o.gCell === gCell) && layerScr.get(o.slot) === normScr(o.scr)) return;
  o.drawX = o.x; o.drawY = o.y; o.drawRot = o.rot;
  const s = inGlove ? o.r * 2 + 96 : golden ? o.r * 2 + 24 : o.r * 2 + 12, x = +(o.x - s / 2).toFixed(1), y = +(o.y - s / 2).toFixed(1);
  const bin = Math.round(((o.rot * 180) / Math.PI) / 4) % 90;
  const rotChanged = bin !== o.rotBin;
  const gloveChanged = o.inGlove !== inGlove || o.wasGolden !== golden || (inGlove && o.gCell !== gCell);
  const redraw = !o.drawn || force || rotChanged || gloveChanged;
  if (!redraw && o.move.x === x && o.move.y === y) return;
  o.move.x = x; o.move.y = y;
  const v = redraw ? { x, y } : o.move;
  if (redraw) {
    const cx = s / 2, cy = s / 2;
    const draw = orangeArt(cx, cy + (inGlove ? o.r * 0.52 : 0), golden ? o.r * 1.15 : o.r, o.rot);
    if (golden) {
      const a = o.rot * 0.7, sr = o.r * 1.28;
      drawSparkle4(draw, cx + Math.cos(a) * sr, cy + Math.sin(a) * sr, 4.4, '#FFE66D');
      drawSparkle4(draw, cx - Math.cos(a) * sr, cy - Math.sin(a) * sr, 3.6, '#FFFFFF');
    }
    if (inGlove) {
      const gs = 48;
      draw.push(`sprite ${n1(cx - gs * 0.45)} ${n1(cy - gs * 0.84)} ${gs} ${gs} 2 2 ${gCell} glove.png`);
    }
    Object.assign(v, { w: s, h: s, hit: true, near: 0, draw });
    o.drawn = true;
    o.rotBin = bin;
    o.inGlove = inGlove;
    o.wasGolden = golden;
    o.gCell = gCell;
  }
  setLayer(o.slot, v, o.scr);
}

/** 白手套拖拽画圈蓄力（零额外定时器，复用 move 轨迹算 EMA 圆心角累积） */
function accumSpin(g, x, y, fxAt = null) {
  if (!playfulPhysics()) return;
  const dt = clamp(now - (g.spinT || now), 0.004, 0.08);
  g.spinT = now;
  if (g.spinCx == null) { g.spinCx = x; g.spinCy = y; g.spinCharge = 0; g.charged = 0; g.spinAng = null; return; }
  g.spinCx += (x - g.spinCx) * 0.14;
  g.spinCy += (y - g.spinCy) * 0.14;
  const dx = x - g.spinCx, dy = y - g.spinCy, rad = Math.hypot(dx, dy);
  if (rad < 12) {
    g.spinCharge *= Math.exp(-3.5 * dt);
    if (Math.abs(g.spinCharge) < 1.2) g.charged = 0;
    return;
  }
  const ang = Math.atan2(dy, dx);
  if (g.spinAng != null) {
    let da = ang - g.spinAng;
    if (da > Math.PI) da -= Math.PI * 2;
    else if (da < -Math.PI) da += Math.PI * 2;
    if (Math.abs(da) < 0.03) g.spinCharge *= Math.exp(-3.5 * dt);
    else g.spinCharge = clamp(g.spinCharge + da, -14, 14);
  }
  g.spinAng = ang;
  if (Math.abs(g.spinCharge) >= Math.PI * 2.7) {
    g.charged = Math.sign(g.spinCharge);
    if (fxAt && now >= (g.nextChargeFx || 0)) {
      g.nextChargeFx = now + 0.3;
      spawnFx('crown_pop', fxAt.x, fxAt.y);
    }
  } else if (Math.abs(g.spinCharge) < Math.PI * 1.4) {
    g.charged = 0;
  }
}

function removeOrange(o) {
  const i = toys.indexOf(o);
  if (i < 0 || o.grab) return;
  if (o.challenge && challengeActive) finishJuggleChallenge('drop');
  toys.splice(i, 1);
  endLure(o);
  if (capturedLayers.has(o.slot)) {
    caughtSlots.add(o.slot);
    setLayer(o.slot, { draw: [] });
  } else setLayer(o.slot, null);
  for (const p of pets) if (p.chaseToy === o) p.chaseToy = null;
}

function clearAllToys() {
  for (const o of toys.slice()) {
    if (o.grab) endLure(o);
    else removeOrange(o);
  }
}

/** 尽量为每只卡皮巴拉分配离自己最近且不扎堆的橘子：若多只正追同一颗旧橘子，仅保留最近的那一只，其余自动分头去追新橘子 */
function assignOranges(allowBar = false, except = null, respectPin = false) {
  const free = toys.filter(t => !t.grab && !(t.stackCascade && t.vy < 180 && now - t.born < 0.75));
  if (!free.length) return false;
  const byToy = new Map();
  for (const p of pets) {
    if (p.chaseToy && (!toys.includes(p.chaseToy) || !sameScr(p, p.chaseToy))) p.chaseToy = null;
    if (p.chaseToy && toys.includes(p.chaseToy) && p.mode !== 'gone') {
      if (!byToy.has(p.chaseToy)) byToy.set(p.chaseToy, []);
      byToy.get(p.chaseToy).push(p);
    }
  }
  const keep = new Set();
  for (const [toy, list] of byToy) {
    list.sort((a, b) => Math.hypot(toy.x - a.x, toy.y - a.y) - Math.hypot(toy.x - b.x, toy.y - b.y));
    keep.add(list[0]);
  }
  const claimed = new Map();
  for (const t of toys) claimed.set(t, 0);
  for (const p of keep) claimed.set(p.chaseToy, (claimed.get(p.chaseToy) || 0) + 1);

  const candidates = pets.filter(p =>
    p !== except && p.mode !== 'gone' && p.mode !== 'held' && p.mode !== 'fall' && p.mode !== 'slide' && p.mode !== 'wallslide'
    && !(p.inOnsen && onsenActive) && !(p.onsenEntering && onsenActive)
    && !(p.mode === 'rest' && p.act === 'eat') && !p.stackPreview
    && !keep.has(p)
    && (allowBar || (p.at !== 'bar' && (p.mode === 'rest' || p.mode === 'walk') && p.act !== 'sleep' && !p.then)),
  );
  candidates.sort((a, b) => (a.at === 'bar' ? 1 : 0) - (b.at === 'bar' ? 1 : 0));
  let assigned = keep.size > 0;
  for (const p of candidates) {
    const pick = free.filter(t => sameScr(p, t)).sort((a, b) => {
      const ca = claimed.get(a) || 0, cb = claimed.get(b) || 0;
      const da = Math.hypot(a.x - p.x, a.y - p.y), db = Math.hypot(b.x - p.x, b.y - p.y);
      return (ca - cb) * 520 + (da - db);
    })[0];
    if (pick && (p.chaseToy === pick || withScreen(p.scr, () => p.chase(pick, allowBar, respectPin)))) {
      claimed.set(pick, (claimed.get(pick) || 0) + 1);
      assigned = true;
    }
  }
  return assigned;
}

const orangeHead = {};
function stepToys() {
  if (!toys.length || !space || space.full) return 1000;
  let moving = false, held = false;
  for (let i = toys.length - 1; i >= 0; i--) {
    const o = toys[i], dt = Math.min(0.05, Math.max(0.001, now - o.last));
    o.last = now;
    const sc = screenOf(o.scr);
    if (!sc || sc.full) { o.scr = ''; }
    const effSc = screenOf(o.scr);
    const effBoxes = effSc._boxes ?? (effSc._boxes = layoutBoxes(effSc));
    const floor = floorY(effSc), dock = effSc.dock?.pos === 0 ? effBoxes.dockBox : null;
    if (o.receiver && (now > o.passUntil || o.receiver.chaseToy !== o)) o.receiver = null;
    // 只要还有卡皮巴拉在积极追赶，就自动续命不半路消失
    for (const p of pets) if (p.chaseToy === o && (p.mode === 'walk' || p.mode === 'hop')) {
      o.born = Math.max(o.born, now - 10);
      break;
    }
    if (now - o.born > 35 && !o.grab) { removeOrange(o); continue; }
    if (o.grab) { held = true; continue; }
    const wasY = o.y;
    // 屏幕上方外侧同样用紧凑回拉重力；颠球挑战橘子重力略柔和方便反应
    const gToy = o.y < 0 ? 5200 : (o.challenge ? 1280 : 2100);
    o.vy += gToy * dt;
    // 链球蓄力马格努斯香蕉球弧线偏转
    if (Math.abs(o.curveSpin || 0) > 0.12 && o.groundedAt == null) {
      o.vx += -o.vy * o.curveSpin * 0.52 * dt;
      o.vy += o.vx * o.curveSpin * 0.26 * dt;
      o.curveSpin *= Math.exp(-1.35 * dt);
      if (Math.abs(o.curveSpin) < 0.12) o.curveSpin = 0;
      o.rot += o.curveSpin * 5 * dt;
      if (now >= (o.nextTrailAt || 0)) {
        o.nextTrailAt = now + 0.14;
        spawnFx('spark', o.x, o.y, { dir: Math.sign(o.vx) || 1, scr: o.scr });
      }
    }
    o.x += o.vx * dt;
    o.y += o.vy * dt;
    if (Math.abs(o.vx) > 6) o.rot += (o.vx * dt) / o.r;
    if (o.x < o.r + 4 || o.x > effSc.w - o.r - 4) {
      const edge = o.x < o.r + 4 ? 'left' : 'right';
      const nb = Math.abs(o.vx) > 160 ? findNeighborScreen(o.scr, edge, o.x, o.y) : null;
      if (nb) {
        o.scr = nb.scr;
        o.x = edge === 'left' ? nb.space.w - o.r - 10 : o.r + 10;
        o.y = clamp(nb.y, o.r + 8, floorY(nb.space) - o.r - 8);
        moving = true;
        continue;
      }
      o.x = clamp(o.x, o.r + 4, effSc.w - o.r - 4);
      o.vx *= -0.72;
    }
    // 如果 Dock 刚升起盖住了橘子，把橘子托到 Dock 上沿或顺滑推到外侧，不埋在 Dock 后面
    let ground = floor;
    let onDockSurface = false;
    if (dock && o.x >= dock.l - o.r && o.x <= dock.r + o.r) {
      if (wasY + o.r <= dock.t + 12 && o.y + o.r >= dock.t) { ground = dock.t; onDockSurface = true; }
      else if (o.y + o.r > dock.t + 12) { o.y = dock.t - o.r; o.vy = Math.min(o.vy, -180); ground = dock.t; onDockSurface = true; }
    }
    if (o.y + o.r >= ground) {
      o.y = ground - o.r;
      o.curveSpin = 0;
      if (onDockSurface && (Math.abs(o.vy) > 140 || Math.abs(o.vx) > 160)) {
        pokeDockAt(o.scr, o.x, clamp(o.vx * 0.025, -10, 10), Math.abs(o.vy) > 140 ? 9 : 4);
      }
      if (o.receiver && now >= o.passAt - 0.06 && Math.abs(o.receiver.x - o.x) < o.receiver.half + o.r) {
        // 接球点落在鼻尖，先卸掉落地反弹速度，下一步由接球者决定回顶或吃掉。
        o.vx = o.vy = 0;
        o.passAt = now;
      } else if (o.challenge && challengeActive) {
        o.vy = 0; o.vx *= Math.exp(-4.5 * dt);
        o.challenge = false;
        o.golden = false;
        finishJuggleChallenge('drop');
      } else if (o.superBounce > 0 && Math.abs(o.vy) > 130) {
        o.superBounce--;
        o.vy = -Math.max(460, Math.abs(o.vy) * 0.84);
        o.vx = clamp(o.vx * 0.94 + rand(-90, 90), -620, 620);
        spawnFx('juice', o.x, ground - 4, { scr: o.scr });
      } else if (Math.abs(o.vy) > 150) { o.vy *= -0.52; o.vx *= 0.86; }
      else { o.vy = 0; o.vx *= Math.exp(-3.2 * dt); if (Math.abs(o.vx) < 8) o.vx = 0; }
    }
    // born 会被追逐续期，单独记录连续接地时间，避免刚弹出、正传球的橘子被吃掉。
    if (o.y + o.r >= ground && o.vy === 0) o.groundedAt ??= now;
    else o.groundedAt = null;
    if (Math.abs(o.vx) > 2 || Math.abs(o.vy) > 2 || o.y < 0) moving = true;
    // 地面快速滚来的橘子：光头卡皮巴拉一鼻子挑回脑门；用户拨/甩来的橘子还能反脚足球盘带回弹
    if (o.groundedAt != null && !o.receiver && Math.abs(o.vx) >= 165 && now - o.born > 0.06 && on('creative')) {
      for (const p of pets) {
        if (!sameScr(p, o) || p.grab || p.mode !== 'rest' || p.act === 'sleep' || p.act === 'eat'
            || (o.poppedBy === p && now - o.born < 0.45)
            || Math.abs(o.y + o.r - p.y) > 10 || Math.abs(o.x - p.x) > p.half * 0.85 + o.r) continue;
        if (!p.hasOrange && !p.stackRider) {
          removeOrange(o);
          p.restoreOrange();
          p.squash(1.12, 0.88);
          playSfx('pop', 0.22);
          spawnFx('crown_pop', p.x, p.y - p.headH, { scr: p.scr });
          p.say(L('一鼻子挑上头顶！', 'Snout-flipped onto my head!'), 1.4);
          p.next = 0;
          break;
        }
        if (o.flicked && playfulPhysics() && !p.stackHost && !p.stackRider && p.chaseToy !== o && o.kicks < 2) {
          o.kicks++;
          if (o.kicks >= 2) o.flicked = false;
          const dir = o.x >= p.x ? 1 : -1;
          o.vx = dir * clamp(Math.abs(o.vx) * 0.82, 230, 480);
          o.vy = -rand(210, 310);
          o.groundedAt = null;
          p.face = dir;
          p.squash(1.1, 0.9);
          p.play(['glad', 0.75], ['idle', 1]);
          playSfx('boop', 0.20);
          spawnFx('spark', o.x, o.y, { dir, scr: o.scr });
          p.say(L('看我足球盘带！', 'Soccer boop!'), 1.2);
          p.next = 0; moving = true;
          break;
        }
      }
      if (!toys.includes(o)) continue;
    }
    // 高速用户飞橘擦过 3 层以上叠罗汉身体：震出摇晃波并只震落塔尖多余皇冠（绝不撞塌水豚塔）
    if (o.flicked && playfulPhysics() && Math.hypot(o.vx, o.vy) > 520 && now - o.lastJuggleAt > 0.25) {
      for (const p of pets) {
        if (!sameScr(p, o) || p.grab || !p.stackRider || p.stackHost) continue;
        const tower = p.tower();
        if (tower.length < 3) continue;
        const spire = tower[tower.length - 1];
        if (Math.abs(o.x - p.x) < p.half * 0.9 + o.r && o.y <= p.y && o.y >= spire.y - spire.headH) {
          o.lastJuggleAt = now;
          o.vx = -o.vx * 0.55; o.vy = -Math.max(220, Math.abs(o.vy) * 0.5);
          p.swayUntil = Math.max(p.swayUntil || 0, now + 4.5);
          tower.forEach((m, idx) => { m.waveAt = now + idx * 0.045; m.waveStrength = 0.14; m.next = 0; });
          spawnFx('juice', o.x, o.y, { scr: o.scr });
          if (spire.extraOranges > 0 && spire.blowOrange(Math.sign(o.vx) || 1)) {
            spire.say(L('谁拿橘子砸塔！皇冠晃掉啦！', 'Orange sniper shook my crown off!'), 1.6, 'oops');
          } else {
            p.say(L('哈哈底盘超稳，砸不倒！', 'Rock solid tower, unshakable!'), 1.4, 'happy');
          }
          break;
        }
      }
    }
    if (o.groundedAt != null) o.stackCascade = null;
    // 接力传球有指定接收者。其它飞行橘子每帧只允许一只宠物触球。
    if (o.groundedAt != null || o.receiver || Math.hypot(o.vx, o.vy) <= 140 || now - o.born <= 0.04 || now - o.lastJuggleAt <= 0.16) continue;
    for (const p of pets) {
      if (!sameScr(p, o) || p.grab || p.stackRider || p.act === 'sleep' || p.act === 'eat'
          || (o.poppedBy === p && now - o.born < 0.35)
          || (p.mode !== 'rest' && p.mode !== 'walk' && p.mode !== 'wallcling' && p.mode !== 'stack')) continue;
      const head = p.headPos(orangeHead);
      const isCascade = o.stackCascade === p && o.vy > 0 && now - o.born > 0.16;
      if (Math.hypot(o.x - head.x, o.y - head.y) > (isCascade ? 46 : o.challenge ? 48 : 32) * p.k + o.r) continue;
      if (o.challenge && challengeActive && o.vy > 40) {
        o.lastJuggleAt = now;
        o.y = head.y - o.r - 4;
        o.vy = -rand(520, 620);
        o.vx = clamp(rand(-140, 140) + p.face * 45, -240, 240);
        recordChallengeHit(o, false);
        p.squash(1.12, 0.88);
        spawnFx('crown_pop', head.x, head.y, { scr: p.scr });
        p.say(L(`颠球 x${challengeCombo}！`, `Juggle x${challengeCombo}!`), 1.1, 'orange');
        p.next = 0; moving = true;
        break;
      }
      if (isCascade) {
        if (!p.hasOrange) {
          removeOrange(o);
          p.restoreOrange();
          p.squash(1.12, 0.88);
          spawnFx('crown_pop', head.x, head.y);
          p.say(L('接住底座传上来的橘子啦！', 'Caught the tossed orange!'), 1.5, 'orange');
          p.next = 0;
          break;
        }
        if (p.extraOranges < 2) {
          removeOrange(o);
          p.extraOranges++;
          p.crownSettleAt = now + 0.85;
          p.squash(1.12, 0.88);
          const root = p.stackRoot(), tower = root.tower();
          root.swayUntil = Math.max(root.swayUntil || 0, now + 1.8);
          for (let k = 0; k < tower.length; k++) {
            const m = tower[tower.length - 1 - k];
            m.waveAt = now + k * 0.05;
            m.waveStrength = 0.12 * Math.pow(0.84, k);
            m.next = 0;
          }
          spawnFx('crown_pop', head.x, head.y - (p.onWall ? 0 : p.extraOranges * 18 * p.k));
          spawnFx('juice', head.x, head.y);
          p.say(p.onWall ? L('横塔传橘皇冠接稳啦！', 'Caught wall-stack orange crown!') : L('接住底座传上来的橘子皇冠！', 'Caught the upward orange crown!'), 1.5, 'orange');
          p.next = 0;
          break;
        }
        o.stackCascade = null;
        o.golden = true;
        o.vy = -rand(390, 480);
        o.vx = (p.face || 1) * rand(240, 360);
        o.lastJuggleAt = now;
        p.squash(1.14, 0.88);
        spawnFx('juice', head.x, head.y);
        spawnFx('crown_pop', head.x, head.y);
        p.say(L('三颗橘子满啦，头球传出去！', '3-orange crown full, header pass!'), 1.5, 'orange');
        p.next = 0;
        moving = true;
        break;
      }
      if (!p.hasOrange && o.vy > -60) {
        removeOrange(o);
        p.restoreOrange();
        p.squash(1.12, 0.88);
        spawnFx('crown_pop', head.x, head.y);
        p.say(L('稳稳接住！', 'Clean catch!'), 1.4);
        p.next = 0;
        break;
      }
      if (on('creative') && p.stackHost && !p.stackRider && isBarHangRoot(p.stackRoot())) {
        eatOrange(p, o, false);
        p.say(L('猴子捞月捞到橘子啦 ♥', 'Caught an orange mid-hang ♥'), 1.6);
        break;
      }
      if (on('creative') && p.stackHost && p.hasOrange && p.extraOranges < 2 && (p.onWall || o.vy > 60)) {
        removeOrange(o);
        p.extraOranges++;
        p.crownSettleAt = now + 0.85;
        p.squash(1.12, 0.88);
        const root = p.stackRoot(), tower = root.tower();
        root.swayUntil = Math.max(root.swayUntil || 0, now + 1.8);
        for (let k = 0; k < tower.length; k++) {
          const m = tower[tower.length - 1 - k];
          m.waveAt = now + k * 0.05;
          m.waveStrength = 0.12 * Math.pow(0.84, k);
          m.next = 0;
        }
        spawnFx('crown_pop', head.x, head.y - (p.onWall ? 0 : p.extraOranges * 18 * p.k));
        p.say(p.onWall ? L('横着也能接住橘子皇冠！', 'Sideways orange crown catch!') : L('塔尖稳接橘子皇冠！', 'Tower spire orange crown!'), 1.5);
        break;
      }
      if (playfulPhysics() && !p.stackHost && !p.onWall && o.vy > 110 && toys.length <= 2) {
        const mate = on('creative') && o.juggles < 4
          ? pets.find(m => m !== p && m !== o.lastPasser && !m.grab && !m.stackHost && !m.stackRider && !m.onWall
              && m.mode === 'rest' && m.act !== 'sleep' && m.act !== 'eat' && !inFormation(m)
              && m.at === p.at && m.id === p.id && Math.abs(m.y - p.y) < 4
              && Math.abs(m.x - p.x) >= 105 && Math.abs(m.x - p.x) <= 420)
          : null;
        if (mate) {
          const mateHead = mate.headPos();
          const dur = clamp(Math.abs(mateHead.x - head.x) / 420, 0.46, 0.76);
          o.juggles++; o.lastJuggleAt = now; o.lastPasser = p;
          o.y = head.y - o.r - 4;
          o.vx = (mateHead.x - o.x) / dur;
          o.vy = (mateHead.y - o.r - 4 - o.y - 0.5 * 2100 * dur * dur) / dur;
          p.face = Math.sign(mate.x - p.x) || p.face;
          mate.face = -p.face;
          mate.then = null;
          mate.play(['look', dur + 0.25], ['idle', 1]);
          mate.next = 0;
          p.squash(1.12, 0.89);
          spawnFx('crown_pop', head.x, head.y);
          p.say(L(`排球对颠 x${o.juggles}！`, `Header volley x${o.juggles}!`), 1.15);
          p.next = 0; moving = true;
          break;
        }
        if (o.juggles < 2) {
          o.juggles++; o.lastJuggleAt = now;
          o.y = head.y - o.r - 4;
          o.vy = -rand(380, 480);
          o.vx = clamp(o.vx * 0.4 + rand(-90, 90), -240, 240);
          p.squash(1.1, 0.9);
          spawnFx('crown_pop', head.x, head.y);
          p.say(L(`颠球 x${o.juggles}！`, `Juggle x${o.juggles}!`), 1.1);
          p.next = 0; moving = true;
          break;
        }
        if (o.juggles >= 4 && on('creative') && p.hasOrange && p.extraOranges < 1) {
          removeOrange(o);
          p.extraOranges++;
          p.crownSettleAt = now + 0.85;
          p.squash(1.12, 0.88);
          spawnFx('crown_pop', head.x, head.y);
          p.say(L('扣球得分，稳顶皇冠！', 'Volley point, crowned!'), 1.5);
          p.next = 0;
          break;
        }
      }
    }
  }
  // 多颗橘子之间柔和弹性碰撞，不叠成一个圆
  for (let i = 0; i < toys.length; i++) {
    const a = toys[i];
    if (a.grab) continue;
    for (let j = i + 1; j < toys.length; j++) {
      const b = toys[j];
      if (b.grab) continue;
      const dx = b.x - a.x, dy = b.y - a.y, minD = a.r + b.r + 2;
      const d = Math.hypot(dx, dy);
      if (d < minD) {
        const nx = d ? dx / d : 1, ny = d ? dy / d : 0, push = (minD - d) * 0.5;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy, vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          const imp = -0.82 * vn;
          a.vx -= imp * nx; a.vy -= imp * ny;
          b.vx += imp * nx; b.vy += imp * ny;
          if (-vn > 220 && on('creative')) spawnFx('juice', (a.x + b.x) * 0.5, (a.y + b.y) * 0.5);
          moving = true;
        }
      }
    }
  }
  for (const o of toys) drawOrange(o);
  return moving ? motionMs() : held ? 32 : 450;
}

function toyMouseEvent(o, e) {
  if (e.type === 'cancel') { o.grab = null; endLure(o); return; }
  if (e.type === 'wheel') {
    if (!on('creative') || o.grab) return;
    const dir = (Number(e.delta) || 1) > 0 ? 1 : -1;
    if (o.challenge && challengeActive) {
      o.vy = -560;
      o.vx = clamp(o.vx + dir * 180, -480, 480);
      o.groundedAt = null; o.born = now;
      recordChallengeHit(o, true);
      spawnFx('crown_pop', o.x, o.y, { scr: o.scr });
      return;
    }
    o.vx = clamp(o.vx + dir * 360, -980, 980);
    o.vy = Math.min(o.vy, -240);
    o.groundedAt = null; o.born = now; o.flicked = true;
    playSfx('boop', 0.18);
    spawnFx('spark', o.x, o.y + o.r * 0.5, { dir: -dir, scr: o.scr });
    assignOranges(false);
    return;
  }
  if (e.button !== 0 && e.type !== 'move') return;
  if (e.type === 'down') {
    if (o.challenge && challengeActive) {
      o.vy = -580;
      o.vx = clamp(rand(-150, 150) + (o.x - e.x) * 4, -460, 460);
      o.groundedAt = null; o.born = now;
      recordChallengeHit(o, true);
      spawnFx('crown_pop', o.x, o.y, { scr: o.scr });
      drawOrange(o);
      return;
    }
    o.grab = { x: e.x, y: e.y, holdStart: now, stillSince: now, stillPos: { x: o.x, y: o.y }, crew: [],
      path: [{ x: e.x, y: e.y, t: now }] };
    o.born = now; o.groundedAt = null; o.vx = o.vy = o.rally = 0; o.lastPasser = o.receiver = null; o.flicked = false;
    for (const p of pets) if (p.chaseToy === o) { p.chaseToy = null; p.then = null; }
  }
  if (e.type === 'move' && o.grab) {
    if (e.over && screensById.has(e.over.screen) && on('multiscreen')) {
      const targetScr = normScr(e.over.screen);
      if (!screenOf(targetScr).full && targetScr !== o.scr) {
        o.scr = targetScr;
        e = { ...e, x: e.over.x, y: e.over.y };
      }
    }
    o.x = e.x; o.y = e.y; o.vx = 0; o.vy = 0;
    const g = o.grab;
    if (Math.hypot(o.x - g.stillPos.x, o.y - g.stillPos.y) > 36) {
      g.stillPos.x = o.x; g.stillPos.y = o.y; g.stillSince = now;
    }
    recordMove(g.path, e);
    accumSpin(g, e.x, e.y, o);
    if (g.charged) { o.golden = true; o.rot += g.charged * 0.42; }
    drawOrange(o);
  }
  if (e.type === 'up' && (e.button ?? 0) === 0 && o.grab) {
    const g = o.grab;
    if (e.over && screensById.has(e.over.screen) && on('multiscreen')) {
      const targetScr = normScr(e.over.screen);
      if (!screenOf(targetScr).full && targetScr !== o.scr) {
        o.scr = targetScr;
        e = { ...e, x: e.over.x, y: e.over.y };
      }
    }
    const tv = throwVel(g.path, e.x, e.y, 0.34, 1750);
    o.x = e.x; o.y = e.y; o.grab = null; o.born = now;
    endLure(o);
    const spd = Math.hypot(tv.vx, tv.vy);
    if (on('creative') && spd < 360 && !g.charged && wearOrange(o)) return;
    playSfx('pop', 0.20);
    if (spd > 40) {
      o.vx = tv.vx;
      o.vy = tv.vy;
      o.flicked = spd >= 280;
      if (g.charged && spd > 180) {
        o.golden = true;
        o.curveSpin = g.charged * clamp(spd * 0.0052, 2.4, 6.2);
        spawnFx('juice', o.x, o.y, { scr: o.scr });
      }
    } else if (on('creative') && now - (o.lastTapAt || 0) < 0.36) {
      // 双击地面橘子 -> 充能为 3 连高弹黄金橘！
      o.lastTapAt = 0;
      o.golden = true;
      o.superBounce = 3;
      o.vx = rand(-460, 460);
      o.vy = -780;
      o.flicked = true;
      spawnFx('juice', o.x, o.y, { scr: o.scr });
      assignOranges(true);
      return;
    } else {
      o.lastTapAt = now;
      // 轻点一下橘子：往上弹一跳并吸引空闲卡皮巴拉来追
      o.vx = rand(-320, 320); o.vy = -520;
    }
    assignOranges(false);
  }
}

// ---------- 时段与场景问候台词（防连续重复，区分单豚/大家庭与场景） ----------
function timeLine(at = 'floor', pet = null) {
  const dt = new Date(), h = dt.getHours(), day = dt.getDay();
  if (pets.length === 1 && Math.random() < 0.28) {
    return pickLine('solo_idle', [
      L('独生豚拥有整片桌面！', 'Solo capy owns the whole desktop!'),
      L('一个人顶橘子也很稳当', 'Balancing solo, pure zen'),
      L('就咱俩安安静静待会儿～', 'Just the two of us chilling~'),
    ]);
  }
  if (pet && pets.length >= 2 && Math.random() < 0.22) {
    if (BUILD[pet.i] >= 0.95) {
      return pickLine('big_bro', [
        L('大哥看着呢，大家排好队', 'Big bro on watch, stay cozy'),
        L('稳住底盘，天塌了大哥顶着', 'Big bro holds the fort'),
      ]);
    }
    if (BUILD[pet.i] <= 0.72) {
      return pickLine('smol_capy', [
        L('虽然个子小，顶橘子不输哦', 'Tiny paws, big orange balance'),
        L('跟在大家后面最有安全感～', 'Cozy hanging out with the crew~'),
      ]);
    }
  }
  if (at === 'bar' && Math.random() < 0.55) {
    return pickLine('bar_idle', [
      L('顶栏风景独好，一览众山小', 'Great view from the top bar'),
      L('躲在状态栏里偷偷看你', 'Peeking from the status bar'),
      L('上面空气真清新～', 'Fresh air up here~'),
      L('我是顶栏小保安，一切正常', 'Top bar security, all clear'),
    ]);
  }
  if (at === 'win' && Math.random() < 0.55) {
    return pickLine('win_idle', [
      L('借你窗口顶上歇歇脚', 'Resting on your window'),
      L('在标题栏上晒会儿太阳～', 'Sunbathing on the title bar~'),
      L('看你敲字真认真', 'You look super focused'),
      L('别紧张，我坐得很稳', 'No worries, sitting steady'),
    ]);
  }
  if ((day === 0 || day === 6) && h >= 9 && h <= 21 && Math.random() < 0.25) {
    return pickLine('weekend', [
      L('周末就要像水豚一样躺平～', 'Weekend capybara chill mode~'),
      L('今天不赶时间，晒太阳咯', 'No rush today, just sun & vibes'),
    ]);
  }
  if (h >= 23 || h < 5) {
    return pickLine('t_night', [
      L('这么晚还在忙呀，注意护眼哦', 'Up late? Rest your eyes a bit'),
      L('夜深啦，存好档早点睡', 'Late night—save & get some rest'),
      L('我陪你再待会儿，别熬太晚', "I'll keep you company, don't stay up too late"),
      L('困困水豚在线陪夜…', 'Sleepy capy on night watch...'),
    ]);
  }
  if (h >= 6 && h < 9) {
    return pickLine('t_early', [
      L('早安，精神状态很稳定', 'Morning! Calm vibes loaded'),
      L('先顶颗橘子清醒一下', 'Balancing an orange to wake up'),
      L('今天也慢慢来，不着急', 'Take it slow today, no rush'),
      L('晨光暖洋洋的～', 'Warm morning sunshine~'),
    ]);
  }
  if (h >= 9 && h < 11) {
    return pickLine('t_work', [
      L('天塌下来也有水豚顶着', 'Even if the sky falls, capy holds it'),
      L('深呼吸，问题不大', 'Deep breath, no big deal'),
      L('喝口水润润嗓子吧', 'Remember to sip some water'),
      L('情绪稳定度：100%', 'Emotional stability: 100%'),
    ]);
  }
  if (h >= 11 && h <= 13) {
    return pickLine('t_lunch', [
      L('该干饭啦，橘子管够', 'Lunchtime! Plenty of oranges'),
      L('人是铁饭是钢，先去吃饭', 'Fuel up first, work later'),
      L('闻到外卖的香味了…', 'Smells like lunch is near...'),
    ]);
  }
  if (h >= 14 && h <= 16) {
    return pickLine('t_afternoon', [
      L('下午茶时间，来颗甜橘子？', 'Afternoon tea—want a sweet orange?'),
      L('眼皮有点重，咪五分钟…', 'Eyelids heavy, 5-min power nap...'),
      L('摸鱼也是生产力的一部分', 'A tiny break boosts focus'),
      L('伸个懒腰继续稳住', 'Big stretch, stay chill'),
    ]);
  }
  if (h >= 17 && h <= 19) {
    return pickLine('t_evening', [
      L('快下班啦，收拾好心情', 'Wrapping up soon—nice work today'),
      L('今天辛苦啦，给自己点个赞', 'You did great today!'),
      L('傍晚风吹着真舒服～', 'Nice evening breeze~'),
    ]);
  }
  if (h >= 20 && h <= 22) {
    return pickLine('t_late', [
      L('晚上好，放空一会儿吧', 'Good evening, time to unwind'),
      L('慢悠悠的时间最舒服', 'Slow evening vibes are the best'),
      L('头顶橘子，万事不愁', 'Orange on head, zero worries'),
    ]);
  }
  return pickLine('t_chill', [
    L('不急，慢慢来', 'No rush, take it easy'),
    L('橘子还在头上，心就很稳', 'Orange balanced, mind peaceful'),
    L('今天也很稳', 'All chill today'),
    L('发会儿呆也是正经事', 'Daydreaming is serious business'),
  ]);
}

// ---------- 状态 ----------
let space = null, now = time(), pets = [], picked = null, fed = desk.storage.get('fed', 0);
let bestJuggle = Number(desk.storage.get('bestJuggle', 0)) || 0;
let layerVisible = true;
// 温泉泡汤状态与自动隐藏 Dock 记忆
const lastDockByScr = new Map();
let savedOnsenPos = desk.storage.get('onsenPos', null);
let onsenActive = false, onsenEndsAt = 0, onsenTimer = 0;
// 橘子颠球挑战赛状态
let challengeActive = false, challengeCombo = 0, challengeToy = null, challengeClearTimer = 0;
// 音乐律动状态
let curMedia = null, specUnsub = null, specAvgBass = 0.08, specLastBeatAt = 0, lastLyricSayAt = 0;
// 电脑状态陪伴状态
let lastPowerInfo = null, lastStatsSampleAt = 0, lastCpuSayAt = 0, lastMemSayAt = 0, sysStatsTimer = 0;
let lastBarItemPokeAt = 0;

function updateIslandActivity() {
  if (typeof desk.island !== 'function') return;
  try {
    if (challengeActive) {
      const pct = clamp(Math.round((challengeCombo / Math.max(10, bestJuggle)) * 100), 8, 100);
      desk.island({
        text: L(`颠球 ${challengeCombo} 连击`, `Juggle x${challengeCombo}`),
        sub: L(`最高纪录 ${bestJuggle}`, `Best ${bestJuggle}`),
        icon: 'E99A',
        color: '#FF9F1C',
        level: 'active',
        value: pct,
      });
    } else if (onsenActive) {
      const left = Math.max(0, Math.ceil(onsenEndsAt - time()));
      const pct = clamp(Math.round(((180 - left) / 180) * 100), 4, 100);
      desk.island({
        text: L('水豚泡汤中', 'Onsen bath'),
        sub: L('放松肩颈喝口水～', 'Relax & hydrate~'),
        icon: 'E99A',
        color: '#7CC6FE',
        level: 'passive',
        value: pct,
      });
    } else {
      desk.island(null);
    }
  } catch { /* 旧版或未启用灵动岛时静默忽略 */ }
}

function onsenMetrics(batherCount, samplePets, sc) {
  const n = Math.max(1, batherCount | 0);
  const family = n >= 3;
  const avgK = samplePets.length ? samplePets.reduce((s, p) => s + p.fullK, 0) / samplePets.length : baseSize(0);
  const minK = samplePets.length ? Math.min(...samplePets.map(p => p.fullK)) : baseSize(0);
  const scaleFactor = clamp(avgK / 0.667, 0.82, 1.16);
  const maxW = Math.min(316, Math.max(168, (sc?.w ?? 1280) - 32));
  const rawW = family ? (184 + n * 26) * scaleFactor : (n <= 1 ? 188 : 208) * scaleFactor;
  const w = quant4(clamp(rawW, family ? Math.min(232, maxW) : 168, family ? maxW : Math.min(232, maxW)));
  const h = w / 4;
  const baseOff = h * (8 / 128);
  const rimMidH = h * (39 / 128);
  const waterH = h * (60 / 128);
  const backRimH = h * (104 / 128);
  const innerHalf = w * ((family ? 214 : 198) / 512);
  return {
    family,
    cellBack: family ? 2 : 0,
    cellFront: family ? 3 : 1,
    w, h, baseOff, rimMidH, waterH, backRimH, innerHalf, avgK, minK,
  };
}

function onsenBatherY(pool, p) {
  if (!pool || !p) return pool?.y ?? 0;
  const subCell = (p.act === 'sleep' || p.act === 'lie') ? 13.5 : p.act === 'glad' ? 18.5 : 22.5;
  return clamp(pool.y - pool.waterH + subCell * p.k, pool.y - pool.waterH + 5, pool.y - 2);
}

function onsenSlotX(pool, idx, total, p) {
  const half = p?.half ?? ((CELL.bw * (pool?.avgK ?? baseSize(0))) / 2);
  const innerL = pool.innerL ?? (pool.cx - pool.w * 0.39);
  const innerR = pool.innerR ?? (pool.cx + pool.w * 0.39);
  const pad = Math.min((innerR - innerL) * 0.42, Math.max(16, half * 0.62));
  if (total <= 1) return clamp(pool.cx, innerL + pad, innerR - pad);
  const span = Math.max(24, (innerR - innerL) - pad * 2);
  const step = Math.min(62, span / Math.max(1, total - 1));
  const off = (idx - (total - 1) * 0.5) * step;
  return clamp(pool.cx + off, innerL + pad, innerR - pad);
}

function isOverOnsenPool(pet, cx, cy) {
  if (!onsenActive || !onsenPool || !sameScr(pet, onsenPool)) return false;
  const topY = onsenPool.y - onsenPool.backRimH - pet.headH * 0.75;
  const botY = onsenPool.y + 24;
  return (cx >= onsenPool.l - 16 && cx <= onsenPool.r + 16 && cy >= topY && cy <= botY)
    || (pet.x >= onsenPool.innerL - 12 && pet.x <= onsenPool.innerR + 12 && pet.y >= topY && pet.y <= botY);
}

function syncOnsenWinAnchor(pool) {
  if (!pool || pool.at !== 'win') { if (pool) pool.winAnchor = null; return; }
  const sc = screenOf(pool.scr);
  const win = sc?.windows?.find(w => w.id === pool.id);
  pool.winAnchor = win ? { id: win.id, x: win.x, y: win.y } : null;
}

function rebalanceOnsenBathers(resizeIfNeeded = true) {
  if (!onsenActive || !onsenPool) return;
  const pool = onsenPool;
  const sc = screenOf(pool.scr);
  if (!sc || sc.full) return;
  const bathers = pets
    .filter(p => p.inOnsen && !p.removed && p.mode !== 'gone' && p.mode !== 'held' && sameScr(p, pool))
    .sort((a, b) => a.x - b.x || a.i - b.i);
  if (resizeIfNeeded && !onsenGrab && bathers.length >= 1) {
    const m = onsenMetrics(bathers.length, bathers, sc);
    let maxW = m.w;
    if (pool.at === 'dock') {
      const scBoxes = sc === space ? spaceBoxes : layoutBoxes(sc);
      const dockBox = sc.dock?.pos === 0 ? scBoxes.dockBox : null;
      if (dockBox) maxW = Math.min(maxW, Math.max(168, dockBox.r - dockBox.l - 12));
    }
    const changed = Math.abs(maxW - pool.w) >= 14 || m.family !== pool.family;
    if (changed) {
      const nextW = quant4(maxW);
      const nextH = nextW / 4;
      const scaleH = nextH / Math.max(1, m.h);
      Object.assign(pool, {
        family: m.family, cellBack: m.cellBack, cellFront: m.cellFront,
        w: nextW, h: nextH,
        baseOff: m.baseOff * scaleH, rimMidH: m.rimMidH * scaleH, waterH: m.waterH * scaleH, backRimH: m.backRimH * scaleH,
        innerHalf: nextW * ((m.family ? 214 : 198) / 512), avgK: m.avgK, minK: m.minK,
      });
      const cx = clamp(pool.cx, pool.w * 0.5 + 8, Math.max(pool.w * 0.5 + 8, sc.w - pool.w * 0.5 - 8));
      pool.cx = cx;
      pool.l = cx - pool.w * 0.5;
      pool.r = cx + pool.w * 0.5;
      pool.innerL = cx - pool.innerHalf;
      pool.innerR = cx + pool.innerHalf;
      renderOnsenBurst(pool);
    }
  }
  bathers.forEach((p, idx) => {
    p.at = pool.at; p.id = pool.id; p.k = p.fullK;
    p.x = onsenSlotX(pool, idx, bathers.length, p);
    p.y = onsenBatherY(pool, p);
    p.face = bathers.length <= 1 ? p.face : (p.x <= pool.cx ? 1 : -1);
    p.draw();
    if (p.talk && p.talk.until > now) p.updateTalk();
  });
  ensureOnsenZ();
}

function enterOnsenBath(p, preferX = null, splashMsg = '') {
  if (!onsenActive || !onsenPool || !p || p.removed) return false;
  const pool = onsenPool;
  const riders = [];
  if (p.stackRider) {
    for (let up = p.stackRider; up; up = up.stackRider) riders.push(up);
  }
  p.detachHost();
  if (riders.length) {
    p.stackRider = null;
    for (const r of riders) { r.stackHost = null; r.stackRider = null; r.manualStack = false; r.stackStayUntil = 0; }
  }
  const group = [p, ...riders];
  group.forEach((m, gi) => {
    Object.assign(m, {
      scr: pool.scr, inOnsen: true, onsenEntering: false, userMoved: false,
      mode: 'rest', act: 'sit', at: pool.at, id: pool.id, k: m.fullK,
      trip: null, then: null, meet: null, chaseToy: null, followTarget: null, lureToy: null,
      goal: undefined, plan: [], back: false, vx: 0, v: 0, spinV: 0, tilt: 0, wallDir: 0,
      barBroken: false, bounces: 0, maxImpactV: 0, since: now, until: now + rand(8, 14),
      nextSteamAt: now + rand(2, 6), next: 0,
    });
    m.winBroken.clear();
    if (preferX != null) {
      const off = gi ? (gi % 2 ? 1 : -1) * Math.ceil(gi / 2) * 28 : 0;
      m.x = clamp(preferX + off, pool.innerL + 10, pool.innerR - 10);
    }
    m.y = onsenBatherY(pool, m);
    m.face = m.x <= pool.cx ? 1 : -1;
    m.squash(1.08, 0.92, true);
  });
  rebalanceOnsenBathers(true);
  const sc = screenOf(pool.scr);
  withScreen(pool.scr, () => {
    spawnFx('splash', p.x, pool.y - pool.waterH, { dir: p.face, scr: pool.scr });
    playSfx('splash', 0.22);
    if (pool.at === 'dock' && sc && !sc.full) pokeDockAt(pool.scr, p.x, 0, 6);
  });
  if (splashMsg) p.say(splashMsg, 1.8, 'happy');
  ensureOnsenZ();
  return true;
}

function redirectOnsenEntering() {
  if (!onsenActive || !onsenPool) return;
  const pool = onsenPool;
  const sc = screenOf(pool.scr);
  if (!sc || sc.full) return;
  const waiting = pets.filter(p => p.onsenEntering && !p.removed && !p.grab && sameScr(p, pool));
  if (!waiting.length) return;
  withScreen(pool.scr, () => {
    const targetSpot = spots(sc, baseSize(0)).find(q => q.at === pool.at && q.id === pool.id && inside(q, pool.cx, 12))
      ?? { at: pool.at, id: pool.id, l: pool.innerL, r: pool.innerR, y: pool.y, k: baseSize(0) };
    waiting.forEach((p, idx) => {
      const slotX = onsenSlotX(pool, idx, waiting.length, p);
      const onArrive = () => {
        if (!onsenActive || !onsenPool || p.grab || p.mode === 'held') { p.onsenEntering = false; return; }
        enterOnsenBath(p, slotX);
      };
      if (p.here && p.here.at === targetSpot.at && p.here.id === targetSpot.id) {
        p.walk(slotX, false, onArrive);
      } else {
        p.chaseToy = null;
        p.go(targetSpot, slotX, false, true, true);
        p.then = onArrive;
      }
      p.next = 0;
    });
  });
}

function resolveOnsenPool(scr, ignoreSaved = false, batherCountOverride = null) {
  const targetScr = normScr(scr);
  const sc = screenOf(targetScr);
  if (!sc || sc.full) return null;
  const activePets = pets.filter(p => !p.removed && p.mode !== 'gone');
  const crew = activePets.filter(p => sameScr(p, { scr: targetScr }));
  const sample = crew.length ? crew : activePets;
  const batherN = batherCountOverride ?? Math.max(1, sample.length);
  const m = onsenMetrics(batherN, sample, sc);
  const minK = m.minK, avgK = m.avgK;
  const pinned = pinZone();
  const scBoxes = sc === space ? spaceBoxes : layoutBoxes(sc);
  const dockBox = sc.dock?.pos === 0 ? scBoxes.dockBox : null;
  const memDock = dockBox ?? lastDockByScr.get(targetScr) ?? { l: sc.w * 0.30, r: sc.w * 0.70, y: floorY(sc) };
  const segs = spots(sc, minK);
  const anchorPet = (picked && sameScr(picked, { scr: targetScr }) ? picked : sample[0]) ?? null;
  const fitWidth = (maxW) => {
    const w = quant4(clamp(m.w, Math.min(168, maxW), Math.min(316, maxW)));
    const h = w / 4;
    const scaleH = h / Math.max(1, m.h);
    return {
      w, h,
      baseOff: m.baseOff * scaleH, rimMidH: m.rimMidH * scaleH, waterH: m.waterH * scaleH, backRimH: m.backRimH * scaleH,
      innerHalf: w * ((m.family ? 214 : 198) / 512),
    };
  };

  let chosen = null;
  // 步骤 A：优先恢复用户手动摆放的记忆位置（且当前不与已展开 Dock 冲突）
  if (!ignoreSaved && savedOnsenPos && Number.isFinite(savedOnsenPos.rx) && normScr(savedOnsenPos.scr) === targetScr) {
    const wantCx = clamp(savedOnsenPos.rx * sc.w, 84, sc.w - 84);
    if (savedOnsenPos.at === 'dock' && dockBox && (pinned === 'free' || pinned === 'dock')) {
      const ds = segs.find(q => q.at === 'dock');
      if (ds) {
        const fw = fitWidth(Math.max(168, dockBox.r - dockBox.l - 12));
        const cx = clamp(wantCx, dockBox.l + fw.w * 0.5 + 6, dockBox.r - fw.w * 0.5 - 6);
        chosen = { at: 'dock', id: ds.id, y: ds.y, cx, ...fw };
      }
    } else if (savedOnsenPos.at === 'win' && (pinned === 'free' || pinned === 'win')) {
      const ws = segs.filter(q => q.at === 'win' && q.r - q.l >= 140)
        .sort((a, b) => Math.abs((a.l + a.r) * 0.5 - wantCx) - Math.abs((b.l + b.r) * 0.5 - wantCx))[0];
      if (ws) {
        const fw = fitWidth(Math.max(168, ws.r - ws.l + avgK * 52));
        const cx = clamp(wantCx, Math.max(8, ws.l - avgK * 24 + fw.w * 0.5), Math.min(sc.w - 8, ws.r + avgK * 24 - fw.w * 0.5));
        chosen = { at: 'win', id: ws.id, y: ws.y, cx, ...fw };
      }
    } else if (savedOnsenPos.at === 'floor' && (pinned === 'free' || pinned === 'floor')) {
      const fw = fitWidth(sc.w - 32);
      const cx = clamp(wantCx, fw.w * 0.5 + 16, sc.w - fw.w * 0.5 - 16);
      const hitsDock = dockBox && cx - fw.w * 0.5 < dockBox.r + 12 && cx + fw.w * 0.5 > dockBox.l - 12;
      if (!hitsDock) chosen = { at: 'floor', id: undefined, y: floorY(sc), cx, ...fw };
    }
  }

  // 步骤 B：按当前交互水豚自然就近选址（Dock / 窗顶 / 地面舒适侧翼区）
  if (!chosen && (pinned === 'dock' || (pinned === 'free' && anchorPet?.at === 'dock')) && dockBox) {
    const ds = segs.find(q => q.at === 'dock');
    if (ds) {
      const fw = fitWidth(Math.max(168, dockBox.r - dockBox.l - 12));
      const wantCx = anchorPet?.x ?? (dockBox.l + dockBox.r) * 0.5;
      const cx = clamp(wantCx, dockBox.l + fw.w * 0.5 + 6, dockBox.r - fw.w * 0.5 - 6);
      chosen = { at: 'dock', id: ds.id, y: ds.y, cx, ...fw };
    }
  }
  if (!chosen && (pinned === 'win' || (pinned === 'free' && anchorPet?.at === 'win'))) {
    const wsList = segs.filter(q => q.at === 'win' && q.r - q.l >= 140);
    const ws = (anchorPet && wsList.find(q => q.id === anchorPet.id))
      ?? wsList.sort((a, b) => (b.r - b.l) - (a.r - a.l))[0];
    if (ws) {
      const fw = fitWidth(Math.max(168, ws.r - ws.l + avgK * 52));
      const wantCx = anchorPet?.x ?? (ws.l + ws.r) * 0.5;
      const cx = clamp(wantCx, Math.max(8, ws.l - avgK * 24 + fw.w * 0.5), Math.min(sc.w - 8, ws.r + avgK * 24 - fw.w * 0.5));
      chosen = { at: 'win', id: ws.id, y: ws.y, cx, ...fw };
    }
  }
  if (!chosen) {
    const fy = floorY(sc);
    const edgePad = clamp(Math.round(sc.w * 0.075), 96, 170);
    const buildSpans = pad => ({
      left: { l: pad, r: Math.max(pad, memDock.l - 22) },
      right: { l: Math.min(sc.w - pad, memDock.r + 22), r: sc.w - pad },
    });
    let spans = buildSpans(edgePad);
    if (spans.left.r - spans.left.l < m.w + 16 && spans.right.r - spans.right.l < m.w + 16) {
      spans = buildSpans(28);
    }
    const leftW = spans.left.r - spans.left.l, rightW = spans.right.r - spans.right.l;
    const dockFallback = () => {
      const ds = segs.find(q => q.at === 'dock');
      if (!ds || !dockBox) return null;
      const fw = fitWidth(Math.max(168, dockBox.r - dockBox.l - 12));
      return { at: 'dock', id: ds.id, y: ds.y, cx: (dockBox.l + dockBox.r) * 0.5, ...fw };
    };
    if (leftW < 156 && rightW < 156) {
      const fw = fitWidth(sc.w - 32);
      chosen = dockFallback() ?? { at: 'floor', id: undefined, y: fy, cx: sc.w * 0.5, ...fw };
    } else {
      const meanX = sample.length ? sample.reduce((s, p) => s + p.x, 0) / sample.length : sc.w * 0.25;
      const wantX = anchorPet ? anchorPet.x * 0.65 + meanX * 0.35 : meanX;
      let span, side;
      if (wantX <= spans.left.r && leftW >= 156) { span = spans.left; side = 'left'; }
      else if (wantX >= spans.right.l && rightW >= 156) { span = spans.right; side = 'right'; }
      else if (leftW >= 156 && (rightW < 156 || Math.abs(wantX - memDock.l) <= Math.abs(wantX - memDock.r))) { span = spans.left; side = 'left'; }
      else { span = spans.right; side = 'right'; }
      const fw = fitWidth(Math.max(168, span.r - span.l - 8));
      let cx;
      if (wantX >= span.l && wantX <= span.r) cx = clamp(wantX, span.l + fw.w * 0.5, span.r - fw.w * 0.5);
      else cx = side === 'left' ? clamp(span.r - fw.w * 0.5 - 12, span.l + fw.w * 0.5, span.r - fw.w * 0.5)
                                : clamp(span.l + fw.w * 0.5 + 12, span.l + fw.w * 0.5, span.r - fw.w * 0.5);
      chosen = { at: 'floor', id: undefined, y: fy, cx, ...fw };
    }
  }
  if (!chosen) return null;
  const pool = {
    scr: targetScr, family: m.family, cellBack: m.cellBack, cellFront: m.cellFront,
    ...chosen,
    l: chosen.cx - chosen.w * 0.5, r: chosen.cx + chosen.w * 0.5,
    innerL: chosen.cx - chosen.innerHalf, innerR: chosen.cx + chosen.innerHalf,
    minK, avgK, backSlot: null, frontSlot: null, winAnchor: null,
  };
  syncOnsenWinAnchor(pool);
  return pool;
}

function clearOnsenBursts() {
  for (let i = fxBursts.length - 1; i >= 0; i--) {
    if (fxBursts[i].kind === 'onsen_back' || fxBursts[i].kind === 'onsen_front') {
      setLayer(fxBursts[i].slot, null);
      fxBursts.splice(i, 1);
    }
  }
}

function renderOnsenBurst(pool) {
  clearOnsenBursts();
  if (!pool || !space || space.full) return;
  if (liveLayers.size > 13) clearAllFx(false);
  if (liveLayers.size > 13 && toys.length > 0) {
    trimOranges(Math.max(0, toys.length - (liveLayers.size - 13)));
  }
  if (liveLayers.size > 13) {
    const talking = pets.filter(p => p.talk && liveLayers.has(`say${p.i}`))
      .sort((a, b) => (a.talk?.until ?? 0) - (b.talk?.until ?? 0));
    for (const p of talking) {
      if (liveLayers.size <= 13) break;
      p.talk = null;
      setLayer(`say${p.i}`, null);
    }
  }
  const left = Math.max(120, Math.ceil(onsenEndsAt - time()));
  const baseOpts = {
    poolW: pool.w, poolH: pool.h, baseOff: pool.baseOff, waterH: pool.waterH,
    backRimH: pool.backRimH, rimMidH: pool.rimMidH, dur: left, scr: pool.scr,
  };
  spawnFx('onsen_back', pool.cx, pool.y, { ...baseOpts, cell: pool.cellBack });
  const backB = fxBursts.find(b => b.kind === 'onsen_back');
  pool.backSlot = backB?.slot ?? null;
  spawnFx('onsen_front', pool.cx, pool.y, { ...baseOpts, cell: pool.cellFront, citrusCount: pool.w >= 175 ? 2 : 1 });
  const frontB = fxBursts.find(b => b.kind === 'onsen_front');
  pool.frontSlot = frontB?.slot ?? null;
  fxNextDraw = 0;
  stepFx();
  ensureOnsenZ();
}

function ensureOnsenLayers() {
  if (!onsenActive || !onsenPool || onsenGrab || !space || space.full) return;
  const backOk = fxBursts.some(b => b.kind === 'onsen_back' && b.slot === onsenPool.backSlot && liveLayers.has(b.slot));
  const frontOk = fxBursts.some(b => b.kind === 'onsen_front' && b.slot === onsenPool.frontSlot && liveLayers.has(b.slot));
  if (!backOk || !frontOk) renderOnsenBurst(onsenPool);
}

function moveOnsenPoolTo(pool, cx, y, scr = pool.scr) {
  const targetScr = normScr(scr);
  const sc = screenOf(targetScr);
  const w = pool.w;
  const nx = clamp(cx, w * 0.5 + 8, Math.max(w * 0.5 + 8, sc.w - w * 0.5 - 8));
  const ny = clamp(y, barBottom(sc) + pool.backRimH + 14, floorY(sc));
  pool.scr = targetScr;
  pool.cx = nx; pool.y = ny;
  pool.l = nx - w * 0.5; pool.r = nx + w * 0.5;
  pool.innerL = nx - pool.innerHalf; pool.innerR = nx + pool.innerHalf;
  for (const b of fxBursts) {
    if (b.kind !== 'onsen_back' && b.kind !== 'onsen_front') continue;
    const anchorY = (b.h - pool.baseOff) / b.h;
    b.scr = targetScr;
    b.x = clamp(nx - b.w / 2, 0, Math.max(0, sc.w - b.w));
    b.y = clamp(ny - b.h * anchorY, 0, Math.max(0, sc.h - b.h));
    if (b.kind === 'onsen_back') setLayer(b.slot, { x: b.x, y: b.y }, targetScr);
  }
  fxNextDraw = 0;
  stepFx();
}

function onsenMouseEvent(e) {
  if (!onsenActive || !onsenPool) return;
  if (e.type === 'wheel') {
    playSfx('splash', 0.16);
    spawnFx('steam', e.x, onsenPool.y - onsenPool.waterH, { scr: onsenPool.scr });
    return;
  }
  if (e.type === 'cancel') {
    onsenGrab = null;
    fxNextDraw = 0;
    stepFx();
    ensureOnsenZ();
    return;
  }
  if (e.type === 'down' && e.button === 0) {
    const riders = pets
      .filter(p => p.inOnsen && !p.removed && !p.grab && sameScr(p, onsenPool))
      .map(p => ({ p, dx: p.x - onsenPool.cx }));
    onsenGrab = { startX: e.x, startY: e.y, curX: e.x, curY: e.y, offX: onsenPool.cx - e.x, offY: onsenPool.y - e.y, dragged: false, riders };
    return;
  }
  if (e.type === 'move' && onsenGrab) {
    if (e.over && screensById.has(e.over.screen) && on('multiscreen')) {
      const targetScr = normScr(e.over.screen);
      if (!screenOf(targetScr).full && targetScr !== onsenPool.scr) {
        onsenPool.scr = targetScr;
        e = { ...e, x: e.over.x, y: e.over.y };
      }
    }
    const g = onsenGrab;
    g.curX = e.x; g.curY = e.y;
    if (!g.dragged && Math.hypot(e.x - g.startX, e.y - g.startY) <= 5) return;
    g.dragged = true;
    const sc = screenOf(onsenPool.scr);
    for (const { p, dx } of g.riders) {
      p.scr = onsenPool.scr;
      p.x = clamp(e.x + g.offX + dx, Math.max(12, onsenPool.innerL + 8), Math.min(sc.w - 12, onsenPool.innerR - 8));
      p.y = onsenBatherY(onsenPool, p);
    }
    moveOnsenPoolTo(onsenPool, e.x + g.offX, e.y + g.offY, onsenPool.scr);
    for (const { p, dx } of g.riders) {
      p.x = clamp(onsenPool.cx + dx, onsenPool.innerL + 8, onsenPool.innerR - 8);
      p.y = onsenBatherY(onsenPool, p);
      p.draw();
      if (p.talk && p.talk.until > now) p.updateTalk();
    }
    if (!sc.full && onsenPool.at === 'dock') pokeDockAt(onsenPool.scr, onsenPool.cx, 0, 2);
    return;
  }
  if (e.type === 'up' && (e.button ?? 0) === 0 && onsenGrab) {
    const g = onsenGrab;
    onsenGrab = null;
    if (!g.dragged) {
      fxNextDraw = 0; stepFx();
      playSfx('splash', 0.20);
      spawnFx('splash', e.x, onsenPool.y - onsenPool.waterH, { dir: any([-1, 1]), scr: onsenPool.scr });
      const bather = pets.find(p => p.inOnsen && sameScr(p, onsenPool));
      if (bather) {
        bather.squash(1.06, 0.94, true);
        bather.say(pickLine('onsen_tap', [L('哗啦～水温刚刚好 ♨', 'Splash~ water feels just right ♨'), L('别泼水啦，舒服眯眼～', 'Easy on the splash~ cozy ♨')]), 1.6, 'happy');
      }
      return;
    }
    const sc = screenOf(onsenPool.scr);
    const scBoxes = sc === space ? spaceBoxes : layoutBoxes(sc);
    const dockBox = sc.dock?.pos === 0 ? scBoxes.dockBox : null;
    const segs = spots(sc, onsenPool.minK);
    let snapAt = 'floor', snapId = undefined, snapY = floorY(sc), snapCx = onsenPool.cx;
    const nearWin = segs.find(q => q.at === 'win' && inside(q, snapCx, 28) && Math.abs(q.y - onsenPool.y) <= 68);
    if (nearWin) {
      snapAt = 'win'; snapId = nearWin.id; snapY = nearWin.y;
      snapCx = clamp(snapCx, Math.max(8, nearWin.l + onsenPool.w * 0.3), Math.min(sc.w - 8, nearWin.r - onsenPool.w * 0.3));
    } else if (dockBox && snapCx > dockBox.l - onsenPool.w * 0.35 && snapCx < dockBox.r + onsenPool.w * 0.35
        && (Math.abs(dockBox.t - onsenPool.y) <= 84 || onsenPool.y >= dockBox.t - 24)) {
      const ds = segs.find(q => q.at === 'dock');
      if (ds) {
        snapAt = 'dock'; snapId = ds.id; snapY = ds.y;
        const lo = dockBox.l + onsenPool.w * 0.5 + 4, hi = dockBox.r - onsenPool.w * 0.5 - 4;
        snapCx = lo <= hi ? clamp(snapCx, lo, hi) : (dockBox.l + dockBox.r) * 0.5;
      }
    } else if (dockBox && onsenPool.l < dockBox.r + 10 && onsenPool.r > dockBox.l - 10) {
      const toLeft = Math.abs(snapCx - dockBox.l) <= Math.abs(snapCx - dockBox.r);
      snapCx = toLeft
        ? clamp(dockBox.l - onsenPool.w * 0.5 - 16, onsenPool.w * 0.5 + 12, Math.max(onsenPool.w * 0.5 + 12, dockBox.l - onsenPool.w * 0.5 - 16))
        : clamp(dockBox.r + onsenPool.w * 0.5 + 16, Math.min(sc.w - onsenPool.w * 0.5 - 12, dockBox.r + onsenPool.w * 0.5 + 16), sc.w - onsenPool.w * 0.5 - 12);
    }
    onsenPool.at = snapAt; onsenPool.id = snapId;
    syncOnsenWinAnchor(onsenPool);
    moveOnsenPoolTo(onsenPool, snapCx, snapY, onsenPool.scr);
    for (const { p, dx } of g.riders) {
      p.scr = onsenPool.scr; p.at = snapAt; p.id = snapId;
      p.x = clamp(onsenPool.cx + dx, onsenPool.innerL + 8, onsenPool.innerR - 8);
      p.y = onsenBatherY(onsenPool, p);
      p.places = spots(sc, p.fullK);
      p.draw();
      if (p.talk && p.talk.until > now) p.updateTalk();
    }
    if (snapAt === 'dock') pokeDockAt(onsenPool.scr, onsenPool.cx, 0, 7);
    playSfx('splash', 0.20);
    spawnFx('splash', onsenPool.cx, onsenPool.y - onsenPool.waterH, { dir: 1, scr: onsenPool.scr });
    ensureOnsenZ();
    redirectOnsenEntering();
    savedOnsenPos = { scr: onsenPool.scr, at: snapAt, rx: +(onsenPool.cx / sc.w).toFixed(4) };
    desk.storage.set('onsenPos', savedOnsenPos);
  }
}

function syncOnsenLayout() {
  if (!onsenActive || onsenGrab || !space || space.full) return;
  const targetScr = normScr(onsenPool?.scr || pets[0]?.scr || '');
  const sc = screenOf(targetScr);
  if (!sc || sc.full) return;
  // 若木桶停靠在窗口顶上：窗口移动时顺滑跟着平移，窗口关闭/最小化时迁回地面/Dock
  if (onsenPool && onsenPool.at === 'win') {
    const win = sc.windows?.find(w => w.id === onsenPool.id);
    if (win) {
      const anchor = onsenPool.winAnchor?.id === win.id ? onsenPool.winAnchor : win;
      const dx = win.x - anchor.x, dy = win.y - anchor.y;
      if (Math.hypot(dx, dy) > 0.5) {
        onsenPool.winAnchor = { id: win.id, x: win.x, y: win.y };
        const bathers = pets.filter(p => p.inOnsen && !p.removed && !p.grab && sameScr(p, onsenPool));
        const offsets = bathers.map(p => ({ p, dx: p.x - onsenPool.cx }));
        moveOnsenPoolTo(onsenPool, onsenPool.cx + dx, win.y, onsenPool.scr);
        for (const { p, dx: off } of offsets) {
          p.x = clamp(onsenPool.cx + off, onsenPool.innerL + 8, onsenPool.innerR - 8);
          p.y = onsenBatherY(onsenPool, p);
          p.draw();
          if (p.talk && p.talk.until > now) p.updateTalk();
        }
      }
      ensureOnsenLayers();
      return;
    }
  }
  const scBoxes = sc === space ? spaceBoxes : layoutBoxes(sc);
  const dockBox = sc.dock?.pos === 0 ? scBoxes.dockBox : null;
  const overlapsDock = dockBox && onsenPool && onsenPool.at === 'floor'
    && onsenPool.l < dockBox.r + 8 && onsenPool.r > dockBox.l - 8;
  const dockShifted = onsenPool && onsenPool.at === 'dock' && (!dockBox || Math.abs(onsenPool.y - dockBox.t) > 2);
  const winMissing = onsenPool && onsenPool.at === 'win' && !sc.windows?.some(w => w.id === onsenPool.id);
  if (!onsenPool || overlapsDock || dockShifted || winMissing) {
    const next = resolveOnsenPool(targetScr, true);
    if (!next) return;
    onsenPool = next;
    renderOnsenBurst(onsenPool);
    const active = pets.filter(p => !p.removed && !p.grab && sameScr(p, onsenPool));
    active.forEach(p => { p.inOnsen = false; p.onsenEntering = true; });
    redirectOnsenEntering();
  }
  ensureOnsenLayers();
}

function stopOnsenMode(completed = false) {
  if (!onsenActive) return;
  const prevPool = onsenPool;
  onsenActive = false;
  onsenEndsAt = 0;
  onsenGrab = null;
  onsenPool = null;
  clearInterval(onsenTimer);
  onsenTimer = 0;
  clearOnsenBursts();
  for (const p of pets) {
    const wasIn = p.inOnsen;
    p.inOnsen = false;
    p.onsenEntering = false;
    if (wasIn && prevPool && sameScr(p, prevPool)) {
      p.y = prevPool.y;
      p.at = prevPool.at;
      p.id = prevPool.id;
    }
    if (completed && wasIn && !p.removed && p.mode === 'rest' && !p.stackRider) {
      p.play(['shake'], ['glad', 1.2], ['idle', 1]);
      withScreen(p.scr, () => spawnFx('splash', p.x, p.y - p.headH * 0.4, { dir: p.face, scr: p.scr }));
    }
    p.next = 0;
  }
  if (completed) {
    playSfx('chime', 0.28);
    playSfx('splash', 0.22);
    pets[0]?.say(L('泡完温泉神清气爽，记得喝水哦～', 'Refreshed from the hot spring! Hydrate~'), 2.6, 'happy');
  }
  updateIslandActivity();
  panel();
}

function startOnsenMode() {
  if (!space || space.full) return;
  formation = null;
  const targetScr = normScr(picked?.scr || pets[0]?.scr || '');
  const crew = pets.filter(p => !p.removed && !p.grab && p.mode !== 'held' && sameScr(p, { scr: targetScr }));
  const pool = resolveOnsenPool(targetScr, false, Math.max(1, crew.length));
  if (!pool) return;
  onsenActive = true;
  onsenEndsAt = time() + 180;
  onsenPool = pool;
  withScreen(pool.scr, () => {
    renderOnsenBurst(pool);
    const segs = spots(space, baseSize(0));
    const targetSpot = segs.find(q => q.at === pool.at && q.id === pool.id && inside(q, pool.cx, 12))
      ?? { at: pool.at, id: pool.id, l: pool.innerL, r: pool.innerR, y: pool.y, k: baseSize(0) };
    // 先把同屏原有叠罗汉温和解绑，全员一起泡汤
    for (const p of crew) {
      if (p.stackHost || p.stackRider) {
        p.detachHost();
        if (p.stackRider) {
          for (let up = p.stackRider; up; up = up.stackRider) {
            up.stackHost = null;
            up.manualStack = false;
            up.stackStayUntil = 0;
          }
          p.stackRider = null;
        }
        Object.assign(p, {
          mode: 'rest', act: 'idle', at: targetSpot.at, id: targetSpot.id,
          y: Math.min(p.y, floorY(space)), k: p.fullK, trip: null, then: null,
        });
      }
      p.inOnsen = false;
      p.onsenEntering = true;
    }
    redirectOnsenEntering();
    playSfx('splash', 0.24);
    pets[0]?.say(
      pool.at === 'dock'
        ? L('在 Dock 上支起桧木汤盆咯 ♨', 'Hinoki tub open on the Dock ♨')
        : L('水豚温泉开汤咯～放轻松 ♨', 'Hot-spring bath time~ relax ♨'),
      2.6,
      'happy'
    );
  });
  clearInterval(onsenTimer);
  onsenTimer = setInterval(() => {
    if (!onsenActive) return;
    if (time() >= onsenEndsAt) stopOnsenMode(true);
    else updateIslandActivity();
  }, 15000);
  updateIslandActivity();
  panel();
}

function toggleOnsenMode() {
  if (onsenActive) stopOnsenMode(false);
  else startOnsenMode();
}

function finishJuggleChallenge(reason = 'drop') {
  if (!challengeActive) return;
  const score = challengeCombo;
  challengeActive = false;
  challengeToy = null;
  clearTimeout(challengeClearTimer);
  if (score > 0 && reason === 'drop') {
    const isNew = score > bestJuggle;
    if (isNew) {
      bestJuggle = score;
      desk.storage.set('bestJuggle', bestJuggle);
      playSfx('chime', 0.30);
    }
    pets[0]?.say(
      isNew
        ? L(`颠球新纪录 x${score}！太强啦 ★`, `New juggle record x${score}! ★`)
        : L(`本局颠球 ${score} 连击（最高 ${bestJuggle}）`, `Juggle ended: x${score} (best ${bestJuggle})`),
      2.8,
      isNew ? 'happy' : 'orange'
    );
  }
  challengeClearTimer = setTimeout(() => {
    challengeClearTimer = 0;
    if (!challengeActive) updateIslandActivity();
  }, 2800);
  panel();
}

function recordChallengeHit(o, byUser = false) {
  if (!challengeActive || o !== challengeToy) return;
  challengeCombo++;
  const isNew = challengeCombo > bestJuggle;
  if (isNew && challengeCombo === bestJuggle + 1) {
    bestJuggle = challengeCombo;
    desk.storage.set('bestJuggle', bestJuggle);
    playSfx('chime', 0.28);
  } else {
    playSfx(byUser ? 'pop' : 'boop', 0.24);
  }
  updateIslandActivity();
}

function startJuggleChallenge() {
  if (!space || space.full) return;
  clearTimeout(challengeClearTimer);
  challengeClearTimer = 0;
  challengeActive = true;
  challengeCombo = 0;
  const targetScr = pets[0]?.scr || '';
  const sc = screenOf(targetScr);
  const sx = pets[0] ? clamp(pets[0].x, 90, sc.w - 90) : sc.w * 0.5;
  const sy = barBottom(sc) + 52;
  const o = spawnOrange(sx, sy, rand(-110, 110), -160, false, targetScr);
  if (o) {
    o.golden = true;
    o.challenge = true;
    o.born = time();
    challengeToy = o;
    assignOranges(true);
    playSfx('pop', 0.26);
    pets[0]?.say(L('颠球挑战开始！点橘子或让我顶球～', 'Juggle Challenge! Click or let me volley!'), 2.5, 'orange');
  } else {
    challengeActive = false;
  }
  updateIslandActivity();
  panel();
}

function gatherPets() {
  if (!space || space.full) return;
  if (onsenActive) stopOnsenMode(false);
  const targetScr = normScr(picked?.scr || '');
  const sc = screenOf(targetScr);
  withScreen(targetScr, () => {
    const flList = spots(sc, baseSize(0)).filter(q => q.at === 'floor' || q.at === 'dock');
    const center = flList.sort((a, b) => (b.r - b.l) - (a.r - a.l))[0];
    const barList = spots(sc, baseSize(0)).filter(q => q.at === 'bar');
    const dest = center ?? barList[0];
    if (!dest) return;
    const mid = (dest.l + dest.r) * 0.5;
    pets.forEach((p, idx) => {
      if (p.removed || p.grab) return;
      p.scr = targetScr;
      p.detachHost();
      p.scatterRiders();
      p.userMoved = false;
      p.places = spots(sc, p.fullK);
      const off = (idx - (pets.length - 1) * 0.5) * Math.min(86, p.half * 1.55);
      const tx = clamp(mid + off, dest.l, dest.r);
      if (p.mode === 'gone') p.settle();
      else p.go(dest, tx, true);
      p.next = 0;
    });
    playSfx('chirp', 0.24);
    pets[0]?.say(L('收到！全部集合到这里～', 'Coming! Whole crew gathered here~'), 2.0, 'happy');
  });
  wake();
}

// ---------- 音乐频谱踩点律动 & 实时歌词哼唱（API 12） ----------
function stopSpectrum() {
  if (specUnsub) {
    try { specUnsub(); } catch {}
    specUnsub = null;
  }
}
function syncSpectrum() {
  const want = !!curMedia?.playing && on('creative') && on('music_dance')
    && layerVisible && space && !space.full && !space.saver && !space.idle
    && typeof desk.media?.onSpectrum === 'function';
  if (!want) {
    stopSpectrum();
    return;
  }
  if (specUnsub) return;
  try {
    specUnsub = desk.media.onSpectrum({ bands: 16, fps: 20 }, frame => {
      if (!frame || frame.silent) {
        if (frame?.silent) stopSpectrum();
        return;
      }
      if (!on('creative') || !on('music_dance') || !layerVisible || !space || space.full || space.saver || space.idle) {
        stopSpectrum();
        return;
      }
      const bass = Number(frame.bass) || 0;
      const mid = Number(frame.mid) || 0;
      const high = Number(frame.high) || 0;
      specAvgBass = specAvgBass * 0.90 + bass * 0.10;
      const t = time();
      if (bass > specAvgBass + 0.13 && bass > 0.22 && t - specLastBeatAt >= 0.24) {
        specLastBeatAt = t;
        now = t;
        for (let i = 0; i < pets.length; i++) {
          const p = pets[i];
          if (p.removed || p.grab || p.mode === 'gone' || p.mode === 'fall' || p.mode === 'held' || p.act === 'sleep') continue;
          const energy = pets.length === 1 ? bass : (i % 3 === 0 ? bass : i % 3 === 1 ? mid : high);
          const amp = clamp(0.05 + energy * 0.06, 0.05, 0.11);
          p.squash(1 + amp, 1 - amp, true);
          p.next = 0;
        }
        loop();
      }
    });
  } catch {
    specUnsub = null;
  }
}

function initApi12Features() {
  // 1. 图层可见性（熄屏/全屏/游戏优先/遮挡自动暂停频谱与低频采样）
  try {
    if (typeof desk.layer?.onVisibility === 'function') {
      desk.layer.onVisibility(st => {
        if (!st) return;
        if (st.name === pets[0]?.name || st.name === 'capybara' || st.name === 'pet0') {
          layerVisible = !!st.visible;
          syncSpectrum();
        }
      });
    }
  } catch {}

  // 2. 全局快捷键命令注册
  try {
    if (typeof desk.commands?.register === 'function') {
      desk.commands.register('throw', { title: L('扔一颗橘子', 'Toss an orange') }, () => {
        now = time();
        const o = spawnOrange();
        if (o) { assignOranges(true); playSfx('pop', 0.24); }
        wake();
      });
      desk.commands.register('gather', { title: L('召集卡皮巴拉到身边', 'Summon capybaras here') }, () => {
        now = time();
        gatherPets();
      });
      desk.commands.register('juggle', { title: L('开启橘子颠球挑战', 'Start orange juggle challenge') }, () => {
        now = time();
        startJuggleChallenge();
      });
      desk.commands.register('onsen', { title: L('开启水豚温泉泡汤', 'Start capybara hot-spring bath') }, () => {
        now = time();
        toggleOnsenMode();
      });
    }
  } catch {}

  // 3. Dock 图标交互（点击图标时同屏空闲水豚欢呼小跳，悬停图标时眼神跟随）
  try {
    desk.on('dock.itemClicked', ({ id } = {}) => {
      if (!on('creative') || !space || space.full || space.saver || space.idle) return;
      now = time();
      for (const sc of screenList.length ? screenList : [space]) {
        const it = sc.dock?.items?.find(x => x.id === id);
        if (!it) continue;
        const scr = normScr(sc.id);
        const near = pets
          .filter(p => sameScr(p, { scr }) && !p.removed && p.mode === 'rest' && !p.grab && !p.stackRider && p.act !== 'sleep')
          .sort((a, b) => Math.abs(a.x - (it.x + it.w * 0.5)) - Math.abs(b.x - (it.x + it.w * 0.5)))[0];
        if (near && Math.abs(near.x - (it.x + it.w * 0.5)) < 420) {
          near.face = it.x + it.w * 0.5 >= near.x ? 1 : -1;
          near.squash(1.1, 0.9);
          near.play(['glad', 0.85], ['idle', 1]);
          withScreen(scr, () => spawnFx('crown_pop', near.x, near.y - near.headH, { scr }));
          near.next = 0;
          loop();
        }
        break;
      }
    });
    desk.on('dock.itemHovered', ({ id } = {}) => {
      if (!on('creative') || !space || space.full || space.saver || space.idle) return;
      const t = time();
      if (t - lastBarItemPokeAt < 0.08) return;
      lastBarItemPokeAt = t;
      for (const sc of screenList.length ? screenList : [space]) {
        const it = sc.dock?.items?.find(x => x.id === id);
        if (!it) continue;
        const scr = normScr(sc.id);
        const cx = it.x + it.w * 0.5, cy = it.y + it.h * 0.5;
        for (const p of pets) {
          if (sameScr(p, { scr }) && p.at === 'dock' && p.mode === 'rest' && !p.grab && Math.abs(p.x - cx) < 260) {
            p.mouse = { x: cx, y: cy };
          }
        }
        break;
      }
    });
  } catch {}

  // 4. 电脑电源与会话唤醒迎客（零额外权限）
  const greetUnlock = () => {
    if (!on('creative') || !space || space.full || space.saver) return;
    now = time();
    let greeted = false;
    for (const p of pets) {
      if (p.removed || p.grab || p.stackHost || p.stackRider || p.mode !== 'rest') continue;
      p.play(['lie', undefined, true], ['shake'], ['glad', 1.1], ['idle', 1]);
      p.next = 0;
      if (!greeted) {
        greeted = true;
        p.say(pickLine('unlock_greet', [L('欢迎回来！继续稳稳陪你～', 'Welcome back! Staying chill with you~'), L('伸个懒腰，一起加油！', 'Big stretch! Ready when you are!')]), 2.4, 'happy');
        playSfx('chirp', 0.22);
      }
    }
    loop();
  };
  try { desk.on('system.unlock', greetUnlock); } catch {}
  try { desk.on('system.resume', greetUnlock); } catch {}
  try {
    desk.on('power', async () => {
      if (typeof desk.system?.power !== 'function' || !on('creative') || !space || space.full) return;
      try {
        const info = await desk.system.power();
        const prev = lastPowerInfo;
        lastPowerInfo = info;
        if (!prev || !info?.battery) return;
        now = time();
        if (!prev.battery?.charging && info.battery.charging) {
          for (const p of pets) {
            if (p.removed || p.grab) continue;
            p.squash(1.12, 0.88);
            withScreen(p.scr, () => spawnFx('bolt', p.x, p.y - p.headH * 0.8, { scr: p.scr }));
            p.next = 0;
          }
          playSfx('chirp', 0.26);
          pets[0]?.say(L('充上电啦，元气满满 ⚡', 'Plugged in! Fully charged vibes ⚡'), 2.4, 'happy');
          loop();
        } else if (!info.battery.charging && Number(info.battery.percent) <= 20 && (!prev.battery || prev.battery.percent > 20)) {
          pets[0]?.say(L('电量有点低啦，插电歇会儿吧～', 'Battery running low—time to plug in~'), 2.6, 'sleep');
          loop();
        }
      } catch {}
    });
  } catch {}

  // 5. 低频 CPU / 内存状态陪伴（每 25 秒采样一次，仅活跃可见时执行）
  sysStatsTimer = setInterval(async () => {
    if (!on('creative') || !layerVisible || !space || space.full || space.saver || space.idle) return;
    if (typeof desk.system?.stats !== 'function') return;
    const t = time();
    if (t - lastStatsSampleAt < 20) return;
    lastStatsSampleAt = t;
    try {
      const st = await desk.system.stats();
      if (!st) return;
      now = time();
      if (Number(st.cpu) >= 78 && now - lastCpuSayAt >= 90) {
        lastCpuSayAt = now;
        for (const p of pets) {
          if (p.removed || p.onWall) continue;
          withScreen(p.scr, () => spawnFx('steam', p.x, p.y - p.headH * 0.92, { scr: p.scr }));
          p.next = 0;
        }
        pets[0]?.say(L(`CPU ${Math.round(st.cpu)}% 热乎乎的，正好泡温泉～`, `CPU at ${Math.round(st.cpu)}%—toasty hot spring!`), 2.6, 'chill');
        loop();
      } else if (Number(st.mem) >= 88 && now - lastMemSayAt >= 120) {
        lastMemSayAt = now;
        pets[0]?.say(L(`内存 ${Math.round(st.mem)}% 有点挤，我抱紧点～`, `RAM at ${Math.round(st.mem)}%, squeezing in~`), 2.4, 'oops');
        loop();
      }
    } catch {}
  }, 25000);

  // 6. API 12 媒体进度与实时歌词哼唱
  try {
    if (typeof desk.media?.onProgress === 'function') {
      desk.media.onProgress(m => {
        const prevTitle = curMedia?.title;
        curMedia = m ? { ...m } : null;
        syncSpectrum();
        if (!m || !m.playing || !on('creative') || !on('music_dance') || !layerVisible || !space || space.full || space.saver || space.idle) return;
        now = time();
        if (m.title && m.title !== prevTitle && now - lastLyricSayAt >= 12) {
          lastLyricSayAt = now;
          const singer = pets.find(p => !p.removed && p.mode === 'rest' && p.act !== 'sleep');
          if (singer) {
            const snippet = m.title.length > 16 ? m.title.slice(0, 15) + '…' : m.title;
            singer.say(L(`♪ 在听《${snippet}》`, `♪ Playing "${snippet}"`), 2.3, 'happy', true);
          }
        } else if (m.lyric && now - lastLyricSayAt >= 28) {
          lastLyricSayAt = now;
          const singer = pets.find(p => !p.removed && p.mode === 'rest' && p.act !== 'sleep');
          if (singer) {
            const lyr = String(m.lyric).trim();
            if (lyr) {
              const snippet = lyr.length > 16 ? lyr.slice(0, 15) + '…' : lyr;
              singer.say(`♪ 「${snippet}」`, 2.2, 'happy', true);
            }
          }
        }
      });
    }
    if (typeof desk.media?.on === 'function') {
      desk.media.on(m => {
        if (!m) return;
        curMedia = { ...(curMedia || {}), title: m.title, artist: m.artist, playing: m.playing };
        syncSpectrum();
      });
    }
  } catch {}

  // 7. 卸载清理
  try {
    desk.on('unload', () => {
      stopSpectrum();
      clearInterval(sysStatsTimer);
      clearInterval(onsenTimer);
      clearTimeout(challengeClearTimer);
      try { desk.island?.(null); } catch {}
    });
  } catch {}
}
const canPeer = typeof desk.send === 'function';
let paperPlaneOnline = false, paperPlaneSeenAt = 0, planeDropTipAt = 0, planeLandTipAt = 0, planeBonkTipAt = 0;
let planeGustTipAt = 0, planeRingTipAt = 0, planeBallReturnAt = 0;
let planeFrogTipAt = 0, planeSquashTipAt = 0, planeSplashTipAt = 0, planeOrigamiTipAt = 0;
let windGustDir = 1, windGustStart = 0, windGustUntil = 0;
let planeFan = null;
let lastAirdropCallAt = 0, lastTowerBeaconAt = 0;

function setPlaneOnline(online) {
  if (!online) planeFan = null;
  if (paperPlaneOnline === online) return;
  paperPlaneOnline = online;
  refreshMenu();
  panel();
}

function sendPlane(data) {
  if (!canPeer) return false;
  try { desk.send('paper-plane', data); return true; } catch { setPlaneOnline(false); return false; }
}

function syncPlaneAlive() {
  if (!paperPlaneOnline) return false;
  if (space?.full || now - paperPlaneSeenAt <= 2.5) return true;
  if (typeof desk.peers === 'function') {
    try {
      if (!desk.peers('paper-plane').length) { setPlaneOnline(false); return false; }
      paperPlaneSeenAt = now;
      return true;
    } catch { setPlaneOnline(false); return false; }
  }
  if (now - paperPlaneSeenAt > 180) { setPlaneOnline(false); return false; }
  return true;
}
// 只迁移宿主会接受的旧值，否则本地设置会被宿主拒绝的值覆盖。
{
  const saved = desk.storage.get('quick', {}) ?? {};
  const allowed = { floor_top: ['0', '1'], dodge: ['0', '1'], sfx: ['0', '1'], music_dance: ['0', '1'], multiscreen: ['0', '1'], pin: PIN_ZONES,
    physics: Object.keys(PHYS), fx: FX_MODES, hat: HAT_MODES, fps: ['auto', '60', '30'] };
  for (const [k, choices] of Object.entries(allowed)) {
    const value = String(saved[k]);
    if (!choices.includes(value)) continue;
    if (typeof desk.set === 'function') setOpt(k, value);
    else quick[k] = value;
  }
  if (Object.keys(saved).length !== Object.keys(quick).length) desk.storage.set('quick', quick);
}
if (pinZone() !== 'free' && lastPinChoice !== pinZone()) rememberPin(pinZone());

// ---------- 同伴救援：逐帧复用预测结果，最后一小段沿用上次的落点 ----------
const catchPrediction = {};
function predictFallX(falling, targetY, out = catchPrediction) {
  const sc = screenOf(falling.scr) || space;
  const dy = targetY - falling.y;
  if (!sc || falling.mode !== 'fall' || falling.removed || falling.v <= -380 || dy < 68) return null;
  const P = phys(), v = falling.v;
  const t = (Math.sqrt(v * v + 2 * P.g * dy) - v) / P.g;
  if (t < 0.08 || t > 1.45) return null;
  const left = falling.half, right = sc.w - left;
  const x = falling.x + falling.vx * t;
  out.x = x < left ? left + (left - x) * P.wallR : x > right ? right - (x - right) * P.wallR : x;
  out.t = t;
  return out;
}

function towerTop(base) {
  while (base.stackRider) base = base.stackRider;
  return base;
}

function catchBase(c) {
  return !c.removed && !c.grab && !c.stackHost && !(c.inOnsen && onsenActive) && !(c.onsenEntering && onsenActive)
    && (c.mode === 'rest' || c.mode === 'walk')
    && flatSurface(c.at) && c.act !== 'sleep' && now - c.lastHitBy >= 0.45;
}

function needsCatch(p) {
  return p.mode === 'fall' && !p.removed && !p.grab && !p.disbanding && !p.stackRider && !p.towerFall;
}

function readyToCatch(c) {
  return catchBase(c) && !c.userMoved && !(c.inOnsen && onsenActive) && !(c.onsenEntering && onsenActive)
    && c.act !== 'eat' && !inFormation(c) && !c.lureToy
    && !c.followTarget && !c.rollUntil && towerTop(c).stackDepth() < 4;
}

function stopCatching(c) {
  c.catchTarget = null;
  if ((c.mode === 'rest' && c.act === 'look') || (c.mode === 'walk' && c.act === 'run' && !c.followTarget && !c.lureToy)) {
    c.mode = 'rest'; c.act = 'idle'; c.goal = undefined; c.since = now; c.until = now + 0.6;
  }
  c.next = 0;
}

function updateCatchers() {
  const enabled = pets.length >= 2 && on('creative') && space && !space.full && !space.idle && !space.saver;
  let hasFall = false;
  for (let i = 0; i < pets.length; i++) {
    const p = pets[i], target = p.catchTarget;
    if (target && (!enabled || !sameScr(p, target) || !needsCatch(target) || !readyToCatch(p) || !withScreen(p.scr, () => p.here))) stopCatching(p);
    if (needsCatch(p)) hasFall = true;
  }
  if (!enabled || !hasFall) return;
  for (let i = 0; i < pets.length; i++) {
    const falling = pets[i];
    if (!needsCatch(falling)) continue;
    let c = null, goalX = 0, best = Infinity;
    for (let j = 0; j < pets.length; j++) {
      const p = pets[j], bound = p.catchTarget === falling;
      if (p === falling || !sameScr(p, falling) || (!bound && (p.catchTarget || !readyToCatch(p)))) continue;
      const q = withScreen(p.scr, () => p.here);
      if (!q) continue;
      const top = towerTop(p);
      const seatY = top.y - (SEATS[top.act] ?? SEATS.sitting)[0] * top.k;
      const pred = predictFallX(falling, seatY, catchPrediction);
      if (!pred) {
        if (!bound) continue;
        c = p; goalX = clamp(p.catchGoal, q.l, q.r);
        break;
      }
      const dx = Math.abs(pred.x - top.x);
      if (!bound && (!inside(q, pred.x, p.half * 1.4) || (p.stackRider
          ? dx > (top.half + falling.half) * 0.9 : dx > Math.max(210, pred.t * 365 * p.k)))) continue;
      const goal = clamp(pred.x - (p.face * SEATS.sit[1] * p.k + falling.face * 6 * falling.fullK), q.l, q.r);
      const score = p.stackRider ? dx : Math.abs(goal - p.x) / p.k;
      if (bound || score < best) { c = p; goalX = goal; best = score; }
      if (bound) break;
    }
    if (!c) continue;
    if (!c.catchTarget) {
      c.catchTarget = falling;
      c.chaseToy = c.then = c.meet = null;
      c.plan.length = 0; c.back = false; c.far = 0; c.hoverStart = 0;
    }
    c.catchGoal = goalX;
    c.next = 0;
    if (!c.stackRider && Math.abs(goalX - c.x) > 16) {
      c.mode = 'walk'; c.act = 'run'; c.goal = goalX; c.face = goalX < c.x ? -1 : 1;
    } else {
      c.mode = 'rest'; c.act = 'look'; c.goal = undefined;
      c.face = falling.x >= c.x ? 1 : -1;
      c.until = now + 0.5;
      if (now - c.lastCatchCallAt >= 3.2) {
        c.lastCatchCallAt = now;
        c.squash(1.08, 0.92);
        c.say(any([L('我来接住你！', "I'll catch you!"), L('往我头上落！', 'Aim for my head!'), L('接着呢别怕！', 'Gotcha covered!')]));
      }
    }
  }
}

// ---------- 暖系情绪对话气泡（5 档情绪主题、精确头顶锚定、4px 高精度小尾巴、多气泡避让与渐变外观） ----------
const TALK_THEMES = {
  chill:  { border: '#C69C72', shadow: '#2B1B0E38', bg: '#FFF6E8', hiBg: '#FFFDF8', hi: '#FFFFFFCC', fg: '#4A3222', badge: '#D4A06A' },
  happy:  { border: '#E58F83', shadow: '#3D1D1A38', bg: '#FFECE8', hiBg: '#FFF9F7', hi: '#FFFFFFCC', fg: '#572B27', badge: '#FF6B8B' },
  orange: { border: '#E59638', shadow: '#3B220B38', bg: '#FFF0D6', hiBg: '#FFFBF2', hi: '#FFFFFFCC', fg: '#593610', badge: '#FF9F1C' },
  oops:   { border: '#DC7659', shadow: '#3A19103A', bg: '#FFEBE2', hiBg: '#FFF8F4', hi: '#FFFFFFCC', fg: '#5C281B', badge: '#FF5A36' },
  sleep:  { border: '#8EA3C2', shadow: '#1D293A38', bg: '#E7EFFA', hiBg: '#F8FBFF', hi: '#FFFFFFCC', fg: '#334359', badge: '#7B9ACC' },
};
function inferMood(text, mood) {
  if (mood && Object.prototype.hasOwnProperty.call(TALK_THEMES, mood)) return mood;
  const s = String(text);
  if (/[♥♪★]|舒服|贴贴|欢迎|回来|满分|合唱|广播操|团队|胜利|谢谢|仗义|好球|好准|Purr|comfy|Happy|Victory|Thanks|Welcome|10\/10/i.test(s)) return 'happy';
  if (/橘|香|甜|开饭|皇冠|爆汁|顶球|排球|颠球|orange|yum|crown|volley|juggle|juicy/i.test(s)) return 'orange';
  if (/睡|困|梦|哈欠|夜深|熬|五分钟|Zzz|nap|sleep|yawn|dream/i.test(s)) return 'sleep';
  if (/哎|哇|晕|重|压扁|塌|散架|穿了|碎啦|空啦|地震|飞了|甩飞|烫|抓不住|@_@|Whoa|Oops|Heavy|Timber|Dizzy|Squished|meteor/i.test(s)) return 'oops';
  return 'chill';
}
const NARROW_CJK = new Set([...'，。！？：；、（）「」【】…—～·']);
const NARROW_ASCII = new Set([...' iIl1.,!:\';|`']);
function measureTalkW(str) {
  let px = 0;
  for (const ch of str) {
    const code = ch.charCodeAt(0);
    if (code > 255) px += NARROW_CJK.has(ch) ? 10.4 : (ch === '♥' || ch === '♪' || ch === '★' || ch === '✦') ? 10.6 : 12.2;
    else if (NARROW_ASCII.has(ch)) px += 4.0;
    else if (code >= 65 && code <= 90) px += 7.6;
    else px += 6.6;
  }
  return px;
}

class Pet {
  constructor(i) {
    // v0.3.1 宿主右键按插件 ID 查找命中图层，首只水豚命名为 desk.id 以兼容 v0.3.1 及后续版本
    this.i = i; this.name = i === 0 ? (desk.id || 'capybara') : `pet${i}`;
    Object.assign(this, {
      x: 0, y: 0, scr: '', k: baseSize(i), scaleMul: 1, face: any([-1, 1]), at: null, id: undefined,
      mode: 'gone', act: 'idle', since: now, until: 0, plan: [], far: 0, places: [],
      inOnsen: false, onsenEntering: false,
      shown: '', paint: {}, move: {}, lastNear: 0, lastBarTurn: 0, next: 0, talk: null, mouse: null, removed: false, userMoved: false,
      // 物理与创意状态
      vx: 0, v: 0, sx: 1, sy: 1, freezeUntil: 0, bounces: 0, maxImpactV: 0,
      barBroken: false, winBroken: new Set(), wallDir: 0, wallEnd: 0, wallGoalY: 0, wallCatch: false, wallDecel: 0, wallStopY: 0,
      stackHost: null, stackRider: null, stackPreview: false, nextSweat: 0, waveAt: 0,
      swayUntil: 0, chimeAmp: 0, nextChimeAt: 0, lastNearWake: 0,
      seat: {}, wheelCount: 0, wheelResetAt: 0, lastSwapAt: 0,
      ledge: null, winAnchor: null, lastWinRideSay: 0,
      catchTarget: null, catchGoal: 0, lastCatchCallAt: -Infinity, disbanding: false,
      nearSample: null, nextBreezeAt: 0, nextOrbitAt: 0, orbitSum: 0, orbitStart: 0,
      manualStack: false, stackStayUntil: 0, nextCarryAt: 0, paperHatUntil: 0,
      hasOrange: true, extraOranges: 0, orangeRegrowAt: 0, chaseToy: null, lureToy: null,
      crownSettleAt: 0, lureSettled: false, lastLureTurn: 0,
      tilt: 0, spinV: 0, nextWind: 0, bowlingChain: 0, chainUntil: 0, rollUntil: 0,
      followTarget: null, trainUntil: 0, nextBounce: 0, cheerAt: 0, grab: null,
      lastHitBy: 0, lastDodge: 0, hoverStart: 0, hoverPos: null,
      patCount: 0, lastPat: 0, shakeLog: [], nextZzz: 0, dreaming: false,
      planSpot: null, planWall: null, vaultCoolUntil: 0, nextVaultSayAt: 0, lastSepAt: 0, nextSteamAt: 0,
      coyoteUntil: 0, coyoteVx: 0, winShake: [], chimney: null,
      collapseAt: 0, collapseWarned: false, lastSway: 0, greetSize: 0,
      swayPhase: 0, swayClock: 0, swaySmooth: 0, collapseDir: 0,
    });
  }
  get fullK() { return clamp(baseSize(this.i) * this.scaleMul, 0.24, 1.85); }
  get half() { return (CELL.bw * this.k) / 2; }
  get headH() { return CELL.bh * this.k; }
  get here() {
    if (this.mode !== 'rest' && this.mode !== 'walk' && this.mode !== 'slide') return;
    for (const p of this.places) if (p.at === this.at && p.id === this.id && inside(p, this.x)) return p;
  }
  mates(p) { return pets.filter(o => o !== this && sameScr(this, o) && o.mode !== 'gone' && o.mode !== 'held' && o.mode !== 'stack' && o.at === p.at && Math.abs(o.y - p.y) < 2); }
  matePos(o, p) {
    if (o === this || !sameScr(this, o) || o.removed || o.mode === 'gone' || o.mode === 'held' || o.mode === 'stack' || (o.inOnsen && onsenActive)) return null;
    if (o.trip && !o.trip.stackTarget && !o.trip.wallTarget && o.trip.p
        && o.trip.p.at === p.at && o.trip.p.id === p.id && Math.abs(o.trip.p.y - p.y) < 3) {
      return o.trip.runAfter ?? o.trip.to.x;
    }
    if (o.planSpot && o.planSpot.at === p.at && o.planSpot.id === p.id && Math.abs(o.planSpot.y - p.y) < 3) {
      return o.planSpot.x;
    }
    if (!o.trip && o.at === p.at && o.id === p.id && Math.abs(o.y - p.y) < 3) {
      return o.goal ?? o.x;
    }
    return null;
  }
  mateHalf(o, p) {
    if (o.trip && !o.trip.stackTarget && !o.trip.wallTarget && o.trip.p?.at === p.at) return (CELL.bw * o.trip.p.k) / 2;
    if (o.planSpot && o.planSpot.at === p.at) return (CELL.bw * o.planSpot.k) / 2;
    return o.half;
  }
  spotSlot(p, want, gapMul = 1.08) {
    const myHalf = (CELL.bw * p.k) / 2;
    const occ = [];
    for (let i = 0; i < pets.length; i++) {
      const o = pets[i];
      const mx = this.matePos(o, p);
      if (mx == null) continue;
      occ.push([mx, this.mateHalf(o, p)]);
      if (!o.trip && o.at === p.at && o.id === p.id && Math.abs(o.y - p.y) < 3 && Math.abs(o.x - mx) > 8) {
        occ.push([o.x, o.half * 0.85]);
      }
    }
    const base = clamp(want ?? rand(p.l, p.r), p.l, p.r);
    if (!occ.length) return base;
    const clearance = x => {
      let minC = Infinity;
      for (let i = 0; i < occ.length; i++) {
        const c = Math.abs(x - occ[i][0]) - (myHalf + occ[i][1]) * gapMul;
        if (c < minC) minC = c;
      }
      return minC;
    };
    const c0 = clearance(base);
    if (c0 >= 0) return base;
    let bestX = base, bestC = c0;
    const step = Math.max(7, myHalf * 0.5);
    const maxSpan = Math.max(base - p.l, p.r - base);
    const maxK = Math.ceil(maxSpan / step) + 1;
    for (let k = 1; k <= maxK; k++) {
      const off = k * step;
      for (const sgn of [-1, 1]) {
        const cand = base + sgn * off;
        if (cand < p.l - 0.5 || cand > p.r + 0.5) continue;
        const cx = clamp(cand, p.l, p.r);
        const c = clearance(cx);
        if (c >= 0) return cx;
        if (c > bestC) { bestC = c; bestX = cx; }
      }
    }
    for (const edge of [p.l, p.r]) {
      const c = clearance(edge);
      if (c > bestC) { bestC = c; bestX = edge; }
    }
    return bestX;
  }
  separateFromMates(p = this.here) {
    if (!p || (this.inOnsen && onsenActive) || (this.onsenEntering && onsenActive) || this.mode !== 'rest' || this.stackHost || this.stackRider || this.grab || inFormation(this) || this.lureToy) return false;
    let hit = null;
    for (let i = 0; i < pets.length; i++) {
      const o = pets[i];
      if (o === this || !sameScr(this, o) || o.removed || (o.inOnsen && onsenActive) || o.mode !== 'rest' || o.stackHost || o.grab || inFormation(o)) continue;
      if (o.at !== p.at || o.id !== p.id || Math.abs(o.y - p.y) >= 3) continue;
      const ratio = this.pairedNap && o.pairedNap ? 0.72 : 0.86;
      if (Math.abs(o.x - this.x) < (o.half + this.half) * ratio) { hit = o; break; }
    }
    if (!hit) return false;
    this.lastSepAt = now;
    const slotX = this.spotSlot(p, this.x, 1.04);
    let clearAll = true;
    for (let i = 0; i < pets.length; i++) {
      const m = pets[i];
      if (m === this || !sameScr(this, m) || m.removed || m.mode !== 'rest' || m.stackHost || m.grab) continue;
      if (m.at !== p.at || m.id !== p.id || Math.abs(m.y - p.y) >= 3) continue;
      if (Math.abs(slotX - m.x) < (m.half + this.half) * 0.84) { clearAll = false; break; }
    }
    if (clearAll && Math.abs(slotX - this.x) >= 6) {
      this.squash(0.94, 1.06);
      hit.squash(0.95, 1.05);
      hit.next = 0;
      this.walk(slotX, Math.abs(slotX - this.x) > 120);
      return true;
    }
    const sameZone = this.free(this.places.filter(q => q !== p && q.at === p.at));
    const alt = sameZone.find(q => q.r - q.l >= this.half * 2.05);
    if (alt) {
      this.go(alt, this.spotSlot(alt, this.x));
      return true;
    }
    if (on('creative') && this.fitsStack(towerTop(hit))) {
      this.tryStack(towerTop(hit), false);
      return true;
    }
    return false;
  }
  stackDepth() { let d = 0, h = this.stackHost; while (h && d < 5) { d++; h = h.stackHost; } return d; }
  stackRoot() {
    let p = this;
    for (let d = 0; d < 4 && p.stackHost; d++) p = p.stackHost;
    return p;
  }
  tower() {
    const tower = [this];
    for (let p = this.stackRider; p && tower.length < 5; p = p.stackRider) tower.push(p);
    return tower;
  }
  stackProtected() {
    let p = this.stackRoot();
    for (let d = 0; p && d < 5; d++, p = p.stackRider) {
      if (now < p.paperHatUntil || (p.manualStack && now < p.stackStayUntil)) return true;
    }
    return false;
  }
  riderLoad() {
    let load = 0, p = this.stackRider;
    for (let d = 0; p && d < 4; d++, p = p.stackRider) load += p.k;
    return load;
  }
  canHost(expectRider = null, guard = 0) {
    if (guard > 4 || this.removed || !pets.includes(this)) return false;
    if (this.inOnsen && onsenActive) return false;
    if (!expectRider && this.grab) return false;
    if (this.stackRider && this.stackRider !== expectRider) return false;
    // 端塔或整座空降/滑行时整条链的 at 都可能为空。先沿链验证现有骑手，再检查支撑面。
    if (this.mode === 'held') return !!(expectRider && this.grab?.carryTower);
    if (this.mode === 'fall' || this.mode === 'slide') return !!(expectRider && this.towerFall);
    if (this.mode === 'stack') return !!this.stackHost && this.stackHost.canHost(this, guard + 1);
    if (!stackSurface(this.at)) return false;
    if (this.at === 'wall') return this.mode === 'wallcling';
    if (this.mode === 'rest') return true;
    return this.mode === 'walk' && this.at !== 'bar' && !!expectRider && this.act === 'walk' && !expectRider.stackRider;
  }
  fitsStack(host) {
    if (!host || host === this || !sameScr(this, host) || !host.canHost()) return false;
    const sc = screenOf(host.scr) || space;
    const root = host.stackRoot();
    if (root === this || root.grab) return false;
    if (root.at === 'wall' ? root.mode !== 'wallcling' : root.mode !== 'rest') return false;
    if (this.stackRider && !(this.mode === 'held' && this.grab?.carryTower)) return false;
    let depth = host.stackDepth() + 1, top = this;
    while (top.stackRider && depth < 5) { top = top.stackRider; depth++; }
    if (depth >= 5) return false;
    if (root.at === 'wall') {
      let span = (SEATS[host.act] ?? SEATS.sitting)[0] * host.k;
      for (let p = this; p; p = p.stackRider) span += (p.stackRider ? SEATS.sit[0] : CELL.bh + p.extraOranges * 20) * p.fullK;
      const halfMax = Math.max(root.half, (CELL.bw * this.fullK) / 2);
      return span <= sc.w * 0.82 && root.y >= barBottom(sc) + halfMax + 8 && root.y <= floorY(sc) - halfMax - 8;
    }
    if (isBarHangRoot(root)) {
      let botY = host.y;
      for (let p = this, h = host; p; h = p, p = p.stackRider) botY += (h === root ? 92 : 88) * hangScale(p);
      return botY + 12 <= floorY(sc) - 24;
    }
    let seatY = host.y - (SEATS[host.act] ?? SEATS.sitting)[0] * host.k;
    for (let p = this; p.stackRider; p = p.stackRider) seatY -= SEATS.sit[0] * p.fullK;
    return seatY - (CELL.bh + top.extraOranges * 20) * top.fullK >= (root.at === 'bar' ? 4 : barBottom(sc) + 8);
  }
  // 由底座一次向上/向内/向下传播。每一层只加一份相邻层的摆幅差，避免累计成 d*(d+1)/2。
  syncStackPos(d = 0, sway = 0, lift = 0) {
    if (d === 0 && this.stackHost) {
      const base = this.stackRoot();
      if (!base.stackHost) base.syncStackPos();
      return;
    }
    const up = this.stackRider;
    if (!up || d >= 4) return;
    const root = d === 0 ? this : this.stackRoot();
    const wall = isWallRoot(root), barHang = isBarHangRoot(root);
    if (!d) {
      if (this.mode === 'held' || this.towerFall) {
        this.swaySmooth = 0;
        this.swayClock = now;
        this.lastSway = sway;
      } else {
        const sameTick = this.swayClock === now;
        const dtSway = this.swayClock > 0 ? clamp(now - this.swayClock, 0, 0.08) : 0.016;
        this.swayClock = now;
        let targetSway = 0, omega = 0;
        if (playfulPhysics()) {
          const { countScore, topHeavyScore } = towerMetrics(this);
          const th = Math.min(topHeavyScore, 1.35);
          if (this.collapseAt > 0) {
            const rem = Math.max(0, this.collapseAt - now);
            const warnProg = clamp(1 - rem / 2.8, 0, 1);
            omega = 2.6 + countScore * 0.85 + th * 0.7 + warnProg * 3.2;
            const amp = clamp(0.75 + countScore * 0.8 + th * 0.85, 0.75, 2.7) * (1 + warnProg * 0.65);
            const bias = warnProg * warnProg * 1.4 * (this.collapseDir || this.face || 1);
            if (!sameTick) this.swayPhase = (this.swayPhase + dtSway * omega) % (Math.PI * 20);
            const ph = this.swayPhase + this.i * 0.7;
            targetSway += amp * Math.sin(ph) + (th > 0.2 ? 0.18 * amp * warnProg * Math.sin(ph * 1.6 + 0.9) : 0) + bias;
          } else if (this.chimeAmp > 0.15) {
            omega = 3.8;
            if (!sameTick) this.swayPhase = (this.swayPhase + dtSway * omega) % (Math.PI * 20);
            targetSway += clamp(this.chimeAmp * 0.72, 0, 6.2) * Math.sin(this.swayPhase + this.i * 0.5);
          } else if (now < (this.swayUntil || 0) && (up.stackRider || barHang || wall || th > 0.1)) {
            const env = clamp((this.swayUntil - now) / 1.5, 0, 1);
            omega = barHang ? 2.8 : (2.0 + countScore * 0.55 + th * 0.45);
            if (!sameTick) this.swayPhase = (this.swayPhase + dtSway * omega) % (Math.PI * 20);
            const amp = barHang ? 1.85 : clamp(0.75 + countScore * 0.55 + th * 0.6, 0.75, 2.15);
            targetSway += env * amp * Math.sin(this.swayPhase + this.i * 0.5);
          }
        }
        if (now < windGustUntil) targetSway += windGustDir * 2.6 * Math.sin((now - windGustStart) * 4.0);
        targetSway = clamp(targetSway, -5.2, 5.2);
        if (!sameTick) {
          const alpha = 1 - Math.exp(-dtSway * 10);
          this.swaySmooth += (targetSway - this.swaySmooth) * alpha;
          if (Math.abs(targetSway) < 0.01 && Math.abs(this.swaySmooth) < 0.03) this.swaySmooth = 0;
        }
        sway += this.swaySmooth;
        this.lastSway = sway;
      }
    }
    const seat = stackSeat(this, up, up.seat);
    if (wall) {
      up.wallDir = root.wallDir || this.wallDir || -1;
      up.face = root.face;
      up.k = up.fullK;
      up.x = seat.x + sway * 0.32;
      up.y = seat.y + sway * 0.95 + lift;
      up.tilt = 0;
    } else if (barHang) {
      up.k = hangScale(up);
      if (up.act !== 'eat' && up.act !== 'lie') up.act = 'cling';
      up.x = seat.x + sway * 1.12 * (1 + d * 0.16);
      up.y = seat.y + lift;
      if (!up.rollUntil) up.tilt = clamp(-sway * (0.85 + d * 0.42), -12, 12);
    } else {
      up.k = up.fullK;
      up.x = seat.x + sway * 0.86 * (1 + d * 0.26);
      up.y = seat.y + lift;
      if (!up.rollUntil) up.tilt = clamp(sway * (0.75 + d * 0.42), -15, 15);
    }
    up.at = this.at; up.id = this.id;
    up.syncStackPos(d + 1, sway, lift * 0.85);
  }
  attachToStack(host, manual = false) {
    const carrying = manual && this.mode === 'held' && this.grab?.carryTower;
    if ((this.grab && !carrying) || this.removed || !this.fitsStack(host)) return false;
    if (carrying) this.grab = null; // 松手预览和高度检查结束后再清除端塔标记。
    this.planSpot = null;
    this.detachHost();
    const base = host.stackRoot();
    if (manual && formation && (inFormation(this) || inFormation(host) || inFormation(base))) formation = null;
    const wall = base.at === 'wall', barHang = isBarHangRoot(base);
    // 先连好两端，再分派弹出的橘子，避免把新底座也派去追。
    host.stackRider = this;
    this.manualStack = manual;
    this.stackStayUntil = now + (manual ? rand(60, 90) : rand(16, 28));
    Object.assign(this, {
      stackHost: host, mode: 'stack', act: barHang ? 'cling' : 'sit', since: now, until: this.stackStayUntil,
      k: barHang ? hangScale(this) : this.fullK, at: base.at, id: base.id,
      wallDir: wall ? base.wallDir : 0, face: wall ? base.face : this.face,
      back: false, trip: null, then: null, meet: null, goal: undefined, plan: [],
      chaseToy: null, followTarget: null, vx: 0, v: 0, spinV: 0, tilt: 0, next: 0,
    });
    base.swayUntil = Math.max(base.swayUntil || 0, now + 2.8);
    scheduleTowerCollapse(base);
    const tower = base.tower();
    for (let i = 0; i < tower.length; i++) {
      const p = tower[tower.length - 1 - i];
      if (carrying && p.stackHost) p.keepStackSeat();
      if (p.stackHost) {
        p.at = base.at; p.id = base.id;
        p.wallDir = wall ? base.wallDir : 0;
        if (wall) p.face = base.face;
        p.k = barHang ? hangScale(p) : p.fullK;
        if (barHang && p.act !== 'eat') p.act = 'cling';
      }
      if (!barHang && p.stackRider && (p.mode === 'rest' || p.mode === 'stack' || p.mode === 'wallcling') && p.act !== 'sit' && p.act !== 'eat') {
        p.act = 'sit'; p.since = now; p.back = false; p.plan.length = 0;
        p.then = p.meet = null; p.rollUntil = p.tilt = 0; p.dreaming = false;
      }
      p.waveAt = now + i * 0.052; p.waveStrength = 0.2 * Math.pow(0.82, i);
      p.next = 0; p.until = Math.max(p.until, now + 5);
      p.lastDodge = now; p.hoverStart = 0;
    }
    base.syncStackPos();
    const spireNow = towerTop(base);
    for (let ti = 0; ti < toys.length; ti++) {
      if (toys[ti].stackCascade && toys[ti].stackCascade.stackRoot() === base) {
        toys[ti].stackCascade = spireNow;
      }
    }
    if (barHang) {
      if (!base.hasOrange && this.hasOrange) {
        base.restoreOrange();
        this.hasOrange = false;
        this.orangeRegrowAt = now + rand(18, 26);
        spawnFx('crown_pop', base.x, Math.max(8, base.y - base.headH));
      }
      this.extraOranges = 0;
    } else {
      host.cascadeStackOrange(spireNow);
    }
    this.onUserSettled(base.at, true);
    for (const p of tower) {
      p.draw();
      if (p.talk) p.updateTalk();
    }
    ensureStackZ(base);
    if (paperPlaneOnline && tower.length >= 3 && now - lastTowerBeaconAt > 12) {
      lastTowerBeaconAt = now;
      const top = tower[tower.length - 1];
      sendPlane({ t: 'tower_beacon', name: top.name, x: Math.round(top.x), y: Math.round(top.headPos().y), layers: tower.length });
    }
    if (now >= (this.victoryUntil ?? 0)) {
      const msg = wall
        ? pickLine('stack_wall', [L('壁虎叠罗汉！', 'Wall-stack acrobat!'), L('人体旗帜稳住！', 'Human flag steady!'), L('横着叠也超稳～', 'Sideways tower!')])
        : barHang
          ? pickLine('stack_bar', [L('猴子捞月挂稳啦！', 'Monkey-chain locked in!'), L('水豚风铃 +1 ♪', 'Capy wind-chime +1 ♪'), L('抓紧楼上的小脚丫！', 'Holding onto your paws!')])
          : tower.length >= 4
            ? pickLine('stack_high', [L('海拔好高，快摸到天花板啦！', 'Almost touching the ceiling!'), L('高处不胜寒，还好有橘子', 'High altitude, orange steady')])
            : pickLine('stack_std', [L('叠高高！', 'Stacked!'), L('视野真好', 'Nice view!'), L('稳稳落座～', 'Cozy seat up here~')]);
      this.say(msg, 1.7);
    }
    return true;
  }
  keepStackSeat() {
    this.userMoved = false; this.manualStack = true;
    const base = this.stackRoot();
    this.k = isBarHangRoot(base) ? hangScale(this) : this.fullK;
    this.places = spots(space, this.fullK);
    this.stackStayUntil = Math.max(this.stackStayUntil, now + rand(60, 90));
    this.lastDodge = now; this.hoverStart = 0;
  }
  landTower(subTower, dropY = this.y) {
    const P = phys(), top = barBottom(space), floor = floorY(space);
    // 1. 轻放至顶栏空位 -> 整串挂成顶栏水豚风铃！
    const barSpot = !space?.bar?.low && top > 0 && dropY >= space.bar.y && dropY < top + 28
      && this.places.find(q => q.at === 'bar' && inside(q, this.x, 70));
    if (barSpot && fitsTowerAt(subTower, barSpot.y, 'bar')) {
      this.mode = 'rest'; this.act = 'sit'; this.since = now; this.until = now + rand(10, 18);
      this.plan = []; this.trip = null; this.swayUntil = now + 4.5;
      this.land(barSpot, clamp(this.x, barSpot.l, barSpot.r));
      for (let i = 1; i < subTower.length; i++) {
        const p = subTower[i];
        p.at = 'bar'; p.id = barSpot.id; p.wallDir = 0; p.act = 'cling'; p.k = hangScale(p);
        p.extraOranges = 0;
        p.keepStackSeat();
      }
      this.syncStackPos();
      scheduleTowerCollapse(this);
      for (let i = 0; i < subTower.length; i++) {
        const p = subTower[i];
        p.waveAt = now + i * 0.055; p.waveStrength = 0.16 * Math.pow(0.85, i); p.next = 0;
        p.draw();
        if (p.talk) p.updateTalk();
      }
      ensureStackZ(this);
      subTower[subTower.length - 1].say(L('整串挂上顶栏啦！', 'Hung the whole chain on the bar!'));
      return true;
    }
    // 2. 轻放至左右屏幕边沿 -> 整座塔横贴上墙！
    const edgeMargin = this.half + 32;
    if (P.wallCling > 0 && (this.x <= edgeMargin || this.x >= space.w - edgeMargin)
        && this.y > top + 24 && this.y < floor - 24) {
      const dir = this.x <= edgeMargin ? -1 : 1;
      const targetY = clamp(this.y - (this.onWall ? 0 : this.headH * 0.5), top + this.half + 14, floor - this.half - 14);
      if (fitsTowerAt(subTower, targetY, 'wall')) {
        Object.assign(this, {
          mode: 'wallcling', act: 'sit', at: 'wall', id: dir < 0 ? 'L' : 'R',
          x: this.wallX(dir), y: targetY, k: this.fullK, wallDir: dir, face: dir < 0 ? -1 : 1,
          vx: 0, v: 0, trip: null, then: null, meet: null, plan: [], since: now, until: now + rand(8, 16), back: false,
          swayUntil: now + 4.5,
        });
        this.onUserSettled('wall', true);
        for (let i = 1; i < subTower.length; i++) {
          const p = subTower[i];
          p.at = 'wall'; p.id = this.id; p.wallDir = dir; p.face = this.face; p.act = 'sit'; p.k = p.fullK;
          p.keepStackSeat();
        }
        this.syncStackPos();
        for (let i = 0; i < subTower.length; i++) {
          const p = subTower[i];
          p.waveAt = now + i * 0.055; p.waveStrength = 0.16 * Math.pow(0.85, i); p.next = 0;
          p.draw();
          if (p.talk) p.updateTalk();
        }
        ensureStackZ(this);
        subTower[subTower.length - 1].say(L('整座爬墙搬家！', 'Wall-tower relocated!'));
        return true;
      }
    }
    // 3. 常规地面 / Dock / 窗顶立正落塔
    let spot, distance = Infinity;
    for (const q of this.places) {
      if (!flatSurface(q.at) || !inside(q, this.x, 28) || q.y < this.y - 56 || q.y > this.y + 72) continue;
      const d = this.away(q);
      if (d < distance) { spot = q; distance = d; }
    }
    if (!spot || !fitsTowerAt(subTower, spot.y, spot.at)) return false;
    this.mode = 'rest'; this.act = 'sit'; this.since = now; this.until = now + rand(8, 14);
    this.plan = []; this.trip = null; this.wallDir = 0; this.swayUntil = now + 4.5;
    this.land(spot, this.x);
    for (let i = 1; i < subTower.length; i++) {
      const p = subTower[i];
      p.at = spot.at; p.id = spot.id; p.wallDir = 0; p.act = 'sit'; p.k = p.fullK;
      p.keepStackSeat();
    }
    this.syncStackPos();
    scheduleTowerCollapse(this);
    for (let i = 0; i < subTower.length; i++) {
      const p = subTower[i];
      p.waveAt = now + i * 0.055; p.waveStrength = 0.16 * Math.pow(0.85, i); p.next = 0;
      p.draw();
      if (p.talk) p.updateTalk();
    }
    ensureStackZ(this);
    subTower[subTower.length - 1].say(L('整座搬家成功！', 'Tower relocated!'));
    return true;
  }
  // 贴图中心绕画布中的 sprite 中点旋转。墙上和空中的皇冠也使用同一个坐标变换。
  fruitPos(n = this.cell(), level = 0, angle = this.angle(), qx = 1, qy = 1, wobble = 0, out = {}) {
    const rad = angle * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad);
    const dx = this.face * FRUIT_CENTERS[n * 2] * this.k * qx + wobble;
    const pivot = (CELL.foot - CELL.h / 2) * this.k * qy;
    const dy = pivot - FRUIT_CENTERS[n * 2 + 1] * this.k * qy - level * 20 * this.k;
    const x = this.onWall ? this.x - this.wallDir * pivot : this.x;
    const y = this.onWall ? this.y : this.y - pivot;
    out.x = x + c * dx - s * dy; out.y = y + s * dx + c * dy;
    return out;
  }
  headPos(out = {}) {
    if (this.onWall) return this.fruitPos(this.cell(), 0, this.angle(), 1, 1, 0, out);
    const [h, dx] = SEATS[this.act] ?? SEATS.sitting;
    out.x = this.x + this.face * dx * this.k; out.y = this.y - h * this.k;
    return out;
  }
  shakeOffHat() {
    if (!paperPlaneOnline || now >= this.paperHatUntil) return;
    this.paperHatUntil = 0;
    sendPlane({ t: 'hat_shakeoff', name: this.name, x: Math.round(this.x), y: Math.round(this.headPos().y),
      vx: Math.round(this.vx || this.face * 220), vy: -280 });
  }
  blowOrange(dir) {
    if (!this.extraOranges) return false;
    const pos = this.fruitPos(this.cell(), this.extraOranges);
    if (!spawnOrange(pos.x, pos.y, dir * rand(240, 380), -rand(200, 300))) return false;
    this.extraOranges--;
    return true;
  }
  /** 叠罗汉时被压住的橘子不再白白掉地上，而是顺势高抛传给塔尖接成 3D 橘子皇冠或头球传出 */
  cascadeStackOrange(spire) {
    const count = Number(this.hasOrange) + this.extraOranges;
    if (!count) return;
    this.hasOrange = false; this.extraOranges = 0;
    this.orangeRegrowAt = now + rand(18, 26);
    if (!playfulPhysics()) return;
    if (this.at === 'bar' || spire?.at === 'bar') {
      if (spire && spire !== this && !spire.removed) {
        const sh = spire.headPos();
        if (!spire.hasOrange) {
          spire.restoreOrange();
          spawnFx('crown_pop', sh.x, Math.max(8, sh.y));
        } else if (spire.extraOranges < 2 && sh.y - (spire.extraOranges + 1) * 20 * spire.k >= 6) {
          spire.extraOranges++;
          spire.crownSettleAt = now + 0.85;
          spawnFx('crown_pop', sh.x, Math.max(8, sh.y - spire.extraOranges * 18 * spire.k));
        }
      }
      return;
    }
    if (!spire || spire === this || spire.removed) {
      const pos = this.fruitPos(this.cell(), 0);
      const spawned = spawnOrange(pos.x, pos.y, this.face * rand(210, 310), -rand(320, 480));
      if (spawned) spawned.poppedBy = this;
      spawnFx('crown_pop', pos.x, pos.y);
      assignOranges(false);
      return;
    }
    const n = this.cell(), wall = spire.onWall;
    const sh = spire.headPos();
    for (let i = 0; i < Math.min(count, maxToys()); i++) {
      const pos = this.fruitPos(n, i);
      if (i === 0) {
        const dur = clamp(0.46 + spire.stackDepth() * 0.055, 0.48, 0.72);
        const targetX = sh.x + (wall ? -spire.wallDir * 6 : 0);
        const targetY = sh.y - (wall ? 0 : 12);
        const vx = clamp((targetX - pos.x) / dur, -780, 780);
        const vy = clamp((targetY - pos.y - 0.5 * 2100 * dur * dur) / dur, -1350, -340);
        const spawned = spawnOrange(pos.x, pos.y, vx, vy);
        if (spawned) {
          spawned.poppedBy = this;
          spawned.stackCascade = spire;
        }
        spawnFx('crown_pop', pos.x, pos.y);
      } else {
        const dir = i % 2 ? -this.face : this.face;
        const spawned = spawnOrange(pos.x, pos.y, dir * rand(220, 320), -rand(340, 500));
        if (spawned) spawned.poppedBy = this;
      }
    }
    assignOranges(false);
  }
  popHeadOrange(vxHint = 0) {
    const count = Number(this.hasOrange) + this.extraOranges;
    if (!count) return;
    this.hasOrange = false; this.extraOranges = 0;
    this.orangeRegrowAt = now + rand(18, 26);
    if (!playfulPhysics()) return;
    const n = this.cell(), dir = Math.sign(vxHint) || this.face;
    for (let i = 0; i < Math.min(count, maxToys()); i++) {
      const pos = this.fruitPos(n, i);
      const vx = (i % 2 ? -dir : dir) * (rand(210, 320) + i * 55 + Math.min(200, Math.abs(vxHint) * 0.15));
      const spawned = spawnOrange(pos.x, pos.y, vx, -rand(310, 510) - 48 * i);
      if (spawned) spawned.poppedBy = this;
      if (!i) spawnFx('crown_pop', pos.x, pos.y);
    }
    assignOranges(false);
  }
  flingHeadOrange(vx = 0, vy = 0) {
    if (!playfulPhysics() || (!this.hasOrange && !this.extraOranges)) return false;
    const useExtra = this.extraOranges > 0;
    const level = useExtra ? this.extraOranges : 0;
    const pos = this.fruitPos(this.cell(), level);
    const dir = Math.sign(vx) || this.face;
    const ovx = clamp(vx * 0.62 + dir * rand(85, 155), -1850, 1850);
    const ovy = clamp(vy * 0.52 - rand(150, 260), -1650, 1150);
    const spawned = spawnOrange(pos.x, pos.y, ovx, ovy);
    if (!spawned) return false;
    if (useExtra) this.extraOranges--;
    else { this.hasOrange = false; this.orangeRegrowAt = now + rand(18, 26); }
    spawned.poppedBy = this;
    spawned.flicked = true;
    spawnFx('crown_pop', pos.x, pos.y);
    this.squash(0.94, 1.07);
    this.next = 0;
    assignOranges(false, this);
    if (now >= (this.nextFlingSayAt || 0)) {
      this.nextFlingSayAt = now + 1.6;
      this.say(pickLine('orange_fling', [L('橘子甩飞啦！', 'My orange flew off!'), L('慢点慢点，橘子跟不上啦！', 'Slow down, lost my orange!'), L('芜湖～橘子发射！', 'Orange launched!')]), 1.4);
    }
    return true;
  }
  restoreOrange() {
    this.hasOrange = true; this.orangeRegrowAt = 0; this.next = 0;
  }

  // ----- 挤压拉伸辅助（随物理档位自动缩放幅度，避免夸张形变与抖动） -----
  squash(sx, sy, raw = false) {
    const k = raw ? 1 : phys().sq;
    if (k <= 0) return;
    this.sx = 1 + (sx - 1) * k;
    this.sy = 1 + (sy - 1) * k;
  }
  relaxSquash(dt) {
    if (this.sx === 1 && this.sy === 1) return;
    const f = Math.exp(-9.5 * dt);
    this.sx = 1 + (this.sx - 1) * f;
    this.sy = 1 + (this.sy - 1) * f;
    if (Math.abs(this.sx - 1) < 0.012 && Math.abs(this.sy - 1) < 0.012) { this.sx = 1; this.sy = 1; }
  }

  // ----- 叠罗汉解绑 -----
  detachHost() {
    this.manualStack = false; this.stackStayUntil = 0;
    if (this.stackHost) {
      const root = this.stackRoot();
      if (this.stackHost.stackRider === this) {
        this.stackHost.stackRider = null;
        this.stackHost.next = 0;
        this.stackHost.nextSweat = 0;
      }
      this.stackHost = null;
      this.tilt = 0; this.waveAt = 0;
      scheduleTowerCollapse(root);
    }
  }
  scatterRiders(vx = 0, level = 1) {
    this.towerFall = false;
    const r = this.stackRider;
    if (!r || level > 4) return;
    this.shakeOffHat();
    this.stackRider = null;
    r.stackHost = null;
    r.scatterRiders(vx, level + 1);
    const dir = (level % 2 ? 1 : -1) * (Math.sign(vx) || this.face);
    r.tumble(playfulPhysics() ? vx + dir * (130 + level * 58) : dir * 65, playfulPhysics() ? -180 - level * 65 : 0);
    if (playfulPhysics()) r.spinV = dir * (320 + 65 * level);
    r.say(any([L('塌啦！', 'Timber!'), L('散架啦', 'Tumble!')]), 1.4);
  }

  // ----- 动作排队 -----
  play(...plan) {
    this.planSpot = null;
    this.towerFall = false;
    this.detachHost();
    this.mode = 'rest'; this.trip = this.followTarget = null;
    this.goal = undefined; this.tilt = 0; this.plan = plan;
    this.pop();
  }
  pop() {
    const [name, secs, back, flip] = this.plan.shift();
    if (flip) this.face = -this.face;
    Object.assign(this, { act: name, since: now, back: !!back, until: now + (secs ?? ACTS[name][1] / ACTS[name][2]) });
    if (this.inOnsen && onsenActive && onsenPool && sameScr(this, onsenPool)) {
      this.y = onsenBatherY(onsenPool, this);
    }
    if ((name === 'idle' || name === 'sit') && !this.plan.length && this.here && now - this.lastSepAt > 0.2) {
      if (this.separateFromMates(this.here)) return;
    }
    if (name === 'sleep') {
      this.nextZzz = now + 2.2;
      const buddy = on('creative') && this.mates(this).find(p => p.act === 'sleep' && p.mode === 'rest'
        && p.id === this.id && Math.abs(p.x - this.x) < 1.65 * (this.half + p.half));
      if (buddy) {
        this.until = buddy.until = Math.min(this.until, buddy.until);
        this.nextZzz = buddy.nextZzz + 1.85;
        this.pairedNap = buddy.pairedNap = true;
      } else this.pairedNap = false;
    }
  }
  idle(a = 1, b = 3) { this.play(['idle', rand(a, b) / lively()]); }
  turn(...then) { this.play(['turn', 0.2], ['turn', 0.2, true, true], ...then); }
  hello(secs = 2) { this.play(['turn'], ['front', secs], ['turn', undefined, true], ['idle', 1]); }
  nap(secs) { this.play(['lie'], ['sleep', secs], ['lie', undefined, true], ['shake'], ['idle', 1.5]); }
  sit(secs) { this.play(['sitting'], ['sit', secs], ['sitting', undefined, true], ['idle', 0.6]); }

  land(p, x) {
    this.disbanding = false;
    const hard = this.maxImpactV > phys().hardV;
    this.tilt = this.spinV = 0;
    const win = p.at === 'win' && space.windows.find(w => w.id === p.id);
    this.winAnchor = win ? { id: win.id, x: win.x, y: win.y } : null;
    this.ledge = null;
    const nx = clamp(x, p.l, p.r);
    if (p.at === 'dock' && this.mode === 'fall') {
      pokeDockAt(this.scr, nx, clamp(this.vx * 0.02, -10, 10), hard ? 14 : 9);
    }
    Object.assign(this, { at: p.at, id: p.id, x: nx, y: (this.inOnsen && onsenActive && onsenPool && sameScr(this, onsenPool)) ? onsenBatherY(onsenPool, this) : p.y, k: p.k, vx: 0, v: 0, barBroken: false, bounces: 0, maxImpactV: 0 });
    this.winBroken.clear();
    this.onUserSettled(p.at, hard);
  }
  /** 鼠标手动拖拽/抛掷落地后拥有最高优先级：固定开关开启时自动改固定到新落点并同步三端状态 */
  onUserSettled(zone, silent = false) {
    if (!this.userMoved) return;
    this.userMoved = false;
    if (!PIN_ZONES.includes(zone) || zone === 'free') return;
    rememberPin(zone);
    if (pinZone() !== 'free' && pinZone() !== zone) {
      setOpt('pin', zone);
      if (!silent) this.say(L(`已改固定在${NAMES[zone]}`, `Pinned to ${NAMES[zone]}`), 1.6);
      settlePets(zone, this);
      refreshMenu();
      panel();
    }
    this.places = spots(space, this.fullK);
  }
  away(p) { return Math.hypot(clamp(this.x, p.l, p.r) - this.x, p.y - this.y); }
  nearest(excludeBar = false) {
    const pool = excludeBar ? this.places.filter(p => p.at !== 'bar') : this.places;
    const list = pool.length ? pool : this.places;
    return this.free(list).slice().sort((a, b) => this.away(a) - this.away(b))[0];
  }
  free(v) {
    const f = v.filter(p => {
      let m = 0;
      for (let i = 0; i < pets.length; i++) {
        const mx = this.matePos(pets[i], p);
        if (mx != null && inside(p, mx, 20)) m++;
      }
      const w = CELL.bw * p.k;
      return !m || p.r - p.l >= (m + 1) * w * (p.at === 'bar' ? 1.16 : 1.45);
    });
    return f.length ? f : v;
  }
  room(p, want) {
    return this.spotSlot(p, want != null ? want : rand(p.l, p.r));
  }
  go(p, x, fast = false, keepChase = false, direct = false) {
    this.planSpot = null;
    this.planWall = null;
    this.then = null;
    this.followTarget = null;
    if (!keepChase) x = this.spotSlot(p, x, x == null || p.at === 'bar' ? 1.08 : 1.02);
    else x = clamp(x ?? this.room(p), p.l, p.r);
    if (!keepChase) this.chaseToy = null;
    // 仅刚启动或从全屏恢复（mode === 'gone'）时原地柔和浮现，可见状态下绝不原地消失瞬移
    if (this.mode === 'gone') {
      this.detachHost();
      this.scatterRiders();
      const to = { x, y: p.y };
      this.trip = { from: to, to, h: 0, p, k: 0.03, t: now, dur: 0.36 };
      Object.assign(this, { mode: 'warp', act: 'idle', since: now, back: false, plan: [], goal: x });
      return;
    }
    const fromWall = this.onWall;
    const from = fromWall
      ? { x: this.wallDir < 0 ? this.half : space.w - this.half, y: this.y + this.headH * 0.5 }
      : { x: this.x, y: this.y };
    // 紧贴顶栏落入（天空落下/爬墙翻上/鼠标轻放）走短距快速缩入动画
    if (fast) {
      this.detachHost();
      this.scatterRiders();
      if (fromWall) { this.x = from.x; this.y = from.y; }
      const to = { x, y: p.y }, dist = Math.hypot(to.x - from.x, to.y - from.y);
      this.trip = { from, to, h: 12, p, k: this.k, t: now, dur: clamp(0.18 + dist / 1400, 0.18, 0.42) };
      Object.assign(this, { mode: 'hop', act: 'hop', since: now, back: false, plan: [], goal: x });
      return;
    }
    // 长距离移动：如果当前脚下可跑，先跑到离目标最近的边缘再起跳，避免瞬移或夸张跨屏大跳
    const cur = !direct && !fromWall ? this.here : null;
    if (cur && cur.at !== 'bar' && Math.abs(x - this.x) > 460) {
      const edgeX = clamp(x, cur.l, cur.r);
      if (Math.abs(edgeX - this.x) > 65) {
        const targetAt = p.at, targetId = p.id, finalX = x;
        this.walk(edgeX, true, () => {
          this.planSpot = null;
          this.places = spots(space, this.fullK);
          const toy = keepChase && this.chaseToy && toys.includes(this.chaseToy) ? this.chaseToy : null;
          const nextP = toy ? this.toySpot(toy) : (this.places.find(q => q.at === targetAt && q.id === targetId && inside(q, finalX, 20)) ?? this.places.find(q => q.at === targetAt) ?? this.nearest());
          if (!nextP) return this.settle();
          const tx = toy ? clamp(toy.x, nextP.l, nextP.r) : this.spotSlot(nextP, finalX);
          this.go(nextP, tx, false, !!toy, true);
        });
        // 必须在 walk 之后写预约位，避免 walk 内部 turn -> play 清空刚设置的 planSpot
        this.planSpot = { at: p.at, id: p.id, y: p.y, x: finalX, k: p.k };
        return;
      }
    }
    this.detachHost();
    this.scatterRiders();
    if (fromWall) { this.x = from.x; this.y = from.y; }
    // 如果目标平面本身很宽且目标点在远处，先跳到离自己更近的非重叠落点，落地后再跑过去
    const hopX = (p.at !== 'bar' && Math.abs(x - from.x) > 620) ? this.spotSlot(p, clamp(from.x, p.l, p.r), 1.02) : x;
    const runAfter = Math.abs(x - hopX) > 45 ? x : null;
    const to = { x: hopX, y: p.y }, far = Math.abs(to.x - from.x), dy = Math.abs(to.y - from.y);
    const lift = clamp(24 + far * 0.08, 24, 90);
    const h = jumpH(from.y, to.y, lift);
    const dur = clamp(0.38 + Math.hypot(far, dy) / 1150, 0.40, 0.96);
    if (far > 4) this.face = to.x < from.x ? -1 : 1;
    this.trip = { from, to, h, p, k: this.k, t: now + 0.12, dur, runAfter };
    Object.assign(this, { mode: 'hop', act: 'crouch', since: now, back: false, plan: [], goal: hopX });
  }
  tumble(vx = 0, vy = 0, manual = false) {
    this.dismissIdleTalk();
    this.planSpot = null;
    this.planWall = null;
    this.chimney = null;
    this.towerFall = false;
    this.disbanding = false;
    this.ledge = this.winAnchor = null;
    this.shakeOffHat();
    this.detachHost();
    this.scatterRiders(vx * 0.5);
    this.followTarget = null; this.next = 0; this.waveAt = 0;
    this.tilt = this.spinV = 0;
    this.bowlingChain = this.chainUntil = 0;
    if (playfulPhysics() && Math.hypot(vx, vy) > 1450) {
      this.spinV = (Math.sign(vx) || this.face) * 900;
      this.nextWind = 0;
    }
    this.userMoved = manual;
    Object.assign(this, {
      mode: 'fall', act: 'held', at: null, id: undefined, trip: null, then: null, meet: null, chaseToy: null,
      plan: [], goal: undefined, k: this.fullK, vx, v: vy, since: now, back: false, bounces: 0, maxImpactV: 0, barBroken: false,
    });
    this.winBroken.clear();
    if (Math.abs(vx) > 80 || Math.abs(vy) > 120) this.say(any([L('哇啊——', 'Whoa!'), L('欸欸欸', 'Eep!')]), 1.1);
  }
  dropTower(vx = 0, vy = 0, manual = false) {
    if (!this.stackRider) return this.tumble(vx, vy, manual);
    this.planSpot = null;
    this.disbanding = false;
    this.ledge = this.winAnchor = null;
    this.shakeOffHat();
    this.followTarget = null; this.next = 0; this.waveAt = 0;
    this.tilt = this.spinV = 0;
    this.bowlingChain = this.chainUntil = 0;
    this.towerFall = true;
    this.wallDir = 0;
    this.userMoved = manual;
    Object.assign(this, {
      mode: 'fall', act: 'held', at: null, id: undefined, trip: null, then: null, meet: null, chaseToy: null,
      plan: [], goal: undefined, k: this.fullK, vx, v: vy, since: now, back: false, bounces: 0, maxImpactV: 0, barBroken: false,
    });
    this.winBroken.clear();
    for (let up = this.stackRider; up; up = up.stackRider) {
      up.at = null; up.id = undefined; up.wallDir = 0; up.act = 'sit'; up.k = up.fullK;
      up.userMoved = false; up.hoverStart = 0; up.lastDodge = now;
    }
    this.drawRiders(true);
    ensureStackZ(this);
  }
  finishTowerLand(spot, impact = 0) {
    this.towerFall = false;
    this.mode = 'rest'; this.act = 'sit'; this.since = now; this.until = now + rand(8, 14);
    this.plan = []; this.trip = null; this.wallDir = 0;
    this.vx = this.v = this.tilt = this.spinV = 0;
    this.swayUntil = now + 4.5;
    this.land(spot, clamp(this.x, spot.l, spot.r));
    const subTower = this.tower();
    for (let i = 1; i < subTower.length; i++) {
      const p = subTower[i];
      p.at = spot.at; p.id = spot.id; p.wallDir = 0; p.act = 'sit'; p.k = p.fullK;
      p.keepStackSeat();
    }
    this.syncStackPos();
    const sq = clamp(0.14 + impact / 7500, 0.14, 0.25);
    for (let i = 0; i < subTower.length; i++) {
      const p = subTower[i];
      p.waveAt = now + i * 0.045; p.waveStrength = sq * Math.pow(0.84, i); p.next = 0;
      p.draw();
      if (p.talk) p.updateTalk();
    }
    ensureStackZ(this);
    if (impact > 360) {
      subTower[subTower.length - 1].say(pickLine('tower_land', [L('整座稳稳落地！', 'Whole tower stuck the landing!'), L('下盘超稳，没散架！', 'Rock-solid base, still stacked!'), L('咚～叠罗汉安全着陆！', 'Bouncy tower touchdown!')]), 1.6);
    }
  }
  walk(x, run, after = null, carry = false) {
    this.detachHost();
    if (!carry || run || this.stackRider?.stackRider) this.scatterRiders();
    const to = x < this.x ? -1 : 1;
    if (Math.abs(x - this.x) < 6) return after ? after() : this.idle();
    const start = () => {
      Object.assign(this, { mode: 'walk', goal: x, act: run ? 'run' : 'walk', far: 0, back: false, trip: null, plan: [], since: now });
      this.then = after;
    };
    if (to === this.face) return start();
    this.turn(['idle', 0]);
    this.then = () => {
      const p = this.here;
      if (!p) return this.settle();
      x = clamp(x, p.l, p.r);
      if (Math.abs(x - this.x) < 6) return after ? after() : this.idle();
      if ((x < this.x ? -1 : 1) !== this.face) return after ? after() : this.idle();
      start();
    };
  }

  /** 顶栏主动跳水到底部 */
  diveFromBar() {
    if (this.at !== 'bar' || !(on('floor_top') || pinZone() === 'floor') || !space) return this.idle();
    this.userMoved = false;
    this.say(any([L('下去逛逛', 'Heading down'), L('起跳！', 'Geronimo!')]), 1.3);
    Object.assign(this, {
      mode: 'fall', act: 'hop', at: null, id: undefined, trip: null, then: null, meet: null,
      plan: [], goal: undefined, vx: this.face * rand(90, 220), v: 180, since: now, back: false,
      bounces: 0, maxImpactV: 0, barBroken: true,
    });
    this.winBroken.clear();
  }

  /** 由排队逻辑逐只发起，落地重新验证，绝不在空中虚构支撑面。 */
  tryStack(host, manual = false) {
    if (this.grab || this.userMoved || !['rest', 'walk', 'wallcling'].includes(this.mode) || !this.fitsStack(host)) return false;
    const fromWall = this.onWall;
    const from = fromWall
      ? { x: this.wallDir < 0 ? this.half : space.w - this.half, y: this.y + this.headH * 0.5 }
      : { x: this.x, y: this.y };
    const base = host.stackRoot(), barHang = isBarHangRoot(base), wall = base.at === 'wall';
    this.face = wall ? base.face : (host.x < from.x ? -1 : 1);
    const to = stackSeat(host, this);
    const far = Math.abs(to.x - from.x);
    this.then = null; this.next = 0;
    const room = Math.min(from.y, to.y) - this.headH - (barHang ? 4 : barBottom(space) + 4);
    const h = barHang ? Math.min(26, Math.max(8, room)) : jumpH(from.y, to.y, clamp(26 + far * 0.07, 0, Math.max(0, Math.min(68, room))));
    this.trip = { from, to, h, stackTarget: host, manual, k: this.k, p: { at: base.at, id: base.id, k: barHang ? hangScale(this) : this.fullK },
      t: now + 0.1, dur: clamp(0.36 + Math.hypot(far, to.y - from.y) / 1100, 0.38, 0.85) };
    Object.assign(this, { mode: 'hop', act: 'crouch', since: now, back: false, plan: [], goal: host.x, chaseToy: null });
    return true;
  }

  /** 侧壁贴边 X 坐标（90° 侧身踩墙模式下代表四只脚踩在左右屏边的位置） */
  wallX(dir) { return dir < 0 ? 0 : space.w; }
  /** 是否处于 90° 侧身踩墙状态（含侧壁横排叠罗汉及整座侧壁端塔） */
  get onWall() {
    return this.mode === 'wallcling' || this.mode === 'wallclimb' || this.mode === 'wallslide'
      || (this.mode === 'stack' && isWallRoot(this.stackRoot()))
      || (this.mode === 'held' && !!this.grab?.carryTower && this.grab.carryZone === 'wall');
  }

  /** 在左右屏壁寻找不与已贴墙/爬墙/滑墙/预约同伴重叠的竖直槽位 */
  wallSlot(dir, wantY, gapMul = 1.08) {
    const minY = barBottom(space) + this.half + 28, maxY = floorY(space) - this.half - 16;
    const base = clamp(wantY ?? (minY + maxY) * 0.5, minY, maxY);
    const occ = [];
    for (let i = 0; i < pets.length; i++) {
      const o = pets[i];
      if (o === this || o.removed || o.mode === 'gone' || o.mode === 'held' || o.stackHost) continue;
      if ((o.mode === 'wallcling' || o.mode === 'wallclimb') && o.wallDir === dir) {
        occ.push([o.y, o.half]);
        if (o.mode === 'wallclimb' && Number.isFinite(o.wallGoalY) && Math.abs(o.wallGoalY - o.y) > 8) occ.push([o.wallGoalY, o.half]);
      } else if (o.mode === 'wallslide' && o.wallDir === dir && o.wallStopY > 0) {
        occ.push([o.wallStopY, o.half]);
      } else if (o.trip?.wallTarget?.dir === dir) {
        occ.push([o.trip.wallTarget.goalY, (CELL.bw * o.fullK) / 2]);
      } else if (o.planWall?.dir === dir) {
        occ.push([o.planWall.y, (CELL.bw * o.fullK) / 2]);
      }
    }
    if (!occ.length) return base;
    const clearance = y => {
      let minC = Infinity;
      for (let i = 0; i < occ.length; i++) {
        const c = Math.abs(y - occ[i][0]) - (this.half + occ[i][1]) * gapMul;
        if (c < minC) minC = c;
      }
      return minC;
    };
    const c0 = clearance(base);
    if (c0 >= 0) return base;
    let bestY = base, bestC = c0;
    const step = Math.max(10, this.half * 0.55);
    const maxK = Math.ceil(Math.max(base - minY, maxY - base) / step) + 1;
    for (let k = 1; k <= maxK; k++) {
      const off = k * step;
      for (const sgn of [-1, 1]) {
        const cand = base + sgn * off;
        if (cand < minY - 0.5 || cand > maxY + 0.5) continue;
        const cy = clamp(cand, minY, maxY);
        const c = clearance(cy);
        if (c >= 0) return cy;
        if (c > bestC) { bestC = c; bestY = cy; }
      }
    }
    for (const edge of [minY, maxY]) {
      const c = clearance(edge);
      if (c > bestC) { bestC = c; bestY = edge; }
    }
    return bestY;
  }

  /** 抱住/站稳左右侧屏壁（左墙 +90° / 右墙 270°，四脚平贴屏壁、头朝上） */
  clingWall(dir, say = true) {
    this.planSpot = null;
    this.planWall = null;
    this.detachHost();
    this.scatterRiders();
    const cy = this.wallSlot(dir, this.y, 1.06);
    Object.assign(this, {
      mode: 'wallcling', act: any(['sit', 'idle']), at: 'wall', id: dir < 0 ? 'L' : 'R',
      x: this.wallX(dir), y: cy, k: this.fullK,
      vx: 0, v: 0, wallDir: dir, face: dir < 0 ? -1 : 1, trip: null, then: null, meet: null, plan: [],
      since: now, until: now + rand(2.4, 5.4), back: false, towerFall: false,
    });
    this.squash(1.08, 0.92);
    if (say && !(this.userMoved && pinZone() !== 'free' && pinZone() !== 'wall')) this.say(any([L('贴住了', 'Stuck on'), L('抓稳啦', 'Got a grip'), L('壁虎巴拉', 'Gecko mode')]), 1.4);
    this.onUserSettled('wall');
  }

  /** 沿左右屏壁顺重力头朝上向下滑动（绝不倒立头朝下） */
  slideDownWall(dir, targetY, say = false) {
    if (!space) return;
    this.planSpot = null;
    this.planWall = null;
    this.detachHost();
    this.scatterRiders();
    const pinnedWall = pinZone() === 'wall';
    const minY = barBottom(space) + this.half + 10, maxY = floorY(space) - (pinnedWall ? this.half + 16 : this.half * 0.5);
    const rawStop = clamp(targetY ?? maxY, minY, maxY);
    const toFloor = !pinnedWall && rawStop >= maxY - 14;
    const stopY = toFloor ? 0 : this.wallSlot(dir, rawStop, 1.06);
    Object.assign(this, {
      mode: 'wallslide', act: 'crouch', at: 'wall', id: dir < 0 ? 'L' : 'R',
      x: this.wallX(dir), y: clamp(this.y, minY, maxY), k: this.fullK,
      vx: 0, v: 135, wallDir: dir, wallDecel: 0, wallStopY: stopY,
      wallEnd: now + 3.2, wallCatch: !toFloor, face: dir < 0 ? -1 : 1,
      trip: null, then: null, meet: null, plan: [], since: now, back: false,
    });
    if (say) this.say(any([L('滑下去咯～', 'Sliding down~'), L('呲——下去啦', 'Wee~')]), 1.3);
  }

  /** 沿左右屏壁往上爬（始终头朝上；目标在下方时自动转重力下滑） */
  climbWall(dir, targetY) {
    if (!space) return;
    this.planSpot = null;
    this.planWall = null;
    const minY = barBottom(space) + this.half + 10, maxY = floorY(space) - this.half * 0.7;
    const toBar = targetY != null && targetY <= barBottom(space) + this.half + 20;
    const goalY = toBar ? clamp(targetY, minY, maxY) : this.wallSlot(dir, clamp(targetY ?? rand(minY + 30, maxY - 120), minY, maxY), 1.06);
    if (goalY > this.y + 18) return this.slideDownWall(dir, goalY, false);
    this.detachHost();
    this.scatterRiders();
    // 始终头朝上：左墙(+90°) face=-1，右墙(270°) face=+1
    const face = dir < 0 ? -1 : 1;
    Object.assign(this, {
      mode: 'wallclimb', act: 'walk', at: 'wall', id: dir < 0 ? 'L' : 'R',
      x: this.wallX(dir), k: this.fullK, vx: 0, v: 0, far: 0,
      wallDir: dir, wallGoalY: goalY, face, trip: null, then: null, meet: null, plan: [],
      since: now, back: false,
    });
  }

  /** 跳向左右侧屏壁再开爬（杜绝跨屏瞬移到墙边） */
  hopToWall(dir, goalY, direct = false) {
    if (!space || this.mode === 'gone') return;
    const slotY = this.wallSlot(dir, goalY, 1.06);
    if (this.onWall && this.wallDir === dir) return this.climbWall(dir, slotY);
    this.places = spots(space, this.fullK);
    const edgeTargetX = dir < 0 ? this.half : space.w - this.half;
    const cur = !direct && !this.onWall ? this.here : null;
    if (cur && cur.at === 'floor' && ((dir < 0 && cur.l <= this.half + 32) || (dir > 0 && cur.r >= space.w - this.half - 32))) {
      this.walk(dir < 0 ? cur.l : cur.r, true, () => {
        this.planWall = null;
        const edge = dir < 0 ? this.half : space.w - this.half;
        if (Math.abs(edge - this.x) < 38) this.climbWall(dir, slotY);
        else this.hopToWall(dir, slotY, true);
      });
      this.planWall = { dir, y: slotY };
      return;
    }
    if (cur && cur.at !== 'bar' && Math.abs(edgeTargetX - this.x) > 460) {
      const edgeX = clamp(edgeTargetX, cur.l, cur.r);
      if (Math.abs(edgeX - this.x) > 65) {
        this.walk(edgeX, true, () => { this.planWall = null; this.hopToWall(dir, slotY, true); });
        this.planWall = { dir, y: slotY };
        return;
      }
    }
    this.planWall = null;
    this.detachHost();
    this.scatterRiders();
    const fromWall = this.onWall;
    const from = fromWall
      ? { x: this.wallDir < 0 ? this.half : space.w - this.half, y: this.y + this.headH * 0.5 }
      : { x: this.x, y: this.y };
    if (fromWall) { this.x = from.x; this.y = from.y; }
    const startY = clamp(from.y, barBottom(space) + this.headH + 16, floorY(space) - 10);
    const to = { x: edgeTargetX, y: startY };
    const far = Math.abs(to.x - from.x), dy = Math.abs(to.y - from.y);
    const h = jumpH(from.y, to.y, clamp(28 + far * 0.08, 28, 90));
    const dur = clamp(0.38 + Math.hypot(far, dy) / 1150, 0.40, 0.92);
    if (far > 4) this.face = to.x < from.x ? -1 : 1;
    this.trip = { from, to, h, p: { at: 'wall', id: dir < 0 ? 'L' : 'R', y: startY, l: edgeTargetX, r: edgeTargetX, k: this.fullK }, k: this.k, t: now + 0.12, dur, wallTarget: { dir, goalY: slotY } };
    Object.assign(this, { mode: 'hop', act: 'crouch', since: now, back: false, plan: [], goal: edgeTargetX, chaseToy: null });
  }

  /** 找到最适合追橘子的地面/Dock 区段 */
  toySpot(toy) {
    const dock = space.dock;
    const overDock = toy.grab && dock?.pos === 0 && toy.x >= dock.x && toy.x <= dock.x + dock.w && toy.y <= dock.y;
    let best = null, distance = Infinity;
    for (const q of this.places) {
      if (q.at !== 'floor' && q.at !== 'dock') continue;
      if (toy.grab && q.at === (overDock ? 'dock' : 'floor') && inside(q, toy.x, this.half)) return q;
      const d = Math.abs(clamp(toy.x, q.l, q.r) - toy.x) + Math.abs(q.y - (toy.y + toy.r)) * 0.5;
      if (d < distance) { best = q; distance = d; }
    }
    return best;
  }

  /** 找一颗离自己最近且优先未被同伴占满的物理橘子 */
  nearestToy() {
    if (!toys.length) return null;
    return toys.filter(t => !t.grab && sameScr(this, t) && (!t.receiver || t.receiver === this)).sort((a, b) => {
      const ca = pets.filter(o => o !== this && o.chaseToy === a && o.mode !== 'gone').length;
      const cb = pets.filter(o => o !== this && o.chaseToy === b && o.mode !== 'gone').length;
      const da = Math.hypot(a.x - this.x, a.y - this.y), db = Math.hypot(b.x - this.x, b.y - this.y);
      return (ca - cb) * 480 + (da - db);
    })[0];
  }

  /** 追赶屏幕里的物理橘子（支持跨 Dock 跳跃与从顶栏跳下追，不打断正在吃橘子或半空跳跃） */
  chase(toy, allowBar = false, respectPin = false) {
    if (this.catchTarget || this.trip?.backflip) return false;
    if (toy?.grab || !sameScr(this, toy) || this.grab || this.stackHost || this.stackRider || inFormation(this) || this.lureToy || this.trip?.stackTarget) return false;
    if (!toy || !toys.includes(toy) || this.userMoved || this.mode === 'held' || this.mode === 'fall' || this.mode === 'ledge' || this.mode === 'slide' || this.mode === 'wallslide') return false;
    if (this.mode === 'rest' && this.act === 'eat') return false;
    if (this.at === 'bar' && !allowBar) return false;
    const sc = screenOf(this.scr) || space;
    const target = withScreen(this.scr, () => {
      this.places = spots(sc, this.fullK);
      return this.toySpot(toy);
    });
    if (!target) return false;
    const pinned = pinZone();
    if (respectPin && pinned !== 'free' && (this.at !== pinned || target.at !== pinned)) return false;
    this.dismissIdleTalk();
    this.planSpot = null;
    this.chaseToy = toy;
    this.followTarget = null;
    this.next = 0;
    // 正在半空跳跃时不强行切回 walk（避免滞空悬走），保留 chaseToy 待落地后立即续追
    if (this.mode === 'hop' && this.trip) return true;
    // 真正接管移动时清空旧回调，防止吃完或追上后误触发先前的爬墙/排队动作
    this.then = null;
    const p = this.here;
    if (!p || p.at !== target.at || p.l !== target.l || p.r !== target.r) {
      // 不在同一段地面（例如刚跳上 Dock、在顶栏或墙上）：保留 chaseToy 跨段跳过去继续追！
      this.go(target, clamp(toy.x, target.l, target.r), false, true);
      return true;
    }
    this.detachHost();
    this.scatterRiders();
    const x = clamp(toy.x, p.l, p.r);
    this.face = x < this.x ? -1 : 1;
    Object.assign(this, { mode: 'walk', goal: x, act: 'run', far: 0, back: false, trip: null, plan: [], since: now });
    return true;
  }

  /** 礼貌让开停留鼠标（步距加大，干净让出按钮与输入区；开启区域固定时优先在固定区内躲避） */
  dodgeCursor(mx) {
    if ((this.inOnsen && onsenActive) || (this.onsenEntering && onsenActive)) return;
    const p = this.here;
    if (!p) return;
    this.lastDodge = now;
    this.hoverStart = 0;
    const leftRoom = this.x - p.l, rightRoom = p.r - this.x;
    const step = clamp(this.half * 3.8, 165, 290);
    let dir = mx > this.x ? -1 : 1;
    if (dir < 0 && leftRoom < step * 0.65 && rightRoom > leftRoom) dir = 1;
    if (dir > 0 && rightRoom < step * 0.65 && leftRoom > rightRoom) dir = -1;
    const tx = clamp(this.x + dir * step, p.l, p.r);
    if (Math.abs(tx - this.x) > 50) {
      this.say(pickLine('dodge_move', [
        L('给你腾个位置～', 'Making room for your cursor~'),
        L('不挡你点东西啦', "Won't block your clicks"),
        L('默默挪去旁边蹲着', 'Scooting aside quietly'),
        L('工作优先，我靠边站', 'Work first, stepping aside'),
      ]), 1.4, 'chill');
      this.detachHost();
      this.scatterRiders();
      this.face = tx < this.x ? -1 : 1;
      Object.assign(this, { mode: 'walk', goal: tx, act: 'run', far: 0, back: false, trip: null, then: null, plan: [], since: now });
    } else {
      const pinned = pinZone();
      const alt = pinned !== 'free'
        ? this.places.find(q => q !== p && q.at === pinned)
        : this.places.find(q => q.at === 'bar');
      if (alt) {
        this.say(alt.at === 'bar' ? L('下面忙，我回顶栏待着', 'Busy down here, heading to the bar') : L('换个边不挡你～', 'Hopping to the other side~'), 1.5, 'chill');
        this.go(alt);
      }
    }
  }

  settle() {
    this.places = spots(space, this.fullK, this.userMoved);
    if (this.mode === 'held' || (this.stackHost && (this.stackRoot().grab?.carryTower || this.stackRoot().towerFall))) return;
    if (this.inOnsen && onsenActive && onsenPool && sameScr(this, onsenPool)) {
      if (onsenGrab) return;
      this.at = onsenPool.at; this.id = onsenPool.id; this.k = this.fullK;
      this.x = clamp(this.x, onsenPool.innerL + 8, onsenPool.innerR - 8);
      this.y = onsenBatherY(onsenPool, this);
      return;
    }
    if (!space || space.full) {
      this.detachHost();
      this.scatterRiders();
      Object.assign(this, { mode: 'gone', at: null, trip: null, grab: null, userMoved: false, then: null, stackPreview: false });
      return;
    }
    if (this.mode === 'fall' || this.mode === 'slide' || this.mode === 'wallslide' || this.mode === 'coyote') return;
    if (this.mode === 'chimney') {
      const ch = this.chimney && findChimney(this.x, this.y, this.fullK);
      if (!ch) { this.chimney = null; return this.enterCoyote(0); }
      this.chimney = ch;
      this.x = ch.cx;
      return;
    }
    if (this.mode === 'ledge') {
      const ledge = this.ledge;
      if (!ledge || !space.windows.some(w => w.id === ledge.id)) return this.tumble();
      // 窗顶可能被其它窗口分成几段，仍抓住最靠近原来爪子的那一段。
      let target, distance = Infinity;
      for (const q of this.places) if (q.at === 'win' && q.id === ledge.id) {
        const d = Math.abs((ledge.side < 0 ? q.l : q.r) - this.x);
        if (d < distance) { target = q; distance = d; }
      }
      if (!target) return this.tumble();
      ledge.spot = target;
      this.x = ledge.side < 0 ? target.l - this.half * 0.25 : target.r + this.half * 0.25;
      this.y = target.y + this.headH * 0.38;
      this.next = 0;
      return;
    }
    if (this.mode === 'wallcling' || this.mode === 'wallclimb') {
      this.k = this.fullK;
      this.x = this.wallX(this.wallDir);
      this.y = clamp(this.y, barBottom(space) + this.half + 10, floorY(space) - this.half - 10);
      return;
    }
    if (this.at === 'win' && !this.trip && this.mode !== 'stack') {
      const win = space.windows.find(w => w.id === this.id);
      if (!win) return this.enterCoyote(0);
      const anchor = this.winAnchor?.id === win.id ? this.winAnchor : win;
      const dx = win.x - anchor.x, dy = win.y - anchor.y, dist = Math.hypot(dx, dy);
      this.winAnchor = { id: win.id, x: win.x, y: win.y };
      const nx = this.x + dx;
      const q = dist <= 180 && this.places.find(q => q.at === 'win' && q.id === win.id
        && Math.abs(q.y - win.y) < 3 && inside(q, nx, 6));
      if (!q) return this.enterCoyote(clamp(dx * 2.5, -460, 460));
      this.x = clamp(nx, q.l, q.r); this.y = q.y; this.k = q.k;
      if (this.mode === 'walk') this.goal = clamp(this.goal + dx, q.l, q.r);
      if (this.stackRider) this.syncStackPos();
      // 摇晃窗口冲浪：连续 3 次反向急晃先甩橘，5 次直接震下窗顶
      if (playfulPhysics() && Math.abs(dx) >= 16) {
        const ws = this.winShake;
        while (ws.length && now - ws[0].t > 0.75) ws.shift();
        const wDir = Math.sign(dx);
        if (!ws.length || ws[ws.length - 1].dir !== wDir) ws.push({ dir: wDir, t: now });
        if (ws.length === 3 && (this.hasOrange || this.extraOranges)) {
          this.flingHeadOrange(dx * 15, -200);
          this.squash(1.12, 0.89);
          this.say(L('别晃窗口啦，橘子飞咯！', 'Stop shaking the window, my orange!'), 1.5, 'oops');
        } else if (ws.length >= 5) {
          ws.length = 0;
          spawnFx('dizzy', this.x, this.y - this.headH - 8);
          this.say(L('窗口地震啦——站不稳咯！', 'Window earthquake—falling off!'), 1.5, 'oops');
          const vxOut = clamp(dx * 8, -620, 620);
          return this.stackRider ? this.dropTower(vxOut, -220) : this.tumble(vxOut, -220);
        }
      }
      if (dist > 0.5 && on('creative') && now - this.lastWinRideSay > 10) {
        this.lastWinRideSay = now;
        this.say(any([L('搭顺风窗咯～', 'Window ride~'), L('免费观光电梯！', 'Free elevator ride!')]));
      }
      this.next = 0;
      return;
    }
    if (!this.places.length) {
      if (pinZone() === 'wall') {
        if (this.trip?.wallTarget) return;
        if (this.mode !== 'gone') return this.send('wall', true);
        this.k = this.fullK;
        this.y = rand(space.h * 0.25, space.h * 0.75);
        return this.clingWall(any([-1, 1]), false);
      }
      this.detachHost(); this.scatterRiders();
      Object.assign(this, { mode: 'gone', at: null, trip: null, grab: null, userMoved: false, then: null });
      return;
    }
    if (this.mode === 'stack') {
      if (!this.stackHost || !this.stackHost.canHost(this)) { this.detachHost(); this.tumble(); return; }
      this.k = this.fullK;
      this.syncStackPos();
      return;
    }
    if (this.mode === 'gone') {
      const pinned = pinZone();
      const v = this.free(this.places);
      const pinPool = pinned !== 'free' && pinned !== 'wall' ? v.filter(q => q.at === pinned) : [];
      const p = (pinPool.length ? any(pinPool) : null) ?? v.find(q => q.at === 'floor' || q.at === 'dock') ?? any(v);
      const tx = this.room(p);
      Object.assign(this, { x: tx, y: p.y, k: 0.03 });
      this.go(p, tx);
      this.trip.t = now - this.trip.dur * 0.45;
      this.then = pinned === 'wall' ? () => {
        if (pinZone() === 'wall') this.send('wall', true);
      } : null;
      return;
    }
    const keep = !!(this.chaseToy && toys.includes(this.chaseToy));
    if (this.trip) {
      const t = this.trip;
      if (t.stackTarget) {
        if (!this.fitsStack(t.stackTarget)) {
          return this.tumble(((t.to.x - t.from.x) / t.dur) * 0.5);
        }
        return;
      }
      if (t.wallTarget) return;
      const target = this.places.find(p => p.at === t.p.at && p.id === t.p.id && Math.abs(p.y - t.p.y) < 1 && inside(p, t.to.x));
      if (target) { t.p = target; return; }
      if (this.mode === 'hop' && (this.userMoved || now > t.t)) return this.tumble(((t.to.x - t.from.x) / t.dur) * 0.6, 0, this.userMoved);
      return this.go(this.nearest(), this.x, false, keep);
    }
    const p = this.here;
    if (p) {
      if (Math.abs(p.y - this.y) > 14) return this.go(p, this.x, true, keep);
      this.land(p, this.x);
      if (this.mode === 'walk') this.goal = clamp(this.goal, p.l, p.r);
      else if (this.mode === 'rest' && now - this.lastSepAt > 0.4) this.separateFromMates(p);
      return;
    }
    const n = this.nearest(), x = clamp(this.x, n.l, n.r);
    if (n.at === this.at && n.id === this.id && Math.abs(n.y - this.y) < 1 && Math.abs(x - this.x) < 90) {
      if (Math.abs(x - this.x) < 6) { this.goal = clamp(this.goal ?? x, n.l, n.r); return this.land(n, x); }
      if (this.mode !== 'walk' || !inside(n, this.goal)) { this.then = null; this.face = x < this.x ? -1 : 1; this.walk(x, true); }
      return;
    }
    // 例如 Dock 突然升起：保留正在追的橘子，跳上 Dock 后会立刻跨段去追橘子！
    this.go(n, x, false, keep);
  }

  decide() {
    if (this.stackHost && (this.stackRoot().grab?.carryTower || this.stackRoot().towerFall)) { this.until = now + 0.3; return; }
    if (this.manualStack && now < this.until) return;
    if (this.mode === 'stack' && this.stackHost?.canHost(this)) {
      // 临时吃东西、抖毛等动作会改写 until，坐稳时间单独保留。
      const stay = Math.max(this.stackStayUntil, this.paperHatUntil, this.stackRoot().paperHatUntil);
      if (now < stay) {
        this.act = isBarHangRoot(this.stackRoot()) ? 'cling' : 'sit';
        this.since = now;
        this.until = stay;
        return;
      }
    }
    if (this.grab || this.lureToy || inFormation(this) || this.stackPreview
        || toys.some(t => t.grab?.base === this.stackRoot())) { this.until = now + 0.3; return; }
    if (this.then) { const f = this.then; this.then = null; return f(); }
    const pinned = pinZone();
    if (this.mode === 'stack') {
      if (!this.stackHost || !this.stackHost.canHost(this) || (!this.stackRider && Math.random() < 0.25)) {
        const wasBar = this.at === 'bar' || isBarHangRoot(this.stackRoot());
        this.detachHost();
        const wasInOnsen = this.inOnsen;
        this.inOnsen = false;
        this.onsenEntering = false;
        if (wasInOnsen && onsenActive && onsenPool) {
          spawnFx('splash', this.x, onsenPool.y - onsenPool.waterH, { dir: this.face, scr: this.scr });
          playSfx('splash', 0.16);
          rebalanceOnsenBathers(true);
        }
        if (pinned === 'wall') return this.send('wall', true);
        const barSpots = wasBar && (pinned === 'free' || pinned === 'bar') ? this.places.filter(q => q.at === 'bar') : [];
        const pinSpots = pinned !== 'free' ? this.places.filter(q => q.at === pinned) : [];
        const fl = (barSpots.length ? any(this.free(barSpots)) : null)
          ?? (pinSpots.length ? any(this.free(pinSpots)) : null)
          ?? this.nearest(true);
        if (fl) return this.go(fl, clamp(this.x + rand(-140, 140), fl.l, fl.r));
        return this.tumble(rand(-120, 120), -180);
      }
      this.act = isBarHangRoot(this.stackRoot()) ? 'cling' : 'sit';
      this.since = now;
      this.until = now + rand(3, 7);
      if (on('creative') && this.stackRider && Math.random() < 0.14) {
        this.say(pickLine('stack_mid', [L('夹在中间最有安全感～', 'Cozy in the middle~'), L('承上启下的一只豚', 'Holding the middle tier!')]), 1.8);
      }
      return;
    }
    if (now < this.paperHatUntil && (this.mode === 'rest' || this.mode === 'wallcling')) {
      this.act = 'sit'; this.since = now; this.until = this.paperHatUntil;
      return;
    }
    // 抱在侧壁上时的自主决策：往上爬、顺重力往下滑、自主侧壁叠罗汉、或蹬墙跳回地面/追橘子
    if (this.mode === 'wallcling') {
      if (space.idle || space.saver) { this.until = now + 15; return; }
      if (this.stackRider) {
        if (on('creative') && Math.random() < 0.18) {
          this.swayUntil = Math.max(this.swayUntil || 0, now + 2.2);
          const tower = this.tower(), top = tower[tower.length - 1];
          for (let i = 0; i < tower.length; i++) {
            tower[i].waveAt = now + i * 0.06;
            tower[i].waveStrength = 0.13 * Math.pow(0.86, i);
            tower[i].next = 0;
          }
          top.say(pickLine('wall_tower_idle', [L('人体旗帜！核心力量拉满！', 'Human flag! Core strength maxed!'), L('横着看屏幕也挺新鲜～', 'Sideways desktop view~')]), 1.8);
        }
        this.act = 'sit'; this.since = now; this.until = now + rand(5, 9);
        return;
      }
      if (toys.length && (pinned === 'free' || pinned === 'floor' || pinned === 'dock')) {
        const toy = this.nearestToy(), fl = toy && this.toySpot(toy);
        if (fl && (pinned === 'free' || fl.at === pinned)) {
          this.chaseToy = toy;
          this.then = null;
          return this.go(fl, clamp(toy.x, fl.l, fl.r), false, true);
        }
      }
      // 固定到非屏边区域且该区域可用时，安静跳回固定区
      if (pinned !== 'free' && pinned !== 'wall') {
        const pinSpots = this.places.filter(q => q.at === pinned);
        if (pinSpots.length) {
          const target = any(this.free(pinSpots));
          if (target) return this.go(target);
        }
      }
      const r = Math.random();
      if (on('creative') && !formation && !toys.some(t => t.grab) && r < 0.14) {
        const wallCrew = pets.filter(o => sameScr(this, o) && o.mode === 'wallcling' && o.wallDir === this.wallDir && !o.grab && !o.stackHost && !o.stackRider);
        if (wallCrew.length >= 2 && wallCrew.includes(this) && startFormation(wallCrew)) return;
      }
      const bBot = barBottom(space), flY = floorY(space);
      if (pinned === 'free' && playfulPhysics() && r < 0.12) {
        this.kickAt = now + 0.26;
        this.until = this.kickAt;
        this.act = 'crouch'; this.squash(1.16, 0.82);
        return;
      }
      const upLo = pinned === 'wall' ? bBot + this.half + 28 : bBot + this.headH + 20, upHi = this.y - 80;
      if (r < (pinned === 'wall' ? 0.36 : 0.42) && upHi > upLo) {
        this.say(pickLine('wall_up', [L('往上爬～', 'Climbing up~'), L('爬高高', 'Going up!'), L('这面墙摩擦力刚刚好', 'Nice grip on this edge')]), 1.3);
        const goalY = pinned === 'wall' ? rand(upLo, upHi) : (r < 0.2 ? bBot + this.headH * 0.85 : rand(upLo, upHi));
        return this.climbWall(this.wallDir, goalY);
      }
      const dnLo = this.y + 90, dnHi = flY - this.half - 24;
      if (r < (pinned === 'wall' ? 0.72 : 0.74) && (pinned === 'wall' ? dnHi > dnLo : this.y < flY - 90)) {
        // 向下移动始终走重力下滑（头朝上），不再倒立往下爬
        const stopY = pinned === 'wall'
          ? rand(dnLo, dnHi)
          : (r < 0.56 || dnHi <= dnLo ? flY : rand(dnLo, dnHi));
        return this.slideDownWall(this.wallDir, stopY, true);
      }
      if (pinned === 'wall') {
        this.act = any(['sit', 'idle']);
        this.since = now;
        this.until = now + rand(3, 6.5);
        if (Math.random() < 0.28) this.say(pickLine('wall_chill', [L('贴墙冷静一下', 'Chilling on the wall'), L('侧面看屏幕也挺热闹', 'Cool view from the side')]), 1.8);
        return;
      }
      // 蹬墙小跳回屏幕里
      this.x = this.wallDir < 0 ? this.half + 8 : space.w - this.half - 8;
      this.y += this.headH * 0.5;
      this.tumble(-this.wallDir * rand(180, 320), -rand(160, 280));
      return;
    }
    const p = this.here;
    if (!p) return this.settle();
    if (space.idle) return this.nap(20);
    if (space.saver) return Math.random() < 0.5 ? this.sit(20) : this.nap(20);
    if (this.stackRider) {
      const up = this.stackRider;
      if (isBarHangRoot(this)) {
        if (on('creative') && Math.random() < 0.2) {
          this.swayUntil = Math.max(this.swayUntil || 0, now + 2.2);
          const tower = this.tower(), tip = tower[tower.length - 1];
          spawnFx('love', tip.x, tip.y - tip.headH * 0.4, { combo: 3 });
          tip.say(pickLine('bar_hang_idle', [L('顶栏风铃晃悠悠 ♪', 'Swaying like a wind chime ♪'), L('在顶栏下面荡秋千～', 'Swinging under the top bar~')]), 1.8);
        }
        return this.play(['sit', rand(5, 9)]);
      }
      if (on('creative') && !toys.length && now >= this.nextCarryAt && now >= this.paperHatUntil && now >= up.paperHatUntil
          && !up.stackRider && !up.grab && this.k >= up.k * 1.1 && Math.random() < 0.12) {
        const x = clamp(this.x + (this.x < (p.l + p.r) / 2 ? 1 : -1) * rand(70, 145), p.l, p.r);
        if (Math.abs(x - this.x) > 30) {
          this.nextCarryAt = now + 20;
          up.say(any([L('驾～', 'Giddy up!'), L('视野真好', 'Nice view!')]));
          return this.walk(x, false, () => this.play(['sit', 5]), true);
        }
      }
      if (on('creative') && up.stackRider && Math.random() < 0.16) {
        this.swayUntil = Math.max(this.swayUntil || 0, now + 2.2);
        const tower = this.tower(), top = tower[tower.length - 1];
        for (let i = 0; i < tower.length; i++) {
          tower[i].waveAt = now + i * 0.065;
          tower[i].waveStrength = 0.14 * Math.pow(0.86, i);
          tower[i].next = 0;
        }
        spawnFx('love', top.x, top.y - top.headH, { combo: 4 });
        top.say(pickLine('tower_choir', [L('叠高高合唱团 ♪', 'Capy tower choir ♪'), L('稳如泰山～', 'Rock solid tower~'), L('只要底座不动，塔就不会塌', 'Steady base, steady tower')]));
      } else if (on('creative') && Math.random() < 0.14) {
        this.say(pickLine('stack_base', [L('稳住，底盘很扎实！', 'Rock solid foundation!'), L('上面几位少吃点橘子啊…', 'Easy on the oranges up there...')]), 1.8);
      }
      return this.play(['sit', rand(4, 8)]);
    }
    if (syncPlaneAlive() && !this.hasOrange && !toys.length && on('creative') && Math.random() < 0.3
        && requestPlaneAirdrop()) return;
    // 有滚动中的物理橘子：优先挑离自己最近且未被抢占的一颗去追（固定区域时仅追当前固定区内的橘子）
    if (toys.length && this.at !== 'bar' && (pinned === 'free' || pinned === 'floor' || pinned === 'dock') && Math.random() < 0.95) {
      const pick = this.nearestToy();
      const fl = pick && this.toySpot(pick);
      if (pick && fl && (pinned === 'free' || fl.at === pinned) && this.chase(pick)) return;
    }
    // 开启固定区域且当前不在固定区：待该区域可用时自动平滑回到固定区域
    if (pinned !== 'free' && this.at !== pinned) {
      if (pinned === 'wall') return this.send('wall', true);
      const pinSpots = this.places.filter(q => q.at === pinned);
      if (pinSpots.length) {
        const free = this.free(pinSpots);
        const target = pinned === 'bar'
          ? free.slice().sort((a, b) => this.away(a) - this.away(b))[0]
          : any(free);
        if (target) return this.go(target, pinned === 'bar' ? this.room(target, this.x) : undefined);
      }
    }
    const creative = on('creative');
    // 泡汤中的水豚安稳留在汤池范围内，轮换静坐、打盹与轻蒸汽，不半路跑出盆外
    if (this.inOnsen && onsenActive && onsenPool && sameScr(this, onsenPool) && this.at === onsenPool.at && this.id === onsenPool.id) {
      if (this.x >= onsenPool.innerL - 10 && this.x <= onsenPool.innerR + 10) {
        this.y = onsenBatherY(onsenPool, this);
        if (Math.random() < 0.35 && now >= (this.nextSteamAt || 0)) {
          this.nextSteamAt = now + rand(7, 13);
          spawnFx('steam', this.x, this.y - this.headH * 0.88, { scr: this.scr });
        }
        if (Math.random() < 0.25) return this.nap(rand(10, 18));
        if (Math.random() < 0.2) { this.play(['glad', 0.85], ['sit', rand(8, 14)]); return; }
        return this.sit(rand(8, 14));
      }
      this.inOnsen = false;
    }
    if (planeFan && syncPlaneAlive() && creative && (p.at === 'floor' || p.at === 'dock') && inside(p, planeFan.x, 80) && Math.random() < 0.1) {
      return this.walk(clamp(planeFan.x + rand(-55, 55), p.l, p.r), false, () => {
        this.sit(rand(5, 9));
        if (planeFan) this.say(L('小电扇吹着真舒服～', 'Cool breeze from the fan~'));
      });
    }
    const r = Math.random() / lively();
    // Dock 专属物理互动：轻拨脚下应用图标 / 嗅回收站寻宝
    if (creative && this.at === 'dock' && space.dock?.items?.length && r < 0.24) {
      const bin = space.dock.items.find(it => it.kind === 'bin' && inside(p, clamp(it.x + it.w * 0.5, p.l, p.r), 24));
      if (bin && Math.random() < 0.45) {
        const bx = clamp(bin.x + bin.w * 0.5, p.l, p.r);
        return this.walk(bx, false, () => {
          this.face = (bin.x + bin.w * 0.5) >= this.x ? 1 : -1;
          pokeDockItem(this.scr, bin, this.face * 9, 6);
          if (!this.hasOrange) {
            this.restoreOrange();
            playSfx('pop', 0.22);
            this.say(L('在回收站旁捡回一颗好橘子！', 'Found a good orange by the Bin!'), 1.8, 'orange');
          } else {
            this.say(pickLine('bin_sniff', [L('回收站里没藏着甜橘子吧？', 'Any sweet oranges in the Bin?'), L('帮你的桌面嗅嗅有没有宝贝～', 'Sniffing around for treasure~')]), 1.8, 'chill');
          }
          this.play(['look', 1.4], ['idle', 1]);
        });
      }
      if (canPoke && Math.random() < 0.65) {
        const apps = space.dock.items.filter(it => (it.kind === 'app' || it.kind === 'group') && inside(p, clamp(it.x + it.w * 0.5, p.l, p.r), 20));
        if (apps.length) {
          const it = any(apps);
          const ix = clamp(it.x + it.w * 0.5, p.l, p.r);
          return this.walk(ix, false, () => {
            const side = any([-1, 1]);
            if (pokeDockItem(this.scr, it, side * 11, 8)) {
              playSfx('boop', 0.18);
              this.squash(1.08, 0.92);
              this.say(pickLine('dock_poke', [L('嘿！拨一下这个图标～', 'Boop! Poked this icon~'), L('晃一晃，提提神！', 'Wiggle wiggle~')]), 1.5, 'happy');
            }
            this.play(['glad', 0.9], ['idle', 1]);
          });
        }
      }
    }
    // 多显示器自由模式：偶发跑到接壤屏边溜去隔壁屏幕串门（多只时首只留主屏以兼容 v0.3.1 菜单定位）
    if (creative && pinned === 'free' && screenList.length > 1 && on('multiscreen') && (pets.length === 1 || this.i > 0) && !this.stackRider && !this.stackHost && r < 0.08) {
      const side = any(['left', 'right']);
      const edgeX = side === 'left' ? 4 : space.w - 4;
      const nb = findNeighborScreen(this.scr, side, edgeX, this.y);
      if (nb && inside(p, side === 'left' ? p.l : p.r, 36)) {
        const walkX = side === 'left' ? p.l : p.r;
        return this.walk(walkX, true, () => {
          this.scr = nb.scr;
          this.x = side === 'left' ? nb.space.w - this.half - 16 : this.half + 16;
          this.y = clamp(nb.y, barBottom(nb.space) + this.headH + 10, floorY(nb.space));
          this.face = side === 'left' ? -1 : 1;
          this.places = spots(nb.space, this.fullK);
          this.tumble(this.face * 240, -180);
          this.say(L('去隔壁屏幕串门咯～', 'Visiting the other screen~'), 1.8, 'happy');
        });
      }
    }
    const others = this.free(this.places.filter(o => o !== p && (pinned === 'free' || o.at === pinned)));
    const pals = pets.filter(o => o !== this && sameScr(this, o) && o.canHost() && (pinned === 'free' || o.at === pinned));
    if (creative && this.at === 'bar' && space.island?.open && r < 0.32) {
      const island = spaceBoxes.islandBox, left = this.x < island.l;
      const rawEdge = left ? island.l - this.half - 3 : island.r + this.half + 3;
      const trySlot = (seg, edgeX, faceDir) => {
        if (!inside(seg, edgeX, 6)) return false;
        const slotX = this.spotSlot(seg, edgeX, 1.08);
        if (Math.abs(slotX - edgeX) > this.half * 5.2) return false;
        const after = () => {
          this.face = faceDir;
          this.play(['look', 1.6], ['glad', 1.1], ['idle', 1]);
          spawnFx('love', this.x, this.y - this.headH * 0.7, { combo: 3 });
          this.say(pickLine('island_groove', [L('岛上有啥好听的 ♪', 'Good tunes on the island ♪'), L('排排坐听歌摇摆～', 'Queued up & vibing~'), L('跟着节奏点点头 ♪', 'Nodding to the beat ♪')]), 1.9);
        };
        if (seg === p) this.walk(clamp(slotX, p.l, p.r), false, after);
        else { this.go(seg, slotX); this.then = after; }
        return true;
      };
      if (trySlot(p, rawEdge, left ? 1 : -1)) return;
      const altEdge = left ? island.r + this.half + 3 : island.l - this.half - 3;
      const altSeg = this.places.find(q => q.at === 'bar' && q !== p && inside(q, altEdge, 6));
      if (altSeg && trySlot(altSeg, altEdge, left ? -1 : 1)) return;
    }
    if (creative && r >= 0.11 && r < 0.18 && startTrain(this, p)) return;
    if (this.mates(p).some(o => o.mode === 'rest' && Math.abs(o.x - this.x) < (o.half + this.half) * 0.8)) {
      const x = this.room(p);
      if (Math.abs(x - this.x) > this.half) return this.walk(x);
      if (others.length) return this.go(any(others));
    }
    // 顶栏无聊时纵身跳水（固定顶栏时不跳走），或与顶栏同伴自主挂串叠罗汉
    if (creative && this.at === 'bar' && pals.length && r < 0.12 && !toys.some(t => t.grab)) {
      const crew = pets.filter(o => sameScr(this, o) && readyForStack(o) && o.at === 'bar' && !o.stackHost && !o.stackRider && !o.then && o.act !== 'sleep');
      if (crew.length >= 2 && crew.includes(this) && startFormation(crew)) return;
    }
    if (creative && pinned === 'free' && this.at === 'bar' && on('floor_top') && r < 0.16) return this.diveFromBar();
    if (creative && this.at !== 'bar' && pals.length && r < 0.16 && !toys.some(t => t.grab)) {
      // 附近已有未满 5 层的静置罗汉塔时，空闲豚可主动跳上去加层（不限大小顺序！）
      const existingRoot = pets.find(o => o !== this && sameScr(this, o) && !o.grab && !o.stackHost && o.stackRider && !o.collapseWarned
        && o.mode === 'rest' && o.at === this.at && o.id === this.id && Math.abs(o.x - this.x) <= 420
        && o.tower().length < Math.min(5, pets.length));
      if (existingRoot && !formation && Math.random() < 0.45) {
        const top = towerTop(existingRoot);
        if (this.fitsStack(top) && this.tryStack(top, false)) {
          this.say(this.fullK > top.fullK * 1.08 ? L('大只来压轴咯，稳住！', 'Big capy coming up, brace!') : L('算我一个，继续叠高高！', 'Count me in, higher!'), 1.5);
          return;
        }
      }
      const crew = pets.filter(o => sameScr(this, o) && readyForStack(o) && o.at === this.at && o.id === this.id
        && !o.stackHost && !o.stackRider && !o.then && !o.followTarget && !o.chaseToy && o.act !== 'sleep');
      if (crew.length >= 2 && crew.includes(this) && startFormation(crew)) return;
    }
    // 走到左右侧屏幕边缘并顺着侧壁往上爬（仅自由活动模式自主离地爬墙）
    if (creative && pinned === 'free' && phys().wallCling > 0 && p.at === 'floor' && r < 0.18) {
      const dir = this.x < space.w / 2 ? -1 : 1;
      const edgeX = dir < 0 ? p.l : p.r;
      if ((dir < 0 && p.l <= this.half + 24) || (dir > 0 && p.r >= space.w - this.half - 24)) {
        const startClimb = () => {
          this.say(any([L('去爬墙', 'Wall time'), L('走壁去咯', 'Climbing up')]), 1.4);
          this.hopToWall(dir, rand(barBottom(space) + this.headH + 40, floorY(space) - 180));
        };
        if (Math.abs(this.x - edgeX) < 30) { startClimb(); return; }
        this.walk(edgeX, false, startClimb);
        return;
      }
    }
    // 边缘探头偷看（侧脸朝内蹲坐张望，避免正脸）
    if (creative && p.at === 'floor' && p.r - p.l > 240 && r < 0.22) {
      // 若恰好位于双窗/屏边窄缝下方，优先施展特工撑墙烟囱爬！
      const ch = pinned === 'free' && findChimney(this.x, this.y - 36, this.fullK);
      if (ch && Math.abs(this.x - ch.cx) < 90 && Math.random() < 0.55) {
        return this.walk(clamp(ch.cx, p.l, p.r), false, () => this.startChimney(ch));
      }
      const leftEdge = Math.random() < 0.5;
      const edgeX = leftEdge ? p.l + 4 : p.r - 4;
      this.walk(edgeX, false, () => {
        this.face = leftEdge ? 1 : -1;
        this.say(any([L('偷偷看一眼', 'Peeking...'), L('在忙啥呢', 'Whatcha doing?'), L('我在角落', 'Corner watch')]), 2.0, 'chill', true);
        this.sit(rand(2.4, 4.2));
      });
      return;
    }
    // 独生豚专属自抛自顶颠橘/对墙壁球；多豚偶发同步水豚人浪广播操
    if (creative && pets.length === 1 && playfulPhysics() && this.hasOrange && !toys.length && flatSurface(this.at) && r < 0.34) {
      if (this.soloBallPlay()) return;
    }
    if (creative && pets.length >= 3 && r >= 0.27 && r < 0.31 && triggerMexicanWave(this, true)) return;
    // 冲刺急刹滑铲
    if (playfulPhysics() && p.at === 'floor' && p.r - p.l > 360 && r < 0.27) {
      const dir = this.x < (p.l + p.r) / 2 ? 1 : -1;
      const targetX = clamp(this.x + dir * rand(280, 560), p.l + 40, p.r - 40);
      this.walk(targetX, true, () => {
        Object.assign(this, { mode: 'slide', act: 'crouch', vx: dir * rand(380, 520), v: 0, since: now, back: false });
        if (this.extraOranges) this.popHeadOrange(this.vx);
        this.squash(1.18, 0.84);
        this.say(any([L('急刹漂移！', 'Drift!'), L('呲——稳住', 'Skrrt!')]), 1.2);
      });
      return;
    }
    if (r < 0.42 && p.r - p.l > 40) {
      const run = Math.random() < 0.34;
      let x = this.room(p, this.x + rand(80, run ? 720 : 380) * any([-1, 1]));
      if (Math.abs(x - this.x) < 40) x = this.x > (p.l + p.r) / 2 ? p.l : p.r;
      return this.walk(x, run);
    }
    if (r < 0.52 && others.length) {
      const kind = any([...new Set(others.map(o => o.at))]);
      return this.go(any(others.filter(o => o.at === kind)));
    }
    if (r < 0.62 && pals.length) return this.visit(any(pals));
    if (r < 0.72) {
      if (creative && Math.random() < 0.35) {
        spawnFx('splash', this.x, this.y - this.headH * 0.45, { dir: this.face });
        this.say(any([L('刚泡完温泉抖抖水～', 'Fresh out of the hot spring~'), L('抖抖毛，神清气爽！', 'Fluffy & refreshed!')]), 1.5);
      }
      return this.play(['shake'], ['idle', 1]);
    }
    if (r < 0.86) {
      if (creative && this.at !== 'bar' && (this.extraOranges > 0 || petHat(this.i) !== 'none') && Math.random() < 0.14) {
        spawnFx('crown_pop', this.x, this.y - this.headH);
        this.say(pickLine('zen', [L('心如止水，万物皆可顶…', 'Zen mind, balancing all things...'), L('入定中，勿念工作…', 'Meditating, zero stress...')]), 2.2);
        for (const o of pets) {
          if (o !== this && o.mode === 'rest' && !o.grab && !o.stackRider && !o.then && o.at === this.at && o.id === this.id && Math.abs(o.x - this.x) < 240 && o.act === 'idle') {
            o.face = this.x >= o.x ? 1 : -1;
            o.sit(rand(4, 7));
            o.next = 0;
          }
        }
        return this.sit(rand(5, 8));
      }
      if (creative && this.at !== 'bar' && petHat(this.i) === 'towel' && now >= (this.nextSteamAt || 0) && Math.random() < 0.45) {
        this.nextSteamAt = now + 10;
        spawnFx('steam', this.x, this.y - this.headH * 0.92);
        if (Math.random() < 0.65) {
          this.say(pickLine('onsen_towel', [L('头顶小毛巾，泡汤既视感～', 'Warm towel on head, hot-spring vibes~'), L('呼～热气腾腾真惬意', 'Ahhh~ cozy onsen steam')]), 2.0);
        }
      }
      return this.sit(rand(4, 10));
    }
    if (r < 0.93) {
      if (creative && this.at !== 'bar') {
        // 多豚靠背温泉叠叠睡：附近有正在睡的同伴时走过去肩并肩（0.76 半宽）依偎入睡
        const sleeper = pets.find(o => o !== this && !o.grab && !o.stackHost && !o.stackRider
          && o.mode === 'rest' && o.act === 'sleep' && o.at === this.at && o.id === this.id
          && Math.abs(o.x - this.x) >= 70 && Math.abs(o.x - this.x) <= 340);
        if (sleeper && Math.random() < 0.42) {
          const side = this.x < sleeper.x ? -1 : 1;
          const cozyX = clamp(sleeper.x + side * (sleeper.half + this.half) * 0.78, p.l, p.r);
          if (Math.abs(cozyX - sleeper.x) >= (sleeper.half + this.half) * 0.72) {
            return this.walk(cozyX, false, () => {
              this.face = sleeper.face;
              spawnFx('steam', (this.x + sleeper.x) * 0.5, this.y - this.headH * 0.78);
              this.say(L('挨着睡暖洋洋的…', 'Cozy napping side by side...'), 2.0, 'sleep');
              this.nap(rand(14, 24));
            });
          }
        }
        const buddy = pets.find(o => o !== this && !o.grab && !o.stackHost && !o.stackRider && !o.then && !inFormation(o)
          && o.mode === 'rest' && o.act === 'idle' && o.at === this.at && o.id === this.id
          && Math.abs(o.x - this.x) >= 110 && Math.abs(o.x - this.x) <= 240);
        if (buddy && Math.random() < 0.25) {
          buddy.face = this.x >= buddy.x ? 1 : -1;
          buddy.say(L('哈欠…被传染困意啦…', 'Yawn... sleepy vibes are contagious...'), 1.8, 'sleep');
          buddy.nap(rand(12, 22));
          buddy.next = 0;
        }
      }
      return this.nap(rand(12, 28));
    }
    if (r < 0.97) this.say(timeLine(this.at, this), 2.4, null, true);
    this.idle(2, 5);
  }

  /** 窗口消失 0.28s 猫和老鼠踩空滞空 */
  enterCoyote(vx = 0) {
    this.dismissIdleTalk();
    this.planSpot = null;
    this.chimney = null;
    if (!on('creative') || !space || space.saver || space.idle || this.mode === 'gone') {
      return this.stackRider ? this.dropTower(vx, 0) : this.tumble(vx, 0);
    }
    this.mode = 'coyote';
    this.act = 'look';
    this.at = null;
    this.id = undefined;
    this.trip = this.then = this.meet = this.chaseToy = null;
    this.plan = [];
    this.coyoteUntil = now + 0.28;
    this.coyoteVx = vx;
    if (this.stackRider) this.towerFall = true;
    this.squash(0.94, 1.08);
    spawnFx('question', this.x, this.y - this.headH - 8, { glyph: '!' });
    this.say(pickLine('coyote', [L('欸？我脚下的窗口呢？！', 'Huh? Where did my window go?!'), L('糟糕，踩空啦——！', 'Uh-oh, thin air—!')]), 1.4, 'oops');
    this.next = 0;
  }
  /** 双窗/屏边窄缝特工撑墙烟囱爬 */
  startChimney(ch) {
    if (!ch || this.stackRider || this.stackHost || this.grab) return false;
    this.dismissIdleTalk();
    this.planSpot = null;
    this.chimney = ch;
    Object.assign(this, {
      mode: 'chimney', act: 'walk', at: null, id: undefined, x: ch.cx, k: this.fullK,
      vx: 0, v: 0, far: 0, trip: null, then: null, meet: null, chaseToy: null, plan: [], since: now, back: false,
    });
    this.squash(0.92, 1.08);
    this.say(pickLine('chimney', [L('看我特工撑墙烟囱爬！', 'Spy chimney-climb up!'), L('窄缝刚好卡住，一扭一扭往上爬～', 'Perfect chimney squeeze, climbing up~')]), 1.7, 'happy');
    this.next = 0;
    return true;
  }
  /** 独生豚自抛自顶颠橘 / 对墙壁球反弹 */
  soloBallPlay() {
    if (!this.hasOrange || toys.length || !space) return false;
    const head = this.headPos();
    const nearLeft = this.x < 260, nearRight = this.x > space.w - 260;
    const wallShot = nearLeft || nearRight;
    const dir = nearLeft ? -1 : nearRight ? 1 : this.face;
    const vx = wallShot ? dir * rand(380, 520) : rand(-55, 55);
    const vy = wallShot ? -rand(460, 560) : -rand(520, 620);
    const o = spawnOrange(head.x, head.y - 6, vx, vy);
    if (!o) return false;
    this.hasOrange = false;
    this.orangeRegrowAt = now + rand(18, 26);
    o.poppedBy = this;
    this.face = dir;
    this.squash(0.92, 1.1);
    this.play(['look', 0.9], ['idle', 1]);
    spawnFx('crown_pop', head.x, head.y);
    this.say(wallShot ? L('一个人的壁球也超好玩！', 'Solo wall-ball is awesome!') : L('独生豚自抛自接，看好咯！', 'Solo self-toss & catch, watch this!'), 1.6, 'orange');
    this.next = 0;
    return true;
  }
  /** 向同平面叠罗汉塔尖高抛送一颗皇冠橘 */
  lobCrownToSpire(toy) {
    if (!on('creative') || !playfulPhysics() || !this.hasOrange || this.stackRider) return false;
    const root = pets.find(o => o !== this && !o.grab && !o.stackHost && o.stackRider
      && o.mode === 'rest' && o.at === this.at && o.id === this.id
      && Math.abs(o.x - this.x) >= 110 && Math.abs(o.x - this.x) <= 360
      && towerTop(o).hasOrange && towerTop(o).extraOranges < 2);
    if (!root) return false;
    const spire = towerTop(root), sh = spire.headPos();
    const dur = clamp(Math.abs(sh.x - toy.x) / 380, 0.55, 0.82);
    toy.vx = (sh.x - toy.x) / dur;
    toy.vy = (sh.y - toy.r - 12 - toy.y - 0.5 * 2100 * dur * dur) / dur;
    toy.groundedAt = null;
    toy.poppedBy = this;
    this.chaseToy = null;
    this.face = Math.sign(spire.x - this.x) || this.face;
    this.squash(1.12, 0.89);
    this.play(['glad', 1.0], ['idle', 1]);
    spawnFx('crown_pop', toy.x, toy.y);
    this.say(L('给塔尖传颗皇冠橘！', 'Lobbing a crown orange to the spire!'), 1.6, 'orange');
    return true;
  }

  visit(o) {
    const w = (o.half + this.half) * 1.05, side = this.x < o.x ? -1 : 1, p = this.places.find(p => p.at === o.at && p.id === o.id && inside(p, o.x + side * w));
    if (!p) return this.idle();
    this.meet = o;
    if (p === this.here) this.walk(o.x + side * w, true); else this.go(p, o.x + side * w);
  }
  arrive(...plan) {
    // 若正在追橘子且刚跳完跨段，落地立即接着追！
    if (this.chaseToy && toys.includes(this.chaseToy)) {
      const toy = this.chaseToy;
      if (this.chase(toy)) return;
    }
    const o = this.meet;
    this.meet = null;
    if (o && o.mode === 'rest' && !o.grab && !inFormation(o) && !o.stackRider && o.act !== 'sleep' && Math.abs(o.y - this.y) < 2 && Math.abs(o.x - this.x) < (o.half + this.half) * 1.5) {
      this.face = o.x < this.x ? -1 : 1; o.face = -this.face; o.then = null;
      if (on('creative') && !this.stackRider && ((this.extraOranges > 0 && !o.hasOrange) || (o.extraOranges > 0 && !this.hasOrange))) {
        const donor = this.extraOranges > 0 ? this : o, receiver = donor === this ? o : this;
        donor.extraOranges--;
        receiver.restoreOrange();
        const rh = receiver.headPos();
        spawnFx('crown_pop', rh.x, rh.y);
        spawnFx('love', donor.x, donor.y - donor.headH, { combo: 4 });
        this.play(...plan, ['glad', 1.5], ['idle', 1]); o.play(['glad', 1.5], ['idle', 1]); o.next = 0;
        donor.say(L('分你一颗橘子！', 'Have one of my oranges!'), 1.8);
        receiver.say(L('太仗义啦 ♥', 'Best buddy ever ♥'), 1.8);
        return;
      }
      if (on('creative') && !this.stackRider && !toys.length && Math.random() < 0.18) {
        const duration = rand(12, 24);
        this.nap(duration); o.nap(duration); o.next = 0;
        return;
      }
      if (on('creative') && Math.random() < 0.28) {
        this.squash(1.12, 0.89); o.squash(1.12, 0.89);
        spawnFx('love', (this.x + o.x) / 2, this.y - Math.min(this.headH, o.headH) * 0.65, { combo: 4 });
        this.play(...plan, ['sitting', 0.22], ['glad', 1.4], ['idle', 1]);
        o.play(['sitting', 0.22], ['glad', 1.4], ['idle', 1]); o.next = 0;
        return this.say(any([L('啵！鼻子贴贴 ♥', 'Boop! Nose tap ♥'), L('击掌～今天也稳稳的！', 'High-paw! Stay chill!')]), 1.7);
      }
      this.play(...plan, ['glad', 1.6], ['idle', 1]); o.play(['glad', 1.6], ['idle', 1]);
      return this.say(any([L('你好呀', 'Hi there'), L('一起玩', "Let's play"), L('贴贴', 'Hug')]), 1.6);
    }
    this.mode = 'rest';
    if (this.here && this.separateFromMates(this.here)) return;
    this.play(...plan, ['idle', rand(1, 3) / lively()]);
  }

  // 先按脚底扫过的高度接人。被预判选中的同伴优先，其余按实际接触的塔尖补位。
  catchImpact(wasY, P) {
    let c = null, top = null, seatX = 0, seatY = Infinity;
    for (let i = 0; i < pets.length; i++) {
      const base = pets[i];
      if (base === this || !sameScr(this, base) || !catchBase(base)) continue;
      const tip = towerTop(base);
      if (tip.grab) continue;
      const seat = stackSeat(tip, this, this.seat);
      if (wasY > seat.y + 26 || this.y < seat.y - 12 || Math.abs(this.x - seat.x) > (tip.half + this.half) * 0.86) continue;
      if (base.catchTarget === this || seat.y < seatY) {
        c = base; top = tip; seatX = seat.x; seatY = seat.y;
        if (base.catchTarget === this) break;
      }
    }
    if (!c) return false;
    for (const p of pets) if (p !== c && p.catchTarget === this) stopCatching(p);
    c.catchTarget = c.chaseToy = c.then = c.meet = c.followTarget = null;
    c.goal = undefined; c.rollUntil = c.tilt = 0; c.dreaming = false;
    const impactV = Math.hypot(this.vx * 0.35, this.v);
    if (impactV < 980 && !this.barBroken) {
      // 先坐稳再按真实坐姿验证净空，刚冲到位的底座也能接人。
      c.mode = 'rest'; c.act = 'sit'; c.since = now; c.until = now + 5;
      c.back = false; c.plan.length = 0; c.next = 0;
      c.syncStackPos();
      if (this.fitsStack(top) && this.attachToStack(top, false)) {
        top.squash(1.22, 0.80); c.squash(1.16, 0.85);
        spawnFx('crown_pop', seatX, seatY);
        spawnFx('love', seatX, seatY - this.headH * 0.5, { combo: 4 });
        top.say(any([L('稳稳接住！', 'Clean catch!'), L('接住啦，坐稳咯！', 'Caught you, sit tight!')]), 1.6);
        this.say(any([L('好险，谢啦 ♥', 'Phew, thanks ♥'), L('完美空中叠罗汉！', 'Mid-air stack!')]), 1.7);
        return true;
      }
    }
    if (impactV < 1520 && !this.barBroken) {
      this.maxImpactV = this.spinV = this.tilt = 0;
      c.lastHitBy = now; // 卸力弹起后短暂分离，避免原地反复触发接人。
      top.popHeadOrange(this.vx);
      if (c.stackRider) c.scatterRiders(this.vx * 0.45);
      c.chaseToy = null; c.next = 0;
      const side = this.x >= c.x ? 1 : -1;
      this.bounces = 1;
      if (c.k >= this.k * 0.92) {
        c.squash(1.30, 0.72);
        c.play(['land'], ['shake'], ['idle', 1.2]);
        spawnFx('slam', c.x, c.y, { hard: false });
        spawnFx('sweat', c.x + c.face * c.half * 0.7, c.y - c.headH * 0.7, { dir: c.face });
        this.y = seatY - 4; this.v = -clamp(this.v * 0.32, 230, 390); this.vx = side * rand(140, 230);
        this.squash(1.18, 0.84);
        c.say(any([L('好沉！当肉垫缓冲了…', 'Oof heavy! Cushioned you...'), L('冲力太大没叠稳！', 'Too fast to stack, cushioned!')]), 1.6);
        this.say(L('肉垫好软，得救啦！', 'Soft cushion, saved!'), 1.5);
      } else {
        c.squash(1.36, 0.65);
        c.play(['lie', 1.5], ['lie', undefined, true], ['shake'], ['idle', 1]);
        spawnFx('dizzy', c.x, c.y - c.headH - 6);
        spawnFx('slam', c.x, c.y, { hard: false });
        this.y = seatY; this.v = -210; this.vx = side * rand(115, 190);
        this.squash(1.15, 0.86);
        c.say(L('太重啦压成饼了 @_@', 'Squished into a pancake @_@'), 1.8);
        this.say(L('抱歉压扁你啦…', 'Oops squished you...'), 1.5);
      }
      return true;
    }
    if (P.freeze > 0) this.freezeUntil = c.freezeUntil = now + P.freeze;
    this.popHeadOrange(this.vx); top.popHeadOrange(-this.vx); c.popHeadOrange(-this.vx);
    if (c.stackRider) c.scatterRiders(this.vx * 0.7);
    const dir = this.x <= c.x ? 1 : -1;
    spawnFx('hit', (this.x + c.x) / 2, seatY);
    spawnFx('slam', c.x, c.y, { hard: true });
    c.tumble(dir * clamp(impactV * 0.42, 460, 820), -rand(240, 380));
    c.squash(1.34, 0.68); c.lastHitBy = now;
    spawnFx('dizzy', c.x, c.y - c.headH);
    c.say(any([L('太快啦根本接不住！！', 'Way too fast to catch!!'), L('陨石砸下来啦——！', 'Incoming meteor!!')]), 1.7);
    this.y = seatY - 4; this.v = -clamp(this.v * 0.36, 280, 520); this.vx = -dir * rand(220, 380);
    if (playfulPhysics()) this.spinV = -dir * 540;
    this.lastHitBy = now; this.squash(0.84, 1.18);
    return true;
  }

  missedCatch(spot) {
    for (const c of pets) {
      if (c.catchTarget !== this) continue;
      stopCatching(c);
      const dx = Math.abs(c.x - this.x);
      if (c.stackRider || c.grab || c.at !== spot.at || dx < 35 || dx > 160) continue;
      Object.assign(c, { mode: 'slide', act: 'crouch', vx: (this.x >= c.x ? 1 : -1) * 210, v: 0, since: now, back: false });
      c.squash(1.14, 0.88);
      spawnFx('sweat', c.x, c.y - c.headH * 0.7, { dir: c.face });
      c.say(L('哎呀！差一点就接住了！', 'Aww! Almost caught you!'), 1.5);
      c.next = 0;
    }
  }

  /** 同伴保龄球物理碰撞（力度随物理档位缩放，关闭档不触发） */
  checkPetHits() {
    const P = phys();
    if (P.bowling <= 0) return;
    const speed = Math.hypot(this.vx, this.v);
    const chain = on('creative') && now < this.chainUntil ? this.bowlingChain : 0;
    if (speed < (chain ? P.bowlingMin * 0.46 : P.bowlingMin)) return;
    for (const o of pets) {
      if (o === this || !sameScr(this, o) || o.grab || o.userMoved || (o.inOnsen && onsenActive) || o.mode === 'gone' || o.mode === 'held' || now - o.lastHitBy < 0.45) continue;
      if (o.stackRoot() === this.stackRoot() || (o.stackHost && (o.stackRoot().grab || o.stackRoot().towerFall))) continue;
      const dx = o.x - this.x, dy = (o.y - o.headH * 0.5) - (this.y - this.headH * 0.5);
      if (Math.abs(dx) < (this.half + o.half) * 0.8 && Math.abs(dy) < (this.headH + o.headH) * 0.42) {
        // 大只的身体碰撞框可能比接人范围高。正上方对准塔尖时等脚底抵达，避免提前撞飞底座。
        if (this.v > 0 && needsCatch(this) && on('creative') && catchBase(o.stackRoot())) {
          const top = towerTop(o);
          const seat = stackSeat(top, this, this.seat);
          if (!top.grab && this.y < seat.y - 12 && Math.abs(this.x - seat.x) <= (top.half + this.half) * 0.86) continue;
        }
        o.lastHitBy = now;
        this.lastHitBy = now;
        const dir = dx === 0 ? (this.vx >= 0 ? 1 : -1) : Math.sign(dx);
        const kickVx = dir * clamp(Math.abs(this.vx) * 0.78 * P.bowling, on('creative') ? 420 : 180, 1200);
        const kickVy = -clamp((220 + speed * 0.16) * P.bowling, 160, 560);
        const root = o.stackRoot();
        if (playfulPhysics()) {
          o.popHeadOrange(kickVx);
          if (root.stackRider) {
            for (const member of root.tower()) {
              member.lastHitBy = now;
              if (member.extraOranges) member.popHeadOrange(kickVx);
            }
            root.scatterRiders(kickVx * 0.55);
            if (root !== o) root.tumble(kickVx * 0.45, kickVy * 0.7);
          }
        }
        o.tumble(kickVx, kickVy);
        o.bowlingChain = chain + 1;
        o.chainUntil = now + 0.95;
        o.squash(0.84, 1.16);
        o.say(chain >= 2 ? L('全倒!', 'Strike!') : chain ? L('二连撞!', 'Double!') : any([L('哎哟！', 'Oof!'), L('谁撞我', 'Hey!')]), 1.3);
        this.vx *= 0.42;
        this.v = Math.min(this.v, -120 * P.bowling);
        this.squash(0.86, 1.14);
        spawnFx('hit', (this.x + o.x) / 2, (this.y + o.y) / 2 - this.headH * 0.45);
        break;
      }
    }
  }

  passOrange(toy) {
    if (!playfulPhysics() || toys.length !== 1 || toy.rally >= 3 || Math.abs(toy.y + toy.r - this.y) > 3
        || Math.abs(toy.vy) > 150) return false;
    const mates = this.mates(this).filter(p => !p.grab && !p.stackRider && !inFormation(p)
      && p.id === this.id && p.here && inside(this.here, p.x) && Math.abs(p.x - this.x) >= 110 && Math.abs(p.x - this.x) <= 380
      && ((p.mode === 'rest' && p.act !== 'sleep' && p.act !== 'eat') || p.chaseToy === toy));
    if (!mates.length || Math.random() >= 0.55) return false;
    const mate = any(mates), dx = mate.x - toy.x, dir = Math.sign(dx);
    const dur = clamp(Math.abs(dx) / 550, 0.4, 0.65);
    const goal = mate.x - dir * Math.min(60, Math.abs(dx) * 0.24);
    toy.rally++; toy.lastPasser = this; toy.receiver = mate;
    toy.passAt = now + dur;
    toy.passUntil = toy.passAt + 0.6;
    toy.vx = (goal - toy.x) / dur;
    toy.vy = -2100 * dur / 2;
    for (const p of pets) if (p.chaseToy === toy) p.chaseToy = null;
    this.play(['glad', 0.7], ['idle', 1]);
    this.say(L('接球！', 'Catch!'), 1.2);
    spawnFx('crown_pop', toy.x, toy.y);
    mate.chase(toy); mate.next = 0;
    return true;
  }

  stepFollow(dt) {
    const leader = this.followTarget, q = this.here;
    if (!on('creative') || !q || now > this.trainUntil || !sameScr(this, leader) || leader.removed || leader.grab || leader.at !== this.at
        || !['walk', 'rest'].includes(leader.mode) || leader.stackRider || this.chaseToy || this.grab) {
      this.followTarget = null;
      return;
    }
    const dir = this.trainDir, gap = (this.half + leader.half) * 1.08;
    const target = clamp(leader.x - dir * gap, q.l, q.r);
    const dx = target - this.x, step = Math.min(Math.abs(dx), (55 + Math.min(200, Math.abs(dx) * 1.4)) * dt);
    if (Math.abs(dx) > 2) {
      this.goal = target; this.face = Math.sign(dx); this.far += step;
      this.x += this.face * step;
    } else if (leader.mode === 'rest') {
      this.followTarget = null;
      this.play(['sit', 4]);
      if (playfulPhysics() && Math.random() < 0.35) {
        this.squash(0.86, 1.13); leader.squash(1.09, 0.93);
        this.x = clamp(this.x - dir * 6, q.l, q.r);
        this.say(L('刹不住啦～', "Can't stop~"), 1.4);
      }
    }
  }

  /** 走一步，返回多少毫秒后再来 */
  step(dt) {
    const ms = motionMs();
    if (onsenGrab && this.inOnsen && onsenActive && onsenPool && sameScr(this, onsenPool)) {
      this.until = Math.max(this.until, now + 0.35);
      return 48;
    }
    this.relaxSquash(dt);
    if (!playfulPhysics()) {
      this.spinV = this.tilt = 0;
      if (phys() === PHYS.off) this.sx = this.sy = 1;
    }
    if (this.waveAt && now >= this.waveAt) {
      if (playfulPhysics()) this.squash(1 + this.waveStrength, 1 - this.waveStrength);
      this.waveAt = 0;
    }
    if (this.cheerAt && now >= this.cheerAt) {
      if (on('creative')) {
        spawnFx('love', this.x, this.y - this.headH, { combo: 5 });
        if (this.stackRider) this.say(L('够到啦！', 'We did it!'), 1.4);
      }
      this.cheerAt = 0;
    }
    if (this.grab && this.mode !== 'held' && ['rest', 'walk', 'stack', 'wallcling'].includes(this.mode)) {
      this.rub();
      if (!this.dreaming) return this.grab.rubbing ? 85 : 48;
    }
    if (this.mode === 'stack' && !this.stackHost?.canHost(this)) { this.tumble(); return ms; }
    if (this.followTarget && this.mode === 'walk') { this.stepFollow(dt); return ms; }
    if (toys.length && !this.catchTarget && this.mode === 'rest' && this.act !== 'eat' && this.act !== 'sleep'
        && ['floor', 'dock', 'win'].includes(this.at)) {
      const snack = toys.find(o => !o.grab && o.sumoYieldBy !== this && o.groundedAt != null && now - o.groundedAt >= 0.9
        && Math.hypot(o.vx, o.vy) < 95 && Math.abs(o.x - this.x) <= this.half + o.r + 14
        && Math.abs(o.y + o.r - this.y) <= this.headH * 0.55);
      if (snack) {
        if (this.stackRider) eatOrangeInPlace(this, snack, L('送到嘴边啦～', 'Snack delivery~'));
        else eatOrange(this, snack);
        return ms;
      }
    }
    if (!this.stackHost && this.stackRider && this.collapseAt > 0) {
      if (!playfulPhysics() || space.full || space.saver || space.idle) {
        this.collapseAt = 0; this.collapseWarned = false;
      } else if (!this.grab && !this.towerFall) {
        if (!this.collapseWarned && now >= this.collapseAt - 1.5) {
          this.collapseWarned = true;
          const spire = towerTop(this), leanDir = this.collapseDir || Math.sign(this.lastSway || 0) || spire.face || 1;
          if (spire.extraOranges > 0) {
            while (spire.extraOranges > 0) spire.blowOrange(leanDir);
          } else if (spire.hasOrange) {
            spire.flingHeadOrange(leanDir * 260, -220);
          }
          const { buckleHost, topHeavyScore } = towerMetrics(this);
          const who = buckleHost ?? this;
          spawnFx('sweat', who.x + who.face * who.half * 0.8, who.y - who.headH * 0.65, { dir: who.face });
          who.squash(1.16, 0.86);
          who.say(topHeavyScore >= 0.28 ? L('上面太沉啦！腿在打摆子要塌咯…', 'Too heavy up top! Legs trembling...') : L('叠太高晃得停不下来，要散架啦！', 'Too tall & wobbly, losing balance!'), 1.5, 'oops');
        } else if (now >= this.collapseAt) {
          collapseTower(this);
          return ms;
        }
      }
    }
    const hangChain = this.stackRider && isBarHangRoot(this.stackRoot());
    if (hangChain) {
      if (!this.stackHost && playfulPhysics() && this.tower().length >= 4) {
        if (!this.nextSweat) this.nextSweat = now + rand(5.5, 8.5);
        if (now >= this.nextSweat) {
          this.nextSweat = now + rand(5.5, 8.5);
          spawnFx('sweat', this.x + this.face * this.half * 0.79, Math.max(8, this.y - this.headH * 0.63), { dir: this.face });
          if (Math.random() < 0.35) this.say(any([L('抓紧啦，下面挂了一整串…', 'Hold tight, whole chain below...'), L('核心力量撑住全场！', 'Core strength holding everyone!')]), 1.6);
        }
      } else this.nextSweat = 0;
    } else if (this.stackRider && playfulPhysics() && this.riderLoad() > this.k * 1.08) {
      if (!this.nextSweat) this.nextSweat = now + rand(2.2, 3.6);
      if (now >= this.nextSweat) {
        this.nextSweat = now + rand(2.2, 3.6);
        spawnFx('sweat', this.x + this.face * this.half * 0.79, this.y - this.headH * 0.63, { dir: this.face });
        if (Math.random() < 0.38) this.say(any([L('好重啊…', 'So heavy...'), L('要压扁啦', 'Getting squished!')]), 1.5);
      }
    } else this.nextSweat = 0;
    if (!this.hasOrange && !this.stackRider && now >= this.orangeRegrowAt && !inFormation(this)
        && !(this.mode === 'stack' && isBarHangRoot(this.stackRoot()))
        && (this.mode === 'rest' || this.mode === 'stack' || this.mode === 'wallcling')
        && ['idle', 'sit'].includes(this.act) && !this.then && !this.lureToy) {
      this.restoreOrange();
      if (on('creative')) {
        if (this.mode === 'rest') this.play(['shake'], ['idle', 1]);
        else { this.act = 'shake'; this.since = now; this.until = now + 0.7; }
      }
    }
    if (this.rollUntil) {
      if (this.act === 'lie' && now < this.rollUntil && on('creative')) {
        this.tilt = playfulPhysics() ? 6 * Math.sin((now - this.since) * 3.5) : 0;
        if (now >= this.nextHeart) {
          spawnFx('love', this.x + rand(-1, 1) * this.half, this.y - this.headH * 0.7, { combo: 5 });
          this.nextHeart = now + 0.32;
        }
        return 32;
      }
      this.rollUntil = this.tilt = 0;
      if (this.dreaming) {
        this.dreaming = false;
        if (this.act === 'lie') { this.act = 'sleep'; this.since = now; this.nextZzz = now + 2.2; }
      }
      if (this.act === 'lie' && (this.mode === 'stack' || this.mode === 'wallcling')) {
        this.act = 'sit'; this.since = now; this.until = now + 2;
      }
    }
    // 撞击顿帧（Hit-Stop）：短暂停住 30-50ms 让击穿更有力量感
    if (this.freezeUntil > now) return Math.min(ms, Math.max(4, (this.freezeUntil - now) * 1000));

    // 鼠标停留防遮挡检测（0.75s 响应，范围完整覆盖可点击图层 + 22px 边距，微动不轻易打断计时）
    if (on('dodge') && this.mouse && !(this.inOnsen && onsenActive) && !(this.onsenEntering && onsenActive) && !onsenGrab
        && !this.catchTarget && !inFormation(this) && !this.stackPreview && !toys.some(grabbed) && !pets.some(grabbed)
        && (this.mode === 'rest' || this.mode === 'wallcling' || this.mode === 'stack') && this.at !== 'bar'
        && now - this.lastDodge > 2.5 && !this.stackProtected()) {
      const hitHalfX = (CELL.w * this.k) * 0.5 + 22, hitH = CELL.h * this.k + 18;
      const onBody = this.mode === 'wallcling'
        ? (this.wallDir < 0 ? this.mouse.x <= hitH + 10 : this.mouse.x >= space.w - hitH - 10) && Math.abs(this.mouse.y - this.y) < hitHalfX
        : Math.abs(this.mouse.x - this.x) < hitHalfX && this.mouse.y >= this.y - hitH && this.mouse.y <= this.y + 18;
      if (onBody) {
        if (!this.hoverStart) { this.hoverStart = now; this.hoverPos = { ...this.mouse }; }
        else if (Math.hypot(this.mouse.x - this.hoverPos.x, this.mouse.y - this.hoverPos.y) > 48) { this.hoverStart = now; this.hoverPos = { ...this.mouse }; }
        else if (now - this.hoverStart >= 0.75) {
          if (this.mode === 'wallcling') {
            this.lastDodge = now; this.hoverStart = 0;
            if (this.y > floorY(space) * 0.45) {
              this.say(L('往上爬两步让开鼠标', 'Climbing up out of your way'), 1.3, 'chill');
              this.climbWall(this.wallDir, this.y - 210);
            } else {
              this.say(L('往下滑一点不挡你', 'Sliding down to clear the edge'), 1.3, 'chill');
              this.slideDownWall(this.wallDir, this.y + 240, false);
            }
          } else if (this.mode === 'stack') {
            this.lastDodge = now; this.hoverStart = 0;
            const host = this.stackHost;
            this.detachHost();
        const wasInOnsen = this.inOnsen;
        this.inOnsen = false;
        this.onsenEntering = false;
        if (wasInOnsen && onsenActive && onsenPool) {
          spawnFx('splash', this.x, onsenPool.y - onsenPool.waterH, { dir: this.face, scr: this.scr });
          playSfx('splash', 0.16);
          rebalanceOnsenBathers(true);
        }
            const fl = this.nearest(true);
            if (fl) { this.say(L('先下来给你腾个地儿', 'Hopping down to make room'), 1.3, 'chill'); this.go(fl, clamp(this.x + (this.mouse.x > this.x ? -180 : 180), fl.l, fl.r)); }
            if (host) host.dodgeCursor(this.mouse.x);
          } else {
            this.dodgeCursor(this.mouse.x);
          }
          return ms;
        }
      } else { this.hoverStart = 0; }
    } else if (!this.mouse) { this.hoverStart = 0; }

    const t = this.trip && clamp((now - this.trip.t) / this.trip.dur, 0, 1);

    switch (this.mode) {
      case 'walk': {
        // 追逐物理橘子实时纠偏（若橘子滚到了另一段地面或 Dock 下方，且未在跑向起跳边缘，立刻跨段跳过去追）
        if (this.chaseToy) {
          if (this.chaseToy.grab || !toys.includes(this.chaseToy)) {
            const nextToy = this.nearestToy();
            if (nextToy) { this.chase(nextToy); return ms; }
            this.chaseToy = null; this.idle(0.5, 1.2); return ms;
          }
          const toy = this.chaseToy, p = this.here, target = this.toySpot(toy);
          if (!this.then) {
            if (target && (!p || p.at !== target.at || p.l !== target.l || p.r !== target.r)) {
              this.go(target, clamp(toy.x, target.l, target.r), false, true);
              return ms;
            }
            if (p) this.goal = clamp(toy.x, p.l, p.r);
          }
          // 刚顶起时橘子仍在旧的进食半径内，等它落地再吃，接力球沿用原接球时刻。
          if (p && (toy.receiver ? now >= toy.passAt : !toy.juggles || toy.groundedAt != null) && Math.abs(toy.x - this.x) < this.half * 0.95
              && Math.abs((toy.y + toy.r) - this.y) < (toy.rally ? 3 : this.headH * 0.85)) {
            // 两豚同时左右夹击同一颗橘子：鼻尖顶球小相扑 -> 大水豚礼貌让给小水豚！
            if (on('creative') && !toy.sumoDone && !toy.receiver) {
              const rival = pets.find(o => o !== this && o.chaseToy === toy && !o.grab && o.mode === 'walk'
                && o.at === this.at && o.id === this.id && Math.abs(o.y - this.y) < 4
                && Math.abs(o.x - toy.x) < o.half + toy.r + 44);
              if (rival) {
                toy.sumoDone = true;
                toy.vy = -260; toy.vx = 0; toy.groundedAt = null;
                this.squash(1.14, 0.88); rival.squash(1.14, 0.88);
                spawnFx('spark', toy.x, toy.y - 6, { dir: this.face });
                const big = this.k >= rival.k ? this : rival;
                const small = big === this ? rival : this;
                toy.sumoYieldBy = big;
                big.chaseToy = null;
                big.face = Math.sign(small.x - big.x) || big.face;
                big.play(['sit', 2.4]);
                big.say(L('你个头小，这颗甜橘让给你～', "You're smaller, this sweet one's yours~"), 1.7, 'orange');
                small.say(L('谢谢大豚哥让橘子 ♥', 'Thanks for yielding, big bro ♥'), 1.6, 'happy');
                big.next = small.next = 0;
                return ms;
              }
            }
            if (this.passOrange(toy)) return ms;
            if (toys.length === 1 && !toy.rally && toy.kicks < 1 && playfulPhysics() && pets.length === 1 && Math.random() < 0.5) {
              // 只有单颗橘子时偶尔先顶一脚玩一下，多颗橘子直接开炫不拖沓
              toy.kicks++;
              toy.vx = this.face * rand(320, 520);
              toy.vy = -rand(220, 360);
              this.squash(1.08, 0.92);
              spawnFx('dust', toy.x, toy.y, { dir: this.face });
              this.say(any([L('顶一下！', 'Boop!'), L('滚呀滚～', 'Roll roll~')]), 1.1);
              return ms;
            }
            if (on('creative') && this.hasOrange && !this.stackRider) {
              const buddy = pets.find(o => o !== this && !o.grab && !o.hasOrange && !o.stackRider && o.mode === 'rest'
                && o.act !== 'sleep' && o.act !== 'eat' && !o.then && !inFormation(o)
                && o.at === this.at && o.id === this.id && inside(p, o.x) && Math.abs(o.x - this.x) <= 420);
              if (buddy && Math.random() < 0.4) {
                giftOrangeToBuddy(this, buddy, toy);
                return ms;
              }
              if (Math.random() < 0.35 && this.lobCrownToSpire(toy)) return ms;
            }
            eatOrange(this, toy);
            return ms;
          }
        }
        const d = this.goal - this.x, run = this.act === 'run', dir = Math.sign(d) || 1;
        const guided = this.catchTarget || this.lureToy || inFormation(this);
        let v;
        if (this.catchTarget) v = 320 * this.k * clamp(Math.abs(d) / 48, 0.42, 1);
        else if (this.lureToy) v = (run ? 185 : 54) * this.k * clamp(Math.abs(d) / 75, 0.30, 1);
        else if (guided) v = (run ? 245 : 54) * this.k * clamp(Math.abs(d) / 60, 0.45, 1);
        else v = (run ? 255 : 54) * this.k * (lively() > 2 ? 1.25 : 1) * (run ? clamp(Math.abs(d) / 60, 0.45, 1) : 1);
        const n = v * dt;
        let o = null, oDist = Infinity;
        const pCur = this.here;
        if (!this.catchTarget && pCur) {
          for (let j = 0; j < pets.length; j++) {
            const cand = pets[j];
            if (cand === this || cand.removed || cand.mode === 'gone' || cand.mode === 'held'
                || cand.stackHost || cand.trip || cand.at !== this.at || cand.id !== this.id
                || Math.abs(cand.y - this.y) >= 3) continue;
            const ahead = (cand.x - this.x) * dir;
            if (ahead <= 0) continue;
            const sameWalk = cand.mode === 'walk' && Math.sign((cand.goal ?? cand.x) - cand.x) === dir;
            const touch = (cand.half + this.half) * (sameWalk ? 0.90 : 0.96) + n;
            if (ahead <= touch && ahead < oDist) { o = cand; oDist = ahead; }
          }
        }
        if (o && pCur) {
          const p = pCur;
          const wantsPast = (this.goal - o.x) * dir > o.half * 0.55;
          if (wantsPast && !this.stackRider && now >= (this.vaultCoolUntil || 0)) {
            let last = o;
            for (let stepC = 0; stepC < 2; stepC++) {
              let nextC = null, nextD = Infinity;
              for (let j = 0; j < pets.length; j++) {
                const c2 = pets[j];
                if (c2 === this || c2 === last || c2.removed || c2.mode === 'gone' || c2.mode === 'held'
                    || c2.stackHost || c2.trip || c2.at !== this.at || c2.id !== this.id
                    || Math.abs(c2.y - this.y) >= 3) continue;
                const d2 = (c2.x - last.x) * dir;
                if (d2 > 0 && d2 < (last.half + c2.half) * 1.05 + this.half * 1.9 && d2 < nextD) { nextC = c2; nextD = d2; }
              }
              if (!nextC) break;
              last = nextC;
            }
            const landX = last.x + dir * (last.half + this.half) * 1.1;
            const span = Math.abs(landX - this.x);
            const maxSpan = this.at === 'bar' ? Math.max(115, this.half * 6.5) : Math.max(230, this.half * 6.2);
            const canHeight = this.at === 'bar' || !last.stackRider?.stackRider;
            let landClear = inside(p, landX, -1);
            if (landClear) {
              for (let j = 0; j < pets.length; j++) {
                const m = pets[j];
                if (m === this || m.removed || m.mode === 'gone' || m.mode === 'held'
                    || m.stackHost || m.trip || m.at !== this.at || m.id !== this.id
                    || Math.abs(m.y - this.y) >= 3) continue;
                if (Math.abs(m.x - landX) < (m.half + this.half) * 0.85) { landClear = false; break; }
              }
            }
            if (canHeight && landClear && span <= maxSpan) {
              let h;
              if (this.at === 'bar') {
                h = clamp(Math.max(o.headH, last.headH) * 0.42 + 2, 12, 16);
              } else {
                let obsH = 0;
                for (let m = o; m; m = m.stackRider) obsH += (m.stackRider ? SEATS.sit[0] : CELL.bh) * m.k;
                if (last !== o) {
                  let obsH2 = 0;
                  for (let m = last; m; m = m.stackRider) obsH2 += (m.stackRider ? SEATS.sit[0] : CELL.bh) * m.k;
                  obsH = Math.max(obsH, obsH2);
                }
                h = clamp(18 + obsH * 0.9, 34, 165);
              }
              if (this.at === 'bar' || clear(space, this, { x: landX, y: p.y }, h, this.k)) {
                const savedChase = this.chaseToy, savedThen = this.then, savedPlanSpot = this.planSpot;
                const savedRun = this.act === 'run', finalGoal = this.goal;
                this.vaultCoolUntil = now + 0.32;
                const from = { x: this.x, y: this.y }, to = { x: landX, y: p.y };
                const dur = this.at === 'bar' ? clamp(0.25 + span / 340, 0.25, 0.44) : clamp(0.32 + span / 640, 0.32, 0.60);
                this.face = dir;
                this.trip = {
                  from, to, h, p, k: this.k, t: now + 0.04, dur,
                  vaultTarget: o, booped: false,
                  runAfter: Math.abs(finalGoal - landX) > 12 ? finalGoal : null,
                  runFast: savedRun, afterFn: savedThen,
                };
                Object.assign(this, { mode: 'hop', act: 'crouch', since: now, back: false, plan: [], goal: landX, chaseToy: savedChase, then: null, planSpot: savedPlanSpot });
                this.squash(0.90, 1.12);
                spawnFx('dust', this.x, this.y - 2, { dir: -dir });
                return ms;
              }
            }
          }
          // 不可跨栏或目标不在对方身后：实体停靠在同伴身前，绝不穿模重叠
          const stopX = clamp(o.x - dir * (o.half + this.half) * 0.98, p.l, p.r);
          if ((this.x - stopX) * dir > -this.half * 0.8) this.x = stopX;
          if (this.then) { const f = this.then; this.then = null; f(); return ms; }
          if (inFormation(this)) { this.play(['idle', 0.35]); return ms; }
          if (this.lureToy) { this.lureSettled = true; this.play(['idle', 0.5]); return ms; }
          if (this.chaseToy) { this.chaseToy = null; this.idle(0.5, 1.1); return ms; }
          this.meet = o;
          this.arrive();
          return ms;
        }
        if (Math.abs(d) <= n) {
          this.far += Math.abs(d); this.x = this.goal;
          if (this.then) { const f = this.then; this.then = null; f(); }
          else if (this.chaseToy) {
            // 橘子仍在空中时留在接球点。布局阻挡的静止目标不能让宠物原地空跑。
            if (this.chaseToy.vx || this.chaseToy.vy || this.chaseToy.receiver) return 32;
            this.chaseToy = null;
            this.idle(0.5, 1.2);
          }
          else { this.arrive(); }
        } else {
          this.x += dir * n; this.far += n;
          if (!this.lureToy) this.face = dir;
        }
        return ms; // 走路也同步高刷帧率（原版硬锁 33ms）
      }
      case 'hop': {
        if (!this.trip) { this.settle(); return ms; }
        if (now < this.trip.t) return ms;
        this.act = 'hop';
        const { from, to, h, stackTarget } = this.trip;
        if (stackTarget && this.fitsStack(stackTarget)) Object.assign(to, stackSeat(stackTarget, this));
        if (this.trip.backflip) this.tilt = (this.trip.backflip * t * 360) % 360;
        else if (playfulPhysics()) {
          const dy = to.y - from.y - 4 * h * (1 - 2 * t);
          this.tilt = this.face * clamp(Math.atan2(dy, Math.max(50, Math.abs(to.x - from.x))) * 12, -14, 14);
        }
        if (this.trip.vaultTarget && !this.trip.booped && t >= 0.46) {
          this.trip.booped = true;
          const vt = this.trip.vaultTarget;
          if (playfulPhysics() && !vt.removed && vt.at === this.trip.p.at && Math.abs(vt.y - this.trip.to.y) < 4) {
            const sleeping = vt.act === 'sleep';
            vt.squash(sleeping ? 1.05 : 1.11, sleeping ? 0.96 : 0.90);
            vt.next = 0;
          }
          if (on('creative') && now >= (this.nextVaultSayAt || 0) && Math.random() < 0.48) {
            this.nextVaultSayAt = now + 3.8;
            this.say(pickLine('vault', [L('借过～跳山羊！', 'Leapfrog, coming through!'), L('嘿咻！跨栏过去咯！', 'Hurdle hop!'), L('不挤你，我跳过去～', 'Hopping right over~')]), 1.3);
          }
        }
        Object.assign(this, arc(this.trip.from, this.trip.to, this.trip.h, t));
        this.k = this.trip.k + (this.trip.p.k - this.trip.k) * t;
        if (t >= 1) {
          this.tilt = 0;
          if (this.trip.stackTarget) {
            const host = this.trip.stackTarget;
            if (!this.attachToStack(host, this.trip.manual)) {
              // 底座中途被拎走、移除或已被占用时不可落到虚拟空中平台，直接自然下落
              const vx = ((this.trip.to.x - this.trip.from.x) / Math.max(0.1, this.trip.dur)) * 0.4;
              this.tumble(vx, -80);
            }
            return ms;
          }
          if (this.trip.wallTarget) {
            const { dir, goalY } = this.trip.wallTarget;
            this.trip = null;
            this.y = clamp(this.y - this.headH * 0.5, barBottom(space) + this.half + 12, floorY(space) - this.half - 12);
            this.climbWall(dir, goalY);
            return ms;
          }
          if (this.trip.wallSlideAfter) {
            const ws = this.trip.wallSlideAfter;
            this.trip = null;
            this.y = clamp(this.y - this.headH * 0.5, barBottom(space) + this.half + 12, floorY(space) - this.half - 12);
            if (ws.stopY > 0 && ws.stopY <= this.y + 16) {
              this.clingWall(ws.dir, false);
            } else {
              Object.assign(this, {
                mode: 'wallslide', act: 'crouch', at: 'wall', id: ws.dir < 0 ? 'L' : 'R',
                x: this.wallX(ws.dir), k: this.fullK, vx: 0, v: ws.v,
                wallDir: ws.dir, wallDecel: 0, wallStopY: ws.stopY, wallEnd: now + 2.8, wallCatch: ws.catch,
                face: ws.dir < 0 ? -1 : 1, since: now, back: false,
              });
            }
            return ms;
          }
          const landed = this.trip.p, runAfter = this.trip.runAfter, melt = this.trip.melt;
          const afterFn = this.trip.afterFn, runFast = this.trip.runFast ?? true, savedSpot = this.planSpot;
          this.trip = null;
          this.mode = 'rest';
          this.land(landed, landed ? clamp(this.x, landed.l, landed.r) : this.x);
          this.squash(1.16, 0.86);
          if (melt && on('creative')) this.melt();
          else if (this.chaseToy && toys.includes(this.chaseToy)) {
            this.arrive(['land']);
          } else if (runAfter != null && this.here && Math.abs(runAfter - this.x) > 14) {
            this.walk(clamp(runAfter, this.here.l, this.here.r), runFast, afterFn || null);
            if (savedSpot && afterFn) this.planSpot = savedSpot;
          } else if (afterFn) {
            afterFn();
          } else {
            this.arrive(['land']);
          }
        }
        return ms;
      }
      case 'warp': {
        if (t < 0.45) this.k = this.trip.k * (1 - ease(t / 0.45));
        else { this.x = this.trip.to.x; this.y = this.trip.to.y; this.k = this.trip.p.k * ease((t - 0.45) / 0.55); }
        if (t >= 1) {
          this.land(this.trip.p, this.trip.to.x);
          if (this.greetSize) {
            const g = this.greetSize; this.greetSize = 0;
            this.say(g >= 1.16 ? L('大块头新伙伴驾到！', 'Big chonky newcomer here!') : g <= 0.74 ? L('小小只新伙伴报到～', 'Tiny baby capy reporting in~') : L('新伙伴加入大家庭啦～', 'New buddy joined the crew~'), 2.0, 'happy');
          }
          this.arrive(['land']);
        }
        return ms;
      }
      case 'wallclimb': {
        if (this.wallGoalY > this.y + 18) { this.slideDownWall(this.wallDir, this.wallGoalY, false); return ms; }
        const dy = this.wallGoalY - this.y;
        const stepY = 64 * this.k * (lively() > 2 ? 1.25 : 1) * dt;
        this.x = this.wallX(this.wallDir);
        this.face = this.wallDir < 0 ? -1 : 1; // 始终头朝上爬
        // 侧壁爬行实体防穿模：上方遇到贴墙或同向爬墙同伴时越肩跳或实体停靠在下方
        let blocker = null, bDist = Infinity;
        for (let j = 0; j < pets.length; j++) {
          const o = pets[j];
          if (o === this || o.removed || (o.mode !== 'wallcling' && o.mode !== 'wallclimb') || o.wallDir !== this.wallDir || o.stackHost) continue;
          const upGap = this.y - o.y;
          if ((upGap > 0 || (upGap === 0 && o.i < this.i)) && upGap <= (o.half + this.half) * 0.98 + stepY && upGap < bDist) { blocker = o; bDist = upGap; }
        }
        if (blocker) {
          const leapY = blocker.y - (blocker.half + this.half) * 1.12;
          if (this.wallGoalY < blocker.y - blocker.half * 0.5 && leapY >= barBottom(space) + this.half + 14 && !blocker.stackRider && now >= (this.vaultCoolUntil || 0)) {
            this.vaultCoolUntil = now + 0.45;
            const dir = this.wallDir, edgeX = dir < 0 ? this.half : space.w - this.half;
            const from = { x: edgeX, y: this.y + this.headH * 0.5 };
            const to = { x: edgeX, y: leapY + this.headH * 0.5 };
            this.x = from.x; this.y = from.y;
            this.trip = { from, to, h: 28, p: { at: 'wall', id: dir < 0 ? 'L' : 'R', y: to.y, l: edgeX, r: edgeX, k: this.fullK }, k: this.k, t: now + 0.04, dur: 0.36, wallTarget: { dir, goalY: this.wallGoalY } };
            Object.assign(this, { mode: 'hop', act: 'crouch', since: now, back: false, plan: [] });
            blocker.squash(1.08, 0.92); blocker.next = 0;
            return ms;
          }
          this.y = clamp(blocker.y + (blocker.half + this.half) * 1.05, barBottom(space) + this.half + 10, floorY(space) - this.half - 10);
          this.clingWall(this.wallDir, false);
          return ms;
        }
        if (Math.abs(dy) <= stepY || dy >= 0) {
          this.y = this.wallGoalY;
          const bBot = barBottom(space);
          // 爬到最顶了且有顶栏（非固定屏边模式）：顺势翻上顶栏！
          if (pinZone() !== 'wall' && bBot > 0 && this.y <= bBot + this.half + 20) {
            const barSpots = this.places.filter(q => q.at === 'bar');
            if (barSpots.length) {
              const target = barSpots.slice().sort((a, b) => Math.abs(clamp(this.x, a.l, a.r) - this.x) - Math.abs(clamp(this.x, b.l, b.r) - this.x))[0];
              this.say(L('爬上来啦！', 'Made it up!'), 1.3);
              this.go(target, clamp(this.x, target.l, target.r), true);
              return ms;
            }
          }
          this.clingWall(this.wallDir, false);
          return ms;
        }
        this.y -= stepY;
        this.far += stepY;
        return ms;
      }
      case 'wallcling': {
        this.x = this.wallX(this.wallDir);
        if (this.kickAt && now >= this.kickAt) {
          this.kickAt = 0;
          if (pinZone() === 'free' && playfulPhysics() && !inFormation(this)) {
            this.x -= this.wallDir * (this.half + 6);
            this.y += this.headH * 0.5;
            this.tumble(-this.wallDir * rand(600, 920), -rand(465, 760));
            return ms;
          }
        }
        if (now >= this.until) { this.decide(); return ms; }
        const fps = ACTS[this.act][2];
        const baseWait = Math.min(fps ? 1000 / fps : 180, Math.max(16, (this.until - now) * 1000));
        return this.sx !== 1 || this.sy !== 1 ? Math.min(ms, baseWait) : baseWait;
      }
      case 'wallslide': {
        this.face = this.wallDir < 0 ? -1 : 1; // 始终头朝上，四脚抵墙顺重力滑落
        if (this.wallStopY > 0) {
          // 自主顺重力滑到目标高度：先轻加速，临近目标 80px 内柔和刹停
          const rem = this.wallStopY - this.y;
          if (rem <= 6) {
            this.y = this.wallStopY;
            this.wallStopY = 0;
            this.clingWall(this.wallDir, false);
            return ms;
          }
          const targetV = rem < 85 ? clamp(rem * 3.1, 42, 260) : 290;
          this.v = this.v < targetV ? Math.min(targetV, this.v + 240 * dt) : Math.max(targetV, this.v - 320 * dt);
        } else if (this.wallCatch) {
          this.v = Math.max(0, this.v - (this.wallDecel || 140) * dt);
        } else {
          this.v = clamp(this.v + 150 * dt, 140, 560);
        }
        const prevY = this.y;
        const nextY = prevY + this.v * dt;
        // 侧壁下滑实体碰撞：下方有同伴时越肩跳山羊翻越，无空间则实体刹停在上方
        let slideBlock = null, sbDist = Infinity;
        for (let j = 0; j < pets.length; j++) {
          const o = pets[j];
          if (o === this || o.removed || (o.mode !== 'wallcling' && o.mode !== 'wallclimb') || o.wallDir !== this.wallDir || o.stackHost) continue;
          const dnGap = o.y - prevY;
          if (dnGap > 0 && nextY + (this.half + o.half) * 0.96 >= o.y && dnGap < sbDist) { slideBlock = o; sbDist = dnGap; }
        }
        if (slideBlock) {
          const wantsPast = !this.wallStopY || this.wallStopY > slideBlock.y + slideBlock.half * 0.45;
          const leapY = this.wallSlot(this.wallDir, slideBlock.y + (slideBlock.half + this.half) * 1.15, 1.04);
          if (wantsPast && !slideBlock.stackRider && leapY > slideBlock.y + (slideBlock.half + this.half) * 0.95
              && leapY <= floorY(space) - this.half - 16 && now >= (this.vaultCoolUntil || 0)) {
            this.vaultCoolUntil = now + 0.42;
            const dir = this.wallDir, edgeX = dir < 0 ? this.half : space.w - this.half;
            const from = { x: edgeX, y: prevY + this.headH * 0.5 };
            const to = { x: edgeX, y: leapY + this.headH * 0.5 };
            this.x = from.x; this.y = from.y;
            this.trip = {
              from, to, h: 30,
              p: { at: 'wall', id: dir < 0 ? 'L' : 'R', y: to.y, l: edgeX, r: edgeX, k: this.fullK },
              k: this.k, t: now + 0.04, dur: 0.34,
              wallSlideAfter: { dir, stopY: this.wallStopY, catch: this.wallCatch, v: Math.max(120, this.v * 0.75) },
            };
            Object.assign(this, { mode: 'hop', act: 'crouch', since: now, back: false, plan: [] });
            slideBlock.squash(1.10, 0.91); slideBlock.next = 0;
            if (on('creative') && now >= (this.nextVaultSayAt || 0)) {
              this.nextVaultSayAt = now + 3.5;
              this.say(L('借过～墙上跳山羊！', 'Wall leapfrog, coming through!'), 1.3);
            }
            return ms;
          }
          this.y = clamp(slideBlock.y - (slideBlock.half + this.half) * 1.06, barBottom(space) + this.half + 12, floorY(space) - this.half - 12);
          slideBlock.squash(1.08, 0.93); slideBlock.next = 0;
          this.wallStopY = 0;
          this.clingWall(this.wallDir, false);
          return ms;
        }
        this.y = nextY;
        this.x = this.wallX(this.wallDir);
        if (this.v > 80 && Math.random() < 7 * dt) spawnFx(playfulPhysics() ? 'spark' : 'dust', this.wallDir < 0 ? 8 : space.w - 8, this.y, { dir: -this.wallDir });
        const floor = floorY(space);
        if (this.y >= floor - this.half * 0.5) {
          this.wallStopY = 0;
          if (pinZone() === 'wall' && !this.userMoved) {
            this.y = floor - this.half - 14;
            this.clingWall(this.wallDir, false);
            return ms;
          }
          const edge = this.wallDir < 0 ? this.half : space.w - this.half;
          const fl = this.places.find(q => q.at === 'floor' && inside(q, edge, 8));
          if (fl) {
            this.land(fl, edge);
            this.squash(1.14, 0.86);
            spawnFx('dust', this.x, floor - 4, { dir: -this.wallDir });
            this.play(['land'], ['idle', 1.2]);
            return ms;
          }
          this.x = edge;
          this.y = floor; this.mode = 'fall'; this.at = null; this.v = 160; this.vx = -this.wallDir * 100;
          return this.drop(dt);
        }
        if ((this.wallCatch && !this.wallStopY && this.v <= 38) || now >= this.wallEnd) {
          this.wallStopY = 0;
          if (this.wallCatch) {
            // 中轻速长距离滑行后靠爪子摩擦刹停并重新抓稳抱住！
            const hadPinChange = this.userMoved && pinZone() !== 'free' && pinZone() !== 'wall';
            this.clingWall(this.wallDir, false);
            if (!hadPinChange) this.say(any([L('刹住了', 'Stopped!'), L('稳住了…', 'Safe...')]), 1.4);
            return ms;
          }
          this.x = this.wallDir < 0 ? this.half : space.w - this.half;
          this.mode = 'fall';
          this.at = null;
          this.act = 'held';
          this.vx = -this.wallDir * 150;
          this.v = 160;
          this.squash(0.94, 1.06);
        }
        return ms;
      }
      case 'slide': {
        this.tilt = playfulPhysics() ? -Math.sign(this.vx) * 9 : 0;
        const p = this.places.find(q => q.at === this.at && Math.abs(q.y - this.y) < 4 && inside(q, this.x, 8));
        if (!p) {
          // Dock 收起或布局改变时从当前位置继续下落，不能直接落到远处的最近平台。
          Object.assign(this, { mode: 'fall', act: 'held', at: null, id: undefined, v: 0 });
          return this.drop(dt);
        }
        this.x += this.vx * dt;
        this.vx *= Math.exp(-4.8 * dt);
        if (this.at === 'dock' && Math.abs(this.vx) > 85) {
          pokeDockAt(this.scr, this.x, clamp(this.vx * 0.025, -14, 14), 8);
        }
        if (this.x < this.half || this.x > space.w - this.half) {
          const edge = this.x < this.half ? 'left' : 'right';
          const nb = Math.abs(this.vx) > 150 ? findNeighborScreen(this.scr, edge, this.x, this.y) : null;
          if (nb) {
            this.scr = nb.scr;
            this.x = edge === 'left' ? nb.space.w - this.half - 12 : this.half + 12;
            this.y = clamp(nb.y, barBottom(nb.space) + this.headH + 8, floorY(nb.space));
            this.places = spots(nb.space, this.fullK);
            this.mode = 'fall'; this.at = null; this.id = undefined; this.v = -110;
            this.say(L('滑去隔壁屏幕啦～', 'Sliding to the other screen~'), 1.5, 'happy');
            return ms;
          }
          this.x = clamp(this.x, this.half, space.w - this.half);
          this.vx *= -0.5;
          spawnFx('wall', this.x <= this.half + 2 ? 8 : space.w - 8, this.y - this.headH * 0.4, { dir: this.x <= this.half + 2 ? 1 : -1, scr: this.scr });
        }
        this.x = clamp(this.x, p.l, p.r);
        if (Math.abs(this.vx) > 160 && Math.random() < 12 * dt) spawnFx(playfulPhysics() ? 'spark' : 'dust', this.x - Math.sign(this.vx) * this.half * 0.6, this.y - 4, { dir: -Math.sign(this.vx) });
        this.checkPetHits();
        // 低中速滑行实体碰撞：肉垫多米诺挤挤乐（不穿模、逐个传递滑行动量）
        if (!this.towerFall && Math.abs(this.vx) >= 60 && Math.abs(this.vx) < phys().bowlingMin) {
          const sDir = Math.sign(this.vx);
          for (let j = 0; j < pets.length; j++) {
            const o = pets[j];
            if (o === this || o.removed || (o.inOnsen && onsenActive) || o.mode !== 'rest' || o.grab || o.stackHost || o.stackRider || inFormation(o)) continue;
            if (o.at !== this.at || o.id !== this.id || Math.abs(o.y - this.y) >= 4) continue;
            const ahead = (o.x - this.x) * sDir;
            if (ahead > 0 && ahead < (this.half + o.half) * 0.95) {
              const transfer = clamp(Math.abs(this.vx) * 0.76, 145, phys().bowlingMin * 0.85);
              this.x = clamp(o.x - sDir * (this.half + o.half) * 0.97, p.l, p.r);
              this.vx *= 0.16;
              Object.assign(o, { mode: 'slide', act: 'crouch', vx: sDir * transfer, v: 0, since: now, back: false, then: null, chaseToy: null, next: 0 });
              this.squash(0.89, 1.12);
              o.squash(0.89, 1.12);
              spawnFx('dust', (this.x + o.x) * 0.5, this.y - 4, { dir: sDir });
              if (on('creative')) {
                o.say(pickLine('domino', [L('别挤啦～多米诺豚！', 'Hey~ capy domino!'), L('噗！一个推一个～', 'Boop! Chain nudge~'), L('肉垫碰碰车！', 'Chubby bumper cars!')]), 1.3);
              }
              break;
            }
          }
        }
        if (Math.abs(this.vx) < 48) {
          if (this.towerFall && this.stackRider) {
            if (fitsTowerAt(this.tower(), p.y, p.at)) {
              this.finishTowerLand(p, this.maxImpactV);
              return ms;
            }
            for (const m of this.tower()) m.lastHitBy = now;
            this.towerFall = false;
            this.scatterRiders(this.vx);
          }
          const hard = this.maxImpactV > phys().hardV;
          this.land(p, this.x);
          if (hard) {
            spawnFx('dizzy', this.x, this.y - this.headH - 12);
            this.say(any([L('眼冒金星…', 'Seeing stars...'), L('还好肉厚', "Good thing I'm chubby")]), 1.8);
            this.play(['land'], ['shake'], ['idle', 1.4]);
          } else {
            this.play(['land'], ['idle', 1.2]);
          }
        }
        return ms;
      }
      case 'ledge': {
        const ledge = this.ledge;
        if (!ledge || !this.places.includes(ledge.spot)) { this.tumble(); return ms; }
        if (now < ledge.until) return Math.min(60, (ledge.until - now) * 1000);
        const { side, spot } = ledge;
        this.ledge = null;
        this.go(spot, clamp(side < 0 ? spot.l + this.half * 0.6 : spot.r - this.half * 0.6, spot.l, spot.r), true);
        return ms;
      }
      case 'coyote': {
        if (now < this.coyoteUntil) return Math.min(ms, Math.max(8, (this.coyoteUntil - now) * 1000));
        const cvx = this.coyoteVx || 0;
        if (this.stackRider) this.dropTower(cvx, 40);
        else this.tumble(cvx, 40);
        return ms;
      }
      case 'chimney': {
        const ch = this.chimney;
        if (!ch) { this.enterCoyote(0); return ms; }
        const stepY = 58 * this.k * dt;
        this.x = ch.cx;
        this.y -= stepY;
        this.far += stepY;
        this.tilt = playfulPhysics() ? Math.sin(now * 14) * 7 : 0;
        if (this.y <= ch.topY + this.headH * 0.45) {
          const spot = ch.winSpot;
          this.chimney = null;
          this.tilt = 0;
          this.say(L('特工登顶成功！', 'Spy reached the roof!'), 1.4, 'happy');
          this.go(spot, clamp(ch.cx, spot.l, spot.r), true);
          return ms;
        }
        return ms;
      }
      case 'fall': return this.drop(dt);
      case 'held': return ms;
      case 'gone': return 1000;
    }

    // 主程序只在鼠标移动时发 near。转身中途或冷却期间的最后一次移动也要在待机后生效。
    if (this.barGaze && this.mouse && !this.then && (this.act === 'idle' || this.act === 'sit')
        && (this.mouse.x - this.x) * this.face < -56 && now - this.lastBarTurn >= 0.35) {
      this.lastBarTurn = now;
      if (this.act === 'idle') this.turn(['idle', 3.5]);
      else this.face = -this.face;
    }

    // 午睡微气泡
    if (this.act === 'sleep' && on('creative') && now >= this.nextZzz && !space.saver && !space.idle) {
      this.nextZzz = now + (this.pairedNap ? 3.7 : rand(3.2, 4.8));
      spawnFx('zzz', this.x + this.face * this.half * 0.5, this.y - this.headH * 0.85);
    }
    if (this.chimeAmp > 0) {
      this.chimeAmp *= Math.exp(-1.6 * dt);
      if (this.chimeAmp < 0.15) this.chimeAmp = 0;
    }
    if (now >= this.until) { if (this.plan.length) this.pop(); else this.decide(); return ms; }
    const fps = ACTS[this.act][2];
    let baseWait = Math.min(fps ? 1000 / fps : 200, Math.max(16, (this.until - now) * 1000));
    if (this.grab?.rubbing) baseWait = Math.min(baseWait, 32);
    else if (this.stackRider && !this.stackHost && (this.collapseAt > 0 || now < windGustUntil || this.chimeAmp > 0.15 || ((now < (this.swayUntil || 0) || Math.abs(this.swaySmooth || 0) > 0.05) && playfulPhysics()))) baseWait = Math.min(baseWait, Math.max(motionMs(), 16));
    else if (this.extraOranges && now < this.crownSettleAt) baseWait = Math.min(baseWait, 50);
    return this.sx !== 1 || this.sy !== 1 ? Math.min(ms, baseWait) : baseWait;
  }

  /** 松手/抛掷后的完整物理模拟：上方开放天空、顶栏单向承接/超速击穿、侧壁反弹/贴墙滑落、窗顶分级、底部弹跳滑行 */
  drop(dt) {
    const ms = motionMs(), P = phys();
    const wasY = this.y, floor = floorY(space), bBot = barBottom(space);
    // 顶栏跳水时在空中顺滑长回原体型
    const full = this.fullK;
    if (this.k < full) this.k = Math.min(full, this.k + (full - this.k) * Math.min(1, 9 * dt) + 0.02);

    // 屏幕上方外侧使用更紧凑的回拉重力（约 3.4x），既保持出/回屏速度守恒，又把滞空时间控制在 0.25–0.7s
    const gEff = this.y < 0 ? P.g * 3.4 : P.g;
    this.v += gEff * dt;
    if (playfulPhysics()) {
      this.tilt = this.spinV ? (this.tilt + this.spinV * dt) % 360 : clamp(this.vx / 110 + this.face * this.v / 240, -14, 14);
      if ((this.spinV || Math.hypot(this.vx, this.v) > 1450) && now >= this.nextWind) {
        spawnFx('wind', this.x, this.y - this.headH * 0.5, { vx: this.vx, vy: this.v });
        this.nextWind = now + 0.105;
      }
    }
    this.x += this.vx * dt;
    this.y += this.v * dt;

    // 1. 左右屏幕壁：先检测多屏抛越，再按速度分级互动
    if (this.x < this.half || this.x > space.w - this.half) {
      const dir = this.x < this.half ? -1 : 1; // -1 撞左墙，1 撞右墙
      const hitVx = Math.abs(this.vx);
      const edge = dir < 0 ? 'left' : 'right';
      const nb = pinZone() === 'free' && hitVx > 180 ? findNeighborScreen(this.scr, edge, this.x, this.y) : null;
      if (nb) {
        const sub = this.stackRider ? this.tower() : [this];
        for (const m of sub) m.scr = nb.scr;
        this.x = dir < 0 ? nb.space.w - this.half - 12 : this.half + 12;
        this.y = clamp(nb.y, barBottom(nb.space) + this.headH + 8, floorY(nb.space));
        this.places = spots(nb.space, this.fullK);
        this.say(L('飞去隔壁屏幕串门咯～', 'Flying over to the other screen~'), 1.6, 'happy');
        return ms;
      }
      this.x = clamp(this.x, this.half, space.w - this.half);
      if (playfulPhysics() && hitVx >= P.wallCling) this.popHeadOrange(-this.vx);
      const visible = this.y > bBot + 24 && this.y < floor - 14;
      // 只有撞墙时仍高速陡峭朝上飞才跳过抱壁继续冲天；常规向左右抛掷一律走三档侧壁互动
      const steepSky = this.v < -1150 && -this.v > hitVx * 0.95;
      if (this.towerFall && this.stackRider) {
        if (visible && P.wallCling > 0 && !this.barBroken && !steepSky && hitVx < P.wallCling * 0.85) {
          const prevX = this.x;
          this.x = dir < 0 ? 4 : space.w - 4;
          if (this.landTower(this.tower(), this.y)) { this.towerFall = false; return ms; }
          this.x = prevX;
        }
        if (hitVx >= P.wallCling * 0.85) {
          for (const m of this.tower()) m.lastHitBy = now;
          this.towerFall = false;
          this.scatterRiders(-this.vx * 0.55);
        }
      }
      if (visible && P.wallCling > 0 && !this.barBroken && !steepSky && !this.stackRider) {
        if (hitVx < P.wallCling) {
          this.spinV = this.tilt = 0;
          // 轻扔：直接抱住/踩稳侧屏壁！
          this.y = this.y - this.headH * 0.5;
          this.clingWall(dir);
          return ms;
        }
        if (hitVx < P.wallBounce) {
          this.spinV = this.tilt = 0;
          // 中速：四脚抵墙长距离慢慢下滑（中轻速靠爪子摩擦逐渐刹停抓稳，中重速一路长滑向底部）
          const ratio = clamp((hitVx - P.wallCling) / Math.max(1, P.wallBounce - P.wallCling), 0, 1);
          const canCatch = ratio < 0.58;
          const slideV = 270 + ratio * 230 + clamp(this.v * 0.15, 0, 120);
          const decel = canCatch ? (155 - ratio * 45) : -85;
          Object.assign(this, {
            mode: 'wallslide', act: 'crouch', x: this.wallX(dir),
            y: clamp(this.y - this.headH * 0.5, bBot + this.half + 10, floor - this.half - 10),
            vx: 0, v: slideV, wallDir: dir, wallDecel: decel, wallStopY: 0,
            wallEnd: now + (canCatch ? 2.8 : (1.55 + ratio * 0.65)),
            wallCatch: canCatch, face: dir < 0 ? -1 : 1,
          });
          this.squash(1.12, 0.88);
          spawnFx('wall', dir < 0 ? 10 : space.w - 10, this.y, { dir: -dir });
          this.say(any([L('手滑了…', 'Slipping...'), L('慢点滑…', 'Slow slide...'), L('爪子冒烟了', 'Warm paws...')]), 1.4);
          return ms;
        }
      }
      // 大力猛砸侧壁或陡峭向左上/右上冲天：高弹性撞墙反弹
      this.vx = -this.vx * P.wallR;
      if (hitVx > 550 && this.y > 0 && P.sq > 0) {
        this.squash(0.82, 1.16);
        spawnFx('wall', dir < 0 ? 10 : space.w - 10, clamp(this.y - this.headH * 0.45, 16, floor - 16), { dir: -dir });
      }
    }
    if (Math.abs(this.vx) > 60) this.face = this.vx < 0 ? -1 : 1;

    // 2. 开放天空 + 顶栏单向平台：向上飞（v <= 0）畅通穿过顶栏与屏幕上沿、无撞击阻拦；
    // 仅从上方下落（v > 0）经过顶栏底沿时：速度适中稳稳落进顶栏空位，下坠过猛则砸穿顶栏继续坠落到底部
    if (this.v > 0 && bBot > 0 && !this.barBroken && wasY <= bBot + 8 && this.y >= bBot) {
      let targetBar, distance = Infinity;
      for (const q of this.places) if (q.at === 'bar') {
        const d = Math.abs(clamp(this.x, q.l, q.r) - this.x);
        if (d < distance) { distance = d; targetBar = q; }
      }
      if (targetBar) {
        if (this.v >= P.barBreak) {
          this.barBroken = true;
          this.maxImpactV = Math.max(this.maxImpactV, this.v);
          this.squash(0.82, 1.22);
          if (P.freeze > 0) this.freezeUntil = now + P.freeze;
          spawnFx('break', this.x, bBot + 6);
          this.say(any([L('哎呀穿了…', 'Broke right through...'), L('顶栏碎啦', 'Oops, broke it'), L('太猛了啦', 'Too fast!')]), 1.5);
          return ms;
        }
        if (this.towerFall && this.stackRider) {
          if (!space?.bar?.low && this.v < P.barBreak * 0.78 && this.landTower(this.tower(), targetBar.y)) {
            this.towerFall = false;
            this.chimeAmp = 5.5;
            return ms;
          }
          for (const m of this.tower()) m.lastHitBy = now;
          this.towerFall = false;
          this.scatterRiders(this.vx * 0.4);
        }
        this.y = bBot;
        this.spinV = this.tilt = 0;
        this.squash(1.12, 0.88);
        const hadPinChange = this.userMoved && pinZone() !== 'free' && pinZone() !== 'bar';
        if (!hadPinChange) this.say(any([L('稳稳停住', 'Soft landing'), L('刚好落稳', 'Just right')]), 1.2);
        this.go(targetBar, clamp(this.x, targetBar.l, targetBar.r), true);
        return ms;
      }
    }

    // 3. 正上方落下优先接人，侧面飞来的仍走保龄球碰撞；单豚慢速落入双窗/屏边窄缝触发烟囱爬
    if (this.v > 0 && pets.length >= 2 && needsCatch(this) && on('creative') && this.catchImpact(wasY, P)) return ms;
    this.checkPetHits();
    if (this.v > 0 && this.v < 960 && !this.stackRider && !this.barBroken && on('creative') && space.windows?.length) {
      const ch = findChimney(this.x, this.y, this.fullK);
      if (ch && this.y > ch.topY + 48 && this.y < floor - 48 && this.startChimney(ch)) return ms;
    }

    // 4. 经过普通窗口顶部：慢落停稳，高速击穿继续坠落
    if (this.v > 0) {
      let winSpot, corner;
      const canGrab = !this.barBroken && this.v < P.winBreak * 0.72 && on('creative') && (on('onwin') || pinZone() === 'win');
      for (const q of this.places) {
        if (q.at !== 'win' || this.winBroken.has(q.id)) continue;
        if (inside(q, this.x)) {
          if (q.y >= wasY - 8 && q.y <= this.y && (!winSpot || q.y < winSpot.y)) winSpot = q;
        } else if (canGrab && wasY <= q.y + 22 && this.y >= q.y - 6 && (!corner || q.y < corner.y)
            && (Math.abs(this.x - q.l) <= this.half * 0.85 || Math.abs(this.x - q.r) <= this.half * 0.85)) corner = q;
      }
      if (winSpot) {
        if (this.v >= P.winBreak) {
          this.winBroken.add(winSpot.id);
          this.v *= 0.86;
          if (P.freeze > 0) this.freezeUntil = now + P.freeze * 0.7;
          this.squash(0.86, 1.16);
          spawnFx('break', this.x, winSpot.y + 4);
        } else {
          this.y = winSpot.y;
          this.spinV = this.tilt = 0;
          this.maxImpactV = Math.max(this.maxImpactV, this.v);
          if (this.towerFall && this.stackRider) {
            const sub = this.tower(), impact = this.v;
            if (impact > P.towerBreakV || !fitsTowerAt(sub, winSpot.y, winSpot.at)) {
              this.towerFall = false;
              towerTop(this).popHeadOrange(this.vx);
              for (const m of sub) m.lastHitBy = now;
              this.scatterRiders(this.vx * 0.55);
            } else if (P.maxBounce > 0 && impact > P.bounceMin && this.bounces < 1) {
              this.v = -impact * P.floorR * 0.72; this.vx *= 0.78; this.bounces++;
              for (const m of sub) m.squash(1.15, 0.86);
              spawnFx('slam', this.x, winSpot.y, { hard: false });
              return ms;
            } else {
              this.finishTowerLand(winSpot, impact);
              return ms;
            }
          }
          if (P.maxBounce > 0 && this.v > P.bounceMin && this.bounces < 1) {
            this.v = -this.v * P.floorR; this.vx *= 0.78; this.bounces++;
            this.squash(1.18, 0.84);
            spawnFx('slam', this.x, winSpot.y, { hard: false });
          } else {
            const wasHard = this.maxImpactV > P.hardV;
            this.missedCatch(winSpot);
            this.land(winSpot, this.x);
            this.squash(1.14, 0.86);
            this.play(['land'], ...(wasHard ? [['shake']] : []), ['idle', 1.4]);
          }
          return ms;
        }
      } else if (corner) {
        const nearLeft = this.x < corner.l;
        this.mode = 'ledge'; this.act = 'cling'; this.since = now;
        this.ledge = { id: corner.id, side: nearLeft ? -1 : 1, spot: corner, until: now + 0.26 };
        this.face = nearLeft ? 1 : -1;
        this.x = nearLeft ? corner.l - this.half * 0.25 : corner.r + this.half * 0.25;
        this.y = corner.y + this.headH * 0.38;
        this.vx = this.v = this.spinV = this.tilt = 0;
        spawnFx('sweat', this.x, this.y - this.headH, { dir: this.face });
        this.say(L('扒住窗沿啦！', 'Caught the ledge!'), 1.3);
        return ms;
      }
    }

    // 5. 底部 Dock 或屏幕底边：弹性回弹 + 水平滑行刹车（若正巧坠入营业中的温泉水面，直接深水炸弹入桶！）
    if (onsenActive && onsenPool && !onsenGrab && !this.stackRider && sameScr(this, onsenPool) && this.v > 0) {
      const waterY = onsenPool.y - onsenPool.waterH;
      if (wasY <= waterY + 14 && this.y >= waterY && this.x >= onsenPool.innerL && this.x <= onsenPool.innerR) {
        const mates = pets.filter(o => o !== this && o.inOnsen && !o.removed && sameScr(o, onsenPool));
        for (const m of mates) { m.squash(1.08, 0.92, true); m.next = 0; }
        enterOnsenBath(this, this.x, L('扑通！深水炸弹入汤 ♨', 'Cannonball into the hot spring ♨'));
        return ms;
      }
    }
    const dockSpot = this.v > 0 && this.places.find(p => p.at === 'dock' && p.y >= wasY - 8 && p.y <= this.y && inside(p, this.x));
    const groundY = dockSpot ? dockSpot.y : floor;
    if (this.v > 0 && this.y >= groundY) {
      const impact = this.v;
      this.spinV = this.tilt = 0;
      if (playfulPhysics() && (impact > P.hardV || (Math.abs(this.vx) > P.slideMin && this.extraOranges))) this.popHeadOrange(this.vx);
      this.maxImpactV = Math.max(this.maxImpactV, impact);
      this.y = groundY;
      const groundSpot = dockSpot ?? this.places.find(p => p.at === 'floor' && inside(p, this.x, 8));
      if (this.towerFall && this.stackRider) {
        const sub = this.tower();
        if (!groundSpot || impact > P.towerBreakV || !fitsTowerAt(sub, groundSpot.y, groundSpot.at)) {
          this.towerFall = false;
          towerTop(this).popHeadOrange(this.vx);
          for (const m of sub) m.lastHitBy = now;
          this.scatterRiders(this.vx * 0.55);
        } else if (P.maxBounce > 0 && impact > P.bounceMin && this.bounces < 1) {
          this.v = -impact * P.floorR * 0.72;
          this.vx *= 0.78;
          this.bounces++;
          for (const m of sub) m.squash(1.15, 0.86);
          spawnFx('slam', this.x, groundY, { hard: false });
          return ms;
        } else if (Math.abs(this.vx) > P.slideMin && Math.abs(this.vx) <= P.slideMin * 2.1) {
          Object.assign(this, { mode: 'slide', act: 'crouch', v: 0, at: groundSpot.at, id: groundSpot.id, since: now, back: false });
          for (const m of sub) m.squash(1.12, 0.88);
          return ms;
        } else {
          this.finishTowerLand(groundSpot, impact);
          return ms;
        }
      }
      if (!groundSpot) {
        const next = this.nearest(true);
        if (next) this.go(next, this.x);
        else if (pinZone() === 'wall' && !this.userMoved) this.send('wall', true);
        else { this.userMoved = false; this.mode = 'gone'; }
        return ms;
      }
      const hard = impact > P.hardV;
      if (P.maxBounce > 0 && impact > P.bounceMin && this.bounces < P.maxBounce) {
        const restit = this.bounces === 0 ? P.floorR : P.floorR * 0.65;
        this.v = -impact * restit;
        this.vx *= 0.76;
        this.bounces++;
        this.squash(clamp(1.12 + impact / 5200, 1.12, 1.28), clamp(0.88 - impact / 6400, 0.74, 0.88));
        spawnFx('slam', this.x, groundY, { hard });
        if (hard && this.bounces === 1) this.say(any([L('嘭！', 'Thud!'), L('咚！', 'Bump!')]), 1.2);
        return ms;
      }
      this.missedCatch(groundSpot);
      // 垂直弹跳结束：如果有剩余横速，切入底部滑行刹车
      if (Math.abs(this.vx) > P.slideMin) {
        Object.assign(this, { mode: 'slide', act: 'crouch', v: 0, at: groundSpot.at, id: groundSpot.id, since: now, back: false });
        this.squash(1.14, 0.86);
        return ms;
      }
      const wasHard = this.maxImpactV > P.hardV;
      this.land(groundSpot, this.x);
      this.squash(1.14, 0.86);
      if (wasHard) {
        if (P.sq > 0) spawnFx('dizzy', this.x, this.y - this.headH - 12);
        this.say(any([L('眼冒金星…', 'Seeing stars...'), L('转圈圈了…', 'So dizzy...'), L('还好肉厚', "Good thing I'm chubby")]), 1.6);
        this.play(['land'], ['shake'], ['idle', 1.4]);
      } else {
        this.play(['land'], ['idle', 1.4]);
      }
    }
    return ms;
  }

  // ----- 绘制 -----
  get barGaze() {
    return this.at === 'bar' && this.mode === 'rest'
      && (this.act === 'idle' || this.act === 'sit' || this.act === 'turn')
      && !space?.full && !space?.saver && !space?.idle;
  }
  cell() {
    if (this.act === 'look') return ACTS.look[0] + 4;
    if (this.lureToy?.grab && this.mode === 'rest' && this.act === 'idle') return ACTS.look[0] + 1;
    if (this.act === 'hop') return 109 + Math.min(2, Math.floor(clamp(this.trip ? (now - this.trip.t) / this.trip.dur : 0.5, 0, 1) * 3));
    const [from, n, fps, once] = ACTS[this.act];
    if (this.mode === 'walk' || this.mode === 'wallclimb') return from + (Math.floor((this.far / this.k / STRIDE[this.act]) * n) % n);
    if (this.act === 'idle' && this.mode === 'rest' && !this.stackRider && this.mouse && (this.at !== 'bar' || this.barGaze)) {
      const dx = (this.mouse.x - this.x) * this.face, dy = this.mouse.y - (this.y - CELL.bh * this.k * 0.6);
      if (this.at === 'bar') {
        // 顶栏全屏视角跟随：按屏幕夹角在平视/低头与大侧脸/微侧脸间平滑切换，始终避开正脸列 (+2)
        const adx = Math.max(0, dx);
        const row = dy < -30 ? 0 : (dy < 45 || dy < adx * 0.28 ? 3 : 6);
        const col = adx > 220 ? 0 : 1;
        return ACTS.look[0] + row + col;
      }
      // 仅使用侧脸两列（跳过正脸列 +2），保持左右侧脸观感
      return ACTS.look[0] + (dy < -this.half * 0.8 ? 0 : dy > this.half * 0.7 ? 6 : 3) + (dx > this.half * 1.2 ? 0 : 1);
    }
    const i = Math.floor((now - this.since) * fps), j = once ? Math.min(i, n - 1) : i % n;
    return from + (this.back ? n - 1 - j : j);
  }
  angle() {
    if (this.onWall) return this.wallDir < 0 ? 90 : 270;
    const deg = playfulPhysics() ? this.tilt : 0;
    if (this.mode === 'held') return Math.abs(deg) < 1.8 ? 0 : Math.round(deg / 3) * 3;
    return (Math.round(deg / 2) * 2 % 360 + 360) % 360;
  }
  draw() {
    if (pinZone() === 'free' && (this === picked || this === pets[0]) && menuZone !== (petZone(picked) ?? petZone(pets[0]))) refreshMenu();
    if (this.mode === 'gone' || this.k < 0.02 || (!this.onWall && this.y < -14)) {
      if (this.shown !== 'no') setLayer(this.name, { w: 0, h: 0, near: 0 });
      this.mouse = null; this.hoverStart = 0; this.lastBarTurn = 0;
      this.shown = 'no'; this.lastNear = 0; return;
    }
    const wantNear = this.barGaze ? 4000 : 110;
    if (this.lastNear === 4000 && wantNear !== 4000) {
      this.mouse = null; this.hoverStart = 0; this.lastBarTurn = 0;
    }
    // 宿主 gfx.rs 按目标矩形宽高比反推正方形贴图中的网格行高，sw/sh 必须恒等于 CELL.w/CELL.h，避免跨行裁切串帧
    const rawQ = Math.abs(this.sx - this.sy) < 0.02 ? this.sx : 1 + (this.sx - 1) * 0.45;
    const q = Math.round(clamp(rawQ, 0.88, 1.15) * 33) / 33;
    const sw = CELL.w * this.k * q, sh = CELL.h * this.k * q;
    const root = this.stackRoot(), hangRoot = isBarHangRoot(root), isHangRider = this.mode === 'stack' && hangRoot;
    const bare = !this.hasOrange || isHangRider || (this.stackRider != null && !hangRoot);
    const count = bare ? 0 : this.extraOranges;
    const hatKind = !isHangRider && (!this.stackRider || hangRoot) && now >= this.paperHatUntil
      ? petHat(this.i)
      : 'none';
    const n = this.cell(), qDeg = this.angle();
    const preview = this.stackPreview && on('creative') && fxMode() !== 'off';
    const inGlove = (this.mode === 'held' && !!this.grab) || !!this.grab?.rubbing;
    const gs = inGlove ? Math.round(clamp(58 * clamp(this.k * 1.15, 0.72, 1.12), 42, 66)) : 0;
    const gCell = inGlove && (this.grab?.rubbing || (now - (this.grab?.heldSince || this.grab?.start || now) < 0.075)) ? 0 : 1;
    const gRot = inGlove ? ((Math.round(clamp((this.grab?.rubbing ? Math.sin(now * 11) * 10 : this.tilt * 0.45), -14, 14) / 2) * 2 % 360) + 360) % 360 : 0;
    // 皇冠静止后不用时间作为缓存键。运动时按画布精度量化到 0.1 像素。
    let wobble = 0;
    if (count && playfulPhysics()) {
      const moving = this.mode === 'walk' || this.mode === 'hop' || this.mode === 'slide';
      const gain = moving ? 1 : clamp((this.crownSettleAt - now) / 0.3, 0, 1);
      if (gain) wobble = Math.round(15 * gain * Math.sin(now * 2.4 + this.i)) / 10;
    }
    const hatH = hatKind !== 'none' ? 16 * this.k : 0;
    const crownH = count * 20 * this.k + hatH;
    let lw, lh, ox, oy, vx, vy, gx = 0, gy = 0;
    if (this.onWall) {
      // 左墙 +90° / 右墙 270°：四只脚严丝合缝贴在左右屏幕边沿或前一层脑门上
      const box = Math.ceil(Math.max(sw, sh) + 2 + crownH * 2);
      lw = box; lh = box;
      ox = (lw - sw) / 2; oy = (lh - sh) / 2;
      const footOff = (CELL.foot - CELL.h / 2) * this.k * q;
      vx = this.x - this.wallDir * footOff - lw / 2;
      vy = this.y - lh / 2;
    } else {
      const pad = qDeg ? Math.ceil(Math.max(0, Math.hypot(sw, sh) / 2 - Math.min(sw, sh) / 2) + crownH) : 0;
      const previewBottom = preview && hangRoot ? 26 : 0;
      lw = Math.ceil(Math.max(CELL.w * this.k, sw, preview ? 48 : 0)) + pad * 2;
      lh = Math.ceil(Math.max(CELL.h * this.k, sh) + crownH + (preview ? 10 : 0) + previewBottom) + pad * 2;
      ox = (lw - sw) / 2; oy = lh - sh - pad - previewBottom;
      const footRatio = CELL.foot / CELL.h;
      vx = this.x - lw / 2;
      vy = this.y - (oy + sh * footRatio);
    }
    if (inGlove) {
      // 白手套捏点 1:1 锁死在真实鼠标坐标 (curX, curY)，通过并集画布盒保证绝不裁切且脚底世界锚点零漂移
      const px = this.grab.curX, py = this.grab.curY;
      const petL = vx, petT = vy, petR = vx + lw, petB = vy + lh;
      const gL = px - gs * 0.45 - 2, gT = py - gs * 0.84 - 2;
      const gR = px + gs * 0.55 + 2, gB = py + gs * 0.16 + 2;
      vx = Math.min(petL, gL);
      vy = Math.min(petT, gT);
      lw = Math.ceil(Math.max(petR, gR) - vx);
      lh = Math.ceil(Math.max(petB, gB) - vy);
      ox += petL - vx;
      oy += petT - vy;
      gx = Math.round(px - vx - gs * 0.45);
      gy = Math.round(py - vy - gs * 0.84);
    }
    const gloveSig = inGlove ? `${gCell}:${gRot}:${gx}:${gy}:${lw}:${lh}` : '';
    // 静止和纯平移直接比较数值，只有外观变化才拼 sprite 签名。
    const paint = this.paint;
    paint.hatH = hatH;
    let look = this.shown;
    if (!look || look === 'no' || paint.n !== n || paint.face !== this.face || paint.sw !== sw || paint.sh !== sh
        || paint.deg !== qDeg || paint.bare !== bare || paint.count !== count || paint.wobble !== wobble
        || paint.preview !== preview || paint.hatKind !== hatKind || paint.gloveSig !== gloveSig) {
      look = `${n},${this.face},${sw.toFixed(2)},${sh.toFixed(2)},${qDeg},${bare},${count},${wobble},${preview},${hatKind},${gloveSig}`;
      paint.n = n; paint.face = this.face; paint.sw = sw; paint.sh = sh; paint.deg = qDeg;
      paint.bare = bare; paint.count = count; paint.wobble = wobble; paint.preview = preview; paint.hatKind = hatKind; paint.gloveSig = gloveSig;
    }
    if (look === this.shown && paint.vx === vx && paint.vy === vy && wantNear === this.lastNear && layerScr.get(this.name) === normScr(this.scr)) return;
    paint.vx = vx; paint.vy = vy;
    const x = +vx.toFixed(1), y = +vy.toFixed(1);
    if (look === this.shown && this.move.x === x && this.move.y === y && wantNear === this.lastNear && layerScr.get(this.name) === normScr(this.scr)) return;
    this.move.x = x; this.move.y = y;
    const v = look === this.shown && wantNear === this.lastNear ? this.move : { x, y };
    if (look !== this.shown) {
      const draw = [frame(ox, oy, sw * this.face, sh, n, qDeg, bare)];
      for (let i = 1; i <= count; i++) {
        const pos = this.fruitPos(n, i, qDeg, q, q, wobble * i / count);
        draw.push(...orangeArt(pos.x - vx, pos.y - vy, 12.5 * this.k * q, wobble / 15));
      }
      if (hatKind !== 'none') {
        const level = hatKind === 'towel' ? 0 : count;
        const pos = this.fruitPos(n, level, qDeg, q, q, level ? wobble : 0);
        draw.push(...hatArt(hatKind, pos.x - vx, pos.y - vy, this.k * q, qDeg, !bare));
      }
      if (preview) {
        if (hangRoot) {
          const px = this.x - vx, py = this.y - vy + 10;
          const r = Math.max(12, this.half * 0.55);
          draw.push(`poly 2.2 #FFCB58 ${arcPts(px, py, r, r * 0.25, 0, Math.PI)}`);
          drawSparkle4(draw, px - r, py, 4, '#FFF1B0');
          drawSparkle4(draw, px + r, py, 4, '#FFD769');
        } else if (this.onWall) {
          const head = this.headPos();
          const px = head.x - vx - this.wallDir * (bare ? 8 : 26) * this.k, py = head.y - vy;
          const r = Math.max(12, this.half * 0.55);
          const a0 = this.wallDir < 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
          draw.push(`poly 2.2 #FFCB58 ${arcPts(px, py, r * 0.24, r, a0, a0 + Math.PI)}`);
          drawSparkle4(draw, px, py - r, 4, '#FFF1B0');
          drawSparkle4(draw, px, py + r, 4, '#FFD769');
        } else {
          const head = this.headPos(), hx = head.x - vx, hy = head.y - vy - (bare ? 7 : 34) * this.k - crownH;
          const r = Math.max(12, this.half * 0.6);
          draw.push(`poly 2.2 #FFCB58 ${arcPts(hx, hy, r, r * 0.22, Math.PI, 2 * Math.PI)}`);
          drawSparkle4(draw, hx - r, hy, 4, '#FFF1B0');
          drawSparkle4(draw, hx + r, hy, 4, '#FFD769');
        }
      }
      if (inGlove) {
        draw.push(`sprite ${n1(gx)} ${n1(gy)} ${gs} ${gs} 2 2 ${gCell} glove.png${gRot ? ` ${gRot}` : ''}`);
      }
      Object.assign(v, { w: lw, h: lh, draw, near: wantNear });
    } else {
      if (wantNear !== this.lastNear) v.near = wantNear;
    }
    this.shown = look; this.lastNear = wantNear;
    setLayer(this.name, v, this.scr);
  }
  dismissIdleTalk() {
    if (this.talk?.idleOnly) this.talk.until = Math.min(this.talk.until, now + 0.18);
  }
  say(text, secs = 2.4, mood = null, idleOnly = false) {
    if (!on('talk') || this.mode === 'gone' || !space) return;
    const clean = safeText(text);
    const kind = inferMood(clean, mood);
    const textPx = measureTalkW(clean);
    const hasBadge = textPx >= 32;
    const bw = Math.ceil(clamp(textPx + (hasBadge ? 34 : 22), 54, 340));
    const bh = 26, lw = bw + 10, lh = bh + 7;
    this.talk = { born: now, until: now + secs, w: lw, h: lh, bw, bh, clean, mood: kind, hasBadge, idleOnly: !!idleOnly, tailSig: '', move: {}, posBuf: {} };
    this.drawTalk(true);
  }
  talkAnchor(out = {}) {
    const n = this.cell(), qDeg = this.angle();
    const root = this.stackRoot(), hangRoot = isBarHangRoot(root), isHangRider = this.mode === 'stack' && hangRoot;
    const bare = !this.hasOrange || isHangRider || (this.stackRider != null && !hangRoot);
    const count = bare ? 0 : this.extraOranges;
    const hatH = this.paint.hatH || 0;
    if (this.onWall) {
      const fp = this.fruitPos(n, count, qDeg);
      const ext = (bare ? -6 : 14) * this.k + hatH;
      out.tipX = fp.x - this.wallDir * ext;
      out.headX = out.tipX;
      out.topY = this.y - this.half;
      out.bottomY = this.y + this.half;
      out.midY = this.y;
      return out;
    }
    const baseFp = this.fruitPos(n, 0, qDeg);
    const fp = count ? this.fruitPos(n, count, qDeg) : baseFp;
    out.headX = baseFp.x;
    out.topY = (bare ? baseFp.y + 11 * this.k : fp.y - 13.5 * this.k) - hatH;
    out.bottomY = this.y;
    if (this.mode === 'held' && this.grab) {
      out.topY = Math.min(out.topY, this.grab.curY - 38);
      out.bottomY = Math.max(out.bottomY, this.grab.curY + 12);
    }
    out.midY = (out.topY + out.bottomY) * 0.5;
    out.tipX = out.headX;
    return out;
  }
  drawTalk(force = false) {
    const t = this.talk, { w, h, bw, bh, clean, mood, hasBadge } = t;
    const pos = this.above(t.posBuf || (t.posBuf = {}));
    const tailSig = `${pos.dir}:${pos.tailX}:${pos.tailY}`;
    const needDraw = force || tailSig !== t.tailSig;
    const activeCount = pets.reduce((n, o) => n + (sameScr(this, o) && o.talk && o.talk.until > now ? 1 : 0), 0);
    t.px = this.x; t.py = this.y; t.face = this.face; t.k = this.k; t.extra = this.extraOranges;
    t.act = this.act; t.hasOrange = this.hasOrange; t.mode = this.mode; t.tiltBin = Math.round(this.tilt / 3);
    t.scr = this.scr; t.activeCount = activeCount;
    t.wall = this.onWall; t.rider = !!this.stackRider; t.seq = spaceSeq; t.hatH = this.paint.hatH;
    if (!needDraw && pos.x === t.x && pos.y === t.y && layerScr.get(`say${this.i}`) === normScr(this.scr)) return;
    t.x = pos.x; t.y = pos.y;
    const out = needDraw ? { x: pos.x, y: pos.y } : t.move;
    if (!needDraw) { out.x = pos.x; out.y = pos.y; }
    if (needDraw) {
      t.tailSig = tailSig;
      const th = TALK_THEMES[mood] ?? TALK_THEMES.chill;
      const bx = 5, by = pos.dir === 'up' ? 6 : 1;
      const draw = [];
      const rich = desk.api >= 9;
      draw.push(`rect ${bx} ${n1(by + 1.5)} ${bw} ${bh} 13 ${rich ? th.shadow : '#5C4028'}`);
      draw.push(`rect ${bx} ${by} ${bw} ${bh} 13 ${th.border}`);
      const tx = clamp(bx + pos.tailX, bx + 15, bx + bw - 15);
      if (mood === 'sleep') {
        if (pos.dir === 'up') {
          draw.push(`circle ${n1(tx)} ${n1(by - 2)} 2.8 ${th.border}`, `circle ${n1(tx)} ${n1(by - 2)} 1.7 ${th.hiBg}`);
          draw.push(`circle ${n1(tx + 3)} ${n1(by - 5.2)} 1.7 ${th.border}`, `circle ${n1(tx + 3)} ${n1(by - 5.2)} 0.9 ${th.hiBg}`);
        } else if (pos.dir === 'left') {
          draw.push(`circle ${n1(bx - 1.8)} ${n1(by + pos.tailY)} 2.6 ${th.border}`, `circle ${n1(bx - 1.8)} ${n1(by + pos.tailY)} 1.5 ${th.hiBg}`);
        } else if (pos.dir === 'right') {
          draw.push(`circle ${n1(bx + bw + 1.8)} ${n1(by + pos.tailY)} 2.6 ${th.border}`, `circle ${n1(bx + bw + 1.8)} ${n1(by + pos.tailY)} 1.5 ${th.hiBg}`);
        } else {
          draw.push(`circle ${n1(tx)} ${n1(by + bh + 2)} 2.7 ${th.border}`, `circle ${n1(tx)} ${n1(by + bh + 2)} 1.6 ${th.bg}`);
          draw.push(`circle ${n1(tx + 3.2)} ${n1(by + bh + 4.8)} 1.6 ${th.border}`, `circle ${n1(tx + 3.2)} ${n1(by + bh + 4.8)} 0.9 ${th.bg}`);
        }
      } else if (pos.dir === 'down') {
        draw.push(`poly 3.2 ${th.border} ${n1(tx - 4.4)} ${n1(by + bh - 1.8)} ${n1(tx)} ${n1(by + bh + 4.2)} ${n1(tx + 4.4)} ${n1(by + bh - 1.8)}`);
        draw.push(`poly 2.8 ${th.bg} ${n1(tx - 3.2)} ${n1(by + bh - 2.2)} ${n1(tx)} ${n1(by + bh + 2.5)} ${n1(tx + 3.2)} ${n1(by + bh - 2.2)}`);
      } else if (pos.dir === 'up') {
        draw.push(`poly 3.2 ${th.border} ${n1(tx - 4.4)} ${n1(by + 1.8)} ${n1(tx)} ${n1(by - 4.2)} ${n1(tx + 4.4)} ${n1(by + 1.8)}`);
        draw.push(`poly 2.8 ${th.hiBg} ${n1(tx - 3.2)} ${n1(by + 2.2)} ${n1(tx)} ${n1(by - 2.5)} ${n1(tx + 3.2)} ${n1(by + 2.2)}`);
      } else if (pos.dir === 'left') {
        const ty = by + pos.tailY;
        draw.push(`poly 3.0 ${th.border} ${n1(bx + 1.8)} ${n1(ty - 4)} ${n1(bx - 3.6)} ${n1(ty)} ${n1(bx + 1.8)} ${n1(ty + 4)}`);
        draw.push(`poly 2.6 ${th.bg} ${n1(bx + 2.2)} ${n1(ty - 2.8)} ${n1(bx - 2.1)} ${n1(ty)} ${n1(bx + 2.2)} ${n1(ty + 2.8)}`);
      } else {
        const ty = by + pos.tailY;
        draw.push(`poly 3.0 ${th.border} ${n1(bx + bw - 1.8)} ${n1(ty - 4)} ${n1(bx + bw + 3.6)} ${n1(ty)} ${n1(bx + bw - 1.8)} ${n1(ty + 4)}`);
        draw.push(`poly 2.6 ${th.bg} ${n1(bx + bw - 2.2)} ${n1(ty - 2.8)} ${n1(bx + bw + 2.1)} ${n1(ty)} ${n1(bx + bw - 2.2)} ${n1(ty + 2.8)}`);
      }
      draw.push(`rect ${n1(bx + 1.5)} ${n1(by + 1.5)} ${n1(bw - 3)} ${n1(bh - 3)} 11.5 ${desk.api >= 12 ? `g(90,${th.hiBg},${th.bg})` : th.bg}`);
      draw.push(`line ${n1(bx + 12)} ${n1(by + 2.6)} ${n1(bx + bw - 12)} ${n1(by + 2.6)} 1 ${rich ? th.hi : '#FFFFFF'}`);
      if (hasBadge) {
        const cx = bx + 11.5, cy = by + bh * 0.5;
        if (mood === 'orange') {
          draw.push(`circle ${n1(cx)} ${n1(cy + 0.6)} 3.4 ${th.badge}`);
          draw.push(`line ${n1(cx)} ${n1(cy - 2.6)} ${n1(cx + 2.6)} ${n1(cy - 4.2)} 1.5 #58B347`);
        } else if (mood === 'happy') {
          draw.push(`circle ${n1(cx - 1.4)} ${n1(cy - 0.6)} 2.1 ${th.badge}`, `circle ${n1(cx + 1.4)} ${n1(cy - 0.6)} 2.1 ${th.badge}`);
          draw.push(`poly 2.2 ${th.badge} ${n1(cx - 2.2)} ${n1(cy + 0.4)} ${n1(cx)} ${n1(cy + 3.0)} ${n1(cx + 2.2)} ${n1(cy + 0.4)}`);
        } else if (mood === 'oops') {
          draw.push(`line ${n1(cx)} ${n1(cy - 3.6)} ${n1(cx)} ${n1(cy + 0.6)} 2.1 ${th.badge}`);
          draw.push(`circle ${n1(cx)} ${n1(cy + 3.2)} 1.2 ${th.badge}`);
        } else if (mood === 'sleep') {
          draw.push(`circle ${n1(cx - 1.5)} ${n1(cy + 1)} 2.2 ${th.badge}`, `circle ${n1(cx + 1.6)} ${n1(cy - 0.8)} 1.6 ${th.badge}`);
        } else {
          draw.push(`circle ${n1(cx)} ${n1(cy)} 2.8 ${th.badge}`, `circle ${n1(cx - 0.9)} ${n1(cy - 0.9)} 0.9 #FFFFFF`);
        }
      }
      const textX = bx + (hasBadge ? 18.5 : 8.5);
      const textW = bw - (hasBadge ? 26 : 17);
      draw.push(`text ${n1(textX)} ${n1(by + 0.8)} ${n1(textW)} ${n1(bh - 2.2)} 12 c ${th.fg} ${clean}`);
      Object.assign(out, { w, h, hit: false, draw });
    }
    setLayer(`say${this.i}`, out, this.scr);
  }
  updateTalk() {
    const t = this.talk;
    const activeCount = pets.reduce((n, o) => n + (sameScr(this, o) && o.talk && o.talk.until > now ? 1 : 0), 0);
    const tiltBin = Math.round(this.tilt / 3);
    if (t.px !== this.x || t.py !== this.y || t.face !== this.face || t.k !== this.k
        || t.extra !== this.extraOranges || t.wall !== this.onWall || t.rider !== !!this.stackRider
        || t.act !== this.act || t.hasOrange !== this.hasOrange || t.mode !== this.mode
        || t.tiltBin !== tiltBin || t.scr !== this.scr || t.activeCount !== activeCount
        || t.seq !== spaceSeq || t.hatH !== this.paint.hatH) this.drawTalk();
  }
  above(pos = {}) {
    const env = screenOf(this.scr);
    const minTop = Math.max(4, barBottom(env) + 3);
    const maxX = Math.max(4, env.w - this.talk.w - 4);
    const maxY = Math.max(minTop, env.h - this.talk.h - 2);
    const a = this.talkAnchor();
    const isTopBar = this.at === 'bar' && !env.bar?.low;
    const isHang = this.mode === 'stack' && isBarHangRoot(this.stackRoot());
    const underBar = isTopBar || isHang || (!this.onWall && !this.stackRider && a.topY - this.talk.h - 3 < minTop);
    let x, y, dir;
    if (this.onWall) {
      x = this.wallDir < 0 ? a.tipX + 6 : a.tipX - this.talk.w - 6;
      y = a.midY - this.talk.h * 0.52;
      dir = this.wallDir < 0 ? 'left' : 'right';
    } else if (underBar) {
      // 顶栏及近顶区：气泡严格围绕真实头部水平居中并放在宠物正下方（朝上箭头），绝不套用侧边偏移
      x = a.headX - this.talk.w / 2;
      y = a.bottomY + 3;
      dir = 'up';
    } else if (this.stackRider) {
      const right = this.x + this.half + 6, left = this.x - this.half - 6 - this.talk.w;
      const goRight = right <= maxX && (left < 4 || this.face > 0);
      x = goRight ? right : left;
      y = a.midY - this.talk.h * 0.52;
      dir = goRight ? 'left' : 'right';
    } else {
      x = a.headX - this.talk.w / 2;
      y = a.topY - this.talk.h - 3;
      dir = 'down';
    }
    x = clamp(x, 4, maxX);
    y = clamp(y, underBar ? 4 : minTop, maxY);

    // 同屏多气泡防重叠：避开更早出现且仍活跃的同伴气泡
    const myBorn = this.talk.born ?? now;
    const placed = [];
    for (let i = 0; i < pets.length; i++) {
      const o = pets[i];
      if (o === this || !sameScr(this, o) || !o.talk || o.talk.until <= now || o.talk.x == null) continue;
      const oBorn = o.talk.born ?? 0;
      if (oBorn < myBorn || (oBorn === myBorn && o.i < this.i)) {
        placed.push({ x: o.talk.x, y: o.talk.y, w: o.talk.w, h: o.talk.h });
      }
    }
    const overlaps = (ax, ay) => placed.some(b =>
      ax < b.x + b.w + 2 && ax + this.talk.w + 2 > b.x && ay < b.y + b.h + 2 && ay + this.talk.h + 2 > b.y);
    if (placed.length && overlaps(x, y)) {
      const minXKeepTail = clamp(a.headX - this.talk.w + 18, 4, maxX);
      const maxXKeepTail = clamp(a.headX - 18, 4, maxX);
      let resolved = false;
      for (const b of placed) {
        if (x < b.x + b.w + 2 && x + this.talk.w + 2 > b.x && y < b.y + b.h + 2 && y + this.talk.h + 2 > b.y) {
          const goR = (x + this.talk.w / 2) >= (b.x + b.w / 2);
          const tryList = goR ? [b.x + b.w + 4, b.x - this.talk.w - 4] : [b.x - this.talk.w - 4, b.x + b.w + 4];
          for (const cand of tryList) {
            if (cand >= minXKeepTail && cand <= maxXKeepTail && !overlaps(cand, y)) {
              x = cand;
              resolved = true;
              break;
            }
          }
          if (resolved) break;
        }
      }
      if (!resolved) {
        const step = dir === 'up' ? (this.talk.h + 3) : -(this.talk.h + 3);
        for (let k = 1; k <= 4; k++) {
          const ny = clamp(y + step * k, underBar ? 4 : minTop, maxY);
          if (!overlaps(x, ny)) { y = ny; break; }
        }
      }
    }

    pos.x = +x.toFixed(1);
    pos.y = +y.toFixed(1);
    pos.dir = dir;
    pos.tailX = clamp(Math.round((a.headX - (pos.x + 5)) / 4) * 4, 15, this.talk.bw - 15);
    pos.tailY = clamp(Math.round((a.midY - (pos.y + (dir === 'up' ? 6 : 1))) / 4) * 4, 8, this.talk.bh - 8);
    return pos;
  }
  drawRiders(carry = false) {
    const inAir = carry || !!this.towerFall;
    const sway = carry ? (this.grab?.towerSway ?? clamp(-(this.grab?.vxSmooth || 0) * 0.008, -7, 7))
      : this.towerFall ? clamp(-this.vx * 0.012, -10, 10) : 0;
    const lift = carry ? (this.grab?.towerLift || 0)
      : (this.towerFall && this.mode === 'fall') ? clamp(-this.v * 0.0035, -5, 4) : 0;
    this.syncStackPos(0, sway, lift);
    const wall = isWallRoot(this), barHang = isBarHangRoot(this);
    for (let up = this.stackRider; up && up.mode === 'stack'; up = up.stackRider) {
      // 拖动或整座空降中允许暂时越过边界，落稳时再校验整座塔的净空。
      if (!inAir) {
        if (wall && (up.y - up.half < barBottom(space) + 4 || up.y + up.half > floorY(space) - 4)) { up.tumble(); break; }
        if (barHang && up.y > floorY(space) - 8) { up.tumble(); break; }
        if (!wall && !barHang && up.y - up.headH - 20 * up.k * up.extraOranges < (this.at === 'bar' ? 2 : barBottom(space) + 8)) { up.tumble(); break; }
      }
      up.draw();
      if (up.talk && up.talk.until > now) up.updateTalk();
    }
  }
  tick() {
    if (now >= this.next) {
      const dt = Math.min(0.05, Math.max(0.001, now - (this.last ?? now)));
      const waitMs = this.step(dt);
      this.next = now + waitMs / 1000;
      // 静止/慢速待机向已有同频待机同伴对齐节拍，1 帧收敛零相位差，避免多只宠物错相把唤醒倍率乘以 N
      if (waitMs >= 150 && (!Number.isFinite(this.until) || this.until - now > 0.35)) {
        const stepSec = waitMs / 1000;
        for (let pi = 0; pi < pets.length; pi++) {
          const o = pets[pi];
          if (o === this || o.removed || o.mode === 'gone') continue;
          const rem = o.next - now;
          if (rem > 0.005 && rem <= stepSec * 1.15) {
            this.next = rem >= stepSec * 0.5 ? o.next : o.next + stepSec;
            break;
          }
        }
      }
      if (this.waveAt) this.next = Math.min(this.next, this.waveAt);
      if (this.cheerAt) this.next = Math.min(this.next, this.cheerAt);
      this.last = now;
      if (this.mode === 'held') this.followGrab();
      else if (this.stackRider && !this.stackHost) this.drawRiders(this.towerFall);
      this.draw();
    }
    if (!this.talk) return;
    if (now >= this.talk.until || this.mode === 'gone' || !on('talk')) { this.talk = null; setLayer(`say${this.i}`, null); }
    else {
      this.updateTalk();
      this.next = Math.min(this.next, Math.max(now + 0.016, this.talk.until));
    }
  }
  gone() {
    this.towerFall = false;
    this.removed = true; this.userMoved = false; this.mode = 'gone';
    this.detachHost(); this.scatterRiders();
    setLayer(this.name, null); setLayer(`say${this.i}`, null);
  }

  // ----- 鼠标交互（拎甩、摇晃眩晕、滚轮缩放、连点摸头） -----
  cancelDrag() {
    stackPreview(null);
    this.planSpot = null;
    this.chimney = null;
    this.towerFall = false;
    this.grab = null;
    this.userMoved = false;
    if (this.mode === 'held') {
      if (this.stackRider) this.scatterRiders();
      this.tumble();
    }
    this.settle();
    if (this.inOnsen && onsenActive) ensureOnsenZ();
  }
  rub() {
    const g = this.grab;
    if (!g || !on('creative') || !['rest', 'walk', 'stack', 'wallcling'].includes(this.mode)
        || (!g.rubbing && (g.maxRadius > 14 || g.travel < 28 || now - g.start < 0.42))) return;
    if (!g.rubbing) {
      g.rubbing = true;
      this.then = this.meet = this.chaseToy = this.followTarget = null;
      if (this.inOnsen && onsenActive) {
        this.play(['glad', 1.1], ['sit', rand(8, 13)]);
        this.say(L('呼噜呼噜…水温刚刚好 ♥', 'Purrr... water feels so cozy ♥'), 1.8, 'happy');
      } else if (this.act === 'sleep') {
        this.dreaming = true; this.act = 'lie'; this.since = now; this.rollUntil = now + 1.8; this.nextHeart = now;
        this.say(any([L('呼噜…橘子山…', 'Zzz... mountain of oranges...'), L('再睡五分钟…', 'Five more minutes...')]));
      } else {
        if (this.mode === 'walk' || this.mode === 'rest') this.play(['glad', 1.2], ['idle', 1]);
        else { this.act = isBarHangRoot(this.stackRoot()) ? 'cling' : 'sit'; this.since = now; }
        if (this.stackHost || this.stackRider) {
          const root = this.stackRoot(), tower = root.tower();
          root.swayUntil = Math.max(root.swayUntil || 0, now + 4.5);
          for (let i = 0; i < tower.length; i++) {
            tower[i].waveAt = now + i * 0.06;
            tower[i].waveStrength = 0.11;
            tower[i].next = 0;
          }
          this.say(L('整座塔都舒服化了 ♥', 'The whole tower is purring ♥'));
        } else {
          this.say(L('呼噜呼噜…', 'Purrr...'));
        }
      }
    }
    if (!g.nextLove || now >= g.nextLove) {
      spawnFx('love', this.x, this.y - this.headH, { combo: 2 });
      g.nextLove = now + 0.76;
    }
  }
  followGrab() {
    const g = this.grab;
    if (!g || this.mode !== 'held') return;
    // move 和紧随它的 loop 可能同毫秒到来，只积分一次。
    if (g.followed && g.lastFollowAt === now && g.lastFollowX === g.curX && g.lastFollowY === g.curY) return;
    const dt = clamp(now - g.lastFollowAt, 0.001, 0.05);
    const moved = g.curX !== g.lastFollowX || g.curY !== g.lastFollowY;
    const playful = playfulPhysics(), P = phys();
    const prevVx = g.vxSmooth || 0, prevVy = g.vySmooth || 0;
    let ax = 0, ay = 0, durDt = dt;
    if (moved) {
      const moveDt = clamp(now - (g.lastMoveAt || g.lastFollowAt), 0.008, 0.08);
      durDt = moveDt;
      const vx = (g.curX - g.lastFollowX) / moveDt;
      const vy = (g.curY - g.lastFollowY) / moveDt;
      g.lastFollowX = g.curX; g.lastFollowY = g.curY; g.lastMoveAt = now;
      const decay = Math.exp(-16 * moveDt);
      g.vxSmooth = vx + (prevVx - vx) * decay;
      g.vySmooth = vy + (prevVy - vy) * decay;
      ax = (g.vxSmooth - prevVx) / moveDt;
      ay = (g.vySmooth - prevVy) / moveDt;
    } else if (now - (g.lastMoveAt || g.lastFollowAt) > 0.025) {
      const decay = Math.exp(-16 * dt);
      g.vxSmooth = prevVx * decay;
      g.vySmooth = prevVy * decay;
    }
    g.lastFollowAt = now; g.followed = true;
    if (Math.abs(g.vxSmooth) < 0.01) g.vxSmooth = 0;
    if (Math.abs(g.vySmooth) < 0.01) g.vySmooth = 0;
    const dragSpd = Math.hypot(g.vxSmooth, g.vySmooth), accelMag = Math.hypot(ax, ay);
    if (playful && !g.carryTower) {
      const targetDeg = clamp(-g.vxSmooth * 0.017, -22, 22);
      g.swingVel += (150 * (targetDeg - g.swingDeg) - 18 * g.swingVel) * dt;
      g.swingDeg += g.swingVel * dt;
      if (Math.abs(g.swingDeg) < 0.4 && Math.abs(g.swingVel) < 2) g.swingDeg = g.swingVel = 0;
      g.towerSway = g.towerVel = g.towerLift = 0;
      this.tilt = g.swingDeg;
    } else if (playful && g.carryTower && this.stackRider) {
      const targetSway = clamp(-g.vxSmooth * 0.013 - ax * 0.0009, -22, 22);
      g.towerVel += (145 * (targetSway - g.towerSway) - 16 * g.towerVel) * dt;
      g.towerSway += g.towerVel * dt;
      if (Math.abs(g.towerSway) < 0.25 && Math.abs(g.towerVel) < 1.5) g.towerSway = g.towerVel = 0;
      const vEx = Math.abs(g.vySmooth) > 260 ? g.vySmooth - Math.sign(g.vySmooth) * 260 : 0;
      const aEx = Math.abs(ay) > 1800 ? ay - Math.sign(ay) * 1800 : 0;
      const targetLift = clamp(-vEx * 0.0055 - aEx * 0.0005, -7.5, 6.5);
      g.towerLift += (targetLift - g.towerLift) * Math.min(1, 18 * dt);
      if (Math.abs(g.towerLift) < 0.2) g.towerLift = 0;
      g.swingDeg = g.swingVel = 0;
      this.tilt = this.onWall ? 0 : clamp(g.towerSway * 0.42, -12, 12);
    } else {
      this.tilt = g.swingDeg = g.swingVel = g.towerSway = g.towerVel = g.towerLift = 0;
    }
    const t = ease(clamp((now - g.heldSince) / 0.12, 0, 1));
    const scruffDx = g.carryTower ? 0 : this.face * 20 * this.k;
    this.x = g.curX + g.grabOffX * (1 - t) + scruffDx * t;
    this.y = g.carryTower
      ? (g.carryZone === 'wall'
        ? clamp(g.curY + g.grabOffY, barBottom(space) + this.half + 8, floorY(space) - this.half - 8)
        : Math.min(space ? floorY(space) : Infinity, g.curY + g.grabOffY))
      : g.curY + g.grabOffY * (1 - t) + 84 * this.k * t;
    if (g.carryTower && this.stackRider) this.drawRiders(true);
    // 快拖/急甩时头顶橘子沿鼠标切线速度物理甩飞（需连续 >=2 帧且持续 >=55ms，防单帧 IPC 跳变误触）
    const orangeHit = playful && now - g.heldSince >= 0.045
      && (dragSpd >= P.orangeFlingV || (dragSpd >= P.orangeFlingV * 0.72 && accelMag >= P.orangeFlingV * 18));
    if (moved) {
      g.fastOrangeDur = orangeHit ? (g.fastOrangeDur || 0) + durDt : Math.max(0, (g.fastOrangeDur || 0) - durDt * 2.5);
      g.fastOrangeHits = orangeHit ? (g.fastOrangeHits || 0) + 1 : 0;
    }
    if (orangeHit && (g.fastOrangeHits || 0) >= 2 && g.fastOrangeDur >= 0.055 && now >= (g.nextOrangeFlingAt || 0)) {
      let carrier = this;
      if (g.carryTower && this.stackRider) {
        const top = towerTop(this);
        carrier = (top.hasOrange || top.extraOranges) ? top : this;
      }
      if ((carrier.hasOrange || carrier.extraOranges) && carrier.flingHeadOrange(g.vxSmooth, g.vySmooth)) {
        g.nextOrangeFlingAt = now + 0.14;
        g.fastOrangeDur = 0; g.fastOrangeHits = 0;
        carrier.draw();
      }
    }
    // 端塔快甩时按离心力自顶向下逐层甩出，极端剧烈摇晃才整座散架
    if (g.carryTower && this.stackRider && now - g.heldSince >= 0.06) {
      if (!playful) {
        if (dragSpd >= 2400) {
          g.carryTower = false; this.wallDir = 0;
          this.scatterRiders(g.vxSmooth * 0.4);
        }
      } else if (dragSpd >= P.collapseV || this.shakeLog.length >= 6) {
        g.carryTower = false; this.wallDir = 0;
        this.scatterRiders(g.vxSmooth * 0.48);
        this.say(L('端不稳全散架啦！', 'Whoa, whole tower scattered!'));
      } else {
        const peelHit = dragSpd >= P.peelV || (dragSpd >= P.peelV * 0.78 && accelMag >= P.peelV * 18);
        if (moved) {
          g.fastPeelDur = peelHit ? (g.fastPeelDur || 0) + durDt : Math.max(0, (g.fastPeelDur || 0) - durDt * 2.5);
          g.fastPeelHits = peelHit ? (g.fastPeelHits || 0) + 1 : 0;
        }
        if (((peelHit && (g.fastPeelHits || 0) >= 2 && g.fastPeelDur >= 0.055) || this.shakeLog.length >= 4) && now >= (g.nextPeelAt || 0)) {
          g.nextPeelAt = now + 0.16;
          g.fastPeelDur = 0; g.fastPeelHits = 0;
          const spire = towerTop(this);
          if (spire !== this) {
            if (spire.hasOrange || spire.extraOranges) spire.flingHeadOrange(g.vxSmooth, g.vySmooth);
            spire.lastHitBy = now;
            for (const m of this.tower()) m.lastHitBy = now;
            spire.detachHost();
            const dir = Math.sign(g.vxSmooth) || this.face;
            spire.tumble(clamp(g.vxSmooth * 0.58 + dir * 135, -P.maxV, P.maxV), clamp(g.vySmooth * 0.46 - 210, -P.maxV, P.maxV));
            spire.spinV = dir * rand(380, 560);
            spire.say(pickLine('tower_peel', [L('抓不住甩飞啦——！', 'Flung off the top!'), L('离心力太强啦！', 'Too much G-force!'), L('芜湖起飞！', 'Wheee, airborne!')]), 1.4);
            if (!this.stackRider) { g.carryTower = false; this.wallDir = 0; }
          }
        }
      }
    }
    if (!g.carryTower && toys.length && on('creative')) {
      for (let i = 0; i < toys.length; i++) {
        const o = toys[i];
        if (!sameScr(this, o) || o.grab || (o.poppedBy === this && now - o.born < 0.45)
            || Math.hypot(o.x - this.x, o.y - (this.y - this.headH * 0.58)) > this.half * 0.85 + o.r) continue;
        this.squash(1.12, 0.88);
        if (!this.hasOrange) {
          removeOrange(o); this.restoreOrange();
          playSfx('pop', 0.22);
          spawnFx('crown_pop', this.x, this.y - this.headH * 0.8, { scr: this.scr });
          this.say(L('半空捡回橘子！', 'Mid-air orange pickup!'), 1.3);
        } else {
          consumeOrange(this, o);
          playSfx('chirp', 0.22);
          spawnFx('love', this.x, this.y - this.headH * 0.75, { combo: 3, scr: this.scr });
          this.say(L('空中喂食真香 ♥', 'Mid-air snack ♥'), 1.3);
        }
        break;
      }
    }
    if (!g.carryTower && on('creative') && Math.abs(g.vxSmooth) >= 120 && Math.abs(g.vxSmooth) <= 980 && now >= (g.nextHiFiveAt ?? 0)) {
      for (let i = 0; i < pets.length; i++) {
        const buddy = pets[i];
        if (buddy === this || !sameScr(this, buddy) || buddy.grab || buddy.act === 'sleep' || (buddy.mode !== 'rest' && buddy.mode !== 'stack')) continue;
        if (Math.abs(buddy.x - this.x) >= (this.half + buddy.half) * 0.72
            || Math.abs((buddy.y - buddy.headH * 0.65) - (this.y - this.headH * 0.35)) >= (this.headH + buddy.headH) * 0.38) continue;
        g.nextHiFiveAt = now + 1.4;
        this.squash(1.08, 0.93); buddy.squash(1.08, 0.93); buddy.next = 0;
        if (buddy.mode === 'rest' && !buddy.stackRider && !buddy.then && !inFormation(buddy)) {
          buddy.face = this.x >= buddy.x ? 1 : -1;
          buddy.play(['glad', 0.9], ['idle', 1]);
        }
        playSfx('chirp', 0.22);
        spawnFx('love', (this.x + buddy.x) * 0.5, buddy.y - buddy.headH * 0.75, { combo: 3, scr: this.scr });
        buddy.say(L('空中击掌！', 'Mid-air high-paw!'), 1.2);
        this.say(L('芜湖～借过！', 'Wheee~ high five!'), 1.1);
        break;
      }
    }
  }
  cursorGesture(e) {
    const prev = this.nearSample;
    const dt = prev ? Math.round((now - prev.t) * 1000) / 1000 : Infinity;
    const dx = prev ? e.x - prev.x : 0, dy = prev ? e.y - prev.y : 0;
    const x = e.x - this.x, y = e.y - (this.y - this.headH * 0.5);
    const radius = Math.hypot(x, y), ang = Math.atan2(y, x);
    const lastAng = prev?.ang;
    const sample = this.nearSample ??= {};
    sample.x = e.x; sample.y = e.y; sample.t = now; sample.ang = radius < 12 ? undefined : ang;
    // 顶栏「水豚风铃」拨动摇摆：鼠标滑过悬垂吊塔任一成员，整串产生阻尼钟摆晃动与音符
    if (on('creative') && !this.grab && this.mode === 'stack' && isBarHangRoot(this.stackRoot()) && dt >= 0.008 && dt <= 0.16 && Math.abs(dx) >= 10) {
      const root = this.stackRoot();
      if (now >= (root.nextChimeAt || 0)) {
        root.nextChimeAt = now + 1.8;
        root.chimeAmp = clamp((root.chimeAmp || 0) + clamp(Math.abs(dx) * 0.24, 3.2, 8.5), 3.2, 10.5);
        root.swayUntil = Math.max(root.swayUntil || 0, now + 4.5);
        root.next = 0;
        const tip = towerTop(root);
        spawnFx('love', tip.x, tip.y - tip.headH * 0.4, { combo: 4 });
        tip.say(pickLine('chime', [L('叮铃铃～水豚风铃 ♪', 'Ding-a-ling~ capy wind-chime ♪'), L('秋千荡起来咯～', 'Swinging on the breeze~')]), 1.6);
      }
      return;
    }
    if (!on('creative') || this.grab || (this.inOnsen && onsenActive) || this.mode !== 'rest' || this.at === 'bar' || this.act === 'sleep'
        || this.catchTarget || this.lureToy || inFormation(this)) {
      this.orbitSum = 0; sample.ang = undefined; return;
    }
    if (now >= this.nextBreezeAt && dt >= 0.008 && dt <= 0.12 && radius <= this.half * 1.55) {
      const speed = Math.hypot(dx, dy) / dt;
      if (speed >= 1850) {
        const dir = Math.sign(dx) || this.face;
        this.nextBreezeAt = now + 3.2;
        this.squash(1.09, 0.92);
        spawnFx('wind', this.x, this.y - this.headH * 0.55, { vx: dir * 600, vy: 0 });
        if (speed >= 2900 && playfulPhysics() && this.blowOrange(dir)) assignOranges(false, this);
        if (!this.stackRider) { this.face = dir; this.play(['shake'], ['idle', 1]); }
        else this.swayUntil = Math.max(this.swayUntil || 0, now + 4.5);
        this.say(any([L('呼——好快的鼠标风！', 'Whoosh— fast cursor breeze!'), L('刚刚什么嗖一下飞过去了？', 'What just zipped by?')]), 1.4);
      }
    }
    if (this.stackHost || this.stackRider || !flatSurface(this.at) || now < this.nextOrbitAt
        || lastAng == null || dt > 0.35 || radius < 12 || now - this.orbitStart > 1.5) {
      this.orbitStart = now; this.orbitSum = 0; return;
    }
    let delta = ang - lastAng;
    if (delta > Math.PI) delta -= Math.PI * 2;
    else if (delta < -Math.PI) delta += Math.PI * 2;
    this.orbitSum += delta;
    if (Math.abs(this.orbitSum) >= 5.2) {
      this.orbitSum = 0; this.nextOrbitAt = now + 5;
      this.play(['turn', 0.16], ['turn', 0.16, true, true], ['sit', 2.4]);
      spawnFx('dizzy', this.x, this.y - this.headH - 8);
      this.say(any([L('别绕啦，眼睛转花啦 @_@', 'Stop circling, dizzy @_@'), L('鼠标在跳圆舞曲？', 'Cursor waltz?')]), 1.6);
    }
  }
  mouseEvent(e) {
    if (e.type === 'cancel') return this.cancelDrag();
    if (this.mode === 'gone') return;
    if (e.type === 'wheel') {
      if (!on('creative')) return;
      if (this.stackHost || this.stackRider) {
        const root = this.stackRoot(), tower = root.tower();
        if (now >= root.wheelResetAt) { root.wheelCount = 0; root.wheelResetAt = now + 0.65; }
        root.wheelCount++;
        const top = tower[tower.length - 1];
        if (e.delta > 0 && root.wheelCount === 1) spawnFx('love', top.x, top.y - top.headH);
        for (let i = 0; i < tower.length; i++) {
          const member = tower[i];
          const delay = e.delta > 0 ? i : tower.length - 1 - i;
          member.waveAt = now + delay * 0.055;
          member.waveStrength = 0.17; member.next = 0;
        }
        if (root.wheelCount >= 3 && now >= root.lastSwapAt + 1.2 && !tower.some(p => p.grab)) shuffleTower(root);
        return;
      }
      const step = e.delta > 0 ? 1.1 : 0.91;
      const next = clamp(this.scaleMul * step, 0.6, 1.65);
      if (Math.abs(next - this.scaleMul) < 0.01) return;
      this.scaleMul = next;
      if (this.inOnsen && onsenActive && onsenPool && sameScr(this, onsenPool)) {
        this.k = this.fullK;
        this.y = onsenBatherY(onsenPool, this);
        rebalanceOnsenBathers(true);
      } else {
        this.settle();
        if (!this.trip && this.at !== 'bar') this.k = this.fullK;
      }
      this.squash(e.delta > 0 ? 1.15 : 0.88, e.delta > 0 ? 1.15 : 0.88);
      this.say(e.delta > 0 ? L('变大啦', 'Bigger!') : L('变小啦', 'Smaller!'), 1.1);
      return;
    }
    if (e.type === 'near' || e.type === 'far') {
      if (e.type === 'far') {
        this.mouse = this.nearSample = null; this.orbitSum = 0;
        return;
      }
      this.cursorGesture(e);
      this.mouse = this.at !== 'bar' || this.barGaze ? this.nearSample : null;
      if (this.at === 'bar' || this.lureToy || this.grab || this.catchTarget) return;
      const closeY = this.mouse && Math.abs(e.y - (this.y - this.headH * 0.5)) < this.headH * 1.6;
      if (closeY && this.act === 'idle' && this.mode === 'rest' && !this.stackRider && !this.then && (e.x - this.x) * this.face < -this.half * 1.3) this.turn(['idle', 2.5]);
      return;
    }
    if (e.type === 'enter' || e.type === 'down') {
      const prevPicked = picked;
      picked = this;
      if (e.type === 'enter') this.mouse = { x: e.x, y: e.y };
      if (pinZone() === 'free' && prevPicked !== this) refreshMenu();
    }
    if (e.button !== 0 && e.type !== 'move') return;
    if (e.type === 'down') {
      if (liveLayers.has(this.name)) layerZ.set(this.name, ++zSerial);
      if (this.stackRider) ensureStackZ(this.stackRoot());
      if (this.inOnsen && onsenActive) ensureOnsenZ();
      this.grab = { x: e.x, y: e.y, start: now, travel: 0, curX: e.x, curY: e.y, shakeX: e.x,
        vxSmooth: 0, vySmooth: 0, swingDeg: 0, swingVel: 0, towerSway: 0, towerVel: 0, towerLift: 0,
        lastFollowAt: now, lastMoveAt: now, lastFollowX: e.x, lastFollowY: e.y, nextOrangeFlingAt: 0, nextPeelAt: 0,
        velocity: {}, carryTower: false,
        grabOffX: this.x - e.x, grabOffY: this.y - e.y, maxRadius: 0,
        path: [{ x: e.x, y: e.y, t: now }], dizzy: false };
      if (inFormation(this)) formation = null;
      this.shakeLog.length = 0;
    }
    if (e.type === 'move' && this.grab) {
      if (e.over && screensById.has(e.over.screen) && on('multiscreen')) {
        const targetScr = normScr(e.over.screen);
        if (!screenOf(targetScr).full && targetScr !== this.scr) {
          this.scr = targetScr;
          if (this.grab.carryTower && this.stackRider) {
            for (const m of this.tower()) m.scr = targetScr;
          }
          e = { ...e, x: e.over.x, y: e.over.y };
        }
      }
      const g = this.grab, radius = Math.hypot(e.x - g.x, e.y - g.y);
      g.maxRadius = Math.max(g.maxRadius, radius);
      if (g.maxRadius <= 14) g.travel += Math.hypot(e.x - g.curX, e.y - g.curY);
      g.curX = e.x; g.curY = e.y;
      if (this.mode !== 'held') {
        if (radius <= (g.rubbing ? 28 : 10)) { recordMove(g.path, e); return; }
        g.heldSince = now;
        this.shakeOffHat();
        // 固定区只有一个。先抛出的同伴即便晚落地，也不能覆盖这次拖动。
        for (const other of pets) {
          if (other !== this && other.userMoved) other.cancelDrag();
        }
        if (this.stackRider && on('creative')) {
          const P = phys(), tv = throwVel(g.path, e.x, e.y, P.gain, P.maxV, g.velocity);
          const initSpd = Math.hypot(tv.vx, tv.vy) || (radius / Math.max(0.025, now - g.start)) * P.gain;
          g.carryTower = initSpd < 1750;
          if (g.carryTower) {
            g.carryZone = this.at;
            g.carryWallDir = this.wallDir;
            g.carryBarK = this.k;
          }
        }
        this.detachHost();
        const wasInOnsen = this.inOnsen;
        this.inOnsen = false;
        this.onsenEntering = false;
        if (wasInOnsen && onsenActive && onsenPool) {
          spawnFx('splash', this.x, onsenPool.y - onsenPool.waterH, { dir: this.face, scr: this.scr });
          playSfx('splash', 0.16);
          rebalanceOnsenBathers(true);
        }
        if (g.carryTower) {
          for (let up = this.stackRider; up; up = up.stackRider) {
            up.userMoved = false; up.hoverStart = 0; up.lastDodge = now;
          }
        } else if (this.stackRider) this.scatterRiders();
        this.followTarget = this.lureToy = this.ledge = null;
        this.dreaming = false;
        this.spinV = this.tilt = this.rollUntil = this.kickAt = 0;
        this.userMoved = true;
        const keepK = g.carryTower && g.carryZone === 'bar' && !space?.bar?.low ? g.carryBarK : this.fullK;
        Object.assign(this, { mode: 'held', at: null, id: undefined, trip: null, then: null, meet: null, chaseToy: null, goal: undefined, plan: [], k: keepK, act: 'held', since: now, back: false, barBroken: false, bounces: 0, maxImpactV: 0 });
        if (!(g.carryTower && g.carryZone === 'wall')) this.wallDir = 0;
        this.winBroken.clear();
        this.say(g.carryTower ? pickLine('carry_tower', [L('端稳咯～', 'Steady now~'), L('整座搬家！', 'Moving the whole tower!'), L('轻拿轻放，别散架～', 'Handle with care~')])
          : pickLine('grab_pet', [L('欸？', 'Eh?'), L('飞起来了', 'I can fly'), L('抓住后颈皮啦', 'Grabbed by the scruff!'), L('带我去哪逛？', 'Where are we going?')]), 1.4);
      }
      const prevX = g.shakeX;
      this.followGrab();
      if (g.carryTower && this.stackRider) ensureStackZ(this);
      else accumSpin(g, e.x, e.y, { x: this.x, y: this.y - this.headH * 0.6 });
      recordMove(g.path, e);
      // 快速左右摇晃触发头晕吐槽
      while (this.shakeLog.length && now - this.shakeLog[0].t >= 0.65) this.shakeLog.shift();
      if ((g.carryTower || playfulPhysics()) && Math.abs(e.x - prevX) > 10) {
        g.shakeX = e.x;
        const dir = Math.sign(e.x - prevX);
        const last = this.shakeLog[this.shakeLog.length - 1];
        if (!last || last.dir !== dir) {
          this.shakeLog.push({ dir, t: now });
          if (this.shakeLog.length >= 5 && !g.dizzy && playfulPhysics()) {
            g.dizzy = true;
            this.popHeadOrange(e.x - prevX);
            spawnFx('dizzy', this.x, this.y - this.headH - 10);
            this.say(any([L('别晃啦头晕…', 'Stop shaking...'), L('橘子要掉啦！', 'My orange!'), L('天旋地转…', 'Spinning...')]), 1.6);
          }
        }
      }
    }
    if (e.type === 'up' && (e.button ?? 0) === 0 && this.grab) {
      if (e.over && screensById.has(e.over.screen) && on('multiscreen')) {
        const targetScr = normScr(e.over.screen);
        if (!screenOf(targetScr).full && targetScr !== this.scr) {
          this.scr = targetScr;
          if (this.grab.carryTower && this.stackRider) {
            for (const m of this.tower()) m.scr = targetScr;
          }
          e = { ...e, x: e.over.x, y: e.over.y };
        }
      }
      if (this.mode !== 'held') this.rub();
      // 最后一次 move 可能被宿主节流，松手仍沿用起拖插值。
      this.grab.curX = e.x; this.grab.curY = e.y;
      this.followGrab();
      const g = this.grab;
      if (this.mode !== 'held') {
        this.grab = null;
        const res = g.rubbing ? undefined : this.pat();
        if (this.inOnsen && onsenActive) ensureOnsenZ();
        return res;
      }
      this.places = spots(space, this.fullK, this.userMoved);
      const P = phys();
      const { vx, vy } = throwVel(g.path, e.x, e.y, P.gain, P.maxV, g.velocity);
      const speed = Math.hypot(vx, vy);
      if (g.carryTower && this.stackRider) {
        const subTower = this.tower();
        if (speed < 780 && isOverOnsenPool(this, e.x, e.y)) {
          stackPreview(null);
          this.grab = null;
          this.tilt = 0;
          enterOnsenBath(this, e.x, L('全员下饺子泡汤咯 ♨', 'Everyone into the hot spring ♨'));
          return;
        }
        const host = speed < 860 && stackPreview(this, e.x, e.y);
        stackPreview(null);
        if (host && host.stackDepth() + 1 + subTower.length <= 5 && this.attachToStack(host, true)) return;
        this.grab = null;
        if (speed < 720 && this.landTower(subTower, e.y)) return;
        if (speed < 1320) return this.dropTower(vx, vy, true);
        this.wallDir = 0;
        this.scatterRiders(vx * 0.55);
        return this.tumble(vx, vy, true);
      }
      this.grab = null;
      this.tilt = 0;
      // 拖进正在营业的温泉木桶松手：优先并排入桶泡汤，绝不被叠罗汉劫持！
      if (speed < 780 && isOverOnsenPool(this, e.x, e.y)) {
        stackPreview(null);
        enterOnsenBath(this, e.x, L('扑通！泡进暖汤里咯 ♨', 'Plop! Cozy in the hot spring ♨'));
        return;
      }
      const host = stackPreview(this, e.x, e.y);
      stackPreview(null);
      if (host && speed < 980 && this.attachToStack(host, true)) return;
      // 轻放在顶栏区域里且几乎没有甩动速度时，直接乖乖落进顶栏；若正往上甩（vy < -380）则放行飞向开放天空
      const top = barBottom(space);
      const barSpot = this.places.find(p => p.at === 'bar' && inside(p, this.x, 70));
      if (barSpot && top > 0 && e.y >= space.bar.y && e.y < top + 12 && vy >= -380 && speed < 820) {
        return this.go(barSpot, clamp(this.x, barSpot.l, barSpot.r), true);
      }
      // 轻拖贴近左右屏边松手时直接抱住侧屏壁，固定开关开着则顺便把固定区切到屏边
      const edgeMargin = this.half + 24;
      if (P.wallCling > 0 && (this.x <= edgeMargin || e.x <= edgeMargin || this.x >= space.w - edgeMargin || e.x >= space.w - edgeMargin)
          && this.y > top + 24 && this.y < floorY(space) - 24 && speed < 420) {
        const dir = Math.min(this.x, e.x) <= edgeMargin ? -1 : 1;
        this.y = this.y - this.headH * 0.5;
        this.clingWall(dir);
        return;
      }
      this.tumble(vx, vy, true);
      if (g.charged && speed > 260 && playfulPhysics()) {
        this.spinV = g.charged * 1360;
        this.maxImpactV = P.hardV + 200;
        this.say(L('无敌风火轮飞豚——！', 'Super windmill capy—!'), 1.5, 'oops');
      } else if (g.dizzy) this.maxImpactV = P.hardV + 200;
    }
  }
  melt() {
    this.patCount = 0;
    this.rollUntil = now + 1.9; this.nextHeart = now;
    if (this.mode === 'stack' || this.mode === 'wallcling') { this.act = 'lie'; this.since = now; this.until = this.rollUntil; }
    else this.play(['lie', 1.9], ['lie', undefined, true], ['idle', 1]);
    this.say(L('舒服化了 ♥', 'Melting ♥'));
  }
  pat() {
    const flipping = this.mode === 'hop' && this.trip?.backflip;
    if (!flipping && this.mode !== 'rest' && this.mode !== 'walk' && this.mode !== 'stack' && this.mode !== 'wallcling') return;
    const dtPat = Math.round((now - this.lastPat) * 1000) / 1000;
    if (dtPat < 1.5) this.patCount++; else this.patCount = 1;
    this.lastPat = now;
    // 空中仍累计连点，第五下在落稳后接躺平，避免半空截断翻转。
    if (flipping) {
      if (this.patCount >= 5 && on('creative')) this.trip.melt = true;
      return;
    }
    const ps = phys().patSq;
    this.followTarget = this.chaseToy = null;
    // 连点时给 0.22s 节流和轻微幅度，避免夸张挤压和高频抽搐
    if (ps > 0 && dtPat > 0.22) this.squash(1 + ps, 1 - ps, true);
    this.then = null;
    const attached = this.mode === 'stack' || this.mode === 'wallcling';
    // 泡汤专属抚拍/戏水分支前置：屏蔽睡觉翻滚、双击后空翻与五连点翻肚皮，全程安稳留在桶内
    if (this.inOnsen && onsenActive && !attached) {
      if (this.act === 'sleep') {
        playSfx('pop', 0.20);
        if (on('creative')) spawnFx('bubble_pop', this.x + this.face * this.half * 0.65, this.y - this.headH * 0.62, { scr: this.scr });
        this.play(['shake'], ['sit', rand(8, 13)]);
        this.say(pickLine('onsen_wake', [L('唔…泡着泡着差点睡着啦 ♨', 'Mmm... almost nodded off in the tub ♨'), L('啪！热水泡泡破掉咯～', 'Pop! Warm bath bubble burst~')]), 1.7, 'happy');
        return;
      }
      this.squash(1.06, 0.94, true);
      if (this.patCount >= 2 && on('creative')) {
        playSfx('splash', 0.18);
        spawnFx('splash', this.x, onsenPool ? onsenPool.y - onsenPool.waterH : this.y - 8, { dir: this.face, scr: this.scr });
        if (this.patCount >= 3) spawnFx('love', this.x, this.y - this.headH, { combo: this.patCount, scr: this.scr });
        this.play(['glad', 0.95], ['sit', rand(8, 13)]);
        this.say(pickLine('onsen_splash', [L('哗啦～温泉戏水真开心 ♨', 'Splash~ tub play is the best ♨'), L('暖呼呼的冒泡泡啦 ♥', 'Toasty & bubbly vibes ♥')]), 1.6, 'happy');
      } else {
        playSfx('boop', 0.18);
        if (this.mode === 'rest' && this.act === 'glad') this.until = Math.max(this.until, now + 0.9);
        else this.play(['glad', 0.9], ['sit', rand(8, 13)]);
        this.say(pickLine('onsen_pat', [L('泡着好舒服，轻点挠～', 'So cozy in here, easy pats~'), L('暖呼呼的真惬意 ♨', 'Toasty & relaxed ♨')]), 1.6, 'happy');
      }
      return;
    }
    if (this.act === 'sleep' && !attached) {
      playSfx('pop', 0.22);
      if (on('creative')) spawnFx('bubble_pop', this.x + this.face * this.half * 0.72, this.y - this.headH * 0.62, { scr: this.scr });
      this.play(['shake'], ['idle', 1.2]);
      this.say(pickLine('wake_bubble', [L('啪！大橘子美梦泡破啦…', 'Pop! My giant orange dream bubble...'), L('唔…刚梦到温泉橘子山…', 'Mmm... dreamed of hot-spring oranges...')]));
      return;
    }
    // 双击顶栏单只水豚 -> 360° 高台花式跳水（固定顶栏时原地小空翻）
    if (this.patCount === 2 && dtPat > 0.03 && dtPat < 0.34 && playfulPhysics()
        && this.at === 'bar' && this.mode === 'rest' && !this.stackRider && !this.stackHost) {
      if ((on('floor_top') || pinZone() === 'floor') && pinZone() !== 'bar') {
        this.userMoved = false;
        this.planSpot = null;
        Object.assign(this, {
          mode: 'fall', act: 'hop', at: null, id: undefined, trip: null, then: null, meet: null,
          plan: [], goal: undefined, vx: this.face * rand(115, 235), v: 155, spinV: this.face * 640,
          since: now, back: false, bounces: 0, maxImpactV: 0, barBroken: true,
        });
        this.winBroken.clear();
        spawnFx('splash', this.x, this.y, { dir: this.face });
        this.say(pickLine('bar_dive', [L('高台三周半跳水！', '360 high-dive from the bar!'), L('下面快接住我——！', 'Catch me down below—!')]), 1.5);
        return;
      }
      if (this.here) {
        const from = { x: this.x, y: this.y };
        this.trip = { from, to: from, h: 18, p: this.here, k: this.k, t: now, dur: 0.36, backflip: -this.face };
        Object.assign(this, { mode: 'hop', act: 'hop', since: now, back: false, plan: [], next: 0 });
        spawnFx('crown_pop', this.x, this.y - this.headH * 0.5);
        this.say(L('顶栏原地小空翻！', 'Tiny top-bar backflip!'), 1.3);
        return;
      }
    }
    // 双击顶栏「猴子捞月」吊塔最底端 -> 秋千体操脱手空翻！
    if (this.patCount === 2 && dtPat > 0.03 && dtPat < 0.34 && playfulPhysics()
        && this.mode === 'stack' && !this.stackRider && isBarHangRoot(this.stackRoot())) {
      const root = this.stackRoot(), dir = Math.sign(Math.sin(now * 5.6 + root.i)) || this.face;
      const sx = this.x, sy = this.y;
      this.detachHost();
      this.tumble(dir * rand(210, 340), -rand(190, 280));
      this.spinV = dir * 680;
      this.lastHitBy = now;
      root.chimeAmp = 6.5;
      root.swayUntil = Math.max(root.swayUntil || 0, now + 4.5);
      for (const m of root.tower()) { m.lastHitBy = now; m.waveAt = now + 0.04; m.waveStrength = 0.16; m.next = 0; }
      spawnFx('crown_pop', sx, sy - this.headH * 0.4);
      this.say(L('秋千体操下法，满分！', 'Trapeze dismount, 10/10!'), 1.5);
      return;
    }
    // 双击地面/窗顶竖塔塔尖 -> 人肉蹦床原地 360° 后空翻稳稳落回塔尖！
    if (this.patCount === 2 && dtPat > 0.03 && dtPat < 0.34 && playfulPhysics()
        && this.mode === 'stack' && !this.stackRider && !this.onWall && !isBarHangRoot(this.stackRoot())
        && this.y - this.headH - 54 >= barBottom(space) + 6) {
      const host = this.stackHost, root = this.stackRoot(), wasManual = this.manualStack;
      const from = { x: this.x, y: this.y };
      root.tower().forEach((m, idx) => {
        if (m !== this) { m.waveAt = now + idx * 0.03; m.waveStrength = 0.16; m.next = 0; }
      });
      this.detachHost();
      this.trip = {
        from, to: { ...from }, h: 52, stackTarget: host, manual: wasManual, backflip: -this.face,
        k: this.k, p: { at: root.at, id: root.id, k: this.fullK }, t: now, dur: 0.48,
      };
      Object.assign(this, { mode: 'hop', act: 'hop', since: now, back: false, plan: [], next: 0 });
      spawnFx('crown_pop', from.x, from.y - this.headH * 0.5);
      this.say(L('塔尖蹦床后空翻！', 'Tower-top trampoline flip!'), 1.5);
      return;
    }
    // 双击侧壁横塔最外侧塔尖 -> 360° 旋转跳板弹射跳水！
    if (this.patCount === 2 && dtPat > 0.03 && dtPat < 0.34 && playfulPhysics()
        && this.mode === 'stack' && !this.stackRider && this.onWall) {
      const root = this.stackRoot(), dir = -root.wallDir;
      this.detachHost();
      this.wallDir = 0;
      const sx = this.x, sy = this.y + this.half * 0.3;
      this.x = sx; this.y = sy;
      this.tumble(dir * rand(380, 520), -rand(380, 480));
      this.spinV = dir * 720;
      this.lastHitBy = now;
      spawnFx('crown_pop', sx, sy - this.headH * 0.4);
      root.swayUntil = Math.max(root.swayUntil || 0, now + 4.5);
      for (const m of root.tower()) { m.lastHitBy = now; m.waveAt = now + 0.04; m.waveStrength = 0.18; m.next = 0; }
      this.say(L('跳板跳水满分！', 'Springboard dive 10/10!'), 1.6);
      return;
    }
    if (this.patCount === 2 && dtPat > 0.03 && dtPat < 0.34 && playfulPhysics() && this.mode === 'rest'
        && !this.stackRider && !this.stackHost && flatSurface(this.at) && this.here && this.y - this.headH - 56 >= barBottom(space) + 8) {
      const from = { x: this.x, y: this.y };
      this.trip = { from, to: from, h: Math.min(48, this.headH * 0.55), p: this.here, k: this.k, t: now, dur: 0.44, backflip: -this.face };
      this.mode = 'hop'; this.act = 'hop'; this.since = now; this.back = false; this.plan = []; this.next = 0;
      spawnFx('crown_pop', this.x, this.y - this.headH * 0.5);
      this.say(any([L('看我原地后空翻！', 'Watch my backflip!'), L('嘿咻——满分落地！', 'Ta-da! 10/10 landing!')]));
      return;
    }
    if (this.patCount >= 5 && on('creative')) return this.melt();
    if (this.stackHost || this.stackRider) {
      const root = this.stackRoot(), tower = root.tower();
      root.swayUntil = Math.max(root.swayUntil || 0, now + 4.5);
      for (const m of tower) {
        if (m === this) continue;
        const dist = Math.abs(m.stackDepth() - this.stackDepth());
        m.waveAt = now + dist * 0.055;
        m.waveStrength = 0.09 * Math.pow(0.78, dist);
        m.next = 0;
      }
    }
    if (attached) {
      if (this.patCount >= 3 && on('creative')) spawnFx('love', this.x, this.y - this.headH, { combo: this.patCount });
      const msg = this.mode === 'wallcling'
        ? pickLine('pat_wall', [L('挂在屏边也能被rua到～', 'Mid-wall pets~'), L('抓稳墙呢，轻点挠痒！', 'Holding the wall, no tickling!')])
        : isBarHangRoot(this.stackRoot())
          ? L('半空荡秋千也能摸头 ♥', 'Mid-air swing pets ♥')
          : this.stackRider
            ? (this.stackHost ? L('夹心层表示很稳！', 'Middle sandwich layer is steady!') : L('托着大家呢，轻点挠痒～', 'Holding the tower, no tickling~'))
            : (this.patCount >= 3 ? L('山顶VIP摸头位 ♥', 'VIP spire head-pats ♥') : L('高处视野好，摸摸舒服～', 'Great view & nice pats~'));
      this.say(msg, 1.8, this.patCount >= 3 ? 'happy' : 'chill');
      return;
    }
    // 已经在播开心动作时只顺延收尾时间，不打断重播第 0 帧
    if (this.mode === 'rest' && this.act === 'glad') {
      this.until = Math.max(this.until, now + 0.9);
    } else {
      this.play(['glad', 1.05], ['idle', 1.2]);
    }
    if (this.patCount >= 3 && on('creative')) {
      playSfx('chirp', 0.22);
      if (this.patCount === 3) triggerMexicanWave(this);
      if (this.patCount === 3 || this.patCount % 3 === 0) spawnFx('love', this.x, this.y - this.headH, { combo: this.patCount, scr: this.scr });
      this.say(pickLine('pat_combo', [L('呼噜呼噜好开心 ♪', 'Happy purr purr ♪'), L('贴贴！心情 +100 ♥', 'Pets! Mood +100 ♥'), L('再多摸会儿我也不会走～', 'More pets~ staying right here')]), 1.8, 'happy');
    } else {
      playSfx('boop', 0.20);
      this.say(pickLine('pat_once', [L('贴贴！心情 +1', 'Pets! Mood +1'), L('摸头杀最受用啦', 'Head pats are the best'), L('尾巴都要摇起来啦～', 'Happy capy noises~'), L('再摸一下也不是不行～', 'One more pat is fine~')]), 1.6, 'happy');
    }
  }
  eat() {
    if (this.mode === 'rest' || this.mode === 'walk' || this.mode === 'stack') {
      this.then = null;
      if (this.mode === 'stack') {
        Object.assign(this, { act: 'eat', since: now, back: false, until: now + 2.6 });
        this.squash(1.06, 0.95);
        this.next = 0;
      } else {
        this.play(['eat', 2.8], ['glad', 1.2], ['idle', 1]);
      }
      this.say(any([L('开饭啦！', 'Orange time!'), L('真香～', 'Yum~')]));
    }
  }
  send(at, quiet = false) {
    if (this.grab || this.mode === 'held') return;
    if (inFormation(this)) formation = null;
    this.userMoved = false;
    if (at === 'wall') {
      if (!space || this.mode === 'gone') return;
      this.then = null;
      this.chaseToy = null;
      let dir = this.x < space.w / 2 ? -1 : 1;
      const sideLoad = d => pets.filter(o => o !== this && !o.removed && !o.stackHost
        && ((o.onWall && o.wallDir === d) || o.trip?.wallTarget?.dir === d || o.planWall?.dir === d)).length;
      if (sideLoad(dir) >= 3 && sideLoad(-dir) < sideLoad(dir)) dir = -dir;
      const topY = barBottom(space) + this.half + 40, botY = floorY(space) - this.half - 60, midY = (topY + botY) / 2;
      if (!quiet) this.say(any([L('去爬屏边！', 'To the wall!'), L('走壁去咯', 'Climbing!')]), 1.3);
      const rawGoalY = this.y > midY ? rand(topY, midY - 40) : rand(midY + 40, botY);
      const goalY = this.wallSlot(dir, rawGoalY, 1.08);
      this.hopToWall(dir, goalY);
      return;
    }
    this.places = spots(space, this.fullK);
    const v = this.places.filter(p => p.at === at);
    if (!v.length) return quiet ? undefined : this.say(L('那里没地方站', 'No room there'));
    if (this.mode !== 'gone') {
      const free = this.free(v);
      const target = at === 'bar'
        ? free.slice().sort((a, b) => this.away(a) - this.away(b))[0]
        : any(free);
      if (!target) return;
      this.then = null;
      this.go(target, at === 'bar' ? this.room(target, this.x) : undefined, false);
    }
  }
}

// ---------- 主循环：静止自适应休眠，运动按所选帧率平滑步进 ----------
let timer = 0;
function loop() {
  clearTimeout(timer);
  now = time();
  const hideAll = !space || space.full;
  const paused = hideAll || space.saver || space.idle;
  if (paused) {
    if (fxBursts.length) clearAllFx(!hideAll && onsenActive && !!onsenPool);
    if (toys.length) clearAllToys();
    formation = null;
  }
  if (!hideAll && onsenActive && onsenPool) ensureOnsenLayers();
  let heldToy = null, heldPet = null, next = Infinity;
  if (!paused) for (let i = 0; i < toys.length; i++) {
    if (toys[i].grab) { heldToy = toys[i]; break; }
  }
  if (heldToy) stepLure(heldToy);
  stepFormation();
  updateCatchers();
  for (let i = 0; i < pets.length; i++) {
    const p = pets[i];
    withScreen(p.scr, () => {
      if (!heldPet && p.mode === 'held') {
        heldPet = p;
        heldPet.followGrab();
        stackPreview(heldPet);
      }
      p.tick();
    });
    if (p.next < next) next = p.next;
  }
  if (heldToy && on('creative')) {
    catchLure(heldToy);
    if (!heldToy.grab) next = 0;
  }
  const fxWait = stepFx();
  const toyWait = paused ? 1000 : stepToys();
  const petWait = pets.length ? (next - time()) * 1000 : 1000;
  const minWait = fpsSetting() === '30' ? 33 : fpsSetting() === '60' ? 16 : 4;
  timer = setTimeout(loop, clamp(Math.min(petWait, fxWait, toyWait, formation ? 32 : 1000), minWait, 1000));
}

function herd(randomizeNew = false) {
  // 缩减数量时若会删掉捕获鼠标的图层，等 up/cancel 再完成这次缩减。
  let n = count();
  for (const p of pets) if (p.grab || capturedLayers.has(p.name) || p.mode === 'held' || p.stackRoot().grab?.carryTower || p.stackRoot().towerFall) n = Math.max(n, p.i + 1);
  if (formation && n !== pets.length) formation = null;
  while (pets.length > n) pets.pop().gone();
  // 扩容前先按新宠物数裁剪多余橘子，确保新增宠物渲染前就严守 15/16 图层上限
  trimOranges(maxToys(n));
  const sizeBase = clamp(Number(opt('size', 112)) || 112, 40, 220) / CELL.w;
  while (pets.length < n) {
    const p = new Pet(pets.length);
    if (randomizeNew && space) {
      const tiers = [
        [0.60, 0.70],
        [0.74, 0.85],
        [0.92, 1.04],
        [1.12, 1.24],
        [1.28, 1.40],
      ];
      const existingBuilds = pets.map(o => o.fullK / Math.max(0.01, sizeBase));
      let bestTier = any(tiers), bestDist = -1;
      for (const tier of tiers) {
        const mid = (tier[0] + tier[1]) * 0.5;
        const minDist = existingBuilds.length
          ? Math.min(...existingBuilds.map(b => Math.abs(b - mid)))
          : rand(0, 1);
        const jitter = minDist + rand(0, 0.12);
        if (jitter > bestDist) { bestDist = jitter; bestTier = tier; }
      }
      const targetBuild = rand(bestTier[0], bestTier[1]);
      p.scaleMul = clamp(targetBuild / BUILD[p.i], 0.6, 1.65);
      p.k = p.fullK;
      p.greetSize = targetBuild;
    }
    pets.push(p);
  }
  if (!pets.includes(picked)) picked = pets[0];
}
const wake = () => { for (const p of pets) p.next = 0; loop(); };

// 固定区是全局设置。先刷新每只的可用落点，再让同伴跟随，不能打断正在拖放的那只。
function settlePets(zone = 'free', except = null) {
  for (const p of pets) {
    if (p === except || p.grab || p.stackRoot().grab?.carryTower || p.stackRoot().towerFall) continue;
    withScreen(p.scr, () => {
      p.settle();
      if (zone === 'free' || p.userMoved || p.mode === 'gone') return;
      if (p.mode === 'walk' || p.mode === 'rest') p.then = null;
      if ((p.trip?.p.at ?? petZone(p)) !== zone) p.send(zone, true);
      p.next = 0;
    });
  }
}

// 一键、自主和逗引共用一个队列。由主循环推进，上一层落稳后下一层才起跳。
let formation = null;
const bySize = (a, b) => b.fullK - a.fullK || a.i - b.i;
const inFormation = p => formation?.crew.includes(p);
const readyForStack = p => !p.grab && !p.userMoved && !p.removed && !(p.inOnsen && onsenActive) && !(p.onsenEntering && onsenActive)
  && (p.mode === 'stack' || p.mode === 'wallcling' || (p.here && (p.mode === 'rest' || p.mode === 'walk')));

function startTrain(pet, q) {
  if (formation || !['floor', 'dock'].includes(q.at) || q.r - q.l <= 420 || toys.length) return false;
  const crew = pets.filter(p => sameScr(p, pet) && p.mode === 'rest' && p.at === pet.at && p.here && inside(q, p.x)
    && !(p.inOnsen && onsenActive) && !(p.onsenEntering && onsenActive)
    && !p.grab && !p.stackRider && !p.then && !p.followTarget && ['idle', 'sit'].includes(p.act)).sort(bySize);
  if (crew.length < 2 || !crew.includes(pet)) return false;
  const leader = crew[0], rail = leader.here;
  const dir = leader.x < (rail.l + rail.r) / 2 ? 1 : -1;
  const dest = dir > 0 ? rail.r : rail.l;
  const until = now + Math.abs(leader.x - dest) / (54 * leader.k) + 10;
  leader.face = dir; leader.next = 0;
  leader.walk(dest, false, () => leader.play(['sit', 6]));
  for (let i = 1; i < crew.length; i++) {
    const p = crew[i];
    Object.assign(p, { followTarget: crew[i - 1], trainDir: dir, trainUntil: until, mode: 'walk',
      act: 'walk', goal: p.x, far: 0, face: dir, next: 0, plan: [], back: false });
  }
  return true;
}

function stackPreview(rider, cursorX = rider?.grab?.curX, cursorY = rider?.grab?.curY) {
  let best = null, dist = Infinity;
  if (rider && on('creative')) for (const root of pets) {
    if (root.stackHost || root === rider || !sameScr(root, rider) || (root.at === 'wall' ? root.mode !== 'wallcling' : root.mode !== 'rest')) continue;
    const top = towerTop(root);
    if (!rider.fitsStack(top)) continue;
    const seat = stackSeat(top, rider, rider.seat), dx = rider.x - seat.x, dy = rider.y - seat.y;
    const wall = root.at === 'wall', barHang = isBarHangRoot(root);
    const rootSc = screenOf(root.scr) || space;
    let score = Infinity;
    if (wall) {
      if (Math.abs(dx) <= 78 && Math.abs(dy) <= Math.max(top.half + rider.half * 0.85, 62)) score = Math.hypot(dx, dy);
      if (Number.isFinite(cursorX) && Number.isFinite(cursorY)) for (let p = root; p; p = p.stackRider) {
        const tipX = p.x - p.wallDir * p.headH;
        const loX = Math.min(p.x, tipX) - (p === top ? 48 : 16), hiX = Math.max(p.x, tipX) + (p === top ? 48 : 16);
        if (cursorX >= loX && cursorX <= hiX && Math.abs(cursorY - p.y) <= Math.max(p.half * 1.4, 54)) {
          score = Math.min(score, Math.hypot(cursorX - seat.x, cursorY - seat.y));
        }
      }
    } else if (barHang) {
      if (Math.abs(dx) <= Math.max(top.half + rider.half * 0.9, 58) && dy >= -60 && dy <= 76) score = Math.hypot(dx, dy);
      if (Number.isFinite(cursorX) && Number.isFinite(cursorY)) {
        if (Math.abs(cursorX - root.x) <= Math.max(top.half * 1.6, 56) && cursorY >= (rootSc.bar?.y ?? 0) && cursorY <= seat.y + 48) {
          score = Math.min(score, Math.hypot(cursorX - seat.x, cursorY - seat.y));
        }
      }
    } else {
      const feet = Math.abs(dx) <= Math.max(top.half + rider.half * 0.85, 58) && dy >= -72 && dy <= 52;
      if (feet) score = Math.hypot(dx, dy);
      // 指向任一层的身体，都只把落点标在塔尖。
      if (Number.isFinite(cursorX) && Number.isFinite(cursorY)) for (let p = root; p; p = p.stackRider) {
        const headY = p === top ? seat.y : p.y - (SEATS[p.act] ?? SEATS.sitting)[0] * p.k;
        if (Math.abs(cursorX - p.x) <= Math.max(p.half * 1.45, 54)
            && cursorY >= headY - (p === top ? 84 : 0) && cursorY <= p.y - p.headH * 0.1) {
          score = Math.min(score, Math.hypot(cursorX - p.x, cursorY - headY));
        }
      }
    }
    if (score < dist) { best = top; dist = score; }
  }
  for (const p of pets) if (p.stackPreview !== (p === best)) {
    p.stackPreview = p === best; p.next = 0;
  }
  return best;
}

function shuffleTower(root) {
  const tower = root.tower();
  const wall = root.at === 'wall', barHang = isBarHangRoot(root);
  if (tower.length < 2 || (!wall && !root.here) || tower.some(p => p.grab || capturedLayers.has(p.name))) return;
  const order = [...tower.slice(1), root], newBase = order[0];
  if (!fitsTowerAt(order, root.y, root.at)) return;
  if (inFormation(root)) formation = null;
  const barK = root.at === 'bar' ? root.k : null;
  // 先换完整条链，再弹出橘子。分派追逐时不能把任何一层当成空闲同伴。
  Object.assign(newBase, { at: root.at, id: root.id, x: root.x, y: root.y, places: root.places, winAnchor: root.winAnchor, wallDir: root.wallDir, face: wall ? root.face : newBase.face });
  root.winAnchor = null;
  for (let i = 0; i < order.length; i++) {
    const p = order[i];
    p.stackHost = order[i - 1] ?? null;
    p.stackRider = order[i + 1] ?? null;
    p.mode = i ? 'stack' : (wall ? 'wallcling' : 'rest');
    p.act = i && barHang ? 'cling' : 'sit';
    p.at = root.at; p.id = root.id; p.wallDir = wall ? root.wallDir : 0;
    if (wall) p.face = root.face;
    p.k = i ? (barHang ? hangScale(p) : p.fullK) : (barK ?? p.fullK);
    p.since = now; p.back = false;
    p.then = p.meet = p.chaseToy = p.followTarget = p.trip = null;
    p.plan = []; p.goal = undefined; p.rollUntil = p.tilt = p.spinV = p.v = p.vx = 0;
    p.lastSwapAt = now; p.wheelCount = p.wheelResetAt = 0;
    p.waveAt = now + i * 0.055; p.waveStrength = 0.16; p.next = 0;
    p.squash(1.1, 0.9);
    if (i) {
      p.keepStackSeat();
      p.until = p.stackStayUntil;
    } else {
      p.manualStack = false; p.stackStayUntil = 0; p.swayUntil = now + 4.5;
      p.until = now + rand(8, 14);
    }
  }
  newBase.syncStackPos();
  scheduleTowerCollapse(newBase);
  for (const p of order) {
    if (!barHang && p.stackRider && p.extraOranges > 0) p.popHeadOrange();
    p.draw();
    if (p.talk) p.updateTalk();
  }
  ensureStackZ(newBase);
  if (!barHang && newBase.riderLoad() > newBase.k * 1.08) {
    spawnFx('sweat', newBase.x + newBase.face * newBase.half, newBase.y - newBase.headH * 0.7);
    newBase.say(L('换我托底？！好重！', 'My turn at the bottom?! Heavy!'));
  } else root.say(wall ? L('墙上杂技换位！', 'Wall-acrobat swap!') : barHang ? L('风铃换班挂啦！', 'Wind-chime swap!') : L('杂技换位！', 'Acrobatic swap!'));
}

function startFormation(crew, toy = null, target = null, manual = false, orderMode = 'auto') {
  if (formation || crew.length < 2 || pets.some(p => p.trip?.stackTarget)) return false;
  const scr = normScr((toy ?? crew[0])?.scr);
  crew = crew.filter(p => normScr(p.scr) === scr);
  if (crew.length < 2) return false;
  return withScreen(scr, () => {
    const resolvedMode = toy ? 'sorted' : (orderMode === 'auto'
      ? (!on('creative') ? 'sorted' : (() => { const u = Math.random(); return u < 0.36 ? 'sorted' : u < 0.74 ? 'random' : 'topheavy'; })())
      : orderMode);
    if (resolvedMode === 'topheavy') {
      crew.sort((a, b) => a.fullK - b.fullK || a.i - b.i);
    } else if (resolvedMode === 'random') {
      for (let i = crew.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [crew[i], crew[j]] = [crew[j], crew[i]];
      }
      const isDesc = crew.every((p, idx) => idx === 0 || crew[idx - 1].fullK >= p.fullK);
      const hasVariety = crew.some(p => Math.abs(p.fullK - crew[0].fullK) > 0.03);
      if (isDesc && hasVariety) [crew[0], crew[crew.length - 1]] = [crew[crew.length - 1], crew[0]];
    } else {
      crew.sort(bySize);
    }
    const base = crew[0], here = base.here, pinned = pinZone();
    // 支持在侧壁或顶栏直接就地集结叠罗汉
    if (!toy && !target && (pinned === 'wall' || (crew.every(p => p.onWall) && base.mode === 'wallcling'))) {
      const wallHost = crew.find(p => p.mode === 'wallcling') ?? base;
      const ordered = [wallHost, ...crew.filter(p => p !== wallHost)];
      const dir = wallHost.mode === 'wallcling' ? wallHost.wallDir : (wallHost.x < space.w / 2 ? -1 : 1);
      const y = clamp(wallHost.mode === 'wallcling' ? wallHost.y : (barBottom(space) + floorY(space)) * 0.45,
        barBottom(space) + wallHost.half + 24, floorY(space) - wallHost.half - 24);
      for (const p of ordered) if ((p.stackHost && !ordered.includes(p.stackHost)) || (p.stackRider && !ordered.includes(p.stackRider))) return false;
      let keep = 0;
      if (!wallHost.stackHost && wallHost.mode === 'wallcling') {
        keep = 1;
        while (keep < ordered.length && ordered[keep].stackHost === ordered[keep - 1]) keep++;
      }
      formation = { scr, crew: ordered, toy: null, manual, x: dir < 0 ? 0 : space.w, y, wallDir: dir, at: 'wall', id: dir < 0 ? 'L' : 'R', deadline: now + 26 };
      for (const p of ordered.slice(keep)) p.detachHost();
      for (const p of ordered) {
        p.then = p.meet = p.chaseToy = p.followTarget = p.lureToy = null;
        p.trainUntil = p.rollUntil = 0; p.next = 0;
      }
      if (wallHost.mode !== 'wallcling') wallHost.hopToWall(dir, y);
      wallHost.say(L('墙上集合叠罗汉！', 'Wall-stack assemble!'), 1.8);
      return true;
    }
    const wantBar = !toy && !target && (pinned === 'bar' || crew.every(p => p.at === 'bar'));
    const support = target ?? (wantBar
      ? (here?.at === 'bar' ? here : base.places.find(q => q.at === 'bar'))
      : (here && here.at !== 'bar' ? here : base.places.find(q => q.at === 'floor' || q.at === 'dock')));
    if (!support) return false;
    if (resolvedMode !== 'sorted' && !fitsTowerAt(crew, support.y, support.at)) crew.sort(bySize);
    const topHeavyBase = crew.some((p, idx) => idx > 0 && p.fullK > crew[0].fullK * 1.05);
    const x = clamp(toy?.x ?? crew[0].x, support.l, support.r);
    // 已有塔只保留顺序正确且不用移动的前缀，其余从当前位置自然跳下再排队。
    let keep = 0;
    if (!crew[0].stackHost && crew[0].here === support && Math.abs(x - crew[0].x) < 6) {
      keep = 1;
      while (keep < crew.length && crew[keep].stackHost === crew[keep - 1]) keep++;
    }
    for (const p of crew) if ((p.stackHost && !crew.includes(p.stackHost)) || (p.stackRider && !crew.includes(p.stackRider))) return false;
    // 小只按体型限速后，宽屏集结预留最远一只跑到塔旁的时间。
    const approachTime = Math.max(...crew.map(p => Math.abs(p.x - x) / (245 * p.fullK)));
    formation = { scr, crew, toy, manual, x, at: support.at, id: support.id, deadline: now + Math.max(24, approachTime + 10) };
    for (const p of crew.slice(keep)) p.detachHost();
    for (const p of crew) {
      p.then = p.meet = p.chaseToy = p.followTarget = p.lureToy = null;
      p.trainUntil = p.rollUntil = 0; p.next = 0;
      if (p.mode === 'stack' && !p.stackHost) {
        const q = p.places.find(q => q.at === support.at && q.id === support.id) ?? p.nearest(true);
        if (q) p.go(q, x + p.face * p.half * 2, false, false, true);
        else p.tumble();
      } else if (p.mode === 'rest' || p.mode === 'walk') p.play(['sit', 5]);
    }
    if (toy) toy.grab.anchorX = toy.x;
    crew[0].say(support.at === 'bar'
      ? L('顶栏挂串集合啦！', 'Top-bar hang chain!')
      : topHeavyBase
        ? pickLine('form_tiny_base', [L('今天换小个子挑战当底座！', 'Tiny base challenge today!'), L('大块头站上面？我先扎个马步！', 'Big bro on top? Bracing my legs!')])
        : pickLine('form_base', [L('我当底座！', "I'll be the base!"), L('快叠上来！', 'Climb aboard!'), L('稳如老狗，快上来！', 'Rock solid, hop on!')]), 1.8);
    return true;
  });
}

function stackAll() {
  if (!space || space.full) return;
  if (onsenActive) stopOnsenMode(false);
  if (pets.length < 2) return pets[0]?.say(L('至少养两只才能叠哦', 'Need 2+ capys to stack'));
  if (pets.some(p => p.grab || p.trip?.stackTarget)) return;
  const groups = new Map();
  for (const p of pets) {
    if (p.mode === 'gone') continue;
    const k = normScr(p.scr);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  const pickedScr = picked ? normScr(picked.scr) : '';
  let targetPets = groups.get(pickedScr);
  if (!targetPets || targetPets.length < 2) {
    targetPets = [...groups.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  }
  if (targetPets.length < 2) return (picked ?? pets[0])?.say(L('至少两只在同一个屏幕才能叠哦', 'Need 2+ capys on the same screen to stack'));
  const base = targetPets.find(p => !p.stackHost && p.stackRider);
  if (base && base.tower().length === targetPets.length) {
    formation = null;
    base.scatterRiders();
    // 一键解散时同伴在主动下塔，别让先落地的成员马上把队友接回头顶。
    for (const p of targetPets) if (p !== base) p.disbanding = true;
    base.say(L('解散啦！', 'Break time!'));
    return;
  }
  startFormation(targetPets.filter(readyForStack), null, null, true);
}

// 走向同一段支撑面上的目标。需要跨段先跳，下一次由实际落点继续判断。
function approach(p, q, x) {
  if (p.mode === 'hop') return false;
  x = clamp(x, q.l, q.r);
  if (p.here !== q) {
    p.go(q, x, false, false, true);
  } else if (Math.abs(x - p.x) <= 5) {
    if (p.mode === 'walk') p.play(['idle', 1]);
    return true;
  } else if (p.mode === 'walk' && p.act === 'run') {
    p.goal = x;
  } else {
    p.face = Math.sign(x - p.x);
    p.walk(x, true);
    p.next = 0;
  }
  return false;
}

function stepFormation() {
  if (!formation) return;
  const formScr = normScr(formation.scr);
  const { crew, at, id, toy, deadline } = formation, base = crew[0];
  if (now > deadline || space.full || space.saver || space.idle || (toy && !toy.grab) || base.stackHost
      || crew.some(p => normScr(p.scr) !== formScr || p.removed || p.grab || p.userMoved || (!readyForStack(p) && p.mode !== 'hop' && p.mode !== 'wallclimb'))) {
    formation = null;
    return;
  }
  withScreen(formScr, () => {
    if (at === 'wall') {
      const settled = base.mode === 'wallcling';
      if (!settled) {
        if (base.mode !== 'hop' && base.mode !== 'wallclimb') base.hopToWall(formation.wallDir, formation.y);
        return;
      }
      const tower = base.tower(), top = tower[tower.length - 1];
      if (tower.some((p, i) => p !== crew[i]) || tower.length >= crew.length
          || crew.slice(tower.length).some(p => p.stackHost || p.stackRider)) { formation = null; return; }
      const next = crew[tower.length];
      if (next.mode === 'hop' || next.mode === 'wallclimb') return;
      if (!next.tryStack(top, formation.manual)) {
        top.say(L('再伸出去就要碰到对面啦', 'Too wide for the wall!'), 1.4);
        formation = null;
      }
      return;
    }
    const q = base.places.find(p => p.at === at && p.id === id && inside(p, formation.x, 3));
    if (!q) { formation = null; return; }
    if (toy && !base.stackRider && !crew.some(p => p.trip?.stackTarget)) formation.x = clamp(toy.x, q.l, q.r);
    const x = formation.x;
    const settled = base.stackRider || approach(base, q, x);
    if (settled && base.act !== 'sit' && base.act !== 'eat') base.play(['sit', 6]);
    const tower = base.tower(), top = tower[tower.length - 1];
    if (tower.some((p, i) => p !== crew[i]) || tower.length >= crew.length
        || crew.slice(tower.length).some(p => p.stackHost || p.stackRider)) {
      formation = null;
      return;
    }
    // 等候的同伴同时靠近，避免远处的最后一只独自跑过整片屏幕。
    if (at !== 'bar') for (let i = tower.length; i < crew.length; i++) {
      const p = crew[i];
      if (p.mode === 'hop') continue;
      const platform = p.places.find(s => s.at === at && s.id === id && inside(s, x, p.half));
      if (!platform) continue;
      const dx = p.x - x;
      if (p.here !== platform || Math.abs(dx) > 240) {
        approach(p, platform, x + (Math.sign(dx) || 1) * (80 + i * 22));
      }
    }
    const next = crew[tower.length];
    if (!settled || next.mode === 'hop' || (at !== 'bar' && Math.abs(next.x - x) > 280)) return;
    if (!next.tryStack(top, formation.manual)) {
      top.say(L('再高就顶到啦', 'No more headroom!'), 1.4);
      formation = null;
    }
  });
}

function endLure(toy) {
  if (formation?.toy === toy) formation = null;
  if (toy.grab) toy.grab.anchorX = toy.grab.base = toy.grab.highSince = null;
  for (const p of pets) if (p.lureToy === toy) {
    p.lureToy = null; p.lureSettled = false; p.next = 0;
    if (p.mode === 'rest' && p.act === 'idle') p.until = now;
  }
}

function wearOrange(toy) {
  let best = null, distance = Infinity;
  for (const p of pets) {
    if (p.grab || !sameScr(p, toy) || p.mode === 'gone' || p.mode === 'held') continue;
    const h = p.headPos(), head = Math.hypot(toy.x - h.x, toy.y - h.y);
    const d = p.stackRider ? Math.min(head, mouthDistance(p, toy)) : head;
    if (d < (p.stackRider ? 48 : 46) * p.k + toy.r && d < distance) { best = p; distance = d; }
  }
  if (!best || toy.grab || !toys.includes(toy)) return false;
  if (best.stackRider) return eatOrangeInPlace(best, toy, L('谢谢投喂底座 ♥', 'Thanks for feeding the base ♥'));
  if (best.hasOrange && best.extraOranges >= 2) return false;
  removeOrange(toy);
  const extra = best.hasOrange;
  if (extra) { best.extraOranges++; best.crownSettleAt = now + 0.85; }
  else best.restoreOrange();
  // 结束逗引后不要在松手同一帧随机跑开，给连续叠橘子留出时间。
  if (best.mode === 'rest' && best.act === 'idle') best.until = Math.max(best.until, now + 1.2);
  best.next = 0;
  spawnFx('crown_pop', toy.x, toy.y);
  best.say(extra ? L('叠橘子皇冠！', 'Orange crown!') : L('谢谢帮我捡回来 ♥', 'Thanks for my orange ♥'));
  return true;
}

function mouthDistance(p, toy) {
  return Math.hypot(toy.x - p.x - p.face * p.half * 0.75, toy.y - p.y + p.headH * 0.44);
}

function giftOrangeToBuddy(giver, buddy, toy) {
  removeOrange(toy);
  buddy.restoreOrange();
  giver.face = buddy.x >= giver.x ? 1 : -1;
  buddy.face = -giver.face;
  for (const p of [giver, buddy]) {
    p.then = p.meet = null;
    p.play(['glad', 1.4], ['idle', 1]);
    p.next = 0;
  }
  const head = buddy.headPos();
  spawnFx('love', giver.x, giver.y - giver.headH);
  spawnFx('crown_pop', head.x, head.y);
  giver.say(L('喏，帮你捡回来啦！', 'Here, got your orange back!'));
  buddy.say(L('哇谢谢好兄弟 ♥', 'Aww thanks buddy ♥'));
}

function consumeOrange(p, toy) {
  if (!toys.includes(toy) || toy.grab) return false;
  for (const other of pets) if (other !== p && other.chaseToy === toy && on('creative')) {
    spawnFx('question', other.x, other.y - other.headH - 12);
  }
  removeOrange(toy);
  fed += 1;
  desk.storage.set('fed', fed);
  panel();
  return true;
}

function eatOrangeInPlace(p, toy, text) {
  if (!consumeOrange(p, toy)) return false;
  // 中层不能调用 play，它会解除 stackHost。底座若正在巡游则就地停下。
  const restAct = p.stackHost && isBarHangRoot(p.stackRoot()) ? 'cling' : 'sit';
  const remStay = Math.max(4.5, (p.until || 0) - now - 2);
  Object.assign(p, { mode: p.stackHost ? 'stack' : 'rest', act: 'eat', since: now, until: now + 2,
    back: false, plan: [[restAct, remStay]], then: null, goal: undefined, rollUntil: 0 });
  const root = p.stackRoot(), depth = p.stackDepth();
  root.syncStackPos();
  root.tower().forEach((m, i) => {
    const d = Math.abs(i - depth);
    m.waveAt = now + d * 0.055; m.waveStrength = 0.09 * Math.pow(0.78, d);
    m.next = 0;
  });
  spawnFx('love', p.x + p.face * p.half * 0.65, p.y - p.headH * 0.6);
  spawnFx('juice', p.x + p.face * p.half * 0.55, p.y - p.headH * 0.45);
  p.say(text, 1.8, 'orange');
  return true;
}

function eatOrange(p, toy, held = false) {
  const wasGolden = !!toy.golden;
  if (held) toy.grab = null;
  if (!consumeOrange(p, toy)) return;
  const bare = !p.hasOrange && !p.stackRider;
  if (bare) p.restoreOrange();
  spawnFx('juice', p.x + p.face * p.half * 0.4, p.y - p.headH * 0.45);
  if (held) {
    const host = p.trip?.stackTarget;
    const tower = host && p.fitsStack(host) ? [p, ...host.stackRoot().tower().reverse()] : p.stackRoot().tower().reverse();
    p.victoryUntil = now + 2.4;
    tower.forEach((member, i) => {
      member.cheerAt = now + i * 0.18;
      member.next = 0;
      member.until = Math.max(member.until, now + 3);
    });
    if (p.mode === 'rest' || p.mode === 'walk') p.play(['glad', 1.4], ['idle', 1]);
    p.say(tower.length > 1 ? L('团队胜利 ♥', 'Team victory ♥') : L('够到啦！', 'Got it!'), 1.7, 'happy');
  } else {
    spawnFx('love', p.x, p.y - p.headH, { combo: wasGolden ? 4 : 3 });
    const more = toys.length > 0;
    p.play(['eat', more ? 1.4 : 2.3], ...(more ? [] : [['glad', 1.0], ['idle', 1]]));
    p.say(wasGolden
      ? L('黄金旋风甜橘！一口爆汁 ♥', 'Golden curveball orange! So juicy ♥')
      : bare ? L('橘子回来啦！', 'My orange is back!') : any([L('抓到橘子啦！', 'Got the orange!'), L('真甜～一口爆汁！', 'So sweet & juicy~')]), 1.7, 'orange');
  }
}

/** 查找双窗/屏边竖直窄缝（供特工撑墙烟囱爬，零常驻开销） */
function findChimney(x, y, k) {
  if (!space || !space.windows?.length) return null;
  const minW = clamp(CELL.bw * k * 0.85, 62, 105), maxW = clamp(CELL.bw * k * 1.85, 118, 165);
  const bBot = barBottom(space), flY = floorY(space);
  const leftWalls = [{ x: 0, top: bBot, bot: flY, win: null }];
  const rightWalls = [{ x: space.w, top: bBot, bot: flY, win: null }];
  for (const w of space.windows) {
    leftWalls.push({ x: w.x + w.w, top: w.y, bot: w.y + w.h, win: w });
    rightWalls.push({ x: w.x, top: w.y, bot: w.y + w.h, win: w });
  }
  const winSpots = spots(space, k).filter(q => q.at === 'win');
  if (!winSpots.length) return null;
  let best = null, bestSpan = Infinity;
  for (const L of leftWalls) {
    if (L.x >= x) continue;
    for (const R of rightWalls) {
      if (R.x <= x || (!L.win && !R.win)) continue;
      const gw = R.x - L.x;
      if (gw < minW || gw > maxW || gw >= bestSpan) continue;
      const ovTop = Math.max(L.top, R.top), ovBot = Math.min(L.bot, R.bot);
      if (ovBot - ovTop < 140 || y < ovTop + 16 || y > ovBot + 16) continue;
      const cx = (L.x + R.x) * 0.5;
      // 确认中间无第三扇窗口横挡在窄缝里
      if (space.windows.some(w => w !== L.win && w !== R.win && w.x < R.x - 4 && w.x + w.w > L.x + 4 && w.y < y && w.y + w.h > ovTop)) continue;
      const candSpots = winSpots.filter(q => (L.win && q.id === L.win.id) || (R.win && q.id === R.win.id));
      if (!candSpots.length) continue;
      candSpots.sort((a, b) => Math.abs(clamp(cx, a.l, a.r) - cx) - Math.abs(clamp(cx, b.l, b.r) - cx));
      const winSpot = candSpots[0];
      best = { l: L.x, r: R.x, cx, topY: winSpot.y, winSpot };
      bestSpan = gw;
    }
  }
  return best;
}

/** 水豚墨西哥人浪广播操（同平面空闲水豚错峰 Q 弹蹲起 + 音符） */
function triggerMexicanWave(origin, auto = false) {
  if (!origin || !on('creative') || !space || space.full || space.saver || space.idle) return false;
  const line = pets.filter(p => sameScr(p, origin) && !p.removed && !p.grab && !p.stackHost && !p.stackRider
    && !(p.inOnsen && onsenActive) && !(p.onsenEntering && onsenActive)
    && p.mode === 'rest' && p.act !== 'sleep' && p.act !== 'eat'
    && p.at === origin.at && p.id === origin.id && Math.abs(p.y - origin.y) < 4
    && Math.abs(p.x - origin.x) <= 440);
  if (line.length < (auto ? 3 : 2)) return false;
  line.sort((a, b) => Math.abs(a.x - origin.x) - Math.abs(b.x - origin.x));
  for (let i = 0; i < line.length; i++) {
    const p = line[i];
    p.waveAt = now + i * 0.08;
    p.waveStrength = 0.22;
    p.next = 0;
    if (p !== origin && !p.then && !inFormation(p)) p.play(['glad', 0.85], ['idle', 1.2]);
  }
  const tail = line[line.length - 1];
  withScreen(origin.scr, () => spawnFx('love', tail.x, tail.y - tail.headH, { combo: 4 }));
  if (auto) origin.say(L('一二三～水豚人浪走起 ♪', '1-2-3~ Capy Mexican wave ♪'), 1.8, 'happy');
  return true;
}

function catchLure(toy) {
  if (!toy.grab || now - toy.grab.holdStart <= 0.25) return;
  const lureRoot = formation?.toy === toy ? formation.crew[0] : toy.grab.base;
  withScreen(toy.scr, () => {
    for (const p of pets) {
      if (p.grab || !sameScr(p, toy) || p.mode === 'gone' || p.mode === 'held' || p.mode === 'warp') continue;
      // 仅允许主动蹦跳够橘子、逗引搭起罗汉塔、或顶栏悬垂吊塔最底端水豚（猴子捞橘子）在空中叼走。
      const leaping = p.mode === 'hop' && (p.lureToy === toy || p.trip?.stackTarget);
      const stackedForLure = lureRoot && p.stackRoot() === lureRoot && (p.mode === 'stack' || p.stackRider);
      const barHangTip = p.mode === 'stack' && !p.stackRider && isBarHangRoot(p.stackRoot());
      if (!leaping && !stackedForLure && !barHangTip) continue;
      const h = p.headPos(orangeHead), mouth = mouthDistance(p, toy);
      if (Math.min(mouth, Math.hypot(toy.x - h.x, toy.y - h.y)) < (barHangTip ? 44 : 34) * p.k + toy.r) {
        eatOrange(p, toy, true);
        if (barHangTip) p.say(L('猴子捞月捞到橘子啦 ♥', 'Monkey-chain snatched the orange ♥'), 1.7);
        return;
      }
    }
  });
}

function stepLure(toy) {
  const g = toy.grab;
  if (!on('creative') || !g || now - g.holdStart < 0.1) return;
  withScreen(toy.scr, () => {
    if (g.anchorX != null && Math.abs(toy.x - g.anchorX) > 110) {
      const base = formation?.toy === toy ? formation.crew[0] : g.base;
      if (base && !base.removed && !base.grab) {
        base.scatterRiders();
        base.say(L('别挪呀！', "Don't move it!"), 1.4);
      }
      endLure(toy);
      g.anchorX = g.base = g.highSince = null;
      g.stillSince = now;
    }
    if (formation || g.anchorX != null) return;
    // 已搭好的手动塔留给玩家投喂，避免在塔尖慢慢对准时又被召集拆塔。
    const crew = g.crew;
    crew.length = 0;
    let jumping = false;
    for (const p of pets) {
      if (!sameScr(p, toy) || !(readyForStack(p) || (p.lureToy === toy && p.mode === 'hop' && !p.grab)) || p.stackProtected()
          || p.at === 'bar' || p.onWall || p.act === 'sleep' || p.act === 'eat'
          || (p.at === 'win' && Math.abs(p.x - toy.x) >= 460)) continue;
      crew.push(p);
      if (p.mode === 'hop') jumping = true;
    }
    crew.sort(bySize);
    const base = crew[0], q = base?.toySpot(toy);
    if (!q || (pinZone() !== 'free' && q.at !== pinZone())) return;
    const height = q.y - toy.y;
    const high = height >= 1.22 * base.headH && height <= 4.8 * base.headH;
    if (!high) g.highSince = null;
    else if (g.highSince == null) g.highSince = now;
    if (high && crew.length >= 2 && (now - g.stillSince > 0.75 || now - g.highSince > 1.1)
        && !jumping) {
      if (startFormation(crew, toy, q)) { g.base = base; return; }
    }
    for (let i = 0; i < crew.length; i++) {
      const p = crew[i];
      const here = p.here;
      if (!here || here.at !== q.at || !inside(here, toy.x, p.half) || p.stackRider) continue;
      if (p.lureToy !== toy) {
        p.lureSettled = false;
        p.nextBounce = Math.max(p.nextBounce, now + rand(0.65, 1.15));
      }
      p.lureToy = toy;
      p.then = p.chaseToy = p.meet = p.followTarget = null;
      if (p.act === 'turn') continue; // 两段转身要完整播完，不能被下一帧的围观覆盖
      // 离橘子最近的留在正下方，围观的同伴在两侧交错排开。
      const offset = i ? (i % 2 ? 1 : -1) * (base.half + p.half) * Math.ceil(i / 2) : -p.half * 0.25;
      const target = clamp(toy.x + offset, here.l, here.r), d = target - p.x;
      p.lureSettled = Math.abs(d) <= (p.lureSettled ? 44 : 28);
      const lookDx = p.lureSettled ? toy.x - p.x : d;
      if (lookDx * p.face < (p.lureSettled ? -34 : 0)) {
        if (p.mode === 'walk') p.play(['idle', 1]);
        if (now - p.lastLureTurn >= 0.55) {
          p.lastLureTurn = now;
          p.turn(['idle', 1.2]);
          p.next = 0;
        }
        continue;
      }
      if (!p.lureSettled) {
        if (p.mode === 'walk' && p.act === 'run') p.goal = target;
        else { p.walk(target, true); p.next = 0; }
        continue;
      }
      if (p.mode === 'walk' || p.act !== 'idle') { p.play(['idle', 1]); p.next = 0; }
      if (p.nextBounce <= now && !high) {
        p.nextBounce = now + rand(1.9, 3.0);
        const from = { x: p.x, y: p.y };
        p.trip = { from, to: from, h: Math.min(20, p.headH * 0.26), p: here, k: p.k, t: now, dur: 0.46 };
        p.mode = 'hop'; p.act = 'hop'; p.next = 0;
      }
    }
  });
}

// ---------- 折纸飞机联动：只在对方发来消息后显示入口，不轮询、不创建图层 ----------
function requestPlaneAirdrop(manual = false) {
  if (!syncPlaneAlive() || !space || space.full || (!manual && now - lastAirdropCallAt <= 25)) return false;
  const active = pets.filter(p => !p.grab && !p.removed && p.mode !== 'gone' && p.mode !== 'held');
  const bare = active.find(p => !p.hasOrange && !p.stackRider);
  const p = bare ?? (active.includes(picked) ? picked : active[0]);
  if (!p || !sendPlane({ t: 'call_airdrop', name: p.name, x: Math.round(p.x), y: Math.round(p.headPos().y) })) return false;
  lastAirdropCallAt = now;
  if (p.mode === 'rest' && !p.stackRider && !p.then && !inFormation(p) && ['idle', 'sit'].includes(p.act)) {
    p.play(['look', 1.2], ['idle', 1]);
    p.next = 0;
  }
  p.say(L('小飞机～求空投颗橘子！', 'Hey plane~ drop an orange!'));
  return true;
}

function planeTarget(name, x, y) {
  let best = null, distance = Infinity;
  for (const p of pets) {
    if (p.removed || p.mode === 'gone') continue;
    if (p.name === name) return p;
    const h = p.headPos(), d = Math.hypot(x - h.x, y - h.y);
    if (d < distance) { best = p; distance = d; }
  }
  return best;
}

function planeBonk(p, data) {
  // 不对骑手或承重的底座调用 play，避免脱离宿主或中断巡游。
  const free = !p.grab && !p.stackRider && (p.mode === 'rest' || p.mode === 'walk');
  const h = p.headPos();
  let text;
  if (free) p.then = p.meet = p.chaseToy = null;
  if (data.fire) {
    p.squash(1.1, 0.9);
    spawnFx('spark', h.x, h.y, { dir: p.face });
    spawnFx('sweat', h.x + p.face * p.half * 0.65, h.y, { dir: p.face });
    if (free) p.play(['shake', 0.6], ['idle', 1]);
    text = L('哇烫烫烫！火飞机！', 'Whoa hot fire plane!');
  } else if (data.ball) {
    p.squash(1.12, 0.88);
    spawnFx('crown_pop', h.x, h.y);
    if (free) {
      const dx = Number(data.x) - p.x;
      p.face = Math.abs(dx) > 2 ? Math.sign(dx) : -Math.sign(Number(data.vx)) || p.face;
      p.play(['glad', 0.8], ['idle', 1]);
    }
    sendPlane({ t: 'kick_ball', name: p.name, x: Math.round(p.x), y: Math.round(p.y - p.headH * 0.6),
      vx: Math.round((p.face || 1) * rand(380, 520)), vy: -Math.round(rand(320, 440)) });
    text = any([L('谁扔的弹力纸团？', 'Who tossed a paper ball?'), L('看我一鼻子顶回去！', 'Booped it right back!')]);
  } else {
    p.squash(1.06, 0.94);
    if (free) p.play(['shake', 0.55], ['glad', 0.9], ['idle', 1]);
    text = L('呼——贴着头皮飞过去了！', 'Whoa, low flyby!');
  }
  if (on('talk') && now >= planeBonkTipAt) {
    planeBonkTipAt = now + 2.5;
    p.say(text);
  }
}

function planeGust(dir) {
  if (now < planeGustTipAt || (dir !== 1 && dir !== -1)) return;
  planeGustTipAt = now + 3;
  windGustDir = dir < 0 ? -1 : 1;
  windGustStart = now; windGustUntil = now + 2.5;
  let speaker = null, dropped = false;
  for (const p of pets) {
    if (p.removed || p.mode === 'gone' || p.mode === 'held' || p.grab || p.k < 0.02 || p.y < -14) continue;
    if (!speaker || ((speaker.stackHost || !speaker.stackRider) && p.stackRider && !p.stackHost)) speaker = p;
    p.squash(1.08, 0.93); p.next = 0;
    if (p.at !== 'bar' || p.extraOranges > 0) {
      if (p.blowOrange(windGustDir)) dropped = true;
    }
  }
  if (dropped) assignOranges(false, null, true);
  if (speaker) {
    spawnFx('wind', speaker.x, speaker.y - speaker.headH * 0.6, { vx: windGustDir });
    speaker.say(L('好大的穿堂风！抓稳橘子！', 'Big gust! Hold your oranges!'));
    loop();
  }
}

function planeAudience(p) {
  return p.mode === 'rest' && flatSurface(p.at) && !(p.inOnsen && onsenActive) && !(p.onsenEntering && onsenActive)
    && !p.grab && !p.removed && !p.then && !p.lureToy
    && !inFormation(p) && p.act !== 'sleep' && p.act !== 'eat' && !p.rollUntil;
}

function planeCheer(x, y, combo) {
  if (now < planeRingTipAt) return;
  const audience = pets.filter(planeAudience).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
  if (!audience.length) return;
  planeRingTipAt = now + 3;
  for (const p of audience.slice(0, 2)) {
    p.face = x >= p.x ? 1 : -1;
    if (!p.stackRider && !p.stackHost) p.play(['glad', 1.4], ['idle', 1]);
    spawnFx('crown_pop', p.x, p.y - p.headH);
    p.next = 0;
  }
  audience[0].say(Number.isFinite(combo) && combo >= 2
    ? L(`好准！穿环 x${combo} 连击！`, `Bullseye! x${combo} combo!`)
    : L('好球！穿过去啦！', 'Nice shot through the hoop!'));
  loop();
}

function returnPlaneBall(x, y) {
  if (now < planeBallReturnAt) return;
  let p, nearest = Infinity;
  for (const candidate of pets) {
    const dx = candidate.x - x, dy = candidate.y - y;
    if (!planeAudience(candidate) || Math.abs(dx) > 190 || Math.abs(dy) > 95) continue;
    const dist = Math.hypot(dx, dy);
    if (dist < nearest) { p = candidate; nearest = dist; }
  }
  if (!p) return;
  planeBallReturnAt = now + 1.1;
  p.face = x >= p.x ? 1 : -1;
  if (!p.stackHost && !p.stackRider) {
    p.play(['glad', 0.85], ['idle', 1]);
    p.squash(1.12, 0.88);
  }
  sendPlane({ t: 'kick_ball', name: p.name, x: Math.round(p.x), y: Math.round(p.y - p.headH * 0.6),
    vx: Math.round(p.face * rand(400, 540)), vy: -Math.round(rand(360, 480)) });
  p.say(any([L('看我扑球回击！', 'Diving header!'), L('排球接力！', 'Volley rally!')]));
  p.next = 0;
  loop();
}

function planeFree(p) {
  return !p.removed && !p.grab && !(p.inOnsen && onsenActive) && !(p.onsenEntering && onsenActive)
    && p.mode !== 'held' && p.mode !== 'gone'
    && !p.stackHost && !p.stackRider && !p.catchTarget && !p.lureToy && !inFormation(p)
    && (p.mode === 'rest' || p.mode === 'walk') && p.act !== 'sleep' && p.act !== 'eat' && !p.rollUntil;
}

function planeFrogLeap(data) {
  const x = Number(data.x), y = Number(data.y);
  if (!Number.isFinite(x)) return;
  const candidates = pets.filter(p =>
    planeAudience(p) && !p.stackHost && !p.stackRider && p.here
    && Math.abs(p.x - x) < 260 && (!Number.isFinite(y) || Math.abs(p.y - y) < 200)
    && p.y - p.headH - 40 >= barBottom(space) + 8,
  );
  if (!candidates.length) return;
  candidates.sort((a, b) => (a.name === data.name ? -1 : b.name === data.name ? 1 : Math.abs(a.x - x) - Math.abs(b.x - x)));
  const p = candidates[0];
  if (now >= planeFrogTipAt && Math.random() < 0.42) {
    planeFrogTipAt = now + 3.6;
    const dir = Math.sign(Number(data.vx)) || (Number(data.face) === -1 ? -1 : 1) || (x >= p.x ? 1 : -1);
    const toX = clamp(p.x + dir * rand(22, 48), p.here.l, p.here.r);
    p.face = dir;
    p.trip = { from: { x: p.x, y: p.y }, to: { x: toX, y: p.y }, h: Math.min(34, p.headH * 0.42), p: p.here, k: p.k, t: now, dur: 0.38 };
    Object.assign(p, { mode: 'hop', act: 'hop', since: now, back: false, plan: [], chaseToy: null, next: 0 });
    p.squash(0.92, 1.1);
    spawnFx('dust', p.x, p.y - 4, { dir: -dir });
    p.say(any([L('呱？我也跟着蹦一下！', 'Ribbit? Hop hop!'), L('学小青蛙跳一跳～', 'Hopping like the frog~')]), 1.5);
    loop();
    return;
  }
  p.face = x >= p.x ? 1 : -1;
  p.next = 0;
  loop();
}

function planeOrigamiAct(data) {
  const act = typeof data.act === 'string' ? data.act : '';
  const x = Number(data.x), y = Number(data.y);
  if (act === 'frog_squashed') {
    if (now < planeSquashTipAt) return;
    const p = planeTarget(data.name, x, y);
    if (!p || p.grab || p.mode === 'held') return;
    planeSquashTipAt = now + 2.4;
    p.squash(0.93, 1.08);
    spawnFx('question', p.x, p.y - p.headH - 8, { glyph: '!' });
    spawnFx('sweat', p.x + p.face * p.half * 0.55, p.y - p.headH * 0.75, { dir: p.face });
    if (planeFree(p)) {
      p.then = p.chaseToy = p.meet = null;
      if (Number.isFinite(x)) p.face = x >= p.x ? 1 : -1;
      p.play(['crouch', 0.24], ['look', 0.85], ['idle', 1]);
    }
    const line = data.form === 'frog'
      ? any([L('哎呀踩扁小青蛙啦！', 'Oops squashed the frog!'), L('对不起我太重啦…', 'Sorry, too chubby...')])
      : data.form === 'boat'
        ? L('哎呀踩扁小纸船啦！', 'Oops flattened the paper boat!')
        : L('哎呀踩扁啦！', 'Oops stepped on it!');
    p.say(line, 1.6);
    p.next = 0;
    loop();
    return;
  }
  if (act === 'boat_splash') {
    if (now < planeSplashTipAt || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const near = pets
      .filter(p => !p.removed && !p.grab && p.mode !== 'gone' && p.mode !== 'held'
        && Math.hypot(p.x - x, (p.y - p.headH * 0.35) - y) <= 180)
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))
      .slice(0, 2);
    if (!near.length) return;
    planeSplashTipAt = now + 3.2;
    const first = near[0];
    spawnFx('splash', (first.x + x) * 0.5, first.y - 8, { dir: Number(data.dir) || first.face });
    for (const p of near) {
      p.squash(1.09, 0.92);
      if (planeFree(p)) {
        p.then = p.chaseToy = null;
        p.face = x >= p.x ? 1 : -1;
        p.play(['shake', 0.6], ['glad', 1.0], ['idle', 1]);
      }
      p.next = 0;
    }
    first.say(any([L('噗通！好凉快的水花～', 'Splash! Cool water~'), L('抖抖毛，水花溅到啦～', 'Shaking off the splash~')]), 1.6);
    loop();
    return;
  }
  if (now < planeOrigamiTipAt) return;
  if (act === 'rocket_launch') {
    const near = pets
      .filter(p => !p.removed && !p.grab && p.mode !== 'gone' && p.mode !== 'held'
        && (!Number.isFinite(x) || Math.hypot(p.x - x, p.y - (Number.isFinite(y) ? y : p.y)) <= 260))
      .sort((a, b) => (Number.isFinite(x) ? Math.abs(a.x - x) - Math.abs(b.x - x) : 0))
      .slice(0, 2);
    if (!near.length) return;
    planeOrigamiTipAt = now + 3.8;
    for (const p of near) {
      spawnFx('crown_pop', p.x, p.y - p.headH);
      if (planeFree(p)) {
        if (Number.isFinite(x)) p.face = x >= p.x ? 1 : -1;
        p.play(['look', 1.15], ['glad', 1.0], ['idle', 1]);
      }
      p.next = 0;
    }
    near[0].say(any([L('哇——纸火箭升空啦！', 'Whoa—paper rocket liftoff!'), L('飞向太空咯！', 'Blast off to space!')]), 1.7);
    loop();
    return;
  }
  const p = planeTarget(data.name, x, y);
  if (!p || p.grab || p.mode === 'held') return;
  if (act === 'crab_snip') {
    planeOrigamiTipAt = now + 3.2;
    p.squash(1.07, 0.94);
    spawnFx('spark', Number.isFinite(x) ? (p.x + x) * 0.5 : p.x, p.y - p.headH * 0.45, { dir: p.face });
    if (planeFree(p)) {
      if (Number.isFinite(x)) p.face = x >= p.x ? 1 : -1;
      p.play(['sitting', 0.25], ['glad', 0.95], ['idle', 1]);
    }
    p.say(any([L('小螃蟹别夹我鼻子～', 'Careful with those claws~'), L('咔嚓咔嚓，你好呀！', 'Snip-snip, hello!')]), 1.6);
  } else if (act === 'crab_dodge') {
    planeOrigamiTipAt = now + 3.0;
    p.squash(0.95, 1.05);
    spawnFx('question', p.x, p.y - p.headH - 8, { glyph: '?' });
    if (planeFree(p)) {
      if (Number.isFinite(x)) p.face = x >= p.x ? 1 : -1;
      p.play(['look', 0.9], ['idle', 1]);
    }
    p.say(L('横着跑得好快呀！', 'Scuttling so fast!'), 1.5);
  } else if (act === 'shuriken_spin') {
    planeOrigamiTipAt = now + 2.6;
    p.squash(1.13, 0.88);
    spawnFx('wind', p.x, p.y - p.headH * 0.65, { vx: (Number.isFinite(x) && x < p.x ? 1 : -1) * 520, vy: -80 });
    if (planeFree(p)) p.play(['crouch', 0.3], ['look', 0.85], ['idle', 1]);
    p.say(any([L('好险！飞镖急刹停住啦！', 'Whoa! Shuriken stopped inches away!'), L('耳边一阵旋风！', 'Whirlwind past my ear!')]), 1.6);
  } else if (act === 'crane_bless') {
    planeOrigamiTipAt = now + 4.5;
    p.squash(1.06, 0.95);
    const h = p.headPos();
    spawnFx('love', h.x, h.y, { combo: 4 });
    let regrew = false;
    if (!p.hasOrange && !p.stackRider) {
      p.restoreOrange();
      spawnFx('crown_pop', h.x, h.y);
      regrew = true;
    }
    if (planeFree(p)) p.play(['glad', 1.1], ['sit', 4.5]);
    p.say(regrew
      ? L('千纸鹤帮我变回橘子啦 ♥', 'Paper crane blessed my orange back ♥')
      : any([L('谢谢千纸鹤的祝福 ♥', 'Thanks for the crane blessing ♥'), L('心平气和，好运连连～', 'Peaceful vibes & good luck~')]), 1.9);
  } else return;
  p.next = 0;
  loop();
}

function receivePlane({ from, data }) {
  if (!canPeer || from !== 'paper-plane' || !data || typeof data !== 'object') return;
  now = time();
  if (data.t === 'bye') { setPlaneOnline(false); return; }
  paperPlaneSeenAt = now;
  if (data.t === 'hello') {
    planeFan = null;
    setPlaneOnline(true);
    sendPlane({ t: 'capy_ack' });
    return;
  }
  setPlaneOnline(true);
  const x = Number(data.x), y = Number(data.y);
  if (data.t === 'fan_state') {
    planeFan = data.on && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
    return;
  }
  if (!space || space.full) return;
  if (data.t === 'frog_leap' || data.t === 'origami_act') {
    if (space.saver || space.idle) return;
    if (data.t === 'frog_leap') return planeFrogLeap(data);
    return planeOrigamiAct(data);
  }
  if (data.t === 'wind_gust' || data.t === 'ring_bullseye' || data.t === 'ball_bounce') {
    if (space.saver || space.idle) return;
    if (data.t === 'wind_gust') return planeGust(Number(data.dir));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (data.t === 'ring_bullseye') return planeCheer(x, y, Number(data.combo));
    return returnPlaneBall(x, y);
  }
  if (data.t === 'drop_orange') {
    const vx = Number(data.vx) || 0, vy = Number(data.vy) || 80;
    if (space.saver || space.idle || ![x, y, vx, vy].every(Number.isFinite)) return;
    const toy = spawnOrange(x, y, vx, vy, true);
    if (!toy) return;
    sendPlane({ t: 'orange_accepted' });
    assignOranges(false, null, true);
    spawnFx('crown_pop', toy.x, toy.y);
    if (on('talk') && now >= planeDropTipAt) {
      const p = planeTarget(null, toy.x, toy.y);
      if (p) {
        planeDropTipAt = now + 4;
        p.say(L('天上掉橘子啦！谢谢小飞机～', 'Air-dropped orange! Thanks plane~'));
      }
    }
    wake();
    return;
  }
  if (data.t !== 'plane_land' && data.t !== 'bonk') return;
  const p = planeTarget(data.name, x, y);
  if (!p) return;
  if (data.t === 'plane_land') {
    p.paperHatUntil = now + 15;
    p.until = Math.max(p.until, now + 8);
    p.squash(1.06, 0.95);
    if (data.note) {
      const h = p.headPos();
      spawnFx('love', h.x, h.y);
    }
    if (on('talk') && now >= planeLandTipAt) {
      planeLandTipAt = now + 5;
      if (data.note) {
        const note = typeof data.noteText === 'string' ? safeText(data.noteText).trim() : '';
        if (note) {
          let snippet = '', length = 0;
          for (const c of note) {
            if (length++ === 24) { snippet += '…'; break; }
            snippet += c;
          }
          p.say(L(`纸条：「${snippet}」`, `Note: "${snippet}"`));
        } else p.say(L('小飞机送来纸条啦！', 'Plane delivered a note!'));
      } else if (p.stackHost) p.say(L('塔尖停机坪接住小飞机！', 'Tower helipad ready!'));
      else p.say(any([L('头顶停了架纸飞机～', 'A paper plane perched on my head~'), L('新折的纸帽子！', 'Nice paper hat!')]));
    }
  } else planeBonk(p, data);
  p.next = 0;
  loop();
}

const NAMES = { dock: 'Dock', bar: L('顶栏', 'Bar'), floor: L('底部', 'Floor'), win: L('窗顶', 'Win'), wall: L('屏边', 'Wall') };

const mouseCoords = ['near', 'enter', 'down', 'move', 'up'];
desk.on('layer', e => {
  now = time();
  if (mouseCoords.includes(e.type) && (!Number.isFinite(e.x) || !Number.isFinite(e.y))) {
    if (e.type !== 'up' || e.button !== 0) return;
    e = { name: e.name, type: 'cancel' };
  }
  const released = (e.type === 'up' && e.button === 0) || e.type === 'cancel';
  if (released) {
    capturedLayers.delete(e.name);
    if (caughtSlots.delete(e.name)) { setLayer(e.name, null); loop(); return; }
  }
  if (onsenActive && onsenPool && e.name === onsenPool.frontSlot) {
    if (e.type === 'down' && e.button === 0) capturedLayers.add(e.name);
    withScreen(onsenPool.scr, () => onsenMouseEvent(e));
    loop(); return;
  }
  for (const toy of toys) if (toy.slot === e.name) {
    if (e.type === 'down' && e.button === 0) capturedLayers.add(e.name);
    withScreen(toy.scr, () => toyMouseEvent(toy, e));
    loop(); return;
  }
  for (const p of pets) if (p.name === e.name) {
    if (e.type === 'down' && e.button === 0) capturedLayers.add(e.name);
    const prevAct = p.act, prevMode = p.mode, prevNext = p.next;
    withScreen(p.scr, () => p.mouseEvent(e));
    if (released && pets.length !== count()) herd();
    // 性能优化：鼠标日常滑动触发的 near 事件不盲目重置主循环定时器，仅在状态/视线帧变化或需近身避让时才重绘或唤醒
    if (e.type === 'near' && !p.grab && p.mode === prevMode && p.act === prevAct && p.next === prevNext) {
      if (p.at === 'bar' && p.mode === 'rest') {
        const wantTurn = p.barGaze && p.mouse && !p.then && (p.act === 'idle' || p.act === 'sit')
          && (p.mouse.x - p.x) * p.face < -56 && now - p.lastBarTurn >= 0.35;
        if (!wantTurn) {
          if (p.cell() !== p.paint.n) p.draw();
          return;
        }
      } else if (p.mode === 'rest' || p.mode === 'wallcling' || p.mode === 'stack') {
        const cellChanged = p.cell() !== p.paint.n;
        const chimeActive = p.stackRoot().chimeAmp > 0.15;
        if (cellChanged) p.draw();
        if (!chimeActive && (!on('dodge') || now - p.lastNearWake < 0.045)) return;
        p.lastNearWake = now;
      }
    }
    p.next = 0;
    loop();
    return;
  }
});

const PHYS_LABELS = [
  ['bouncy', L('Q弹', 'Bouncy')],
  ['normal', L('标准', 'Balanced')],
  ['soft', L('柔和', 'Soft')],
  ['off', L('基础', 'Basic')],
];
const FX_LABELS = [
  ['glass', L('玻璃', 'Glass'), '破玻璃'],
  ['comic', L('动漫', 'Anime')],
  ['pastel', L('星糖', 'Candy')],
  ['pixel', L('像素', 'Pixel')],
  ['minimal', L('极简', 'Clean'), 'Minimal'],
  ['off', L('关闭', 'Off')],
];
const HAT_LABELS = [
  ['none', L('原味', 'None'), 'Classic'],
  ['sprout', L('草芽', 'Leaf'), 'Sprout'],
  ['flower', L('樱花', 'Rose'), 'Sakura'],
  ['towel', L('毛巾', 'Towel')],
  ['crown', L('王冠', 'King'), 'Crown'],
  ['mix', L('混搭', 'Mix')],
];

desk.on('act', ({ act: a, text }) => {
  now = time();
  if (a === 'hat_cycle') {
    a = 'q:hat';
    text = HAT_MODES[(HAT_MODES.indexOf(hatMode()) + 1) % HAT_MODES.length];
  } else if (a.startsWith('hat:')) {
    const hatKey = a.slice(4);
    a = 'q:hat';
    text = hatKey;
  }
  if (a.startsWith('q:')) {
    const k = a.slice(2);
    let zone = 'free';
    if (k === 'floor_top' || k === 'dodge' || k === 'sfx' || k === 'music_dance' || k === 'multiscreen') setOpt(k, text === '1' ? '1' : '0');
    else if (k === 'count') {
      const n = Math.round(Number(text));
      if (!(n >= 1 && n <= 5)) return;
      const grew = n > pets.length;
      setOpt('count', n);
      herd(grew);
    }
    else if (k === 'pin_toggle') {
      if (text === '1') {
        const cur = petZone(picked) ?? petZone(pets[0]);
        zone = PIN_ZONES.includes(lastPinChoice) && lastPinChoice !== 'free'
          ? lastPinChoice
          : (cur ?? 'bar');
        setOpt('pin', zone);
        rememberPin(zone);
      } else {
        setOpt('pin', 'free');
      }
    }
    else {
      const autoLbl = space?.hz ? `${space.hz}Hz` : L('跟随屏幕', 'Auto');
      if (k === 'fps') {
        const v = text === '60' || text === '60 FPS' ? '60' : text === '30' || text === '30 FPS' ? '30' : (text === autoLbl || text === 'auto' || text === L('跟随屏幕', 'Auto') ? 'auto' : null);
        if (!v) return;
        setOpt(k, v);
      } else {
        const labels = k === 'physics' ? PHYS_LABELS : k === 'fx' ? FX_LABELS : k === 'hat' ? HAT_LABELS : null;
        const choice = labels?.find(option => option.includes(text));
        if (!choice) return;
        setOpt(k, choice[0]);
      }
    }
    if (fxMode() === 'off') clearAllFx(onsenActive && !!onsenPool);
    if (k === 'music_dance') syncSpectrum();
    if (k !== 'hat') settlePets(zone);
    wake();
    refreshMenu();
    panel();
    return;
  }
  if (a === 'pin_here') {
    const who = picked ?? pets[0];
    if (pinZone() !== 'free') {
      setOpt('pin', 'free');
      settlePets();
      who?.say(L('已取消固定，自由活动啦', 'Unpinned! Free roam'), 1.5);
    } else {
      const cur = petZone(who) ?? petZone(pets[0]);
      const fallback = PIN_ZONES.includes(lastPinChoice) && lastPinChoice !== 'free' ? lastPinChoice : 'bar';
      const zone = cur ?? fallback;
      setOpt('pin', zone);
      rememberPin(zone);
      settlePets(zone);
      who?.say(L(`已固定在${NAMES[zone]}`, `Pinned to ${NAMES[zone]}`), 1.5);
    }
    wake();
    refreshMenu();
    panel();
    return;
  }
  if (a.startsWith('go:')) {
    const dest = a.slice(3);
    if (PIN_ZONES.includes(dest) && dest !== 'free') {
      rememberPin(dest);
      if (pinZone() !== 'free') {
        setOpt('pin', dest);
        settlePets(dest, picked);
        refreshMenu();
      }
    }
    picked?.send(dest);
  }
  if (a.startsWith('all:')) {
    if (onsenActive) stopOnsenMode(false);
    const dest = a.slice(4);
    if (PIN_ZONES.includes(dest) && dest !== 'free') {
      rememberPin(dest);
      if (pinZone() !== 'free') {
        setOpt('pin', dest);
        settlePets();
        refreshMenu();
      }
    }
    for (const p of pets) p.send(dest);
  }
  if (a === 'feed') {
    fed += pets.length;
    desk.storage.set('fed', fed);
    playSfx('chirp', 0.22);
    for (const p of pets) p.eat();
  }
  if (a === 'throw') {
    const o = spawnOrange();
    if (o) {
      playSfx('pop', 0.22);
      const chased = assignOranges(true);
      if (!chased) pets[0]?.say(L('橘子掉下来啦', 'Orange incoming!'));
    }
  }
  if (a === 'juggle') { startJuggleChallenge(); return; }
  if (a === 'onsen') { toggleOnsenMode(); return; }
  if (a === 'gather') { gatherPets(); return; }
  if (a === 'stack') stackAll();
  if (a === 'call_plane' && !requestPlaneAirdrop(true)) return;
  if (a === 'settings') { desk.open(space?.hz ? ':settings:capybara' : ':settings'); return; }
  if (a === 'nap' && picked && (picked.mode === 'rest' || picked.mode === 'walk')) { picked.then = null; picked.nap(60); }
  wake();
  panel();
});

// 主程序没有单独的 Reset 事件，只在保存的设置有变化时发送整份值。
// 旧版忽略 def=，恢复默认时会选 lively、physics 的首项。
function isDefaultSnapshot(values) {
  const defaults = { count: '2', size: '112', pin: 'free', floor_top: '1', onbar: '1', onwin: '1',
    dodge: '1', fx: 'glass', fps: 'auto', talk: '1', creative: '1' };
  return (values.hat === undefined || values.hat === 'none')
    && (values.sfx === undefined || String(values.sfx) === '1')
    && (values.music_dance === undefined || String(values.music_dance) === '1')
    && (values.multiscreen === undefined || String(values.multiscreen) === '1')
    && Object.entries(defaults).every(([k, v]) => String(values[k]) === v)
    && ((String(values.lively) === '1' && values.physics === 'soft')
      || (typeof desk.set !== 'function' && String(values.lively) === '2.5' && values.physics === 'bouncy'));
}

desk.on('set', (changed = {}) => {
  now = time();
  spotsCache.clear();
  const prevRaw = String(quick.pin ?? lastSettings.pin ?? 'free');
  const prevPinned = PIN_ZONES.includes(prevRaw) ? prevRaw : 'free';
  const entries = Object.entries(changed);
  const echo = entries.some(([k, v]) => pendingSets.get(k)?.sent.has(String(v)));
  const reset = isDefaultSnapshot(changed) && !(echo && entries.every(([k, v]) => String(v) === String(lastSettings[k])));
  let dirty = false;
  for (const [k, v] of entries) {
    const pending = pendingSets.get(k);
    if (pending) {
      // jshost 在调用本回调之前已把回显写进 desk.settings。
      if (!reset && echo && String(v) !== lastSettings[k] && (pending.sent.has(String(v)) || String(v) === pending.before)) {
        desk.settings[k] = lastSettings[k];
        continue;
      }
      pendingSets.delete(k);
    }
    if (quick[k] !== undefined && (reset || String(v) !== String(lastSettings[k]))) { delete quick[k]; dirty = true; }
  }
  if (reset) {
    rememberPin(null);
    if (changed.hat === undefined && quick.hat !== undefined) { delete quick.hat; dirty = true; }
  }
  if (!dirty && entries.every(([k]) => String(desk.settings[k]) === String(lastSettings[k]))) return;
  lastSettings = { ...desk.settings };
  if (dirty) desk.storage.set('quick', quick);
  const pinned = pinZone();
  if (pinned !== 'free' && pinned !== prevPinned) rememberPin(pinned);
  if (fxMode() === 'off') clearAllFx(onsenActive && !!onsenPool);
  if (!on('creative')) {
    if (formation && !formation.manual) formation = null;
    for (const toy of toys) if (toy.grab) endLure(toy);
    stackPreview(null);
    if (onsenActive) stopOnsenMode(false);
    if (challengeActive) finishJuggleChallenge('off');
  }
  syncSpectrum();
  const grew = count() > pets.length && space != null;
  herd(grew);
  const radius = orangeRadius();
  for (const o of toys) if (o.r !== radius) {
    if (o.groundedAt != null) o.y += o.r - radius;
    o.r = radius;
    drawOrange(o, true);
  }
  settlePets(pinned !== prevPinned ? pinned : 'free');
  wake();
  refreshMenu();
  panel();
});
desk.on('show', () => {
  now = time();
  const was = paperPlaneOnline;
  syncPlaneAlive();
  if (was === paperPlaneOnline) panel();
});

function panel() {
  const autoLbl = space?.hz ? `${space.hz}Hz` : L('跟随屏幕', 'Auto');
  const fpsVal = fpsSetting() === '60' ? '60' : fpsSetting() === '30' ? '30' : autoLbl;
  const hzNote = space?.saver ? '30 FPS' : fpsSetting() === 'auto' ? (space?.hz ? `${space.hz} Hz` : '60 FPS') : `${fpsSetting()} FPS`;
  const physVal = PHYS_LABELS.find(([k]) => k === String(opt('physics', 'soft')))?.[1] ?? L('柔和', 'Soft');
  const fxVal = FX_LABELS.find(([k]) => k === fxMode())?.[1] ?? FX_LABELS[0][1];
  const hatVal = HAT_LABELS.find(([k]) => k === hatMode())[1];
  const front = ACTS.front[0], k = 140 / CELL.w, ph = +(CELL.h * k).toFixed(2);
  const preview = [frame(68, 0, 140, ph, front)];
  preview.push(...hatArt(petHat(0), 138 + FRUIT_CENTERS[front * 2] * k,
    (CELL.foot - FRUIT_CENTERS[front * 2 + 1]) * k, k, 0, true));
  const pinned = pinZone();
  const actions = [
    { tag: 'button', text: L('扔橘子', 'Toss'), act: 'throw', check: true },
    { tag: 'button', text: L('开饭', 'Feed'), act: 'feed' },
    { tag: 'button', text: L('颠球挑战', 'Juggle'), act: 'juggle', check: challengeActive },
    { tag: 'button', text: onsenActive ? L('结束泡汤', 'End bath') : L('温泉泡汤', 'Onsen'), act: 'onsen', check: onsenActive },
  ];
  if (pets.length >= 2) actions.push({ tag: 'button', text: L('叠罗汉', 'Stack'), act: 'stack' });
  actions.push({ tag: 'button', text: L('召集', 'Summon'), act: 'gather' });
  if (paperPlaneOnline) actions.push({ tag: 'button', text: L('呼叫空投', 'Call airdrop'), act: 'call_plane' });
  desk.panel([
    { tag: 'canvas', size: 122, w: 276, act: 'hat_cycle', draw: preview },
    { tag: 'row', text: L('吃橘子 / 颠球最高', 'Oranges / Best juggle'), right: `${fed} / ${bestJuggle}`, sub: L(`当前动画：${hzNote}`, `Animation: ${hzNote}`), icon: 'E734' },
    ...actions,
    { tag: 'title', text: L('叫它们去', 'Send them to') },
    ...Object.entries(NAMES).map(([k, text]) => ({ tag: 'cell', text, act: `all:${k}`, check: pinned === k })),
    {
      tag: 'switch',
      text: L('固定活动区域', 'Pin to zone'),
      sub: pinned === 'free'
        ? L('自由漫游，开启后留在所选区域', 'Free roam; turn on to stay in one zone')
        : L(`已固定：${NAMES[pinned]}（点上方或拖动可切换）`, `Pinned: ${NAMES[pinned]} (tap above or drag)`),
      check: pinned !== 'free',
      act: 'q:pin_toggle',
    },
    { tag: 'title', text: L('快捷设置', 'Quick settings') },
    { tag: 'select', text: L('养几只', 'Capybaras'), options: ['1', '2', '3', '4', '5'], value: String(count()), act: 'q:count' },
    ...(pinned === 'free' ? [{ tag: 'switch', text: L('有窗口时留在底部', 'Stay over apps'), check: on('floor_top'), act: 'q:floor_top' }] : []),
    { tag: 'switch', text: L('鼠标停留自动让开', 'Dodge idle cursor'), check: on('dodge'), act: 'q:dodge' },
    { tag: 'switch', text: L('听歌踩点律动', 'Groove to music'), check: on('music_dance'), act: 'q:music_dance' },
    { tag: 'switch', text: L('互动音效', 'Sound effects'), check: on('sfx'), act: 'q:sfx' },
    ...(screenList.length > 1 ? [{ tag: 'switch', text: L('多显示器自由串门', 'Multi-monitor roam'), check: on('multiscreen'), act: 'q:multiscreen' }] : []),
    { tag: 'select', text: L('物理手感', 'Physics'), options: PHYS_LABELS.map(([, t]) => t), value: physVal, act: 'q:physics' },
    { tag: 'select', text: L('特效风格', 'Effects'), options: FX_LABELS.map(([, t]) => t), value: fxVal, act: 'q:fx' },
    { tag: 'select', text: L('头顶装扮', 'Headwear'), options: HAT_LABELS.map(([, t]) => t), value: hatVal, act: 'q:hat' },
    { tag: 'select', text: L('动画帧率', 'Frame rate'), options: [autoLbl, '60', '30'], value: fpsVal, act: 'q:fps' },
    { tag: 'line' },
    { tag: 'row', text: L('完整插件设置', 'All settings'), right: L('大小、活跃度、全部开关', 'Size, energy & more'), icon: 'E713', open: space?.hz ? ':settings:capybara' : ':settings' },
  ]);
}

let menuZone = null;
function refreshMenu() {
  const pinned = pinZone();
  const curZone = petZone(picked) ?? petZone(pets[0]);
  menuZone = curZone;
  const zoneKeys = Object.keys(NAMES);
  const zoneIdx = zoneKeys.indexOf(pinned !== 'free' ? pinned : curZone);
  const nextZone = zoneKeys[(zoneIdx + 1) % zoneKeys.length];
  const hasCommands = typeof desk.commands?.register === 'function';
  desk.menu([
    ...(hasCommands ? [] : [
      { text: L('扔一颗橘子', 'Toss an orange'), act: 'throw' },
      { text: L('橘子颠球挑战', 'Orange juggle challenge'), act: 'juggle' },
      { text: onsenActive ? L('结束温泉泡汤', 'End onsen bath') : L('开启温泉泡汤', 'Start onsen bath'), act: 'onsen' },
      { text: L('召集到身边', 'Summon here'), act: 'gather' },
    ]),
    ...(paperPlaneOnline ? [{ text: L('呼叫纸飞机空投', 'Request a paper plane airdrop'), act: 'call_plane' }] : []),
    { text: L('直接开饭', 'Feed oranges'), act: 'feed' },
    { text: L('叠罗汉', 'Stack up'), act: 'stack' },
    { text: L('去睡觉', 'Take a nap'), act: 'nap' },
    { sep: true },
    {
      text: pinned === 'free'
        ? (curZone ? L(`固定在当前区域（${NAMES[curZone]}）`, `Pin here (${NAMES[curZone]})`) : L('固定在当前区域', 'Pin to current zone'))
        : L(`取消固定（当前：${NAMES[pinned]}）`, `Unpin (${NAMES[pinned]})`),
      act: 'pin_here',
    },
    {
      text: L('叫它们去', 'Send them to'),
      act: `go:${nextZone}`,
      items: Object.entries(NAMES).map(([k, t]) => ({
        text: t,
        check: pinned === k,
        act: `go:${k}`,
      })),
    },
    {
      text: L('头顶装扮', 'Headwear'),
      act: 'hat_cycle',
      items: HAT_LABELS.map(([k, t]) => ({
        text: t,
        check: hatMode() === k,
        act: `hat:${k}`,
      })),
    },
  ]);
}

desk.bar({ icon: 'E99A', text: '' });
refreshMenu();
herd();
panel();
initApi12Features();
if (canPeer) {
  desk.on('peer', receivePlane);
  sendPlane({ t: 'capy_ack' });
}

function sanitizeScreen(sc) {
  if (!sc || !Number.isFinite(sc.w) || !Number.isFinite(sc.h) || sc.w <= 0 || sc.h <= 0) return null;
  const dock = validRect(sc.dock)
    ? {
        ...sc.dock,
        items: Array.isArray(sc.dock.items) ? sc.dock.items.filter(validRect) : undefined,
        plate: validRect(sc.dock.plate) ? sc.dock.plate : undefined,
      }
    : null;
  const bar = validRect(sc.bar)
    ? {
        ...sc.bar,
        items: (sc.bar.items ?? []).filter(i => Number.isFinite(i?.x) && Number.isFinite(i.w)),
        parts: Array.isArray(sc.bar.parts) ? sc.bar.parts.filter(validRect) : undefined,
      }
    : null;
  const clean = {
    ...sc,
    hz: Number.isFinite(sc.hz) && sc.hz > 0 ? sc.hz : undefined,
    bar,
    dock,
    island: validRect(sc.island) ? sc.island : null,
    windows: (sc.windows ?? []).filter(validRect),
  };
  clean._boxes = layoutBoxes(clean);
  return clean;
}

desk.on('space', s => {
  const cleanHome = sanitizeScreen(s);
  if (!cleanHome) return;
  const rawScreens = Array.isArray(s.screens) ? s.screens : [];
  const nextList = [];
  const nextMap = new Map();
  let nextHomeId = '';
  for (const rs of rawScreens) {
    const cs = sanitizeScreen(rs);
    if (!cs) continue;
    if (cs.home) nextHomeId = cs.id || '';
    nextList.push(cs);
    if (cs.id) nextMap.set(cs.id, cs);
  }
  homeScreenId = nextHomeId;
  screenList = nextList.length ? nextList : [cleanHome];
  screensById = nextMap;
  // 记忆各屏底部 Dock 区间，用于自动隐藏 Dock 时温泉提前避开正中央触发区
  for (const sc of screenList) {
    if (sc.dock?.pos === 0 && sc._boxes?.dockBox) {
      const db = sc._boxes.dockBox;
      lastDockByScr.set(normScr(sc.id), { l: db.l, r: db.r, y: db.t });
    }
  }
  s = cleanHome;
  const first = !space;
  const hadDock = !!space?.dock;
  const wasIdle = !!space?.idle;
  const powerChanged = space?.saver !== s.saver || space?.idle !== s.idle || space?.full !== s.full;
  const hzChanged = space?.hz !== s.hz;
  space = s;
  spaceSeq++;
  spaceBoxes = s._boxes;
  spotsCache.clear();
  now = time();
  // 若副屏拔掉或进入全屏，把副屏上的水豚/橘子平安迁回主屏
  if (!first) {
    for (const p of pets) {
      if (p.scr && (!screensById.has(p.scr) || screenOf(p.scr).full)) {
        p.scr = '';
        p.x = clamp(p.x, p.half + 12, Math.max(p.half + 12, s.w - p.half - 12));
        p.y = clamp(p.y, barBottom(s) + p.headH + 8, floorY(s));
        p.places = spots(s, p.fullK);
        p.settle();
      }
    }
    for (const o of toys) {
      if (o.scr && (!screensById.has(o.scr) || screenOf(o.scr).full)) {
        o.scr = '';
        o.x = clamp(o.x, o.r + 12, Math.max(o.r + 12, s.w - o.r - 12));
        o.y = clamp(o.y, barBottom(s) + o.r + 8, floorY(s) - o.r);
      }
    }
  }
  // 自动隐藏 Dock 突然升起：仅在自由或固定 Dock 模式把底部水豚像蹦床一样弹空翻直上 Dock 顶板（固定底部时绝不误拽上 Dock）
  const pinnedNow = pinZone();
  const dockPopped = !first && !powerChanged && !hadDock && !!s.dock && s.dock.pos === 0 && !s.full && !s.saver && !s.idle && playfulPhysics()
    && (pinnedNow === 'free' || pinnedNow === 'dock');
  const poppedPets = new Set();
  if (dockPopped) {
    for (const p of pets) {
      if (p.inOnsen && onsenActive && onsenPool && onsenPool.at === 'floor' && sameScr(p, onsenPool)) continue;
      if (p.scr || p.at !== 'floor' || (p.mode !== 'rest' && p.mode !== 'walk') || p.grab || p.stackHost) continue;
      if (p.x < s.dock.x - p.half || p.x > s.dock.x + s.dock.w + p.half) continue;
      p.places = spots(s, p.fullK);
      const dockSpot = p.places.find(q => q.at === 'dock' && inside(q, clamp(p.x, q.l, q.r)));
      if (!dockSpot) continue;
      poppedPets.add(p);
      if (p.stackRider) {
        p.landTower(p.tower(), dockSpot.y);
      } else {
        const toX = p.spotSlot(dockSpot, p.x, 1.04);
        const from = { x: p.x, y: p.y }, to = { x: toX, y: dockSpot.y };
        p.trip = { from, to, h: 64, p: dockSpot, k: p.k, t: now, dur: 0.46, backflip: -p.face };
        Object.assign(p, { mode: 'hop', act: 'hop', since: now, back: false, plan: [], then: null, next: 0 });
        spawnFx('slam', p.x, p.y, { hard: false, scr: p.scr });
        p.say(pickLine('dock_pop', [L('哇！地板弹起来啦！', 'Whoa! Floor popped up!'), L('免费蹦床直达 Dock！', 'Free trampoline up to Dock!')]), 1.6, 'happy');
      }
    }
  }
  for (const p of pets) {
    if (poppedPets.has(p)) continue;
    withScreen(p.scr, () => {
      const m = p.mode, t = p.trip;
      p.settle();
      if (p.mode !== m || p.trip !== t || first || powerChanged) p.next = 0;
    });
  }
  // 暂离归来（idle: true -> false）：睡成一排的水豚陆续伸懒腰抖毛迎客
  if (wasIdle && !s.idle && !s.full && !s.saver && on('creative')) {
    let greeted = false;
    for (const p of pets) {
      if (p.removed || p.grab || p.stackHost || p.stackRider || p.mode !== 'rest') continue;
      p.play(['lie', undefined, true], ['shake'], ['glad', 1.2], ['idle', 1]);
      p.next = 0;
      if (!greeted) {
        greeted = true;
        playSfx('chirp', 0.22);
        p.say(pickLine('welcome_back', [L('回来啦！伸个懒腰继续陪你～', 'Welcome back! Big stretch~'), L('睡饱啦，喝口水歇会儿吧', 'Good nap! Grab some water~')]), 2.6, 'happy');
      }
    }
  }
  if (onsenActive && !s.full) syncOnsenLayout();
  if (powerChanged) syncSpectrum();
  if (first) pets[0]?.say(L('来了', "I'm here"));
  if (first || hzChanged || powerChanged) panel();
  loop();
});
