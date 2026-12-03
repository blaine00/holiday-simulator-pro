import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRNG } from './treeGenerator.js';
import { createTrainSet } from './trainGenerator.js';
import { createRollerCoaster } from './coasterGenerator.js';

const VILLAGE_WIDTHS = {
  narrow: 1.12,
  wide: 1.12 * 1.5, // 1.68
  'extra-wide': 1.12 * 1.5 * 1.5, // 2.52
};

const COLORED_PALETTE = ['#ff3b30', '#ff9500', '#ffd60a', '#34c759', '#0a84ff', '#bf5af2'];

function createBrickTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 256, 256);

  const rows = 8;
  const cols = 4;
  const rowH = 256 / rows;
  const colW = 256 / cols;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const shade = ((r * 7 + c * 13) % 5) * 8;
      ctx.fillStyle = `rgb(${152 + shade}, ${58 + Math.floor(shade * 0.5)}, ${44 + Math.floor(shade * 0.3)})`;
      ctx.fillRect(c * colW + offset + 2, r * rowH + 2, colW - 4, rowH - 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGraffitiTexture(rng) {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 160, 128);

  const sprayColors = ['#ff2d55', '#00e5ff', '#39ff14', '#ffd60a', '#bf5af2', '#ff6b00'];
  const c1 = sprayColors[Math.floor(rng() * sprayColors.length)];
  const c2 = sprayColors[Math.floor(rng() * sprayColors.length)];

  for (let i = 0; i < 3; i++) {
    const gx = 35 + rng() * 90;
    const gy = 35 + rng() * 58;
    const gr = 22 + rng() * 24;
    const grad = ctx.createRadialGradient(gx, gy, 2, gx, gy, gr);
    grad.addColorStop(0, i % 2 === 0 ? c1 : c2);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 0.95;

  const tags = ['XMAS', 'NOEL', 'HO HO', 'JOY', 'SNOW', '2026', 'PEACE', '★'];
  const tag = tags[Math.floor(rng() * tags.length)];

  ctx.save();
  ctx.translate(80, 64);
  ctx.rotate((rng() - 0.5) * 0.35);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 34px Impact, "Arial Black", sans-serif';
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#0f172a';
  ctx.strokeText(tag, 0, 0);
  ctx.fillStyle = c1;
  ctx.fillText(tag, 0, 0);

  ctx.fillStyle = c1;
  for (let d = 0; d < 4; d++) {
    const dx = -36 + rng() * 72;
    const dh = 10 + rng() * 22;
    ctx.fillRect(dx, 14, 3, dh);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildBrickTunnel({ trackRadius, surfaceTopY, rng, castShadow }) {
  const tunnelGroup = new THREE.Group();
  tunnelGroup.name = 'TrainTunnel';

  const startAngle = 0.15;
  const arcAngle = Math.PI * 0.5;
  const segments = 16;

  const brickTex = createBrickTexture();
  const brickMat = new THREE.MeshStandardMaterial({
    map: brickTex,
    roughness: 0.85,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const woodMat = new THREE.MeshStandardMaterial({
    color: '#5c3a21',
    roughness: 0.82,
    metalness: 0.04,
  });

  const bulbMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#ffe49e').multiplyScalar(1.45),
    toneMapped: false,
  });

  const halfW = 0.175;
  const wallH = 0.32;
  const roofThick = 0.045;

  for (let i = 0; i < segments; i++) {
    const aMid = startAngle + ((i + 0.5) / segments) * arcAngle;
    const segLen = (arcAngle / segments) * trackRadius * 1.12;

    const seg = new THREE.Group();
    seg.position.set(
      Math.cos(aMid) * trackRadius,
      surfaceTopY,
      Math.sin(aMid) * trackRadius
    );
    seg.rotation.y = -aMid;

    const wallGeo = new THREE.BoxGeometry(0.038, wallH, segLen);
    const leftWall = new THREE.Mesh(wallGeo, brickMat);
    leftWall.position.set(-halfW, wallH * 0.5, 0);
    leftWall.castShadow = castShadow;
    leftWall.receiveShadow = castShadow;

    const rightWall = new THREE.Mesh(wallGeo, brickMat);
    rightWall.position.set(halfW, wallH * 0.5, 0);
    rightWall.castShadow = castShadow;
    rightWall.receiveShadow = castShadow;

    const roofGeo = new THREE.BoxGeometry(halfW * 2 + 0.05, roofThick, segLen);
    const roof = new THREE.Mesh(roofGeo, brickMat);
    roof.position.set(0, wallH + roofThick * 0.5, 0);
    roof.castShadow = castShadow;
    roof.receiveShadow = castShadow;

    seg.add(leftWall, rightWall, roof);

    const postGeo = new THREE.BoxGeometry(0.022, wallH - 0.01, 0.026);
    const leftPost = new THREE.Mesh(postGeo, woodMat);
    leftPost.position.set(-halfW + 0.024, wallH * 0.5, 0);

    const rightPost = new THREE.Mesh(postGeo, woodMat);
    rightPost.position.set(halfW - 0.024, wallH * 0.5, 0);

    const beamGeo = new THREE.BoxGeometry(halfW * 2 - 0.025, 0.024, 0.026);
    const beam = new THREE.Mesh(beamGeo, woodMat);
    beam.position.set(0, wallH - 0.014, 0);

    seg.add(leftPost, rightPost, beam);

    if (i % 3 === 1) {
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), bulbMat);
      lantern.position.set(0, wallH - 0.036, 0);
      seg.add(lantern);
    }

    // Procedural graffiti on several interior brick wall sections
    if (i === 2 || i === 5 || i === 8 || i === 11 || i === 13) {
      const grafTex = createGraffitiTexture(rng);
      const grafMat = new THREE.MeshStandardMaterial({
        map: grafTex,
        emissiveMap: grafTex,
        emissive: new THREE.Color('#ffffff'),
        emissiveIntensity: 0.35,
        transparent: true,
        alphaTest: 0.12,
        roughness: 0.85,
        side: THREE.DoubleSide,
      });
      const grafPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(segLen * 0.88, wallH * 0.65),
        grafMat
      );
      const onLeft = i % 2 === 0;
      grafPlane.position.set(
        onLeft ? -halfW + 0.027 : halfW - 0.027,
        wallH * 0.48,
        0
      );
      grafPlane.rotation.y = onLeft ? Math.PI / 2 : -Math.PI / 2;
      seg.add(grafPlane);
    }

    tunnelGroup.add(seg);
  }

  for (const frac of [0.25, 0.55, 0.85]) {
    const a = startAngle + arcAngle * frac;
    const pl = new THREE.PointLight('#ffd27d', 1.05, 1.8, 1.8);
    pl.position.set(
      Math.cos(a) * trackRadius,
      surfaceTopY + wallH - 0.06,
      Math.sin(a) * trackRadius
    );
    tunnelGroup.add(pl);
  }

  return tunnelGroup;
}

function createWoodTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#6b4226';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 3) {
    const shade = (Math.sin(y * 0.14) * 0.5 + 0.5) * 28;
    ctx.fillStyle = `rgba(38, 20, 8, ${0.12 + shade / 160})`;
    ctx.fillRect(0, y, 256, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGrassTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#244f28';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 1800; i++) {
    const x = (i * 73) % 256;
    const y = (i * 137) % 256;
    ctx.fillStyle = i % 3 === 0 ? '#2f6b34' : i % 3 === 1 ? '#1b3d1e' : '#3a7d3f';
    ctx.fillRect(x, y, 3, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSnowSurfaceTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e8f1f5';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 900; i++) {
    const x = (i * 97) % 256;
    const y = (i * 53) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.7)' : 'rgba(203,221,232,0.5)';
    ctx.fillRect(x, y, 4, 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDropletTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 30, 1, 32, 32, 30);
  grad.addColorStop(0.0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(186,230,253,0.75)');
  grad.addColorStop(1.0, 'rgba(56,189,248,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRingGeometry(innerR, outerR, thickness) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 64,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

// ---------- Theme Materials (Default / Frosted Glass / Clear Glass) ----------


// ---------- Village Lights: shared animation registry ----------

const WHITE = new THREE.Color(0xffffff);
let GLOW_TEXTURE = null;

function lumBoostFor(color) {
  const lum = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
  return Math.min(2.6, 0.95 / Math.max(0.18, lum));
}

// Every village light registers an apply(f) callback; f = 1 is "fully on".
// The Fading Colored theme drives f per light with its own phase & speed.
function registerLight(lightTargets, rng, apply) {
  apply(1);
  lightTargets.push({
    apply,
    phase: rng() * Math.PI * 2,
    speed: 1.1 + rng() * 1.6,
  });
}

function pickLightColor(lightTheme, rng) {
  if (lightTheme === 'default') return new THREE.Color('#ffd97d');
  return new THREE.Color(COLORED_PALETTE[Math.floor(rng() * COLORED_PALETTE.length)]);
}

function getGlowTexture() {
  if (GLOW_TEXTURE) return GLOW_TEXTURE;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0.0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  GLOW_TEXTURE = new THREE.CanvasTexture(canvas);
  GLOW_TEXTURE.colorSpace = THREE.SRGBColorSpace;
  return GLOW_TEXTURE;
}

// ---------- Mini Light Bulb (matches the tree's mini lights) ----------

const BULB_CENTER_Y = 0.034; // light center above the bulb's base

function createMiniBulb(color, cordLength = 0.0) {
  const g = new THREE.Group();
  const lumBoost = lumBoostFor(color);
  const glowColor = color.clone().lerp(WHITE, 0.12);

  // Glass envelope (wide-angle mini-light teardrop)
  const envelopePts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.0085, 0.002),
    new THREE.Vector2(0.0118, 0.01),
    new THREE.Vector2(0.0128, 0.021),
    new THREE.Vector2(0.0108, 0.032),
    new THREE.Vector2(0.0062, 0.041),
    new THREE.Vector2(0.0, 0.045),
  ];
  const envMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    toneMapped: false,
  });
  const envelope = new THREE.Mesh(new THREE.LatheGeometry(envelopePts, 14), envMat);
  envelope.position.y = 0.013;
  g.add(envelope);

  // Bright inner LED/filament core
  const coreMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.0052, 8, 6), coreMat);
  core.scale.set(1, 1.7, 1);
  core.position.y = 0.013 + 0.019;
  g.add(core);

  // Green plastic socket + collar
  const socketMat = new THREE.MeshStandardMaterial({ color: '#1d4a2a', roughness: 0.6 });
  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.0082, 0.0072, 0.015, 10), socketMat);
  socket.position.y = 0.0055;
  g.add(socket);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0096, 0.0096, 0.004, 10), socketMat);
  collar.position.y = 0.0125;
  g.add(collar);

  // Cord running down to the floor
  if (cordLength > 0.004) {
    const cordMat = new THREE.MeshStandardMaterial({ color: '#13301c', roughness: 0.8 });
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, cordLength, 6), cordMat);
    cord.position.y = -cordLength * 0.5;
    g.add(cord);
  }

  const apply = (f) => {
    envMat.color.copy(glowColor).multiplyScalar(1.45 * lumBoost * f);
    coreMat.color.copy(glowColor).lerp(WHITE, 0.55).multiplyScalar(3.0 * f);
  };
  apply(1);

  return { group: g, apply };
}

// ---------- Frosted Glass (translucent resin lit from inside) ----------
// Models the look of a translucent 3D-printed / frosted village house:
//  * broad colored washes of light flooding the walls & roof nearest each bulb
//  * the bulb itself visible through the wall as a soft blurred hotspot
//    (sharper and brighter through the thin window panes)
//  * brighter, more saturated silhouette edges, faint horizontal layer lines

