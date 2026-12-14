// Procedural toon-style kart + driver built from primitives, with
// inverted-hull ink outlines. Returns handles for animation.
import * as THREE from 'three';

let RAMP = null;
function ramp() {
  if (!RAMP) {
    RAMP = new THREE.DataTexture(
      new Uint8Array([120, 120, 120, 255, 190, 190, 190, 255, 255, 255, 255, 255]),
      3, 1, THREE.RGBAFormat);
    RAMP.minFilter = RAMP.magFilter = THREE.NearestFilter;
    RAMP.needsUpdate = true;
  }
  return RAMP;
}

const OUTLINE_MAT = new THREE.MeshBasicMaterial({ color: 0x241a33, side: THREE.BackSide });

function toon(color) {
  return new THREE.MeshToonMaterial({ color, gradientMap: ramp() });
}

function inked(mesh, thickness = 0.06) {
  const o = new THREE.Mesh(mesh.geometry, OUTLINE_MAT);
  o.scale.setScalar(1 + thickness);
  mesh.add(o);
  return mesh;
}

export function buildKart(char) {
  const g = new THREE.Group();

  // chassis
  const body = inked(new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 2.9), toon(char.kart)));
  body.position.y = 0.55;
  g.add(body);

  // nose cone
  const nose = inked(new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.62, 0.9, 10), toon(char.kart)), 0.08);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 0.55, 1.85);
  g.add(nose);

  // seat back
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.7, 0.3), toon(0x37474f));
  seat.position.set(0, 1.0, -0.9);
  g.add(seat);

  // bumper
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.3, 0.35), toon(0xcfd8dc));
  bumper.position.set(0, 0.42, 1.6);
  g.add(bumper);

  // wheels (front pair gets steering pivot)
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.36, 12);
  const wheelMat = toon(0x212121);
  const hubGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.38, 8);
  const hubMat = toon(char.color);
  const wheels = [];
  const frontPivots = [];
  const positions = [
    [-0.95, 0.42, 1.05, true], [0.95, 0.42, 1.05, true],
    [-0.95, 0.42, -1.05, false], [0.95, 0.42, -1.05, false],
  ];
  for (const [x, y, z, front] of positions) {
    const w = new THREE.Mesh(wheelGeo, wheelMat);
    w.rotation.z = Math.PI / 2;
    const hub = new THREE.Mesh(hubGeo, hubMat);
    hub.rotation.z = Math.PI / 2;
    w.add(hub);
    if (front) {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, z);
      pivot.add(w);
      g.add(pivot);
      frontPivots.push(pivot);
      wheels.push(w);
    } else {
      w.position.set(x, y, z);
      g.add(w);
      wheels.push(w);
    }
  }

  // driver: torso, head, cap
  const torso = inked(new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.4, 4, 8), toon(char.color)), 0.07);
  torso.position.set(0, 1.25, -0.35);
  g.add(torso);

  const head = inked(new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), toon(0xffcc80)), 0.05);
  head.position.set(0, 1.95, -0.35);
  g.add(head);

  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(char.kart));
  cap.position.set(0, 2.02, -0.35);
  g.add(cap);
  const brim = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.4), toon(char.kart));
  brim.position.set(0, 2.03, 0.05);
  g.add(brim);

  // exhaust pipes (boost flames attach here)
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffab40, transparent: true, opacity: 0.9 });
  const flames = [];
  for (const s of [-0.45, 0.45]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.5, 8), toon(0x90a4ae));
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(s, 0.62, -1.55);
    g.add(pipe);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.9, 8), flameMat.clone());
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(s, 0.62, -2.1);
    flame.visible = false;
    g.add(flame);
    flames.push(flame);
  }

  // star aura
  const aura = new THREE.Mesh(
    new THREE.SphereGeometry(2.1, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xfff176, transparent: true, opacity: 0.25 }));
  aura.position.y = 1;
  aura.visible = false;
  g.add(aura);

  g.traverse(o => { if (o.isMesh) o.castShadow = false; });

  return { group: g, wheels, frontPivots, flames, aura, body };
}