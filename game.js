'use strict';

/* =========================================================================
   坦克大战 · Battle City —— 纯 Canvas 实现
   单文件游戏逻辑（配合 index.html 使用）
   ========================================================================= */

/* ============================ 常量 ============================ */
const COLS = 13, ROWS = 13;          // 13 x 13 个方块
const BLOCK = 16;                    // 每个方块 16px（逻辑坐标）
const SCALE = 3;                     // 放大倍数
const GW = COLS * BLOCK;             // 逻辑宽 208
const GH = ROWS * BLOCK;             // 逻辑高 208

const DIR_UP = 0, DIR_RIGHT = 1, DIR_DOWN = 2, DIR_LEFT = 3;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

const ENEMY_SCORES = [100, 200, 300, 400];
const ENEMY_COLORS = ['#c0c0c0', '#7fa8d0', '#6fae5c', '#c79ad0'];
const ENEMY_SPEED  = [0.9, 1.7, 0.7, 1.2];
const ENEMY_HP     = [1, 1, 3, 1];

const PLAYER_X = 4 * BLOCK;
const PLAYER_Y = 12 * BLOCK;
const SPAWNS = [[0, 0], [6 * BLOCK, 0], [12 * BLOCK, 0]];
const MAX_ENEMIES_ON_SCREEN = 4;
const ENEMIES_PER_LEVEL = 20;

/* ============================ 关卡地图 ============================ */
/* 字符含义：
   .  空地        #  砖墙（可破坏）
   @  钢板（不可破坏，满级子弹可破坏）  ~  水域（坦克不能过，子弹可过）
   %  树林（可隐藏坦克，子弹可过）      E  基地鹰旗（被摧毁即失败）
*/
const LEVELS = [
  [
    ".............",
    ".............",
    ".#.#.#.#.#.#.",
    ".#.#.#.#.#.#.",
    ".#.#.#.#.#.#.",
    ".#.#.#.#.#.#.",
    ".....%%%.....",
    ".#.#.#.#.#.#.",
    ".#.#.#.#.#.#.",
    ".#.#.#.#.#.#.",
    ".#.#.#.#.#.#.",
    ".....#.#.....",
    ".....#E#.....",
  ],
  [
    ".............",
    ".@...@...@...",
    ".#.#.#.#.#.#.",
    ".#.#.#.#.#.#.",
    ".#...~...#...",
    ".#.#.#.#.#.#.",
    "..%%%...%%%..",
    ".#.#.#.#.#.#.",
    ".#...~...#...",
    ".#.#.#.#.#.#.",
    ".#.#.#.#.#.#.",
    ".....#.#.....",
    ".....#E#.....",
  ],
  [
    ".............",
    ".#.#.#.#.#.#.",
    ".#.......#.#.",
    ".#.~.~.~.#.#.",
    ".#.......#.#.",
    ".#.#.#.#.#.#.",
    ".....%%%.....",
    ".#.#.#.#.#.#.",
    ".#.#.#.#.#.#.",
    ".#...@...#.#.",
    ".#.#.#.#.#.#.",
    ".....#.#.....",
    ".....#E#.....",
  ],
];

/* ============================ DOM ============================ */
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;
ctx.scale(SCALE, SCALE);

const $score = document.getElementById('score');
const $hiscore = document.getElementById('hiscore');
const $lives = document.getElementById('lives');
const $enemies = document.getElementById('enemies');
const $stageLabel = document.getElementById('stageLabel');
const $startScreen = document.getElementById('startScreen');
const $pauseScreen = document.getElementById('pauseScreen');
const $clearScreen = document.getElementById('clearScreen');
const $gameoverScreen = document.getElementById('gameoverScreen');
const $finalScore = document.getElementById('finalScore');
const $clearScore = document.getElementById('clearScore');