function createFrostedGlassMaterial(bulbPos, bulbCol, thin) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBulbPos: { value: bulbPos },
      uBulbCol: { value: bulbCol },
      uThin: { value: thin },
      uTint: { value: new THREE.Color('#e4edf5') },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      varying vec3 vLocalNormal;
      varying vec3 vLocalCam;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = position;
        vLocalNormal = normal;
        vLocalCam = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uBulbPos[3];
      uniform vec3 uBulbCol[3];
      uniform float uThin;
      uniform vec3 uTint;
      varying vec3 vLocalPos;
      varying vec3 vLocalNormal;
      varying vec3 vLocalCam;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;

      void main() {
        vec3 P = vLocalPos;
        vec3 N = normalize(vLocalNormal);
        vec3 toFrag = P - vLocalCam;
        float camDist = length(toFrag);
        vec3 rayDir = toFrag / camDist;

        vec3 wash = vec3(0.0);
        vec3 glow = vec3(0.0);
        vec3 fill = vec3(0.0);

        for (int i = 0; i < 3; i++) {
          vec3 C = uBulbCol[i];
          vec3 B = uBulbPos[i];

          // Light flooding through the shell: brightest on walls closest to the bulb
          vec3 L = P - B;
          float d = length(L);
          float facing = clamp(dot(N, L / max(d, 1e-4)) * 0.55 + 0.45, 0.0, 1.0);
          wash += C * facing * (0.02 / (d * d + 0.0065));
          fill += C;

          // The bulb seen *through* the frosted wall: a blurred hotspot whose
          // blur grows with how far behind the surface the bulb sits
          float t = dot(B - vLocalCam, rayDir);
          float behind = t - camDist;
          if (behind > 0.0) {
            vec3 Q = vLocalCam + rayDir * t;
            float dr = length(B - Q);
            float sigma = mix(0.022 + behind * 0.48, 0.006 + behind * 0.13, uThin);
            float g = exp(-(dr * dr) / (sigma * sigma));
            float peak = mix(1.0, 3.0, uThin) * clamp(0.045 / (sigma + 0.015), 0.35, 1.8);
            glow += (C * g + vec3(g * g * g) * 0.6) * peak;
          }
        }
        fill *= 0.055;

        float ndotv = abs(dot(normalize(vViewNormal), normalize(vViewDir)));
        float rim = pow(1.0 - ndotv, 2.2);

        // Faint horizontal layer lines (anti-aliased so they fade out at distance)
        float f = P.y * 520.0;
        float aa = clamp(1.0 - fwidth(f) * 1.2, 0.0, 1.0);
        float lines = 1.0 - 0.08 * (0.5 + 0.5 * cos(6.28318 * f)) * aa;

        vec3 base = uTint * (0.12 + 0.05 * ndotv) * mix(1.0, 0.65, uThin);
        vec3 col = (base + fill + wash * mix(0.9, 1.2, uThin)) * lines;
        col += (wash * 0.75 + fill * 2.2) * rim;
        col += glow;

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

// ---------- Clear Glass (seamless, glossy, lit bulbs visible inside) ----------

function createClearGlassMaterial(bulbPos, bulbCol) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBulbPos: { value: bulbPos },
      uBulbCol: { value: bulbCol },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      varying vec3 vNormal;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vWorldNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uBulbPos[3];
      uniform vec3 uBulbCol[3];
      varying vec3 vLocalPos;
      varying vec3 vNormal;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(vViewDir);
        float ndotv = max(0.0, dot(N, V));
        float fresnel = pow(1.0 - ndotv, 2.5);

        vec3 L1 = normalize(vec3(0.5, 0.85, 0.6));
        float spec1 = pow(max(0.0, dot(N, normalize(L1 + V))), 72.0) * 1.1;
        vec3 L2 = normalize(vec3(-0.6, 0.5, -0.5));
        float spec2 = pow(max(0.0, dot(N, normalize(L2 + V))), 48.0) * 0.5;
        float spec = spec1 + spec2;

        // Interior bulbs tint the glass nearest to them
        vec3 tint = vec3(0.0);
        for (int i = 0; i < 3; i++) {
          float d = length(vLocalPos - uBulbPos[i]);
          tint += uBulbCol[i] * (0.006 / (d * d + 0.006));
        }

        vec3 envGrad = mix(vec3(0.5, 0.62, 0.78), vec3(0.88, 0.94, 1.0), vWorldNormal.y * 0.5 + 0.5);
        vec3 col = envGrad * fresnel * 0.7 + tint * (0.18 + fresnel * 0.6) + vec3(spec);
        float tintLum = dot(tint, vec3(0.2126, 0.7152, 0.0722));
        float alpha = clamp(0.05 + fresnel * 0.7 + spec * 0.4 + tintLum * 0.1, 0.05, 0.88);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
}

// ---------- Glass building assembly helpers ----------

// Adds a window (frame + cross muntins to the shell, pane to the thin-pane list)
// on a building face. faceAngle: 0 = +Z, PI = -Z, PI/2 = +X, -PI/2 = -X.
function addGlassWindow(shellParts, paneParts, { faceAngle, faceOffset, x, y, w, h }) {
  const m = new THREE.Matrix4().makeRotationY(faceAngle);
  const place = (geo, lx, ly, lz) => {
    geo.translate(lx, ly, faceOffset + lz);
    geo.applyMatrix4(m);
    return geo;
  };
  const t = 0.0065;
  const depth = 0.01;

  paneParts.push(place(new THREE.PlaneGeometry(w, h), x, y, 0.0012));

  shellParts.push(place(new THREE.BoxGeometry(w + t * 2, t, depth), x, y + h * 0.5 + t * 0.5, 0));
  shellParts.push(place(new THREE.BoxGeometry(w + t * 3, t * 1.3, depth * 1.4), x, y - h * 0.5 - t * 0.6, 0));
  shellParts.push(place(new THREE.BoxGeometry(t, h, depth), x - w * 0.5 - t * 0.5, y, 0));
  shellParts.push(place(new THREE.BoxGeometry(t, h, depth), x + w * 0.5 + t * 0.5, y, 0));
  shellParts.push(place(new THREE.BoxGeometry(0.0035, h, depth * 0.7), x, y, 0));
  shellParts.push(place(new THREE.BoxGeometry(w, 0.0035, depth * 0.7), x, y, 0));
}

function addGlassDoor(shellParts, { faceAngle, faceOffset, x, w, h }) {
  const m = new THREE.Matrix4().makeRotationY(faceAngle);
  const place = (geo, lx, ly, lz) => {
    geo.translate(lx, ly, faceOffset + lz);
    geo.applyMatrix4(m);
    return geo;
  };
  const t = 0.006;
  shellParts.push(place(new THREE.BoxGeometry(w, h, 0.006), x, h * 0.5, 0.002));
  shellParts.push(place(new THREE.BoxGeometry(w + t * 2, t, 0.012), x, h + t * 0.5, 0));
  shellParts.push(place(new THREE.BoxGeometry(t, h, 0.012), x - w * 0.5 - t * 0.5, h * 0.5, 0));
  shellParts.push(place(new THREE.BoxGeometry(t, h, 0.012), x + w * 0.5 + t * 0.5, h * 0.5, 0));
}

