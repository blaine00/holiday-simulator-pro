// Low-poly raccoon: one continuous faceted mesh driven by a small skeleton.
// The torso and limbs are blended into a single skin, so joints bend instead of showing seams.
// Geometry is built once and shared by every raccoon. The model faces +Z with its feet at y = 0.
import * as THREE from 'three';

const COLORS = {
  fur: new THREE.Color('#6b645f'),
  furDark: new THREE.Color('#4e4743'),
  belly: new THREE.Color('#b5a792'),
  cream: new THREE.Color('#ece6da'),
  dark: new THREE.Color('#2b2523'),
  stripe: new THREE.Color('#4f4540'),
  black: new THREE.Color('#0b0b0d'),
  glint: new THREE.Color('#ffffff'),
};

const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

// Joint positions in the bind pose. `end` is where the bone's influence stops.
const JOINTS = [
  { name: 'hips', parent: null, at: v3(0, 0.62, 0), end: v3(0, 0.78, 0.01) },
  { name: 'chest', parent: 'hips', at: v3(0, 0.86, 0.01), end: v3(0, 1.14, 0.02) },
  { name: 'head', parent: 'chest', at: v3(0, 1.17, 0.03), end: null },
];
for (const [s, side] of [[-1, 'L'], [1, 'R']]) {
  JOINTS.push(
    { name: `arm${side}`, side: s, parent: 'chest', at: v3(s * 0.2, 1.05, 0), end: v3(s * 0.4, 0.86, 0) },
    { name: `fore${side}`, side: s, parent: `arm${side}`, at: v3(s * 0.4, 0.86, 0), end: v3(s * 0.56, 0.62, 0.03) },
    { name: `leg${side}`, side: s, parent: 'hips', at: v3(s * 0.14, 0.56, 0), end: v3(s * 0.17, 0.34, 0.03) },
    { name: `shin${side}`, side: s, parent: `leg${side}`, at: v3(s * 0.17, 0.34, 0.03), end: v3(s * 0.17, 0.11, -0.03) },
    { name: `foot${side}`, side: s, parent: `shin${side}`, at: v3(s * 0.17, 0.1, -0.03), end: v3(s * 0.18, 0.06, 0.18) }
  );
}
const TAIL_PATH = [v3(0, 0.56, -0.12), v3(0, 0.52, -0.38), v3(0, 0.58, -0.66), v3(0, 0.76, -0.9), v3(0, 1.0, -1.02)];
for (let i = 0; i < 4; i++) {
  JOINTS.push({ name: `tail${i}`, parent: i === 0 ? 'hips' : `tail${i - 1}`, at: TAIL_PATH[i], end: null });
}
const JOINT_INDEX = new Map(JOINTS.map((j, i) => [j.name, i]));

// ---------- Body skin (torso + limbs) ----------
// Tapered capsules, blended together: [from, to, radiusFrom, radiusTo]
const BODY_PARTS = [
  [v3(0, 0.6, -0.01), v3(0, 0.8, 0.02), 0.235, 0.225],
  [v3(0, 0.8, 0.02), v3(0, 1.03, 0), 0.225, 0.185],
  [v3(0, 1.03, 0), v3(0, 1.24, 0.03), 0.185, 0.15],
];
for (const s of [-1, 1]) {
  BODY_PARTS.push(
    [v3(s * 0.16, 1.05, 0), v3(s * 0.4, 0.86, 0), 0.115, 0.082],
    [v3(s * 0.4, 0.86, 0), v3(s * 0.53, 0.67, 0.02), 0.082, 0.062],
    [v3(s * 0.54, 0.65, 0.025), v3(s * 0.575, 0.585, 0.045), 0.076, 0.074],
    [v3(s * 0.13, 0.57, 0), v3(s * 0.17, 0.35, 0.03), 0.165, 0.105],
    [v3(s * 0.17, 0.35, 0.03), v3(s * 0.17, 0.12, -0.03), 0.105, 0.066],
    [v3(s * 0.17, 0.065, -0.04), v3(s * 0.185, 0.055, 0.17), 0.066, 0.078]
  );
}

