// Mushroom Cup — main game orchestration: menu, countdown, race loop,
// collisions, slipstream, boost pads, coins, laps, camera, effects, results.
import * as THREE from 'three';
import { Track, SAMPLES, CHECKPOINTS, HALF_WIDTH } from './track.js';
import { CHARACTERS, CC_SETTINGS } from './chars.js';
import { Kart } from './kartPhysics.js';
import { buildKart } from './kartModel.js';
import { ItemSystem, rollItem } from './items.js';
import { AIController } from './ai.js';
import { AudioSys } from './audio.js';
import { HUD, formatTime } from './hud.js';

const LAPS = 3;
const KART_COUNT = 8;

// ---------------------------------------------------------------- renderer
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fd4f7);
scene.fog = new THREE.Fog(0x8fd4f7, 260, 700);

const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 1200);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.getElementById('game').appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xfff3d6, 0x7fb2ff, 1.15));
const sun = new THREE.DirectionalLight(0xfff2cf, 1.6);
sun.position.set(-160, 260, 140);
scene.add(sun);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------------------------------------------------------------- world
const track = new Track();
scene.add(track.group);
const hud = new HUD(track);
const audio = new AudioSys();

// ---------------------------------------------------------------- state
let state = 'menu';            // menu | countdown | race | finished
const AUTO = new URLSearchParams(location.search).has('auto'); // headless test mode
let selectedChar = CHARACTERS[0];
let cc = 100;
let karts = [], ais = [], itemSystem = null;
let player = null;
let raceNow = 0, countdownT = 0, lastCdPhase = -1;
let shakeT = 0;
let resultsTimer = -1;
let padCooldown = new Map();
const keys = {};
let prevUseItem = false;

// effects pools
const sparkPool = [];
const sparkMats = [0x40c4ff, 0xffab40, 0xff4081].map(c =>
  new THREE.MeshBasicMaterial({ color: c }));
const sparkGeo = new THREE.SphereGeometry(0.14, 6, 5);
for (let i = 0; i < 72; i++) {
  const m = new THREE.Mesh(sparkGeo, sparkMats[0]);
  m.visible = false;
  scene.add(m);
  sparkPool.push({ mesh: m, vel: new THREE.Vector3(), life: 0 });
}
const boomPool = [];
for (let i = 0; i < 5; i++) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xff7043, transparent: true, opacity: 0.85 }));
  m.visible = false;
  scene.add(m);
  boomPool.push({ mesh: m, life: 0 });
}

function spawnSpark(pos, tier) {
  for (const s of sparkPool) {
    if (s.life > 0) continue;
    s.life = 0.3;
    s.mesh.material = sparkMats[tier];
    s.mesh.visible = true;
    s.mesh.position.copy(pos);
    s.vel.set((Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 4);
    return;
  }
}
function spawnBoom(pos) {
  for (const b of boomPool) {
    if (b.life > 0) continue;
    b.life = 0.55;
    b.mesh.visible = true;
    b.mesh.position.copy(pos);
    b.mesh.scale.setScalar(0.5);
    return;
  }
}

// ---------------------------------------------------------------- menu
const charGrid = document.getElementById('charGrid');
CHARACTERS.forEach((c, i) => {
  const div = document.createElement('div');
  div.className = 'char' + (i === 0 ? ' sel' : '');
  const bar = (v) => `<div class="stat"><span style="width:34px">${v.label}</span><span class="bar"><i style="width:${Math.round((v.val - 0.7) / 0.5 * 100)}%"></i></span></div>`;
  div.innerHTML = `<div class="face">${c.face}</div><div class="name">${c.name}</div>` +
    bar({ label: 'SPD', val: c.stats.speed }) +
    bar({ label: 'ACC', val: c.stats.accel }) +
    bar({ label: 'WGT', val: c.stats.weight }) +
    bar({ label: 'HDL', val: c.stats.handling });
  div.onclick = () => {
    document.querySelectorAll('.char').forEach(e => e.classList.remove('sel'));
    div.classList.add('sel');
    selectedChar = c;
  };
  charGrid.appendChild(div);
});
document.querySelectorAll('#ccSelect button').forEach(b => {
  b.onclick = () => {
    document.querySelectorAll('#ccSelect button').forEach(e => e.classList.remove('sel'));
    b.classList.add('sel');
    cc = Number(b.dataset.cc);
  };
});
document.getElementById('startBtn').onclick = () => { audio.init(); startRace(); };
document.getElementById('againBtn').onclick = () => { startRace(); };

// ---------------------------------------------------------------- input
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'Escape' && state !== 'menu') toMenu();
  if (e.code === 'KeyR' && state === 'race' && player && !player.finished) respawn(player);
});
addEventListener('keyup', e => { keys[e.code] = false; });