/* ============================ 音效 ============================ */
let audioCtx = null;
let muted = false;
function ensureAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
  }
}
function beep(freq, dur, type, vol) {
  if (muted || !audioCtx) return;
  try {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type || 'square';
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.04, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur);
  } catch (e) {}
}
const playShoot   = () => beep(240, 0.08, 'square', 0.03);
const playHit     = () => beep(140, 0.09, 'sawtooth', 0.05);
const playExplode = () => beep(75, 0.4, 'sawtooth', 0.09);
const playPowerup = () => { beep(660, 0.14, 'square', 0.05); setTimeout(() => beep(990, 0.16, 'square', 0.05), 110); };
const playStart   = () => beep(440, 0.18, 'square', 0.05);

/* ============================ 状态 ============================ */
let state = 'start';               // start | playing | paused | clear | gameover
let score = 0;
let hiscore = 0;
let lives = 2;                     // 备用生命数（加上当前共 3 条）
let currentLevel = 0;
let map = [];                      // 二维字符数组
let baseAlive = true;
let baseX = 0, baseY = 0;          // 基地鹰旗所在方块坐标
let frame = 0;                     // 动画帧计数

let enemies = [];                  // 屏幕上的敌军
let bullets = [];                  // 所有子弹
let powerups = [];                 // 掉落道具
let particles = [];                // 爆炸粒子

let spawned = 0;                   // 本关已生成敌军数
let destroyed = 0;                 // 本关已消灭敌军数
let spawnTimer = 0;                // 生成倒计时
let clearTimer = 0;                // 过关/死亡过渡倒计时
let respawnTimer = 0;

const player = {
  x: PLAYER_X, y: PLAYER_Y, dir: DIR_UP, speed: 1.6,
  alive: true, reload: 0, power: 0, shield: 0,
};

/* ============================ 工具 ============================ */
function loadHiscore() {
  try { hiscore = parseInt(localStorage.getItem('tankbattle_hiscore') || '0', 10) || 0; } catch (e) { hiscore = 0; }
}
function saveHiscore() {
  try { localStorage.setItem('tankbattle_hiscore', String(hiscore)); } catch (e) {}
}
function fmt(n) { return String(n).padStart(6, '0'); }

function shade(hex, amt) {
  // 简单颜色明暗调整（支持 #rrggbb）
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) + amt, g = ((n >> 8) & 0xff) + amt, b = (n & 0xff) + amt;
  r = Math.max(0, Math.min(255, r));
  g = Math.max(0, Math.min(255, g));
  b = Math.max(0, Math.min(255, b));
  return `rgb(${r},${g},${b})`;
}