const _ab = v3(0, 0, 0);
const _ap = v3(0, 0, 0);
function segDistance(p, a, b, ra = 0, rb = ra) {
  _ab.subVectors(b, a);
  _ap.subVectors(p, a);
  const t = THREE.MathUtils.clamp(_ap.dot(_ab) / _ab.lengthSq(), 0, 1);
  return _ap.addScaledVector(_ab, -t).length() - (ra + (rb - ra) * t);
}
function bodyField(p) {
  const k = 0.05;
  let d = Infinity;
  for (const [a, b, ra, rb] of BODY_PARTS) {
    const e = segDistance(p, a, b, ra, rb);
    if (d === Infinity) {
      d = e;
      continue;
    }
    const h = Math.max(k - Math.abs(d - e), 0) / k;
    d = Math.min(d, e) - h * h * k * 0.25;
  }
  return Math.max(d, 0.006 - p.y); // flat soles
}

function bodyColor(c) {
  const ax = Math.abs(c.x);
  const zigzag = Math.sin(Math.atan2(c.z, ax - 0.17) * 3) * 0.025;
  if (ax > 0.3) {
    if (c.y < 0.79 + zigzag) return COLORS.dark;
    return c.y < 0.88 ? COLORS.furDark : COLORS.fur;
  }
  if (c.y < 0.25 + zigzag) return COLORS.dark;
  if (c.y < 0.36) return COLORS.furDark;
  if (c.z > 0.085 && c.y > 0.55 && ax < 0.15 + (c.y > 0.7 ? 0.02 : -0.03)) return COLORS.belly;
  return COLORS.fur;
}

function bodyWeights(p) {
  const list = [];
  JOINTS.forEach((j, i) => {
    if (!j.end || (j.side && p.x * j.side < 0)) return;
    // Limb bones are thin, so measure the torso bones from nearer their surface
    const d = segDistance(p, j.at, j.end) - (j.side ? 0.06 : 0.17);
    list.push([i, Math.exp(-Math.max(d, -0.05) / 0.03)]);
  });
  list.sort((a, b) => b[1] - a[1]);
  const top = list.slice(0, 4);
  const sum = top.reduce((t, w) => t + w[1], 0);
  return top.map(([i, w]) => [i, w / sum]);
}

