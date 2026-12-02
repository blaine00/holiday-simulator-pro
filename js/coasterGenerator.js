import * as THREE from 'three';
import { createRNG } from './treeGenerator.js';

export function createRollerCoaster({
  centerRadius = 4.15,
  surfaceTopY = 0.78,
  elements = {
    hills: true,
    loops: true,
    corkscrews: true,
    turns: true,
    helix: false,
  },
  seed = 1337,
  detail = 'high',
  castShadow = true,
}) {
  const group = new THREE.Group();
  group.name = 'VillageRollerCoaster';
  const rng = createRNG(seed + 9090);

  const enabledTypes = [];
  if (elements.hills) enabledTypes.push('hill');
  if (elements.loops) enabledTypes.push('loop');
  if (elements.corkscrews) enabledTypes.push('corkscrew');
  if (elements.turns) enabledTypes.push('turn');
  if (elements.helix) enabledTypes.push('helix');
  if (enabledTypes.length === 0) enabledTypes.push('scenic');

  // Divide the 2*PI ring into 5 sectors and assign enabled elements
  const sectorCount = 5;
  const sectorTypes = [];
  for (let i = 0; i < sectorCount; i++) {
    sectorTypes.push(enabledTypes[Math.floor(rng() * enabledTypes.length)]);
  }
  for (let i = 0; i < Math.min(enabledTypes.length, sectorCount); i++) {
    if (!sectorTypes.includes(enabledTypes[i])) {
      sectorTypes[(i * 2) % sectorCount] = enabledTypes[i];
    }
  }

  const baseH = 0.24;
  const worldUp = new THREE.Vector3(0, 1, 0);
  const rawPts = [];
  const rawUpHints = [];

  // Sample each sector with extra density for loops/corkscrews so curves are silky smooth
  const sectorAngle = (Math.PI * 2) / sectorCount;
  const samplesPerNormalSector = detail === 'low' ? 60 : detail === 'medium' ? 84 : 110;
  const samplesPerLoopSector = detail === 'low' ? 110 : detail === 'medium' ? 150 : 190;

  for (let secIdx = 0; secIdx < sectorCount; secIdx++) {
    const type = sectorTypes[secIdx];
    const theta0 = secIdx * sectorAngle;
    const count = type === 'loop' || type === 'corkscrew' ? samplesPerLoopSector : samplesPerNormalSector;

    for (let j = 0; j < count; j++) {
      const u = j / count; // [0, 1)
      let pos;
      let roll = 0;
      let loopInfo = null;

      if (type === 'loop') {
        // True Sonic-the-Hedgehog circular vertical loop-de-loop!
        // Entry: u in [0, 0.16], Loop: u in [0.16, 0.84], Exit: u in [0.84, 1.0]
        const loopR = 0.46;
        const laneShift = 0.11; // +/-0.11m radial offset so entry & exit sit side-by-side cleanly
        const thetaLoop = theta0 + sectorAngle * 0.5;

        if (u < 0.16) {
          const t = u / 0.16;
          const th = THREE.MathUtils.lerp(theta0, thetaLoop, t);
          const r = centerRadius - laneShift * 0.5 * (1 - Math.cos(t * Math.PI));
          pos = new THREE.Vector3(Math.cos(th) * r, surfaceTopY + baseH, Math.sin(th) * r);
        } else if (u <= 0.84) {
          const lu = (u - 0.16) / 0.68; // 0..1
          const phi = lu * Math.PI * 2;
          const radDir = new THREE.Vector3(Math.cos(thetaLoop), 0, Math.sin(thetaLoop));
          const tanDir = new THREE.Vector3(-Math.sin(thetaLoop), 0, Math.cos(thetaLoop));

          const r = centerRadius + THREE.MathUtils.lerp(-laneShift, laneShift, lu);
          const forward = loopR * Math.sin(phi);
          const height = baseH + loopR * (1 - Math.cos(phi));

          pos = new THREE.Vector3()
            .addScaledVector(radDir, r)
            .addScaledVector(tanDir, forward);
          pos.y = surfaceTopY + height;
          loopInfo = { phi, tanDir };
        } else {
          const t = (u - 0.84) / 0.16;
          const th = THREE.MathUtils.lerp(thetaLoop, theta0 + sectorAngle, t);
          const r = centerRadius + laneShift * 0.5 * (1 + Math.cos(t * Math.PI));
          pos = new THREE.Vector3(Math.cos(th) * r, surfaceTopY + baseH, Math.sin(th) * r);
        }
      } else {
        const theta = theta0 + u * sectorAngle;
        let r = centerRadius;
        let y = baseH;

        if (type === 'hill') {
          const bell = 0.5 * (1 - Math.cos(u * Math.PI * 2));
          y = baseH + 0.78 * bell;
        } else if (type === 'turn') {
          const sw = Math.sin(u * Math.PI * 2);
          const env = 0.5 * (1 - Math.cos(u * Math.PI * 2));
          r = centerRadius + 0.44 * sw * env;
          y = baseH + 0.14 * env;
          roll = 0.62 * sw * env;
        } else if (type === 'helix') {
          const env = 0.5 * (1 - Math.cos(u * Math.PI * 2));
          r = centerRadius + 0.42 * env;
          y = baseH + 0.55 * env;
          roll = 0.55 * Math.sin(u * Math.PI);
        } else if (type === 'corkscrew') {
          const env = Math.sin(u * Math.PI);
          const phi = u * Math.PI * 2;
          r = centerRadius + 0.24 * Math.sin(phi) * env;
          y = baseH + 0.34 * (1 - Math.cos(phi)) * 0.5;
          roll = phi;
        } else {
          y = baseH + 0.06 * Math.sin(u * Math.PI * 2);
        }

        pos = new THREE.Vector3(Math.cos(theta) * r, surfaceTopY + y, Math.sin(theta) * r);
      }

      rawPts.push(pos);
      rawUpHints.push({ roll, loopInfo });
    }
  }

  const N = rawPts.length;
  const frames = [];

  // 2. Build RIGHT-HANDED orthonormal frames { pos, tangent, up, right }
  // Convention: X = right, Y = up, Z = tangent => right = up x tangent (det = +1)
  for (let i = 0; i < N; i++) {
    const prev = rawPts[(i - 1 + N) % N];
    const next = rawPts[(i + 1) % N];
    const tangent = new THREE.Vector3().subVectors(next, prev).normalize();
    const hint = rawUpHints[i];

    let up;
    if (hint.loopInfo) {
      const { phi, tanDir } = hint.loopInfo;
      // Inward normal of the vertical circle: cos(phi)*worldUp - sin(phi)*tanDir
      up = new THREE.Vector3()
        .addScaledVector(worldUp, Math.cos(phi))
        .addScaledVector(tanDir, -Math.sin(phi))
        .normalize();
      up.addScaledVector(tangent, -up.dot(tangent)).normalize();
    } else {
      up = worldUp.clone().addScaledVector(tangent, -worldUp.dot(tangent));
      if (up.lengthSq() < 1e-4) up.set(0, 1, 0);
      up.normalize();
      if (Math.abs(hint.roll) > 1e-4) {
        up.applyAxisAngle(tangent, hint.roll);
      }
    }

    // Right-handed basis: right = up x tangent
    const right = new THREE.Vector3().crossVectors(up, tangent).normalize();
    up.crossVectors(tangent, right).normalize();

    frames.push({ pos: rawPts[i], tangent, up, right });
  }

  // Arc-length table for smooth constant/gravity-adjusted motion
  const arcLengths = [0];
  let totalLength = 0;
  for (let i = 1; i <= N; i++) {
    totalLength += frames[i % N].pos.distanceTo(frames[i - 1].pos);
    arcLengths.push(totalLength);
  }

  function sampleFrameAtDist(dist) {
    const d = ((dist % totalLength) + totalLength) % totalLength;
    let lo = 0;
    let hi = N;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arcLengths[mid] < d) lo = mid + 1;
      else hi = mid;
    }
    const idx1 = lo % N;
    const idx0 = (lo - 1 + N) % N;
    const segLen = Math.max(1e-5, arcLengths[lo] - arcLengths[Math.max(0, lo - 1)]);
    const alpha = THREE.MathUtils.clamp((d - arcLengths[Math.max(0, lo - 1)]) / segLen, 0, 1);

    const f0 = frames[idx0];
    const f1 = frames[idx1];

    const pos = new THREE.Vector3().lerpVectors(f0.pos, f1.pos, alpha);
    const tangent = new THREE.Vector3().lerpVectors(f0.tangent, f1.tangent, alpha).normalize();
    const up = new THREE.Vector3().lerpVectors(f0.up, f1.up, alpha).normalize();
    const right = new THREE.Vector3().crossVectors(up, tangent).normalize();
    up.crossVectors(tangent, right).normalize();

    return { pos, tangent, up, right };
  }

  // 3. Build Dual Steel Rails, Spine & Cross-Ties aligned to exact frames
  const gauge = 0.14;
  const leftPts = [];
  const rightPts = [];
  const spinePts = [];
  for (let i = 0; i < N; i++) {
    const f = frames[i];
    leftPts.push(f.pos.clone().addScaledVector(f.right, -gauge * 0.5));
    rightPts.push(f.pos.clone().addScaledVector(f.right, gauge * 0.5));
    spinePts.push(f.pos.clone().addScaledVector(f.up, -0.028));
  }

  const railMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    roughness: 0.28,
    metalness: 0.85,
  });
  const spineColor = ['#dc2626', '#2563eb', '#16a34a', '#d97706', '#7c3aed'][
    Math.floor(rng() * 5)
  ];
  const spineMat = new THREE.MeshStandardMaterial({
    color: spineColor,
    roughness: 0.45,
    metalness: 0.35,
  });

  const leftCurve = new THREE.CatmullRomCurve3(leftPts, true);
  const rightCurve = new THREE.CatmullRomCurve3(rightPts, true);
  const spineCurve = new THREE.CatmullRomCurve3(spinePts, true);

  const tubeSegs = N;
  const leftRail = new THREE.Mesh(new THREE.TubeGeometry(leftCurve, tubeSegs, 0.0085, 6, true), railMat);
  const rightRail = new THREE.Mesh(new THREE.TubeGeometry(rightCurve, tubeSegs, 0.0085, 6, true), railMat);
  const spineMesh = new THREE.Mesh(new THREE.TubeGeometry(spineCurve, tubeSegs, 0.015, 6, true), spineMat);
  leftRail.castShadow = castShadow;
  rightRail.castShadow = castShadow;
  spineMesh.castShadow = castShadow;
  group.add(leftRail, rightRail, spineMesh);

  // Cross-ties spanning directly between left rail and right rail (X = right)
  const tieIndices = [];
  for (let i = 0; i < N; i += 3) tieIndices.push(i);
  const tieGeo = new THREE.BoxGeometry(gauge + 0.018, 0.009, 0.02);
  const tieMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.5, metalness: 0.5 });
  const ties = new THREE.InstancedMesh(tieGeo, tieMat, tieIndices.length);
  const dummy = new THREE.Object3D();
  const basisMat = new THREE.Matrix4();

  for (let idx = 0; idx < tieIndices.length; idx++) {
    const f = frames[tieIndices[idx]];
    basisMat.makeBasis(f.right, f.up, f.tangent);
    dummy.position.copy(f.pos).addScaledVector(f.up, -0.01);
    dummy.quaternion.setFromRotationMatrix(basisMat);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    ties.setMatrixAt(idx, dummy.matrix);
  }
  ties.instanceMatrix.needsUpdate = true;
  group.add(ties);

  // Support Pillars
  const pillarMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.5, metalness: 0.6 });
  const pillarGeo = new THREE.CylinderGeometry(0.014, 0.018, 1, 8);
  const pillarMatrices = [];
  for (let i = 0; i < N; i += 14) {
    const f = frames[i];
    if (f.up.y < 0.45) continue;
    const topPos = f.pos.clone().addScaledVector(f.up, -0.04);
    const h = topPos.y - surfaceTopY;
    if (h < 0.06) continue;
    dummy.position.set(topPos.x, surfaceTopY + h * 0.5, topPos.z);
    dummy.quaternion.identity();
    dummy.scale.set(1, h, 1);
    dummy.updateMatrix();
    pillarMatrices.push(dummy.matrix.clone());
  }
  if (pillarMatrices.length > 0) {
    const pillars = new THREE.InstancedMesh(pillarGeo, pillarMat, pillarMatrices.length);
    pillars.castShadow = castShadow;
    pillarMatrices.forEach((m, idx) => pillars.setMatrixAt(idx, m));
    pillars.instanceMatrix.needsUpdate = true;
    group.add(pillars);
  }

  // 4. Coaster Carts (contoured open-cockpit carts with sloped hood, bumper trim, seat & lap bar)
  const cartPalette = ['#ef4444', '#3b82f6', '#eab308', '#10b981', '#ec4899', '#8b5cf6', '#f97316'];
  const cartCount = 4;
  const cartSpacing = 0.255;
  const carts = [];

  // Shared contoured body profile (drawn in Z-Y plane, extruded along X)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-0.105, 0.032);
  hullShape.lineTo(0.105, 0.032);
  hullShape.lineTo(0.115, 0.052);
  hullShape.lineTo(0.088, 0.076);
  hullShape.lineTo(0.015, 0.098);
  hullShape.lineTo(0.008, 0.048);
  hullShape.lineTo(-0.076, 0.048);
  hullShape.lineTo(-0.094, 0.098);
  hullShape.lineTo(-0.11, 0.094);
  hullShape.closePath();

  const hullW = 0.128;
  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: hullW,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  // Extrude is along +Z in shape space; rotate +PI/2 around Y so shape-X becomes +Z (forward) and extrude depth is along X
  hullGeo.translate(0, 0, -hullW * 0.5);
  hullGeo.rotateY(-Math.PI / 2);

  // Side walls framing the open cockpit
  const sideWallGeo = new THREE.BoxGeometry(0.012, 0.046, 0.115);
  const bumperGeo = new THREE.BoxGeometry(hullW + 0.018, 0.016, 0.226);
  const chassisGeo = new THREE.BoxGeometry(0.11, 0.01, 0.19);
  const seatBaseGeo = new THREE.BoxGeometry(hullW - 0.022, 0.018, 0.072);
  const seatBackGeo = new THREE.BoxGeometry(hullW - 0.022, 0.052, 0.018);

  const lapBarCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.058, 0.076, -0.005),
    new THREE.Vector3(-0.052, 0.122, -0.018),
    new THREE.Vector3(0.0, 0.125, -0.02),
    new THREE.Vector3(0.052, 0.122, -0.018),
    new THREE.Vector3(0.058, 0.076, -0.005),
  ]);
  const lapBarGeo = new THREE.TubeGeometry(lapBarCurve, 16, 0.0045, 6, false);
  const lapPadGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.078, 8);
  lapPadGeo.rotateZ(Math.PI / 2);

  const wheelGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.013, 10);
  wheelGeo.rotateZ(Math.PI / 2);

  const darkTrimMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.72, metalness: 0.15 });
  const seatMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.85 });
  const bogieMat = new THREE.MeshStandardMaterial({ color: '#1e3a4c', roughness: 0.45, metalness: 0.6 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.35, metalness: 0.75 });

  for (let c = 0; c < cartCount; c++) {
    const cg = new THREE.Group();
    const color = cartPalette[Math.floor(rng() * cartPalette.length)];
    const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.22 });

    // Main contoured hull (sloped front hood + rear cowling)
    const hull = new THREE.Mesh(hullGeo, bodyMat);
    hull.castShadow = castShadow;
    cg.add(hull);

    // Cockpit side walls
    for (const sx of [-1, 1]) {
      const wall = new THREE.Mesh(sideWallGeo, bodyMat);
      wall.position.set(sx * (hullW * 0.5 - 0.002), 0.072, -0.036);
      cg.add(wall);
    }

    // Black waist bumper strip & under-chassis plate
    const bumper = new THREE.Mesh(bumperGeo, darkTrimMat);
    bumper.position.set(0, 0.044, 0.002);
    cg.add(bumper);

    const chassis = new THREE.Mesh(chassisGeo, bogieMat);
    chassis.position.set(0, 0.028, 0);
    cg.add(chassis);

    // Padded seat cushion & angled backrest
    const seatBase = new THREE.Mesh(seatBaseGeo, seatMat);
    seatBase.position.set(0, 0.056, -0.042);
    cg.add(seatBase);

    const seatBack = new THREE.Mesh(seatBackGeo, seatMat);
    seatBack.position.set(0, 0.078, -0.078);
    seatBack.rotation.x = -0.18;
    cg.add(seatBack);

    // U-shaped safety lap bar + padded grip
    const lapBar = new THREE.Mesh(lapBarGeo, bodyMat);
    cg.add(lapBar);
    const lapPad = new THREE.Mesh(lapPadGeo, darkTrimMat);
    lapPad.position.set(0, 0.124, -0.019);
    cg.add(lapPad);

    // Subtle front headlight on lead car
    if (c === 0) {
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.013, 8, 8),
        new THREE.MeshBasicMaterial({ color: new THREE.Color('#fef08a').multiplyScalar(1.9), toneMapped: false })
      );
      lamp.position.set(0, 0.058, 0.114);
      cg.add(lamp);
    }

    // 4 Rail Wheel Assemblies
    for (const wz of [-0.068, 0.068]) {
      for (const wx of [-gauge * 0.5, gauge * 0.5]) {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.position.set(wx, 0.022, wz);
        cg.add(w);
      }
    }

    group.add(cg);
    carts.push(cg);
  }

  let headDist = 0;
  const baseSpeed = 1.65;
  const carBasis = new THREE.Matrix4();

  function update(dt) {
    const headFrame = sampleFrameAtDist(headDist);
    const heightAboveBase = headFrame.pos.y - (surfaceTopY + baseH);
    const speed = Math.max(1.05, baseSpeed + (0.35 - heightAboveBase) * 0.95);
    headDist = (headDist + speed * dt) % totalLength;

    for (let c = 0; c < cartCount; c++) {
      const f = sampleFrameAtDist(headDist - c * cartSpacing);
      carBasis.makeBasis(f.right, f.up, f.tangent);
      carts[c].position.copy(f.pos);
      carts[c].quaternion.setFromRotationMatrix(carBasis);
    }
  }

  update(0);

  return {
    group,
    update,
    getFirstPersonPose(yawOffset = 0) {
      const f = sampleFrameAtDist(headDist);
      const pos = f.pos
        .clone()
        .addScaledVector(f.up, 0.14)
        .addScaledVector(f.tangent, 0.08);
      const lookDir = f.tangent.clone().applyAxisAngle(f.up, yawOffset);
      const target = pos.clone().addScaledVector(lookDir, 1.4);
      return { position: pos, target, up: f.up.clone() };
    },
    dispose() {
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    },
  };
}
