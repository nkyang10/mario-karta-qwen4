// Item system: position-weighted roulette, projectiles (green/red/blue shells),
// bananas, lightning, stars, mushrooms — plus their effects on karts.
import * as THREE from 'three';

export const ITEM_EMOJI = {
  mushroom: '🍄', triple: '🍄', green: '🐢', red: '🎯', blue: '🔷',
  banana: '🍌', lightning: '⚡', star: '⭐',
};

// weights by finishing-position bucket (1st gets junk, last gets the good stuff)
const TABLES = {
  front: { banana: 30, green: 30, mushroom: 25, triple: 5, star: 5, lightning: 5 },
  mid:   { banana: 18, green: 22, mushroom: 24, red: 16, triple: 10, blue: 5, lightning: 5 },
  back:  { banana: 6, green: 6, mushroom: 16, red: 14, triple: 16, blue: 20, lightning: 14, star: 8 },
};

export function rollItem(rank, count) {
  const table = rank <= 2 ? TABLES.front : (rank <= count - 2 ? TABLES.mid : TABLES.back);
  let total = 0;
  for (const w of Object.values(table)) total += w;
  let r = Math.random() * total;
  for (const [k, w] of Object.entries(table)) { r -= w; if (r <= 0) return k; }
  return 'banana';
}

export class ItemSystem {
  constructor(track, scene) {
    this.track = track;
    this.scene = scene;
    this.shells = [];
    this.bananas = [];
    this.boxMeshes = [];
    this.boxTimers = new Map(); // mesh -> respawn time

    // item boxes on the track
    const geo = new THREE.BoxGeometry(1.5, 1.5, 1.5);
    for (const rowIdx of track.itemBoxRows) {
      for (const lat of [-4, 0, 4]) {
        const mat = new THREE.MeshBasicMaterial({
          map: track.qTex, transparent: true, opacity: 0.85,
        });
        const m = new THREE.Mesh(geo, mat);
        const p = track.P[rowIdx].clone().addScaledVector(track.R[rowIdx], lat);
        m.position.set(p.x, p.y + 1.2, p.z);
        scene.add(m);
        this.boxMeshes.push({ mesh: m, idx: rowIdx, lat, active: true });
      }
    }

    // shared projectile geometries
    this.shellGeo = new THREE.SphereGeometry(0.55, 12, 10);
    this.bananaGeo = new THREE.TorusGeometry(0.42, 0.16, 8, 12, Math.PI * 1.2);
    this.shellMatGreen = new THREE.MeshToonMaterial({ color: 0x4caf50 });
    this.shellMatRed = new THREE.MeshToonMaterial({ color: 0xe53935 });
    this.shellMatBlue = new THREE.MeshToonMaterial({ color: 0x42a5f5 });
    this.bananaMat = new THREE.MeshToonMaterial({ color: 0xffee58 });
  }

  spawnShell(type, owner) {
    const h = new THREE.Vector3(Math.sin(owner.yaw), 0, Math.cos(owner.yaw));
    const pos = owner.pos.clone().addScaledVector(h, 2.6);
    pos.y += 0.6;
    const mat = type === 'green' ? this.shellMatGreen : type === 'red' ? this.shellMatRed : this.shellMatBlue;
    const mesh = new THREE.Mesh(this.shellGeo, mat);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    const speed = type === 'blue' ? 46 : type === 'red' ? 40 : 38;
    this.shells.push({
      type, owner, pos, yaw: owner.yaw, speed, life: type === 'blue' ? 8 : 4.5,
      mesh, homing: type !== 'green', exploded: false,
    });
  }

  spawnBanana(owner) {
    const h = new THREE.Vector3(Math.sin(owner.yaw), 0, Math.cos(owner.yaw));
    const pos = owner.pos.clone().addScaledVector(h, -2.4);
    pos.y = this.track.P[this.track.nearest(pos, owner.idx)].y + 0.45;
    const mesh = new THREE.Mesh(this.bananaGeo, this.bananaMat);
    mesh.position.copy(pos);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI;
    this.scene.add(mesh);
    this.bananas.push({ owner, pos, mesh, life: 25 });
  }

  // find the kart directly ahead of `owner` in race order (for red shells)
  aheadKart(owner, karts) {
    const sorted = [...karts].filter(k => k !== owner && !k.finished)
      .sort((a, b) => b.progress - a.progress);
    const myIdx = sorted.findIndex(k => k === owner);
    return myIdx > 0 ? sorted[myIdx - 1] : null;
  }