function finalizeGlassBuilding(g, shellParts, windowSpecs, bulbSpots, theme, lightTheme, rng, lightTargets) {
  const paneParts = [];
  for (const ws of windowSpecs) addGlassWindow(shellParts, paneParts, ws);

  // Mini bulbs inside the building
  const bulbs = bulbSpots.map((spot) => {
    const color = pickLightColor(lightTheme, rng);
    const bulb = createMiniBulb(color, spot.y);
    bulb.group.position.copy(spot);
    bulb.group.rotation.y = rng() * Math.PI * 2;
    g.add(bulb.group);
    return { bulb, color, center: spot.clone().add(new THREE.Vector3(0, BULB_CENTER_Y, 0)) };
  });

  // Shared uniform arrays so shell + panes update together when lights fade
  const bulbPos = [0, 1, 2].map((i) => (bulbs[i] ? bulbs[i].center : new THREE.Vector3(0, -50, 0)));
  const bulbCol = [0, 1, 2].map((i) => (bulbs[i] ? bulbs[i].color.clone() : new THREE.Color(0, 0, 0)));

  const shellGeo = mergeGeometries(shellParts, false);
  shellParts.forEach((p) => p.dispose());

  if (theme === 'frosted-glass') {
    g.add(new THREE.Mesh(shellGeo, createFrostedGlassMaterial(bulbPos, bulbCol, 0.0)));
    if (paneParts.length) {
      const paneGeo = mergeGeometries(paneParts, false);
      g.add(new THREE.Mesh(paneGeo, createFrostedGlassMaterial(bulbPos, bulbCol, 1.0)));
    }
    // Bulbs are hidden inside the opaque frosted shell; the shader renders their glow
    bulbs.forEach((b) => (b.bulb.group.visible = false));
  } else {
    g.add(new THREE.Mesh(shellGeo, createClearGlassMaterial(bulbPos, bulbCol)));
  }
  paneParts.forEach((p) => p.dispose());

  // Soft colored glow spilling onto the snow/ground around each bulb
  bulbs.forEach((b, i) => {
    const glowMat = new THREE.MeshBasicMaterial({
      map: getGlowTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const glowPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), glowMat);
    glowPlane.rotation.x = -Math.PI / 2;
    glowPlane.position.set(b.center.x, 0.004, b.center.z);
    g.add(glowPlane);

    const base = b.color.clone();
    registerLight(lightTargets, rng, (f) => {
      b.bulb.apply(f);
      bulbCol[i].copy(base).multiplyScalar(f);
      glowMat.color.copy(base).multiplyScalar(0.5 * f);
    });
  });
}

function addDefaultWindowLight(g, lightTheme, rng, lightTargets, geo, position, hdr = 1.75) {
  const lc = pickLightColor(lightTheme, rng);
  const winMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  const win = new THREE.Mesh(geo, winMat);
  win.position.copy(position);
  g.add(win);
  registerLight(lightTargets, rng, (f) => winMat.color.copy(lc).multiplyScalar(hdr * f));
}

// ---------- Village Building Builders ----------

function buildVillageHouse(rng, isSnow, buildingTheme, lightTheme, lightTargets, castShadow) {
  const g = new THREE.Group();
  const wallColors = ['#f5ebe0', '#d6ccc2', '#9b2226', '#2b4c7e', '#ca6702', '#e9d8a6'];
  const roofColors = ['#4a2c2a', '#264653', '#3d2c2e', '#1f2937'];

  const w = 0.24 + rng() * 0.12;
  const h = 0.2 + rng() * 0.14;
  const d = 0.22 + rng() * 0.1;
  const roofH = 0.14 + rng() * 0.08;
  const hasChimney = rng() > 0.3;

  if (buildingTheme === 'frosted-glass' || buildingTheme === 'clear-glass') {
    const parts = [];
    const body = new THREE.BoxGeometry(w, h, d);
    body.translate(0, h * 0.5, 0);
    parts.push(body);

    const roof = new THREE.ConeGeometry(Math.max(w, d) * 0.78, roofH, 4);
    roof.rotateY(Math.PI / 4);
    roof.scale(w / Math.max(w, d), 1, d / Math.max(w, d));
    roof.translate(0, h + roofH * 0.5, 0);
    parts.push(roof);

    if (hasChimney) {
      const chH = h * 0.4 + roofH * 0.95;
      const chimney = new THREE.BoxGeometry(0.045, chH, 0.045);
      chimney.translate(w * 0.3, h * 0.6 + chH * 0.5, 0);
      parts.push(chimney);
    }

    addGlassDoor(parts, { faceAngle: 0, faceOffset: d * 0.5, x: 0, w: 0.055, h: Math.min(0.1, h * 0.5) });

    const winW = 0.05;
    const winH = 0.058;
    const winY = h * 0.6;
    const windows = [
      { faceAngle: 0, faceOffset: d * 0.5, x: -w * 0.3, y: winY, w: winW, h: winH },
      { faceAngle: 0, faceOffset: d * 0.5, x: w * 0.3, y: winY, w: winW, h: winH },
      { faceAngle: Math.PI, faceOffset: d * 0.5, x: 0, y: winY, w: winW * 1.2, h: winH },
      { faceAngle: Math.PI / 2, faceOffset: w * 0.5, x: 0, y: winY, w: winW, h: winH },
      { faceAngle: -Math.PI / 2, faceOffset: w * 0.5, x: 0, y: winY, w: winW, h: winH },
    ];

    const bulbSpots = [
      new THREE.Vector3((rng() - 0.5) * w * 0.4, 0.0, d * 0.5 - 0.05),
      new THREE.Vector3(-w * 0.5 + 0.055, h * 0.45, (rng() - 0.5) * d * 0.3),
    ];

    finalizeGlassBuilding(g, parts, windows, bulbSpots, buildingTheme, lightTheme, rng, lightTargets);
    return g;
  }

  // Default Theme
  const wallColor = wallColors[Math.floor(rng() * wallColors.length)];
  const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.8 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
  body.position.y = h * 0.5;
  body.castShadow = castShadow;
  body.receiveShadow = castShadow;
  g.add(body);

  const roofGeo = new THREE.ConeGeometry(Math.max(w, d) * 0.78, roofH, 4);
  roofGeo.rotateY(Math.PI / 4);
  const roofDefault = isSnow ? '#f1f5f9' : roofColors[Math.floor(rng() * roofColors.length)];
  const roof = new THREE.Mesh(
    roofGeo,
    new THREE.MeshStandardMaterial({ color: roofDefault, roughness: isSnow ? 0.9 : 0.7 })
  );
  roof.position.y = h + roofH * 0.5;
  roof.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
  roof.castShadow = castShadow;
  g.add(roof);

  if (hasChimney) {
    const chim = new THREE.Mesh(
      new THREE.BoxGeometry(0.045, 0.12, 0.045),
      new THREE.MeshStandardMaterial({ color: '#7f1d1d', roughness: 0.9 })
    );
    chim.position.set(w * 0.24, h + roofH * 0.55, d * 0.15);
    g.add(chim);
  }
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(0.055, 0.095, 0.012),
    new THREE.MeshStandardMaterial({ color: '#451a03', roughness: 0.8 })
  );
  door.position.set(0, 0.048, d * 0.5 + 0.002);
  g.add(door);

  const winGeo = new THREE.BoxGeometry(0.045, 0.05, 0.012);
  for (const zSign of [-1, 1]) {
    for (const xOff of [-w * 0.26, w * 0.26]) {
      addDefaultWindowLight(g, lightTheme, rng, lightTargets, winGeo,
        new THREE.Vector3(xOff, h * 0.62, zSign * (d * 0.5 + 0.002)));
    }
  }

  return g;
}