function playerInput() {
  const steer = (keys['ArrowRight'] || keys['KeyD'] ? 1 : 0) - (keys['ArrowLeft'] || keys['KeyA'] ? 1 : 0);
  return {
    accel: !!(keys['ArrowUp'] || keys['KeyW']),
    brake: !!(keys['ArrowDown'] || keys['KeyS']),
    steer,
    drift: !!(keys['Space'] || keys['ShiftLeft'] || keys['ShiftRight']),
  };
}

function respawn(k) {
  const i = track.nearest(k.pos, k.idx);
  k.pos.copy(track.P[i]);
  k.yaw = track.headingAt(i);
  k.speed = 0;
  k.spinT = 0; k.slipT = 0;
  k.drifting = false; k.driftCharge = 0;
}

// ---------------------------------------------------------------- race setup
function clearRace() {
  for (const k of karts) scene.remove(k.mesh.group);
  if (itemSystem) {
    for (const b of itemSystem.boxMeshes) scene.remove(b.mesh);
    for (const s of itemSystem.shells) scene.remove(s.mesh);
    for (const b of itemSystem.bananas) scene.remove(b.mesh);
  }
  karts = []; ais = []; itemSystem = null; player = null;
  padCooldown.clear();
}

function startRace() {
  clearRace();
  hud.showMenu(false); hud.showResults(false); hud.showHud(true);
  hud.setCenter(''); hud.setSub('');

  const others = CHARACTERS.filter(c => c.id !== selectedChar.id);
  const rng = () => Math.random();
  for (let i = 0; i < KART_COUNT; i++) {
    const isPlayer = i === KART_COUNT - 1; // player starts last
    const char = isPlayer ? selectedChar : (rng() < 0.5 ? selectedChar : others[Math.floor(rng() * others.length)]);
    const k = new Kart({
      char, isPlayer,
      personality: 0.97 + rng() * 0.06,
    });
    const slot = i;
    const idx = track.wrap(SAMPLES - 16 - Math.floor(slot / 2) * 8);
    const lat = slot % 2 ? 3.4 : -3.4;
    k.pos.copy(track.P[idx]).addScaledVector(track.R[idx], lat);
    k.pos.y = track.P[idx].y;
    k.yaw = track.headingAt(idx);
    k.idx = k.prevIdx = idx;
    k.lapStart = 0;

    const mesh = buildKart(char);
    scene.add(mesh.group);
    k.mesh = mesh;
    karts.push(k);
    if (!isPlayer) ais.push(new AIController(k));
    else player = k;
  }

  itemSystem = new ItemSystem(track, scene);
  raceNow = 0;
  countdownT = 4.0;
  lastCdPhase = -1;
  resultsTimer = -1;
  playerAi = new AIController(player);
  autoAi = new AIController(player);
  state = 'countdown';
  camera.position.copy(player.pos).add(new THREE.Vector3(0, 8, -14));
}

let playerAi = null;
let autoAi = null;

function toMenu() {
  state = 'menu';
  hud.showHud(false);
  hud.showResults(false);
  hud.showMenu(true);
}

