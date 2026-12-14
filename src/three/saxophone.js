import * as THREE from 'three';

/*
 * A procedural alto saxophone.
 * Units are metres; the instrument stands about 0.68 m tall, bell up,
 * keys facing +z (towards the default camera), neck curving towards −x.
 */

const v3 = (x, y, z = 0) => new THREE.Vector3(x, y, z);

function crScalar(arr, t) {
  const n = arr.length;
  const i = Math.min(Math.max(Math.floor(t), 0), n - 2);
  const f = t - i;
  const p0 = arr[Math.max(i - 1, 0)];
  const p1 = arr[i];
  const p2 = arr[i + 1];
  const p3 = arr[Math.min(i + 2, n - 1)];
  return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
}

/* Tube swept along a Catmull-Rom path with a radius that varies per control
 * point. Uses rotation-minimising frames and slope-corrected normals so the
 * conical bore and the bell flare shade correctly. */
export function sweptTube(points, radii, { segments = 360, radial = 64 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const n = points.length;
  const P = [];
  const R = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    P.push(curve.getPoint(t));
    R.push(Math.max(0.0004, crScalar(radii, t * (n - 1))));
  }
  const T = P.map((p, i) => P[Math.min(i + 1, segments)].clone().sub(P[Math.max(i - 1, 0)]).normalize());
  const N = [];
  const B = [];
  const n0 = v3(0, 0, 1);
  if (Math.abs(T[0].dot(n0)) > 0.9) n0.set(1, 0, 0);
  n0.sub(T[0].clone().multiplyScalar(T[0].dot(n0))).normalize();
  N.push(n0);
  B.push(new THREE.Vector3().crossVectors(T[0], n0).normalize());
  for (let i = 1; i <= segments; i++) {
    const nn = N[i - 1].clone();
    nn.sub(T[i].clone().multiplyScalar(T[i].dot(nn))).normalize();
    N.push(nn);
    B.push(new THREE.Vector3().crossVectors(T[i], nn).normalize());
  }

  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  const dir = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const a = Math.max(i - 1, 0);
    const b = Math.min(i + 1, segments);
    const ds = P[b].distanceTo(P[a]) || 1e-6;
    const slope = (R[b] - R[a]) / ds;
    for (let j = 0; j <= radial; j++) {
      // offset by π so the front (+N) sits in the middle of the texture (u = .5)
      const ang = (j / radial) * Math.PI * 2 + Math.PI;
      dir.copy(N[i]).multiplyScalar(Math.cos(ang)).addScaledVector(B[i], Math.sin(ang));
      pos.push(P[i].x + dir.x * R[i], P[i].y + dir.y * R[i], P[i].z + dir.z * R[i]);
      nrm.copy(dir).addScaledVector(T[i], -slope).normalize();
      nor.push(nrm.x, nrm.y, nrm.z);
      uv.push(j / radial, i / segments);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = (i + 1) * (radial + 1) + j;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(idx);

  // surface frame at parameter t and angle (0 = +N, the front)
  function frame(t, angle = 0) {
    const f = THREE.MathUtils.clamp(t, 0, 1) * segments;
    const i = Math.min(Math.floor(f), segments - 1);
    const k = f - i;
    const p = P[i].clone().lerp(P[i + 1], k);
    const r = R[i] + (R[i + 1] - R[i]) * k;
    const tn = T[i].clone().lerp(T[i + 1], k).normalize();
    const nn = N[i].clone().lerp(N[i + 1], k).normalize();
    const bn = B[i].clone().lerp(B[i + 1], k).normalize();
    const out = nn.clone().multiplyScalar(Math.cos(angle)).addScaledVector(bn, Math.sin(angle)).normalize();
    return { point: p, radius: r, normal: out, tangent: tn, surface: p.clone().addScaledVector(out, r) };
  }
  // parameter whose centreline point is nearest a given height on the straight part
  function tAtY(y, from = 0, to = 0.45) {
    let best = from;
    let bd = Infinity;
    for (let i = Math.floor(from * segments); i <= Math.floor(to * segments); i++) {
      const d = Math.abs(P[i].y - y);
      if (d < bd) { bd = d; best = i / segments; }
    }
    return best;
  }
  return { geometry, curve, frame, tAtY, P, R, T, segments };
}

/* ------------------------------------------------------------------ */
/* Procedural textures: aged lacquer + hand engraving on the bell      */
/* ------------------------------------------------------------------ */

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function engravingTextures(bellStartV) {
  const W = 1024;
  const H = 2048;
  const rough = document.createElement('canvas');
  rough.width = W; rough.height = H;
  const bump = document.createElement('canvas');
  bump.width = W; bump.height = H;
  const tint = document.createElement('canvas');
  tint.width = W; tint.height = H;
  const rg = rough.getContext('2d');
  const bg = bump.getContext('2d');
  const tg = tint.getContext('2d');
  const rnd = mulberry(1846); // the year Adolphe Sax patented the saxophone

  // base: roughness mid-grey, lacquer blotches (aged), brushed streaks along length
  rg.fillStyle = 'rgb(78,78,78)';
  rg.fillRect(0, 0, W, H);
  bg.fillStyle = 'rgb(128,128,128)';
  bg.fillRect(0, 0, W, H);
  tg.fillStyle = '#ffffff';
  tg.fillRect(0, 0, W, H);
  for (let i = 0; i < 260; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const r = 20 + rnd() * 140;
    const g = rg.createRadialGradient(x, y, 0, x, y, r);
    const val = 60 + rnd() * 70;
    g.addColorStop(0, `rgba(${val},${val},${val},0.35)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    rg.fillStyle = g;
    rg.fillRect(x - r, y - r, r * 2, r * 2);
    const tgG = tg.createRadialGradient(x, y, 0, x, y, r);
    const d = 200 + rnd() * 40;
    tgG.addColorStop(0, `rgba(${d},${d - 10},${d - 30},0.22)`);
    tgG.addColorStop(1, 'rgba(255,255,255,0)');
    tg.fillStyle = tgG;
    tg.fillRect(x - r, y - r, r * 2, r * 2);
  }
  rg.globalAlpha = 0.06;
  for (let i = 0; i < 900; i++) {
    const x = rnd() * W;
    rg.strokeStyle = rnd() > 0.5 ? '#fff' : '#000';
    rg.lineWidth = 0.6 + rnd();
    rg.beginPath();
    rg.moveTo(x, rnd() * H);
    rg.lineTo(x + (rnd() - 0.5) * 6, rnd() * H);
    rg.stroke();
  }
  rg.globalAlpha = 1;

  // engraving: floral scrolls on the front of the bell
  const top = 0;
  const bottom = (1 - bellStartV) * H; // canvas y=0 is v=1 (flipY)
  const cx0 = W * 0.5;
  const strokes = [];
  function spiral(cx, cy, r0, turns, dirSign, squash) {
    const pts = [];
    const steps = 90;
    for (let s = 0; s <= steps; s++) {
      const k = s / steps;
      const a = dirSign * k * turns * Math.PI * 2;
      const r = r0 * (1 - k * 0.86);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * squash]);
    }
    strokes.push(pts);
  }
  function leaf(x, y, len, ang, w) {
    const pts = [];
    for (let s = 0; s <= 24; s++) {
      const k = s / 24;
      const off = Math.sin(k * Math.PI) * w;
      pts.push([x + Math.cos(ang) * len * k - Math.sin(ang) * off, y + Math.sin(ang) * len * k + Math.cos(ang) * off]);
    }
    for (let s = 24; s >= 0; s--) {
      const k = s / 24;
      const off = -Math.sin(k * Math.PI) * w * 0.6;
      pts.push([x + Math.cos(ang) * len * k - Math.sin(ang) * off, y + Math.sin(ang) * len * k + Math.cos(ang) * off]);
    }
    strokes.push(pts);
  }
  const span = bottom - top;
  for (let row = 0; row < 7; row++) {
    const cy = top + span * (0.1 + row * 0.12);
    const n = 3 + (row % 2);
    for (let c = 0; c < n; c++) {
      const cx = cx0 + (c - (n - 1) / 2) * 120 + (rnd() - 0.5) * 30;
      const r = 26 + rnd() * 22;
      spiral(cx, cy, r, 1.6 + rnd() * 0.8, c % 2 ? 1 : -1, 0.8);
      for (let l = 0; l < 3; l++) leaf(cx + (rnd() - 0.5) * 50, cy + (rnd() - 0.5) * 50, 26 + rnd() * 26, rnd() * Math.PI * 2, 6 + rnd() * 5);
    }
  }
  // stems linking the scrolls
  for (let i = 0; i < 18; i++) {
    const pts = [];
    let x = cx0 + (rnd() - 0.5) * 360;
    let y = top + rnd() * span;
    let a = rnd() * Math.PI * 2;
    for (let s = 0; s < 40; s++) {
      a += (rnd() - 0.5) * 0.35;
      x += Math.cos(a) * 5;
      y += Math.sin(a) * 5;
      pts.push([x, y]);
    }
    strokes.push(pts);
  }
  // a fine border ring near the bell rim
  for (const yy of [top + 10, top + 22, bottom - 14]) strokes.push([[cx0 - 330, yy], [cx0 + 330, yy]]);

  for (const pts of strokes) {
    for (const [ctx, style, width] of [
      [rg, 'rgb(170,170,170)', 3.2],
      [bg, 'rgb(40,40,40)', 2.6],
      [tg, 'rgb(150,130,100)', 2.2],
    ]) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
  }
  const make = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    t.wrapS = THREE.RepeatWrapping;
    return t;
  };
  return { roughness: make(rough, false), bump: make(bump, false), tint: make(tint, true) };
}

/* ------------------------------------------------------------------ */

export function createMaterials() {
  return {
    brass: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#c8964a'),
      metalness: 1,
      roughness: 0.3,
      clearcoat: 0.12,
      clearcoatRoughness: 0.2,
      side: THREE.DoubleSide,
    }),
    keyBrass: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#d3a356'),
      metalness: 1,
      roughness: 0.2,
      clearcoat: 0.2,
      clearcoatRoughness: 0.1,
    }),
    darkBrass: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#8c6a3a'),
      metalness: 1,
      roughness: 0.5,
      side: THREE.DoubleSide,
    }),
    nickel: new THREE.MeshPhysicalMaterial({ color: new THREE.Color('#d4d2cc'), metalness: 1, roughness: 0.18 }),
    pearl: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ddd2bf'),
      roughness: 0.22,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      iridescence: 0.85,
      iridescenceIOR: 1.28,
      iridescenceThicknessMinimum: 180,
      iridescenceThicknessMaximum: 520,
      sheen: 0.4,
      sheenColor: new THREE.Color('#ffe9d0'),
    }),
    ebonite: new THREE.MeshPhysicalMaterial({ color: new THREE.Color('#030303'), roughness: 0.5, clearcoat: 0.45, clearcoatRoughness: 0.28 }),
    cane: new THREE.MeshPhysicalMaterial({ color: new THREE.Color('#b89c62'), roughness: 0.72, sheen: 0.3 }),
    pad: new THREE.MeshStandardMaterial({ color: new THREE.Color('#3b2a1c'), roughness: 0.9 }),
  };
}

function orient(obj, normal) {
  obj.quaternion.setFromUnitVectors(v3(0, 1, 0), normal.clone().normalize());
}

function rodBetween(a, b, r, mat, seg = 10) {
  const d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  orient(m, d);
  return m;
}

export function buildSaxophone() {
  const M = createMaterials();
  const root = new THREE.Group();
  root.name = 'saxophone';
  const shadowCasters = [];
  const add = (parent, mesh) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    shadowCasters.push(mesh);
    return mesh;
  };

  /* ---------------- body: conical bore, bow, bell ---------------- */
  const bodyPts = [
    v3(0, 0.475), v3(0, 0.4), v3(0, 0.3), v3(0, 0.2), v3(0, 0.1), v3(0.001, 0.035),
    v3(0.01, -0.012), v3(0.038, -0.038), v3(0.068, -0.022), v3(0.08, 0.018), v3(0.083, 0.08),
    v3(0.086, 0.13), v3(0.088, 0.162), v3(0.091, 0.186, 0.003), v3(0.094, 0.205, 0.006),
    v3(0.097, 0.219, 0.009), v3(0.1, 0.229, 0.012), v3(0.102, 0.2345, 0.014),
  ];
  const bodyR = [0.0118, 0.0136, 0.016, 0.0185, 0.021, 0.0226, 0.0238, 0.0248, 0.0256, 0.0266, 0.028, 0.0298, 0.0322, 0.0362, 0.0422, 0.0502, 0.0585, 0.0652];
  const bellStartT = 12 / (bodyPts.length - 1);
  const body = sweptTube(bodyPts, bodyR, { segments: 420, radial: 72 });
  const tex = engravingTextures(bellStartT);
  const bodyMat = M.brass.clone();
  bodyMat.roughnessMap = tex.roughness;
  bodyMat.bumpMap = tex.bump;
  bodyMat.bumpScale = 0.9;
  bodyMat.map = tex.tint;
  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'body';
  root.add(bodyGroup);
  add(bodyGroup, new THREE.Mesh(body.geometry, bodyMat));

  // bell rim and decorative bands
  const end = body.frame(1);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(end.radius + 0.0012, 0.0028, 16, 96), M.keyBrass);
  rim.position.copy(end.point);
  rim.quaternion.setFromUnitVectors(v3(0, 0, 1), end.tangent);
  add(bodyGroup, rim);
  const bands = [
    [5.4 / 17, 0.0024],
    [5.8 / 17, 0.0016],
    [9.3 / 17, 0.0024],
    [9.7 / 17, 0.0016],
    [12.0 / 17, 0.0022],
  ];
  for (const [t, w] of bands) {
    const f = body.frame(t);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(f.radius + 0.0006, w, 12, 72), M.keyBrass);
    ring.position.copy(f.point);
    ring.quaternion.setFromUnitVectors(v3(0, 0, 1), f.tangent);
    add(bodyGroup, ring);
  }
  // body ↔ bell brace
  const bA = body.frame(body.tAtY(0.075), -Math.PI / 2).surface;
  const bB = body.frame(10.0 / 17, Math.PI / 2).surface;
  add(bodyGroup, rodBetween(bA, bB, 0.0035, M.keyBrass));
  for (const p of [bA, bB]) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.005, 16, 12), M.keyBrass);
    s.position.copy(p);
    add(bodyGroup, s);
  }
  // neck receiver
  const rec = new THREE.Mesh(new THREE.CylinderGeometry(0.0142, 0.0136, 0.022, 48), M.keyBrass);
  rec.position.set(0, 0.47, 0);
  add(bodyGroup, rec);
  const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.012, 12), M.keyBrass);
  screw.position.set(-0.016, 0.47, 0.004);
  screw.rotation.z = Math.PI / 2;
  add(bodyGroup, screw);
  const screwHead = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 16, 12), M.keyBrass);
  screwHead.position.set(-0.023, 0.47, 0.004);
  screwHead.scale.set(0.6, 1, 1);
  add(bodyGroup, screwHead);
  // strap ring (back)
  const sr = body.frame(body.tAtY(0.27), Math.PI);
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.0055, 0.0012, 8, 24), M.keyBrass);
  strap.position.copy(sr.surface).addScaledVector(sr.normal, 0.006);
  strap.lookAt(strap.position.clone().add(v3(1, 0, 0)));
  add(bodyGroup, strap);
  // thumb rest (back)
  const tr = body.frame(body.tAtY(0.24), Math.PI);
  const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.004, 0.012), M.keyBrass);
  thumb.position.copy(tr.surface).addScaledVector(tr.normal, 0.006);
  orient(thumb, tr.normal);
  add(bodyGroup, thumb);

  /* ---------------- neck ("esek") ---------------- */
  const neckGroup = new THREE.Group();
  neckGroup.name = 'neck';
  root.add(neckGroup);
  const neckPts = [v3(0, 0.462), v3(0, 0.5), v3(-0.002, 0.54), v3(-0.012, 0.572), v3(-0.032, 0.596), v3(-0.058, 0.61), v3(-0.085, 0.616), v3(-0.101, 0.618)];
  const neckR = [0.0121, 0.0118, 0.0112, 0.0105, 0.0098, 0.0091, 0.0086, 0.0084];
  const neck = sweptTube(neckPts, neckR, { segments: 160, radial: 48 });
  add(neckGroup, new THREE.Mesh(neck.geometry, M.brass));
  // neck tenon ring + cork end
  const nEnd = neck.frame(1);
  const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.0088, 0.0088, 0.012, 32), M.pad);
  cork.position.copy(nEnd.point).addScaledVector(nEnd.tangent, 0.004);
  orient(cork, nEnd.tangent);
  add(neckGroup, cork);
  // octave key arm over the neck
  const ok = [];
  for (let i = 0; i <= 12; i++) {
    const t = 0.32 + i * 0.03;
    const f = neck.frame(t, -0.2);
    ok.push(f.surface.clone().addScaledVector(f.normal, 0.0045));
  }
  const okCurve = new THREE.CatmullRomCurve3(ok);
  add(neckGroup, new THREE.Mesh(new THREE.TubeGeometry(okCurve, 40, 0.0016, 8), M.keyBrass));
  const okPad = neck.frame(0.68, -0.2);
  const okCup = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.003, 24), M.keyBrass);
  okCup.position.copy(okPad.surface).addScaledVector(okPad.normal, 0.003);
  orient(okCup, okPad.normal);
  add(neckGroup, okCup);
  const okRing = new THREE.Mesh(new THREE.TorusGeometry(neck.frame(0.3).radius + 0.0008, 0.0016, 10, 40), M.keyBrass);
  const okRF = neck.frame(0.3);
  okRing.position.copy(okRF.point);
  okRing.quaternion.setFromUnitVectors(v3(0, 0, 1), okRF.tangent);
  add(neckGroup, okRing);

  /* ---------------- mouthpiece, reed, ligature ---------------- */
  const mpGroup = new THREE.Group();
  mpGroup.name = 'mouthpiece';
  root.add(mpGroup);
  const prof = [
    [0.0, 0], [0.0112, 0], [0.0121, 0.004], [0.0122, 0.03], [0.0118, 0.044], [0.0108, 0.056], [0.0092, 0.065], [0.0072, 0.071], [0.0042, 0.0752], [0.0, 0.0762],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const mpGeo = new THREE.LatheGeometry(prof, 64);
  {
    const p = mpGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i);
      const y = p.getY(i);
      let z = p.getZ(i);
      const f = THREE.MathUtils.smoothstep(y, 0.03, 0.0762);
      const r = Math.hypot(x, z) || 1e-6;
      // flat table underneath (lathe −x becomes world −y after rotation)
      x = Math.max(x, -r * (1 - 0.55 * f) + 0.0);
      // sloping beak on top
      x = Math.min(x, r * (1 - 0.72 * Math.pow(f, 1.25)));
      z *= 1 + 0.18 * f;
      p.setXYZ(i, x, y, z);
    }
    mpGeo.computeVertexNormals();
  }
  const mp = new THREE.Mesh(mpGeo, M.ebonite);
  mp.rotation.z = Math.PI / 2; // lathe +y → world −x
  mpGroup.position.copy(nEnd.point).addScaledVector(nEnd.tangent, -0.012);
  mpGroup.position.y -= 0.0;
  add(mpGroup, mp);
  // reed (on the table, underneath)
  const reedGeo = new THREE.BoxGeometry(0.072, 0.0024, 0.0128, 24, 1, 4);
  {
    const p = reedGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i); // −0.036..0.036 ; tip at −x
      const k = THREE.MathUtils.smoothstep(-x, -0.005, 0.036);
      p.setY(i, p.getY(i) * (1 - 0.8 * k));
      p.setZ(i, p.getZ(i) * (1 + 0.06 * k));
    }
    reedGeo.computeVertexNormals();
  }
  const reed = new THREE.Mesh(reedGeo, M.cane);
  reed.name = 'reed';
  reed.position.set(-0.04, -0.0062, 0);
  const reedHolder = new THREE.Group();
  reedHolder.name = 'reed';
  reedHolder.position.copy(mpGroup.position);
  root.add(reedHolder);
  add(reedHolder, reed);
  // ligature: two nickel bands + screws
  const ligGroup = new THREE.Group();
  ligGroup.name = 'ligature';
  ligGroup.position.copy(mpGroup.position);
  root.add(ligGroup);
  for (const x of [-0.012, -0.027]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.0134, 0.0016, 12, 48), M.nickel);
    band.position.set(x, -0.0005, 0);
    band.rotation.y = Math.PI / 2;
    band.scale.set(1, 1.02, 1.1);
    add(ligGroup, band);
    const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.0014, 0.0014, 0.012, 10), M.nickel);
    sc.position.set(x, -0.012, 0.012);
    sc.rotation.x = Math.PI / 2;
    add(ligGroup, sc);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.0036, 0.0036, 0.004, 18), M.nickel);
    head.position.set(x, -0.012, 0.019);
    head.rotation.x = Math.PI / 2;
    add(ligGroup, head);
  }
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.0016, 0.012), M.nickel);
  plate.position.set(-0.0195, -0.0108, 0);
  add(ligGroup, plate);

  /* ---------------- keywork ---------------- */
  const keysGroup = new THREE.Group();
  keysGroup.name = 'keys';
  root.add(keysGroup);
  const keys = [];
  const rnd = mulberry(7);

  function makeKey({ name, t, angle, r, pearl = false, note = null, guard = false, playable = true }) {
    const f = body.frame(t, angle);
    const g = new THREE.Group();
    g.name = name;
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.88, r * 0.9, 0.006, 40, 1, true), M.darkBrass);
    chimney.position.copy(f.surface).addScaledVector(f.normal, 0.001);
    orient(chimney, f.normal);
    add(bodyGroup, chimney);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.97, 0.0042, 48), M.keyBrass);
    cup.position.set(0, 0, 0);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.94, r * 0.94, 0.0016, 40), M.pad);
    pad.position.y = -0.0026;
    g.add(pad);
    add(g, cup);
    let hit = cup;
    let pearlMesh = null;
    if (pearl) {
      const pm = M.pearl.clone();
      pearlMesh = new THREE.Mesh(new THREE.SphereGeometry(r * 0.6, 32, 16), pm);
      pearlMesh.scale.set(1, 0.36, 1);
      pearlMesh.position.y = 0.0028;
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.66, r * 0.66, 0.0018, 32), M.keyBrass);
      seat.position.y = 0.0024;
      add(g, seat);
      add(g, pearlMesh);
      hit = pearlMesh;
    }
    g.position.copy(f.surface).addScaledVector(f.normal, 0.0072);
    orient(g, f.normal);
    keysGroup.add(g);
    const key = {
      name,
      group: g,
      normal: f.normal.clone(),
      rest: g.position.clone(),
      hit,
      cup,
      pearl: pearlMesh,
      note,
      playable,
      press: 0,
      pressTarget: 0,
      glow: 0,
      jitter: rnd(),
      surface: f.surface.clone(),
    };
    hit.userData.key = key;
    cup.userData.key = key;
    keys.push(key);
    if (guard) {
      const pts = [];
      for (let i = 0; i <= 16; i++) {
        const a = angle - 0.9 + (i / 16) * 1.8;
        const ff = body.frame(t + Math.sin((i / 16) * Math.PI) * 0.0, a);
        pts.push(ff.surface.clone().addScaledVector(ff.normal, 0.012 + Math.sin((i / 16) * Math.PI) * 0.01));
      }
      add(bodyGroup, new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.0013, 8), M.keyBrass));
    }
    return key;
  }

  const ty = (y) => body.tAtY(y);
  // concert pitches for an alto in E♭ (written B, A, G sound D4, C4, B♭3)
  const C = (n) => 440 * Math.pow(2, (n - 69) / 12);
  makeKey({ name: 'B', t: ty(0.392), angle: 0, r: 0.0102, pearl: true, note: C(62) });
  makeKey({ name: 'bis', t: ty(0.372), angle: -0.35, r: 0.0046, note: C(70) });
  makeKey({ name: 'A', t: ty(0.348), angle: 0, r: 0.0112, pearl: true, note: C(60) });
  makeKey({ name: 'G', t: ty(0.302), angle: 0, r: 0.0122, pearl: true, note: C(58) });
  makeKey({ name: 'Gis', t: ty(0.27), angle: -0.95, r: 0.0108, note: C(56) });
  makeKey({ name: 'F', t: ty(0.214), angle: 0, r: 0.0132, pearl: true, note: C(56) });
  makeKey({ name: 'E', t: ty(0.168), angle: 0, r: 0.0142, pearl: true, note: C(55) });
  makeKey({ name: 'D', t: ty(0.122), angle: 0, r: 0.0152, pearl: true, note: C(53) });
  makeKey({ name: 'C', t: ty(0.068), angle: -0.75, r: 0.0172, note: C(51), guard: true });
  makeKey({ name: 'Es', t: ty(0.05), angle: -1.55, r: 0.0152, note: C(54) });
  makeKey({ name: 'Cis', t: 8.6 / 17, angle: 0.35, r: 0.0162, note: C(49) });
  makeKey({ name: 'H_low', t: 10.6 / 17, angle: 0.55, r: 0.0178, note: C(50), guard: true });
  makeKey({ name: 'B_low', t: 11.4 / 17, angle: 0.1, r: 0.0186, note: C(49) });
  // palm keys
  makeKey({ name: 'palmD', t: ty(0.452), angle: 1.25, r: 0.0072, note: C(74) });
  makeKey({ name: 'palmEs', t: ty(0.43), angle: 1.55, r: 0.0072, note: C(75) });
  makeKey({ name: 'palmF', t: ty(0.41), angle: 1.15, r: 0.0068, note: C(77) });
  // side keys
  makeKey({ name: 'sideC', t: ty(0.19), angle: -1.35, r: 0.0062, note: C(63) });
  makeKey({ name: 'sideB', t: ty(0.165), angle: -1.45, r: 0.0062, note: C(65) });
  makeKey({ name: 'highE', t: ty(0.235), angle: -1.25, r: 0.0058, note: C(67) });

  // key rods and posts on the front-right and left
  const rodLines = [
    { angle: -0.55, y0: 0.1, y1: 0.41, off: 0.0105 },
    { angle: 0.62, y0: 0.29, y1: 0.46, off: 0.0095 },
    { angle: -1.1, y0: 0.04, y1: 0.25, off: 0.0105 },
  ];
  for (const rl of rodLines) {
    const pts = [];
    for (let i = 0; i <= 20; i++) {
      const y = rl.y0 + ((rl.y1 - rl.y0) * i) / 20;
      const f = body.frame(ty(y), rl.angle);
      pts.push(f.surface.clone().addScaledVector(f.normal, rl.off));
    }
    add(bodyGroup, new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.0017, 8), M.keyBrass));
    for (let i = 0; i <= 4; i++) {
      const y = rl.y0 + ((rl.y1 - rl.y0) * i) / 4;
      const f = body.frame(ty(y), rl.angle);
      const a = f.surface.clone();
      const b = f.surface.clone().addScaledVector(f.normal, rl.off);
      add(bodyGroup, rodBetween(a, b, 0.0019, M.keyBrass));
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.0026, 12, 10), M.keyBrass);
      ball.position.copy(b);
      add(bodyGroup, ball);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.005, 0.0016, 16), M.keyBrass);
      foot.position.copy(a);
      orient(foot, f.normal);
      add(bodyGroup, foot);
    }
  }
  // arms from main key cups to the rod
  for (const k of keys) {
    if (!['B', 'A', 'G', 'F', 'E', 'D', 'Gis', 'C'].includes(k.name)) continue;
    const y = k.surface.y;
    const rf = body.frame(ty(y), -0.55);
    const target = rf.surface.clone().addScaledVector(rf.normal, 0.0105);
    const arm = rodBetween(k.group.position.clone(), target, 0.0012, M.keyBrass);
    keysGroup.add(arm);
    arm.userData.armFor = k;
    k.arm = arm;
  }

  // centre the instrument around the origin
  const box = new THREE.Box3().setFromObject(root);
  const centre = box.getCenter(new THREE.Vector3());
  root.children.forEach((c) => c.position.sub(centre));

  const explodeParts = [
    { obj: mpGroup, dir: v3(-0.13, 0.06, 0.0), delay: 0.0 },
    { obj: ligGroup, dir: v3(-0.16, 0.12, 0.05), delay: 0.05 },
    { obj: reedHolder, dir: v3(-0.12, -0.06, 0.07), delay: 0.08 },
    { obj: neckGroup, dir: v3(-0.05, 0.11, 0.0), delay: 0.12 },
  ].map((p) => ({ ...p, base: p.obj.position.clone() }));

  function setExplode(e) {
    for (const p of explodeParts) {
      const k = easeOutCubic(THREE.MathUtils.clamp((e - p.delay) / (1 - p.delay), 0, 1));
      p.obj.position.copy(p.base).addScaledVector(p.dir, k);
    }
    keys.forEach((k, i) => {
      const s = easeOutCubic(THREE.MathUtils.clamp((e - 0.1 - k.jitter * 0.25) / 0.6, 0, 1));
      k.explode = s * (0.045 + k.jitter * 0.03);
    });
  }

  function update(dt) {
    for (const k of keys) {
      k.press += (k.pressTarget - k.press) * (1 - Math.exp(-dt * 28));
      const out = (k.explode || 0) - k.press * 0.0036;
      k.group.position.copy(k.rest).addScaledVector(k.normal, out);
      if (k.arm) k.arm.visible = (k.explode || 0) < 0.004;
      const target = k.glowTarget || 0;
      k.glow += (target - k.glow) * (1 - Math.exp(-dt * 12));
      if (k.pearl) k.pearl.material.emissive.setRGB(0.55 * k.glow, 0.38 * k.glow, 0.16 * k.glow);
    }
  }

  // anchors for the exploded-view captions, in root-local space
  const anchors = {
    mouthpiece: () => mpGroup.position.clone().add(v3(-0.04, 0.012, 0)),
    reed: () => reedHolder.position.clone().add(v3(-0.05, -0.008, 0)),
    ligature: () => ligGroup.position.clone().add(v3(-0.02, 0.016, 0)),
    neck: () => neckGroup.position.clone().add(neck.frame(0.55).point),
    keys: () => keys.find((k) => k.name === 'F').group.position.clone().add(keysGroup.position),
    bell: () => body.frame(1).point.clone().sub(centre).add(v3(0.02, 0.02, 0)),
  };

  return { root, keys, setExplode, update, anchors, shadowCasters, materials: M };
}

function easeOutCubic(x) {
  return 1 - Math.pow(1 - x, 3);
}
