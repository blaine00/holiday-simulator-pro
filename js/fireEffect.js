import * as THREE from 'three';

const FIRE_DETAIL_CONFIG = {
  low: { octaves: 2, plumes: 14, embers: 45, smoke: 30 },
  medium: { octaves: 3, plumes: 24, embers: 85, smoke: 55 },
  high: { octaves: 4, plumes: 38, embers: 140, smoke: 95 },
  ultra: { octaves: 5, plumes: 56, embers: 220, smoke: 150 },
};

function createSoftParticleTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    0,
    size * 0.5,
    size * 0.5,
    size * 0.5
  );
  grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.65)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFlameTongueMaterial(octaves, seedOffset, speedScale) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: seedOffset },
      uSpeed: { value: speedScale },
      uIntensity: { value: 1.0 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uSeed;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec3 pos = position;
        // Gentle lateral sway of the flame tip
        float sway = sin(uTime * 4.5 + uSeed + uv.y * 3.5) * 0.08 * uv.y;
        pos.x += sway;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uSeed;
      uniform float uSpeed;
      uniform float uIntensity;
      varying vec2 vUv;

      float hash(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.2);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float val = 0.0;
        float amp = 0.5;
        for (int i = 0; i < ${octaves}; i++) {
          val += amp * noise(p);
          p = p * 2.08 + vec2(1.7, 9.2);
          amp *= 0.5;
        }
        return val;
      }

      void main() {
        vec2 uv = vUv;
        float t = uTime * uSpeed;

        // Upward-scrolling FBM turbulence
        vec2 q = vec2(uv.x * 3.2 + uSeed, uv.y * 2.6 - t);
        float n1 = fbm(q);
        float n2 = fbm(q * 1.9 - vec2(n1 * 0.85, t * 0.65));

        // Teardrop flame-tongue mask with rounded base (zero at uv.y=0) and wavy licking tip
        float dx = (uv.x - 0.5) * 2.2 + (n1 - 0.5) * 0.7 * (0.2 + uv.y);
        float widthAtY = max(0.06, pow(sin(clamp(uv.y, 0.0, 1.0) * 3.14159), 0.72) * (1.15 - uv.y * 0.55));
        float radial = abs(dx) / widthAtY;
        float vertical = smoothstep(0.0, 0.28 + n1 * 0.18, uv.y) * smoothstep(1.0, 0.15, uv.y);

        // Erode edges with turbulent noise so it forms organic licking tongues
        float shape = (1.0 - radial * radial) * vertical;
        float flame = shape + (n2 - 0.48) * 0.75 * vertical;
        float alpha = smoothstep(0.16, 0.74, flame);

        if (alpha < 0.015) discard;

        // Rich fire gradient (deep crimson edges -> vivid orange -> warm yellow core, avoiding white blowout)
        vec3 deepRed = vec3(0.82, 0.08, 0.01);
        vec3 vividOrange = vec3(1.25, 0.36, 0.02);
        vec3 warmYellow = vec3(1.55, 0.92, 0.18);

        vec3 col = mix(deepRed, vividOrange, smoothstep(0.05, 0.55, alpha));
        col = mix(col, warmYellow, smoothstep(0.58, 0.98, alpha) * (1.0 - uv.y * 0.45));

        gl_FragColor = vec4(col * uIntensity, alpha * 0.78 * uIntensity);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    toneMapped: false,
  });
}