// ---------- Mesh assembly ----------
function buildGeometry() {
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const pos = [];
  const col = [];
  const skinI = [];
  const skinW = [];
  const e1 = v3(0, 0, 0);
  const e2 = v3(0, 0, 0);

  // Adds a triangle facing away from `inside`; `weights` is one [bone, weight] list per corner
  const tri = (pts, inside, color, weights, shade = 0.06) => {
    const n = e1.subVectors(pts[1], pts[0]).cross(e2.subVectors(pts[2], pts[0])).clone();
    if (n.lengthSq() < 1e-14) return;
    const mid = v3(0, 0, 0).add(pts[0]).add(pts[1]).add(pts[2]).divideScalar(3);
    const order = n.dot(mid.sub(inside)) >= 0 ? [0, 1, 2] : [0, 2, 1];
    const m = 1 + (rand() - 0.5) * 2 * shade;
    for (const i of order) {
      pos.push(pts[i].x, pts[i].y, pts[i].z);
      col.push(color.r * m, color.g * m, color.b * m);
      for (let w = 0; w < 4; w++) {
        const pair = weights[i][w];
        skinI.push(pair ? pair[0] : 0);
        skinW.push(pair ? pair[1] : 0);
      }
    }
  };
  const quad = (a, b, c, d, inside, color, wa, wb, wc, wd) => {
    if (rand() < 0.5) {
      tri([a, b, c], inside, color, [wa, wb, wc]);
      tri([a, c, d], inside, color, [wa, wc, wd]);
    } else {
      tri([a, b, d], inside, color, [wa, wb, wd]);
      tri([b, c, d], inside, color, [wb, wc, wd]);
    }
  };

  // 1. Body: polygonize the blended field with one vertex per surface cell
  const cell = 0.082;
  const min = v3(-0.779, -0.09, -0.41);
  const nx = 19;
  const ny = 19;
  const nz = 10;
  const at = (i, j, k) => v3(min.x + i * cell, min.y + j * cell, min.z + k * cell);
  const id = (i, j, k) => i + (nx + 1) * (j + (ny + 1) * k);
  const field = new Float32Array((nx + 1) * (ny + 1) * (nz + 1));
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) field[id(i, j, k)] = bodyField(at(i, j, k));

  const verts = new Map();
  const grad = (p) => {
    const h = 0.004;
    const d = (x, y, z) => bodyField(v3(p.x + x, p.y + y, p.z + z));
    return v3(d(h, 0, 0) - d(-h, 0, 0), d(0, h, 0) - d(0, -h, 0), d(0, 0, h) - d(0, 0, -h)).normalize();
  };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const corners = [];
    for (let c = 0; c < 8; c++) corners.push([i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1)]);
    const f = corners.map((c) => field[id(...c)]);
    const inside = f.filter((x) => x < 0).length;
    if (inside === 0 || inside === 8) continue;
    const p = v3(0, 0, 0);
    let n = 0;
    for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
      const b = a | bit;
      if (b === a || f[a] < 0 === f[b] < 0) continue;
      p.add(at(...corners[a]).lerp(at(...corners[b]), f[a] / (f[a] - f[b])));
      n++;
    }
    p.divideScalar(n);
    // Nudge vertices so facets look hand-cut instead of gridded, then settle back on the surface
    p.x += (rand() - 0.5) * cell * 0.5;
    p.y += (rand() - 0.5) * cell * 0.5;
    p.z += (rand() - 0.5) * cell * 0.5;
    for (let r = 0; r < 3; r++) p.addScaledVector(grad(p), -bodyField(p));
    verts.set(id(i, j, k), { p, w: bodyWeights(p) });
  }
  const axes = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  ];
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) {
    for (const [d, u, v] of axes) {
      const f0 = field[id(i, j, k)];
      const f1 = field[id(i + d[0], j + d[1], k + d[2])];
      if (f0 < 0 === f1 < 0) continue;
      const q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) =>
        verts.get(id(i - u[0] * a - v[0] * b, j - u[1] * a - v[1] * b, k - u[2] * a - v[2] * b))
      );
      if (q.some((x) => !x)) continue;
      const mid = v3(0, 0, 0);
      q.forEach((x) => mid.addScaledVector(x.p, 0.25));
      const within = mid.clone().addScaledVector(grad(mid), -0.05);
      quad(q[0].p, q[1].p, q[2].p, q[3].p, within, bodyColor(mid), q[0].w, q[1].w, q[2].w, q[3].w);
    }
  }

  // 2. Head: half-rings from the back of the skull to the muzzle, mirrored. Points run from the
  // top center to the bottom center, and color edges follow the rings for a crisp mask.
  const hw = [[JOINT_INDEX.get('head'), 1]];
  const HEAD = v3(0, 1.42, 0.05);
  const rings = [
    [-0.27, [[0, 0.13], [0.07, 0.12], [0.13, 0.06], [0.15, 0], [0.12, -0.08], [0.07, -0.12], [0, -0.13]]],
    [-0.12, [[0, 0.265], [0.14, 0.24], [0.25, 0.14], [0.29, 0], [0.26, -0.12], [0.14, -0.2], [0, -0.22]]],
    [0.04, [[0, 0.295], [0.16, 0.27], [0.29, 0.16], [0.35, 0.01], [0.375, -0.12], [0.19, -0.23], [0, -0.24]]],
    [0.16, [[0, 0.265], [0.13, 0.25], [0.255, 0.15], [0.31, 0.02], [0.32, -0.12], [0.16, -0.21], [0, -0.22]]],
    [0.24, [[0, 0.195], [0.075, 0.185], [0.205, 0.125], [0.245, 0.01], [0.21, -0.1], [0.12, -0.18], [0, -0.19]]],
    [0.3, [[0, 0.08], [0.04, 0.07], [0.105, 0.045], [0.15, -0.03], [0.13, -0.11], [0.08, -0.16], [0, -0.17]]],
    [0.4, [[0, 0], [0.035, -0.005], [0.07, -0.03], [0.085, -0.07], [0.075, -0.11], [0.05, -0.14], [0, -0.145]]],
    [0.48, [[0, -0.025], [0.028, -0.03], [0.048, -0.045], [0.054, -0.07], [0.045, -0.1], [0.03, -0.118], [0, -0.122]]],
  ];
  const { fur: F, furDark: G, cream: C, dark: D, stripe: S, belly: B } = COLORS;
  const ringColors = [
    [F, F, F, F, G, G],
    [F, F, F, F, G, G],
    [F, F, C, C, C, B],
    [S, C, D, D, C, C],
    [S, C, D, D, C, C],
    [S, C, C, C, C, C],
    [S, C, C, C, C, C],
  ];
  for (const s of [-1, 1]) {
    const P = rings.map(([z, pts]) => pts.map(([x, y]) => v3(HEAD.x + s * x, HEAD.y + y, HEAD.z + z)));
    const back = v3(HEAD.x, HEAD.y, HEAD.z - 0.31);
    const front = v3(HEAD.x, HEAD.y - 0.075, HEAD.z + 0.495);
    for (let k = 0; k < 6; k++) {
      tri([back, P[0][k], P[0][k + 1]], HEAD, F, [hw, hw, hw]);
      tri([front, P[7][k], P[7][k + 1]], HEAD, C, [hw, hw, hw]);
      for (let r = 0; r < 7; r++) {
        const core = v3(HEAD.x, HEAD.y - (r > 4 ? 0.07 : 0), (P[r][0].z + P[r + 1][0].z) / 2 - 0.05);
        quad(P[r][k], P[r + 1][k], P[r + 1][k + 1], P[r][k + 1], core, ringColors[r][k], hw, hw, hw, hw);
      }
    }

    // Ears: rounded triangles with a cream rim, dark inside and fur behind
    const e = (x, y, z) => v3(HEAD.x + s * x, HEAD.y + y, HEAD.z + z);
    const rim = [e(0.085, 0.23, 0.05), e(0.16, 0.375, 0.03), e(0.235, 0.415, 0.02), e(0.295, 0.365, 0.02), e(0.31, 0.1, 0.03)];
    const mid = e(0.21, 0.265, 0.045);
    const inner = rim.map((p) => p.clone().lerp(mid, 0.34).add(v3(0, 0, 0.012)));
    const pit = e(0.205, 0.27, -0.005);
    const nape = e(0.2, 0.24, -0.11);
    const behind = e(0.2, 0.28, -0.3);
    for (let i = 0; i < 5; i++) {
      const n = (i + 1) % 5;
      quad(rim[i], rim[n], inner[n], inner[i], behind, C, hw, hw, hw, hw);
      tri([inner[i], inner[n], pit], behind, D, [hw, hw, hw]);
      tri([rim[i], rim[n], nape], e(0.2, 0.3, 0.02), F, [hw, hw, hw]);
    }
  }

  // Mouth: a thin dark line along each side of the muzzle, turned up at the end
  for (const s of [-1, 1]) {
    const line = [[0, -0.1, 0.497, 0.006], [0.049, -0.092, 0.482, 0.006], [0.083, -0.092, 0.4, 0.006], [0.118, -0.072, 0.34, 0.002]];
    for (let i = 0; i < 3; i++) {
      const [a, b] = [line[i], line[i + 1]].map(([x, y, z, h]) => [1, -1].map((o) => v3(s * x, HEAD.y + y + o * h, HEAD.z + z)));
      quad(a[0], a[1], b[1], b[0], HEAD, D, hw, hw, hw, hw);
    }
  }

  // Small rounded details, rigid on the head
  const blob = (geo, center, color, scale = v3(1, 1, 1)) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const a = g.attributes.position;
    for (let i = 0; i < a.count; i += 3) {
      const pts = [0, 1, 2].map((o) => v3(0, 0, 0).fromBufferAttribute(a, i + o).multiply(scale).add(center));
      tri(pts, center, color, [hw, hw, hw], 0.03);
    }
  };
  blob(new THREE.IcosahedronGeometry(0.046, 0), v3(0, HEAD.y - 0.035, HEAD.z + 0.49), COLORS.black, v3(1.15, 0.85, 0.9));
  for (const s of [-1, 1]) {
    blob(new THREE.IcosahedronGeometry(0.045, 1), v3(s * 0.142, HEAD.y + 0.05, HEAD.z + 0.268), COLORS.black);
    blob(new THREE.IcosahedronGeometry(0.013, 0), v3(s * 0.142 - 0.012, HEAD.y + 0.073, HEAD.z + 0.303), COLORS.glint);
  }

  // 3. Tail: a tapered tube with a stripe per segment and a dark pointed tip
  const curve = new THREE.CatmullRomCurve3(TAIL_PATH);
  const radii = [0.09, 0.115, 0.145, 0.165, 0.172, 0.168, 0.152, 0.122, 0.0];
  const sides = 7;
  const tailRings = radii.map((r, i) => {
    const t = i / (radii.length - 1);
    const c = curve.getPoint(t);
    const tan = curve.getTangent(t);
    const up = v3(1, 0, 0).cross(tan).normalize();
    const b = t * 3.6 - 0.3;
    const lo = THREE.MathUtils.clamp(Math.floor(b), 0, 3);
    const mix = THREE.MathUtils.clamp(b - lo, 0, 1);
    const w = [[JOINT_INDEX.get(`tail${lo}`), 1 - mix], [JOINT_INDEX.get(`tail${Math.min(3, lo + 1)}`), mix]];
    const pts = [];
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2 + i * 0.2;
      const rr = r * (0.94 + rand() * 0.12);
      pts.push(c.clone().addScaledVector(up, Math.cos(a) * rr).add(v3(Math.sin(a) * rr, 0, 0)));
    }
    return { c, w, pts };
  });
  for (let i = 0; i < tailRings.length - 1; i++) {
    const A = tailRings[i];
    const Z = tailRings[i + 1];
    const mid = A.c.clone().lerp(Z.c, 0.5);
    for (let k = 0; k < sides; k++) {
      const n = (k + 1) % sides;
      quad(A.pts[k], A.pts[n], Z.pts[n], Z.pts[k], mid, i % 2 === 0 ? C : D, A.w, A.w, Z.w, Z.w);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinI, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinW, 4));
  geo.computeVertexNormals(); // unshared vertices, so this gives flat facets
  geo.userData.shared = true;
  return geo;
}