function overlap(ax, ay, aw, ah, bx, by, bw, bh) {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

/* ============================ 碰撞检测 ============================ */
function tileChar(tx, ty) {
  if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return 'X'; // 边界
  return map[ty][tx];
}
function isSolidTile(c) {
  return c === '#' || c === '@' || c === '~' || c === 'E';
}
// 16x16 的坦克盒子是否与实体方块/边界重叠
function boxCollides(x, y) {
  const x1 = Math.floor(x / BLOCK), y1 = Math.floor(y / BLOCK);
  const x2 = Math.floor((x + BLOCK - 1) / BLOCK), y2 = Math.floor((y + BLOCK - 1) / BLOCK);
  return isSolidTile(tileChar(x1, y1)) || isSolidTile(tileChar(x2, y1)) ||
         isSolidTile(tileChar(x1, y2)) || isSolidTile(tileChar(x2, y2));
}
// 是否与其它坦克重叠
function tankOverlap(self, x, y) {
  if (self !== player && player.alive && overlap(x, y, 16, 16, player.x, player.y, 16, 16)) return true;
  for (const e of enemies) {
    if (e !== self && e.alive && overlap(x, y, 16, 16, e.x, e.y, 16, 16)) return true;
  }
  return false;
}

/* ============================ 实体 ============================ */
function makeEnemy(x, y, type) {
  return {
    x, y, dir: DIR_DOWN, type,
    speed: ENEMY_SPEED[type], hp: ENEMY_HP[type], color: ENEMY_COLORS[type],
    alive: true, thinkTimer: 40 + Math.random() * 80, shootTimer: 60 + Math.random() * 120,
    spawnFlash: 90, reload: 0,
  };
}

function playerMaxBullets() { return 1 + player.power; }          // 1..4
function playerReload()     { return [18, 14, 11, 8][player.power]; }
function playerPierce()     { return player.power >= 3; }         // 满级可击穿钢板

function fireBullet(owner, fromPlayer) {
  if (!owner.alive) return;
  if (fromPlayer && owner.reload > 0) return;
  const max = fromPlayer ? playerMaxBullets() : 1;
  let count = 0;
  for (const b of bullets) if (b.owner === owner) count++;
  if (count >= max) return;

  const cx = owner.x + 8, cy = owner.y + 8;
  bullets.push({
    x: cx + DX[owner.dir] * 9 - 3,
    y: cy + DY[owner.dir] * 9 - 3,
    dir: owner.dir,
    fromPlayer,
    owner,
    speed: fromPlayer ? 4 : 3.5,
    power: fromPlayer ? player.power : 0,
    alive: true,
  });
  if (fromPlayer) owner.reload = playerReload();
  playShoot();
}

/* ============================ 移动 ============================ */
function moveForward(t, dt) {
  let moved = false;
  const steps = Math.round(t.speed * dt);
  for (let i = 0; i < steps; i++) {
    const nx = t.x + DX[t.dir], ny = t.y + DY[t.dir];
    if (boxCollides(nx, ny) || tankOverlap(t, nx, ny)) break;
    t.x = nx; t.y = ny; moved = true;
  }
  return moved;
}
function tryTurn(t, dir) {
  if (dir === t.dir) return true;
  const horiz = (dir === DIR_LEFT || dir === DIR_RIGHT);
  const nx = horiz ? t.x : Math.round(t.x / 8) * 8;
  const ny = horiz ? Math.round(t.y / 8) * 8 : t.y;
  if (!boxCollides(nx, ny) && !tankOverlap(t, nx, ny)) {
    t.x = nx; t.y = ny; t.dir = dir; return true;
  }
  return false;
}

/* ============================ 输入 ============================ */
const held = [];   // 按住的移动方向（按下顺序）
let fireHeld = false;

function pushDir(dir) { if (!held.includes(dir)) held.push(dir); }
function popDir(dir) { const i = held.indexOf(dir); if (i >= 0) held.splice(i, 1); }

const KEYMAP = {
  ArrowUp: DIR_UP, KeyW: DIR_UP,
  ArrowRight: DIR_RIGHT, KeyD: DIR_RIGHT,
  ArrowDown: DIR_DOWN, KeyS: DIR_DOWN,
  ArrowLeft: DIR_LEFT, KeyA: DIR_LEFT,
};

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' || e.code === 'ArrowRight') e.preventDefault();
  ensureAudio();
  if (KEYMAP[e.code] !== undefined) pushDir(KEYMAP[e.code]);
  if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyK') fireHeld = true;
  if (e.code === 'Enter') { if (state === 'start' || state === 'gameover') startGame(); }
  if (e.code === 'KeyP') togglePause();
  if (e.code === 'KeyM') { muted = !muted; }
});
window.addEventListener('keyup', (e) => {
  if (KEYMAP[e.code] !== undefined) popDir(KEYMAP[e.code]);
  if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyK') fireHeld = false;
});