export function createTreeFire({ treeMetadata, detail = 'high', extinguished = false }) {
  const group = new THREE.Group();
  group.name = 'TreeFire';

  let fireIntensity = extinguished ? 0.0 : 1.0;
  let targetFireIntensity = extinguished ? 0.0 : 1.0;

  const cfg = FIRE_DETAIL_CONFIG[detail] || FIRE_DETAIL_CONFIG.high;
  const startY = treeMetadata.startY;
  const height = treeMetadata.height;
  const ySpan = height - startY;

  const flameMaterials = [];
  const flameGroup = new THREE.Group();
  flameGroup.visible = fireIntensity > 0.01;
  group.add(flameGroup);

  // 1. Branch-anchored crossed-plane volumetric flame plumes
  for (let i = 0; i < cfg.plumes; i++) {
    const hFrac = Math.pow(Math.random(), 0.9) * 0.95;
    const y = startY + hFrac * ySpan;
    const contourR = Math.max(0.1, treeMetadata.getContourRadiusAtY(y));
    const r = contourR * (0.42 + Math.random() * 0.55);
    const angle = (i * 2.39996) + (Math.random() - 0.5) * 0.5;

    const plumeH = (0.85 + Math.random() * 0.75) * (1.0 - hFrac * 0.35);
    const plumeW = plumeH * (0.55 + Math.random() * 0.25);

    const planeGeo = new THREE.PlaneGeometry(plumeW, plumeH, 4, 8);
    planeGeo.translate(0, plumeH * 0.42, 0);

    const mat = createFlameTongueMaterial(
      cfg.octaves,
      i * 11.37,
      2.1 + Math.random() * 0.9
    );
    mat.uniforms.uIntensity.value = fireIntensity;
    flameMaterials.push(mat);

    // Crossed pair at each anchor so it has 3D volume from all orbit angles
    const anchor = new THREE.Group();
    anchor.position.set(Math.cos(angle) * r, y - 0.1, Math.sin(angle) * r);
    anchor.rotation.y = Math.random() * Math.PI;

    const p1 = new THREE.Mesh(planeGeo, mat);
    const p2 = new THREE.Mesh(planeGeo, mat);
    p2.rotation.y = Math.PI * 0.5;
    anchor.add(p1, p2);
    flameGroup.add(anchor);
  }

  // 2. Soft Smoke & Crisp Rising Embers
  const spriteTex = createSoftParticleTexture();

  const smokeCount = cfg.smoke;
  const smokePos = new Float32Array(smokeCount * 3);
  const smokeSize = new Float32Array(smokeCount);
  const smokeAlpha = new Float32Array(smokeCount);
  const smokeMeta = [];

  for (let i = 0; i < smokeCount; i++) {
    const hFrac = 0.35 + Math.random() * 0.65;
    const y = startY + hFrac * ySpan;
    const r = Math.max(0.15, treeMetadata.getContourRadiusAtY(Math.min(y, height))) * Math.random() * 0.85;
    const a = Math.random() * Math.PI * 2;
    const maxLife = 1.8 + Math.random() * 1.6;
    smokeMeta.push({
      x: Math.cos(a) * r,
      y,
      z: Math.sin(a) * r,
      age: Math.random() * maxLife,
      maxLife,
      vy: 1.0 + Math.random() * 0.9,
      size: 0.9 + Math.random() * 0.8,
      phase: Math.random() * Math.PI * 2,
    });
  }

  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
  smokeGeo.setAttribute('aSize', new THREE.BufferAttribute(smokeSize, 1));
  smokeGeo.setAttribute('aAlpha', new THREE.BufferAttribute(smokeAlpha, 1));

  const smokeMat = new THREE.ShaderMaterial({
    uniforms: {
      uTexture: { value: spriteTex },
      uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aAlpha;
      varying float vAlpha;
      uniform float uPixelRatio;
      void main() {
        vAlpha = aAlpha;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (280.0 / -mvPos.z);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform sampler2D uTexture;
      varying float vAlpha;
      void main() {
        vec4 tex = texture2D(uTexture, gl_PointCoord);
        float a = tex.a * vAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vec3(0.08, 0.07, 0.07), a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const smokePoints = new THREE.Points(smokeGeo, smokeMat);
  smokePoints.frustumCulled = false;
  group.add(smokePoints);

  const emberCount = cfg.embers;
  const emberPos = new Float32Array(emberCount * 3);
  const emberMeta = [];
  for (let i = 0; i < emberCount; i++) {
    const hFrac = Math.random();
    const y = startY + hFrac * ySpan;
    const r = Math.max(0.1, treeMetadata.getContourRadiusAtY(Math.min(y, height))) * Math.random();
    const a = Math.random() * Math.PI * 2;
    emberMeta.push({
      x: Math.cos(a) * r,
      y,
      z: Math.sin(a) * r,
      vy: 1.6 + Math.random() * 2.2,
      phase: Math.random() * Math.PI * 2,
    });
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  const emberMat = new THREE.PointsMaterial({
    map: spriteTex,
    color: new THREE.Color('#ff9d2e').multiplyScalar(2.2),
    size: 0.075,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const embers = new THREE.Points(emberGeo, emberMat);
  embers.frustumCulled = false;
  group.add(embers);

  // 3. Flickering Firelights
  const fireLight1 = new THREE.PointLight('#ff5500', 5.5 * fireIntensity, 13, 1.5);
  fireLight1.position.set(0.45, startY + ySpan * 0.45, 0.45);
  const fireLight2 = new THREE.PointLight('#ffaa22', 4.0 * fireIntensity, 11, 1.5);
  fireLight2.position.set(-0.45, startY + ySpan * 0.7, -0.45);
  group.add(fireLight1, fireLight2);

  function update(elapsed, dt) {
    // Extinguish relatively quickly (~0.9s), re-ignite slowly (~3.2s)
    if (fireIntensity < targetFireIntensity) {
      fireIntensity = Math.min(targetFireIntensity, fireIntensity + dt * 0.32);
    } else if (fireIntensity > targetFireIntensity) {
      fireIntensity = Math.max(targetFireIntensity, fireIntensity - dt * 1.15);
    }

    flameGroup.visible = fireIntensity > 0.01;
    for (const mat of flameMaterials) {
      mat.uniforms.uTime.value = elapsed;
      mat.uniforms.uIntensity.value = fireIntensity;
    }

    for (let i = 0; i < smokeCount; i++) {
      const m = smokeMeta[i];
      m.age += dt;
      if (m.age >= m.maxLife) m.age = 0;
      const life = m.age / m.maxLife;
      smokePos[i * 3] = m.x + Math.sin(elapsed * 1.5 + m.phase + life * 3.0) * 0.3 * life;
      smokePos[i * 3 + 1] = m.y + m.vy * m.age;
      smokePos[i * 3 + 2] = m.z + Math.cos(elapsed * 1.3 + m.phase + life * 3.0) * 0.3 * life;
      smokeSize[i] = m.size * (0.65 + life * 1.5);
      // Smoke stays active even when fire is extinguished (slightly thicker steamy smoke)
      smokeAlpha[i] = Math.sin(life * Math.PI) * THREE.MathUtils.lerp(0.38, 0.28, fireIntensity);
    }
    smokeGeo.attributes.position.needsUpdate = true;
    smokeGeo.attributes.aSize.needsUpdate = true;
    smokeGeo.attributes.aAlpha.needsUpdate = true;

    embers.visible = fireIntensity > 0.02;
    emberMat.opacity = 0.9 * fireIntensity;
    for (let i = 0; i < emberCount; i++) {
      const m = emberMeta[i];
      m.y += m.vy * dt;
      if (m.y > height + 1.8) {
        m.y = startY + Math.random() * ySpan * 0.6;
      }
      emberPos[i * 3] = m.x + Math.sin(elapsed * 3.5 + m.phase + m.y) * 0.18;
      emberPos[i * 3 + 1] = m.y;
      emberPos[i * 3 + 2] = m.z + Math.cos(elapsed * 3.1 + m.phase + m.y) * 0.18;
    }
    emberGeo.attributes.position.needsUpdate = true;

    fireLight1.intensity =
      (4.8 + Math.sin(elapsed * 15.0) * 1.4 + Math.cos(elapsed * 24.0) * 0.8) * fireIntensity;
    fireLight2.intensity = (3.4 + Math.cos(elapsed * 18.0) * 1.1) * fireIntensity;
  }

  return {
    group,
    update,
    setExtinguished(ext) {
      targetFireIntensity = ext ? 0.0 : 1.0;
    },
    dispose() {
      spriteTex.dispose();
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    },
  };
}


/**
 * Creates a realistic fireplace fire using the same volumetric FBM flame-tongue
 * shaders and rising embers as the tree fire effect.
 */
export function createFireplaceFire({ detail = 'high', width = 1.05, height = 1.0 } = {}) {
  const group = new THREE.Group();
  group.name = 'FireplaceFire';

  const cfg = FIRE_DETAIL_CONFIG[detail] || FIRE_DETAIL_CONFIG.high;
  const flameMaterials = [];
  const plumeCount = 5;

  for (let i = 0; i < plumeCount; i++) {
    const t = i / (plumeCount - 1) - 0.5;
    const plumeH = height * (0.72 + (1 - Math.abs(t) * 1.4) * 0.28);
    const plumeW = plumeH * 0.62;

    const planeGeo = new THREE.PlaneGeometry(plumeW, plumeH, 4, 8);
    planeGeo.translate(0, plumeH * 0.42, 0);

    const mat = createFlameTongueMaterial(cfg.octaves, i * 17.3 + 5.1, 2.2 + (i % 3) * 0.35);
    flameMaterials.push(mat);

    const anchor = new THREE.Group();
    anchor.position.set(t * width * 0.72, 0, (i % 2 === 0 ? 1 : -1) * 0.05);
    anchor.rotation.y = i * 0.65;

    const p1 = new THREE.Mesh(planeGeo, mat);
    const p2 = new THREE.Mesh(planeGeo, mat);
    p2.rotation.y = Math.PI * 0.5;
    anchor.add(p1, p2);
    group.add(anchor);
  }

  // Rising glowing embers inside the firebox
  const emberCount = 28;
  const emberPos = new Float32Array(emberCount * 3);
  const emberMeta = [];
  for (let i = 0; i < emberCount; i++) {
    const x = (Math.random() - 0.5) * width * 0.75;
    const y = Math.random() * height * 0.9;
    const z = (Math.random() - 0.5) * 0.16;
    emberMeta.push({ x, y, z, vy: 0.55 + Math.random() * 0.65, phase: Math.random() * Math.PI * 2 });
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  const spriteTex = createSoftParticleTexture();
  const emberMat = new THREE.PointsMaterial({
    map: spriteTex,
    color: new THREE.Color('#ffaa33').multiplyScalar(1.5),
    size: 0.065,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const emberPoints = new THREE.Points(emberGeo, emberMat);
  emberPoints.frustumCulled = false;
  group.add(emberPoints);

  return {
    group,
    update(elapsed, dt) {
      for (const m of flameMaterials) {
        m.uniforms.uTime.value = elapsed;
      }
      for (let i = 0; i < emberCount; i++) {
        const e = emberMeta[i];
        e.y += e.vy * dt;
        if (e.y > height * 1.15) {
          e.y = 0.05;
          e.x = (Math.random() - 0.5) * width * 0.75;
        }
        emberPos[i * 3] = e.x + Math.sin(elapsed * 5.0 + e.phase) * 0.04;
        emberPos[i * 3 + 1] = e.y;
        emberPos[i * 3 + 2] = e.z + Math.cos(elapsed * 4.5 + e.phase) * 0.03;
      }
      emberGeo.attributes.position.needsUpdate = true;
    },
    dispose() {
      spriteTex.dispose();
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    },
  };
}