let sharedGeometry = null;
let sharedMaterial = null;

export function createRaccoonModel() {
  if (!sharedGeometry) {
    sharedGeometry = buildGeometry();
    sharedMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: THREE.DoubleSide });
    sharedMaterial.userData.shared = true;
  }
  const bones = {};
  const list = JOINTS.map((j) => {
    const bone = new THREE.Bone();
    bone.position.copy(j.at);
    if (j.parent) {
      bone.position.sub(JOINTS[JOINT_INDEX.get(j.parent)].at);
      bones[j.parent].add(bone);
    }
    bones[j.name] = bone;
    return bone;
  });
  const mesh = new THREE.SkinnedMesh(sharedGeometry, sharedMaterial);
  mesh.add(bones.hips);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(list));
  mesh.castShadow = true;
  // Fixed bounds that cover every pose, so they never need recomputing
  mesh.boundingSphere = new THREE.Sphere(v3(0, 0.95, 0), 1.7);
  return { mesh, bones };
}

// Running pose. `phase` advances by 2*PI per full stride; `carrying` holds both arms out front.
export function poseRaccoon({ bones }, phase, carrying) {
  const amp = carrying ? 0.95 : 0.8;
  const lean = carrying ? 0.12 : 0.26;
  const swing = Math.sin(phase);

  bones.hips.position.y = 0.6 + Math.abs(Math.cos(phase)) * 0.07;
  bones.hips.rotation.set(lean, swing * 0.12, 0);
  bones.chest.rotation.set(0.05, -swing * 0.26, 0);
  bones.head.rotation.set(-lean - 0.02 + Math.cos(phase * 2) * 0.03, swing * 0.14, 0);

  for (const [s, side, ph] of [[-1, 'L', phase], [1, 'R', phase + Math.PI]]) {
    const thigh = -Math.sin(ph) * amp - 0.22 - lean;
    // The knee folds while the leg swings forward and straightens to push off
    const knee = 0.35 + Math.max(0, Math.cos(ph)) * 1.15;
    bones[`leg${side}`].rotation.x = thigh;
    bones[`shin${side}`].rotation.x = knee;
    bones[`foot${side}`].rotation.x = THREE.MathUtils.clamp(-(thigh + knee + lean) * 0.55, -0.6, 0.5);

    if (carrying) {
      bones[`arm${side}`].rotation.set(-0.95 + Math.sin(phase * 2) * 0.05, 0, -s * 0.55);
      bones[`fore${side}`].rotation.set(-0.75, 0, -s * 0.35);
    } else {
      bones[`arm${side}`].rotation.set(Math.sin(ph) * amp * 1.05, 0, -s * 0.38);
      bones[`fore${side}`].rotation.set(-1.45 + Math.sin(ph) * 0.3, 0, -s * 0.3);
    }
  }
  for (let i = 0; i < 4; i++) {
    bones[`tail${i}`].rotation.set(
      Math.sin(phase * 2 - i * 0.9) * 0.07 - (i === 0 ? lean * 0.6 : 0),
      Math.sin(phase - i * 0.7) * 0.16,
      0
    );
  }
}

