// Headless simulation smoke test: builds the track, spawns 8 AI karts,
// simulates a full race, and validates physics/laps/items for sanity.
import * as THREE from 'three';
import { Track, SAMPLES, CHECKPOINTS } from '../src/track.js';
import { Kart } from '../src/kartPhysics.js';
import { CHARACTERS } from '../src/chars.js';
import { AIController } from '../src/ai.js';
import { ItemSystem, rollItem } from '../src/items.js';

const dt = 1 / 60;
let failures = 0;
const check = (cond, msg) => {
  if (!cond) { failures++; console.error('FAIL:', msg); }
  else console.log('ok:', msg);
};

// ---- 1. drift / mini-turbo mechanics -------------------------------------
{
  const track = new Track();
  // scripted: drift initiation
  const k = new Kart({ char: CHARACTERS[0] });
  const i0 = 100;
  k.pos.copy(track.P[i0]);
  k.yaw = track.headingAt(i0);
  k.idx = k.prevIdx = i0;
  k.speed = 22;
  for (let t = 0; t < 0.5; t += dt) {
    k.update({ accel: true, steer: 1, drift: true }, dt,
      { track, baseSpeed: 30, raceStarted: true, now: t });
  }
  check(k.drifting, 'kart enters drift state');

  // full pipeline: an AI racer must charge and release mini-turbos over 35s
  const k2 = new Kart({ char: CHARACTERS[3] });
  k2.pos.copy(track.P[550]);
  k2.yaw = track.headingAt(550);
  k2.idx = k2.prevIdx = 550;
  const ai = new AIController(k2);
  let maxTier = 0, boosts = 0;
  for (let t = 0; t < 35; t += dt) {
    const input = ai.control(dt, {
      kart: k2, track, karts: [k2], playerKart: k2, now: t,
      baseSpeed: 30, skill: 0.92, aiRubber: 1.0, itemSystem: null,
    });
    const evs = k2.update(input, dt, { track, baseSpeed: 30, raceStarted: true, now: t });
    maxTier = Math.max(maxTier, k2.driftTier);
    for (const ev of evs) if (ev.type === 'boostRelease') boosts++;
  }
  check(maxTier >= 1, `AI charges mini-turbo while drifting (max tier ${maxTier})`);
  check(boosts >= 1, `AI releases mini-turbo boosts (${boosts} in 35s)`);
}

// ---- 2. full race simulation ----------------------------------------------
{
  const track = new Track();
  console.log(`track length ${track.length.toFixed(0)}m, spacing ${track.spacing.toFixed(2)}m`);
  const scene = new THREE.Scene();
  const items = new ItemSystem(track, scene);
  const karts = [], ais = [];
  for (let i = 0; i < 8; i++) {
    const k = new Kart({ char: CHARACTERS[i % CHARACTERS.length], personality: 0.97 + Math.random() * 0.06 });
    const idx = track.wrap(SAMPLES - 16 - Math.floor(i / 2) * 8);
    k.pos.copy(track.P[idx]).addScaledVector(track.R[idx], i % 2 ? 3.4 : -3.4);
    k.pos.y = track.P[idx].y;
    k.yaw = track.headingAt(idx);
    k.idx = k.prevIdx = idx;
    karts.push(k);
    ais.push(new AIController(k));
  }

  const updateLaps = (k, now) => {
    const N = SAMPLES;
    for (let c = 1; c < CHECKPOINTS; c++) {
      if (k.nextCp === c) {
        const d = Math.abs(k.idx - track.cpIdx[c]);
        if (Math.min(d, N - d) <= 8) { k.cpMask |= (1 << c); k.nextCp++; }
      }
    }
    const crossedFwd = k.prevIdx > N * 0.8 && k.idx < N * 0.2;
    if (crossedFwd && k.cpMask === ((1 << CHECKPOINTS) - 2) && !k.finished) {
      k.lap++;
      k.lapTimes.push(now - k.lapStart); k.lapStart = now;
      k.cpMask = 0; k.nextCp = 1;
      if (k.lap >= 3) { k.finished = true; k.finishTime = now; }
    }
    k.progress = k.lap * SAMPLES + k.idx;
  };

  let now = 0, nanSeen = false, itemPickups = 0, shellSeen = false;
  const T = 320;
  for (let step = 0; step < T / dt; step++) {
    now += dt;
    for (let ki = 0; ki < karts.length; ki++) {
      const k = karts[ki];
      const input = ais[ki].control(dt, {
        kart: k, track, karts, playerKart: karts[0], now,
        baseSpeed: 30, skill: 0.92, aiRubber: 1.0, itemSystem: items,
      });
      k.update(input, dt, { track, baseSpeed: 30, raceStarted: true, now, itemSystem: items });
      if (Number.isNaN(k.pos.x) || Number.isNaN(k.pos.y) || Number.isNaN(k.pos.z) || Number.isNaN(k.yaw)) nanSeen = true;
      if (k.itemRollPending && k.itemRollT <= 0 && !k.item) {
        k.itemRollPending = false;
        const type = rollItem(3, 8);
        k.item = { type, charges: type === 'triple' ? 3 : 0 };
        itemPickups++;
      }
      // AI uses items shortly after picking them up
      if (k.item && Math.random() < 0.02) {
        const ev = items.useItem(k, karts);
        if (ev && ev.type === 'shellFire') shellSeen = true;
      }
      updateLaps(k, now);
    }
    const evs = items.update(dt, karts, now);
    for (const ev of evs) if (ev.type === 'boxRoll') ev.kart.itemRollPending = true;
    if (step % 3600 === 0) {
      console.log(`t=${now.toFixed(0)}s laps:`, karts.map(k => k.lap + (k.finished ? '✓' : '')).join(','));
    }
  }

  check(!nanSeen, 'no NaN in any kart state over 320s');
  const finished = karts.filter(k => k.finished).length;
  check(finished >= 4, `${finished}/8 karts finished 3 laps within 320s`);
  const maxLap = Math.max(...karts.map(k => k.lap));
  check(maxLap >= 3, `best kart reached lap ${maxLap}`);
  check(itemPickups > 10, `item boxes picked up (${itemPickups})`);
  check(shellSeen, 'shells were fired during the race');
  const lapTimes = karts.flatMap(k => k.lapTimes).filter(t => t > 20 && t < 200);
  check(lapTimes.length > 8, `plausible lap times recorded (${lapTimes.length})`);
  if (lapTimes.length) {
    const avg = lapTimes.reduce((a, b) => a + b, 0) / lapTimes.length;
    console.log(`avg lap time ${avg.toFixed(1)}s`);
    check(avg > 35 && avg < 140, `avg lap ${avg.toFixed(1)}s in plausible range`);
  }
}

console.log(failures === 0 ? '\nALL SMOKE TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);