function buildTwoStoryHouse(rng, isSnow, buildingTheme, lightTheme, lightTargets, castShadow) {
  const g = new THREE.Group();
  const variant = Math.floor(rng() * 3); // 0: Colonial, 1: Side-wing chalet, 2: Victorian turret
  const wallColors = ['#f5ebe0', '#cbd5e1', '#991b1b', '#1e3a8a', '#b45309', '#3f6212'];
  const roofColors = ['#3b2f2f', '#1e293b', '#451a03'];

  const w = 0.28 + rng() * 0.1;
  const h = 0.42 + rng() * 0.1;
  const d = 0.24 + rng() * 0.08;
  const roofH = 0.16;

  if (buildingTheme === 'frosted-glass' || buildingTheme === 'clear-glass') {
    const parts = [];
    const body = new THREE.BoxGeometry(w, h, d);
    body.translate(0, h * 0.5, 0);
    parts.push(body);

    const roof = new THREE.ConeGeometry(Math.max(w, d) * 0.78, roofH, 4);
    roof.rotateY(Math.PI / 4);
    roof.scale(w / Math.max(w, d), 1, d / Math.max(w, d));
    roof.translate(0, h + roofH * 0.5, 0);
    parts.push(roof);

    const winW = 0.048;
    const winH = 0.062;
    const lowY = h * 0.3;
    const upY = h * 0.72;
    const windows = [
      { faceAngle: 0, faceOffset: d * 0.5, x: -w * 0.3, y: lowY, w: winW, h: winH },
      { faceAngle: 0, faceOffset: d * 0.5, x: w * 0.3, y: lowY, w: winW, h: winH },
      { faceAngle: 0, faceOffset: d * 0.5, x: -w * 0.3, y: upY, w: winW, h: winH },
      { faceAngle: 0, faceOffset: d * 0.5, x: 0, y: upY, w: winW, h: winH },
      { faceAngle: 0, faceOffset: d * 0.5, x: w * 0.3, y: upY, w: winW, h: winH },
      { faceAngle: Math.PI, faceOffset: d * 0.5, x: -w * 0.22, y: lowY, w: winW, h: winH },
      { faceAngle: Math.PI, faceOffset: d * 0.5, x: w * 0.22, y: upY, w: winW, h: winH },
      { faceAngle: Math.PI / 2, faceOffset: w * 0.5, x: 0, y: upY, w: winW, h: winH },
      { faceAngle: -Math.PI / 2, faceOffset: w * 0.5, x: 0, y: lowY, w: winW, h: winH },
    ];

    if (variant === 1) {
      const wing = new THREE.BoxGeometry(w * 0.55, h * 0.72, d * 0.8);
      wing.translate(w * 0.58, h * 0.36, 0);
      parts.push(wing);
      const wingRoof = new THREE.ConeGeometry(d * 0.62, 0.12, 4);
      wingRoof.rotateY(Math.PI / 4);
      wingRoof.translate(w * 0.58, h * 0.72 + 0.06, 0);
      parts.push(wingRoof);
      windows.push({ faceAngle: 0, faceOffset: d * 0.4, x: w * 0.6, y: h * 0.32, w: winW, h: winH });
      // the side window on +X would now be covered by the wing
      windows.splice(7, 1);
    } else if (variant === 2) {
      const turret = new THREE.CylinderGeometry(0.085, 0.085, h + 0.1, 12);
      turret.translate(-w * 0.42, (h + 0.1) * 0.5, d * 0.32);
      parts.push(turret);
      const spire = new THREE.ConeGeometry(0.1, 0.18, 12);
      spire.translate(-w * 0.42, h + 0.1 + 0.09, d * 0.32);
      parts.push(spire);
      // the front-left windows sit inside the turret; move them toward center
      windows[0].x = -w * 0.12;
      windows[2].x = -w * 0.12;
    } else {
      const chH = h * 0.3 + roofH * 0.95;
      const chimney = new THREE.BoxGeometry(0.05, chH, 0.05);
      chimney.translate(-w * 0.32, h * 0.7 + chH * 0.5, -d * 0.1);
      parts.push(chimney);
    }

    addGlassDoor(parts, { faceAngle: 0, faceOffset: d * 0.5, x: variant === 2 ? w * 0.12 : 0, w: 0.058, h: 0.105 });

    const bulbSpots = [
      new THREE.Vector3((rng() - 0.5) * w * 0.35, 0.0, d * 0.5 - 0.055),
      new THREE.Vector3(w * 0.5 - 0.06, h * 0.32, (rng() - 0.5) * d * 0.3),
      new THREE.Vector3((rng() - 0.5) * w * 0.3, h * 0.66, -d * 0.5 + 0.06),
    ];

    finalizeGlassBuilding(g, parts, windows, bulbSpots, buildingTheme, lightTheme, rng, lightTargets);
    return g;
  }

  // Default Theme
  const wallColor = wallColors[Math.floor(rng() * wallColors.length)];
  const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.78 });
  const roofDefault = isSnow ? '#f1f5f9' : roofColors[Math.floor(rng() * roofColors.length)];
  const roofMat = new THREE.MeshStandardMaterial({ color: roofDefault, roughness: isSnow ? 0.9 : 0.7 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
  body.position.y = h * 0.5;
  body.castShadow = castShadow;
  body.receiveShadow = castShadow;
  g.add(body);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, roofH, 4), roofMat);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = h + roofH * 0.5;
  roof.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
  g.add(roof);

  if (variant === 1) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(w * 0.55, h * 0.72, d * 0.8), wallMat);
    wing.position.set(w * 0.58, h * 0.36, 0);
    g.add(wing);
    const wingRoof = new THREE.Mesh(new THREE.ConeGeometry(d * 0.62, 0.12, 4), roofMat);
    wingRoof.rotation.y = Math.PI / 4;
    wingRoof.position.set(w * 0.58, h * 0.72 + 0.06, 0);
    g.add(wingRoof);
  } else if (variant === 2) {
    const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, h + 0.1, 8), wallMat);
    turret.position.set(-w * 0.42, (h + 0.1) * 0.5, d * 0.32);
    g.add(turret);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.18, 8), roofMat);
    spire.position.set(-w * 0.42, h + 0.1 + 0.09, d * 0.32);
    g.add(spire);
  }

  const winGeo = new THREE.BoxGeometry(0.042, 0.055, 0.012);
  for (const fy of [h * 0.32, h * 0.72]) {
    for (const zSign of [-1, 1]) {
      for (const xOff of [-w * 0.27, 0, w * 0.27]) {
        if (fy < h * 0.4 && xOff === 0 && zSign === 1) continue; // front door
        addDefaultWindowLight(g, lightTheme, rng, lightTargets, winGeo,
          new THREE.Vector3(xOff, fy, zSign * (d * 0.5 + 0.002)));
      }
    }
  }
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(0.058, 0.1, 0.014),
    new THREE.MeshStandardMaterial({ color: '#451a03', roughness: 0.8 })
  );
  door.position.set(0, 0.05, d * 0.5 + 0.003);
  g.add(door);

  return g;
}

