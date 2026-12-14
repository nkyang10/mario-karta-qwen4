// Kart dynamics: acceleration, steering, drift state machine with 3-tier
// mini-turbo, boosts, off-road penalty, spinouts, slips, boundary clamp.
// Pure logic (no DOM) so it can be unit-tested in Node.
import * as THREE from 'three';
import { HALF_WIDTH, RUNOFF } from './track.js';

export const DRIFT_TIERS = [0.65, 1.9, 3.4];          // charge seconds for blue/orange/pink
export const BOOST_POWER = [8, 11.5, 15];            // extra top speed per tier
export const BOOST_TIME = [0.75, 1.05, 1.45];

export class Kart {
  constructor({ char, isPlayer = false, aiSkill = 1, personality = 1 }) {
    this.char = char;
    this.isPlayer = isPlayer;
    this.aiSkill = aiSkill;
    this.personality = personality;   // slight per-AI speed variance

    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.speed = 0;
    this.idx = 0; this.prevIdx = 0;
    this.lap = 0;
    this.cpMask = 0;
    this.nextCp = 1;                  // index of next required checkpoint (0 = start line)
    this.progress = 0;                // lap*SAMPLES + idx (continuous, for ranking)

    this.drifting = false; this.driftDir = 0; this.driftCharge = 0; this.driftTier = 0;
    this.boostT = 0; this.boostPower = 0;
    this.spinT = 0; this.spinDir = 1;
    this.slipT = 0;
    this.starT = 0; this.shrinkT = 0;
    this.hopT = 0;
    this.draftT = 0;                  // slipstream charge
    this.coins = 0;
    this.item = null;                 // {type, charges}
    this.itemRollT = 0;
    this.mushroomCharges = 0;

    this.finished = false; this.finishTime = 0;
    this.lapTimes = []; this.lapStart = 0; this.bestLap = 0;
    this.wrongWay = false;

    // visual state consumed by the renderer
    this.vis = { hopY: 0, roll: 0, steerVis: 0, wheelSpin: 0 };
  }

  get spinning() { return this.spinT > 0; }
  get invulnerable() { return this.starT > 0; }

  stats() {
    const s = this.char.stats;
    return {
      maxSpeed: 1, accel: s.accel, handling: s.handling, weight: s.weight,
    };
  }

  maxSpeedFor(baseSpeed) {
    let m = baseSpeed * this.char.stats.speed * this.personality;
    m *= 1 + Math.min(this.coins, 10) * 0.01;
    if (this.shrinkT > 0) m *= 0.88;
    if (this.starT > 0) m *= 1.22;
    if (this.slipT > 0) m *= 0.85;
    return m;
  }

  // returns event objects for presentation/audio
  update(input, dt, ctx) {
    const { track, baseSpeed, raceStarted, now } = ctx;
    const ev = [];
    const st = this.char.stats;

    // timers
    if (this.spinT > 0) this.spinT -= dt;
    if (this.slipT > 0) this.slipT -= dt;
    if (this.starT > 0) this.starT -= dt;
    if (this.shrinkT > 0) this.shrinkT -= dt;
    if (this.hopT > 0) this.hopT -= dt;
    if (this.boostT > 0) this.boostT -= dt;
    if (this.itemRollT > 0) this.itemRollT -= dt;

    const maxBase = this.maxSpeedFor(baseSpeed);
    const offroadLimit = HALF_WIDTH + RUNOFF;

    // --- track position ---
    this.prevIdx = this.idx;
    this.idx = track.nearest(this.pos, this.idx);
    const lat = track.lateral(this.idx, this.pos);
    const offroad = Math.abs(lat) > HALF_WIDTH + 0.6;

    // --- spinout overrides all control ---
    if (this.spinning) {
      this.yaw += this.spinDir * 9.5 * dt;
      this.speed *= Math.max(0, 1 - 2.2 * dt);
      this._integrate(dt, track, 0, ev);
      return ev;
    }
    if (!raceStarted) {
      this.speed = Math.max(0, this.speed - 30 * dt);
      this._integrate(dt, track, 0, ev);
      return ev;
    }

    // --- longitudinal ---
    let maxSpeed = maxBase * (input.rubberMul ?? 1);
    if (offroad) maxSpeed *= 0.42;
    if (this.draftT > 0.5) maxSpeed *= 1.11;

    if (input.accel) {
      this.speed += 19 * st.accel * dt;
    } else if (input.brake) {
      this.speed -= 26 * dt;
    } else {
      // coast
      const dec = offroad ? 14 : 6;
      if (this.speed > 0) this.speed = Math.max(0, this.speed - dec * dt);
      else this.speed = Math.min(0, this.speed + dec * dt);
    }
    if (this.speed > maxSpeed) {
      // soften overshoot (from boosts / off-road transitions)
      this.speed = Math.max(maxSpeed, this.speed - 22 * dt);
    }
    this.speed = Math.max(this.speed, -9);

    // active boost pulls speed toward boosted ceiling quickly
    if (this.boostT > 0 && this.boostPower > 0) {
      const target = maxSpeed + this.boostPower;
      if (this.speed < target) this.speed = Math.min(target, this.speed + 34 * dt);
    }

    // --- steering / drifting ---
    const speedGrip = Math.min(1, Math.abs(this.speed) / 9);
    let steer = THREE.MathUtils.clamp(input.steer, -1, 1);

    if (this.drifting) {
      // charge grows faster when steering into the drift
      const into = steer * this.driftDir;
      this.driftCharge += dt * (1 + Math.max(0, into) * 0.7);
      let tier = 0;
      for (let t = 0; t < DRIFT_TIERS.length; t++) if (this.driftCharge >= DRIFT_TIERS[t]) tier = t + 1;
      this.driftTier = tier;

      // drift yaw: fixed turn in the drift direction; steering INTO the drift
      // sharpens it, counter-steering widens it (MK8-style)
      const driftTurn = this.driftDir * 1.55 + steer * this.driftDir * 0.95;
      this.yaw -= driftTurn * st.handling * (0.55 + 0.45 * speedGrip) * dt;

      // slide outward
      const side = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw)); // right
      this.pos.addScaledVector(side, -this.driftDir * this.speed * 0.17 * dt);

