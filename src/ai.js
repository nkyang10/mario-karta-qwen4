// CPU racers: spline-lookahead steering, corner-speed management, drift usage,
// item usage, crude hazard avoidance, and rubber-banding toward the player.
import * as THREE from 'three';
import { SAMPLES } from './track.js';

export class AIController {
  constructor(kart, rng = Math.random) {
    this.kart = kart;
    this.rng = rng;
    this.itemTimer = 1.5 + rng() * 2.5;
    this.driftHold = 0;
    this.noisePhase = rng() * 100;
    this.t = 0;
  }

  control(dt, ctx) {
    const { kart, track, karts, playerKart, now, baseSpeed, skill } = ctx;
    this.t += dt;
    const k = this.kart;
    const input = { accel: false, brake: false, steer: 0, drift: false };
    if (k.finished || k.spinning) return input;

    // --- lookahead target on the racing line ---
    const speed = Math.max(4, Math.abs(k.speed));
    const lookM = 10 + speed * 0.85;                       // meters ahead
    const lookSamples = Math.round(lookM / track.spacing);
    const ti = track.wrap(k.idx + lookSamples);
    // cut toward the inside of the upcoming corner
    const cur = track.curvature(track.wrap(Math.round(k.idx + lookSamples * 0.5)));
    const lineBias = THREE.MathUtils.clamp(-cur * 26, -3.2, 3.2);
    const target = track.P[ti].clone().addScaledVector(track.R[ti], lineBias);

    // hazard avoidance: sidestep bananas & incoming shells ahead
    const hazards = ctx.itemSystem
      ? [...ctx.itemSystem.bananas.map(b => b.pos), ...ctx.itemSystem.shells.map(s => s.pos)]
      : [];
    for (const hp of hazards) {
      const dx = hp.x - k.pos.x, dz = hp.z - k.pos.z;
      const fwd = dx * Math.sin(k.yaw) + dz * Math.cos(k.yaw);
      if (fwd > 1 && fwd < 14) {
        const latRight = -(dx * Math.cos(k.yaw) - dz * Math.sin(k.yaw));
        target.addScaledVector(track.R[ti], -Math.sign(latRight || 1) * Math.min(3.5, (14 / fwd) * 3));
      }
    }

    // --- steering ---
    const dx = target.x - k.pos.x, dz = target.z - k.pos.z;
    const desired = Math.atan2(dx, dz);
    let diff = desired - k.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    // small wandering noise so AI doesn't drive robotically
    diff += Math.sin(this.t * 0.7 + this.noisePhase) * 0.02;
    // our physics: yaw -= steer*rate  →  to increase yaw, steer negative
    input.steer = THREE.MathUtils.clamp(-diff * 2.6, -1, 1);

    // --- corner speed management ---
    const curAhead = Math.abs(track.curvature(track.wrap(k.idx + 14))) +
                     Math.abs(track.curvature(track.wrap(k.idx + 30)));
    const maxSpeed = baseSpeed * k.char.stats.speed;
    if (curAhead > 0.55 && speed > maxSpeed * 0.82) {
      input.accel = speed < maxSpeed * 0.7;
      input.brake = speed > maxSpeed * 0.95;
    } else {
      input.accel = true;
    }

    // --- drifting through sustained corners ---
    const curNow = track.curvature(track.wrap(k.idx + 8));
    const curFar = track.curvature(track.wrap(k.idx + 22));
    if (Math.abs(curNow) > 0.28 && speed > maxSpeed * 0.55 && !k.drifting) {
      input.drift = true;
      this.driftHold = 1.0 + this.rng() * 1.2;
    } else if (k.drifting) {
      this.driftHold -= dt;
      // hold the drift while the corner continues nearby or far ahead
      input.drift = (this.driftHold > 0 &&
        (Math.abs(curNow) > 0.2 || Math.abs(curFar) > 0.3)) || Math.abs(curNow) > 0.34;
    }
    if (input.drift && !k.drifting && Math.abs(input.steer) < 0.2) {
      input.steer = Math.sign(curNow || 1) * 0.5; // ensure a direction to hop into
    }

    // --- item usage ---
    if (k.item && k.itemRollT <= 0) {
      this.itemTimer -= dt;
      if (this.itemTimer <= 0) {
        input.useItem = true;
        this.itemTimer = 1.5 + this.rng() * 3;
      }
    }

    // --- rubber-banding: catch the player, let the leader breathe ---
    if (playerKart) {
      const gap = (playerKart.progress - k.progress); // + means player is ahead
      const rubber = 1 + THREE.MathUtils.clamp(gap * 0.00045, -0.12, 0.2) * ctx.aiRubber;
      input.rubberMul = rubber * (0.97 + skill * 0.06);
    } else {
      input.rubberMul = 0.97 + skill * 0.06;
    }

    return input;
  }
}