// Material for one defeated raccoon, so its fade doesn't affect the others
export function createRaccoonFadeMaterial() {
  const mat = sharedMaterial.clone();
  mat.userData = {};
  mat.transparent = true;
  mat.forceSinglePass = true;
  return mat;
}

// Defeated pose: thrown back with arms and legs flung out. `t` eases in from the last running pose.
export function poseRaccoonDefeated({ bones }, t) {
  const ease = (bone, x, y, z) => {
    bone.rotation.x += (x - bone.rotation.x) * t;
    bone.rotation.y += (y - bone.rotation.y) * t;
    bone.rotation.z += (z - bone.rotation.z) * t;
  };
  ease(bones.hips, -0.3, 0, 0);
  ease(bones.chest, -0.15, 0, 0);
  ease(bones.head, -0.2, 0, 0.12);
  for (const [s, side] of [[-1, 'L'], [1, 'R']]) {
    ease(bones[`arm${side}`], -0.5, 0, s * 1.25);
    ease(bones[`fore${side}`], -0.3, 0, s * 0.4);
    ease(bones[`leg${side}`], -0.45, 0, s * 0.35);
    ease(bones[`shin${side}`], 0.7, 0, 0);
    ease(bones[`foot${side}`], 0.3, 0, 0);
  }
}