// ---------------------------------------------------------------- race logic
function rankKarts() {
  const sorted = [...karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  return sorted;
}

function updateLaps(k) {
  const N = SAMPLES;
  for (let c = 1; c < CHECKPOINTS; c++) {
    if (k.nextCp === c) {
      const d = Math.abs(k.idx - track.cpIdx[c]);
      const wd = Math.min(d, N - d);
      if (wd <= 8) { k.cpMask |= (1 << c); k.nextCp++; }
    }
  }
  const crossedFwd = k.prevIdx > N * 0.8 && k.idx < N * 0.2;
  const crossedBack = k.prevIdx < N * 0.2 && k.idx > N * 0.8;
  const allCps = k.cpMask === ((1 << CHECKPOINTS) - 2); // bits 1..7
  if (crossedFwd && allCps && !k.finished) {
    k.lap++;
    const lt = raceNow - k.lapStart;
    k.lapStart = raceNow;
    k.lapTimes.push(lt);
    if (!k.bestLap || lt < k.bestLap) k.bestLap = lt;
    k.cpMask = 0; k.nextCp = 1;
    if (k.isPlayer) {
      if (k.lap >= LAPS) { /* handled below */ }
      else audio.pickup();
    }
    if (k.lap >= LAPS) {
      k.finished = true;
      k.finishTime = raceNow;
      k.raceTime = raceNow;
      if (k.isPlayer) { resultsTimer = 1.6; }
    }
  } else if (crossedBack) {
    k.lap = Math.max(0, k.lap - 1);
    k.progress = k.lap * N + k.idx;
    return;
  }
  k.progress = k.lap * N + k.idx;
}

function handleKartCollisions() {
  for (let i = 0; i < karts.length; i++) {
    for (let j = i + 1; j < karts.length; j++) {
      const a = karts[i], b = karts[j];
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 5.2 || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d, nz = dz / d;
      const push = (2.3 - d) * 0.5;
      const wa = a.char.stats.weight, wb = b.char.stats.weight;
      const total = wa + wb;
      a.pos.x -= nx * push * (wb / total) * 2;
      a.pos.z -= nz * push * (wb / total) * 2;
      b.pos.x += nx * push * (wa / total) * 2;
      b.pos.z += nz * push * (wa / total) * 2;
      a.speed *= 0.985; b.speed *= 0.985;
      // star / big boost shoves others into a spin
      if (a.starT > 0 && b.spinOut(1)) { if (b.isPlayer || a.isPlayer) audio.hit(); }
      if (b.starT > 0 && a.spinOut(-1)) { if (b.isPlayer || a.isPlayer) audio.hit(); }
      else if ((a.isPlayer || b.isPlayer) && d < 2.4) audio.bump();
    }
  }
}

function handleDraft(dt) {
  for (const a of karts) {
    let drafting = false;
    const ha = new THREE.Vector3(Math.sin(a.yaw), 0, Math.cos(a.yaw));
    const ra = new THREE.Vector3(-Math.cos(a.yaw), 0, Math.sin(a.yaw));
    for (const b of karts) {
      if (b === a) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const fwd = dx * ha.x + dz * ha.z;
      const lat = Math.abs(dx * ra.x + dz * ra.z);
      if (fwd > 3 && fwd < 12 && lat < 2.8) { drafting = true; break; }
    }
    a.draftT = drafting ? Math.min(a.draftT + dt, 1.5) : Math.max(0, a.draftT - 2 * dt);
  }
}

function handleBoostPads() {
  for (const k of karts) {
    const cd = padCooldown.get(k) || 0;
    if (raceNow < cd) continue;
    for (const pi of track.boostPads) {
      const d = Math.abs(k.idx - pi);
      const wd = Math.min(d, SAMPLES - d);
      if (wd <= 3 && Math.abs(track.lateral(k.idx, k.pos)) < 5) {
        k.applyBoost(11, 0.85);
        padCooldown.set(k, raceNow + 1.5);
        if (k.isPlayer) audio.boost(1);
        break;
      }
    }
  }
}

function handleCoins(dt) {
  for (let ci = 0; ci < track.coins.length; ci++) {
    const mesh = track.coinMeshes[ci];
    if (!mesh.visible) {
      const c = track.coins[ci];
      if (!c.respawnAt) c.respawnAt = raceNow + 10;
      else if (raceNow >= c.respawnAt) { mesh.visible = true; c.respawnAt = 0; }
      continue;
    }
    mesh.rotation.z += dt * 3;
    for (const k of karts) {
      const dx = k.pos.x - mesh.position.x, dz = k.pos.z - mesh.position.z;
      const dy = k.pos.y - mesh.position.y;
      if (dx * dx + dz * dz + dy * dy < 4.5) {
        mesh.visible = false;
        if (k.coins < 10) k.coins++;
        if (k.isPlayer) audio.coin();
        break;
      }
    }
  }
}

function showResults() {
  state = 'finished';
  const sorted = rankKarts();
  const rows = sorted.map(k => ({
    char: k.char, isPlayer: k.isPlayer,
    finishTime: k.finished ? k.raceTime : 0,
    bestLap: k.bestLap,
  }));
  hud.results(rows);
  const playerRank = rows.findIndex(r => r.isPlayer);
  if (playerRank === 0) audio.fanfare();
  // persistent best lap
  if (player.bestLap) {
    const prev = Number(localStorage.getItem('mk_bestlap') || 0);
    if (!prev || player.bestLap < prev) localStorage.setItem('mk_bestlap', player.bestLap);
  }
}

// ---------------------------------------------------------------- effects
function updateEffects(dt) {
  for (const s of sparkPool) {
    if (s.life <= 0) continue;
    s.life -= dt;
    s.mesh.position.addScaledVector(s.vel, dt);
    s.vel.y -= 12 * dt;
    s.mesh.scale.setScalar(Math.max(0.1, s.life / 0.3));
    if (s.life <= 0) s.mesh.visible = false;
  }
  for (const b of boomPool) {
    if (b.life <= 0) continue;
    b.life -= dt;
    b.mesh.scale.setScalar(0.5 + (0.55 - b.life) * 14);
    b.mesh.material.opacity = Math.max(0, b.life / 0.55) * 0.85;
    if (b.life <= 0) b.mesh.visible = false;
  }
}

function syncKartMeshes() {
  for (const k of karts) {
    const g = k.mesh.group;
    g.position.set(k.pos.x, k.pos.y + k.vis.hopY, k.pos.z);
    g.rotation.y = k.yaw;
    g.rotation.z = k.vis.roll;
    for (const p of k.mesh.frontPivots) p.rotation.y = -k.vis.steerVis * 0.45;
    for (const w of k.mesh.wheels) w.rotation.x = k.vis.wheelSpin;
    const boosting = k.boostT > 0 || k.starT > 0;
    for (const f of k.mesh.flames) {
      f.visible = boosting;
      if (boosting) f.scale.setScalar(0.7 + Math.random() * 0.6);
    }
    k.mesh.aura.visible = k.starT > 0;
    if (k.starT > 0) k.mesh.aura.material.color.setHSL((raceNow * 2) % 1, 0.9, 0.65);
    const s = k.shrinkT > 0 ? 0.62 : 1;
    g.scale.setScalar(s);
    // drift sparks
    if (k.drifting && k.driftTier > 0 && Math.random() < 0.85) {
      const side = new THREE.Vector3(-Math.cos(k.yaw), 0, Math.sin(k.yaw));
      const back = new THREE.Vector3(Math.sin(k.yaw), 0, Math.cos(k.yaw));
      for (const sd of [-1, 1]) {
        const p = k.pos.clone()
          .addScaledVector(side, sd * 0.95 - k.driftDir * 0.4)
          .addScaledVector(back, -1.1);
        p.y += 0.15;
        spawnSpark(p, k.driftTier - 1);
      }
    }
  }
}

// ---------------------------------------------------------------- main loop
let lastT = performance.now();
let menuAngle = 0;
let menuAutoStarted = false;

function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.033, (t - lastT) / 1000 || 0.016);
  lastT = t;

  if (state === 'menu') {
    if (AUTO && !menuAutoStarted) {
      menuAutoStarted = true;
      setTimeout(() => startRace(), 800);
    }
    menuAngle += dt * 0.12;
    const c = new THREE.Vector3(0, 0, -180);
    camera.position.set(c.x + Math.sin(menuAngle) * 320, 170, c.z + Math.cos(menuAngle) * 320);
    camera.lookAt(c);
    renderer.render(scene, camera);
    return;
  }

  if (state === 'countdown') {
    countdownT -= dt;
    const phase = countdownT > 3 ? 3 : countdownT > 2 ? 2 : countdownT > 1 ? 1 : countdownT > 0 ? 0 : -1;
    if (phase !== lastCdPhase) {
      lastCdPhase = phase;
      if (phase >= 1) { hud.setCenter(String(phase)); audio.countdown(phase); }
      else if (phase === 0) { hud.setCenter(''); }
      else {
        hud.setCenter('GO!');
        setTimeout(() => { if (state !== 'menu') hud.setCenter(''); }, 700);
        state = 'race';
        // start boost: accelerate held at GO
        if (keys['ArrowUp'] || keys['KeyW']) {
          player.applyBoost(9.5, 0.95);
          audio.boost(1);
        }
      }
    }
  }

  const racing = state === 'race' || state === 'finished';
  if (racing) raceNow += dt;
  lastDt = dt;

  // ---- inputs ----
  const pi = playerInput();
  const useItemEdge = !!(keys['KeyE'] || keys['ControlLeft'] || keys['ControlRight']) && !prevUseItem;
  prevUseItem = !!(keys['KeyE'] || keys['ControlLeft'] || keys['ControlRight']);

  const baseSpeed = CC_SETTINGS[cc].baseSpeed;
  const sorted = rankKarts();
  const rankOf = new Map(sorted.map((k, i) => [k, i]));

  for (let ki = 0; ki < karts.length; ki++) {
    const k = karts[ki];
    let input;
    if (k.isPlayer && !k.finished && !(AUTO && autoAi)) {
      input = { ...pi };
      if (useItemEdge && k.item && k.itemRollT <= 0) {
        const ev = itemSystem.useItem(k, karts);
        if (ev) {
          if (ev.type === 'mushroom') audio.boost(1);
          else if (ev.type === 'shellFire') audio.shellFire();
          else if (ev.type === 'bananaDrop') audio.slip();
          else if (ev.type === 'lightning') audio.lightning();
          else if (ev.type === 'star') audio.star();
        }
      }
    } else {
      // AI karts — and the player's kart auto-drives after finishing
      const ai = k.isPlayer ? playerAi : getAi(k);
      input = ai ? ai.control(dt, {
        kart: k, track, karts, playerKart: player, now: raceNow,
        baseSpeed, skill: CC_SETTINGS[cc].aiSkill,
        aiRubber: CC_SETTINGS[cc].aiRubber, itemSystem,
      }) : { accel: true, steer: 0, drift: false };
      if (input.useItem && k.item && k.itemRollT <= 0) {
        const ev = itemSystem.useItem(k, karts);
        if (ev && (ev.type === 'lightning' || ev.type === 'star')) {
          if (k.isPlayer || player === k) audio.lightning();
        } else if (ev && ev.type === 'shellFire' && k.isPlayer) audio.shellFire();
      }
    }

    const evs = k.update(input, dt, {
      track, baseSpeed, raceStarted: state === 'race' || state === 'finished',
      now: raceNow, itemSystem,
    });
    for (const ev of evs) {
      if (ev.type === 'boostRelease') { if (k.isPlayer) audio.boost(ev.tier); }
      if (ev.type === 'wall' && k.isPlayer) { audio.bump(); shakeT = Math.max(shakeT, 0.15); }
    }

    // item roulette resolution
    if (k.itemRollPending && k.itemRollT <= 0 && !k.item) {
      k.itemRollPending = false;
      const type = rollItem((rankOf.get(k) ?? 4) + 1, KART_COUNT);
      k.item = { type, charges: type === 'triple' ? 3 : 0 };
      if (k.isPlayer) audio.pickup();
    }

    updateLaps(k);
  }

  // ---- world systems ----
  const itemEvs = itemSystem.update(dt, karts, raceNow);
  for (const ev of itemEvs) {
    if (ev.type === 'boxRoll') ev.kart.itemRollPending = true;
    if (ev.type === 'hit') {
      if (ev.kart.isPlayer) { audio.hit(); shakeT = 0.4; }
      spawnBoom(ev.kart.pos);
    }
    if (ev.type === 'explode') {
      spawnBoom(ev.kart.pos);
      if (ev.kart.isPlayer) { audio.hit(); shakeT = 0.5; }
    }
    if (ev.type === 'slip' && ev.kart.isPlayer) { audio.slip(); shakeT = 0.2; }
  }

  handleKartCollisions();
  handleDraft(dt);
  handleBoostPads();
  handleCoins(dt);
  updateEffects(dt);
  syncKartMeshes();

  // ---- ranking / HUD ----
  const rank = rankOf.get(player) ?? 0;
  if (state === 'race' || state === 'countdown') {
    hud.update(player, karts, rank, player.lap + 1);
    audio.setEngine(player.speed, pi.accel, player.boostT > 0);
    audio.setDrift(player.drifting ? player.driftCharge : 0, player.driftTier);
  }

  if (resultsTimer > 0) {
    resultsTimer -= dt;
    if (resultsTimer <= 0) showResults();
  }

  // ---- camera ----
  const h = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  const desired = player.pos.clone()
    .addScaledVector(h, -(10.5 + Math.abs(player.speed) * 0.06))
    .add(new THREE.Vector3(0, 5.6, 0));
  const lerpF = 1 - Math.exp(-6.5 * dt);
  camera.position.lerp(desired, lerpF);
  if (shakeT > 0) {
    shakeT -= dt;
    camera.position.x += (Math.random() - 0.5) * shakeT * 1.4;
    camera.position.y += (Math.random() - 0.5) * shakeT * 1.4;
  }
  const lookAt = player.pos.clone().addScaledVector(h, 7).add(new THREE.Vector3(0, 1.8, 0));
  camera.lookAt(lookAt);
  const targetFov = 62 + (player.boostT > 0 ? 9 : 0) + Math.abs(player.speed) * 0.09;
  camera.fov += (targetFov - camera.fov) * Math.min(1, 4 * dt);
  camera.updateProjectionMatrix();

  renderer.render(scene, camera);
}

function getAi(k) { return ais.find(a => a.kart === k); }
let lastDt = 0.016;

// debug/test hook (used by the puppeteer browser test)
window.__mk = {
  get state() { return state; },
  get raceNow() { return raceNow; },
  get errors() { return document.getElementById('errbox').textContent; },
  karts: () => karts.map(k => ({
    isPlayer: k.isPlayer, lap: k.lap, prog: Math.round(k.progress),
    finished: k.finished, spd: Math.round(k.speed * 10) / 10,
    item: k.item ? k.item.type : null, coins: k.coins,
  })),
};

requestAnimationFrame(frame);