function buildShop(rng, isSnow, buildingTheme, lightTheme, lightTargets, castShadow) {
  const g = new THREE.Group();
  const variant = Math.floor(rng() * 3); // 0: Awning bakery, 1: Parapet toy shop, 2: Gable sweet shop
  const shopColors = ['#7f1d1d', '#14532d', '#1e3a8a', '#9a3412', '#581c87'];
  const awningColors = ['#dc2626', '#16a34a', '#d97706', '#2563eb'];

  const w = 0.32 + rng() * 0.08;
  const h = 0.28 + rng() * 0.08;
  const d = 0.24 + rng() * 0.08;

  if (buildingTheme === 'frosted-glass' || buildingTheme === 'clear-glass') {
    const parts = [];
    const body = new THREE.BoxGeometry(w, h, d);
    body.translate(0, h * 0.5, 0);
    parts.push(body);

    if (variant === 1) {
      const parapet = new THREE.BoxGeometry(w + 0.02, 0.09, 0.04);
      parapet.translate(0, h + 0.045, d * 0.5 - 0.02);
      parts.push(parapet);
      const flatRoof = new THREE.BoxGeometry(w + 0.02, 0.025, d + 0.02);
      flatRoof.translate(0, h + 0.0125, 0);
      parts.push(flatRoof);
    } else {
      const roof = new THREE.ConeGeometry(Math.max(w, d) * 0.76, 0.14, 4);
      roof.rotateY(Math.PI / 4);
      roof.scale(w / Math.max(w, d), 1, d / Math.max(w, d));
      roof.translate(0, h + 0.07, 0);
      parts.push(roof);
    }

    if (variant !== 1) {
      // Awning (same frosted/clear material)
      const awning = new THREE.BoxGeometry(w * 0.86, 0.016, 0.08);
      awning.rotateX(0.35);
      awning.translate(0, h * 0.62, d * 0.5 + 0.036);
      parts.push(awning);
    }

    // Wide storefront display window + door on the side
    const windows = [
      { faceAngle: 0, faceOffset: d * 0.5, x: -w * 0.12, y: h * 0.34, w: w * 0.5, h: h * 0.34 },
      { faceAngle: Math.PI, faceOffset: d * 0.5, x: 0, y: h * 0.5, w: w * 0.4, h: h * 0.26 },
      { faceAngle: Math.PI / 2, faceOffset: w * 0.5, x: 0, y: h * 0.5, w: 0.05, h: 0.06 },
      { faceAngle: -Math.PI / 2, faceOffset: w * 0.5, x: 0, y: h * 0.5, w: 0.05, h: 0.06 },
    ];
    addGlassDoor(parts, { faceAngle: 0, faceOffset: d * 0.5, x: w * 0.32, w: 0.052, h: 0.1 });

    const bulbSpots = [
      new THREE.Vector3(-w * 0.12, 0.0, d * 0.5 - 0.055),
      new THREE.Vector3(w * 0.22, h * 0.45, -d * 0.5 + 0.06),
    ];

    finalizeGlassBuilding(g, parts, windows, bulbSpots, buildingTheme, lightTheme, rng, lightTargets);
    return g;
  }

  // Default Theme
  const wallColor = shopColors[Math.floor(rng() * shopColors.length)];
  const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.78 });
  const roofDefault = isSnow ? '#f1f5f9' : '#1f2937';
  const roofMat = new THREE.MeshStandardMaterial({ color: roofDefault, roughness: isSnow ? 0.9 : 0.7 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
  body.position.y = h * 0.5;
  body.castShadow = castShadow;
  body.receiveShadow = castShadow;
  g.add(body);

  if (variant === 1) {
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.09, 0.04), wallMat);
    parapet.position.set(0, h + 0.045, d * 0.5 - 0.02);
    g.add(parapet);
    const flatRoof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.03, d + 0.02), roofMat);
    flatRoof.position.y = h + 0.015;
    g.add(flatRoof);
  } else {
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.76, 0.14, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = h + 0.07;
    roof.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
    g.add(roof);

    const awningMat = new THREE.MeshStandardMaterial({
      color: awningColors[Math.floor(rng() * awningColors.length)],
      roughness: 0.65,
    });
    const awning = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.025, 0.085), awningMat);
    awning.position.set(0, h * 0.58, d * 0.5 + 0.04);
    awning.rotation.x = 0.35;
    g.add(awning);
  }

  addDefaultWindowLight(g, lightTheme, rng, lightTargets,
    new THREE.BoxGeometry(w * 0.62, h * 0.4, 0.014),
    new THREE.Vector3(-w * 0.1, h * 0.32, d * 0.5 + 0.002), 1.85);
  addDefaultWindowLight(g, lightTheme, rng, lightTargets,
    new THREE.BoxGeometry(w * 0.55, h * 0.35, 0.014),
    new THREE.Vector3(0, h * 0.45, -d * 0.5 - 0.002), 1.85);

  return g;
}