  // returns events: {type:'hit'|'explode'|'pickup', kart?, item?}
  update(dt, karts, now) {
    const ev = [];
    const track = this.track;

    // rotate/collect item boxes
    for (const b of this.boxMeshes) {
      if (!b.active) {
        if (now >= this.boxTimers.get(b.mesh)) {
          b.active = true;
          b.mesh.visible = true;
          b.mesh.scale.setScalar(1);
        }
        continue;
      }
      b.mesh.rotation.y += dt * 2;
      b.mesh.rotation.x += dt * 1.3;
      for (const k of karts) {
        if (k.item || k.itemRollT > 0) continue;
        const p = track.P[b.idx];
        const dx = k.pos.x - p.x, dz = k.pos.z - p.z;
        if (dx * dx + dz * dz < 7.5) {
          b.active = false;
          b.mesh.visible = false;
          this.boxTimers.set(b.mesh, now + 2.5);
          k.itemRollT = 0.7;
          k.pendingRank = k.pendingRank ?? 0;
          ev.push({ type: 'boxRoll', kart: k });
          break;
        }
      }
    }

    // shells
    for (const s of this.shells) {
      s.life -= dt;
      if (s.type === 'red' && s.homing) {
        const target = this.aheadKart(s.owner, karts) || karts.find(k => k !== s.owner);
        if (target) {
          const dx = target.pos.x - s.pos.x, dz = target.pos.z - s.pos.z;
          const desired = Math.atan2(dx, dz);
          let diff = desired - s.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          s.yaw += THREE.MathUtils.clamp(diff, -3.2 * dt, 3.2 * dt);
        }
      }
      if (s.type === 'blue') {
        // fly toward the race leader regardless of position
        const leader = [...karts].sort((a, b) => b.progress - a.progress)[0];
        if (leader && leader !== s.owner) {
          const dx = leader.pos.x - s.pos.x, dz = leader.pos.z - s.pos.z;
          const desired = Math.atan2(dx, dz);
          let diff = desired - s.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          s.yaw += THREE.MathUtils.clamp(diff, -2.6 * dt, 2.6 * dt);
          const dist = Math.hypot(dx, dz);
          if (dist < 3) { s.life = 0; } // detonate on arrival
        }
      }
      const h = new THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
      s.pos.addScaledVector(h, s.speed * dt);
      const roadY = track.P[track.nearest(s.pos, -1)].y;
      s.pos.y += (roadY + 0.6 - s.pos.y) * Math.min(1, 8 * dt);
      s.mesh.position.copy(s.pos);
      s.mesh.rotation.y += dt * 6;

      // hit karts (ignore owner for the first moments)
      for (const k of karts) {
        if (k === s.owner && s.life > 4.1) continue;
        if (k.invulnerable) continue;
        const dx = k.pos.x - s.pos.x, dz = k.pos.z - s.pos.z;
        if (dx * dx + dz * dz < 2.6) {
          if (s.type === 'blue') { s.life = 0; }
          else {
            if (k.spinOut(Math.sign(dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw)) || 1)) {
              ev.push({ type: 'hit', kart: k });
            }
            s.life = 0;
          }
          break;
        }
      }

      if (s.life <= 0 && !s.exploded) {
        s.exploded = true;
        if (s.type === 'blue') {
          // area spinout
          for (const k of karts) {
            if (k === s.owner) continue;
            const dx = k.pos.x - s.pos.x, dz = k.pos.z - s.pos.z;
            if (dx * dx + dz * dz < 90) {
              if (k.spinOut(1)) ev.push({ type: 'explode', kart: k });
            }
          }
        }
      }
    }
    this.shells = this.shells.filter(s => {
      if (s.life <= 0) { this.scene.remove(s.mesh); return false; }
      return true;
    });

    // bananas
    for (const b of this.bananas) {
      b.life -= dt;
      for (const k of karts) {
        if (k.invulnerable) continue;
        const dx = k.pos.x - b.pos.x, dz = k.pos.z - b.pos.z;
        if (dx * dx + dz * dz < 1.8) {
          if (k.slip()) ev.push({ type: 'slip', kart: k });
          b.life = 0;
          break;
        }
      }
    }
    this.bananas = this.bananas.filter(b => {
      if (b.life <= 0) { this.scene.remove(b.mesh); return false; }
      return true;
    });

    return ev;
  }

  // apply a picked item to its owner; returns an event or null
  useItem(kart, karts) {
    const item = kart.item;
    if (!item) return null;
    let ev = null;
    if (item.type === 'mushroom' || item.type === 'triple') {
      kart.applyBoost(9, 0.95);
      if (item.type === 'triple') {
        item.charges = (item.charges ?? 3) - 1;
        kart.item = item.charges > 0 ? item : null;
      } else {
        kart.item = null;
      }
      ev = { type: 'mushroom', kart };
    } else if (item.type === 'green' || item.type === 'red' || item.type === 'blue') {
      this.spawnShell(item.type, kart);
      kart.item = null;
      ev = { type: 'shellFire', shell: item.type, kart };
    } else if (item.type === 'banana') {
      this.spawnBanana(kart);
      kart.item = null;
      ev = { type: 'bananaDrop', kart };
    } else if (item.type === 'lightning') {
      for (const k of karts) {
        if (k !== kart && !k.finished) {
          if (k.applyLightning) { k.applyLightning(); ev = { type: 'lightning', kart: k }; }
        }
      }
      kart.item = null;
      ev = { type: 'lightning', kart };
    } else if (item.type === 'star') {
      kart.applyStar();
      kart.item = null;
      ev = { type: 'star', kart };
    }
    return ev;
  }
}