// 触屏 / 鼠标按钮
document.querySelectorAll('[data-dir]').forEach((btn) => {
  const dir = parseInt(btn.dataset.dir, 10);
  btn.addEventListener('pointerdown', (e) => { e.preventDefault(); ensureAudio(); pushDir(dir); });
  btn.addEventListener('pointerup', () => popDir(dir));
  btn.addEventListener('pointerleave', () => popDir(dir));
});
document.getElementById('fireBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); ensureAudio(); fireHeld = true; });
document.getElementById('fireBtn').addEventListener('pointerup', () => { fireHeld = false; });

document.getElementById('startBtn').addEventListener('click', startGame);
document.getElementById('restartBtn').addEventListener('click', startGame);

/* ============================ 流程控制 ============================ */
function startGame() {
  ensureAudio();
  playStart();
  score = 0;
  lives = 2;
  currentLevel = 0;
  loadHiscore();
  loadLevel(0);
  state = 'playing';
  $startScreen.classList.add('hidden');
  $gameoverScreen.classList.add('hidden');
  updateHUD();
}

function loadLevel(idx) {
  currentLevel = idx;
  const levelDef = LEVELS[idx % LEVELS.length];
  map = levelDef.map((row) => row.split(''));
  enemies = [];
  bullets = [];
  powerups = [];
  particles = [];
  spawned = 0;
  destroyed = 0;
  spawnTimer = 60;
  clearTimer = 0;
  respawnTimer = 0;
  baseAlive = true;
  // 找到基地鹰旗位置
  for (let ty = 0; ty < ROWS; ty++) {
    for (let tx = 0; tx < COLS; tx++) {
      if (map[ty][tx] === 'E') { baseX = tx; baseY = ty; }
    }
  }
  respawnPlayer(true);
  $stageLabel.textContent = 'STAGE ' + (idx + 1);
  updateHUD();
}

function respawnPlayer(withShield) {
  player.x = PLAYER_X; player.y = PLAYER_Y; player.dir = DIR_UP;
  player.alive = true; player.reload = 0; player.power = 0;
  player.shield = withShield ? 150 : 0;
}

function togglePause() {
  if (state === 'playing') { state = 'paused'; $pauseScreen.classList.remove('hidden'); }
  else if (state === 'paused') { state = 'playing'; $pauseScreen.classList.add('hidden'); }
}

function gameOver() {
  state = 'gameover';
  if (score > hiscore) { hiscore = score; saveHiscore(); }
  $finalScore.textContent = '得分 SCORE  ' + score;
  $gameoverScreen.classList.remove('hidden');
  updateHUD();
}

function levelClear() {
  state = 'clear';
  $clearScore.textContent = '得分 SCORE  ' + score;
  $clearScreen.classList.remove('hidden');
  clearTimer = 140;
  playStart();
}

/* ============================ 生成敌军 ============================ */
function pickType() {
  const r = Math.random();
  if (currentLevel >= 2) {
    if (r < 0.22) return 2;   // 重甲
    if (r < 0.38) return 3;   // 精英
  }
  if (r < 0.5) return 1;      // 快速
  return 0;                   // 普通
}
function spawnEnemy() {
  for (const p of SPAWNS) {
    let occupied = false;
    if (player.alive && overlap(p[0], p[1], 16, 16, player.x, player.y, 16, 16)) occupied = true;
    if (!occupied) for (const e of enemies) if (e.alive && overlap(p[0], p[1], 16, 16, e.x, e.y, 16, 16)) { occupied = true; break; }
    if (!occupied) {
      enemies.push(makeEnemy(p[0], p[1], pickType()));
      spawned++;
      return true;
    }
  }
  return false;
}

/* ============================ 道具 ============================ */
function maybeDropPowerup(e) {
  if (Math.random() > 0.25) return;
  const type = Math.floor(Math.random() * 4); // 0星 1盾 2命 3炸弹
  powerups.push({ x: Math.floor(e.x / BLOCK) * BLOCK, y: Math.floor(e.y / BLOCK) * BLOCK, type, ttl: 900, blink: 0 });
}
function applyPowerup(p) {
  playPowerup();
  if (p.type === 0) { player.power = Math.min(3, player.power + 1); }
  else if (p.type === 1) { player.shield = Math.max(player.shield, 600); }
  else if (p.type === 2) { lives = Math.min(5, lives + 1); }
  else if (p.type === 3) { // 炸弹：消灭所有在场敌军
    for (const e of enemies) if (e.alive) { e.alive = false; destroyed++; score += ENEMY_SCORES[e.type]; }
    addParticles(GW / 2, GH / 2, '#fff');
    playExplode();
  }
  updateHUD();
}

/* ============================ 爆炸粒子 ============================ */
function addParticles(x, y, color) {
  for (let i = 0; i < 8; i++) {
    particles.push({
      x, y, color,
      vx: (Math.random() - 0.5) * 3, vy: (Math.random() - 0.5) * 3,
      life: 18 + Math.random() * 12,
    });
  }
}

/* ============================ 更新 ============================ */
function update(dt) {
  frame++;

  // 过关过渡
  if (state === 'clear') {
    clearTimer -= dt;
    if (clearTimer <= 0) {
      $clearScreen.classList.add('hidden');
      loadLevel((currentLevel + 1) % LEVELS.length);
      state = 'playing';
    }
    return;
  }

  // 玩家重生过渡
  if (respawnTimer > 0) {
    respawnTimer -= dt;
    if (respawnTimer <= 0) respawnPlayer(true);
  }

  /* ---- 玩家 ---- */
  if (player.alive) {
    if (player.reload > 0) player.reload -= dt;
    if (player.shield > 0) player.shield -= dt;
    const want = held.length ? held[held.length - 1] : -1;
    if (want >= 0) {
      if (player.dir === want) {
        moveForward(player, dt);
      } else if (tryTurn(player, want)) {
        moveForward(player, dt);
      } else if (held.includes(player.dir)) {
        moveForward(player, dt);
      }
    }
    if (fireHeld) fireBullet(player, true);
  }

  /* ---- 敌军 AI ---- */
  for (const e of enemies) {
    if (!e.alive) continue;
    if (e.spawnFlash > 0) e.spawnFlash -= dt;
    if (e.reload > 0) e.reload -= dt;

    e.thinkTimer -= dt;
    if (e.thinkTimer <= 0) {
      e.thinkTimer = 50 + Math.random() * 100;
      if (Math.random() < 0.6) tryTurn(e, Math.floor(Math.random() * 4));
    }
    if (!moveForward(e, dt)) tryTurn(e, Math.floor(Math.random() * 4));

    e.shootTimer -= dt;
    if (e.shootTimer <= 0) {
      e.shootTimer = 80 + Math.random() * 120;
      fireBullet(e, false);
    }
  }

  /* ---- 子弹 ---- */
  updateBullets();

  /* ---- 敌军生成 ---- */
  spawnTimer -= dt;
  if (spawnTimer <= 0 && spawned < ENEMIES_PER_LEVEL && enemies.filter(e => e.alive).length < MAX_ENEMIES_ON_SCREEN) {
    spawnEnemy();
    spawnTimer = 140;
  }

  /* ---- 道具 ---- */
  for (const p of powerups) {
    p.ttl -= dt;
    if (player.alive && overlap(player.x, player.y, 16, 16, p.x, p.y, 16, 16)) {
      applyPowerup(p); p.ttl = 0;
    }
  }
  powerups = powerups.filter(p => p.ttl > 0);

  /* ---- 粒子 ---- */
  for (const p of particles) { p.x += p.vx; p.y += p.vy; p.life -= dt; }
  particles = particles.filter(p => p.life > 0);

  /* ---- 判定过关 ---- */
  if (destroyed >= ENEMIES_PER_LEVEL && state === 'playing') levelClear();

  updateHUD();
}

function updateBullets() {
  for (const b of bullets) {
    if (!b.alive) continue;
    const steps = Math.round(b.speed * 1); // 子弹按固定步长推进，避免穿透
    for (let i = 0; i < steps && b.alive; i++) {
      b.x += DX[b.dir]; b.y += DY[b.dir];

      // 与方块碰撞
      const tile = bulletTileAt(b);
      if (tile === '#') { destroyBrick(b); b.alive = false; playHit(); break; }
      if (tile === '@') {
        if (b.fromPlayer && b.power >= 3) destroySteel(b);
        b.alive = false; playHit(); break;
      }
      if (tile === 'E') { destroyEagle(); b.alive = false; break; }
      if (tile === 'X') { b.alive = false; break; }

      // 与坦克碰撞
      if (b.fromPlayer) {
        for (const e of enemies) {
          if (!e.alive) continue;
          if (overlap(b.x, b.y, 6, 6, e.x, e.y, 16, 16)) { hitEnemy(e, b); b.alive = false; break; }
        }
      } else {
        if (player.alive && overlap(b.x, b.y, 6, 6, player.x, player.y, 16, 16)) { hitPlayer(); b.alive = false; break; }
      }
    }
  }
  bullets = bullets.filter(b => b.alive);
}

function bulletTileAt(b) {
  const pts = [[b.x, b.y], [b.x + 5, b.y], [b.x, b.y + 5], [b.x + 5, b.y + 5]];
  for (const p of pts) {
    const tx = Math.floor(p[0] / BLOCK), ty = Math.floor(p[1] / BLOCK);
    const c = tileChar(tx, ty);
    if (c === '#' || c === '@' || c === 'E' || c === 'X') return c;
  }
  return null;
}
function destroyBrick(b) {
  const tx = Math.floor((b.x + 3) / BLOCK), ty = Math.floor((b.y + 3) / BLOCK);
  if (tileChar(tx, ty) === '#') { map[ty][tx] = '.'; score += 5; addParticles(tx * BLOCK + 8, ty * BLOCK + 8, '#c05a38'); }
}
function destroySteel(b) {
  const tx = Math.floor((b.x + 3) / BLOCK), ty = Math.floor((b.y + 3) / BLOCK);
  if (tileChar(tx, ty) === '@') { map[ty][tx] = '.'; score += 10; addParticles(tx * BLOCK + 8, ty * BLOCK + 8, '#c8c8c8'); }
}
function destroyEagle() {
  if (!baseAlive) return;
  baseAlive = false;
  map[baseY][baseX] = '.';
  addParticles(baseX * BLOCK + 8, baseY * BLOCK + 8, '#e8b830');
  addParticles(baseX * BLOCK + 8, baseY * BLOCK + 8, '#ff5555');
  playExplode();
  gameOver();
}

function hitEnemy(e, b) {
  e.hp -= (b.power >= 3 ? 2 : 1);
  if (e.hp <= 0) {
    e.alive = false;
    destroyed++;
    score += ENEMY_SCORES[e.type];
    addParticles(e.x + 8, e.y + 8, e.color);
    playExplode();
    maybeDropPowerup(e);
  } else {
    playHit();
  }
}

function hitPlayer() {
  if (player.shield > 0 || respawnTimer > 0) { playHit(); return; }
  player.alive = false;
  lives--;
  addParticles(player.x + 8, player.y + 8, '#f7d51d');
  playExplode();
  updateHUD();
  if (lives < 0) { gameOver(); }
  else { respawnTimer = 90; }
}

/* ============================ 渲染 ============================ */
function render() {
  ctx.clearRect(0, 0, GW, GH);
  ctx.fillStyle = '#0b0b0b';
  ctx.fillRect(0, 0, GW, GH);

  drawTiles();
  drawEagle();
  drawPowerups();
  drawTanks();
  drawBullets();
  drawParticles();
  drawTrees();
}

function drawTiles() {
  for (let ty = 0; ty < ROWS; ty++) {
    for (let tx = 0; tx < COLS; tx++) {
      const c = map[ty][tx];
      const x = tx * BLOCK, y = ty * BLOCK;
      if (c === '#') drawBrick(x, y);
      else if (c === '@') drawSteel(x, y);
      else if (c === '~') drawWater(x, y);
    }
  }
}
function drawBrick(x, y) {
  ctx.fillStyle = '#6e2c1a';
  ctx.fillRect(x, y, 16, 16);
  ctx.fillStyle = '#b8522f';
  ctx.fillRect(x + 1, y + 1, 14, 5);
  ctx.fillRect(x + 1, y + 7, 6, 4);
  ctx.fillRect(x + 9, y + 7, 6, 4);
  ctx.fillRect(x + 1, y + 12, 14, 3);
  ctx.fillStyle = '#e0784a';
  ctx.fillRect(x + 1, y + 1, 14, 1);
}
function drawSteel(x, y) {
  ctx.fillStyle = '#7a7a7a';
  ctx.fillRect(x, y, 16, 16);
  ctx.fillStyle = '#c8c8c8';
  ctx.fillRect(x + 1, y + 1, 14, 14);
  ctx.fillStyle = '#8a8a8a';
  ctx.fillRect(x + 4, y + 4, 8, 8);
  ctx.fillStyle = '#e8e8e8';
  ctx.fillRect(x + 4, y + 4, 8, 2);
}
function drawWater(x, y) {
  ctx.fillStyle = '#143c78';
  ctx.fillRect(x, y, 16, 16);
  ctx.fillStyle = '#2a6ac0';
  const w = Math.floor(frame / 20) % 2;
  ctx.fillRect(x + (w ? 2 : 0), y + 2, 12, 2);
  ctx.fillRect(x + (w ? 4 : 2), y + 7, 12, 2);
  ctx.fillRect(x + (w ? 1 : 3), y + 12, 12, 2);
}

function drawEagle() {
  if (!baseAlive) {
    // 基地被毁：残骸
    ctx.fillStyle = '#3a3a3a';
    ctx.fillRect(baseX * BLOCK, baseY * BLOCK, 16, 16);
    ctx.fillStyle = '#555';
    ctx.fillRect(baseX * BLOCK + 2, baseY * BLOCK + 3, 12, 10);
    return;
  }
  const x = baseX * BLOCK, y = baseY * BLOCK;
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(x, y, 16, 16);
  ctx.fillStyle = '#e8b830';
  ctx.fillRect(x + 2, y + 4, 12, 8);          // 鹰身
  ctx.fillRect(x + 5, y + 2, 6, 3);           // 头
  ctx.fillStyle = '#8a6a10';
  ctx.fillRect(x + 7, y + 3, 1, 1);           // 眼
  ctx.fillStyle = '#c79a28';
  ctx.fillRect(x + 3, y + 6, 10, 3);          // 翅膀
  ctx.fillStyle = '#fff';
  ctx.fillRect(x + 6, y + 5, 4, 2);           // 高光
}
function drawTree(x, y) {
  ctx.fillStyle = '#1e4a1e';
  ctx.fillRect(x + 1, y + 1, 14, 14);
  ctx.fillStyle = '#2e6d2e';
  ctx.beginPath(); ctx.arc(x + 8, y + 8, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3f8a3f';
  ctx.beginPath(); ctx.arc(x + 5, y + 6, 3, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + 11, y + 10, 3, 0, Math.PI * 2); ctx.fill();
}
function drawTrees() {
  for (let ty = 0; ty < ROWS; ty++)
    for (let tx = 0; tx < COLS; tx++)
      if (map[ty][tx] === '%') drawTree(tx * BLOCK, ty * BLOCK);
}

function drawTank(t, isPlayer) {
  const blink = isPlayer ? (t.shield > 0 && Math.floor(frame / 4) % 2 === 0) : (t.spawnFlash > 0 && Math.floor(frame / 6) % 2 === 0);
  if (blink) return;

  ctx.save();
  ctx.translate(t.x + 8, t.y + 8);
  ctx.rotate(t.dir * Math.PI / 2); // 统一朝上绘制再旋转

  const color = isPlayer ? '#f7d51d' : t.color;
  // 履带
  ctx.fillStyle = shade(color, -60);
  ctx.fillRect(-8, -8, 3, 16);
  ctx.fillRect(5, -8, 3, 16);
  ctx.fillStyle = shade(color, -30);
  ctx.fillRect(-8, -8, 3, 3);
  ctx.fillRect(5, -8, 3, 3);
  // 车体
  ctx.fillStyle = color;
  ctx.fillRect(-4, -6, 8, 12);
  ctx.fillStyle = shade(color, -20);
  ctx.fillRect(-4, -6, 8, 2);
  // 炮塔
  ctx.fillStyle = shade(color, -15);
  ctx.fillRect(-3, -3, 6, 6);
  // 炮管
  ctx.fillStyle = shade(color, -35);
  ctx.fillRect(-1, -10, 2, 7);

  ctx.restore();

  if (t.shield > 0) {
    ctx.strokeStyle = Math.floor(frame / 4) % 2 === 0 ? '#6cf' : '#39a';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(t.x + 8, t.y + 8, 11, 0, Math.PI * 2); ctx.stroke();
  }
}
function drawTanks() {
  if (player.alive) drawTank(player, true);
  for (const e of enemies) if (e.alive) drawTank(e, false);
}

function drawBullets() {
  for (const b of bullets) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(b.x + 1, b.y + 1, 4, 4);
    ctx.fillStyle = '#222';
    ctx.fillRect(b.x + 2, b.y + 2, 2, 2);
  }
}

function drawParticles() {
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life / 30);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, 2, 2);
  }
  ctx.globalAlpha = 1;
}