function buildWaterFountain(castShadow) {
  const g = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.65,
    metalness: 0.08,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    roughness: 0.15,
    metalness: 0.35,
    transparent: true,
    opacity: 0.8,
  });

  const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.07, 18), stoneMat);
  basin.position.y = 0.035;
  basin.castShadow = castShadow;
  basin.receiveShadow = castShadow;
  g.add(basin);

  const waterPool = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.062, 18), waterMat);
  waterPool.position.y = 0.04;
  g.add(waterPool);

  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.18, 12), stoneMat);
  ped.position.y = 0.12;
  g.add(ped);

  const upperBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.04, 0.05, 14), stoneMat);
  upperBowl.position.y = 0.21;
  g.add(upperBowl);

  const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.03, 0.09, 10), stoneMat);
  finial.position.y = 0.27;
  g.add(finial);

  const dropCount = 90;
  const dropPos = new Float32Array(dropCount * 3);
  const dropMeta = [];
  for (let i = 0; i < dropCount; i++) {
    const maxLife = 0.65 + Math.random() * 0.35;
    dropMeta.push({
      angle: Math.random() * Math.PI * 2,
      age: Math.random() * maxLife,
      maxLife,
      vr: 0.12 + Math.random() * 0.14,
      vy: 0.45 + Math.random() * 0.2,
    });
  }
  const dropGeo = new THREE.BufferGeometry();
  dropGeo.setAttribute('position', new THREE.BufferAttribute(dropPos, 3));
  const dropMat = new THREE.PointsMaterial({
    map: createDropletTexture(),
    color: new THREE.Color('#bae6fd').multiplyScalar(1.3),
    size: 0.038,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const points = new THREE.Points(dropGeo, dropMat);
  points.frustumCulled = false;
  g.add(points);

  const update = (dt) => {
    const gravity = 1.45;
    for (let i = 0; i < dropCount; i++) {
      const m = dropMeta[i];
      m.age += dt;
      if (m.age >= m.maxLife) m.age = 0;
      const t = m.age;
      const r = m.vr * t;
      const y = 0.31 + m.vy * t - 0.5 * gravity * t * t;
      dropPos[i * 3] = Math.cos(m.angle) * r;
      dropPos[i * 3 + 1] = Math.max(0.06, y);
      dropPos[i * 3 + 2] = Math.sin(m.angle) * r;
    }
    dropGeo.attributes.position.needsUpdate = true;
  };
  update(0);

  return { group: g, update };
}

function buildVillageTree(rng, isSnow, treeTheme, lightTheme, lightTargets, castShadow) {
  const g = new THREE.Group();
  const scale = 0.75 + rng() * 0.65;

  if (treeTheme === 'frosted-glass' || treeTheme === 'clear-glass') {
    const parts = [];
    for (let t = 0; t < 3; t++) {
      const r = (0.12 - t * 0.028) * scale;
      const h = (0.16 - t * 0.02) * scale;
      const cone = new THREE.ConeGeometry(r, h, 14);
      cone.translate(0, 0.02 + t * (0.09 * scale) + h * 0.5, 0);
      parts.push(cone);
    }
    const bulbSpots = [new THREE.Vector3(0, 0.0, 0)];
    if (scale > 1.0) bulbSpots.push(new THREE.Vector3(0, 0.12 * scale, 0));
    finalizeGlassBuilding(g, parts, [], bulbSpots, treeTheme, lightTheme, rng, lightTargets);
    return g;
  }

  const trunkH = 0.06;
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.024, trunkH, 6),
    new THREE.MeshStandardMaterial({ color: '#4a3219', roughness: 0.9 })
  );
  trunk.position.y = trunkH * 0.5;
  g.add(trunk);

  const foliageColor = isSnow ? '#cbd5e1' : rng() > 0.5 ? '#14532d' : '#166534';
  const foliageMat = new THREE.MeshStandardMaterial({ color: foliageColor, roughness: 0.85 });

  for (let t = 0; t < 3; t++) {
    const r = (0.12 - t * 0.028) * scale;
    const h = (0.16 - t * 0.02) * scale;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), foliageMat);
    cone.position.y = 0.06 + t * (0.09 * scale) + h * 0.45;
    cone.castShadow = castShadow;
    g.add(cone);
  }

  return g;
}

function buildLampPost(rng, lightTheme, lightTargets, castShadow) {
  const g = new THREE.Group();
  const ironMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.45,
    metalness: 0.7,
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 0.05, 8), ironMat);
  base.position.y = 0.025;
  g.add(base);

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.014, 0.34, 8), ironMat);
  post.position.y = 0.21;
  post.castShadow = castShadow;
  g.add(post);

  const lightCol = pickLightColor(lightTheme, rng);
  const lanternMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), lanternMat);
  lantern.position.y = 0.4;
  g.add(lantern);
  registerLight(lightTargets, rng, (f) => lanternMat.color.copy(lightCol).multiplyScalar(2.2 * f));

  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.03, 6), ironMat);
  cap.position.y = 0.435;
  g.add(cap);

  return g;
}