      // release?
      if (!input.drift || this.speed < 6 || offroad) {
        this.drifting = false;
        if (this.driftTier > 0 && !offroad) {
          this.boostT = BOOST_TIME[this.driftTier - 1];
          this.boostPower = BOOST_POWER[this.driftTier - 1];
          ev.push({ type: 'boostRelease', tier: this.driftTier });
        }
        this.driftCharge = 0; this.driftTier = 0;
      }
    } else {
      if (input.drift && this.speed > 9 && Math.abs(steer) > 0.2 && !offroad) {
        this.drifting = true;
        this.driftDir = Math.sign(steer);
        this.driftCharge = 0; this.driftTier = 0;
        this.hopT = 0.28;
        ev.push({ type: 'hop' });
      }
      const yawRate = steer * 2.15 * st.handling * speedGrip;
      this.yaw -= yawRate * dt;
      this.vis.steerVis += ((steer) - this.vis.steerVis) * Math.min(1, 10 * dt);
    }
    if (!this.drifting) this.vis.steerVis *= Math.max(0, 1 - 6 * dt);

    // --- integrate position ---
    this._integrate(dt, track, lat, ev);

    // --- boundary wall (invisible, at runoff edge) ---
    const latNow = track.lateral(this.idx, this.pos);
    if (Math.abs(latNow) > offroadLimit) {
      const s = Math.sign(latNow);
      const p = track.P[this.idx], r = track.R[this.idx];
      this.pos.x = p.x + r.x * s * offroadLimit;
      this.pos.z = p.z + r.z * s * offroadLimit;
      this.speed *= 0.92;
      ev.push({ type: 'wall' });
    }

    // --- wrong way ---
    const t = track.T[this.idx];
    this.wrongWay = (t.x * Math.sin(this.yaw) + t.z * Math.cos(this.yaw)) < -0.3 && this.speed > 3;

    return ev;
  }

  _integrate(dt, track, lat, ev) {
    const h = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.pos.addScaledVector(h, this.speed * dt);

    // ride the road surface elevation smoothly
    const targetY = track.P[this.idx].y;
    this.pos.y += (targetY - this.pos.y) * Math.min(1, 10 * dt);

    // hop animation offset
    this.vis.hopY = this.hopT > 0 ? Math.sin(Math.PI * (1 - this.hopT / 0.28)) * 0.55 : 0;
    // body roll in drift
    const targetRoll = this.drifting ? -this.driftDir * 0.16 : 0;
    this.vis.roll += (targetRoll - this.vis.roll) * Math.min(1, 8 * dt);
    this.vis.wheelSpin += this.speed * dt * 2.2;
  }

  // --- state changers used by items / race logic ---
  spinOut(dir = 1) {
    if (this.invulnerable || this.finished) return false;
    this.spinT = 1.15; this.spinDir = dir || (Math.random() < 0.5 ? -1 : 1);
    this.speed *= 0.35;
    this.drifting = false; this.driftCharge = 0; this.driftTier = 0;
    this.boostT = 0; this.boostPower = 0; this.draftT = 0;
    return true;
  }

  slip() {
    if (this.invulnerable) return false;
    this.slipT = 1.0;
    this.speed *= 0.55;
    return true;
  }

  applyBoost(power, time) {
    this.boostT = Math.max(this.boostT, time);
    this.boostPower = Math.max(this.boostPower, power);
  }

  applyStar() { this.starT = 6; this.shrinkT = 0; }
  applyLightning() {
    this.spinOut(1);
    this.shrinkT = 5;
    this.item = null; this.mushroomCharges = 0;
  }
}