function drawPowerups() {
  for (const p of powerups) {
    if (Math.floor(frame / 8) % 2 === 0 && p.ttl < 500) continue; // 快消失时闪烁
    const x = p.x + 8, y = p.y + 8;
    if (p.type === 0) { // 星星
      ctx.fillStyle = '#f7d51d';
      drawStar(x, y, 7);
    } else if (p.type === 1) { // 护盾
      ctx.fillStyle = '#39c6f0';
      ctx.fillRect(p.x + 3, p.y + 3, 10, 12);
      ctx.fillStyle = '#a5e6ff';
      ctx.fillRect(p.x + 3, p.y + 3, 10, 3);
    } else if (p.type === 2) { // 生命
      ctx.fillStyle = '#ff6a6a';
      ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillRect(p.x + 4, p.y + 7, 8, 2);
      ctx.fillRect(p.x + 7, p.y + 4, 2, 8);
    } else { // 炸弹
      ctx.fillStyle = '#2a2a2a';
      ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f60';
      ctx.fillRect(p.x + 7, p.y + 2, 2, 3);
    }
  }
}
function drawStar(cx, cy, r) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? r : r * 0.4;
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath(); ctx.fill();
}

/* ============================ HUD ============================ */
function updateHUD() {
  $score.textContent = fmt(score);
  $hiscore.textContent = fmt(Math.max(hiscore, score));
  $lives.innerHTML = Array.from({ length: Math.max(0, lives) }, () => '<div class="life-icon"></div>').join('');
  $enemies.textContent = String(Math.max(0, ENEMIES_PER_LEVEL - destroyed));
  $stageLabel.textContent = 'STAGE ' + (currentLevel + 1);
}

/* ============================ 主循环 ============================ */
let last = performance.now();
function loop(now) {
  let dt = (now - last) / (1000 / 60); // 归一化到 60fps 的帧数
  last = now;
  if (dt > 3) dt = 3;                    // 防止切后台后跳变
  if (dt < 0) dt = 0;

  if (state === 'playing') update(dt);
  render();
  requestAnimationFrame(loop);
}

/* ============================ 启动 ============================ */
loadHiscore();
updateHUD();
requestAnimationFrame(loop);