export function generateChristmasVillage({
  shelfHeight = 0.75,
  innerRadius = 2.6,
  widthPreset = 'narrow',
  surface = 'snow',
  buildingTheme = 'default',
  treeTheme = 'default',
  lightTheme = 'default',
  showHouses = true,
  showTwoStory = false,
  showShops = false,
  showFountains = false,
  showTrees = true,
  showLamps = true,
  showTrain = false,
  showTunnel = false,
  showCoaster = false,
  coasterElements = { hills: true, loops: true, corkscrews: true, turns: true, helix: false },
  seed = 1337,
  detail = 'high',
  castShadow = true,
}) {
  const group = new THREE.Group();
  group.name = 'ChristmasVillage';

  const rng = createRNG(seed + 8888);
  const shelfWidth = VILLAGE_WIDTHS[widthPreset] || VILLAGE_WIDTHS.narrow;
  const coasterBand = showCoaster ? 1.25 : 0.0;
  const outerRadius = innerRadius + shelfWidth + coasterBand;
  const shelfThickness = 0.07;

  // 1. Main Wooden Circular Ring Shelf
  const woodTex = createWoodTexture();
  const shelfGeo = createRingGeometry(innerRadius, outerRadius, shelfThickness);
  const shelfMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    roughness: 0.72,
    metalness: 0.05,
  });
  const shelfMesh = new THREE.Mesh(shelfGeo, shelfMat);
  shelfMesh.position.y = shelfHeight - shelfThickness;
  shelfMesh.castShadow = castShadow;
  shelfMesh.receiveShadow = castShadow;
  group.add(shelfMesh);

  // 2. Surface Top Layer
  let surfaceTopY = shelfHeight + 0.012;
  if (surface === 'grass' || surface === 'snow') {
    const topGeo = createRingGeometry(innerRadius + 0.02, outerRadius - 0.02, 0.018);
    const topTex = surface === 'grass' ? createGrassTexture() : createSnowSurfaceTexture();
    const topMat = new THREE.MeshStandardMaterial({
      color: surface === 'snow' ? '#c8d6e2' : '#ffffff',
      map: topTex,
      roughness: surface === 'snow' ? 0.92 : 0.85,
      metalness: 0.0,
    });
    const topMesh = new THREE.Mesh(topGeo, topMat);
    topMesh.position.y = shelfHeight;
    topMesh.receiveShadow = castShadow;
    group.add(topMesh);
    surfaceTopY = shelfHeight + 0.028;
  }

  // 3. Support Legs down to the floor
  if (shelfHeight > 0.08) {
    const legCount = 8;
    const legGeo = new THREE.CylinderGeometry(0.032, 0.026, shelfHeight - shelfThickness, 10);
    const legMat = new THREE.MeshStandardMaterial({
      color: '#4a2c16',
      roughness: 0.7,
    });
    const legR = innerRadius + shelfWidth * 0.5;
    for (let i = 0; i < legCount; i++) {
      const a = (i / legCount) * Math.PI * 2;
      const leg = new THREE.Mesh(legGeo, legMat);
      leg.position.set(
        Math.cos(a) * legR,
        (shelfHeight - shelfThickness) * 0.5,
        Math.sin(a) * legR
      );
      leg.castShadow = castShadow;
      group.add(leg);
    }
  }

  // 4. Village Train Set & Brick Tunnel (innermost circle of the village)
  let villageTrain = null;
  const trackBand = showTrain ? 0.44 : 0.0;
  if (showTrain) {
    const trackRadius = innerRadius + 0.22;
    const tunnelConfig = showTunnel
      ? { startAngle: 0.15, arcAngle: Math.PI * 0.5, ceilingY: 0.27 }
      : null;
    villageTrain = createTrainSet({
      radius: trackRadius,
      seed: seed + 303,
      castShadow,
      tunnelConfig,
    });
    villageTrain.group.position.y = surfaceTopY;
    group.add(villageTrain.group);

    if (showTunnel) {
      const tunnel = buildBrickTunnel({ trackRadius, surfaceTopY, rng, castShadow });
      group.add(tunnel);
    }
  }

  // 4b. Outer Ring Roller Coaster
  let rollerCoaster = null;
  if (showCoaster) {
    const coasterCenterR = outerRadius - coasterBand * 0.5;
    rollerCoaster = createRollerCoaster({
      centerRadius: coasterCenterR,
      surfaceTopY,
      elements: coasterElements,
      seed,
      detail,
      castShadow,
    });
    group.add(rollerCoaster.group);
  }

  // 5. Non-Overlapping Spatial Placement for Village Items
  const isSnow = surface === 'snow';
  const detailMult = detail === 'low' ? 0.55 : detail === 'medium' ? 0.8 : 1.0;
  const itemInnerR = innerRadius + trackBand + 0.06;
  const itemOuterR = outerRadius - coasterBand - 0.06;
  const itemBandW = Math.max(0.35, itemOuterR - itemInnerR);
  const areaScale = (innerRadius / 2.6) * (itemBandW / 0.85);

  const placedItems = [];
  function tryPlaceSpot(footprintR, targetAngle = null) {
    const minR = itemInnerR + footprintR;
    const maxR = Math.max(minR + 0.01, itemOuterR - footprintR);
    for (let attempt = 0; attempt < 28; attempt++) {
      const a =
        targetAngle !== null && attempt < 8
          ? targetAngle + (rng() - 0.5) * 0.25
          : rng() * Math.PI * 2;
      const r = minR + rng() * (maxR - minR);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;

      let overlaps = false;
      for (const p of placedItems) {
        const dx = x - p.x;
        const dz = z - p.z;
        const minDist = footprintR + p.radius + 0.04;
        if (dx * dx + dz * dz < minDist * minDist) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) {
        placedItems.push({ x, z, radius: footprintR });
        return { x, z, angle: a };
      }
    }
    return null;
  }

  const lightTargets = [];
  const fountainUpdaters = [];

  // Water Fountains (placed first so they get prime open spots)
  if (showFountains) {
    const fountainCount = Math.max(1, Math.round(3 * detailMult * Math.min(1.5, areaScale)));
    for (let i = 0; i < fountainCount; i++) {
      const spot = tryPlaceSpot(0.28, (i / fountainCount) * Math.PI * 2);
      if (!spot) continue;
      const f = buildWaterFountain(castShadow);
      f.group.position.set(spot.x, surfaceTopY, spot.z);
      group.add(f.group);
      fountainUpdaters.push(f.update);
    }
  }

  // 2-Story Houses
  if (showTwoStory) {
    const count = Math.max(3, Math.round(6 * detailMult * areaScale));
    for (let i = 0; i < count; i++) {
      const spot = tryPlaceSpot(0.27, (i / count) * Math.PI * 2);
      if (!spot) continue;
      const h2 = buildTwoStoryHouse(rng, isSnow, buildingTheme, lightTheme, lightTargets, castShadow);
      h2.position.set(spot.x, surfaceTopY, spot.z);
      h2.rotation.y = -spot.angle + Math.PI * 0.5 + (rng() - 0.5) * 0.4;
      group.add(h2);
    }
  }

  // Shops
  if (showShops) {
    const count = Math.max(3, Math.round(6 * detailMult * areaScale));
    for (let i = 0; i < count; i++) {
      const spot = tryPlaceSpot(0.26, ((i + 0.35) / count) * Math.PI * 2);
      if (!spot) continue;
      const shop = buildShop(rng, isSnow, buildingTheme, lightTheme, lightTargets, castShadow);
      shop.position.set(spot.x, surfaceTopY, spot.z);
      shop.rotation.y = -spot.angle + Math.PI * 0.5 + (rng() - 0.5) * 0.4;
      group.add(shop);
    }
  }

  // Standard 1-Story Houses
  if (showHouses) {
    const count = Math.max(4, Math.round(10 * detailMult * areaScale));
    for (let i = 0; i < count; i++) {
      const spot = tryPlaceSpot(0.22, (i / count) * Math.PI * 2);
      if (!spot) continue;
      const house = buildVillageHouse(rng, isSnow, buildingTheme, lightTheme, lightTargets, castShadow);
      house.position.set(spot.x, surfaceTopY, spot.z);
      house.rotation.y = -spot.angle + Math.PI * 0.5 + (rng() - 0.5) * 0.5;
      group.add(house);
    }
  }

  // Miniature Trees
  if (showTrees) {
    const count = Math.max(6, Math.round(18 * detailMult * areaScale));
    for (let i = 0; i < count; i++) {
      const spot = tryPlaceSpot(0.13);
      if (!spot) continue;
      const vTree = buildVillageTree(rng, isSnow, treeTheme, lightTheme, lightTargets, castShadow);
      vTree.position.set(spot.x, surfaceTopY, spot.z);
      group.add(vTree);
    }
  }

  // Lamp Posts
  if (showLamps) {
    const count = Math.max(5, Math.round(14 * detailMult * areaScale));
    for (let i = 0; i < count; i++) {
      const spot = tryPlaceSpot(0.075, (i / count) * Math.PI * 2);
      if (!spot) continue;
      const lamp = buildLampPost(rng, lightTheme, lightTargets, castShadow);
      lamp.position.set(spot.x, surfaceTopY, spot.z);
      group.add(lamp);
    }
  }

  let totalTime = 0;

  return {
    group,
    update(dt) {
      totalTime += dt;
      if (villageTrain) villageTrain.update(dt);
      if (rollerCoaster) rollerCoaster.update(dt);
      for (const fn of fountainUpdaters) fn(dt);

      if (lightTheme === 'fading-colored') {
        for (const t of lightTargets) {
          const wave = Math.sin(totalTime * t.speed + t.phase) * 0.5 + 0.5;
          t.apply(0.12 + wave * 1.05);
        }
      }
    },
    getTrainCameraPose(yawOffset = 0) {
      return villageTrain ? villageTrain.getFirstPersonPose(yawOffset) : null;
    },
    getCoasterCameraPose(yawOffset = 0) {
      return rollerCoaster ? rollerCoaster.getFirstPersonPose(yawOffset) : null;
    },
    dispose() {
      if (villageTrain) villageTrain.dispose();
      if (rollerCoaster) rollerCoaster.dispose();
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (o.material.map) o.material.map.dispose();
          o.material.dispose();
        }
      });
    },
  };
}
