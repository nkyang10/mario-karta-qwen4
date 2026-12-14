// Spline-based circuit: Catmull-Rom loop sampled into road/curb/runoff ribbons,
// plus checkpoints, item boxes, boost pads, coins, and decorations.
import * as THREE from 'three';

export const HALF_WIDTH = 7;      // road half-width
export const RUNOFF = 5.5;        // grass margin before the invisible wall
export const SAMPLES = 1200;
export const CHECKPOINTS = 8;

// deterministic RNG so the track/decor is identical every run
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CONTROL_POINTS = [
  [0, 0, 0], [62, 0, -26], [118, 3, -74], [128, 7, -142], [96, 10, -196],
  [36, 10, -224], [-30, 7, -220], [-78, 3, -186], [-96, 0, -132], [-74, 1.5, -92],
  [-34, 4, -84], [-22, 7, -44], [-58, 8, -14], [-96, 6, 26], [-84, 2, 76],
  [-28, 0, 90], [30, 0, 64],
].map(([x, y, z]) => new THREE.Vector3(x * 1.6, y * 1.4, z * 1.6));

export class Track {
  constructor() {
    const curve = new THREE.CatmullRomCurve3(CONTROL_POINTS, true, 'catmullrom', 0.5);
    this.length = curve.getLength();
    this.spacing = this.length / SAMPLES;
    const up = new THREE.Vector3(0, 1, 0);
    this.P = []; this.T = []; this.R = [];
    for (let i = 0; i < SAMPLES; i++) {
      const u = i / SAMPLES;
      const p = curve.getPointAt(u);
      const t = curve.getTangentAt(u).normalize();
      const r = new THREE.Vector3().crossVectors(t, up).normalize(); // right vector
      this.P.push(p); this.T.push(t); this.R.push(r);
    }
    this.cpIdx = [];
    for (let k = 0; k < CHECKPOINTS; k++) this.cpIdx.push(Math.floor(k * SAMPLES / CHECKPOINTS));

    // boost pads & item box rows (fractions of the lap)
    this.boostPads = [0.16, 0.47, 0.78].map(f => Math.floor(f * SAMPLES));
    this.itemBoxRows = [0.11, 0.40, 0.66, 0.90].map(f => Math.floor(f * SAMPLES));
    this.coins = [];
    const rng = mulberry32(1234);
    for (let c = 0; c < 26; c++) {
      const idx = Math.floor((c + 0.5) / 26 * SAMPLES + (rng() - 0.5) * 20) % SAMPLES;
      this.coins.push({ idx: (idx + SAMPLES) % SAMPLES, lat: (rng() - 0.5) * 9 });
    }

    this.group = new THREE.Group();
    this._buildRibbons();
    this._buildStartLine();
    this._buildDecorations(rng);
  }

  wrap(i) { return ((i % SAMPLES) + SAMPLES) % SAMPLES; }

  _ribbon(innerOff, outerOff, colorFn, yOff = 0) {
    const pos = [], col = [], idx = [];
    const c = new THREE.Color();
    for (let i = 0; i < SAMPLES; i++) {
      const j = (i + 1) % SAMPLES;
      colorFn(i, c);
      const a1 = this.P[i].clone().addScaledVector(this.R[i], innerOff); a1.y += yOff;
      const b1 = this.P[i].clone().addScaledVector(this.R[i], outerOff); b1.y += yOff;
      const a2 = this.P[j].clone().addScaledVector(this.R[j], innerOff); a2.y += yOff;
      const b2 = this.P[j].clone().addScaledVector(this.R[j], outerOff); b2.y += yOff;
      const base = pos.length / 3;
      for (const v of [a1, b1, b2, a1, b2, a2]) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); }
      idx.push(base, base + 1, base + 2, base + 3, base + 4, base + 5);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.group.add(m);
    return m;
  }

  _buildRibbons() {
    const roadA = new THREE.Color(0x555560), roadB = new THREE.Color(0x4d4d58);
    const curbR = new THREE.Color(0xe53935), curbW = new THREE.Color(0xf5f5f5);
    const grassA = new THREE.Color(0x63b440), grassB = new THREE.Color(0x5aa63b);
    const dirt = new THREE.Color(0x8d6e42);

    // road surface with subtle alternating blocks
    this._ribbon(-HALF_WIDTH, HALF_WIDTH, (i, c) => c.copy(((i >> 3) & 1) ? roadA : roadB));
    // red/white rumble curbs
    const curb = (side) => this._ribbon(
      side * HALF_WIDTH, side * (HALF_WIDTH + 1.3),
      (i, c) => c.copy(((i >> 2) & 1) ? curbR : curbW));
    curb(-1); curb(1);
    // grass runoff
    const grass = (side) => this._ribbon(
      side * (HALF_WIDTH + 1.3), side * (HALF_WIDTH + RUNOFF + 4),
      (i, c) => c.copy(((i >> 4) & 1) ? grassA : grassB), -0.05);
    grass(-1); grass(1);
    // dirt skirts under elevated sections
    const skirt = (side) => {
      const pos = [], col = [];
      for (let i = 0; i < SAMPLES; i++) {
        const j = (i + 1) % SAMPLES;
        const e1 = this.P[i].clone().addScaledVector(this.R[i], side * (HALF_WIDTH + RUNOFF + 4));
        const e2 = this.P[j].clone().addScaledVector(this.R[j], side * (HALF_WIDTH + RUNOFF + 4));
        const b1 = e1.clone(); b1.y -= 5; const b2 = e2.clone(); b2.y -= 5;
        for (const v of [e1, b1, b2, e1, b2, e2]) pos.push(v.x, v.y, v.z);
        for (let k = 0; k < 6; k++) col.push(dirt.r, dirt.g, dirt.b);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      this.group.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    };
    skirt(-1); skirt(1);

    // boost pads
    const padGeo = new THREE.PlaneGeometry(9, 5);
    for (const i of this.boostPads) {
      const pad = new THREE.Mesh(padGeo, new THREE.MeshBasicMaterial({ color: 0xff9800 }));
      pad.rotation.x = -Math.PI / 2;
      const p = this.P[i], t = this.T[i];
      pad.position.set(p.x, p.y + 0.06, p.z);
      pad.rotation.z = -Math.atan2(t.x, t.z);
      this.group.add(pad);
    }
  }

  _buildStartLine() {
    // checkered strip across the road at sample 0..6
    const white = new THREE.Color(0xffffff), black = new THREE.Color(0x222222);
    this._ribbon(-HALF_WIDTH, HALF_WIDTH, (i, c) => {
      const col = (i % 2 === 0) ? ((Math.floor(i / 1) + 0) % 2 ? white : black) : black;
      c.copy(i < 6 ? (((i * 7) >> 1) & 1 ? white : black) : col);
    }, 0.03);
    // start arch
    const p = this.P[0], r = this.R[0], t = this.T[0];
    const pillarGeo = new THREE.CylinderGeometry(0.5, 0.5, 9, 8);
    const pillarMat = new THREE.MeshLambertMaterial({ color: 0xd32f2f });
    for (const s of [-1, 1]) {
      const pil = new THREE.Mesh(pillarGeo, pillarMat);
      pil.position.copy(p).addScaledVector(r, s * (HALF_WIDTH + 2));
      pil.position.y += 4.5;
      this.group.add(pil);
    }
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry((HALF_WIDTH + 2.5) * 2, 2.2, 1),
      new THREE.MeshLambertMaterial({ color: 0xffd23f }));
    banner.position.copy(p); banner.position.y += 9;
    banner.rotation.y = Math.atan2(t.x, t.z);
    this.group.add(banner);
  }

  _questionTexture() {
    if (typeof document === 'undefined') return null; // node (smoke tests)
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffb300'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#fff'; g.font = 'bold 48px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('?', 32, 34);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _buildDecorations(rng) {
    // ground
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(4000, 4000),
      new THREE.MeshLambertMaterial({ color: 0x5aa63b }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.12;
    this.group.add(ground);

    // trees outside the runoff
    const trunkGeo = new THREE.CylinderGeometry(0.35, 0.45, 2.4, 6);
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x795548 });
    const leafGeo = new THREE.ConeGeometry(2.2, 4.5, 7);
    const leafMat = new THREE.MeshLambertMaterial({ color: 0x2e7d32 });
    for (let k = 0; k < 70; k++) {
      const i = Math.floor(rng() * SAMPLES);
      const side = rng() < 0.5 ? -1 : 1;
      const lat = side * (HALF_WIDTH + RUNOFF + 7 + rng() * 34);
      const p = this.P[i].clone().addScaledVector(this.R[i], lat);
      const s = 0.8 + rng() * 0.9;
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(trunkGeo, trunkMat); trunk.position.y = 1.2;
      const leaf = new THREE.Mesh(leafGeo, leafMat); leaf.position.y = 4.2;
      tree.add(trunk, leaf);
      tree.position.copy(p); tree.scale.setScalar(s);
      this.group.add(tree);
    }

    // clouds
    const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    for (let k = 0; k < 10; k++) {
      const cl = new THREE.Group();
      for (let b = 0; b < 3; b++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(6 + rng() * 5, 8, 6), cloudMat);
        s.position.set(b * 7 - 7 + rng() * 3, rng() * 2, rng() * 4);
        s.scale.y = 0.55;
        cl.add(s);
      }
      cl.position.set((rng() - 0.5) * 900, 90 + rng() * 50, (rng() - 0.5) * 900);
      this.group.add(cl);
    }

    // item boxes (rotating "?" cubes) — created by items.js via this texture
    this.qTex = this._questionTexture();

    // coin meshes
    const coinGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.12, 14);
    const coinMat = new THREE.MeshLambertMaterial({ color: 0xffd23f, emissive: 0x8a6d00 });
    this.coinMeshes = [];
    for (const c of this.coins) {
      const m = new THREE.Mesh(coinGeo, coinMat);
      const p = this.P[c.idx].clone().addScaledVector(this.R[c.idx], c.lat);
      m.position.set(p.x, p.y + 0.9, p.z);
      m.rotation.x = Math.PI / 2;
      this.group.add(m);
      this.coinMeshes.push(m);
    }
  }

  // ---- queries -----------------------------------------------------------

  // nearest sample index; hint accelerates the search
  nearest(pos, hint = -1) {
    let best = -1, bestD = Infinity;
    const scan = (i) => {
      i = this.wrap(i);
      const p = this.P[i];
      const dx = pos.x - p.x, dy = (pos.y - p.y) * 0.3, dz = pos.z - p.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    };
    if (hint >= 0) { for (let k = -48; k <= 48; k++) scan(hint + k); }
    else { for (let i = 0; i < SAMPLES; i += 4) scan(i); for (let k = best - 4; k <= best + 4; k++) scan(k); }
    return best;
  }

  lateral(idx, pos) {
    const p = this.P[idx];
    return (pos.x - p.x) * this.R[idx].x + (pos.z - p.z) * this.R[idx].z;
  }

  // 2D curvature sign/strength around sample i (for AI & minimap)
  curvature(i) {
    const a = this.T[this.wrap(i)], b = this.T[this.wrap(i + 10)];
    return a.x * b.z - a.z * b.x; // y of cross(a,b): >0 turning one way
  }

  headingAt(i) { return Math.atan2(this.T[this.wrap(i)].x, this.T[this.wrap(i)].z); }

  // normalized 2D points for the HUD minimap
  minimapPoints(w, h, pad = 14) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of this.P) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    }
    const sx = (w - pad * 2) / (maxX - minX), sz = (h - pad * 2) / (maxZ - minZ);
    const s = Math.min(sx, sz);
    const ox = pad + ((w - pad * 2) - (maxX - minX) * s) / 2;
    const oz = pad + ((h - pad * 2) - (maxZ - minZ) * s) / 2;
    return this.P.map(p => ({ x: ox + (p.x - minX) * s, y: oz + (p.z - minZ) * s }));
  }
}