import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRaccoonModel, createRaccoonFadeMaterial, poseRaccoon, poseRaccoonDefeated } from './raccoonModel.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createRNG, generateChristmasTree } from './treeGenerator.js';
import { generateChristmasLights } from './lightsGenerator.js';
import {
  createTreeTopper,
  generateOrnaments,
  generateGarland,
  createTreeSkirt,
} from './decorationsGenerator.js';
import { createFireplaceFire } from './fireEffect.js';

const RetroTileEngine = globalThis.RetroTileEngine;

// ---------- Point Light Early-Out ----------
// three.js runs the full PBR lighting calculation for every point light on every pixel, even when
// the light is out of range and contributes nothing. Skipping those is visually lossless and makes
// the village (23 point lights) several times cheaper to draw. Must run before any shader compiles.
// Written against three r170: if an upgrade changes this chunk, we warn and use the stock shader.
{
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const patched = chunk.replace(
    /(getPointLightInfo\([^;]*;[\s\S]*?)(RE_Direct\([^;]*;)/,
    '$1if ( directLight.visible ) { $2 }'
  );
  if (patched === chunk) console.warn('Village Hunt: point light early-out not applied (three.js shader changed).');
  THREE.ShaderChunk.lights_fragment_begin = patched;
}

// ---------- Shared Material / Geometry Caches ----------
// Reusing identical materials & box geometries removes thousands of redundant GPU resources
// and lets static building meshes be merged into a handful of draw calls.
const _matCache = new Map();
function sharedMat(params) {
  // Textured materials are unique per-use and not cached
  if (params.map || params.emissiveMap) return new THREE.MeshStandardMaterial(params);
  const key = JSON.stringify(params);
  let m = _matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial(params);
    m.userData.shared = true;
    _matCache.set(key, m);
  }
  return m;
}

const _boxGeoCache = new Map();
function getBoxGeo(w, h, d) {
  const key = `${w.toFixed(4)}|${h.toFixed(4)}|${d.toFixed(4)}`;
  let g = _boxGeoCache.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    g.userData.shared = true;
    _boxGeoCache.set(key, g);
  }
  return g;
}

// ---------- DOM References ----------
const container = document.getElementById('canvas-container');
const locationEl = document.getElementById('vh-location');
const fpsEl = document.getElementById('vh-fps');
const seedEl = document.getElementById('vh-seed');
const buildingsEl = document.getElementById('vh-buildings');
const bgLabelEl = document.getElementById('vh-bg-label');
const orbCountEl = document.getElementById('vh-orb-count');
const orbTotalEl = document.getElementById('vh-orb-total');
const ammoCountEl = document.getElementById('vh-ammo-count');
const gemCountEl = document.getElementById('vh-gem-count');
const powerupsEl = document.getElementById('vh-powerups');
const heartsEl = document.getElementById('vh-hearts');
const stageLabelEl = document.getElementById('vh-stage-label');
const todLabelEl = document.getElementById('vh-tod-label');
const weatherLabelEl = document.getElementById('vh-weather-label');
const stageBannerEl = document.getElementById('vh-stage-banner');
const stageBannerTitleEl = document.getElementById('vh-stage-banner-title');
const damageVignetteEl = document.getElementById('vh-damage-vignette');
const pickupVignetteEl = document.getElementById('vh-pickup-vignette');
function triggerPickupFlash(color) {
  if (!pickupVignetteEl) return;
  pickupVignetteEl.className = 'vh-pickup-vignette';
  void pickupVignetteEl.offsetWidth;
  pickupVignetteEl.classList.add(`flash-${color}`);
}
const gameOverEl = document.getElementById('vh-gameover');
const gameOverStatsEl = document.getElementById('vh-gameover-stats');
const retryBtn = document.getElementById('vh-retry-btn');
const mapBtn = document.getElementById('vh-map-btn');
const mapWrapEl = document.getElementById('vh-map-wrap');
const mapCanvas = document.getElementById('vh-map-canvas');
const mapCtx = mapCanvas ? mapCanvas.getContext('2d') : null;
const orbToastEl = document.getElementById('vh-orb-toast');
const detailSelectEl = document.getElementById('vh-detail-select');
const bgSelectEl = document.getElementById('vh-bg-select');
const lightingSelectEl = document.getElementById('vh-lighting-select');
const stageSelectEl = document.getElementById('vh-stage-select');
const victory20El = document.getElementById('vh-victory20');
const v20ContinueBtn = document.getElementById('vh-v20-continue');
const victory60El = document.getElementById('vh-victory60');
const v60StatsEl = document.getElementById('vh-victory60-stats');
const v60ReplayBtn = document.getElementById('vh-v60-replay');
const cheatsOverlayEl = document.getElementById('vh-cheats-overlay');
const cheatsCloseBtn = document.getElementById('vh-cheats-close');
const cheatsFormEl = document.getElementById('vh-cheats-form');
const cheatsInputEl = document.getElementById('vh-cheats-input');
const cheatsMsgEl = document.getElementById('vh-cheats-msg');
let isCheatsOpen = false;
let isFireHeld = false;
let rapidFireTimer = 0;
const MAX_STAGES = 22; // Unique main stages, all selectable in the dropdown
const STAGE_LOOPS = 3; // The main stages repeat, harder each time
const FINAL_STAGE = MAX_STAGES * STAGE_LOOPS;
// Which main stage (1-22) a stage number repeats, and which loop (0, 1 or 2) it is in
const getBaseStage = (n) => ((n - 1) % MAX_STAGES) + 1;
const getStageLoop = (n) => Math.floor((n - 1) / MAX_STAGES);
if (stageSelectEl) {
  for (let i = 1; i <= MAX_STAGES; i++) {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = `Stage ${String(i).padStart(2, '0')}`;
    stageSelectEl.appendChild(opt);
  }
}
const promptEl = document.getElementById('vh-prompt');
const overlayEl = document.getElementById('vh-overlay');
const enterBtn = document.getElementById('vh-enter-btn');
const newBtn = document.getElementById('vh-new-btn');

// Active while a stage is being prepared behind the loading bar (see "Stage Loading").
let stageLoad = null;

// ---------- Renderer, Scene, Camera ----------
function getMaxPixelRatio() {
  return Math.min(window.devicePixelRatio, 1.5);
}
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(getMaxPixelRatio());
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// The village is static (only doors move), so the shadow map is refreshed on demand
// instead of re-rendering every shadow caster every frame.
renderer.shadowMap.autoUpdate = false;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#091122');
scene.fog = new THREE.FogExp2('#0c1730', 0.011);

const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.08, 200);
camera.rotation.order = 'YXZ';

// Sky lighting (cool moonlit snowy winter night)
const hemiLight = new THREE.HemisphereLight('#9ec5ff', '#2a3446', 0.92);
scene.add(hemiLight);

const moonLight = new THREE.DirectionalLight('#d7e6ff', 0.85);
moonLight.position.set(28, 46, -24);
moonLight.castShadow = true;
moonLight.shadow.mapSize.set(1024, 1024);
moonLight.shadow.camera.near = 10;
moonLight.shadow.camera.far = 130;
moonLight.shadow.camera.left = -52;
moonLight.shadow.camera.right = 52;
moonLight.shadow.camera.top = 52;
moonLight.shadow.camera.bottom = -52;
moonLight.shadow.bias = -0.0005;
scene.add(moonLight);

// Fixed pool of warm PointLights snapped to real physical light fixtures in Advanced mode
// (constant light count -> zero shader recompile stalls!)
const POOL_LIGHT_COUNT = 8;
const warmLightPool = [];
for (let i = 0; i < POOL_LIGHT_COUNT; i++) {
  const pl = new THREE.PointLight('#ffd28a', 0, 16, 1.65);
  scene.add(pl);
  warmLightPool.push(pl);
}
let stageLightFixtures = [];
function registerLightFixture(x, y, z, color = '#ffcf66', intensity = 10.5, distance = 18) {
  stageLightFixtures.push({ x, y, z, color, intensity, distance });
}

// ---------- Efficient Advanced Realtime Lighting System ----------
// Uses a tiny fixed pool of 3 dynamic accent PointLights + cached PMREM RoomEnvironment
// so robots, brass, glass, and gemstones get crisp realtime reflections & colored bounce
// light without per-frame shader recompiles or heavy multi-pass post-processing.
let advancedLightingEnabled = false;
let _advEnvTex = null;
const advOrbLight = new THREE.PointLight('#c084fc', 0, 14, 1.6);
const advFeatureLight = new THREE.PointLight('#fde68a', 0, 18, 1.5);
const advFlashLight = new THREE.PointLight('#60a5fa', 0, 16, 1.4);
scene.add(advOrbLight, advFeatureLight, advFlashLight);

function applyLightingMode(enabled) {
  advancedLightingEnabled = Boolean(enabled);
  if (advancedLightingEnabled) {
    if (!_advEnvTex) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      _advEnvTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    }
    scene.environment = _advEnvTex;
    renderer.toneMappingExposure = 1.24;
    renderer.shadowMap.autoUpdate = true;
    moonLight.shadow.mapSize.set(2048, 2048);
    if (moonLight.shadow.map) {
      moonLight.shadow.map.dispose();
      moonLight.shadow.map = null;
    }
  } else {
    scene.environment = null;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.autoUpdate = false;
    moonLight.shadow.mapSize.set(1024, 1024);
    if (moonLight.shadow.map) {
      moonLight.shadow.map.dispose();
      moonLight.shadow.map = null;
    }
    advOrbLight.intensity = 0;
    advFeatureLight.intensity = 0;
    advFlashLight.intensity = 0;
  }
  applyAtmosphere(currentTod, currentWeather);
  renderer.shadowMap.needsUpdate = true;
  beginStageLoad();
}

// ---------- Sky Stars & Moon (static across regenerations, toggled by time of day) ----------
const skyGroup = new THREE.Group();
scene.add(skyGroup);
(function buildSky() {
  const starCount = 700;
  const pos = new Float32Array(starCount * 3);
  const rng = createRNG(9001);
  for (let i = 0; i < starCount; i++) {
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(0.18 + rng() * 0.82);
    const r = 135;
    pos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
    pos[i * 3 + 1] = Math.cos(phi) * r;
    pos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const starMat = new THREE.PointsMaterial({
    color: '#e2ecff',
    size: 0.9,
    sizeAttenuation: false,
    fog: false,
  });
  skyGroup.add(new THREE.Points(starGeo, starMat));

  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(3.8, 20, 14),
    new THREE.MeshBasicMaterial({ color: '#eef4ff', fog: false })
  );
  moon.position.set(55, 62, -92);
  skyGroup.add(moon);
})();

// ---------- Falling Snow & Rain Particles ----------
const SNOW_COUNT = 900;
const snowPos = new Float32Array(SNOW_COUNT * 3);
const snowSpeeds = new Float32Array(SNOW_COUNT);
{
  const rng = createRNG(2026);
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowPos[i * 3] = (rng() - 0.5) * 90;
    snowPos[i * 3 + 1] = rng() * 20;
    snowPos[i * 3 + 2] = (rng() - 0.5) * 90;
    snowSpeeds[i] = 0.65 + rng() * 1.15;
  }
}
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snowMat = new THREE.PointsMaterial({
  color: '#f1f5f9',
  size: 0.14,
  transparent: true,
  opacity: 0.85,
  depthWrite: false,
});
const snowPoints = new THREE.Points(snowGeo, snowMat);
scene.add(snowPoints);

const RAIN_COUNT = 1100;
const rainPos = new Float32Array(RAIN_COUNT * 6);
const rainSpeeds = new Float32Array(RAIN_COUNT);
{
  const rng = createRNG(4049);
  for (let i = 0; i < RAIN_COUNT; i++) {
    const rx = (rng() - 0.5) * 86;
    const ry = rng() * 22;
    const rz = (rng() - 0.5) * 86;
    rainPos[i * 6] = rx;
    rainPos[i * 6 + 1] = ry;
    rainPos[i * 6 + 2] = rz;
    rainPos[i * 6 + 3] = rx;
    rainPos[i * 6 + 4] = ry - 0.55;
    rainPos[i * 6 + 5] = rz;
    rainSpeeds[i] = 14 + rng() * 6;
  }
}
const rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rainMat = new THREE.LineBasicMaterial({
  color: '#93c5fd',
  transparent: true,
  opacity: 0.5,
  depthWrite: false,
});
const rainLines = new THREE.LineSegments(rainGeo, rainMat);
rainLines.visible = false;
scene.add(rainLines);

// Snow and rain fall straight down, so each particle only needs to know the height of whatever is
// below it (roof, treetop, deck or ground). Those heights come from one top-down render of the
// finished stage, and particles restart at the sky when they land instead of falling indoors.
const SNOW_TOP = 20;
const RAIN_TOP = 22;
const RAIN_LEN = 0.55;
const snowFloor = new Float32Array(SNOW_COUNT);
const rainFloor = new Float32Array(RAIN_COUNT);
const SHELTER_RES = 512;
const SHELTER_HALF = 46; // covers the +/-45 particle area
const _shelterMat = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  vertexShader: `
    varying float vHeight;
    void main() {
      vec4 p = vec4(position, 1.0);
      #ifdef USE_INSTANCING
        p = instanceMatrix * p;
      #endif
      p = modelMatrix * p;
      vHeight = p.y;
      gl_Position = projectionMatrix * viewMatrix * p;
    }
  `,
  // Whole meters in red, fraction in green
  fragmentShader: `
    varying float vHeight;
    void main() {
      float h = clamp(vHeight, 0.0, 200.0);
      gl_FragColor = vec4(floor(h) / 255.0, fract(h), 0.0, 1.0);
    }
  `,
});

// Flakes falling right outside a window look like they are in the room, so in the village any
// particle that would drop close to a wall is moved to an open spot instead.
const WALL_CLEARANCE = 1.6;
function isBesideBuilding(x, z) {
  return buildings.some((b) => {
    const { lx, lz } = worldToLocal(b, x, z);
    const outside = Math.max(Math.abs(lx) - b.halfW, Math.abs(lz) - b.halfD);
    return outside > -0.4 && outside < WALL_CLEARANCE;
  });
}
function clearParticlesFromWalls(arr, count, stride, span) {
  for (let i = 0; i < count; i++) {
    const o = i * stride;
    for (let tries = 0; tries < 30 && isBesideBuilding(arr[o], arr[o + 2]); tries++) {
      arr[o] = (Math.random() - 0.5) * span;
      arr[o + 2] = (Math.random() - 0.5) * span;
    }
    if (stride === 6) {
      arr[o + 3] = arr[o];
      arr[o + 5] = arr[o + 2];
    }
  }
}

function updateWeatherShelter() {
  if (!snowPoints.visible && !rainLines.visible) return;
  clearParticlesFromWalls(snowPos, SNOW_COUNT, 3, 90);
  clearParticlesFromWalls(rainPos, RAIN_COUNT, 6, 86);
  // Only scenery gives shelter, not things that move or get collected
  const hidden = [];
  const hide = (o) => {
    if (o.visible) {
      o.visible = false;
      hidden.push(o);
    }
  };
  [skyGroup, _warmupGroup].forEach(hide);
  enemies.forEach((e) => hide(e.group));
  orbs.forEach((o) => hide(o.group));
  giftBoxes.forEach((g) => hide(g.group));
  snowballPickups.forEach((p) => hide(p.mesh));
  scene.traverse((o) => {
    if (o.isPoints || o.isLine || o.isSprite) hide(o);
  });

  const cam = new THREE.OrthographicCamera(-SHELTER_HALF, SHELTER_HALF, SHELTER_HALF, -SHELTER_HALF, 0.1, 220);
  cam.position.set(0, 210, 0);
  cam.up.set(0, 0, -1);
  cam.lookAt(0, 0, 0);
  const target = new THREE.WebGLRenderTarget(SHELTER_RES, SHELTER_RES, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  const background = scene.background;
  scene.background = null;
  scene.overrideMaterial = _shelterMat;
  renderer.setRenderTarget(target);
  renderer.render(scene, cam);
  const px = new Uint8Array(SHELTER_RES * SHELTER_RES * 4);
  renderer.readRenderTargetPixels(target, 0, 0, SHELTER_RES, SHELTER_RES, px);
  renderer.setRenderTarget(null);
  scene.overrideMaterial = null;
  scene.background = background;
  target.dispose();
  for (const o of hidden) o.visible = true;

  const heightAt = (x, z) => {
    const col = Math.floor(((x + SHELTER_HALF) / (2 * SHELTER_HALF)) * SHELTER_RES);
    const row = Math.floor(((SHELTER_HALF - z) / (2 * SHELTER_HALF)) * SHELTER_RES);
    const i = (row * SHELTER_RES + col) * 4;
    return px[i] + px[i + 1] / 255;
  };
  // Spread the particles over the open air above their landing spot
  for (let i = 0; i < SNOW_COUNT; i++) {
    const h = heightAt(snowPos[i * 3], snowPos[i * 3 + 2]);
    snowFloor[i] = h;
    snowPos[i * 3 + 1] = h + Math.random() * Math.max(0, SNOW_TOP - h);
  }
  for (let i = 0; i < RAIN_COUNT; i++) {
    const h = heightAt(rainPos[i * 6], rainPos[i * 6 + 2]) + RAIN_LEN;
    rainFloor[i] = h;
    const y = h + Math.random() * Math.max(0, RAIN_TOP - h);
    rainPos[i * 6 + 1] = y;
    rainPos[i * 6 + 4] = y - RAIN_LEN;
  }
  snowGeo.attributes.position.needsUpdate = true;
  rainGeo.attributes.position.needsUpdate = true;
}

// ---------- Time of Day & Weather Presets ----------
const TOD_OPTIONS = ['day', 'dusk', 'night'];
const TOD_CONFIG = {
  day: {
    label: 'Day',
    sky: '#7aa7d9',
    fog: '#9cc0e6',
    hemiSky: '#e8f3ff',
    hemiGround: '#5d6b7d',
    hemiInt: 1.25,
    dirColor: '#fff5e0',
    dirInt: 1.15,
    stars: false,
  },
  dusk: {
    label: 'Dusk',
    sky: '#3a2d54',
    fog: '#593d5a',
    hemiSky: '#f4a261',
    hemiGround: '#2b2438',
    hemiInt: 0.92,
    dirColor: '#ffbe86',
    dirInt: 0.95,
    stars: true,
  },
  night: {
    label: 'Night',
    sky: '#091122',
    fog: '#0c1730',
    hemiSky: '#9ec5ff',
    hemiGround: '#2a3446',
    hemiInt: 0.92,
    dirColor: '#d7e6ff',
    dirInt: 0.85,
    stars: true,
  },
};

const WEATHER_OPTIONS = ['clear', 'snowing', 'raining', 'foggy'];
const WEATHER_LABELS = {
  clear: 'Clear',
  snowing: 'Snowing',
  raining: 'Raining',
  foggy: 'Foggy',
};

function applyAtmosphere(todKey, weatherKey) {
  const t = TOD_CONFIG[todKey] || TOD_CONFIG.night;
  scene.background.set(t.sky);
  scene.fog.color.set(t.fog);
  hemiLight.color.set(t.hemiSky);
  hemiLight.groundColor.set(t.hemiGround);
  if (advancedLightingEnabled) {
    // Lower flat ambient wash so real light fixtures & lamps carve rich contrast and shadows!
    hemiLight.intensity = todKey === 'day' ? 0.58 : todKey === 'dusk' ? 0.28 : 0.18;
    moonLight.color.set(t.dirColor);
    moonLight.intensity = todKey === 'day' ? 1.15 : todKey === 'dusk' ? 0.55 : 0.34;
    if (scene.environment) {
      scene.environmentIntensity = todKey === 'day' ? 0.28 : 0.16;
    }
  } else {
    hemiLight.intensity = t.hemiInt;
    moonLight.color.set(t.dirColor);
    moonLight.intensity = t.dirInt;
  }
  skyGroup.visible = t.stars && weatherKey !== 'foggy';

  snowPoints.visible = weatherKey === 'snowing';
  rainLines.visible = weatherKey === 'raining';
  scene.fog.density = weatherKey === 'foggy' ? 0.038 : weatherKey === 'raining' ? 0.017 : 0.011;

  if (todLabelEl) todLabelEl.textContent = t.label;
  if (weatherLabelEl) weatherLabelEl.textContent = WEATHER_LABELS[weatherKey] || weatherKey;
}

// ---------- Helper Textures ----------
function createSignTexture(title, bg = '#2b1b12', fg = '#fde68a', border = '#d4af37') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = border;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, c.width - 16, c.height - 16);
  ctx.fillStyle = fg;
  ctx.font = 'bold 42px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAwningTexture(c1, c2) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  for (let x = 0; x < 256; x += 32) {
    ctx.fillStyle = (x / 32) % 2 === 0 ? c1 : c2;
    ctx.fillRect(x, 0, 32, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

function createPaintingTexture(codeString) {
  const c = document.createElement('canvas');
  if (RetroTileEngine && RetroTileEngine.renderTileFromCode) {
    RetroTileEngine.renderTileFromCode(c, codeString);
  } else {
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1e3a5f';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(32, 24, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function disposeGroup(group) {
  if (!group) return;
  scene.remove(group);
  group.traverse((o) => {
    if (o.isSkinnedMesh) o.skeleton.dispose();
    if (o.geometry && !(o.geometry.userData && o.geometry.userData.shared)) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m.userData && m.userData.shared) continue;
        if (m.map && (!m.map.userData || !m.map.userData.shared)) m.map.dispose();
        m.dispose();
      }
    }
  });
}

// ---------- Randomized Tree Settings (reusing project generators, NO fire / village / train) ----------
const TREE_SPECIES = ['fraser-fir', 'blue-spruce', 'douglas-fir', 'scots-pine'];
const TREE_COLORS = ['forest', 'silver-blue', 'emerald', 'frosted', 'flocked', 'midnight', 'multi-branch', 'multi-needle'];
const MULTI_PALETTES = [
  ['#1d4ed8', '#38bdf8', '#e0f2fe'],
  ['#be123c', '#f43f5e', '#fde68a'],
  ['#7e22ce', '#c084fc', '#f9a8d4'],
  ['#047857', '#10b981', '#a7f3d0'],
  ['#b45309', '#f59e0b', '#fef3c7'],
];
const TOPPERS = ['star', 'finial', 'snowflake', 'disco', 'bow', 'none'];
const GARLANDS = ['none', 'gold-tinsel', 'silver-tinsel', 'red-gold-beads', 'pearls', 'popcorn-cranberry'];
const SKIRTS = ['red-velvet', 'white-fur', 'tartan', 'burlap', 'none'];
const LIGHT_TYPES = ['mini', 'c9'];
const LIGHT_PALETTES = ['warm-white', 'multicolor', 'ice-blue', 'red-green', 'candy-cane'];
const LIGHT_EFFECTS = ['steady', 'twinkle', 'sparkle', 'chase'];

function buildRandomizedLivingRoomTree(rng, treeDetail = 'low') {
  const treeHolder = new THREE.Group();

  const species = TREE_SPECIES[Math.floor(rng() * TREE_SPECIES.length)];
  const colorPreset = TREE_COLORS[Math.floor(rng() * TREE_COLORS.length)];
  const multiColors = MULTI_PALETTES[Math.floor(rng() * MULTI_PALETTES.length)];
  const treeSeed = Math.floor(rng() * 1000000);

  const treeObj = generateChristmasTree({
    species,
    colorPreset,
    multiColors,
    flocked: colorPreset === 'flocked',
    detail: treeDetail,
    seed: treeSeed,
    castShadow: false,
  });
  treeHolder.add(treeObj.group);

  // Stand
  const stand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.28, 0.22, 10),
    sharedMat({ color: '#451a03', roughness: 0.7 })
  );
  stand.position.y = 0.11;
  treeHolder.add(stand);

  // Skirt (random style, no village or train set around tree!)
  const skirtStyle = SKIRTS[Math.floor(rng() * SKIRTS.length)];
  const skirt = createTreeSkirt(skirtStyle);
  if (skirt) treeHolder.add(skirt);

  // Topper (random, never fire)
  const topperType = TOPPERS[Math.floor(rng() * TOPPERS.length)];
  const topper = createTreeTopper(topperType, treeObj.metadata.leaderTop, treeObj.metadata);
  if (topper) {
    if (topper.userData.setGlowIntensity) topper.userData.setGlowIntensity(0.85);
    treeHolder.add(topper);
  }

  // Ornaments (randomly mixed)
  const orn = generateOrnaments({
    treeMetadata: treeObj.metadata,
    glassBalls: rng() < 0.85,
    teardrops: rng() < 0.5,
    candyCanes: rng() < 0.45,
    ribbons: rng() < 0.45,
    snowflakes: rng() < 0.45,
    letters: rng() < 0.3,
    cosmicOrbs: rng() < 0.3,
    portraits: rng() < 0.25,
    seed: treeSeed + 17,
    detail: treeDetail,
    castShadow: false,
  });
  treeHolder.add(orn);

  // Garland
  const garlandStyle = GARLANDS[Math.floor(rng() * GARLANDS.length)];
  const garland = generateGarland({
    treeMetadata: treeObj.metadata,
    style: garlandStyle,
    detail: treeDetail,
  });
  treeHolder.add(garland);

  // Lights
  const lights = generateChristmasLights({
    treeMetadata: treeObj.metadata,
    lightType: LIGHT_TYPES[Math.floor(rng() * LIGHT_TYPES.length)],
    palette: LIGHT_PALETTES[Math.floor(rng() * LIGHT_PALETTES.length)],
    density: 70 + Math.floor(rng() * 55),
    seed: treeSeed + 51,
    detail: treeDetail,
    advancedLighting: advancedLightingEnabled,
  });
  treeHolder.add(lights.group);

  const effect = LIGHT_EFFECTS[Math.floor(rng() * LIGHT_EFFECTS.length)];

  // Scale down and hard-clamp height (including topper) so trees always clear 3.19m ceilings / 2F slabs
  const baseScale = 0.39 + rng() * 0.04;
  treeHolder.scale.setScalar(baseScale);
  treeHolder.updateMatrixWorld(true);
  const treeBox = new THREE.Box3().setFromObject(treeHolder);
  const maxTreeHeight = 2.75;
  if (treeBox.max.y > maxTreeHeight && treeBox.max.y > 0.1) {
    treeHolder.scale.multiplyScalar(maxTreeHeight / treeBox.max.y);
  }

  // Strip every PointLight the tree generators add (accent / topper lights). The village uses a
  // fixed pooled light set, so the scene's light count never changes and shaders never recompile.
  const strayLights = [];
  treeHolder.traverse((o) => {
    if (o.isLight) strayLights.push(o);
  });
  for (const l of strayLights) {
    if (l.parent) l.parent.remove(l);
  }

  return {
    group: treeHolder,
    update(elapsed, dt) {
      if (lights && lights.update) lights.update(elapsed, effect, 0.9);
      if (topper && topper.userData && topper.userData.update) topper.userData.update(elapsed, dt);
      if (orn && orn.userData && orn.userData.update) orn.userData.update(elapsed, dt);
    },
  };
}

// ---------- Floating Cosmic Orbs (matching cosmic orb ornament aesthetic, scaled up) ----------
const COSMIC_ORB_PALETTE = ['#38bdf8', '#a855f7', '#ec4899', '#22d3ee', '#facc15', '#34d399', '#fb7185', '#818cf8'];
const _orbSphereGeo = new THREE.SphereGeometry(0.28, 20, 14);
const _orbCapGeo = new THREE.CylinderGeometry(0.055, 0.062, 0.075, 8);
_orbCapGeo.translate(0, 0.295, 0);
_orbSphereGeo.userData.shared = true;
_orbCapGeo.userData.shared = true;
const _orbCapMat = sharedMat({ color: '#eab308', roughness: 0.28, metalness: 0.85 });

let _orbParticleTex = null;
function getOrbParticleTex() {
  if (_orbParticleTex) return _orbParticleTex;
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  _orbParticleTex = tex;
  return tex;
}

function createFloatingCosmicOrb(worldX, baseY, worldZ, rng) {
  const orbGroup = new THREE.Group();
  orbGroup.position.set(worldX, baseY, worldZ);

  const i1 = Math.floor(rng() * COSMIC_ORB_PALETTE.length);
  let i2 = Math.floor(rng() * COSMIC_ORB_PALETTE.length);
  if (i2 === i1) i2 = (i1 + 1) % COSMIC_ORB_PALETTE.length;
  const c1 = new THREE.Color(COSMIC_ORB_PALETTE[i1]);
  const c2 = new THREE.Color(COSMIC_ORB_PALETTE[i2]);

  const glassMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor1: { value: c1 },
      uColor2: { value: c2 },
      uPulse: { value: 0.5 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor1;
      uniform vec3 uColor2;
      uniform float uPulse;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float ndotv = abs(dot(normalize(vNormal), normalize(vViewDir)));
        float fresnel = pow(1.0 - ndotv, 2.2);
        vec3 reflectCol = mix(uColor1, uColor2, 0.5 + 0.5 * vNormal.y);
        vec3 spec = vec3(0.92, 0.97, 1.0) * pow(1.0 - ndotv, 4.5) * 0.65;
        vec3 col = reflectCol * fresnel * (0.55 + uPulse * 0.65) + spec;
        float alpha = clamp(0.18 + fresnel * 0.65, 0.18, 0.85);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
  });

  const sphere = new THREE.Mesh(_orbSphereGeo, glassMat);
  const cap = new THREE.Mesh(_orbCapGeo, _orbCapMat);
  orbGroup.add(sphere, cap);

  const pCount = 24;
  const pPos = new Float32Array(pCount * 3);
  const pCol = new Float32Array(pCount * 3);
  const pMeta = [];
  for (let p = 0; p < pCount; p++) {
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(2 * rng() - 1);
    const rad = 0.28 * 0.72 * Math.cbrt(rng());
    const col = p % 2 === 0 ? c1 : c2;
    pCol[p * 3] = col.r * 2.0;
    pCol[p * 3 + 1] = col.g * 2.0;
    pCol[p * 3 + 2] = col.b * 2.0;
    pMeta.push({ rad, theta, phi, orbitSpeed: (rng() - 0.5) * 2.0, pulseSpeed: 2.0 + rng() * 2.4, phase: rng() * Math.PI * 2 });
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const pMat = new THREE.PointsMaterial({
    map: getOrbParticleTex(),
    size: 0.14,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const pts = new THREE.Points(pGeo, pMat);
  orbGroup.add(pts);

  const bobPhase = rng() * Math.PI * 2;
  villageGroup.add(orbGroup);

  const orb = {
    group: orbGroup,
    worldX,
    baseY,
    worldZ,
    bobPhase,
    collected: false,
    update(elapsed) {
      if (this.collected) return;
      this.group.position.y = this.baseY + Math.sin(elapsed * 2.2 + this.bobPhase) * 0.12;
      this.group.rotation.y = elapsed * 0.55 + this.bobPhase;
      for (let p = 0; p < pCount; p++) {
        const m = pMeta[p];
        const a = m.theta + elapsed * m.orbitSpeed;
        const r = m.rad * (0.85 + 0.15 * Math.sin(elapsed * m.pulseSpeed + m.phase));
        pPos[p * 3] = r * Math.sin(m.phi) * Math.cos(a);
        pPos[p * 3 + 1] = r * Math.cos(m.phi);
        pPos[p * 3 + 2] = r * Math.sin(m.phi) * Math.sin(a);
      }
      pGeo.attributes.position.needsUpdate = true;
      glassMat.uniforms.uPulse.value = 0.4 + 0.6 * (Math.sin(elapsed * 2.6 + this.bobPhase) * 0.5 + 0.5);
    },
  };
  return orb;
}

let orbAudioCtx = null;
function playOrbCollectChime(allFound) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!orbAudioCtx) orbAudioCtx = new AudioCtx();
    if (orbAudioCtx.state === 'suspended') orbAudioCtx.resume();
    const now = orbAudioCtx.currentTime;
    const notes = allFound ? [523.25, 659.25, 783.99, 1046.5] : [659.25, 987.77];
    notes.forEach((freq, idx) => {
      const osc = orbAudioCtx.createOscillator();
      const gain = orbAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.08);
      gain.gain.linearRampToValueAtTime(0.18, now + idx * 0.08 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 0.55);
      osc.connect(gain);
      gain.connect(orbAudioCtx.destination);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.58);
    });
  } catch {
    // Ignore audio errors
  }
}

let orbToastTimer = null;
function showOrbToast(text) {
  if (!orbToastEl) return;
  orbToastEl.textContent = text;
  orbToastEl.classList.add('visible');
  clearTimeout(orbToastTimer);
  orbToastTimer = setTimeout(() => orbToastEl.classList.remove('visible'), 2600);
}

// ---------- Perimeter 3D Background Options ----------
const BG_OPTIONS = ['mountains', 'pine-forest', 'redwood-forest', 'birch-forest', 'ocean-island'];
const BG_LABELS = {
  mountains: 'Snowy Mountains',
  'pine-forest': 'Pine Forest',
  'redwood-forest': 'Redwood Forest',
  'birch-forest': 'Birch Forest',
  'ocean-island': 'Ocean Island',
};

function buildPerimeterBackground(bgType, rng) {
  const bgGroup = new THREE.Group();
  let oceanMesh = null;
  let oceanBaseY = null;

  if (bgType === 'ocean-island') {
    const islandGeo = new THREE.CylinderGeometry(58, 63, 1.4, 48);
    const islandMat = sharedMat({ color: '#dce6f2', roughness: 0.92 });
    const island = new THREE.Mesh(islandGeo, islandMat);
    island.position.y = -0.695;
    island.receiveShadow = true;
    bgGroup.add(island);

    const shoreGeo = new THREE.CylinderGeometry(61.5, 67, 1.2, 48);
    const shoreMat = sharedMat({ color: '#5c6675', roughness: 0.95 });
    const shore = new THREE.Mesh(shoreGeo, shoreMat);
    shore.position.y = -1.05;
    bgGroup.add(shore);

    const oceanGeo = new THREE.PlaneGeometry(360, 360, 32, 32);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = sharedMat({
      color: '#0e3c68',
      emissive: '#071f38',
      emissiveIntensity: 0.35,
      roughness: 0.18,
      metalness: 0.65,
    });
    oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    oceanMesh.position.y = -0.45;
    oceanBaseY = new Float32Array(oceanGeo.attributes.position.array.length / 3);
    bgGroup.add(oceanMesh);

    return {
      group: bgGroup,
      update(elapsed) {
        const pos = oceanMesh.geometry.attributes.position;
        const arr = pos.array;
        for (let i = 0; i < oceanBaseY.length; i++) {
          const x = arr[i * 3];
          const z = arr[i * 3 + 2];
          arr[i * 3 + 1] = Math.sin(x * 0.06 + elapsed * 1.4) * 0.22 + Math.cos(z * 0.05 + elapsed * 1.1) * 0.18;
        }
        pos.needsUpdate = true;
      },
    };
  }

  const snowGround = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 240),
    sharedMat({ color: '#dce6f2', roughness: 0.92 })
  );
  snowGround.rotation.x = -Math.PI / 2;
  snowGround.receiveShadow = true;
  bgGroup.add(snowGround);

  const dummy = new THREE.Object3D();

  if (bgType === 'mountains') {
    const peakCount = 34;
    const baseGeo = new THREE.ConeGeometry(18, 38, 6);
    const capGeo = new THREE.ConeGeometry(8.2, 16, 6);
    const rockMat = sharedMat({ color: '#3b4a61', roughness: 0.92, flatShading: true });
    const snowMat = sharedMat({ color: '#e8f0fa', roughness: 0.85, flatShading: true });
    const rocks = new THREE.InstancedMesh(baseGeo, rockMat, peakCount);
    const caps = new THREE.InstancedMesh(capGeo, snowMat, peakCount);
    for (let i = 0; i < peakCount; i++) {
      const ang = (i / peakCount) * Math.PI * 2 + (rng() - 0.5) * 0.14;
      const dist = 76 + rng() * 26;
      const sx = 0.8 + rng() * 0.9;
      const sy = 0.75 + rng() * 0.95;
      dummy.position.set(Math.cos(ang) * dist, 16.5 * sy, Math.sin(ang) * dist);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(sx, sy, sx);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);

      dummy.position.y = 26.8 * sy;
      dummy.scale.set(sx, sy, sx);
      dummy.updateMatrix();
      caps.setMatrixAt(i, dummy.matrix);
    }
    rocks.instanceMatrix.needsUpdate = true;
    caps.instanceMatrix.needsUpdate = true;
    bgGroup.add(rocks, caps);
  } else {
    const treeCount = bgType === 'redwood-forest' ? 130 : 210;
    const isRedwood = bgType === 'redwood-forest';
    const isBirch = bgType === 'birch-forest';

    const trunkGeo = isRedwood
      ? new THREE.CylinderGeometry(0.65, 1.05, 18, 7)
      : isBirch
        ? new THREE.CylinderGeometry(0.18, 0.25, 9, 7)
        : new THREE.CylinderGeometry(0.24, 0.36, 3.2, 7);
    const trunkMat = sharedMat({
      color: isRedwood ? '#6b2f1f' : isBirch ? '#e2e8f0' : '#452c1e',
      roughness: isBirch ? 0.72 : 0.92,
    });
    const canopyGeo1 = isRedwood
      ? new THREE.ConeGeometry(3.8, 9.5, 7)
      : isBirch
        ? new THREE.IcosahedronGeometry(2.1, 1)
        : new THREE.ConeGeometry(2.4, 5.2, 7);
    const canopyGeo2 = isRedwood
      ? new THREE.ConeGeometry(2.7, 7.2, 7)
      : isBirch
        ? new THREE.IcosahedronGeometry(1.4, 1)
        : new THREE.ConeGeometry(1.65, 3.8, 7);
    const canopyMat1 = sharedMat({
      color: isRedwood ? '#133a27' : isBirch ? '#c7d5e5' : '#1b4332',
      roughness: 0.88,
      flatShading: true,
    });
    const canopyMat2 = sharedMat({
      color: isBirch ? '#eef4fb' : '#dce8f5',
      roughness: 0.86,
      flatShading: true,
    });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const c1 = new THREE.InstancedMesh(canopyGeo1, canopyMat1, treeCount);
    const c2 = new THREE.InstancedMesh(canopyGeo2, canopyMat2, treeCount);

    for (let i = 0; i < treeCount; i++) {
      const ang = (i / treeCount) * Math.PI * 2 + (rng() - 0.5) * 0.2;
      const dist = 58 + rng() * 42;
      const sc = 0.8 + rng() * 0.65;
      const tx = Math.cos(ang) * dist;
      const tz = Math.sin(ang) * dist;

      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.setScalar(sc);
      dummy.position.set(tx, (isRedwood ? 9.0 : isBirch ? 4.5 : 1.6) * sc, tz);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tx, (isRedwood ? 18.0 : isBirch ? 9.4 : 4.4) * sc, tz);
      dummy.updateMatrix();
      c1.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tx, (isRedwood ? 22.8 : isBirch ? 11.2 : 6.8) * sc, tz);
      dummy.updateMatrix();
      c2.setMatrixAt(i, dummy.matrix);
    }
    trunks.instanceMatrix.needsUpdate = true;
    c1.instanceMatrix.needsUpdate = true;
    c2.instanceMatrix.needsUpdate = true;
    bgGroup.add(trunks, c1, c2);
  }

  return { group: bgGroup, update() {} };
}

// ---------- State ----------
let currentSeed = Math.floor(Math.random() * 900000) + 100000;
let selectedDetail = 'low';
let selectedBgChoice = 'random';
let activeBgType = 'mountains';
let bgUpdater = null;
let villageGroup = null;
let buildings = [];
let doors = [];
let treeUpdaters = [];
let pendingTrees = [];
let orbs = [];
let orbsFound = 0;
let playerPos = new THREE.Vector3(0, 1.65, 10.5);
let yaw = 0;
let pitch = 0;
let bobPhase = 0;

const keys = {};
let isLocked = false;
let isDragging = false;
let lastMouseX = 0;
let lastMouseY = 0;
let nearbyDoor = null;

// ---------- Building Construction Helpers ----------
function makeBox(w, h, d, mat, x, y, z, cast = false, receive = true) {
  const m = new THREE.Mesh(getBoxGeo(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

// Merge all static meshes of a building into one mesh per (material, shadow flags) bucket.
// Hundreds of tiny draw calls per building collapse to a few dozen.
const _bakeMat = new THREE.Matrix4();
// `cellSize` > 0 splits the result into a world grid so big stages keep frustum culling.
// `opaqueOnly` leaves transparent meshes alone, since merging them would break depth sorting.
function bakeStaticMeshes(root, skipRoots = [], { cellSize = 0, opaqueOnly = false } = {}) {
  const skipSet = new Set(skipRoots);
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();

  const isSkipped = (o) => {
    for (let p = o; p && p !== root; p = p.parent) {
      if (skipSet.has(p)) return true;
    }
    return false;
  };

  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || !o.geometry || Array.isArray(o.material)) return;
    if (isSkipped(o) || o.customDepthMaterial) return;
    if (opaqueOnly && (o.material.transparent || o.children.length > 0)) return;
    const geo = o.geometry;
    const attrs = geo.attributes;
    if (!attrs.position || !attrs.normal || !attrs.uv) return;

    let cell = '';
    if (cellSize > 0) {
      const e = o.matrixWorld.elements;
      cell = `|${Math.floor(e[12] / cellSize)}|${Math.floor(e[14] / cellSize)}`;
    }
    const key = `${o.material.uuid}|${o.castShadow ? 1 : 0}|${o.receiveShadow ? 1 : 0}|${geo.index ? 'i' : 'n'}${cell}`;
    let b = buckets.get(key);
    if (!b) {
      b = { material: o.material, cast: o.castShadow, receive: o.receiveShadow, geos: [], meshes: [] };
      buckets.set(key, b);
    }
    const g = geo.clone();
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    g.clearGroups();
    _bakeMat.multiplyMatrices(inv, o.matrixWorld);
    g.applyMatrix4(_bakeMat);
    if (cellSize > 0) {
      // Snap to a 0.06mm grid: rounding errors would otherwise make surfaces that are meant to be
      // flush with each other z-fight once their transforms are baked in.
      const pos = g.attributes.position.array;
      for (let i = 0; i < pos.length; i++) pos[i] = Math.round(pos[i] * 16384) / 16384;
    }
    b.geos.push(g);
    b.meshes.push(o);
  });

  for (const b of buckets.values()) {
    if (cellSize > 0 && b.meshes.length < 2) {
      b.geos[0].dispose();
      continue;
    }
    const merged = b.geos.length > 0 ? mergeGeometries(b.geos, false) : null;
    for (const g of b.geos) g.dispose();
    if (!merged) continue;
    for (const o of b.meshes) {
      if (o.parent) o.parent.remove(o);
      if (!o.geometry.userData || !o.geometry.userData.shared) o.geometry.dispose();
    }
    const mesh = new THREE.Mesh(merged, b.material);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    root.add(mesh);
  }
}

// Merge the scenery of a custom (non-village) stage, leaving out everything that moves,
// opens, gets picked up or is removed. New animated props must be added to the skip list
// (or to their updater's `dynamicRoots`).
function bakeCustomStage() {
  const dynamic = [
    ...orbs.map((o) => o.group),
    ...enemies.map((e) => e.group),
    ...snowballPickups.map((p) => p.mesh),
    ...giftBoxes.map((g) => g.group),
    ...doors.map((d) => d.pivot),
    ...factoryConveyors.flatMap((c) => c.items.map((it) => it.mesh)),
    ...((campfireUpdater && campfireUpdater.dynamicRoots) || []),
    ...((aquariumUpdater && aquariumUpdater.dynamicRoots) || []),
  ];
  bakeStaticMeshes(villageGroup, dynamic, { cellSize: 24, opaqueOnly: true });
}

// Trees are queued here and generated a few at a time while the loading bar is up.
function queueTree(parent, px, py, pz, treeRng, detail, scaleMult, range) {
  const isRoot = parent === villageGroup;
  pendingTrees.push({
    parent,
    px,
    py,
    pz,
    treeRng,
    detail,
    scaleMult,
    range2: range * range,
    wx: isRoot ? px : parent.position.x,
    wz: isRoot ? pz : parent.position.z,
  });
}

function processTreeQueue() {
  if (pendingTrees.length === 0) return;
  let bi = 0;
  let bd = Infinity;
  for (let i = 0; i < pendingTrees.length; i++) {
    const q = pendingTrees[i];
    const d2 = (playerPos.x - q.wx) ** 2 + (playerPos.z - q.wz) ** 2;
    if (d2 < bd) {
      bd = d2;
      bi = i;
    }
  }
  const q = pendingTrees.splice(bi, 1)[0];
  const tree = buildRandomizedLivingRoomTree(q.treeRng, q.detail);
  tree.group.position.set(q.px, q.py, q.pz);
  if (q.scaleMult !== 1) tree.group.scale.multiplyScalar(q.scaleMult);
  q.parent.add(tree.group);
  treeUpdaters.push({ tree, group: tree.group, wx: q.wx, wz: q.wz, range2: q.range2 });
}

function addLocalWall(parent, colliders, w, h, d, mat, x, y, z, cast = true, floor = 'both') {
  const mesh = makeBox(w, h, d, mat, x, y, z, cast, true);
  parent.add(mesh);
  colliders.push({
    minX: x - w / 2,
    maxX: x + w / 2,
    minZ: z - d / 2,
    maxZ: z + d / 2,
    enabled: true,
    floor,
  });
  return mesh;
}

function addWreath(parent, x, y, z, rotY = 0) {
  const wg = new THREE.Group();
  wg.position.set(x, y, z);
  wg.rotation.y = rotY;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.24, 0.065, 8, 16),
    sharedMat({ color: '#14532d', roughness: 0.85 })
  );
  const bow = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.1, 0.06),
    sharedMat({ color: '#dc2626', roughness: 0.45 })
  );
  bow.position.set(0, 0.24, 0.05);
  wg.add(ring, bow);
  parent.add(wg);
}

function addWallWindow(parent, x, y, z, w, h, rotY = 0, glassColor = '#d8efff') {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  const frameMat = sharedMat({ color: '#f1f5f9', roughness: 0.5 });
  const glassMat = sharedMat({
    color: glassColor,
    transparent: true,
    opacity: 0.2,
    roughness: 0.08,
    metalness: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glassMat);
  g.add(glass);
  const t = 0.09;
  const frameDepth = 0.26;
  g.add(makeBox(w + t, t, frameDepth, frameMat, 0, h / 2, 0));
  g.add(makeBox(w + t, t, frameDepth, frameMat, 0, -h / 2, 0));
  g.add(makeBox(t, h + t, frameDepth, frameMat, -w / 2, 0, 0));
  g.add(makeBox(t, h + t, frameDepth, frameMat, w / 2, 0, 0));
  g.add(makeBox(0.05, h, 0.07, frameMat, 0, 0, 0));
  g.add(makeBox(w, 0.05, 0.07, frameMat, 0, 0, 0));
  parent.add(g);
}

// `linerMax` keeps the interior liner inside the building's corners, so it never shows through outside.
// Builds a wall segment along X with a real see-through cutout window opening (exterior + interior liner)
function addWindowedWallX(parent, x1, x2, y0, h, z, wt, extMat, inMat, winCx, winCy, winW, winH, inSide, linerMax) {
  const wx1 = Math.max(x1 + 0.15, winCx - winW / 2);
  const wx2 = Math.min(x2 - 0.15, winCx + winW / 2);
  const wy1 = Math.max(y0 + 0.15, winCy - winH / 2);
  const wy2 = Math.min(y0 + h - 0.15, winCy + winH / 2);
  const putPiece = (px1, px2, py1, py2) => {
    const pw = px2 - px1;
    const ph = py2 - py1;
    if (pw < 0.04 || ph < 0.04) return;
    const mx = (px1 + px2) / 2;
    const my = (py1 + py2) / 2;
    parent.add(makeBox(pw, ph, wt, extMat, mx, my, z, true, true));
    const l1 = Math.max(px1, -linerMax);
    const l2 = Math.min(px2, linerMax);
    parent.add(makeBox(l2 - l1, ph, 0.03, inMat, (l1 + l2) / 2, my, z + inSide * (wt / 2 + 0.015), false, true));
  };
  putPiece(x1, wx1, y0, y0 + h);
  putPiece(wx2, x2, y0, y0 + h);
  putPiece(wx1, wx2, y0, wy1);
  putPiece(wx1, wx2, wy2, y0 + h);
  addWallWindow(parent, (wx1 + wx2) / 2, (wy1 + wy2) / 2, z, wx2 - wx1, wy2 - wy1, 0);
}

// Builds a wall segment along Z with a real see-through cutout window opening (exterior + interior liner)
function addWindowedWallZ(parent, z1, z2, y0, h, x, wt, extMat, inMat, winCz, winCy, winW, winH, inSide, linerMax) {
  const wz1 = Math.max(z1 + 0.15, winCz - winW / 2);
  const wz2 = Math.min(z2 - 0.15, winCz + winW / 2);
  const wy1 = Math.max(y0 + 0.15, winCy - winH / 2);
  const wy2 = Math.min(y0 + h - 0.15, winCy + winH / 2);
  const putPiece = (pz1, pz2, py1, py2) => {
    const pd = pz2 - pz1;
    const ph = py2 - py1;
    if (pd < 0.04 || ph < 0.04) return;
    const mz = (pz1 + pz2) / 2;
    const my = (py1 + py2) / 2;
    parent.add(makeBox(wt, ph, pd, extMat, x, my, mz, true, true));
    const l1 = Math.max(pz1, -linerMax);
    const l2 = Math.min(pz2, linerMax);
    parent.add(makeBox(0.03, ph, l2 - l1, inMat, x + inSide * (wt / 2 + 0.015), my, (l1 + l2) / 2, false, true));
  };
  putPiece(z1, wz1, y0, y0 + h);
  putPiece(wz2, z2, y0, y0 + h);
  putPiece(wz1, wz2, y0, wy1);
  putPiece(wz1, wz2, wy2, y0 + h);
  addWallWindow(parent, x, (wy1 + wy2) / 2, (wz1 + wz2) / 2, wz2 - wz1, wy2 - wy1, inSide > 0 ? Math.PI / 2 : -Math.PI / 2);
}

const LANDSCAPE_ART = 'preset=painting&size=128&currentMode=highcolor&paintingScene=random&paintingHasFrame=0';
function addFramedArt(parent, x, y, z, rotY, codeString) {
  const frameMat = sharedMat({ color: '#b0893e', roughness: 0.38, metalness: 0.55 });
  const artMat = sharedMat({
    map: createPaintingTexture(codeString),
    roughness: 0.6,
  });
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  g.add(makeBox(0.96, 0.96, 0.05, frameMat, 0, 0, 0));
  const art = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8), artMat);
  art.position.z = 0.03;
  g.add(art);
  parent.add(g);
}

// One ceiling pendant per room, at its center, and it is always a real light source.
// The first room of each building gets a permanent light so windows glow from across the village.
// The rest share a small pool that follows the player (see updateVillageRoomLights), because a
// permanent light for all ~45 rooms would be too expensive.
const ROOM_LIGHT = { color: '#ffdf9e', distance: 9.5, decay: 2 };
const ROOM_LIGHT_POOL = 8;
let villageRoomLights = [];
let villageRoomLightPool = [];
function addRoomLight(bGroup, x, ceilY, z, { cord = 0.55, intensity = 9, main = false } = {}) {
  const color = '#ffe3a3';
  const cordMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.015, cord, 6),
    sharedMat({ color: '#1f2937', roughness: 0.7 })
  );
  cordMesh.position.set(x, ceilY - cord / 2, z);
  const canopy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.09, 0.03, 12),
    sharedMat({ color: '#1f2937', roughness: 0.7 })
  );
  canopy.position.set(x, ceilY - 0.015, z);
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 16, 12),
    sharedMat({ color, emissive: color, emissiveIntensity: 1.6, roughness: 0.2 })
  );
  bulb.position.set(x, ceilY - cord - 0.03, z);
  bGroup.add(cordMesh, canopy, bulb);

  // The light hangs a little below the bulb so it doesn't burn out the ceiling
  const y = ceilY - cord - 0.35;
  if (main) {
    const pl = new THREE.PointLight(ROOM_LIGHT.color, intensity, ROOM_LIGHT.distance, ROOM_LIGHT.decay);
    pl.position.set(x, y, z);
    bGroup.add(pl);
    return;
  }
  const cos = Math.cos(bGroup.rotation.y);
  const sin = Math.sin(bGroup.rotation.y);
  villageRoomLights.push({
    x: bGroup.position.x + (x * cos + z * sin),
    y,
    z: bGroup.position.z + (-x * sin + z * cos),
    intensity,
    d: 0,
  });
}

// Light the rooms nearest the player. Brightness fades to zero as a room approaches the edge of
// the nearest set, so a light is always dark when it moves to another room and nothing pops.
function updateVillageRoomLights() {
  if (villageRoomLightPool.length === 0) return;
  for (const r of villageRoomLights) {
    r.d = Math.hypot(playerPos.x - r.x, (playerPos.y - r.y) * 0.5, playerPos.z - r.z);
  }
  villageRoomLights.sort((a, b) => a.d - b.d);
  const next = villageRoomLights[ROOM_LIGHT_POOL];
  const cutoff = next ? next.d : Infinity;
  for (let i = 0; i < ROOM_LIGHT_POOL; i++) {
    const pl = villageRoomLightPool[i];
    const r = villageRoomLights[i];
    if (!r) {
      pl.intensity = 0;
      continue;
    }
    pl.position.set(r.x, r.y, r.z);
    pl.intensity = r.intensity * Math.min(1, (cutoff - r.d) / 5);
  }
}

function addRoofAndTrim(parent, w, d, H, roofColor, trimColor, style) {
  const overhang = 0.55;
  const rw = w + overhang * 2;
  const rd = d + overhang * 2;
  const roofMat = sharedMat({ color: roofColor, roughness: 0.88 });
  const snowMat = sharedMat({ color: '#eef4ff', roughness: 0.82 });
  const trimMat = sharedMat({ color: trimColor, roughness: 0.65 });

  // Flat ceiling tucked cleanly inside the exterior walls (no poking through exterior faces)
  const ceil = new THREE.Mesh(
    new THREE.BoxGeometry(w - 0.08, 0.12, d - 0.08),
    sharedMat({ color: '#ede7dd', roughness: 0.9 })
  );
  ceil.position.y = H + 0.02;
  parent.add(ceil);

  if (style === 'flat-shop') {
    // Taller parapet fascia stacked cleanly with zero coplanar overlap
    parent.add(makeBox(rw, 1.05, rd, roofMat, 0, H + 0.605, 0, true));
    parent.add(makeBox(rw + 0.16, 0.14, rd + 0.16, trimMat, 0, H + 1.20, 0));
    parent.add(makeBox(rw - 0.3, 0.12, rd - 0.3, snowMat, 0, H + 1.33, 0));
    return;
  }

  // Pitched gable roof (raised slightly above wall tops to prevent z-fighting)
  const peakH = style === 'chalet' ? 3.05 : style === 'victorian' ? 2.55 : 2.15;
  const shape = new THREE.Shape();
  shape.moveTo(-rw / 2, 0);
  shape.lineTo(0, peakH);
  shape.lineTo(rw / 2, 0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: rd, bevelEnabled: false });
  geo.translate(0, 0, -rd / 2);
  const roofMesh = new THREE.Mesh(geo, roofMat);
  roofMesh.position.y = H + 0.10;
  roofMesh.castShadow = true;
  roofMesh.receiveShadow = true;
  parent.add(roofMesh);

  // Snow blanket lifted slightly off the slope normals and inset from gable ends
  const slopeLen = Math.hypot(rw / 2, peakH) + 0.06;
  const slopeAng = Math.atan2(peakH, rw / 2);
  const normX = Math.sin(slopeAng) * 0.065;
  const normY = Math.cos(slopeAng) * 0.065;
  const leftSnow = makeBox(slopeLen, 0.1, rd + 0.08, snowMat, -rw / 4 - normX, H + 0.10 + peakH / 2 + normY, 0);
  leftSnow.rotation.z = slopeAng;
  const rightSnow = makeBox(slopeLen, 0.1, rd + 0.08, snowMat, rw / 4 + normX, H + 0.10 + peakH / 2 + normY, 0);
  rightSnow.rotation.z = -slopeAng;
  parent.add(leftSnow, rightSnow);

  // Brick Chimney
  const chim = makeBox(0.85, 1.8, 0.85, sharedMat({ color: '#6b2f26', roughness: 0.92 }), -w * 0.28, H + peakH * 0.65, -d * 0.22, true);
  parent.add(chim);
}

// ---------- Build Enterable House ----------
const HOUSE_STYLES = [
  { label: 'Cozy Cottage', ext: '#d9c6a5', trim: '#f8fafc', roof: '#4a2b22', floor: '#7c5332', wallIn: '#efe6d5', style: 'cottage', w: 11.4, d: 9.6 },
  { label: 'Colonial Home', ext: '#7d342b', trim: '#f1f5f9', roof: '#27303f', floor: '#69442a', wallIn: '#ece7df', style: 'colonial', w: 12.2, d: 10.0 },
  { label: 'Alpine Chalet', ext: '#5c3b28', trim: '#e5d5bc', roof: '#263830', floor: '#825936', wallIn: '#e6d7c3', style: 'chalet', w: 11.8, d: 9.8 },
  { label: 'Victorian Manor', ext: '#4e675d', trim: '#fef3c7', roof: '#2f2936', floor: '#5b3924', wallIn: '#e8e2ea', style: 'victorian', w: 12.6, d: 10.4 },
];

function createWallpaperTexture(rng) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');

  // Soft randomized wallpaper base + harmonious accent color
  const palettes = [
    ['#efe5d8', '#c8b498'], // Cream & taupe
    ['#dce6df', '#8aa99a'], // Sage mist & muted green
    ['#dde4ef', '#8da4c4'], // Dusty blue & slate
    ['#f0dde2', '#c797a6'], // Blush rose & mauve
    ['#f3e8cf', '#d4b375'], // Buttercream & gold
    ['#e6e0ee', '#a997c2'], // Soft lavender & plum
    ['#e7dfd6', '#9b6b5c'], // Warm linen & terracotta
    ['#d7e5e4', '#6d9b99'], // Pale teal & seafoam
  ];
  const [base, accent] = palettes[Math.floor(rng() * palettes.length)];
  const pattern = Math.floor(rng() * 6);

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = accent;
  ctx.strokeStyle = accent;

  if (pattern === 0) {
    // Classic vertical stripes
    for (let x = 0; x < 128; x += 32) {
      ctx.globalAlpha = 0.45;
      ctx.fillRect(x, 0, 12, 128);
      ctx.globalAlpha = 0.25;
      ctx.fillRect(x + 18, 0, 3, 128);
    }
  } else if (pattern === 1) {
    // Staggered polka dots
    ctx.globalAlpha = 0.45;
    for (let y = 16; y < 128; y += 32) {
      const ox = ((y - 16) / 32) % 2 === 0 ? 16 : 0;
      for (let x = ox; x < 128; x += 32) {
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === 2) {
    // Diamond trellis / lattice
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = 3;
    for (let i = -128; i < 256; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 128, 128);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i + 128, 0);
      ctx.lineTo(i, 128);
      ctx.stroke();
    }
  } else if (pattern === 3) {
    // Horizontal chevron / zigzag
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = 4;
    for (let y = 16; y < 128; y += 32) {
      ctx.beginPath();
      for (let x = 0; x <= 128; x += 16) {
        const py = y + ((x / 16) % 2 === 0 ? -8 : 8);
        if (x === 0) ctx.moveTo(x, py);
        else ctx.lineTo(x, py);
      }
      ctx.stroke();
    }
  } else if (pattern === 4) {
    // Soft plaid / tartan
    ctx.globalAlpha = 0.28;
    for (let i = 0; i < 128; i += 64) {
      ctx.fillRect(i, 0, 20, 128);
      ctx.fillRect(0, i, 128, 20);
      ctx.fillRect(i + 36, 0, 6, 128);
      ctx.fillRect(0, i + 36, 128, 6);
    }
  } else {
    // Repeating diamond-rosette / snowflake motif
    ctx.globalAlpha = 0.45;
    for (let y = 32; y < 128; y += 64) {
      for (let x = 32; x < 128; x += 64) {
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2;
          ctx.beginPath();
          ctx.arc(x + Math.cos(a) * 9, y + Math.sin(a) * 9, 5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  return tex;
}

// `fireplaceSide` (-1 left, 1 right, 0 none): that wall's 1F window moves aside to clear the fireplace.
function createBuildingShell(def, x, z, rotY, isShop, rng, wallH = 3.25, fireplaceSide = 0) {
  const bGroup = new THREE.Group();
  bGroup.position.set(x, 0, z);
  bGroup.rotation.y = rotY;
  const H = wallH;
  const WT = 0.22;
  const w = def.w;
  const d = def.d;
  const halfW = w / 2;
  const halfD = d / 2;
  const colliders = [];

  const extMat = sharedMat({ color: def.ext, roughness: 0.85 });
  const inMat = isShop
    ? sharedMat({ color: def.wallIn, roughness: 0.88, side: THREE.DoubleSide })
    : new THREE.MeshStandardMaterial({
        map: createWallpaperTexture(rng),
        roughness: 0.9,
        side: THREE.DoubleSide,
      });
  const floorMat = sharedMat({ color: def.floor, roughness: 0.72 });
  const trimMat = sharedMat({ color: def.trim, roughness: 0.6 });

  // Foundation floor inset slightly so its sides are never coplanar with exterior walls
  bGroup.add(makeBox(w - 0.06, 0.16, d - 0.06, floorMat, 0, 0.0, 0, false, true));
  bGroup.add(makeBox(2.2, 0.08, 1.0, sharedMat({ color: '#64748b', roughness: 0.9 }), 0, 0.02, halfD + 0.52));

  // Exterior walls with front doorway at x=0 (width 1.32m, height 2.35m) AND real see-through window cutouts!
  const doorW = 1.32;
  const doorH = 2.35;
  const sideW = (w - doorW) / 2;
  const winW = isShop ? 2.4 : 1.5;
  const winH = isShop ? 1.85 : 1.3;
  const winY = isShop ? 1.48 : 1.68;
  const frontZ = halfD - WT / 2;
  const isTwoFloorShell = H > 5.0;
  const f1H = isTwoFloorShell ? 3.25 : H;

  // Solid full-wall colliders (you can see through windows, not walk through them!)
  colliders.push({ minX: -halfW, maxX: -doorW / 2, minZ: frontZ - WT / 2, maxZ: frontZ + WT / 2, enabled: true, floor: 'all' });
  colliders.push({ minX: doorW / 2, maxX: halfW, minZ: frontZ - WT / 2, maxZ: frontZ + WT / 2, enabled: true, floor: 'all' });
  colliders.push({ minX: -halfW, maxX: -halfW + WT, minZ: -halfD, maxZ: halfD, enabled: true, floor: 'all' });
  colliders.push({ minX: halfW - WT, maxX: halfW, minZ: -halfD, maxZ: halfD, enabled: true, floor: 'all' });

  // Ground-floor Front Left & Right walls with real see-through windows
  addWindowedWallX(bGroup, -halfW, -doorW / 2, 0.08, f1H, frontZ, WT, extMat, inMat, -w * 0.29, winY, winW, winH, -1, halfW - 0.1);
  addWindowedWallX(bGroup, doorW / 2, halfW, 0.08, f1H, frontZ, WT, extMat, inMat, w * 0.29, winY, winW, winH, -1, halfW - 0.1);
  bGroup.add(makeBox(doorW, f1H - doorH, WT, extMat, 0, doorH + (f1H - doorH) / 2 + 0.08, frontZ));

  // Ground-floor Left & Right walls with real see-through windows
  const sideWin = (side) => (side === fireplaceSide ? [halfD - 0.95, 1.68, 1.0, 1.25] : [d * 0.2, 1.68, 1.3, 1.25]);
  addWindowedWallZ(bGroup, -halfD, halfD, 0.08, f1H, -halfW + WT / 2, WT, extMat, inMat, ...sideWin(-1), 1, halfD - 0.1);
  addWindowedWallZ(bGroup, -halfD, halfD, 0.08, f1H, halfW - WT / 2, WT, extMat, inMat, ...sideWin(1), -1, halfD - 0.1);

  // If 2-story, add Upper-floor walls with real see-through windows too!
  if (isTwoFloorShell) {
    const f2Y = 0.08 + f1H;
    const f2H = H - f1H;
    addWindowedWallX(bGroup, -halfW, 0, f2Y, f2H, frontZ, WT, extMat, inMat, -w * 0.29, f1H + 1.65, 1.45, 1.25, -1, halfW - 0.1);
    addWindowedWallX(bGroup, 0, halfW, f2Y, f2H, frontZ, WT, extMat, inMat, w * 0.29, f1H + 1.65, 1.45, 1.25, -1, halfW - 0.1);
    addWindowedWallZ(bGroup, -halfD, halfD, f2Y, f2H, -halfW + WT / 2, WT, extMat, inMat, 0.2, f1H + 1.65, 1.3, 1.2, 1, halfD - 0.1);
    addWindowedWallZ(bGroup, -halfD, halfD, f2Y, f2H, halfW - WT / 2, WT, extMat, inMat, 0.2, f1H + 1.65, 1.3, 1.2, -1, halfD - 0.1);
  }

  // Back wall (solid with interior liner)
  addLocalWall(bGroup, colliders, w, H, WT, extMat, 0, H / 2 + 0.08, -halfD + WT / 2);
  bGroup.add(makeBox(w - 0.4, H - 0.1, 0.03, inMat, 0, H / 2 + 0.08, -halfD + WT + 0.015));

  // Wallpaper above the doorway on the inside, matching the liners on either side
  bGroup.add(makeBox(doorW, f1H - doorH, 0.03, inMat, 0, doorH + (f1H - doorH) / 2 + 0.08, frontZ - WT / 2 - 0.015, false, true));

  // Door Frame: trim laps slightly into the opening so it never shares a plane with the wall's cut edges
  const trimD = WT + 0.12;
  const lap = 0.015;
  const postW = 0.11 + lap;
  const postH = doorH - lap;
  const postX = doorW / 2 - lap + postW / 2;
  bGroup.add(makeBox(postW, postH, trimD, trimMat, -postX, 0.08 + postH / 2, frontZ));
  bGroup.add(makeBox(postW, postH, trimD, trimMat, postX, 0.08 + postH / 2, frontZ));
  bGroup.add(makeBox(doorW + 0.24, 0.12 + lap, trimD + 0.02, trimMat, 0, 0.08 + postH + (0.12 + lap) / 2, frontZ));

  // Hinged Front Door
  const doorPivot = new THREE.Group();
  // Hinged on the room-side face of the frame, so the open door swings clear of the post
  const leafW = doorW - lap * 2 - 0.02;
  const leafH = doorH - lap - 0.03;
  const leafT = 0.08;
  doorPivot.position.set(-leafW / 2, 0.08, frontZ - trimD / 2);
  const doorMat = sharedMat({
    color: isShop ? '#451a03' : ['#6b1d1d', '#1e3a2f', '#3b2416', '#1e293b'][Math.floor(rng() * 4)],
    roughness: 0.55,
  });
  const doorLeaf = makeBox(leafW, leafH, leafT, doorMat, leafW / 2, 0.015 + leafH / 2, leafT / 2, true);
  const knob = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 8, 8),
    sharedMat({ color: '#f59e0b', metalness: 0.85, roughness: 0.25 })
  );
  knob.position.set(leafW - 0.14, 1.02, leafT + 0.03);
  const knobIn = knob.clone();
  knobIn.position.z = -0.03;
  doorPivot.add(doorLeaf, knob, knobIn);
  addWreath(doorPivot, leafW / 2, 1.52, leafT + 0.03);
  bGroup.add(doorPivot);

  const doorCollider = {
    minX: -doorW / 2,
    maxX: doorW / 2,
    minZ: halfD - WT - 0.08,
    maxZ: halfD + 0.08,
    enabled: true,
    floor: 'down',
  };
  colliders.push(doorCollider);

  const doorRecord = {
    pivot: doorPivot,
    openAngle: Math.PI * 0.5,
    localX: 0,
    localZ: halfD - WT / 2,
    open: false,
    openFactor: 0,
    collider: doorCollider,
  };

  // Roof
  addRoofAndTrim(bGroup, w, d, H, def.roof, def.trim, def.style);

  return { bGroup, colliders, doorRecord, H, WT, w, d, halfW, halfD, inMat };
}

function buildHouse(styleDef, x, z, rotY, rng, idx) {
  const isTwoStory =
    styleDef.style === 'colonial' ||
    styleDef.style === 'victorian' ||
    (styleDef.style === 'chalet' && rng() < 0.55);
  const floorH = 3.25;
  const totalH = isTwoStory ? floorH * 2 : floorH;
  // On 2-story houses, keep fireplace on the LEFT wall so the right-side stairs stay completely unobstructed!
  const treeSide = isTwoStory ? 1 : (rng() < 0.5 ? -1 : 1);
  const fpSide = -treeSide;
  const { bGroup, colliders, doorRecord, H, WT, w, d, halfW, halfD, inMat } = createBuildingShell(
    styleDef,
    x,
    z,
    rotY,
    false,
    rng,
    totalH,
    fpSide
  );
  const stairZones = [];
  const upperFloorY = floorH + 0.08;
  const upperStyle = isTwoStory ? (rng() < 0.5 ? 'loft' : 'bedrooms') : 'none';

  // Second-story exterior windows are now cut directly into the wall shell above!

  // Porch pillars on Colonial / Victorian
  if (styleDef.style === 'colonial' || styleDef.style === 'victorian') {
    const pMat = sharedMat({ color: styleDef.trim, roughness: 0.55 });
    bGroup.add(makeBox(0.16, 2.55, 0.16, pMat, -1.25, 1.35, halfD + 0.85, true));
    bGroup.add(makeBox(0.16, 2.55, 0.16, pMat, 1.25, 1.35, halfD + 0.85, true));
    bGroup.add(makeBox(3.1, 0.18, 1.2, pMat, 0, 2.66, halfD + 0.52));
  }

  // Interior Partition Walls (Ground Floor): stop cleanly BELOW the 2F slab on 2-story houses so tops never z-fight
  const partZ = -0.35;
  const archW = 2.0;
  const pSideW = (w - archW) / 2;
  const downPartH = isTwoStory ? floorH - 0.14 : floorH;
  const downPartY = downPartH / 2 + 0.08;
  addLocalWall(bGroup, colliders, pSideW - 0.04, downPartH, 0.16, inMat, -(archW / 2 + pSideW / 2) + 0.02, downPartY, partZ, false, 'down');
  if (isTwoStory) {
    // Leave a wide open stairwell on the right side (x > halfW - 2.05) so the stairs never hit a wall
    const stairOpenW = 2.05;
    const rightWallW = Math.max(0.8, pSideW - stairOpenW);
    addLocalWall(bGroup, colliders, rightWallW, downPartH, 0.16, inMat, archW / 2 + rightWallW / 2, downPartY, partZ, false, 'down');
  } else {
    addLocalWall(bGroup, colliders, pSideW - 0.04, downPartH, 0.16, inMat, archW / 2 + pSideW / 2 - 0.02, downPartY, partZ, false, 'down');
  }
  bGroup.add(makeBox(archW, Math.max(0.4, downPartH - 2.45), 0.16, inMat, 0, 2.53 + Math.max(0.4, downPartH - 2.45) / 2, partZ));

  // Divider between Kitchen (left) and Bedroom (right), leaving a 2.0m gap behind the archway
  const divLen = (halfD - 2.35) > 0.5 ? halfD - 2.35 : 2.2;
  addLocalWall(bGroup, colliders, 0.16, downPartH, divLen, inMat, 0, downPartY, -halfD + WT + divLen / 2 + 0.02, false, 'down');

  // ----- LIVING ROOM (Front Half) -----
  const treeX = isTwoStory ? halfW - 2.35 : treeSide * (halfW - 1.95);
  const treeZ = isTwoStory ? halfD - 1.65 : halfD - 2.05;
  queueTree(bGroup, treeX, 0.08, treeZ, createRNG(Math.floor(rng() * 1e9)), selectedDetail, 1, 26);
  colliders.push({
    minX: treeX - 0.82,
    maxX: treeX + 0.82,
    minZ: treeZ - 0.82,
    maxZ: treeZ + 0.82,
    enabled: true,
    floor: 'down',
  });

  // Opposite side: cozy fireplace (NOT tree fire!) + rug + sofa + coffee table
  const fpX = fpSide * (halfW - WT - 0.35);
  const fpZ = 2.05;
  const brickMat = sharedMat({ color: '#6b3428', roughness: 0.92 });
  const woodMat = sharedMat({ color: '#4e2f1d', roughness: 0.65 });
  bGroup.add(makeBox(0.65, 1.35, 1.85, brickMat, fpX, 0.75, fpZ));
  bGroup.add(makeBox(0.75, 0.14, 2.05, woodMat, fpX, 1.46, fpZ));
  const hearthBack = makeBox(0.32, 0.55, 0.95, sharedMat({ color: '#1a0e09', roughness: 0.95 }), fpX - fpSide * 0.22, 0.42, fpZ);
  bGroup.add(hearthBack);
  const fpFire = createFireplaceFire({ detail: 'low', width: 0.78, height: 0.56 });
  fpFire.group.position.set(fpX - fpSide * 0.34, 0.16, fpZ);
  fpFire.group.rotation.y = fpSide > 0 ? -Math.PI / 2 : Math.PI / 2;
  bGroup.add(fpFire.group);
  fireplaceUpdaters.push({ fire: fpFire, wx: x, wz: z });
  // Hung on the chimney wall above the mantel
  addFramedArt(bGroup, fpSide * (halfW - WT - 0.06), 2.25, fpZ, fpSide > 0 ? -Math.PI / 2 : Math.PI / 2, LANDSCAPE_ART);

  // Living Room Rug
  const rugColors = ['#7f1d1d', '#1e3a5f', '#14532d', '#581c87'];
  const rug = makeBox(3.4, 0.025, 2.6, sharedMat({ color: rugColors[idx % rugColors.length], roughness: 0.95 }), fpSide * 2.4, 0.09, fpZ);
  bGroup.add(rug);

  // Sofa facing fireplace
  const sofaColor = ['#991b1b', '#334155', '#166534', '#78350f'][Math.floor(rng() * 4)];
  const sofaMat = sharedMat({ color: sofaColor, roughness: 0.85 });
  const sofaX = fpSide * 1.45;
  bGroup.add(makeBox(0.85, 0.48, 2.1, sofaMat, sofaX, 0.32, fpZ));
  bGroup.add(makeBox(0.24, 0.52, 2.1, sofaMat, sofaX - fpSide * 0.32, 0.72, fpZ));
  bGroup.add(makeBox(0.85, 0.45, 0.22, sofaMat, sofaX, 0.56, fpZ - 0.98));
  bGroup.add(makeBox(0.85, 0.45, 0.22, sofaMat, sofaX, 0.56, fpZ + 0.98));
  colliders.push({
    minX: sofaX - 0.48,
    maxX: sofaX + 0.48,
    minZ: fpZ - 1.1,
    maxZ: fpZ + 1.1,
    enabled: true,
  });

  // Coffee Table
  const tblX = fpSide * 2.65;
  bGroup.add(makeBox(0.7, 0.08, 1.35, woodMat, tblX, 0.48, fpZ));
  bGroup.add(makeBox(0.55, 0.38, 1.1, woodMat, tblX, 0.26, fpZ));
  colliders.push({
    minX: tblX - 0.38,
    maxX: tblX + 0.38,
    minZ: fpZ - 0.7,
    maxZ: fpZ + 0.7,
    enabled: true,
  });

  // 1F ceiling: the roofline on one-story houses, the underside of the 2F slab otherwise.
  // Lofts leave the living room open to the roof, so its pendant hangs on a long cord instead.
  const ceil1Y = isTwoStory ? upperFloorY - 0.14 : H - 0.04;
  const livingZ = (partZ + halfD - WT) / 2;
  const backRoomZ = (partZ - halfD + WT) / 2;
  if (upperStyle === 'loft') {
    addRoomLight(bGroup, 0, H - 0.04, livingZ, { cord: H - 3.3, intensity: 13, main: true });
  } else {
    addRoomLight(bGroup, 0, ceil1Y, livingZ, { intensity: 11, main: true });
  }

  // ----- KITCHEN & DINING (Back-Left Room) -----
  const kFloor = makeBox(halfW - WT, 0.02, halfD + partZ - WT, sharedMat({ color: '#d6d3cd', roughness: 0.55 }), -halfW / 2, 0.085, (partZ - halfD) / 2);
  bGroup.add(kFloor);
  const counterMat = sharedMat({ color: '#f1f5f9', roughness: 0.45 });
  const cabMat = sharedMat({ color: '#475569', roughness: 0.65 });
  bGroup.add(makeBox(3.4, 0.88, 0.75, cabMat, -halfW + 2.1, 0.52, -halfD + WT + 0.45));
  bGroup.add(makeBox(3.48, 0.07, 0.82, counterMat, -halfW + 2.1, 0.99, -halfD + WT + 0.45));
  colliders.push({
    minX: -halfW + 0.35,
    maxX: -halfW + 3.85,
    minZ: -halfD + WT,
    maxZ: -halfD + WT + 0.9,
    enabled: true,
  });
  // Fridge
  bGroup.add(makeBox(0.85, 2.05, 0.8, sharedMat({ color: '#cbd5e1', metalness: 0.4, roughness: 0.35 }), -halfW + WT + 0.5, 1.1, -halfD + WT + 1.55));
  // Dining Table & Chairs
  const dtX = -halfW * 0.5;
  const dtZ = -2.25;
  bGroup.add(makeBox(1.8, 0.08, 1.0, woodMat, dtX, 0.78, dtZ));
  bGroup.add(makeBox(0.12, 0.7, 0.12, woodMat, dtX - 0.72, 0.43, dtZ - 0.36));
  bGroup.add(makeBox(0.12, 0.7, 0.12, woodMat, dtX + 0.72, 0.43, dtZ - 0.36));
  bGroup.add(makeBox(0.12, 0.7, 0.12, woodMat, dtX - 0.72, 0.43, dtZ + 0.36));
  bGroup.add(makeBox(0.12, 0.7, 0.12, woodMat, dtX + 0.72, 0.43, dtZ + 0.36));
  colliders.push({
    minX: dtX - 0.95,
    maxX: dtX + 0.95,
    minZ: dtZ - 0.55,
    maxZ: dtZ + 0.55,
    enabled: true,
  });
  addRoomLight(bGroup, (-halfW + WT) / 2, ceil1Y, backRoomZ);

  // ----- BEDROOM (Back-Right Room) -----
  const bX = halfW - 2.15;
  const bZ = -halfD + WT + 1.45;
  const quiltColor = ['#b91c1c', '#1d4ed8', '#15803d', '#6d28d9'][Math.floor(rng() * 4)];
  bGroup.add(makeBox(1.75, 0.42, 2.15, woodMat, bX, 0.29, bZ));
  bGroup.add(makeBox(1.66, 0.26, 2.02, sharedMat({ color: '#f8fafc', roughness: 0.9 }), bX, 0.58, bZ));
  bGroup.add(makeBox(1.68, 0.18, 1.4, sharedMat({ color: quiltColor, roughness: 0.85 }), bX, 0.65, bZ + 0.28));
  bGroup.add(makeBox(0.62, 0.15, 0.42, sharedMat({ color: '#fef9c3', roughness: 0.9 }), bX - 0.4, 0.76, bZ - 0.72));
  bGroup.add(makeBox(0.62, 0.15, 0.42, sharedMat({ color: '#fef9c3', roughness: 0.9 }), bX + 0.4, 0.76, bZ - 0.72));
  bGroup.add(makeBox(1.8, 1.05, 0.14, woodMat, bX, 0.72, bZ - 1.05));
  colliders.push({
    minX: bX - 0.9,
    maxX: bX + 0.9,
    minZ: bZ - 1.15,
    maxZ: bZ + 1.1,
    enabled: true,
  });
  // Dresser & Painting
  bGroup.add(makeBox(1.4, 0.92, 0.52, woodMat, halfW - WT - 1.1, 0.54, -1.65));
  addFramedArt(bGroup, bX, 2.0, -halfD + WT + 0.05, 0, 'preset=portrait&size=64&currentMode=highcolor');
  addRoomLight(bGroup, (halfW - WT) / 2, ceil1Y, backRoomZ);

  // Spawn 1 hidden cosmic orb inside each house (including upstairs on 2-story homes!)
  const orbSpots = [
    { x: -treeSide * 1.4, z: 0.75, y: 1.25 },
    { x: -halfW + 1.5, z: -halfD + 2.3, y: 1.25 },
    { x: halfW - 1.4, z: -1.45, y: 1.25 },
  ];

  // Build 2nd Story with Walkable Staircase (Loft OR Upper Hallway + Extra Bedrooms)
  if (isTwoStory) {
    const slabMat = sharedMat({ color: styleDef.floor, roughness: 0.72 });
    const railMat = sharedMat({ color: '#4e2f1d', roughness: 0.65 });
    const splitX = halfW - 2.05;
    const leftEdge = -halfW + WT + 0.02;
    const rightEdge = halfW - WT - 0.02;
    const backEdge = -halfD + WT + 0.02;
    const frontEdge = upperStyle === 'loft' ? 0.35 : halfD - WT - 0.02;
    const landingW = rightEdge - splitX;
    const stairX = splitX + landingW / 2;
    const stairStartZ = 1.65;
    const stairEndZ = -1.95;
    const stairW = landingW - 0.02;
    const stepCount = 12;

    // Solid wooden stairs spanning full stairwell width and rising flush into the back landing
    const stepD = Math.abs(stairEndZ - stairStartZ) / stepCount + 0.005;
    for (let s = 0; s < stepCount; s++) {
      const frac = (s + 0.5) / stepCount;
      const sz = stairStartZ + (stairEndZ - stairStartZ) * frac;
      const sy = 0.08 + (upperFloorY - 0.08) * ((s + 1) / stepCount);
      const treadH = Math.max(0.14, sy - 0.08);
      bGroup.add(makeBox(stairW, treadH, stepD, woodMat, stairX, 0.08 + treadH / 2, sz));
    }
    stairZones.push({
      minX: splitX - 0.05,
      maxX: rightEdge + 0.05,
      minZ: stairEndZ - 0.4,
      maxZ: stairStartZ + 0.3,
      startZ: stairStartZ,
      endZ: stairEndZ,
      startY: 0.08,
      endY: upperFloorY,
    });

    // Non-overlapping upstairs floor slabs tucked inside exterior wall thickness (ZERO z-fighting!)
    const mainSlabW = splitX - leftEdge;
    const slabLen = frontEdge - backEdge;
    bGroup.add(makeBox(mainSlabW, 0.14, slabLen, slabMat, leftEdge + mainSlabW / 2, upperFloorY - 0.07, backEdge + slabLen / 2));

    // Back landing cleanly abutting splitX on the left and rightEdge on the right (no overlap!)
    const landingLen = stairEndZ - backEdge;
    if (landingW > 0.1 && landingLen > 0.1) {
      bGroup.add(makeBox(landingW, 0.14, landingLen, slabMat, splitX + landingW / 2, upperFloorY - 0.07, backEdge + landingLen / 2));
    }

    if (upperStyle === 'loft') {
      // Open loft railing overlooking the living room (cap bar cleanly on top of lower rail wall)
      const railZ = frontEdge - 0.08;
      addLocalWall(bGroup, colliders, mainSlabW, 0.84, 0.12, railMat, leftEdge + mainSlabW / 2, upperFloorY + 0.42, railZ, false, 'up');
      bGroup.add(makeBox(mainSlabW, 0.08, 0.18, railMat, leftEdge + mainSlabW / 2, upperFloorY + 0.88, railZ));
      // Cozy loft rug, armchair & lamp
      bGroup.add(makeBox(3.6, 0.025, 2.4, sharedMat({ color: '#1e3a5f', roughness: 0.95 }), -2.2, upperFloorY + 0.02, -1.9));
      bGroup.add(makeBox(1.1, 0.72, 1.0, sharedMat({ color: '#7c2d12', roughness: 0.85 }), -2.2, upperFloorY + 0.36, -2.6));
      addRoomLight(bGroup, (leftEdge + splitX) / 2, totalH - 0.04, (backEdge + frontEdge) / 2);
      orbSpots.push({ x: -2.5, z: -1.6, y: upperFloorY + 1.15 });
    } else {
      // Upper Hallway + 2 Additional Bedrooms (inset inside exterior wall faces)
      const hallZ = -0.35;
      addLocalWall(bGroup, colliders, mainSlabW - 2.0, floorH - 0.25, 0.16, inMat, leftEdge + (mainSlabW - 2.0) / 2, upperFloorY + (floorH - 0.25) / 2, hallZ, false, 'up');
      // Two bedroom dividers on left & center
      const uDivLen = halfD - 1.9;
      addLocalWall(bGroup, colliders, 0.16, floorH - 0.25, uDivLen, inMat, -0.5, upperFloorY + (floorH - 0.25) / 2, backEdge + uDivLen / 2, false, 'up');
      // Extra Bedroom 1 (Front-left upstairs)
      const ub1X = -halfW + 2.2;
      const ub1Z = 2.4;
      bGroup.add(makeBox(1.6, 0.42, 2.0, woodMat, ub1X, upperFloorY + 0.21, ub1Z));
      bGroup.add(makeBox(1.52, 0.2, 1.35, sharedMat({ color: '#1d4ed8', roughness: 0.85 }), ub1X, upperFloorY + 0.48, ub1Z + 0.2));
      // On the side wall beside the bed (the front wall has a window here)
      addFramedArt(bGroup, -halfW + WT + 0.06, upperFloorY + 1.75, ub1Z, Math.PI / 2, LANDSCAPE_ART);
      // Extra Bedroom 2 (Back-left upstairs)
      const ub2X = -halfW + 2.2;
      const ub2Z = -halfD + 1.6;
      bGroup.add(makeBox(1.6, 0.42, 2.0, woodMat, ub2X, upperFloorY + 0.21, ub2Z));
      bGroup.add(makeBox(1.52, 0.2, 1.35, sharedMat({ color: '#991b1b', roughness: 0.85 }), ub2X, upperFloorY + 0.48, ub2Z + 0.2));
      const upBackZ = (backEdge + hallZ) / 2;
      addRoomLight(bGroup, (leftEdge - 0.5) / 2, totalH - 0.04, upBackZ);
      addRoomLight(bGroup, (rightEdge - 0.5) / 2, totalH - 0.04, upBackZ);
      addRoomLight(bGroup, (leftEdge + splitX) / 2, totalH - 0.04, (hallZ + frontEdge) / 2);
      orbSpots.push({ x: -halfW + 1.5, z: 2.8, y: upperFloorY + 1.15 });
      orbSpots.push({ x: -halfW + 1.6, z: -halfD + 2.4, y: upperFloorY + 1.15 });
    }
  }

  const oSpot = orbSpots[Math.floor(rng() * orbSpots.length)];
  const hCos = Math.cos(rotY);
  const hSin = Math.sin(rotY);
  orbs.push(
    createFloatingCosmicOrb(
      x + (oSpot.x * hCos + oSpot.z * hSin),
      oSpot.y,
      z + (-oSpot.x * hSin + oSpot.z * hCos),
      rng
    )
  );

  bakeStaticMeshes(bGroup, [doorRecord.pivot, fpFire.group]);
  villageGroup.add(bGroup);

  const record = {
    name: `${styleDef.label}${isTwoStory ? ' (2F)' : ''} #${idx + 1}`,
    type: 'house',
    isTwoStory,
    upperStyle,
    upperFloorY,
    stairZones,
    group: bGroup,
    x,
    z,
    rotY,
    halfW,
    halfD,
    colliders,
    door: doorRecord,
  };
  doorRecord.building = record;
  doors.push(doorRecord);
  buildings.push(record);
}

// ---------- Build Enterable Shop ----------
const SHOP_DEFS = [
  { name: 'Sweet Hearth Bakery', kind: 'bakery', ext: '#f0dfca', trim: '#7c2d12', roof: '#451a03', floor: '#8c6b4f', wallIn: '#fdf3e7', awningA: '#dc2626', awningB: '#fef9c3', style: 'flat-shop', w: 11.2, d: 9.6 },
  { name: 'Tinsel & Toys', kind: 'toys', ext: '#991b1b', trim: '#fde68a', roof: '#1e293b', floor: '#6d4c33', wallIn: '#fef2f2', awningA: '#15803d', awningB: '#f8fafc', style: 'flat-shop', w: 11.4, d: 9.8 },
  { name: 'Fireside Books & Brew', kind: 'books', ext: '#1f4037', trim: '#d6c3a5', roof: '#1e293b', floor: '#5b3a29', wallIn: '#efe7db', awningA: '#92400e', awningB: '#fde68a', style: 'flat-shop', w: 11.0, d: 9.4 },
  { name: 'Evergreen Gift Market', kind: 'gifts', ext: '#274c5e', trim: '#e2e8f0', roof: '#334155', floor: '#735338', wallIn: '#eef4f7', awningA: '#be123c', awningB: '#f1f5f9', style: 'flat-shop', w: 11.2, d: 9.6 },
];

function buildShop(def, x, z, rotY, rng) {
  const { bGroup, colliders, doorRecord, H, WT, w, d, halfW, halfD, inMat } = createBuildingShell(
    def,
    x,
    z,
    rotY,
    true,
    rng
  );

  // Shop Sign mounted cleanly on the front face of the roof parapet fascia (never clipped!)
  const signTex = createSignTexture(def.name, '#1e1610', '#fde68a', '#d4af37');
  const signMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(5.8, 0.86),
    sharedMat({ map: signTex, emissive: '#593b12', emissiveMap: signTex, emissiveIntensity: 0.42, roughness: 0.42 })
  );
  signMesh.position.set(0, H + 0.56, halfD + 0.58);
  bGroup.add(signMesh);

  const awnTex = createAwningTexture(def.awningA, def.awningB);
  const awning = makeBox(w - 0.8, 0.1, 1.35, sharedMat({ map: awnTex, roughness: 0.8 }), 0, 2.58, halfD + 0.62);
  awning.rotation.x = 0.28;
  bGroup.add(awning);

  // Back room partition with wide archway at x=0
  const partZ = -1.15;
  const archW = 2.1;
  const pSideW = (w - archW) / 2;
  addLocalWall(bGroup, colliders, pSideW, H, 0.16, inMat, -(archW / 2 + pSideW / 2), H / 2 + 0.08, partZ, false);
  addLocalWall(bGroup, colliders, pSideW, H, 0.16, inMat, archW / 2 + pSideW / 2, H / 2 + 0.08, partZ, false);
  bGroup.add(makeBox(archW, 0.78, 0.16, inMat, 0, H - 0.31, partZ));

  const woodMat = sharedMat({ color: '#5c3a21', roughness: 0.65 });
  const counterTopMat = sharedMat({ color: '#f1f5f9', roughness: 0.35 });

  // Main storefront counter along the left side
  const cntX = -halfW + 1.55;
  bGroup.add(makeBox(0.9, 0.96, 3.8, woodMat, cntX, 0.56, 1.8));
  bGroup.add(makeBox(0.98, 0.07, 3.9, counterTopMat, cntX, 1.07, 1.8));
  colliders.push({ minX: cntX - 0.5, maxX: cntX + 0.5, minZ: -0.15, maxZ: 3.75, enabled: true });

  // Display items by shop type
  if (def.kind === 'bakery') {
    const cakeColors = ['#f9a8d4', '#fef3c7', '#78350f', '#fca5a5'];
    for (let i = 0; i < 4; i++) {
      const cake = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 0.14, 12),
        sharedMat({ color: cakeColors[i], roughness: 0.6 })
      );
      cake.position.set(cntX, 1.18, 0.5 + i * 0.85);
      bGroup.add(cake);
    }
    // Café table on right side
    bGroup.add(makeBox(1.1, 0.07, 1.1, woodMat, halfW - 2.1, 0.78, 1.9));
    bGroup.add(makeBox(0.14, 0.7, 0.14, woodMat, halfW - 2.1, 0.43, 1.9));
    // Back room ovens
    bGroup.add(makeBox(2.2, 1.8, 0.9, sharedMat({ color: '#334155', metalness: 0.6, roughness: 0.35 }), -halfW + 2.4, 0.98, -halfD + 0.8));
    bGroup.add(makeBox(2.4, 0.85, 1.0, woodMat, halfW - 2.5, 0.5, -halfD + 1.8));
  } else if (def.kind === 'toys') {
    const toyColors = ['#ef4444', '#3b82f6', '#eab308', '#22c55e', '#a855f7'];
    for (let s = 0; s < 3; s++) {
      const zPos = 0.6 + s * 1.1;
      const box = makeBox(0.32, 0.32, 0.32, sharedMat({ color: toyColors[s % toyColors.length], roughness: 0.45 }), cntX, 1.27, zPos);
      bGroup.add(box);
    }
    // Shelving unit on right wall
    bGroup.add(makeBox(0.55, 2.2, 3.6, woodMat, halfW - WT - 0.35, 1.18, 1.7));
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        bGroup.add(makeBox(0.28, 0.28, 0.28, sharedMat({ color: toyColors[(r + c) % toyColors.length], roughness: 0.4 }), halfW - WT - 0.55, 0.6 + r * 0.65, 0.4 + c * 0.82));
      }
    }
    // Back stockroom shelves
    bGroup.add(makeBox(3.4, 2.1, 0.7, woodMat, 0, 1.12, -halfD + 0.7));
  } else if (def.kind === 'books') {
    const bookColors = ['#7f1d1d', '#1e3a8a', '#14532d', '#b45309', '#4c1d95'];
    // Floor-to-ceiling bookcase along right wall
    bGroup.add(makeBox(0.5, 2.6, 4.2, woodMat, halfW - WT - 0.35, 1.38, 1.7));
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 7; c++) {
        bGroup.add(makeBox(0.22, 0.32, 0.14, sharedMat({ color: bookColors[(r + c) % bookColors.length], roughness: 0.85 }), halfW - WT - 0.55, 0.45 + r * 0.56, 0.1 + c * 0.52));
      }
    }
    // Espresso machine on counter
    bGroup.add(makeBox(0.55, 0.55, 0.45, sharedMat({ color: '#94a3b8', metalness: 0.8, roughness: 0.25 }), cntX, 1.38, 1.5));
    // Back reading lounge armchairs
    const chairMat = sharedMat({ color: '#7c2d12', roughness: 0.88 });
    bGroup.add(makeBox(0.95, 0.75, 0.95, chairMat, -2.5, 0.45, -halfD + 1.8));
    bGroup.add(makeBox(0.95, 0.75, 0.95, chairMat, 2.5, 0.45, -halfD + 1.8));
  } else {
    // Gift Market: colorful gift stacks on display table & counter
    const giftColors = ['#dc2626', '#16a34a', '#2563eb', '#eab308', '#db2777'];
    for (let i = 0; i < 6; i++) {
      const col = giftColors[i % giftColors.length];
      bGroup.add(makeBox(0.36, 0.28, 0.36, sharedMat({ color: col, roughness: 0.45 }), halfW - 2.1 + (i % 2) * 0.55, 0.98 + Math.floor(i / 2) * 0.29, 1.8));
    }
    bGroup.add(makeBox(1.6, 0.08, 1.2, woodMat, halfW - 1.85, 0.8, 1.8));
    // Back wrapping table
    bGroup.add(makeBox(3.2, 0.86, 1.1, woodMat, 0, 0.5, -halfD + 1.3));
  }

  addRoomLight(bGroup, 0, H - 0.04, (partZ + halfD - WT) / 2, { intensity: 11, main: true });
  addRoomLight(bGroup, 0, H - 0.04, (partZ - halfD + WT) / 2);

  // Spawn 1 hidden cosmic orb inside each shop (back room or behind counter)
  const sSpots = [
    { x: -halfW + 1.5, z: -halfD + 2.2 },
    { x: halfW - 1.5, z: -halfD + 2.2 },
    { x: -halfW + 0.95, z: 2.8 },
  ];
  const ss = sSpots[Math.floor(rng() * sSpots.length)];
  const sCos = Math.cos(rotY);
  const sSin = Math.sin(rotY);
  orbs.push(
    createFloatingCosmicOrb(
      x + (ss.x * sCos + ss.z * sSin),
      1.3,
      z + (-ss.x * sSin + ss.z * sCos),
      rng
    )
  );

  bakeStaticMeshes(bGroup, [doorRecord.pivot]);
  villageGroup.add(bGroup);

  const record = {
    name: def.name,
    type: 'shop',
    group: bGroup,
    x,
    z,
    rotY,
    halfW,
    halfD,
    colliders,
    door: doorRecord,
  };
  doorRecord.building = record;
  doors.push(doorRecord);
  buildings.push(record);
}

// Perimeter background uses its own RNG stream so switching backgrounds never reshuffles the
// village layout, and can be swapped without rebuilding the whole village.
function applyPerimeterBackground(seed, forcedBg = null) {
  if (bgUpdater && bgUpdater.group) {
    villageGroup.remove(bgUpdater.group);
    disposeGroup(bgUpdater.group);
  }
  const bgRng = createRNG((seed ^ 0x9e3779b1) >>> 0);
  activeBgType = forcedBg
    ? forcedBg
    : selectedBgChoice === 'random'
      ? BG_OPTIONS[Math.floor(bgRng() * BG_OPTIONS.length)]
      : selectedBgChoice;
  bgUpdater = buildPerimeterBackground(activeBgType, bgRng);
  villageGroup.add(bgUpdater.group);
  if (bgLabelEl) bgLabelEl.textContent = BG_LABELS[activeBgType] || activeBgType;
}

// ---------- Game State (Stages, Lives, Weapons, Enemies, Portal) ----------
let stageNum = 1;
const MAX_LIVES = 3;
let lives = MAX_LIVES;
let enemyProjectiles = [];
let invincibilityTimer = 0;
let isGameOver = false;
let snowballAmmo = 0;
let gemCount = 0;
let giftBoxes = [];
let gemPickups = [];
let activePowerups = { tripleShot: false, powerShot: false, speedBoost: false, rapidFire: false, scatterShot: false };
let totalOrbsCollectedRun = 0;
let fountainUpdater = null;
let plazaCollisionRadius = 1.35;
let isBoardwalkStage = false;
let isFactoryStage = false;
let isCityStage = false;
let isForestHutsStage = false;
let isHotelStage = false;
let isTheaterStage = false;
let isModernStage = false;
let isMallStage = false;
let isAquariumStage = false;
let isTreeFarmStage = false;
let treeFarmUpdater = null;
let aquariumUpdater = null;
let spawnGraceTimer = 0;
let factoryColliders = [];
let factoryRooms = [];
let factoryConveyors = [];
let factoryUpdater = null;
let customColliders = [];
let customRegions = [];
let customStairs = [];
let customUpperFloorY = 0;
let customFloorZones = [];
let campfireUpdater = null;
const BOARDWALK_DECK_Y = 0.85;
let stageGroundY = 0.08;
let boardwalkWalkables = [];
let boardwalkObstacles = [];
let boardwalkGazebos = [];
let boardwalkTreePos = { x: 0, z: 1.5 };
let currentTod = 'night';
let currentWeather = 'snowing';
let fireplaceUpdaters = [];
let enemies = [];
let snowballPickups = [];
let projectiles = [];
let snowballTrails = [];
let explosions = [];
let activePortal = null;
let stageBannerTimer = null;

function formatStage(n) {
  return `Stage ${String(n).padStart(2, '0')}`;
}

function updateHeartsUI() {
  if (!heartsEl) return;
  const spans = heartsEl.querySelectorAll('.vh-heart');
  spans.forEach((sp, i) => sp.classList.toggle('lost', i >= lives));
}

function updateAmmoUI() {
  if (!ammoCountEl) return;
  const rounded = Math.round(snowballAmmo * 100) / 100;
  ammoCountEl.textContent = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, '');
}

function updateGemsUI() {
  if (gemCountEl) gemCountEl.textContent = String(gemCount);
}

// ---------- Floating Gift Boxes & Semi-Translucent Glass Gem Stones ----------
const GIFT_WRAP_COLORS = ['#dc2626', '#16a34a', '#2563eb', '#9333ea', '#db2777', '#0891b2', '#ea580c', '#eab308', '#4f46e5', '#0d9488'];
const GIFT_RIBBON_COLORS = ['#facc15', '#f8fafc', '#fde68a', '#fda4af', '#7dd3fc', '#c4b5fd'];
const GEM_COLORS = ['#fb7185', '#38bdf8', '#34d399', '#c084fc', '#fde047', '#2dd4bf', '#f472b6', '#fb923c'];
const _gemGeo = new THREE.OctahedronGeometry(0.22, 0);
_gemGeo.userData.shared = true;

function createFloatingGiftBox(x, baseY, z, rng) {
  const w = 0.72 + rng() * 0.58;
  const h = 0.62 + rng() * 0.62;
  const d = 0.72 + rng() * 0.58;
  const wrapCol = GIFT_WRAP_COLORS[Math.floor(rng() * GIFT_WRAP_COLORS.length)];
  const ribCol = GIFT_RIBBON_COLORS[Math.floor(rng() * GIFT_RIBBON_COLORS.length)];

  const wrapMat = new THREE.MeshStandardMaterial({
    color: wrapCol,
    roughness: 0.55,
    metalness: 0.08,
    transparent: true,
    opacity: 1,
  });
  const innerMat = new THREE.MeshStandardMaterial({
    color: '#1a110b',
    roughness: 0.9,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 1,
  });
  const ribMat = new THREE.MeshStandardMaterial({
    color: ribCol,
    roughness: 0.3,
    metalness: 0.35,
    transparent: true,
    opacity: 1,
  });
  const group = new THREE.Group();
  group.position.set(x, baseY, z);

  // Hollow open-top base box with 4 bottom-hinged walls (folds outward when hit!)
  const wallT = 0.045;
  const bottom = new THREE.Mesh(new THREE.BoxGeometry(w, wallT, d), wrapMat);
  bottom.position.y = wallT * 0.5;
  bottom.castShadow = true;
  bottom.receiveShadow = true;
  const innerPad = new THREE.Mesh(new THREE.PlaneGeometry(w - wallT * 2, d - wallT * 2), innerMat);
  innerPad.rotation.x = -Math.PI / 2;
  innerPad.position.y = wallT + 0.005;
  group.add(bottom, innerPad);

  const ribW = Math.min(w, d) * 0.14;
  const ribThick = 0.016;
  const wallH = Math.max(0.1, h - wallT);

  // Front wall hinge (+Z edge, rotates +X to fold outward)
  const hingeF = new THREE.Group();
  hingeF.position.set(0, wallT, d * 0.5 - wallT * 0.5);
  const wallF = new THREE.Mesh(new THREE.BoxGeometry(w, wallH, wallT), wrapMat);
  wallF.position.set(0, wallH * 0.5, 0);
  const ribF = new THREE.Mesh(new THREE.BoxGeometry(ribW, wallH, ribThick), ribMat);
  ribF.position.set(0, wallH * 0.5, wallT * 0.5 + ribThick * 0.5);
  wallF.castShadow = true;
  wallF.receiveShadow = true;
  hingeF.add(wallF, ribF);

  // Back wall hinge (-Z edge, rotates -X to fold outward)
  const hingeB = new THREE.Group();
  hingeB.position.set(0, wallT, -d * 0.5 + wallT * 0.5);
  const wallB = new THREE.Mesh(new THREE.BoxGeometry(w, wallH, wallT), wrapMat);
  wallB.position.set(0, wallH * 0.5, 0);
  const ribB = new THREE.Mesh(new THREE.BoxGeometry(ribW, wallH, ribThick), ribMat);
  ribB.position.set(0, wallH * 0.5, -wallT * 0.5 - ribThick * 0.5);
  wallB.castShadow = true;
  wallB.receiveShadow = true;
  hingeB.add(wallB, ribB);

  // Left wall hinge (-X edge, rotates +Z to fold outward)
  const hingeL = new THREE.Group();
  hingeL.position.set(-w * 0.5 + wallT * 0.5, wallT, 0);
  const wallL = new THREE.Mesh(new THREE.BoxGeometry(wallT, wallH, d - wallT * 2), wrapMat);
  wallL.position.set(0, wallH * 0.5, 0);
  const ribL = new THREE.Mesh(new THREE.BoxGeometry(ribThick, wallH, ribW), ribMat);
  ribL.position.set(-wallT * 0.5 - ribThick * 0.5, wallH * 0.5, 0);
  wallL.castShadow = true;
  wallL.receiveShadow = true;
  hingeL.add(wallL, ribL);

  // Right wall hinge (+X edge, rotates -Z to fold outward)
  const hingeR = new THREE.Group();
  hingeR.position.set(w * 0.5 - wallT * 0.5, wallT, 0);
  const wallR = new THREE.Mesh(new THREE.BoxGeometry(wallT, wallH, d - wallT * 2), wrapMat);
  wallR.position.set(0, wallH * 0.5, 0);
  const ribR = new THREE.Mesh(new THREE.BoxGeometry(ribThick, wallH, ribW), ribMat);
  ribR.position.set(wallT * 0.5 + ribThick * 0.5, wallH * 0.5, 0);
  wallR.castShadow = true;
  wallR.receiveShadow = true;
  hingeR.add(wallR, ribR);

  group.add(hingeF, hingeB, hingeL, hingeR);

  // Separate Lid Group matching decorationsGenerator.js (cap + cross ribbons + 4-loop bow)
  const lidGroup = new THREE.Group();
  const lidH = Math.min(0.18, h * 0.32);
  const lidW = w + 0.07;
  const lidD = d + 0.07;
  lidGroup.position.set(0, h - lidH * 0.25, 0);

  const lidCap = new THREE.Mesh(new THREE.BoxGeometry(lidW, lidH, lidD), wrapMat);
  lidCap.position.y = lidH * 0.5;
  const lidR1 = new THREE.Mesh(new THREE.BoxGeometry(lidW + 0.02, lidH + 0.02, ribW), ribMat);
  lidR1.position.y = lidH * 0.5;
  const lidR2 = new THREE.Mesh(new THREE.BoxGeometry(ribW, lidH + 0.02, lidD + 0.02), ribMat);
  lidR2.position.y = lidH * 0.5;
  lidCap.castShadow = true;
  lidGroup.add(lidCap, lidR1, lidR2);

  // Festive 4-loop ribbon bow on top of the lid
  const bowGeo = new THREE.TorusGeometry(Math.max(0.09, ribW * 0.9), Math.max(0.025, ribW * 0.22), 6, 12);
  for (let i = 0; i < 4; i++) {
    const loop = new THREE.Mesh(bowGeo, ribMat);
    loop.position.y = lidH + 0.08;
    loop.rotation.y = (i * Math.PI) / 2 + 0.35;
    loop.rotation.x = Math.PI / 3;
    lidGroup.add(loop);
  }
  group.add(lidGroup);

  villageGroup.add(group);
  giftBoxes.push({
    group,
    lidGroup,
    hingeF,
    hingeB,
    hingeL,
    hingeR,
    wrapMat,
    innerMat,
    ribMat,
    x,
    z,
    baseY,
    w,
    h,
    d,
    radius: Math.max(w, d) * 0.58,
    phase: rng() * Math.PI * 2,
    opened: false,
    openAge: 0,
    lidVy: 0,
    lidVx: 0,
    lidVz: 0,
    lidSpinX: 0,
    lidSpinZ: 0,
    removed: false,
  });
}

function createSparkMaterial() {
  return new THREE.PointsMaterial({
    map: getOrbParticleTex(),
    size: 0.28,
    vertexColors: true,
    transparent: true,
    opacity: 1.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
}

function openGiftBox(gb) {
  if (gb.opened) return;
  if (gb.carriedBy) {
    gb.carriedBy.carryingGift = null;
    gb.carriedBy = null;
  }
  gb.opened = true;
  gb.openAge = 0;
  gb.lidVy = 5.2 + Math.random() * 1.4;
  const ang = Math.random() * Math.PI * 2;
  gb.lidVx = Math.cos(ang) * 1.6;
  gb.lidVz = Math.sin(ang) * 1.6;
  gb.lidSpinX = (Math.random() > 0.5 ? 1 : -1) * (3.5 + Math.random() * 2.5);
  gb.lidSpinZ = (Math.random() > 0.5 ? 1 : -1) * (3.2 + Math.random() * 2.2);

  playGameSfx('portal');

  // Light particle shower bursting out of the open box!
  const sparkCount = 42;
  const sparkPos = new Float32Array(sparkCount * 3);
  const sparkCol = new Float32Array(sparkCount * 3);
  const sparkVel = [];
  const pPalette = ['#fef08a', '#fde047', '#ffffff', '#7dd3fc', '#f9a8d4'];
  const tmpC = new THREE.Color();
  const originY = gb.group.position.y + gb.h * 0.85;
  for (let i = 0; i < sparkCount; i++) {
    sparkPos[i * 3] = gb.x + (Math.random() - 0.5) * gb.w * 0.5;
    sparkPos[i * 3 + 1] = originY;
    sparkPos[i * 3 + 2] = gb.z + (Math.random() - 0.5) * gb.d * 0.5;
    tmpC.set(pPalette[i % pPalette.length]).multiplyScalar(1.9);
    sparkCol[i * 3] = tmpC.r;
    sparkCol[i * 3 + 1] = tmpC.g;
    sparkCol[i * 3 + 2] = tmpC.b;
    const pa = Math.random() * Math.PI * 2;
    const sp = 1.0 + Math.random() * 3.0;
    sparkVel.push({ vx: Math.cos(pa) * sp, vy: 2.6 + Math.random() * 3.8, vz: Math.sin(pa) * sp });
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkCol, 3));
  const sparkMat = createSparkMaterial();
  const sparkPts = new THREE.Points(sparkGeo, sparkMat);
  sparkPts.frustumCulled = false;
  villageGroup.add(sparkPts);
  explosions.push({ parts: [], clonedMats: [], sparkPts, sparkGeo, sparkMat, sparkPos, sparkVel, age: 0, duration: 2.6 });

  // Spawn present reward based on assigned contents (at least 2 of 5 presents contain powerups!)
  const content = gb.contents || 'gems';
  if (content === 'powerup') {
    const kind = POWERUP_KINDS[Math.floor(Math.random() * POWERUP_KINDS.length)];
    spawnPowerupCard(gb.x, gb.z, kind);
    showOrbToast('🎁 Opened a Gift Box! A Powerup popped out!');
  } else if (content === 'snowball-5') {
    spawnSnowballPickup(gb.x, originY + 0.15, gb.z, Math.random, 5);
    showOrbToast('🎁 Opened a Gift Box! A 5-Snowball Pack popped out!');
  } else if (content === 'heart') {
    spawnHeartDrop(gb.x, gb.z, lives === 1 && Math.random() < 0.25);
    showOrbToast('🎁 Opened a Gift Box! A Heart popped out!');
  } else {
    // Default scatter set of 3 to 7 semi-translucent glass-like Gem Stones!
    const count = 3 + Math.floor(Math.random() * 5);
    for (let i = 0; i < count; i++) {
      const col = GEM_COLORS[Math.floor(Math.random() * GEM_COLORS.length)];
      const gemMat = new THREE.MeshPhysicalMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 0.5,
        transparent: true,
        opacity: 0.72,
        roughness: 0.08,
        metalness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
      });
      const gem = new THREE.Mesh(_gemGeo, gemMat);
      gem.position.set(gb.x, originY + 0.1, gb.z);
      gem.scale.set(0.95, 1.35, 0.95);
      const ga = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const gSpd = 1.9 + Math.random() * 1.4;
      villageGroup.add(gem);
      gemPickups.push({
        mesh: gem,
        x: gb.x,
        y: originY + 0.1,
        z: gb.z,
        vx: Math.cos(ga) * gSpd,
        vy: 3.6 + Math.random() * 1.8,
        vz: Math.sin(ga) * gSpd,
        settleY: stageGroundY + 0.95,
        settled: false,
        phase: Math.random() * Math.PI * 2,
        collected: false,
      });
    }
    showOrbToast(`🎁 Opened a Gift Box! ${count} gems burst out!`);
  }
}

function spawnStageGiftBoxes(layout, rng) {
  let spots = [];
  if (layout === 'boardwalk') {
    spots = [
      [-6.5, BOARDWALK_DECK_Y + 0.45, -2.5],
      [6.5, BOARDWALK_DECK_Y + 0.45, 5.5],
      [-33.5, BOARDWALK_DECK_Y + 0.45, -1.5],
      [34.5, BOARDWALK_DECK_Y + 0.45, -3.5],
      [0, BOARDWALK_DECK_Y + 0.45, -34.0],
    ];
  } else if (layout === 'factory') {
    spots = [
      [-11.5, 0.55, 11.5],
      [11.5, 0.55, -11.5],
      [-24.5, 0.55, -8.5],
      [21.5, 0.55, 0],
      [30.5, 0.55, 16.5],
    ];
  } else if (layout === 'city') {
    spots = [
      [-14, 0.55, 0],
      [14, 0.55, 0],
      [0, 0.55, -16],
      [-25.25, 0.55, -18.5],
      [25.25, 0.55, 18.5],
    ];
  } else if (layout === 'forest-huts') {
    spots = [
      [-12, 0.55, -5],
      [12, 0.55, -5],
      [-18, 0.55, 14],
      [18, 0.55, 14],
      [0, 0.55, -21],
    ];
  } else if (layout === 'hotel') {
    spots = [
      [-8, 0.55, 10],
      [8, 0.55, 10],
      [-15, 0.55, -12],
      [15, 0.55, -12],
      [0, 0.55, -34.5],
    ];
  } else if (layout === 'theater') {
    spots = [
      [-7.5, 0.55, 14.5],
      [8.5, 0.55, 14.5],
      [-17, 0.55, 0],
      [17, 0.55, 0],
      [0, 0.55, -22.5],
    ];
  } else if (layout === 'modern-neighborhood') {
    spots = [
      [-14, 0.55, -10.5],
      [14, 0.55, -10.5],
      [-14, 0.55, 10.5],
      [14, 0.55, 10.5],
      [28, 0.55, 0],
    ];
  } else if (layout === 'mall') {
    spots = [
      [-14.5, 0.55, 6.0],
      [14.5, 0.55, 6.0],
      [-14.5, 0.55, -8.0],
      [14.5, 0.55, -8.0],
      [0, 0.55, -26.5],
    ];
  } else if (layout === 'tree-farm') {
    spots = [
      [-9.5, 0.55, 5.5],
      [9.5, 0.55, -3.5],
      [0, 0.55, -18],
      [-31, 0.55, 2],
      [31, 0.55, -2.5],
    ];
  } else if (layout === 'aquarium') {
    spots = [
      [-12.0, 0.55, 16.5],
      [12.0, 0.55, 16.5],
      [-12.0, 0.55, -19.5],
      [12.0, 0.55, -19.5],
      [0, 0.55, -27.0],
    ];
  } else {
    spots = [
      [-14, 0.55, 2.5],
      [14, 0.55, -2.5],
      [-2.5, 0.55, -16],
      [2.5, 0.55, 16],
      [22, 0.55, 2.5],
    ];
  }
  // Guarantee 5 presents with AT LEAST 2 containing powerups!
  // On loops 2 and 3, add 1 extra present with a GUARANTEED 5-snowball pack!
  const contentDeck = ['powerup', 'powerup'];
  const extraPool = ['snowball-5', 'heart', 'gems', 'gems', 'powerup'];
  while (contentDeck.length < spots.length) {
    contentDeck.push(extraPool[Math.floor(rng() * extraPool.length)]);
  }
  for (let i = contentDeck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [contentDeck[i], contentDeck[j]] = [contentDeck[j], contentDeck[i]];
  }
  for (let i = 0; i < spots.length; i++) {
    const [gx, gy, gz] = spots[i];
    createFloatingGiftBox(gx, gy, gz, rng);
    const gb = giftBoxes[giftBoxes.length - 1];
    if (gb) gb.contents = contentDeck[i];
  }
  if (getStageLoop(stageNum) >= 1 && spots.length > 0) {
    const [bx, by, bz] = spots[0];
    createFloatingGiftBox(bx + 2.4, by, bz + 1.4, rng);
    const extraGb = giftBoxes[giftBoxes.length - 1];
    if (extraGb) extraGb.contents = 'snowball-5';
  }
  // Raccoon thief is introduced starting in Stage 2 (loop-aware baseStage)!
  const baseStage = getBaseStage(stageNum);
  const raccoonCount = baseStage >= 2 ? 2 : 0;
  for (let ri = 0; ri < raccoonCount; ri++) {
    const sp = spots[ri % spots.length];
    const rx = sp[0] + (ri === 0 ? 2.4 : -2.4);
    const rz = sp[2] + (ri === 0 ? 1.8 : -1.8);
    enemies.push(createRaccoonEnemy(rx, rz, rng));
  }
}

function updatePowerupsUI() {
  if (!powerupsEl) return;
  const badges = [];
  if (activePowerups.tripleShot) {
    badges.push('<span class="vh-powerup-badge">🔱 Triple Shot</span>');
  }
  if (activePowerups.powerShot) {
    badges.push('<span class="vh-powerup-badge power">⚡ Power Shot 2×</span>');
  }
  if (activePowerups.rapidFire) {
    badges.push('<span class="vh-powerup-badge" style="background:rgba(245,158,11,0.34);border-color:rgba(251,191,36,0.85);color:#fef3c7;">🔥 Rapid Fire</span>');
  }
  if (activePowerups.scatterShot) {
    badges.push('<span class="vh-powerup-badge" style="background:rgba(168,85,247,0.34);border-color:rgba(192,132,252,0.85);color:#f3e8ff;">💥 Scatter Shot</span>');
  }
  if (activePowerups.speedBoost) {
    badges.push('<span class="vh-powerup-badge speed">💨 Speed Boost</span>');
  }
  powerupsEl.innerHTML = badges.join('');
}

// ---------- Stage 03 Water Fountain (inspired by brick plaza fountain photo) ----------
let _cachedBrickTex = null;
function getFountainBrickTexture() {
  if (_cachedBrickTex) return _cachedBrickTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3f3532';
  ctx.fillRect(0, 0, c.width, c.height);
  const brickColors = ['#6e352c', '#5c2d26', '#7d3e32', '#522923', '#844638'];
  const bh = 16;
  const bw = 32;
  for (let row = 0; row < c.height / bh; row++) {
    const offset = (row % 2) * (bw / 2);
    for (let col = -1; col < c.width / bw + 1; col++) {
      ctx.fillStyle = brickColors[(row * 7 + col * 3 + 100) % brickColors.length];
      ctx.fillRect(col * bw + offset + 2, row * bh + 2, bw - 3, bh - 3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 1.5);
  tex.userData.shared = true;
  _cachedBrickTex = tex;
  return tex;
}

function createStage03Fountain() {
  const fGroup = new THREE.Group();
  const brickTex = getFountainBrickTexture();

  // Circular brick patio apron around the fountain
  const patioTex = brickTex.clone();
  patioTex.needsUpdate = true;
  patioTex.repeat.set(7, 7);
  const patio = new THREE.Mesh(
    new THREE.CylinderGeometry(5.6, 5.75, 0.05, 44),
    new THREE.MeshStandardMaterial({ map: patioTex, roughness: 0.9 })
  );
  patio.position.y = 0.04;
  patio.receiveShadow = true;
  fGroup.add(patio);

  // Curved brick basin wall (hollow via LatheGeometry)
  const basinPts = [
    new THREE.Vector2(3.05, 0.05),
    new THREE.Vector2(3.48, 0.05),
    new THREE.Vector2(3.48, 0.62),
    new THREE.Vector2(3.05, 0.62),
    new THREE.Vector2(3.05, 0.08),
    new THREE.Vector2(0.0, 0.08),
  ];
  const basinGeo = new THREE.LatheGeometry(basinPts, 48);
  const basinWall = new THREE.Mesh(
    basinGeo,
    new THREE.MeshStandardMaterial({ map: brickTex, roughness: 0.88 })
  );
  basinWall.castShadow = true;
  basinWall.receiveShadow = true;
  fGroup.add(basinWall);

  // Smooth light-gray stone coping rim on top of the brick wall
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(3.26, 0.24, 12, 48),
    sharedMat({ color: '#cbd5e1', roughness: 0.65 })
  );
  rim.rotation.x = Math.PI / 2;
  rim.scale.set(1, 1, 0.42);
  rim.position.y = 0.66;
  fGroup.add(rim);

  // Clear teal-blue water pool with subtle underwater glow
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#1b6d7c',
    emissive: '#0e7490',
    emissiveIntensity: 0.55,
    roughness: 0.14,
    metalness: 0.55,
    transparent: true,
    opacity: 0.9,
  });
  const waterPool = new THREE.Mesh(new THREE.CircleGeometry(3.08, 44), waterMat);
  waterPool.rotation.x = -Math.PI / 2;
  waterPool.position.y = 0.54;
  fGroup.add(waterPool);

  // Underwater central white-cyan glow ring
  const glowRing = new THREE.Mesh(
    new THREE.CircleGeometry(1.15, 28),
    new THREE.MeshBasicMaterial({ color: '#cffafe', transparent: true, opacity: 0.42 })
  );
  glowRing.rotation.x = -Math.PI / 2;
  glowRing.position.y = 0.555;
  fGroup.add(glowRing);

  // Central metal nozzle hub
  const nozzle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.34, 0.45, 12),
    sharedMat({ color: '#475569', metalness: 0.8, roughness: 0.3 })
  );
  nozzle.position.y = 0.48;
  fGroup.add(nozzle);

  // 12 parabolic water jet arcs curving inward from the outer rim
  const jetCount = 12;
  const jetArcs = [];
  const jetMat = new THREE.MeshBasicMaterial({
    color: '#e0f7ff',
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  for (let i = 0; i < jetCount; i++) {
    const a = (i / jetCount) * Math.PI * 2;
    const p0 = new THREE.Vector3(Math.cos(a) * 2.9, 0.62, Math.sin(a) * 2.9);
    const p1 = new THREE.Vector3(Math.cos(a) * 2.05, 2.05, Math.sin(a) * 2.05);
    const p2 = new THREE.Vector3(Math.cos(a) * 0.9, 0.56, Math.sin(a) * 0.9);
    const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.028, 6, false), jetMat);
    fGroup.add(tube);
    jetArcs.push(curve);
  }

  // Animated droplets: tall central vertical plume (180) + traveling arc droplets (144)
  const plumeCount = 180;
  const arcDropCount = jetCount * 12;
  const totalDrops = plumeCount + arcDropCount;
  const dPos = new Float32Array(totalDrops * 3);
  const plumeMeta = [];
  for (let i = 0; i < plumeCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const rad = Math.random() * 0.16;
    plumeMeta.push({
      x0: Math.cos(a) * rad,
      z0: Math.sin(a) * rad,
      vx: Math.cos(a) * (0.08 + Math.random() * 0.32),
      vz: Math.sin(a) * (0.08 + Math.random() * 0.32),
      vy: 6.2 + Math.random() * 2.8,
      age: Math.random() * 1.4,
      life: 1.05 + Math.random() * 0.45,
    });
  }
  const arcMeta = [];
  for (let j = 0; j < jetCount; j++) {
    for (let k = 0; k < 12; k++) {
      arcMeta.push({
        jetIdx: j,
        t: (k / 12) + Math.random() * 0.06,
        speed: 0.78 + Math.random() * 0.18,
      });
    }
  }
  const dGeo = new THREE.BufferGeometry();
  dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  const dMat = new THREE.PointsMaterial({
    map: getOrbParticleTex(),
    color: '#e0f7ff',
    size: 0.18,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const drops = new THREE.Points(dGeo, dMat);
  drops.frustumCulled = false;
  fGroup.add(drops);

  const _arcPt = new THREE.Vector3();
  return {
    group: fGroup,
    update(elapsed, dt) {
      waterMat.emissiveIntensity = 0.48 + Math.sin(elapsed * 2.6) * 0.12;
      for (let i = 0; i < plumeCount; i++) {
        const m = plumeMeta[i];
        m.age += dt;
        if (m.age >= m.life) m.age = 0;
        const t = m.age;
        dPos[i * 3] = m.x0 + m.vx * t;
        dPos[i * 3 + 1] = Math.max(0.55, 0.62 + m.vy * t - 4.9 * t * t);
        dPos[i * 3 + 2] = m.z0 + m.vz * t;
      }
      for (let i = 0; i < arcDropCount; i++) {
        const m = arcMeta[i];
        m.t = (m.t + m.speed * dt) % 1;
        jetArcs[m.jetIdx].getPoint(m.t, _arcPt);
        const idx = (plumeCount + i) * 3;
        dPos[idx] = _arcPt.x;
        dPos[idx + 1] = _arcPt.y;
        dPos[idx + 2] = _arcPt.z;
      }
      dGeo.attributes.position.needsUpdate = true;
    },
  };
}

// ---------- Powerup Card Textures (Triple Shot & Power Shot) ----------
const POWERUP_KINDS = ['triple-shot', 'power-shot', 'speed-boost', 'rapid-fire', 'scatter-shot'];
const _cardTexCache = new Map();
function getPowerupCardTex(kind) {
  if (_cardTexCache.has(kind)) return _cardTexCache.get(kind);

  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 320;
  const ctx = c.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 256, 320);
  if (kind === 'triple-shot') {
    grad.addColorStop(0, '#0c4a6e');
    grad.addColorStop(1, '#1e1b4b');
  } else if (kind === 'speed-boost') {
    grad.addColorStop(0, '#065f46');
    grad.addColorStop(1, '#064e3b');
  } else if (kind === 'rapid-fire') {
    grad.addColorStop(0, '#9a3412');
    grad.addColorStop(1, '#78350f');
  } else if (kind === 'scatter-shot') {
    grad.addColorStop(0, '#581c87');
    grad.addColorStop(1, '#4c1d95');
  } else {
    grad.addColorStop(0, '#1e3a8a');
    grad.addColorStop(1, '#172554');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 320);

  ctx.strokeStyle =
    kind === 'triple-shot'
      ? '#7dd3fc'
      : kind === 'speed-boost'
        ? '#34d399'
        : kind === 'rapid-fire'
          ? '#fbbf24'
          : kind === 'scatter-shot'
            ? '#c084fc'
            : '#60a5fa';
  ctx.lineWidth = 14;
  ctx.strokeRect(10, 10, 236, 300);

  if (kind === 'triple-shot') {
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
    ctx.lineWidth = 7;
    const drawTrail = (x1, y1, x2, y2) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };
    drawTrail(128, 225, 128, 92);
    drawTrail(128, 225, 62, 118);
    drawTrail(128, 225, 194, 118);

    const drawBall = (bx, by, r) => {
      const bg = ctx.createRadialGradient(bx - 5, by - 5, 2, bx, by, r);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(0.7, '#bae6fd');
      bg.addColorStop(1, '#38bdf8');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fill();
    };
    drawBall(128, 86, 26);
    drawBall(62, 118, 24);
    drawBall(194, 118, 24);

    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('TRIPLE SHOT', 128, 276);
  } else if (kind === 'speed-boost') {
    ctx.strokeStyle = 'rgba(110, 231, 183, 0.85)';
    ctx.lineWidth = 8;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(34, 96 + i * 32);
      ctx.lineTo(106 - i * 8, 96 + i * 32);
      ctx.stroke();
    }
    ctx.fillStyle = '#6ee7b7';
    ctx.beginPath();
    ctx.moveTo(148, 56);
    ctx.lineTo(104, 142);
    ctx.lineTo(140, 142);
    ctx.lineTo(116, 214);
    ctx.lineTo(192, 118);
    ctx.lineTo(152, 118);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#d1fae5';
    ctx.font = 'bold 29px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SPEED BOOST', 128, 264);
    ctx.font = 'bold 20px sans-serif';
    ctx.fillStyle = '#6ee7b7';
    ctx.fillText('STACKABLE', 128, 294);
  } else if (kind === 'rapid-fire' || kind === 'scatter-shot') {
    const isRapid = kind === 'rapid-fire';
    const glow = isRapid ? '#fbbf24' : '#c084fc';
    const drawBall = (bx, by, r) => {
      const bg = ctx.createRadialGradient(bx - r * 0.2, by - r * 0.2, 2, bx, by, r);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(0.6, isRapid ? '#fef3c7' : '#f3e8ff');
      bg.addColorStop(1, glow);
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fill();
    };
    ctx.strokeStyle = glow;
    ctx.lineWidth = 7;
    if (isRapid) {
      // A stream of snowballs in quick succession
      for (const dy of [-26, 0, 26]) {
        ctx.beginPath();
        ctx.moveTo(34, 132 + dy);
        ctx.lineTo(78 - Math.abs(dy) * 0.4, 132 + dy);
        ctx.stroke();
      }
      drawBall(98, 132, 16);
      drawBall(138, 132, 21);
      drawBall(188, 132, 28);
    } else {
      // One hit bursting into three smaller snowballs
      for (const a of [-90, 30, 150]) {
        const dx = Math.cos((a * Math.PI) / 180);
        const dy = Math.sin((a * Math.PI) / 180);
        ctx.beginPath();
        ctx.moveTo(128 + dx * 30, 140 + dy * 30);
        ctx.lineTo(128 + dx * 62, 140 + dy * 62);
        ctx.stroke();
        drawBall(128 + dx * 74, 140 + dy * 74, 19);
      }
      drawBall(128, 140, 32);
    }
    ctx.fillStyle = isRapid ? '#fef3c7' : '#f3e8ff';
    ctx.font = `bold ${isRapid ? 32 : 27}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(isRapid ? 'RAPID FIRE' : 'SCATTER SHOT', 128, 258);
    ctx.font = 'bold 20px sans-serif';
    ctx.fillStyle = glow;
    ctx.fillText(isRapid ? 'HOLD TO FIRE' : 'BURSTS ON HIT', 128, 288);
  } else {
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 8;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(42 + i * 16, 215 + i * 6);
      ctx.lineTo(138, 128);
      ctx.stroke();
    }
    const bg = ctx.createRadialGradient(132, 120, 6, 140, 128, 52);
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(0.55, '#93c5fd');
    bg.addColorStop(1, '#2563eb');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(140, 128, 48, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#dbeafe';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('POWER SHOT', 128, 252);
    ctx.font = 'bold 24px sans-serif';
    ctx.fillStyle = '#93c5fd';
    ctx.fillText('2× DAMAGE', 128, 286);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  _cardTexCache.set(kind, tex);
  return tex;
}

const _cardGeo = new THREE.BoxGeometry(0.46, 0.58, 0.03);
_cardGeo.userData.shared = true;

let _cachedHeartGeo = null;
function getHeartGeometry() {
  if (_cachedHeartGeo) return _cachedHeartGeo;
  const s = new THREE.Shape();
  s.moveTo(0, -0.18);
  s.bezierCurveTo(0.24, -0.02, 0.28, 0.2, 0.14, 0.26);
  s.bezierCurveTo(0.05, 0.3, 0, 0.22, 0, 0.16);
  s.bezierCurveTo(0, 0.22, -0.05, 0.3, -0.14, 0.26);
  s.bezierCurveTo(-0.28, 0.2, -0.24, -0.02, 0, -0.18);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.1,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  geo.center();
  geo.userData.shared = true;
  _cachedHeartGeo = geo;
  return geo;
}

const _redHeartMat = new THREE.MeshStandardMaterial({
  color: '#ef4444',
  emissive: '#dc2626',
  emissiveIntensity: 1.35,
  roughness: 0.22,
  metalness: 0.25,
});
const _goldHeartMat = new THREE.MeshStandardMaterial({
  color: '#fde047',
  emissive: '#f59e0b',
  emissiveIntensity: 1.65,
  roughness: 0.18,
  metalness: 0.78,
});
_redHeartMat.userData.shared = true;
_goldHeartMat.userData.shared = true;

function spawnHeartDrop(x, z, isGolden = false) {
  const baseY = stageGroundY + 0.97;
  const heart = new THREE.Mesh(getHeartGeometry(), isGolden ? _goldHeartMat : _redHeartMat);
  heart.position.set(x, baseY, z);
  villageGroup.add(heart);
  snowballPickups.push({
    mesh: heart,
    x,
    baseY,
    z,
    phase: Math.random() * Math.PI * 2,
    value: 0,
    powerup: isGolden ? 'golden-heart' : 'heart',
    orbits: null,
    collected: false,
  });
}

function createPowerupCardMaterial(kind) {
  return new THREE.MeshStandardMaterial({
    map: getPowerupCardTex(kind),
    emissive:
      kind === 'triple-shot'
        ? '#38bdf8'
        : kind === 'speed-boost'
          ? '#10b981'
          : kind === 'rapid-fire'
            ? '#f59e0b'
            : kind === 'scatter-shot'
              ? '#a855f7'
              : '#2563eb',
    emissiveIntensity: 0.48,
    roughness: 0.25,
    metalness: 0.2,
  });
}

function spawnPowerupCard(x, z, kind) {
  const baseY = stageGroundY + 0.97;
  const card = new THREE.Mesh(_cardGeo, createPowerupCardMaterial(kind));
  card.position.set(x, baseY, z);
  villageGroup.add(card);
  snowballPickups.push({
    mesh: card,
    x,
    baseY,
    z,
    phase: Math.random() * Math.PI * 2,
    value: 0,
    powerup: kind,
    orbits: null,
    collected: false,
  });
}

function createGemMaterial(col) {
  return new THREE.MeshPhysicalMaterial({
    color: col,
    emissive: col,
    emissiveIntensity: 0.55,
    transparent: true,
    opacity: 0.78,
    roughness: 0.08,
    metalness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
}

function spawnSingleGemDrop(x, z) {
  const col = GEM_COLORS[Math.floor(Math.random() * GEM_COLORS.length)];
  const gemMat = createGemMaterial(col);
  const gem = new THREE.Mesh(_gemGeo, gemMat);
  const startY = stageGroundY + 0.95;
  gem.position.set(x, startY, z);
  gem.scale.set(0.95, 1.35, 0.95);
  villageGroup.add(gem);
  gemPickups.push({
    mesh: gem,
    x,
    y: startY,
    z,
    vx: 0,
    vy: 2.2,
    vz: 0,
    settleY: startY,
    settled: false,
    phase: Math.random() * Math.PI * 2,
    collected: false,
  });
}

function spawnEnemyDrop(x, z) {
  // Enemies can drop single snowballs, hearts, or single jewels — and on loop 3, 5-snowball sets too!
  const sbY = stageGroundY + 0.82;
  if (snowballAmmo === 0) {
    spawnSnowballPickup(x, sbY, z, Math.random, getStageLoop(stageNum) >= 2 ? 5 : 1);
    return;
  }
  if (lives === 1 && Math.random() < 0.65) {
    spawnHeartDrop(x, z, Math.random() < 0.15);
    return;
  }
  const roll = Math.random();
  if (getStageLoop(stageNum) >= 2 && roll < 0.24) {
    spawnSnowballPickup(x, sbY, z, Math.random, 5);
  } else if (roll < 0.48) {
    spawnSnowballPickup(x, sbY, z, Math.random, 1);
  } else if (roll < 0.72 && lives < MAX_LIVES) {
    spawnHeartDrop(x, z, Math.random() < 0.12);
  } else {
    spawnSingleGemDrop(x, z);
  }
}

function showStageBanner(n) {
  if (stageLoad) {
    stageLoad.bannerStage = n; // shown once loading finishes
    return;
  }
  if (!stageBannerEl || !stageBannerTitleEl) return;
  stageBannerTitleEl.textContent = formatStage(n);
  stageBannerEl.classList.add('visible');
  clearTimeout(stageBannerTimer);
  stageBannerTimer = setTimeout(() => {
    stageBannerEl.classList.remove('visible');
  }, 3600);
}

// Starting the audio system takes a moment, so do it on the click or key press that starts play
// rather than on the first throw. (Browsers only allow audio after a user gesture.)
function warmUpAudio() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!orbAudioCtx) orbAudioCtx = new AudioCtx();
    if (orbAudioCtx.state === 'suspended') orbAudioCtx.resume();
  } catch {
    // Ignore audio errors
  }
}

function playGameSfx(kind) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!orbAudioCtx) orbAudioCtx = new AudioCtx();
    if (orbAudioCtx.state === 'suspended') orbAudioCtx.resume();
    const now = orbAudioCtx.currentTime;
    const osc = orbAudioCtx.createOscillator();
    const gain = orbAudioCtx.createGain();
    if (kind === 'throw') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.14);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    } else if (kind === 'hit') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.15);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    } else if (kind === 'hurt') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(180, now);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.35);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    } else if (kind === 'pickup') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(760, now);
      osc.frequency.exponentialRampToValueAtTime(1120, now + 0.1);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    } else if (kind === 'portal') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(260, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.45);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
    }
    osc.connect(gain);
    gain.connect(orbAudioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.55);
  } catch {
    // Ignore audio errors
  }
}

// ---------- Swirling Portal ----------
function createPortalSwirlMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv - 0.5;
        float r = length(p) * 2.0;
        float a = atan(p.y, p.x);
        float swirl = sin(a * 5.0 + r * 10.0 - uTime * 4.5) * 0.5 + 0.5;
        float swirl2 = sin(a * 3.0 - r * 7.0 + uTime * 3.0) * 0.5 + 0.5;
        vec3 col = mix(vec3(0.18, 0.45, 0.98), vec3(0.76, 0.24, 0.98), swirl);
        col = mix(col, vec3(0.35, 0.96, 0.92), swirl2 * 0.45 * (1.0 - r));
        float alpha = smoothstep(1.0, 0.72, r) * (0.72 + 0.25 * swirl);
        gl_FragColor = vec4(col * 1.4, alpha);
      }
    `,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
}

function spawnPortal() {
  if (activePortal) return;
  const px = isForestHutsStage ? 0 : 0;
  const pz = isBoardwalkStage
    ? 8.2
    : isFactoryStage
      ? 0
      : isCityStage
        ? -7.5
        : isForestHutsStage
          ? -5.5
          : isHotelStage
            ? 4.0
            : isTheaterStage
              ? 9.0
              : isModernStage
                ? 0
                : isMallStage
                  ? 10.0
                  : isAquariumStage
                    ? -15.5
                    : -8.5; // village square and tree farm
  const py = (isBoardwalkStage ? BOARDWALK_DECK_Y : 0) + 2.35;
  const pGroup = new THREE.Group();
  pGroup.position.set(px, py, pz);

  const ringMat = new THREE.MeshStandardMaterial({
    color: '#c084fc',
    emissive: '#a855f7',
    emissiveIntensity: 1.9,
    roughness: 0.2,
    metalness: 0.6,
  });
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.2, 16, 48), ringMat);
  pGroup.add(outerRing);

  const swirlMat = createPortalSwirlMaterial();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.68, 40), swirlMat);
  pGroup.add(disc);
  villageGroup.add(pGroup);

  activePortal = { group: pGroup, outerRing, swirlMat, x: px, z: pz, y: py };
  playGameSfx('portal');
  showOrbToast(
    isBoardwalkStage
      ? '🌀 All orbs found! A giant portal has opened by the Grand Christmas Tree!'
      : isFactoryStage
        ? '🌀 All orbs found! A giant portal has opened on the Factory Floor!'
        : isCityStage
          ? '🌀 All orbs found! A giant portal has opened in Central City Plaza!'
          : isForestHutsStage
            ? '🌀 All orbs found! A giant portal has opened at the Campfire Clearing!'
            : isHotelStage
              ? '🌀 All orbs found! A giant portal has opened in the Grand Hotel Lobby!'
              : isTheaterStage
                ? '🌀 All orbs found! A giant portal has opened in the Theater Lobby!'
                : isModernStage
                  ? '🌀 All orbs found! A giant portal has opened on Starlight Lane!'
                  : isMallStage
                    ? '🌀 All orbs found! A giant portal has opened by the Galleria Ice Rink!'
                    : isAquariumStage
                      ? '🌀 All orbs found! A giant portal has opened in the North Reef Gallery!'
                      : isTreeFarmStage
                        ? '🌀 All orbs found! A giant portal has opened behind the farm’s big tree!'
                        : '🌀 All orbs found! A giant portal has opened in Town Square!'
  );
}

// ---------- Enemies: Evil Robots (Sprite-Sheet Tank-Tread Design) & Evil Snowmen ----------
let _robotTreadTex = null;
function getRobotTreadTexture() {
  if (_robotTreadTex) return _robotTreadTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 64, 128);
  // Alternating ribbed silver & dark steel tank tread links
  for (let y = 0; y < 128; y += 16) {
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(2, y + 2, 60, 9);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(2, y + 11, 60, 5);
  }
  _robotTreadTex = new THREE.CanvasTexture(c);
  _robotTreadTex.colorSpace = THREE.SRGBColorSpace;
  _robotTreadTex.wrapS = THREE.RepeatWrapping;
  _robotTreadTex.wrapT = THREE.RepeatWrapping;
  _robotTreadTex.repeat.set(1, 3.2);
  _robotTreadTex.userData.shared = true;
  return _robotTreadTex;
}

function createRobotEnemy(x, z, rng) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);

  // Shiny brushed silver chassis matching the sprite sheet
  const silverMat = sharedMat({
    color: '#d8dee9',
    emissive: '#334155',
    emissiveIntensity: 0.16,
    metalness: 0.85,
    roughness: 0.2,
  });
  const darkMetalMat = sharedMat({
    color: '#1e293b',
    metalness: 0.65,
    roughness: 0.42,
  });
  const yellowMat = sharedMat({
    color: '#facc15',
    emissive: '#eab308',
    emissiveIntensity: 0.28,
    roughness: 0.45,
    metalness: 0.35,
  });
  const visorMat = sharedMat({
    color: '#ff2e2e',
    emissive: '#ef4444',
    emissiveIntensity: 2.3,
    roughness: 0.18,
  });
  const visorCenterMat = sharedMat({
    color: '#7f1d1d',
    emissive: '#991b1b',
    emissiveIntensity: 1.4,
    roughness: 0.25,
  });
  const treadMat = sharedMat({
    map: getRobotTreadTexture(),
    metalness: 0.55,
    roughness: 0.42,
  });

  // Blinking red/green antenna bulb material (unique per robot so they blink out of phase!)
  const blinkPhase = rng() * Math.PI * 2;
  const antMat = new THREE.MeshStandardMaterial({
    color: '#ef4444',
    emissive: '#ef4444',
    emissiveIntensity: 2.4,
    roughness: 0.2,
  });

  // 1. Twin animated tank treads (left & right) with rounded ends and 4 rotating road wheels
  const wheelMeshes = [];
  const treadW = 0.32;
  const treadH = 0.4;
  const treadLen = 1.05;
  const wheelGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.08, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  const endCapGeo = new THREE.CylinderGeometry(treadH * 0.5, treadH * 0.5, treadW, 12);
  endCapGeo.rotateZ(Math.PI / 2);

  for (const side of [-1, 1]) {
    const tx = side * 0.56;
    const tGroup = new THREE.Group();
    tGroup.position.set(tx, treadH * 0.5, 0);

    // Flat top/bottom scrolling tread belt box
    const beltBody = new THREE.Mesh(new THREE.BoxGeometry(treadW, treadH, treadLen), treadMat);
    beltBody.castShadow = true;
    tGroup.add(beltBody);

    // Rounded front & rear sprocket drums
    const capF = new THREE.Mesh(endCapGeo, treadMat);
    capF.position.z = treadLen * 0.5;
    const capB = new THREE.Mesh(endCapGeo, treadMat);
    capB.position.z = -treadLen * 0.5;
    tGroup.add(capF, capB);

    // 4 bright silver rotating road wheels along the outer face
    for (let wIdx = 0; wIdx < 4; wIdx++) {
      const wz = -treadLen * 0.42 + (wIdx / 3) * (treadLen * 0.84);
      const wheel = new THREE.Mesh(wheelGeo, silverMat);
      wheel.position.set(side * (treadW * 0.5 + 0.01), 0, wz);
      tGroup.add(wheel);
      wheelMeshes.push(wheel);
    }

    // Inner axle strut connecting tread to lower torso
    const axle = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.42), darkMetalMat);
    axle.position.set(-side * 0.18, 0.04, 0);
    tGroup.add(axle);

    g.add(tGroup);
  }

  // 2. Narrower brushed silver torso between the treads
  g.add(makeBox(0.68, 0.72, 0.56, silverMat, 0, 0.68, 0, true));

  // Front yellow ribbed cone/accordion vent (matches sprite sheet front & side profiles!)
  const ventRecess = makeBox(0.46, 0.46, 0.06, darkMetalMat, 0, 0.54, 0.27);
  g.add(ventRecess);
  for (let r = 0; r < 4; r++) {
    const rw = 0.42 - r * 0.085;
    const rib = makeBox(rw, 0.085, 0.1, yellowMat, 0, 0.37 + r * 0.105, 0.31);
    g.add(rib);
  }

  // Back recessed vent plate
  g.add(makeBox(0.36, 0.24, 0.06, darkMetalMat, 0, 0.46, -0.27));
  g.add(makeBox(0.28, 0.08, 0.08, silverMat, 0, 0.46, -0.29));

  // 3. Wider forward-projecting rectangular silver head (overhangs torso just like side sprites!)
  g.add(makeBox(0.84, 0.48, 0.94, silverMat, 0, 1.28, 0.2, true));

  // Glowing horizontal red visor on the front face + darker center bridge + slight side wrap
  g.add(makeBox(0.62, 0.15, 0.08, visorMat, 0, 1.28, 0.66));
  g.add(makeBox(0.18, 0.13, 0.095, visorCenterMat, 0, 1.28, 0.665));
  g.add(makeBox(0.06, 0.14, 0.32, visorMat, -0.42, 1.28, 0.48));
  g.add(makeBox(0.06, 0.14, 0.32, visorMat, 0.42, 1.28, 0.48));

  // 4. Thin black vertical antenna & blinking red/green bulb
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.38, 6), darkMetalMat);
  ant.position.set(0, 1.71, 0.05);
  const antTip = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), antMat);
  antTip.position.set(0, 1.94, 0.05);
  g.add(ant, antTip);

  villageGroup.add(g);
  const angle = rng() * Math.PI * 2;
  return {
    kind: 'robot',
    group: g,
    x,
    z,
    vx: Math.cos(angle),
    vz: Math.sin(angle),
    speed: 3.1,
    dirTimer: 2.0 + rng() * 2.5,
    hp: 2,
    hitFlash: 0,
    alive: true,
    radius: 0.72,
    hitHeight: 1.05,
    wheels: wheelMeshes,
    antMat,
    blinkPhase,
  };
}

function createRaccoonEnemy(x, z, rng) {
  const g = new THREE.Group();
  g.position.set(x, isBoardwalkStage ? BOARDWALK_DECK_Y : 0, z);
  const model = createRaccoonModel();
  g.add(model.mesh);
  villageGroup.add(g);

  const runPhase = rng() * Math.PI * 2;
  poseRaccoon(model, runPhase, false);
  const angle = rng() * Math.PI * 2;
  return {
    kind: 'raccoon',
    group: g,
    model,
    x,
    z,
    vx: Math.cos(angle),
    vz: Math.sin(angle),
    speed: 2.9,
    runSpeed: 4.55,
    dirTimer: 2.2 + rng() * 2.4,
    runPhase,
    carryingGift: null,
    hp: 2,
    hitFlash: 0,
    alive: true,
    radius: 0.62,
    hitHeight: 1.05,
  };
}

// ---------- Shooting Robot (Sprite-Sheet Cylindrical Turret Saucer Design) ----------
function createShooterRobotEnemy(x, z, rng) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const silverMat = sharedMat({ color: '#cbd5e1', roughness: 0.3, metalness: 0.78 });
  const darkMetalMat = sharedMat({ color: '#64748b', roughness: 0.38, metalness: 0.72 });
  const visorMat = new THREE.MeshStandardMaterial({
    color: '#ef4444',
    emissive: '#dc2626',
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const blackHoleMat = new THREE.MeshBasicMaterial({ color: '#09090b' });
  const yellowRingMat = new THREE.MeshBasicMaterial({ color: '#facc15' });
  const topLightMat = new THREE.MeshStandardMaterial({
    color: '#ef4444',
    emissive: '#ef4444',
    emissiveIntensity: 2.6,
    roughness: 0.15,
  });

  // Wide flat silver circular saucer/drum base
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.82, 0.44, 20), silverMat);
  base.position.y = 0.22;
  g.add(base);
  // Glowing red front visor bar on base
  const visor = makeBox(0.56, 0.12, 0.12, visorMat, 0, 0.24, 0.76, false, false);
  g.add(visor);
  // Vertical cylindrical turret on top
  const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.62, 16), darkMetalMat);
  turret.position.y = 0.74;
  g.add(turret);
  // Black circular cannon opening ringed in yellow facing forward (+Z)
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.18, 16), blackHoleMat);
  hole.position.set(0, 0.76, 0.34);
  g.add(hole);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.025, 8, 18), yellowRingMat);
  ring.position.set(0, 0.76, 0.345);
  g.add(ring);
  // Blinking red/green top disc light
  const topDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.05, 12), topLightMat);
  topDisc.position.y = 1.07;
  g.add(topDisc);

  villageGroup.add(g);
  const angle = rng() * Math.PI * 2;
  return {
    kind: 'shooterRobot',
    group: g,
    antMat: topLightMat,
    blinkPhase: rng() * Math.PI * 2,
    x,
    z,
    vx: Math.cos(angle),
    vz: Math.sin(angle),
    speed: 2.1,
    dirTimer: 2.2 + rng() * 2.2,
    shootState: 'moving', // 'moving' | 'aiming' | 'cooldown'
    shootTimer: 0,
    hp: 2,
    hitFlash: 0,
    alive: true,
    radius: 0.85,
    hitHeight: 0.75,
  };
}

// ---------- Shooting Evil Snowman (Catapult Snowball Launcher) ----------
function createShooterSnowmanEnemy(x, z, rng) {
  const sm = createSnowmanEnemy(x, z, rng);
  sm.kind = 'shooterSnowman';
  sm.hp = 2;
  sm.shootCooldown = 2.6 + rng() * 1.4;
  sm.launchAnim = 0;

  // Catapult arm holding a large snowball above the head/shoulders
  const armPivot = new THREE.Group();
  armPivot.position.set(0, 1.42, 0.1);
  const stickMat = sharedMat({ color: '#78350f', roughness: 0.85 });
  const armL = makeBox(0.08, 0.9, 0.08, stickMat, -0.48, 0.38, 0.18, false, false);
  const armR = makeBox(0.08, 0.9, 0.08, stickMat, 0.48, 0.38, 0.18, false, false);
  const heldBall = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 12, 10),
    sharedMat({ color: '#e0f2fe', emissive: '#93c5fd', emissiveIntensity: 0.45, roughness: 0.25 })
  );
  heldBall.position.set(0, 0.78, 0.24);
  armPivot.add(armL, armR, heldBall);
  sm.group.add(armPivot);
  sm.armPivot = armPivot;
  sm.heldBall = heldBall;
  return sm;
}

function launchEnemyArcProjectile(fromX, fromY, fromZ, toX, toY, toZ, colorHex) {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const dist = Math.max(2.0, Math.hypot(dx, dz));
  const flightTime = THREE.MathUtils.clamp(dist / 10.5, 0.65, 1.85);
  const gravity = 11.5;
  const vx = dx / flightTime;
  const vz = dz / flightTime;
  const vy = (toY - fromY + 0.5 * gravity * flightTime * flightTime) / flightTime;
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), mat);
  mesh.position.set(fromX, fromY, fromZ);
  villageGroup.add(mesh);
  enemyProjectiles.push({ mesh, mat, vx, vy, vz, gravity, life: flightTime + 1.5 });
}

function createSnowmanEnemy(x, z, rng) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const snowMat = sharedMat({ color: '#eef4fb', roughness: 0.85 });
  const coalMat = sharedMat({ color: '#0f172a', roughness: 0.7 });
  const eyeMat = sharedMat({ color: '#ff2e2e', emissive: '#dc2626', emissiveIntensity: 2.4, roughness: 0.2 });
  const carrotMat = sharedMat({ color: '#f97316', roughness: 0.65 });

  const s1 = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 10), snowMat);
  s1.position.y = 0.56;
  const s2 = new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 10), snowMat);
  s2.position.y = 1.36;
  const s3 = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), snowMat);
  s3.position.y = 1.98;
  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 6), eyeMat);
  eyeL.position.set(-0.11, 2.06, 0.27);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.11;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.28, 7), carrotMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 1.98, 0.36);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 12), coalMat);
  brim.position.y = 2.26;
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.42, 12), coalMat);
  hat.position.y = 2.48;
  g.add(s1, s2, s3, eyeL, eyeR, nose, brim, hat);

  villageGroup.add(g);
  const angle = rng() * Math.PI * 2;
  return {
    kind: 'snowman',
    group: g,
    x,
    z,
    vx: Math.cos(angle),
    vz: Math.sin(angle),
    speed: 2.35,
    chaseSpeed: 3.85,
    dirTimer: 2.5 + rng() * 2.5,
    wanderTimer: 0,
    hp: 1,
    hitFlash: 0,
    alive: true,
    radius: 0.65,
    hitHeight: 1.45,
  };
}

// ---------- Floating Glowing Snowball Weapon Pickups & Projectiles ----------
const _snowballGeo = new THREE.SphereGeometry(0.18, 12, 10);
const _electronGeo = new THREE.SphereGeometry(0.075, 10, 8);
const _orbitRingGeo = new THREE.TorusGeometry(0.42, 0.012, 6, 28);
const _snowballPickupMat = new THREE.MeshStandardMaterial({
  color: '#e0f2fe',
  emissive: '#38bdf8',
  emissiveIntensity: 1.3,
  roughness: 0.2,
});
const _electronMat = new THREE.MeshStandardMaterial({
  color: '#ffffff',
  emissive: '#7dd3fc',
  emissiveIntensity: 1.8,
  roughness: 0.15,
});
const _orbitRingMat = new THREE.MeshBasicMaterial({
  color: '#bae6fd',
  transparent: true,
  opacity: 0.4,
});
_snowballGeo.userData.shared = true;
_electronGeo.userData.shared = true;
_orbitRingGeo.userData.shared = true;
_snowballPickupMat.userData.shared = true;
_electronMat.userData.shared = true;
_orbitRingMat.userData.shared = true;

function spawnSnowballPickup(x, y, z, rng, value = 1) {
  const isAtom = value === 5;
  if (!isAtom) {
    const m = new THREE.Mesh(_snowballGeo, _snowballPickupMat);
    m.position.set(x, y, z);
    villageGroup.add(m);
    snowballPickups.push({ mesh: m, x, baseY: y, z, phase: rng() * Math.PI * 2, value: 1, orbits: null, collected: false });
    return;
  }

  // Classic atom-style 5-snowball pickup: 1 nucleus + 4 orbiting snowballs
  const g = new THREE.Group();
  g.position.set(x, y + 0.15, z);
  const nucleus = new THREE.Mesh(_snowballGeo, _snowballPickupMat);
  g.add(nucleus);

  const tilts = [
    [0.55, 0.0, 0.2],
    [-0.55, 0.9, 0.4],
    [0.95, 1.8, -0.3],
    [0.2, 2.5, 1.1],
  ];
  const orbits = [];
  for (let o = 0; o < 4; o++) {
    const orbitGroup = new THREE.Group();
    orbitGroup.rotation.set(tilts[o][0], tilts[o][1], tilts[o][2]);
    const ring = new THREE.Mesh(_orbitRingGeo, _orbitRingMat);
    orbitGroup.add(ring);
    const electron = new THREE.Mesh(_electronGeo, _electronMat);
    electron.position.set(0.42, 0, 0);
    orbitGroup.add(electron);
    g.add(orbitGroup);
    orbits.push({ electron, speed: 2.6 + o * 0.45, phase: o * 1.57 });
  }
  villageGroup.add(g);
  snowballPickups.push({ mesh: g, x, baseY: y + 0.15, z, phase: rng() * Math.PI * 2, value: 5, orbits, collected: false });
}

function getStageConfig(stage, rng) {
  const baseStage = getBaseStage(stage);
  stage = baseStage;
  if (stage === 1) {
    return { bg: 'pine-forest', tod: 'day', weather: 'snowing', robots: 3, snowmen: 0, orbCount: 10 };
  }
  if (stage === 2) {
    return { bg: 'pine-forest', tod: 'night', weather: 'snowing', robots: 5, snowmen: 0, orbCount: 15 };
  }
  if (stage === 3) {
    return {
      bg: 'pine-forest',
      tod: 'day',
      weather: 'clear',
      robots: 4,
      snowmen: 0,
      orbCount: 14,
      layout: 'boardwalk',
    };
  }
  if (stage === 4) {
    return {
      bg: 'pine-forest',
      tod: 'dusk',
      weather: 'raining',
      robots: 5,
      snowmen: 0,
      orbCount: 14,
      layout: 'boardwalk',
    };
  }
  if (stage === 5) {
    return {
      bg: 'pine-forest',
      tod: 'day',
      weather: 'clear',
      robots: 5,
      snowmen: 2,
      orbCount: 16,
      layout: 'factory',
      variant: 1,
    };
  }
  if (stage === 6) {
    return {
      bg: 'pine-forest',
      tod: 'night',
      weather: 'snowing',
      robots: 6,
      snowmen: 3,
      orbCount: 16,
      layout: 'factory',
      variant: 2,
    };
  }
  if (stage === 7) {
    return {
      bg: 'mountains',
      tod: 'dusk',
      weather: 'clear',
      robots: 6,
      snowmen: 3,
      orbCount: 18,
      layout: 'city',
    };
  }
  if (stage === 8) {
    return {
      bg: 'mountains',
      tod: 'night',
      weather: 'snowing',
      robots: 7,
      snowmen: 4,
      orbCount: 18,
      layout: 'city',
    };
  }
  if (stage === 9) {
    return {
      bg: 'pine-forest',
      tod: 'day',
      weather: 'clear',
      robots: 5,
      snowmen: 4,
      orbCount: 16,
      layout: 'forest-huts',
    };
  }
  if (stage === 10) {
    return {
      bg: 'pine-forest',
      tod: 'night',
      weather: 'foggy',
      robots: 6,
      snowmen: 5,
      orbCount: 16,
      layout: 'forest-huts',
    };
  }
  if (stage === 11) {
    return {
      bg: 'pine-forest',
      tod: 'day',
      weather: 'clear',
      robots: 5,
      snowmen: 4,
      orbCount: 16,
      layout: 'hotel',
    };
  }
  if (stage === 12) {
    return {
      bg: 'pine-forest',
      tod: 'night',
      weather: 'snowing',
      robots: 6,
      snowmen: 5,
      orbCount: 16,
      layout: 'hotel',
    };
  }
  if (stage === 13) {
    return {
      bg: 'mountains',
      tod: 'night',
      weather: 'clear',
      robots: 5,
      snowmen: 4,
      orbCount: 16,
      layout: 'theater',
    };
  }
  if (stage === 14) {
    return {
      bg: 'mountains',
      tod: 'night',
      weather: 'snowing',
      robots: 7,
      snowmen: 5,
      orbCount: 16,
      layout: 'theater',
    };
  }
  if (stage === 15) {
    return {
      bg: 'pine-forest',
      tod: 'night',
      weather: 'snowing',
      robots: 6,
      snowmen: 4,
      orbCount: 16,
      layout: 'modern-neighborhood',
    };
  }
  if (stage === 16) {
    return {
      bg: 'pine-forest',
      tod: 'dusk',
      weather: 'clear',
      robots: 7,
      snowmen: 5,
      orbCount: 16,
      layout: 'modern-neighborhood',
    };
  }
  if (stage === 17) {
    return {
      bg: 'pine-forest',
      tod: 'day',
      weather: 'clear',
      robots: 7,
      snowmen: 5,
      orbCount: 18,
      layout: 'mall',
    };
  }
  if (stage === 18) {
    return {
      bg: 'pine-forest',
      tod: 'night',
      weather: 'snowing',
      robots: 8,
      snowmen: 6,
      orbCount: 18,
      layout: 'mall',
    };
  }
  if (stage === 19) {
    return {
      bg: 'ocean-island',
      tod: 'day',
      weather: 'clear',
      robots: 7,
      snowmen: 5,
      orbCount: 20,
      layout: 'aquarium',
    };
  }
  if (stage === 21 || stage === 22) {
    const isNight = stage === 22;
    return {
      bg: 'pine-forest',
      tod: isNight ? 'night' : 'dusk',
      weather: isNight ? 'snowing' : 'clear',
      robots: isNight ? 9 : 8,
      snowmen: isNight ? 7 : 6,
      orbCount: 20,
      layout: 'tree-farm',
    };
  }
  if (stage === 20) {
    return {
      bg: 'ocean-island',
      tod: 'night',
      weather: 'clear',
      robots: 8,
      snowmen: 6,
      orbCount: 20,
      layout: 'aquarium',
    };
  }
  return {
    bg: null,
    tod: TOD_OPTIONS[Math.floor(rng() * TOD_OPTIONS.length)],
    weather: WEATHER_OPTIONS[Math.floor(rng() * WEATHER_OPTIONS.length)],
    robots: 1 + stage,
    snowmen: 1 + stage,
    orbCount: 17,
  };
}

const _powerSnowballMat = new THREE.MeshStandardMaterial({
  color: '#dbeafe',
  emissive: '#2563eb',
  emissiveIntensity: 2.2,
  roughness: 0.15,
});
_powerSnowballMat.userData.shared = true;

function setWeaponPowerup(slot) {
  activePowerups.tripleShot = slot === 'triple-shot';
  activePowerups.powerShot = slot === 'power-shot';
  activePowerups.rapidFire = slot === 'rapid-fire';
  activePowerups.scatterShot = slot === 'scatter-shot';
  updatePowerupsUI();
}

function throwSnowball() {
  if (stageLoad || isGameOver || isCheatsOpen || snowballAmmo <= 0) return;
  // Rapid Fire costs 0.25 snowballs per shot (4 shots = 1 snowball); others cost 1
  const cost = activePowerups.rapidFire ? 0.25 : 1;
  snowballAmmo = Math.max(0, Math.round((snowballAmmo - cost) * 100) / 100);
  updateAmmoUI();
  playGameSfx('throw');

  const isPower = activePowerups.powerShot;
  const isScatter = activePowerups.scatterShot;
  const speed = isPower ? 36 : activePowerups.rapidFire ? 27 : 22;
  const gravity = isPower ? 5.0 : 9.5;
  const life = isPower ? 3.2 : 2.2;
  const damage = isPower ? 2 : 1;
  const scale = isPower ? 1.15 : 0.85;
  const mat = isPower ? _powerSnowballMat : _snowballPickupMat;

  const spreadDeg = activePowerups.tripleShot ? [-22, 0, 22] : [0];
  const baseDir = new THREE.Vector3(0, 0, -1).applyEuler(camera.rotation).normalize();
  const upAxis = new THREE.Vector3(0, 1, 0);

  for (const deg of spreadDeg) {
    const dir = baseDir.clone().applyAxisAngle(upAxis, THREE.MathUtils.degToRad(deg));
    const m = new THREE.Mesh(_snowballGeo, mat);
    m.scale.setScalar(scale);
    m.position.set(
      camera.position.x + dir.x * 0.6,
      camera.position.y + dir.y * 0.6 - 0.08,
      camera.position.z + dir.z * 0.6
    );
    villageGroup.add(m);
    projectiles.push({
      mesh: m,
      vx: dir.x * speed,
      vy: dir.y * speed + (isPower ? 1.4 : 2.2),
      vz: dir.z * speed,
      gravity,
      damage,
      life,
      isPower,
      isScatter,
      isScatterChild: false,
      trailTimer: 0,
    });
  }
}

// The first use of an effect would freeze the game while its shader compiled, so one invisibly
// small sample of each is drawn during stage loading instead. The samples' materials are kept
// (never disposed), otherwise three.js would free the shaders between uses.
const _warmupGroup = new THREE.Group();
_warmupGroup.scale.setScalar(1e-5);
const _warmupKeys = new Set();
function addWarmupSample(key, makeObject) {
  if (_warmupKeys.has(key)) return;
  _warmupKeys.add(key);
  const o = makeObject();
  o.frustumCulled = false;
  _warmupGroup.add(o);
}

function collectWarmupSamples() {
  // Fading enemy debris: one sample per distinct kind of enemy material
  for (const e of enemies) {
    e.group.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh) return;
      const m = o.material;
      const key = `debris|${m.type}|${m.map ? m.map.colorSpace : ''}|${m.emissiveMap ? 1 : 0}|${m.side}|${m.flatShading}`;
      addWarmupSample(key, () => {
        const mat = m.clone();
        mat.transparent = true;
        return new THREE.Mesh(o.geometry.clone(), mat);
      });
    });
  }
  addWarmupSample('raccoon-fade', () => {
    const { mesh } = createRaccoonModel();
    mesh.material = createRaccoonFadeMaterial();
    return mesh;
  });
  addWarmupSample('gem', () => new THREE.Mesh(_gemGeo, createGemMaterial(GEM_COLORS[0])));
  addWarmupSample('heart', () => new THREE.Mesh(getHeartGeometry(), _redHeartMat));
  addWarmupSample('heart-gold', () => new THREE.Mesh(getHeartGeometry(), _goldHeartMat));
  addWarmupSample('portal', () => new THREE.Mesh(_gemGeo, createPortalSwirlMaterial()));
  addWarmupSample('trail', () => new THREE.Mesh(_snowballGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })));
  addWarmupSample('power-snowball', () => new THREE.Mesh(_snowballGeo, _powerSnowballMat));
  addWarmupSample('snowball', () => new THREE.Mesh(_snowballGeo, _snowballPickupMat));
  addWarmupSample('electron', () => new THREE.Mesh(_electronGeo, _electronMat));
  addWarmupSample('orbit', () => new THREE.Mesh(_orbitRingGeo, _orbitRingMat));
  for (const kind of POWERUP_KINDS) {
    addWarmupSample(`card-${kind}`, () => new THREE.Mesh(_cardGeo, createPowerupCardMaterial(kind)));
  }
  // Spark burst shared by enemy explosions and gift boxes
  addWarmupSample('sparks', () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3), 3));
    return new THREE.Points(geo, createSparkMaterial());
  });
}

// ---------- Stage Loading ----------
// Everything that would otherwise hitch the first time it is seen (Christmas trees, shaders,
// textures) is prepared here, spread over several frames so the loading bar keeps moving.
const loaderEl = document.getElementById('vh-loader');
const loaderFillEl = document.getElementById('vh-loader-fill');
const loaderTitleEl = document.getElementById('vh-loader-title');
const LOAD_BUDGET_MS = 14; // work per frame
const LOAD_COMPILE_TIMEOUT_MS = 10000;

function beginStageLoad() {
  if (stageLoad && stageLoad.phase !== 'trees') scene.remove(_warmupGroup);
  stageLoad = { phase: 'trees', trees: 0, materials: null, textures: null, started: 0, bannerStage: stageLoad ? stageLoad.bannerStage : 0 };
  if (loaderTitleEl) loaderTitleEl.textContent = `Loading ${formatStage(stageNum)}`;
  setLoadProgress(0);
}

function setLoadProgress(f) {
  if (loaderFillEl) loaderFillEl.style.transform = `scaleX(${f.toFixed(3)})`;
  if (loaderEl) {
    loaderEl.setAttribute('aria-valuenow', String(Math.round(f * 100)));
    // On the start menu, load quietly in the background
    loaderEl.classList.toggle('hidden', !stageLoad || !overlayEl.classList.contains('hidden'));
  }
}

function updateStageLoad() {
  const load = stageLoad;
  const t0 = performance.now();

  if (load.phase === 'trees') {
    const total = load.trees + pendingTrees.length;
    while (pendingTrees.length > 0 && performance.now() - t0 < LOAD_BUDGET_MS) {
      processTreeQueue();
      load.trees++;
    }
    setLoadProgress(total > 0 ? 0.4 * (load.trees / total) : 0.4);
    if (pendingTrees.length > 0) return;

    // Queue every shader the stage can need; the browser compiles them in the background
    collectWarmupSamples();
    camera.position.copy(playerPos);
    camera.rotation.set(pitch, yaw, 0);
    camera.updateMatrixWorld();
    camera.getWorldDirection(_warmupGroup.position).add(camera.position);
    scene.add(_warmupGroup);
    load.materials = [...renderer.compile(scene, camera)];
    load.started = performance.now();
    load.phase = 'shaders';
    return;
  }

  if (load.phase === 'shaders') {
    let ready = 0;
    for (const m of load.materials) {
      const program = renderer.properties.get(m).currentProgram;
      if (!program || program.isReady()) ready++;
    }
    const total = load.materials.length;
    setLoadProgress(0.4 + 0.4 * (total > 0 ? ready / total : 1));
    if (ready < total && performance.now() - load.started < LOAD_COMPILE_TIMEOUT_MS) return;

    const textures = new Set();
    for (const m of load.materials) {
      for (const tex of [m.map, m.emissiveMap]) if (tex && tex.image) textures.add(tex);
    }
    load.textures = [...textures];
    load.textureTotal = load.textures.length;
    load.phase = 'textures';
    return;
  }

  if (load.phase === 'textures') {
    while (load.textures.length > 0 && performance.now() - t0 < LOAD_BUDGET_MS) {
      renderer.initTexture(load.textures.pop());
    }
    setLoadProgress(0.8 + 0.15 * (1 - load.textures.length / Math.max(1, load.textureTotal)));
    if (load.textures.length === 0) load.phase = 'draw';
    return;
  }

  updateWeatherShelter();

  // Draw the whole stage once, including what is out of view or hidden by distance, so every
  // buffer and pipeline exists before play starts.
  const culled = [];
  const hidden = [];
  scene.traverse((o) => {
    if (o.frustumCulled) {
      o.frustumCulled = false;
      culled.push(o);
    }
  });
  for (const g of [...treeUpdaters.map((t) => t.group), ...fireplaceUpdaters.map((f) => f.fire.group)]) {
    if (!g.visible) {
      g.visible = true;
      hidden.push(g);
    }
  }
  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  for (const o of culled) o.frustumCulled = true;
  for (const g of hidden) g.visible = false;
  scene.remove(_warmupGroup);
  // Reading a pixel back makes the browser finish the work now rather than in the first live frame
  const gl = renderer.getContext();
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  renderer.shadowMap.needsUpdate = true;

  stageLoad = null;
  setLoadProgress(1);
  if (load.bannerStage) showStageBanner(load.bannerStage);
}

// A defeated raccoon stays in one piece: it bounces up, then fades out quickly
const RACCOON_FADE_START = 0.4;
const RACCOON_FADE_END = 1.0;
function createRaccoonDefeat(enemy) {
  const { model } = enemy;
  const holder = new THREE.Group();
  holder.position.copy(enemy.group.position);
  holder.rotation.y = enemy.group.rotation.y;
  model.mesh.material = createRaccoonFadeMaterial();
  holder.add(model.mesh); // moves it out of the hidden enemy group
  villageGroup.add(holder);
  return { holder, model, floorY: holder.position.y, vy: 5.4 };
}

function updateRaccoonDefeat(rd, age, dt) {
  rd.vy -= 15 * dt;
  rd.holder.position.y += rd.vy * dt;
  if (rd.holder.position.y < rd.floorY) {
    rd.holder.position.y = rd.floorY;
    rd.vy = Math.abs(rd.vy) * 0.4;
  }
  poseRaccoonDefeated(rd.model, Math.min(1, dt * 14));
  const fade = THREE.MathUtils.clamp((RACCOON_FADE_END - age) / (RACCOON_FADE_END - RACCOON_FADE_START), 0, 1);
  rd.model.mesh.material.opacity = fade;
  rd.model.mesh.castShadow = fade > 0.5;
  if (fade > 0) return true;
  villageGroup.remove(rd.holder);
  rd.model.mesh.material.dispose();
  rd.model.mesh.skeleton.dispose();
  return false;
}

function spawnEnemyExplosion(enemy) {
  const parts = [];
  const clonedMats = [];
  const worldPos = new THREE.Vector3();
  const worldQuat = new THREE.Quaternion();
  const worldScale = new THREE.Vector3();

  const raccoon = enemy.kind === 'raccoon' ? createRaccoonDefeat(enemy) : null;
  enemy.group.updateMatrixWorld(true);
  enemy.group.traverse((child) => {
    if (!child.isMesh || !child.geometry) return;
    child.getWorldPosition(worldPos);
    child.getWorldQuaternion(worldQuat);
    child.getWorldScale(worldScale);

    const mat = child.material.clone();
    mat.transparent = true;
    mat.opacity = 1.0;
    clonedMats.push(mat);

    const piece = new THREE.Mesh(child.geometry, mat);
    piece.position.copy(worldPos);
    piece.quaternion.copy(worldQuat);
    piece.scale.copy(worldScale);
    villageGroup.add(piece);

    const outX = worldPos.x - enemy.x;
    const outZ = worldPos.z - enemy.z;
    const ang = Math.atan2(outZ, outX) + (Math.random() - 0.5) * 1.4;
    const speed = 2.0 + Math.random() * 3.8;

    parts.push({
      mesh: piece,
      vx: Math.cos(ang) * speed,
      vy: 3.0 + Math.random() * 4.2,
      vz: Math.sin(ang) * speed,
      vrx: (Math.random() - 0.5) * 9.0,
      vry: (Math.random() - 0.5) * 9.0,
      vrz: (Math.random() - 0.5) * 9.0,
      floorY: stageGroundY + Math.max(0.08, (worldScale.y * 0.16)),
    });
  });

  // Light particles burst (glowing orange/gold for robots, frosty cyan/white for snowmen)
  const sparkCount = 48;
  const sparkPos = new Float32Array(sparkCount * 3);
  const sparkCol = new Float32Array(sparkCount * 3);
  const sparkVel = [];
  const palette = enemy.kind === 'robot'
    ? ['#fde047', '#fb923c', '#ef4444', '#ffffff']
    : ['#e0f2fe', '#38bdf8', '#a5f3fc', '#ffffff'];
  const tmpC = new THREE.Color();

  for (let i = 0; i < sparkCount; i++) {
    sparkPos[i * 3] = enemy.x + (Math.random() - 0.5) * 0.4;
    sparkPos[i * 3 + 1] = enemy.hitHeight + (Math.random() - 0.5) * 0.5;
    sparkPos[i * 3 + 2] = enemy.z + (Math.random() - 0.5) * 0.4;
    tmpC.set(palette[i % palette.length]).multiplyScalar(1.8);
    sparkCol[i * 3] = tmpC.r;
    sparkCol[i * 3 + 1] = tmpC.g;
    sparkCol[i * 3 + 2] = tmpC.b;

    const a = Math.random() * Math.PI * 2;
    const sp = 1.4 + Math.random() * 4.6;
    sparkVel.push({
      vx: Math.cos(a) * sp,
      vy: 1.8 + Math.random() * 4.8,
      vz: Math.sin(a) * sp,
    });
  }

  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkCol, 3));
  const sparkMat = createSparkMaterial();
  const sparkPts = new THREE.Points(sparkGeo, sparkMat);
  sparkPts.frustumCulled = false;
  villageGroup.add(sparkPts);

  explosions.push({
    parts,
    raccoon,
    clonedMats,
    sparkPts,
    sparkGeo,
    sparkMat,
    sparkPos,
    sparkVel,
    age: 0,
    duration: raccoon ? 2.6 : 5.0,
  });

  // Randomly drop a single snowball, Triple Shot powerup card, or Power Shot powerup card
  spawnEnemyDrop(enemy.x, enemy.z);
}

function damagePlayer() {
  if (isGameOver || invincibilityTimer > 0 || spawnGraceTimer > 0) return;
  lives = Math.max(0, lives - 1);
  invincibilityTimer = 2.6;
  updateHeartsUI();
  playGameSfx('hurt');
  if (damageVignetteEl) damageVignetteEl.classList.add('pulsing');

  if (lives <= 0) {
    isGameOver = true;
    mouseLookActive = false;
    if (isLocked && document.exitPointerLock) document.exitPointerLock();
    if (gameOverStatsEl) {
      gameOverStatsEl.textContent = `You reached ${formatStage(stageNum)} and collected ${totalOrbsCollectedRun} Cosmic Orbs.`;
    }
    if (gameOverEl) gameOverEl.classList.remove('hidden');
  }
}

// ---------- Stage 04: Woodland Boardwalk Lookout ----------
let _bwDeckTex = null;
let _bwRailTex = null;

function getBoardwalkTextures() {
  if (_bwDeckTex && _bwRailTex) return { deckTex: _bwDeckTex, railTex: _bwRailTex };

  // Weathered crosswise boardwalk planks (inspired by the woodland boardwalk photo)
  const dc = document.createElement('canvas');
  dc.width = 256;
  dc.height = 256;
  const dctx = dc.getContext('2d');
  dctx.fillStyle = '#8b7b66';
  dctx.fillRect(0, 0, 256, 256);
  const plankCount = 10;
  const ph = 256 / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const shade = (i % 3 === 0 ? -10 : i % 3 === 1 ? 6 : 0) + ((i * 17) % 9) - 4;
    const r = 138 + shade;
    const g = 122 + shade;
    const b = 102 + shade;
    dctx.fillStyle = `rgb(${r},${g},${b})`;
    dctx.fillRect(0, i * ph + 1, 256, ph - 2);
    // Subtle wood grain lines
    dctx.strokeStyle = `rgba(62, 46, 32, 0.22)`;
    dctx.lineWidth = 1;
    for (let s = 0; s < 3; s++) {
      const gy = i * ph + 4 + s * (ph * 0.28);
      dctx.beginPath();
      dctx.moveTo(0, gy);
      dctx.lineTo(256, gy + ((i + s) % 2 === 0 ? 1.5 : -1.5));
      dctx.stroke();
    }
    // Dark seam gap between planks
    dctx.fillStyle = '#3b2f24';
    dctx.fillRect(0, i * ph, 256, 2);
  }
  _bwDeckTex = new THREE.CanvasTexture(dc);
  _bwDeckTex.colorSpace = THREE.SRGBColorSpace;
  _bwDeckTex.wrapS = THREE.RepeatWrapping;
  _bwDeckTex.wrapT = THREE.RepeatWrapping;
  _bwDeckTex.repeat.set(1, 1);

  // Warm cedar slat rail grain
  const rc = document.createElement('canvas');
  rc.width = 256;
  rc.height = 64;
  const rctx = rc.getContext('2d');
  rctx.fillStyle = '#9c7d5e';
  rctx.fillRect(0, 0, 256, 64);
  for (let y = 0; y < 64; y += 6) {
    rctx.fillStyle = y % 12 === 0 ? 'rgba(60, 40, 22, 0.14)' : 'rgba(210, 185, 150, 0.10)';
    rctx.fillRect(0, y, 256, 3);
  }
  _bwRailTex = new THREE.CanvasTexture(rc);
  _bwRailTex.colorSpace = THREE.SRGBColorSpace;
  _bwRailTex.wrapS = THREE.RepeatWrapping;
  _bwRailTex.wrapT = THREE.RepeatWrapping;

  return { deckTex: _bwDeckTex, railTex: _bwRailTex };
}

function pointInsideSeg(px, pz, s, pad = 0) {
  const vx = s.x2 - s.x1;
  const vz = s.z2 - s.z1;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return false;
  const t = THREE.MathUtils.clamp(((px - s.x1) * vx + (pz - s.z1) * vz) / lenSq, 0, 1);
  const cx = s.x1 + vx * t;
  const cz = s.z1 + vz * t;
  const dist = Math.hypot(px - cx, pz - cz);
  return dist <= Math.max(0.15, s.halfW - pad);
}

function pointInsideWalkable(px, pz, w, pad = 0) {
  if (w.type === 'rect') {
    return Math.abs(px - w.x) <= w.halfW - pad && Math.abs(pz - w.z) <= w.halfD - pad;
  }
  return pointInsideSeg(px, pz, w, pad);
}

// Solid parts of the boardwalk: vertical capsules from (x1, z1) to (x2, z2) between heights y0 and
// y1 (posts have both ends in the same place). `slim` rails keep a small clearance because the
// walkable deck area already stops the player just short of them.
let boardwalkWalls = [];
const STAIR_STEP_UP = 0.9; // tallest rise the player can walk onto
const GAZEBO_FLOOR_RISE = 0.18;

function addBoardwalkWall(x1, z1, x2, z2, y0, y1, r, extra) {
  boardwalkWalls.push({ x1, z1, x2, z2, y0, y1, r, ...extra });
}

function distToWall(px, pz, w) {
  const vx = w.x2 - w.x1;
  const vz = w.z2 - w.z1;
  const lenSq = vx * vx + vz * vz;
  const t = lenSq > 1e-6 ? THREE.MathUtils.clamp(((px - w.x1) * vx + (pz - w.z1) * vz) / lenSq, 0, 1) : 0;
  return Math.hypot(px - w.x1 - vx * t, pz - w.z1 - vz * t);
}

// Would stepping from (px, pz) to (nx, nz) with feet at footY run into something solid?
function hitsBoardwalkWall(px, pz, nx, nz, footY, radius) {
  for (const w of boardwalkWalls) {
    if (footY >= w.y1 || footY + 1.75 <= w.y0) continue;
    if (w.stairBack && isOnStair(w.stairBack, px, pz)) continue;
    const d = distToWall(nx, nz, w);
    // Moving away is always allowed, so nobody can get stuck
    if (d < w.r + (w.slim ? 0.1 : radius) && d < distToWall(px, pz, w)) return true;
  }
  return false;
}

function isOnStair(w, x, z) {
  const vx = w.x2 - w.x1;
  const vz = w.z2 - w.z1;
  const len = Math.hypot(vx, vz);
  const along = ((x - w.x1) * vx + (z - w.z1) * vz) / len;
  const across = Math.abs((x - w.x1) * vz - (z - w.z1) * vx) / len;
  return along >= 0 && along <= len && across <= w.halfW;
}

function getBoardwalkFloorY(wx, wz, currentFootY) {
  // Check stairs first for smooth ramp climbing
  for (const w of boardwalkWalkables) {
    if (w.type !== 'stair') continue;
    const vx = w.x2 - w.x1;
    const vz = w.z2 - w.z1;
    const lenSq = vx * vx + vz * vz;
    if (lenSq < 1e-6) continue;
    const t = ((wx - w.x1) * vx + (wz - w.z1) * vz) / lenSq;
    if (t < -0.08 || t > 1.08) continue;
    const ct = THREE.MathUtils.clamp(t, 0, 1);
    const cx = w.x1 + vx * ct;
    const cz = w.z1 + vz * ct;
    if (Math.hypot(wx - cx, wz - cz) <= w.halfW + 0.15) {
      const rampY = w.y1 + (w.y2 - w.y1) * ct;
      if (rampY <= currentFootY + STAIR_STEP_UP) return rampY; // otherwise the player is underneath
    }
  }
  // Check elevated platforms next when player is at or near their height
  for (const w of boardwalkWalkables) {
    if (w.type !== 'rect' || !w.elevated) continue;
    if (Math.abs(wx - w.x) <= w.halfW + 0.15 && Math.abs(wz - w.z) <= w.halfD + 0.15) {
      if (currentFootY >= w.y - 0.9) return w.y;
    }
  }
  for (const gz of boardwalkGazebos) {
    if (Math.hypot(wx - gz.x, wz - gz.z) < gz.radius) return BOARDWALK_DECK_Y + GAZEBO_FLOOR_RISE;
  }
  return BOARDWALK_DECK_Y;
}

function addSlopedRail(parent, x1, y1, z1, x2, y2, z2, mats) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dz = z2 - z1;
  const horizLen = Math.hypot(dx, dz);
  const fullLen = Math.hypot(dx, dy, dz);
  if (fullLen < 0.15) return;

  const midX = (x1 + x2) * 0.5;
  const midZ = (z1 + z2) * 0.5;
  const yawAng = Math.atan2(dx, dz);
  const slopeAng = -Math.atan2(dy, horizLen);
  const midY = (y1 + y2) * 0.5;

  const g = new THREE.Group();
  g.position.set(midX, midY, midZ);
  g.rotation.order = 'YXZ';
  g.rotation.y = yawAng;

  // 3 sloped cedar slats following the stair pitch
  const slatHeights = [0.24, 0.52, 0.80];
  for (const sh of slatHeights) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.10, fullLen + 0.08), mats.rail);
    slat.position.y = sh;
    slat.rotation.x = slopeAng;
    slat.castShadow = true;
    g.add(slat);
  }
  // Continuous sloped flat cap handrail
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.065, fullLen + 0.16), mats.cap);
  cap.position.y = 1.07;
  cap.rotation.x = slopeAng;
  cap.castShadow = true;
  g.add(cap);

  parent.add(g);
}

function addRailSegment(parent, x1, z1, x2, z2, deckY, mats, addStartPost = true, slim = false) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.15) return;
  const { x: ox, y: oy, z: oz } = parent.position;
  addBoardwalkWall(ox + x1, oz + z1, ox + x2, oz + z2, oy + deckY - 0.1, oy + deckY + 1.1, 0.05, { slim });
  const mx = (x1 + x2) * 0.5;
  const mz = (z1 + z2) * 0.5;
  const yawAng = Math.atan2(dx, dz);

  const g = new THREE.Group();
  g.position.set(mx, deckY, mz);
  g.rotation.y = yawAng;

  // 3 horizontal cedar slats (matching photo)
  const slatHeights = [0.24, 0.52, 0.80];
  for (const sh of slatHeights) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.10, len + 0.04), mats.rail);
    slat.position.y = sh;
    slat.castShadow = true;
    g.add(slat);
  }
  // Flat wide cap handrail
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.065, len + 0.12), mats.cap);
  cap.position.y = 1.07;
  cap.castShadow = true;
  g.add(cap);

  if (addStartPost) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.12, 0.13), mats.post);
    post.position.set(0, 0.52, -len * 0.5);
    post.castShadow = true;
    g.add(post);
  }
  parent.add(g);
}

function addTrailLamp(parent, x, deckY, z, mats) {
  const g = new THREE.Group();
  g.position.set(x, deckY, z);
  const pole = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.7, 0.09), mats.lampPole);
  pole.position.y = 1.35;
  g.add(pole);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.42), mats.lampPole);
  arm.position.set(0, 2.68, 0.16);
  g.add(arm);
  const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.2), mats.lampGlow);
  bulb.position.set(0, 2.62, 0.26);
  g.add(bulb);
  parent.add(g);
  addBoardwalkWall(x, z, x, z, deckY, deckY + 2.7, 0.07);
  registerLightFixture(x, deckY + 2.52, z + 0.26, '#ffd28a', 9.5, 16);
}

function buildWoodGazebo(parent, x, deckY, z, radius, mats) {
  const g = new THREE.Group();
  g.position.set(x, deckY, z);
  const sides = 6;
  const postH = 3.2;

  // Slightly raised octagonal floor deck
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(radius + 0.2, radius + 0.3, 0.2, sides),
    mats.deck
  );
  base.position.y = 0.08;
  base.receiveShadow = true;
  g.add(base);

  // Timber posts & railings (leave 2 opposite openings for easy entry/exit)
  const postAngles = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + Math.PI / 6;
    postAngles.push(a);
    const px = Math.cos(a) * radius;
    const pz = Math.sin(a) * radius;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, postH, 0.18), mats.post);
    post.position.set(px, 0.16 + postH * 0.5, pz);
    post.castShadow = true;
    g.add(post);
    addBoardwalkWall(x + px, z + pz, x + px, z + pz, deckY, deckY + postH, 0.11);
  }
  for (let i = 0; i < sides; i++) {
    if (i === 1 || i === 4) continue; // open walkways on two sides
    const a1 = postAngles[i];
    const a2 = postAngles[(i + 1) % sides];
    addRailSegment(
      g,
      Math.cos(a1) * radius,
      Math.sin(a1) * radius,
      Math.cos(a2) * radius,
      Math.sin(a2) * radius,
      0.16,
      mats,
      false
    );
  }

  // Fascia ring & sloped cedar shingle roof
  const roofY = 0.16 + postH;
  const fascia = new THREE.Mesh(
    new THREE.CylinderGeometry(radius + 0.45, radius + 0.45, 0.22, sides),
    mats.cap
  );
  fascia.position.y = roofY + 0.08;
  g.add(fascia);

  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(radius + 0.85, 2.25, sides),
    mats.roof
  );
  roof.position.y = roofY + 1.25;
  roof.castShadow = true;
  g.add(roof);

  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.55, 8), mats.cap);
  finial.position.y = roofY + 2.55;
  g.add(finial);

  // Warm hanging lantern inside
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.65, 6), mats.lampPole);
  cord.position.y = roofY - 0.2;
  g.add(cord);
  const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), mats.lampGlow);
  lantern.position.y = roofY - 0.58;
  g.add(lantern);
  registerLightFixture(x, deckY + roofY - 0.65, z, '#ffcf66', 12.0, 18);

  parent.add(g);
  boardwalkGazebos.push({ x, z, radius });
}

function buildWoodStairwayToPlatform(parent, platX, platZ, platHalfW, platHalfD, baseY, topY, stairDir, mats) {
  // Elevated platform deck
  const platGeo = new THREE.BoxGeometry(platHalfW * 2, 0.22, platHalfD * 2);
  const plat = new THREE.Mesh(platGeo, mats.deck);
  plat.position.set(platX, topY - 0.11, platZ);
  plat.castShadow = true;
  plat.receiveShadow = true;
  parent.add(plat);

  // Corner support pilings under platform
  const pH = topY - 0.15;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pile = new THREE.Mesh(new THREE.BoxGeometry(0.26, pH, 0.26), mats.post);
      pile.position.set(platX + sx * (platHalfW - 0.35), pH * 0.5, platZ + sz * (platHalfD - 0.35));
      pile.castShadow = true;
      parent.add(pile);
      const { x: px, z: pz } = pile.position;
      addBoardwalkWall(px, pz, px, pz, 0, pH, 0.16);
    }
  }

  // Stair geometry & walkable ramp
  const stairHalfW = 1.45;
  const stairRun = 4.6;
  let sx1 = platX;
  let sz1 = platZ;
  let sx2 = platX;
  let sz2 = platZ;

  if (stairDir === 'south') {
    sx1 = platX; sz1 = platZ + platHalfD + stairRun;
    sx2 = platX; sz2 = platZ + platHalfD;
  } else if (stairDir === 'west') {
    sx1 = platX - platHalfW - stairRun; sz1 = platZ;
    sx2 = platX - platHalfW; sz2 = platZ;
  } else if (stairDir === 'east') {
    sx1 = platX + platHalfW + stairRun; sz1 = platZ;
    sx2 = platX + platHalfW; sz2 = platZ;
  }

  const stepCount = 10;
  const dx = sx2 - sx1;
  const dz = sz2 - sz1;
  const yawAng = Math.atan2(dx, dz);
  for (let i = 0; i < stepCount; i++) {
    const t = (i + 0.5) / stepCount;
    const tx = sx1 + dx * t;
    const tz = sz1 + dz * t;
    const ty = baseY + (topY - baseY) * ((i + 1) / stepCount);
    const tread = new THREE.Mesh(new THREE.BoxGeometry(stairHalfW * 2, 0.14, stairRun / stepCount + 0.12), mats.deck);
    tread.position.set(tx, ty - 0.07, tz);
    tread.rotation.y = yawAng;
    tread.castShadow = true;
    tread.receiveShadow = true;
    parent.add(tread);

    // Side stringer posts every few steps
    if (i % 3 === 0 || i === stepCount - 1) {
      const pxPerp = Math.cos(yawAng) * (stairHalfW + 0.06);
      const pzPerp = -Math.sin(yawAng) * (stairHalfW + 0.06);
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.05, 0.11), mats.post);
        post.position.set(tx + side * pxPerp, ty + 0.45, tz + side * pzPerp);
        parent.add(post);
      }
    }
  }

  // Continuous sloped railings running cleanly up both sides of the stairs
  const stairYaw = Math.atan2(dx, dz);
  const stairPerpX = Math.cos(stairYaw) * (stairHalfW + 0.04);
  const stairPerpZ = -Math.sin(stairYaw) * (stairHalfW + 0.04);
  for (const side of [-1, 1]) {
    const bx = sx1 + side * stairPerpX;
    const bz = sz1 + side * stairPerpZ;
    const tx = sx2 + side * stairPerpX;
    const tz = sz2 + side * stairPerpZ;
    addSlopedRail(parent, bx, baseY, bz, tx, topY, tz, mats);
    // Bottom & top anchor posts
    const botPost = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.12, 0.13), mats.post);
    botPost.position.set(bx, baseY + 0.52, bz);
    botPost.castShadow = true;
    parent.add(botPost);
    const topPost = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.12, 0.13), mats.post);
    topPost.position.set(tx, topY + 0.52, tz);
    topPost.castShadow = true;
    parent.add(topPost);
  }

  // Register walkable stair ramp & elevated deck
  const stairWalk = { type: 'stair', x1: sx1, z1: sz1, x2: sx2, z2: sz2, halfW: stairHalfW, y1: baseY, y2: topY };
  const platWalk = { type: 'rect', x: platX, z: platZ, halfW: platHalfW, halfD: platHalfD, y: topY, elevated: true };
  boardwalkWalkables.push(stairWalk, platWalk);

  // The stairs are solid from the sides (up to the handrail) and from behind
  for (const side of [-1, 1]) {
    addBoardwalkWall(
      sx1 + side * stairPerpX, sz1 + side * stairPerpZ, sx2 + side * stairPerpX, sz2 + side * stairPerpZ,
      baseY - 0.1, topY + 1.1, 0.06
    );
  }
  addBoardwalkWall(
    sx2 - stairPerpX, sz2 - stairPerpZ, sx2 + stairPerpX, sz2 + stairPerpZ,
    baseY - 0.1, topY - 0.6, 0.06, { stairBack: stairWalk }
  );

  // Railings around the elevated platform with exact stair opening (zero gaps!)
  const edges = [
    [platX - platHalfW, platZ - platHalfD, platX + platHalfW, platZ - platHalfD],
    [platX + platHalfW, platZ - platHalfD, platX + platHalfW, platZ + platHalfD],
    [platX + platHalfW, platZ + platHalfD, platX - platHalfW, platZ + platHalfD],
    [platX - platHalfW, platZ + platHalfD, platX - platHalfW, platZ - platHalfD],
  ];
  for (const [ex1, ez1, ex2, ez2] of edges) {
    const segLen = Math.hypot(ex2 - ex1, ez2 - ez1);
    const sampleCount = Math.max(10, Math.ceil(segLen * 6));
    const gaps = [];
    let inGap = false;
    let gapStart = 0;
    for (let sIdx = 0; sIdx <= sampleCount; sIdx++) {
      const t = sIdx / sampleCount;
      const px = ex1 + (ex2 - ex1) * t;
      const pz = ez1 + (ez2 - ez1) * t;
      const open = Math.hypot(px - sx2, pz - sz2) < stairHalfW - 0.04;
      if (open && !inGap) {
        inGap = true;
        gapStart = t;
      } else if (!open && inGap) {
        inGap = false;
        gaps.push([gapStart, t]);
      }
    }
    if (inGap) gaps.push([gapStart, 1]);

    const runs = [];
    let cursor = 0;
    for (const [gs, ge] of gaps) {
      if (gs - cursor > 0.015) runs.push([cursor, gs]);
      cursor = ge;
    }
    if (1 - cursor > 0.015) runs.push([cursor, 1]);

    for (const [rs, re] of runs) {
      const rx1 = ex1 + (ex2 - ex1) * rs;
      const rz1 = ez1 + (ez2 - ez1) * rs;
      const rx2 = ex1 + (ex2 - ex1) * re;
      const rz2 = ez1 + (ez2 - ez1) * re;
      const runLen = Math.hypot(rx2 - rx1, rz2 - rz1);
      const bays = Math.max(1, Math.round(runLen / 2.2));
      for (let b = 0; b < bays; b++) {
        const bt1 = b / bays;
        const bt2 = (b + 1) / bays;
        addRailSegment(
          parent,
          rx1 + (rx2 - rx1) * bt1,
          rz1 + (rz2 - rz1) * bt1,
          rx1 + (rx2 - rx1) * bt2,
          rz1 + (rz2 - rz1) * bt2,
          topY,
          mats,
          true
        );
      }
      const endPost = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.12, 0.13), mats.post);
      endPost.position.set(rx2, topY + 0.52, rz2);
      endPost.castShadow = true;
      parent.add(endPost);
    }
  }

  // Warm corner lamp on elevated platform
  addTrailLamp(parent, platX + platHalfW - 0.5, topY, platZ - platHalfD + 0.5, mats);
}

function buildWoodlandTrees(parent, rng) {
  const dummy = new THREE.Object3D();
  const leafCoords = [];
  const pineCoords = [];
  const bushCoords = [];

  for (let i = 0; i < 240; i++) {
    const tx = (rng() - 0.5) * 126;
    const tz = (rng() - 0.5) * 108;
    // Keep clear of all boardwalks and decks (with tight lush framing right next to railings)
    let onPath = false;
    for (const w of boardwalkWalkables) {
      if (pointInsideWalkable(tx, tz, w, -2.1)) {
        onPath = true;
        break;
      }
    }
    if (onPath) continue;
    const sc = 0.8 + rng() * 0.85;
    if (rng() < 0.62) {
      leafCoords.push([tx, tz, sc, rng()]);
    } else {
      pineCoords.push([tx, tz, sc]);
    }
  }
  for (let i = 0; i < 160; i++) {
    const bx = (rng() - 0.5) * 116;
    const bz = (rng() - 0.5) * 98;
    let onPath = false;
    for (const w of boardwalkWalkables) {
      if (pointInsideWalkable(bx, bz, w, -1.25)) {
        onPath = true;
        break;
      }
    }
    if (!onPath) bushCoords.push([bx, bz, 0.7 + rng() * 0.75]);
  }

  // Tall deciduous woodland trees (autumn/olive/russet tones like photo)
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.30, 5.4, 7);
  const trunkMat = sharedMat({ color: '#4a3b2c', roughness: 0.94 });
  const canopyGeo = new THREE.DodecahedronGeometry(1.9, 1);
  const canopyMat = sharedMat({ color: '#5c6b3b', roughness: 0.9 });
  const russetMat = sharedMat({ color: '#8a5a36', roughness: 0.9 });

  const leafTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, leafCoords.length);
  const leafC1 = new THREE.InstancedMesh(canopyGeo, canopyMat, Math.ceil(leafCoords.length * 0.65));
  const leafC2 = new THREE.InstancedMesh(canopyGeo, russetMat, leafCoords.length - Math.ceil(leafCoords.length * 0.65));
  let i1 = 0;
  let i2 = 0;
  leafCoords.forEach(([tx, tz, sc, pick], i) => {
    dummy.rotation.set(0, pick * Math.PI * 2, 0);
    dummy.scale.setScalar(sc);
    dummy.position.set(tx, 2.7 * sc, tz);
    dummy.updateMatrix();
    leafTrunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, 5.4 * sc, tz);
    dummy.scale.set(sc * 1.15, sc * 0.9, sc * 1.15);
    dummy.updateMatrix();
    if (i1 < leafC1.count && pick < 0.65) {
      leafC1.setMatrixAt(i1++, dummy.matrix);
    } else if (i2 < leafC2.count) {
      leafC2.setMatrixAt(i2++, dummy.matrix);
    } else if (i1 < leafC1.count) {
      leafC1.setMatrixAt(i1++, dummy.matrix);
    }
  });
  leafTrunks.instanceMatrix.needsUpdate = true;
  leafC1.instanceMatrix.needsUpdate = true;
  leafC2.instanceMatrix.needsUpdate = true;
  parent.add(leafTrunks, leafC1, leafC2);

  // Evergreen pines mixed in
  const pTrunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.8, 7);
  const cone1Geo = new THREE.ConeGeometry(1.7, 3.6, 7);
  const cone2Geo = new THREE.ConeGeometry(1.2, 2.8, 7);
  const pineMat = sharedMat({ color: '#1f4a33', roughness: 0.88 });
  const pTrunks = new THREE.InstancedMesh(pTrunkGeo, trunkMat, pineCoords.length);
  const pc1 = new THREE.InstancedMesh(cone1Geo, pineMat, pineCoords.length);
  const pc2 = new THREE.InstancedMesh(cone2Geo, pineMat, pineCoords.length);
  pineCoords.forEach(([tx, tz, sc], i) => {
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(sc);
    dummy.position.set(tx, 0.9 * sc, tz);
    dummy.updateMatrix();
    pTrunks.setMatrixAt(i, dummy.matrix);
    dummy.position.set(tx, 3.0 * sc, tz);
    dummy.updateMatrix();
    pc1.setMatrixAt(i, dummy.matrix);
    dummy.position.set(tx, 4.9 * sc, tz);
    dummy.updateMatrix();
    pc2.setMatrixAt(i, dummy.matrix);
  });
  pTrunks.instanceMatrix.needsUpdate = true;
  pc1.instanceMatrix.needsUpdate = true;
  pc2.instanceMatrix.needsUpdate = true;
  parent.add(pTrunks, pc1, pc2);

  // Undergrowth bushes lining the boardwalk
  const bushGeo = new THREE.DodecahedronGeometry(0.95, 0);
  const bushMat = sharedMat({ color: '#3b4a2b', roughness: 0.95 });
  const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushCoords.length);
  bushCoords.forEach(([bx, bz, sc], i) => {
    dummy.rotation.set(0, i * 0.9, 0);
    dummy.scale.set(sc * 1.2, sc * 0.72, sc * 1.2);
    dummy.position.set(bx, 0.45 * sc, bz);
    dummy.updateMatrix();
    bushes.setMatrixAt(i, dummy.matrix);
  });
  bushes.instanceMatrix.needsUpdate = true;
  parent.add(bushes);
}

function buildStage04Boardwalk(seed, rng, stageCfg) {
  isBoardwalkStage = true;
  stageGroundY = BOARDWALK_DECK_Y;
  boardwalkWalkables = [];
  boardwalkObstacles = [];
  boardwalkWalls = [];
  boardwalkGazebos = [];
  boardwalkTreePos = { x: 0, z: 1.5 };

  const { deckTex, railTex } = getBoardwalkTextures();
  const mats = {
    deck: sharedMat({ map: deckTex, color: '#d8cbb8', roughness: 0.92 }),
    rail: sharedMat({ map: railTex, color: '#c4ab8a', roughness: 0.88 }),
    cap: sharedMat({ color: '#4d3c2d', roughness: 0.82 }),
    post: sharedMat({ color: '#7c5d3f', roughness: 0.9 }),
    roof: sharedMat({ color: '#5c3c28', roughness: 0.86 }),
    lampPole: sharedMat({ color: '#1f2937', metalness: 0.65, roughness: 0.4 }),
    lampGlow: sharedMat({ color: '#fff4cf', emissive: '#ffcf66', emissiveIntensity: 1.6 }),
  };

  // Earthy woodland floor covering the snow ground
  const forestFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(170, 170),
    sharedMat({ color: '#2d261c', roughness: 0.98 })
  );
  forestFloor.rotation.x = -Math.PI / 2;
  forestFloor.position.y = 0.04;
  forestFloor.receiveShadow = true;
  villageGroup.add(forestFloor);

  // Define the 5 open wooden scenic lookout decks
  const decks = [
    { id: 'entry', x: 0, z: 32, halfW: 7, halfD: 5.5 },
    { id: 'center', x: 0, z: 1.5, halfW: 11, halfD: 9.5 },
    { id: 'west', x: -30, z: -6, halfW: 8.5, halfD: 8.5 },
    { id: 'east', x: 30, z: -6, halfW: 8.5, halfD: 8.5 },
    { id: 'north', x: 0, z: -30.5, halfW: 13.0, halfD: 8.0 },
  ];

  // Register deck walkables first
  for (const d of decks) {
    boardwalkWalkables.push({
      type: 'rect',
      x: d.x,
      z: d.z,
      halfW: d.halfW,
      halfD: d.halfD,
      y: BOARDWALK_DECK_Y,
    });
  }

  // Build crisp, straight wooden boardwalk paths connecting the lookout decks
  const pathDefs = [
    // South Entry -> Central Grand Tree Lookout (straight N-S)
    { halfW: 1.9, x1: 0, z1: 26.8, x2: 0, z2: 10.7 },
    // Center -> West Gazebo Lookout (straight E-W)
    { halfW: 1.75, x1: -10.7, z1: -1.5, x2: -21.8, z2: -1.5 },
    // Center -> East High-Platform Lookout (straight E-W)
    { halfW: 1.75, x1: 10.7, z1: -1.5, x2: 21.8, z2: -1.5 },
    // Center -> North Scenic Overlook (straight N-S)
    { halfW: 1.75, x1: 0, z1: -7.7, x2: 0, z2: -22.8 },
    // Outer loop: West Gazebo -> North Overlook (connects cleanly to North south-west edge)
    { halfW: 1.6, x1: -22.2, z1: -14.2, x2: -9.5, z2: -22.6 },
    // Outer loop: East High-Platform -> North Overlook (connects cleanly to North south-east edge)
    { halfW: 1.6, x1: 22.2, z1: -14.2, x2: 9.5, z2: -22.6 },
  ];

  const pathSegs = [];
  for (const pd of pathDefs) {
    const dx = pd.x2 - pd.x1;
    const dz = pd.z2 - pd.z1;
    const totalLen = Math.hypot(dx, dz);
    const yawAng = Math.atan2(dx, dz);
    const mx = (pd.x1 + pd.x2) * 0.5;
    const mz = (pd.z1 + pd.z2) * 0.5;

    const segWalk = { type: 'seg', x1: pd.x1, z1: pd.z1, x2: pd.x2, z2: pd.z2, halfW: pd.halfW, y: BOARDWALK_DECK_Y };
    boardwalkWalkables.push(segWalk);
    pathSegs.push(segWalk);

    // Single continuous straight plank slab lowered by 0.014m below decks to eliminate z-fighting
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(pd.halfW * 2, 0.18, totalLen + 0.3),
      mats.deck
    );
    slab.position.set(mx, BOARDWALK_DECK_Y - 0.104, mz);
    slab.rotation.y = yawAng;
    slab.receiveShadow = true;
    villageGroup.add(slab);

    // Independent per-side railing clipping against decks:
    // guarantees 100% continuous railings with zero gaps and zero overhang into decks!
    const rx = Math.cos(yawAng) * (pd.halfW - 0.05);
    const rz = -Math.sin(yawAng) * (pd.halfW - 0.05);
    const pxPerp = Math.cos(yawAng) * (pd.halfW - 0.25);
    const pzPerp = -Math.sin(yawAng) * (pd.halfW - 0.25);

    const isInsideAnyDeck = (px, pz, margin = 0.02) =>
      decks.some((d) => Math.abs(px - d.x) < d.halfW - margin && Math.abs(pz - d.z) < d.halfD - margin);

    // Support pilings along the bridge
    const pileCount = Math.max(2, Math.round(totalLen / 4.2));
    for (let p = 1; p < pileCount; p++) {
      const pt = p / pileCount;
      const bx = pd.x1 + dx * pt;
      const bz = pd.z1 + dz * pt;
      if (isInsideAnyDeck(bx, bz, -0.2)) continue;
      for (const side of [-1, 1]) {
        const pile = new THREE.Mesh(new THREE.BoxGeometry(0.18, BOARDWALK_DECK_Y, 0.18), mats.post);
        pile.position.set(bx + side * pxPerp, BOARDWALK_DECK_Y * 0.5 - 0.08, bz + side * pzPerp);
        villageGroup.add(pile);
      }
    }

    for (const side of [-1, 1]) {
      const lx1 = pd.x1 + side * rx;
      const lz1 = pd.z1 + side * rz;
      const lx2 = pd.x2 + side * rx;
      const lz2 = pd.z2 + side * rz;

      // Sample finely along this rail line to clip cleanly at every deck boundary
      const sampleCount = Math.max(24, Math.ceil(totalLen * 8));
      const runs = [];
      let inRun = false;
      let runStart = 0;
      for (let sIdx = 0; sIdx <= sampleCount; sIdx++) {
        const t = sIdx / sampleCount;
        const px = lx1 + (lx2 - lx1) * t;
        const pz = lz1 + (lz2 - lz1) * t;
        const outside = !isInsideAnyDeck(px, pz, 0.0);
        if (outside && !inRun) {
          inRun = true;
          runStart = t;
        } else if (!outside && inRun) {
          inRun = false;
          runs.push([runStart, t]);
        }
      }
      if (inRun) runs.push([runStart, 1]);

      for (const [rs, re] of runs) {
        const rx1 = lx1 + (lx2 - lx1) * rs;
        const rz1 = lz1 + (lz2 - lz1) * rs;
        const rx2 = lx1 + (lx2 - lx1) * re;
        const rz2 = lz1 + (lz2 - lz1) * re;
        const runLen = Math.hypot(rx2 - rx1, rz2 - rz1);
        if (runLen < 0.2) continue;
        const bays = Math.max(1, Math.round(runLen / 2.4));
        for (let b = 0; b < bays; b++) {
          const bt1 = b / bays;
          const bt2 = (b + 1) / bays;
          const bx1 = rx1 + (rx2 - rx1) * bt1;
          const bz1 = rz1 + (rz2 - rz1) * bt1;
          const bx2 = rx1 + (rx2 - rx1) * bt2;
          const bz2 = rz1 + (rz2 - rz1) * bt2;
          addRailSegment(villageGroup, bx1, bz1, bx2, bz2, BOARDWALK_DECK_Y, mats, true, true);

          // Trail lamps strictly outside the outer rail edge (never in the path!)
          if (side === -1 && b > 0 && b < bays && b % 3 === 1) {
            const lampX = bx1 - Math.cos(yawAng) * 0.24;
            const lampZ = bz1 + Math.sin(yawAng) * 0.24;
            if (!isInsideAnyDeck(lampX, lampZ, -0.8)) {
              addTrailLamp(villageGroup, lampX, BOARDWALK_DECK_Y, lampZ, mats);
            }
          }
        }
        // Flush end post right where this rail meets the deck edge
        const endPost = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.12, 0.13), mats.post);
        endPost.position.set(rx2, BOARDWALK_DECK_Y + 0.52, rz2);
        endPost.castShadow = true;
        villageGroup.add(endPost);
      }
    }
  }

  // Build the 5 open wooden lookout decks + automatic rail openings where boardwalks join
  for (const d of decks) {
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(d.halfW * 2, 0.2, d.halfD * 2),
      mats.deck
    );
    slab.position.set(d.x, BOARDWALK_DECK_Y - 0.1, d.z);
    slab.receiveShadow = true;
    villageGroup.add(slab);

    // Corner deck pilings
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pile = new THREE.Mesh(new THREE.BoxGeometry(0.24, BOARDWALK_DECK_Y, 0.24), mats.post);
        pile.position.set(d.x + sx * (d.halfW - 0.35), BOARDWALK_DECK_Y * 0.5 - 0.06, d.z + sz * (d.halfD - 0.35));
        villageGroup.add(pile);
      }
    }

    const edges = [
      [d.x - d.halfW, d.z - d.halfD, d.x + d.halfW, d.z - d.halfD],
      [d.x + d.halfW, d.z - d.halfD, d.x + d.halfW, d.z + d.halfD],
      [d.x + d.halfW, d.z + d.halfD, d.x - d.halfW, d.z + d.halfD],
      [d.x - d.halfW, d.z + d.halfD, d.x - d.halfW, d.z - d.halfD],
    ];
    for (const [ex1, ez1, ex2, ez2] of edges) {
      const segLen = Math.hypot(ex2 - ex1, ez2 - ez1);
      // Sample finely along the edge to find exact boardwalk opening intervals (zero missing rail gaps!)
      const sampleCount = Math.max(12, Math.ceil(segLen * 6));
      const gaps = [];
      let inGap = false;
      let gapStart = 0;
      for (let sIdx = 0; sIdx <= sampleCount; sIdx++) {
        const t = sIdx / sampleCount;
        const px = ex1 + (ex2 - ex1) * t;
        const pz = ez1 + (ez2 - ez1) * t;
        const open = pathSegs.some((s) => pointInsideSeg(px, pz, s, 0.06));
        if (open && !inGap) {
          inGap = true;
          gapStart = t;
        } else if (!open && inGap) {
          inGap = false;
          gaps.push([gapStart, t]);
        }
      }
      if (inGap) gaps.push([gapStart, 1]);

      // Convert gap intervals into solid railing runs
      const runs = [];
      let cursor = 0;
      for (const [gs, ge] of gaps) {
        if (gs - cursor > 0.015) runs.push([cursor, gs]);
        cursor = ge;
      }
      if (1 - cursor > 0.015) runs.push([cursor, 1]);

      for (const [rs, re] of runs) {
        const rx1 = ex1 + (ex2 - ex1) * rs;
        const rz1 = ez1 + (ez2 - ez1) * rs;
        const rx2 = ex1 + (ex2 - ex1) * re;
        const rz2 = ez1 + (ez2 - ez1) * re;
        const runLen = Math.hypot(rx2 - rx1, rz2 - rz1);
        const bays = Math.max(1, Math.round(runLen / 2.4));
        for (let b = 0; b < bays; b++) {
          const bt1 = b / bays;
          const bt2 = (b + 1) / bays;
          addRailSegment(
            villageGroup,
            rx1 + (rx2 - rx1) * bt1,
            rz1 + (rz2 - rz1) * bt1,
            rx1 + (rx2 - rx1) * bt2,
            rz1 + (rz2 - rz1) * bt2,
            BOARDWALK_DECK_Y,
            mats,
            true,
            true
          );
        }
        // Always place an end post right at the opening edge
        const endPost = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.12, 0.13), mats.post);
        endPost.position.set(rx2, BOARDWALK_DECK_Y + 0.52, rz2);
        endPost.castShadow = true;
        villageGroup.add(endPost);
      }
    }

    // Subtle trail lamps on outer deck corners only if clear of every connecting boardwalk path
    const cornerLamps = [
      [d.x - d.halfW + 0.35, d.z - d.halfD + 0.35],
      [d.x + d.halfW - 0.35, d.z + d.halfD - 0.35],
    ];
    for (const [lx, lz] of cornerLamps) {
      if (!pathSegs.some((s) => pointInsideSeg(lx, lz, s, -1.2))) {
        addTrailLamp(villageGroup, lx, BOARDWALK_DECK_Y, lz, mats);
      }
    }
  }

  // Grand Christmas Tree at the Central Lookout Deck!
  const treePlinth = new THREE.Mesh(
    new THREE.CylinderGeometry(2.6, 2.8, 0.22, 8),
    mats.cap
  );
  treePlinth.position.set(boardwalkTreePos.x, BOARDWALK_DECK_Y + 0.11, boardwalkTreePos.z);
  villageGroup.add(treePlinth);
  boardwalkObstacles.push({ x: boardwalkTreePos.x, z: boardwalkTreePos.z, r: 2.7 });
  queueTree(
    villageGroup,
    boardwalkTreePos.x,
    BOARDWALK_DECK_Y + 0.22,
    boardwalkTreePos.z,
    createRNG(Math.floor(rng() * 1e9)),
    'low',
    2.65,
    110
  );

  // Gazebos on West Lookout and North Overlook
  buildWoodGazebo(villageGroup, -30, BOARDWALK_DECK_Y, -6, 3.6, mats);
  buildWoodGazebo(villageGroup, -7.2, BOARDWALK_DECK_Y, -31.5, 3.0, mats);

  // Wood stairways to higher scenic observation platforms (tucked back with clear front promenade!)
  buildWoodStairwayToPlatform(villageGroup, 30, -9.8, 5.2, 3.6, BOARDWALK_DECK_Y, 3.85, 'south', mats);
  buildWoodStairwayToPlatform(villageGroup, 9.0, -33.6, 3.2, 3.2, BOARDWALK_DECK_Y, 3.25, 'west', mats);

  // Lush woodland trees & bushes right around the boardwalks
  buildWoodlandTrees(villageGroup, rng);

  // Curated Cosmic Orbs across decks, gazebos, elevated platforms & boardwalk bends
  const orbSpots = [
    [0, BOARDWALK_DECK_Y + 1.35, -3.5],       // behind Grand Christmas Tree
    [-6.5, BOARDWALK_DECK_Y + 1.35, 6.2],     // Center SW corner
    [6.5, BOARDWALK_DECK_Y + 1.35, -2.5],     // Center East side
    [-30, BOARDWALK_DECK_Y + 1.55, -6],       // inside West Gazebo!
    [-35, BOARDWALK_DECK_Y + 1.35, -11.5],    // West deck overlook
    [30, 3.85 + 1.35, -10.5],                 // top of East High Platform!
    [25.5, BOARDWALK_DECK_Y + 1.35, -2.0],    // East deck base
    [-7.2, BOARDWALK_DECK_Y + 1.55, -31.5],   // inside North Gazebo!
    [9.0, 3.25 + 1.35, -33.6],                // top of North High Platform!
    [0, BOARDWALK_DECK_Y + 1.35, -36.2],      // North Overlook rail
    [-16.2, BOARDWALK_DECK_Y + 1.35, -1.5],   // West straight boardwalk
    [16.2, BOARDWALK_DECK_Y + 1.35, -1.5],    // East straight boardwalk
    [-16.7, BOARDWALK_DECK_Y + 1.35, -19.9],  // NW straight bridge
    [16.7, BOARDWALK_DECK_Y + 1.35, -19.9],   // NE straight bridge
  ];
  for (const [ox, oy, oz] of orbSpots.slice(0, stageCfg.orbCount)) {
    orbs.push(createFloatingCosmicOrb(ox, oy, oz, rng));
  }
  if (orbCountEl) orbCountEl.textContent = '0';
  if (orbTotalEl) orbTotalEl.textContent = String(orbs.length);

  // Abundant snowballs along the boardwalks and decks (including 5-snowball atom clusters!)
  const sbSpots = [
    [-2.5, BOARDWALK_DECK_Y + 1.0, 29.5], [2.5, BOARDWALK_DECK_Y + 1.0, 29.5],
    [0, BOARDWALK_DECK_Y + 1.0, 21.0], [0, BOARDWALK_DECK_Y + 1.0, 15.5],
    [-7.5, BOARDWALK_DECK_Y + 1.0, 1.5], [7.5, BOARDWALK_DECK_Y + 1.0, 1.5],
    [-4.5, BOARDWALK_DECK_Y + 1.0, -5.0], [4.5, BOARDWALK_DECK_Y + 1.0, 7.5],
    [-24.5, BOARDWALK_DECK_Y + 1.0, -6], [-34.5, BOARDWALK_DECK_Y + 1.0, -1],
    [30, 3.85 + 1.0, -8.2], [35.0, BOARDWALK_DECK_Y + 1.0, -3.5],
    [25.5, BOARDWALK_DECK_Y + 1.0, -10.5], [9.0, 3.25 + 1.0, -31.5],
    [0, BOARDWALK_DECK_Y + 1.0, -25.5], [-10.0, BOARDWALK_DECK_Y + 1.0, -32.0],
    [0, BOARDWALK_DECK_Y + 1.0, -13.0], [0, BOARDWALK_DECK_Y + 1.0, -18.0],
  ];
  for (const [sx, sy, sz] of sbSpots) {
    spawnSnowballPickup(sx, sy, sz, rng, rng() < 0.35 ? 5 : 1);
  }

  // Spawn enemies on open lookout decks (never on spawn entry deck)
  const enemySpots = [
    [-6.5, -1.5], [6.8, -3.0], [-25.5, -2.0], [26.0, -2.0],
    [0, -27.5], [-34.0, -9.5], [34.5, -2.5], [0, -5.5],
  ];
  for (let r = 0; r < stageCfg.robots; r++) {
    const [rx, rz] = enemySpots[r % enemySpots.length];
    const e = createRobotEnemy(rx, rz, rng);
    e.group.position.y = BOARDWALK_DECK_Y;
    enemies.push(e);
  }
  for (let s = 0; s < stageCfg.snowmen; s++) {
    const [sx, sz] = enemySpots[(stageCfg.robots + s) % enemySpots.length];
    const e = createSnowmanEnemy(sx, sz, rng);
    e.group.position.y = BOARDWALK_DECK_Y;
    enemies.push(e);
  }

  scene.add(villageGroup);
  buildingsEl.textContent = 'Woodland Boardwalk';
  renderer.shadowMap.needsUpdate = true;

  // Spawn player on the South Entry Deck looking straight down the winding boardwalk!
  playerPos.set(0, BOARDWALK_DECK_Y + 1.65, 34.5);
  yaw = 0.0;
  pitch = -0.02;
}

// ---------- Stage 06: Holiday Toy Factory ----------
let _factoryBeltTex = null;
function getFactoryBeltTexture() {
  if (_factoryBeltTex) return _factoryBeltTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(0, 0, 128, 256);
  // Ribbed industrial conveyor treads + yellow edge stripes
  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = '#334155';
    ctx.fillRect(10, y + 6, 108, 12);
    ctx.fillStyle = '#111827';
    ctx.fillRect(10, y + 18, 108, 4);
  }
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, 8, 256);
  ctx.fillRect(120, 0, 8, 256);
  _factoryBeltTex = new THREE.CanvasTexture(c);
  _factoryBeltTex.colorSpace = THREE.SRGBColorSpace;
  _factoryBeltTex.wrapS = THREE.RepeatWrapping;
  _factoryBeltTex.wrapT = THREE.RepeatWrapping;
  return _factoryBeltTex;
}

function addFactoryWall(parent, x1, z1, x2, z2, wallH, mat, options = {}) {
  const { windowWidth = 0, windowBottom = 1.35, windowTop = 4.2, doorWidth = 0, doorHeight = 3.2, frameMat, glassMat } = options;
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return;
  const thick = 0.34;
  const yawAng = Math.atan2(dx, dz);
  const mx = (x1 + x2) * 0.5;
  const mz = (z1 + z2) * 0.5;
  const isHorizontal = Math.abs(dz) < Math.abs(dx);

  const pushColliderBox = (ax1, az1, ax2, az2) => {
    const minX = Math.min(ax1, ax2) - (isHorizontal ? 0 : thick * 0.5);
    const maxX = Math.max(ax1, ax2) + (isHorizontal ? 0 : thick * 0.5);
    const minZ = Math.min(az1, az2) - (isHorizontal ? thick * 0.5 : 0);
    const maxZ = Math.max(az1, az2) + (isHorizontal ? thick * 0.5 : 0);
    factoryColliders.push({ minX, maxX, minZ, maxZ });
  };

  if (doorWidth > 0 && doorWidth < len - 0.4) {
    const sideLen = (len - doorWidth) * 0.5;
    const ux = dx / len;
    const uz = dz / len;
    // Left wall segment
    const lEndX = x1 + ux * sideLen;
    const lEndZ = z1 + uz * sideLen;
    const lm = new THREE.Mesh(new THREE.BoxGeometry(thick, wallH, sideLen), mat);
    lm.position.set((x1 + lEndX) * 0.5, wallH * 0.5, (z1 + lEndZ) * 0.5);
    lm.rotation.y = yawAng;
    lm.receiveShadow = true;
    parent.add(lm);
    pushColliderBox(x1, z1, lEndX, lEndZ);

    // Right wall segment
    const rStartX = x2 - ux * sideLen;
    const rStartZ = z2 - uz * sideLen;
    const rm = new THREE.Mesh(new THREE.BoxGeometry(thick, wallH, sideLen), mat);
    rm.position.set((rStartX + x2) * 0.5, wallH * 0.5, (rStartZ + z2) * 0.5);
    rm.rotation.y = yawAng;
    rm.receiveShadow = true;
    parent.add(rm);
    pushColliderBox(rStartX, rStartZ, x2, z2);

    // Header lintel above doorway
    const headH = Math.max(0.2, wallH - doorHeight);
    const header = new THREE.Mesh(new THREE.BoxGeometry(thick, headH, doorWidth + 0.04), mat);
    header.position.set(mx, doorHeight + headH * 0.5, mz);
    header.rotation.y = yawAng;
    parent.add(header);
    return;
  }

  if (windowWidth > 0 && windowWidth < len - 0.6 && frameMat && glassMat) {
    const sideLen = (len - windowWidth) * 0.5;
    const ux = dx / len;
    const uz = dz / len;
    const lEndX = x1 + ux * sideLen;
    const lEndZ = z1 + uz * sideLen;
    const rStartX = x2 - ux * sideLen;
    const rStartZ = z2 - uz * sideLen;

    // Left & right piers
    const lm = new THREE.Mesh(new THREE.BoxGeometry(thick, wallH, sideLen), mat);
    lm.position.set((x1 + lEndX) * 0.5, wallH * 0.5, (z1 + lEndZ) * 0.5);
    lm.rotation.y = yawAng;
    parent.add(lm);

    const rm = new THREE.Mesh(new THREE.BoxGeometry(thick, wallH, sideLen), mat);
    rm.position.set((rStartX + x2) * 0.5, wallH * 0.5, (rStartZ + z2) * 0.5);
    rm.rotation.y = yawAng;
    parent.add(rm);

    // Lower sill & upper header
    const sill = new THREE.Mesh(new THREE.BoxGeometry(thick, windowBottom, windowWidth + 0.04), mat);
    sill.position.set(mx, windowBottom * 0.5, mz);
    sill.rotation.y = yawAng;
    parent.add(sill);

    const topH = Math.max(0.2, wallH - windowTop);
    const header = new THREE.Mesh(new THREE.BoxGeometry(thick, topH, windowWidth + 0.04), mat);
    header.position.set(mx, windowTop + topH * 0.5, mz);
    header.rotation.y = yawAng;
    parent.add(header);

    // Translucent glass pane + industrial steel mullions revealing the forest outside!
    const winH = windowTop - windowBottom;
    const winMidY = windowBottom + winH * 0.5;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.06, winH, windowWidth), glassMat);
    glass.position.set(mx, winMidY, mz);
    glass.rotation.y = yawAng;
    parent.add(glass);

    // Horizontal & vertical steel mullions
    const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, windowWidth), frameMat);
    hBar.position.set(mx, winMidY, mz);
    hBar.rotation.y = yawAng;
    parent.add(hBar);
    const mullionCount = Math.max(2, Math.round(windowWidth / 3.2));
    for (let m = 0; m <= mullionCount; m++) {
      const mt = m / mullionCount;
      const vx = lEndX + (rStartX - lEndX) * mt;
      const vz = lEndZ + (rStartZ - lEndZ) * mt;
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.14, winH + 0.1, 0.1), frameMat);
      vBar.position.set(vx, winMidY, vz);
      vBar.rotation.y = yawAng;
      parent.add(vBar);
    }

    pushColliderBox(x1, z1, x2, z2);
    return;
  }

  // Solid wall
  const wall = new THREE.Mesh(new THREE.BoxGeometry(thick, wallH, len), mat);
  wall.position.set(mx, wallH * 0.5, mz);
  wall.rotation.y = yawAng;
  wall.receiveShadow = true;
  parent.add(wall);
  pushColliderBox(x1, z1, x2, z2);
}

function buildFactoryConveyor(parent, x1, z1, x2, z2, width, speed, rng, mats) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const mx = (x1 + x2) * 0.5;
  const mz = (z1 + z2) * 0.5;
  const yawAng = Math.atan2(dx, dz);
  const beltY = 0.92;

  const g = new THREE.Group();
  g.position.set(mx, 0, mz);
  g.rotation.y = yawAng;

  // Steel frame & legs
  const frame = new THREE.Mesh(new THREE.BoxGeometry(width + 0.24, 0.22, len + 0.2), mats.steel);
  frame.position.y = beltY - 0.11;
  g.add(frame);

  const legCount = Math.max(2, Math.round(len / 4.2));
  for (let i = 0; i <= legCount; i++) {
    const lz = -len * 0.5 + (len * i) / legCount;
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, beltY - 0.12, 0.16), mats.steel);
      leg.position.set(side * (width * 0.5 + 0.04), (beltY - 0.12) * 0.5, lz);
      g.add(leg);
    }
  }

  // Animated scrolling rubber belt surface
  const beltTex = getFactoryBeltTexture().clone();
  beltTex.needsUpdate = true;
  beltTex.repeat.set(1, Math.max(2, len * 0.45));
  const beltMat = new THREE.MeshStandardMaterial({ map: beltTex, roughness: 0.72, metalness: 0.15 });
  const beltMesh = new THREE.Mesh(new THREE.BoxGeometry(width, 0.06, len), beltMat);
  beltMesh.position.y = beltY + 0.02;
  g.add(beltMesh);

  // Side hazard rails
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, len), mats.hazard);
    rail.position.set(side * (width * 0.5 + 0.07), beltY + 0.06, 0);
    g.add(rail);
  }

  // Large feeder machine & clear glass drop tube going all the way into the ceiling at source end (-len/2)
  const ceilH = 6.6;
  const dropZ = -len * 0.5 + 0.55;
  const tubeRadius = Math.min(0.68, width * 0.34);
  const tubeBottomY = beltY + 0.92;
  const tubeHeight = ceilH - tubeBottomY;

  // Feeder machine cabinet behind the drop tube
  const feeder = new THREE.Mesh(new THREE.BoxGeometry(width + 0.78, 2.25, 1.35), mats.machine);
  feeder.position.set(0, 1.125, -len * 0.5 - 0.55);
  g.add(feeder);
  const feederCap = new THREE.Mesh(new THREE.BoxGeometry(width + 0.9, 0.18, 1.48), mats.steel);
  feederCap.position.set(0, 2.34, -len * 0.5 - 0.55);
  g.add(feederCap);
  const feederLamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 10, 8),
    sharedMat({ color: '#86efac', emissive: '#22c55e', emissiveIntensity: 1.8 })
  );
  feederLamp.position.set(width * 0.32, 2.52, -len * 0.5 - 0.55);
  g.add(feederLamp);

  // Horizontal steel support bracket tying the glass tube back to the feeder machine
  const bracket = new THREE.Mesh(new THREE.BoxGeometry(tubeRadius * 1.6, 0.18, 1.25), mats.steel);
  bracket.position.set(0, 2.22, -len * 0.5 + 0.05);
  g.add(bracket);

  // Clear glass vertical drop tube reaching all the way into the ceiling
  const glassTubeMat = sharedMat({
    color: '#dbeafe',
    transparent: true,
    opacity: 0.28,
    roughness: 0.08,
    metalness: 0.15,
    depthWrite: false,
  });
  const glassTube = new THREE.Mesh(
    new THREE.CylinderGeometry(tubeRadius, tubeRadius, tubeHeight, 20, 1, true),
    glassTubeMat
  );
  glassTube.position.set(0, tubeBottomY + tubeHeight * 0.5, dropZ);
  g.add(glassTube);

  // Metallic flange rings on the glass tube (bottom nozzle, mid brace, ceiling collar)
  const collarYs = [tubeBottomY, tubeBottomY + tubeHeight * 0.5, ceilH - 0.06];
  for (let ci = 0; ci < collarYs.length; ci++) {
    const cr = ci === 0 ? tubeRadius + 0.08 : ci === 2 ? tubeRadius + 0.18 : tubeRadius + 0.05;
    const ch = ci === 2 ? 0.22 : 0.12;
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(cr, cr, ch, 20),
      ci === 0 ? mats.hazard : mats.steel
    );
    collar.position.set(0, collarYs[ci], dropZ);
    g.add(collar);
  }

  // End machine housing / chute at destination end (+len/2)
  const chute = new THREE.Mesh(new THREE.BoxGeometry(width + 0.7, 2.35, 1.3), mats.machine);
  chute.position.set(0, 1.175, len * 0.5 + 0.45);
  g.add(chute);
  const chuteOpening = new THREE.Mesh(new THREE.BoxGeometry(width + 0.1, 0.9, 0.12), mats.darkVoid);
  chuteOpening.position.set(0, beltY + 0.46, len * 0.5 - 0.18);
  g.add(chuteOpening);

  // Moving toy/gift/gear parts dropping down the clear glass tube and riding the conveyor!
  const partCount = Math.max(4, Math.round(len / 3.0));
  const partColors = ['#dc2626', '#16a34a', '#2563eb', '#eab308', '#a855f7', '#ec4899'];
  const items = [];
  for (let i = 0; i < partCount; i++) {
    const kind = i % 3;
    const pMat = sharedMat({
      color: partColors[Math.floor(rng() * partColors.length)],
      roughness: kind === 1 ? 0.22 : 0.6,
      metalness: kind === 1 ? 0.75 : 0.15,
    });
    let mesh;
    let baseOffsetY = 0;
    if (kind === 0) {
      // Wrapped holiday crate / gift box
      mesh = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.52, 0.62), pMat);
      box.position.y = 0.26;
      const rib1 = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.54, 0.11), mats.gold);
      rib1.position.y = 0.26;
      const rib2 = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.54, 0.66), mats.gold);
      rib2.position.y = 0.26;
      mesh.add(box, rib1, rib2);
      baseOffsetY = 0;
    } else if (kind === 1) {
      // Shiny silver/metallic toy gear cylinder
      mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.24, 10), mats.chrome);
      baseOffsetY = 0.12;
    } else {
      // Oversized glowing ornament part
      mesh = new THREE.Mesh(new THREE.SphereGeometry(0.30, 12, 10), pMat);
      baseOffsetY = 0.30;
    }
    const baseY = beltY + 0.05 + baseOffsetY;
    const dropStartY = ceilH - 0.15;
    const t = i / partCount;
    mesh.position.set(0, baseY, dropZ + t * (len * 0.5 - dropZ));
    g.add(mesh);
    items.push({ mesh, t, spin: kind === 1 ? 1.8 : 0, baseY, dropStartY });
  }

  parent.add(g);

  // Register AABB collider for feeder machine + conveyor + exit chute
  const isHoriz = Math.abs(dx) > Math.abs(dz);
  const halfSpanX = isHoriz ? len * 0.5 + 1.25 : width * 0.5 + 0.42;
  const halfSpanZ = isHoriz ? width * 0.5 + 0.42 : len * 0.5 + 1.25;
  factoryColliders.push({
    minX: mx - halfSpanX,
    maxX: mx + halfSpanX,
    minZ: mz - halfSpanZ,
    maxZ: mz + halfSpanZ,
  });

  const convRecord = { x1, z1, x2, z2, width, beltTex, items, len, speed, dropZ, dropFrac: 0.15 };
  factoryConveyors.push(convRecord);
  return convRecord;
}

function buildStage06Factory(seed, rng, stageCfg) {
  isFactoryStage = true;
  const isVar2 = stageCfg.variant === 2;
  stageGroundY = 0.08;
  factoryColliders = [];
  factoryRooms = [];
  factoryConveyors = [];

  const mats = {
    floor: sharedMat({ color: isVar2 ? '#3b4252' : '#475569', roughness: 0.85, metalness: 0.14 }),
    hallFloor: sharedMat({ color: isVar2 ? '#2e3440' : '#334155', roughness: 0.82 }),
    wall: sharedMat({ color: isVar2 ? '#4c566a' : '#64748b', roughness: 0.88 }),
    roomWall: sharedMat({ color: isVar2 ? '#5e6b7c' : '#7c8b9c', roughness: 0.88 }),
    ceiling: sharedMat({ color: isVar2 ? '#151c27' : '#1e293b', roughness: 0.92 }),
    steel: sharedMat({ color: '#1e293b', metalness: 0.75, roughness: 0.32 }),
    chrome: sharedMat({ color: '#e2e8f0', metalness: 0.88, roughness: 0.18 }),
    hazard: sharedMat({ color: isVar2 ? '#38bdf8' : '#eab308', roughness: 0.5 }),
    machine: sharedMat({ color: isVar2 ? '#0f766e' : '#991b1b', metalness: 0.52, roughness: 0.38 }),
    darkVoid: sharedMat({ color: '#090d16', roughness: 0.95 }),
    gold: sharedMat({ color: isVar2 ? '#fb923c' : '#facc15', metalness: 0.65, roughness: 0.3 }),
    glass: sharedMat({ color: isVar2 ? '#e0f2fe' : '#bfdbfe', transparent: true, opacity: 0.24, roughness: 0.1, metalness: 0.2 }),
    lampGlow: sharedMat({
      color: isVar2 ? '#e0f2fe' : '#fff7ed',
      emissive: isVar2 ? '#7dd3fc' : '#fde68a',
      emissiveIntensity: 1.75,
    }),
  };

  const MAIN_H = 6.6;
  const ROOM_H = 4.6;

  // Define all rooms for floor slabs, ceilings, location labels & minimap
  const rooms = [
    { id: 'main', name: 'Factory • Main Assembly Floor', x1: -18, z1: -16, x2: 18, z2: 16, h: MAIN_H, color: '#334155' },
    { id: 'pack', name: 'Factory • West Packing Room', x1: -32, z1: -14, x2: -18, z2: -2, h: ROOM_H, color: '#475569' },
    { id: 'lab', name: 'Factory • Ornament Lab', x1: -32, z1: 2, x2: -18, z2: 14, h: ROOM_H, color: '#475569' },
    { id: 'hall', name: 'Factory • East Corridor', x1: 18, z1: -24, x2: 25, z2: 24, h: ROOM_H, color: '#1e293b' },
    { id: 'ctrl', name: 'Factory • Control Room', x1: 25, z1: -24, x2: 37, z2: -10, h: ROOM_H, color: '#0f766e' },
    { id: 'break', name: 'Factory • Elf Workshop', x1: 25, z1: -7, x2: 37, z2: 7, h: ROOM_H, color: '#0f766e' },
    { id: 'store', name: 'Factory • Gift Storage Vault', x1: 25, z1: 10, x2: 37, z2: 24, h: ROOM_H, color: '#0f766e' },
  ];
  factoryRooms = rooms;

  for (const r of rooms) {
    const rw = r.x2 - r.x1;
    const rd = r.z2 - r.z1;
    const cx = (r.x1 + r.x2) * 0.5;
    const cz = (r.z1 + r.z2) * 0.5;
    const floorMesh = new THREE.Mesh(
      new THREE.BoxGeometry(rw, 0.16, rd),
      r.id === 'hall' ? mats.hallFloor : mats.floor
    );
    floorMesh.position.set(cx, 0, cz);
    floorMesh.receiveShadow = true;
    villageGroup.add(floorMesh);

    const ceilMesh = new THREE.Mesh(new THREE.BoxGeometry(rw + 0.3, 0.24, rd + 0.3), mats.ceiling);
    ceilMesh.position.set(cx, r.h + 0.12, cz);
    villageGroup.add(ceilMesh);

    // Overhead industrial pendant lights
    const lxCount = r.id === 'main' ? 3 : 1;
    const lzCount = r.id === 'hall' ? 4 : r.id === 'main' ? 2 : 1;
    for (let ix = 0; ix < lxCount; ix++) {
      for (let iz = 0; iz < lzCount; iz++) {
        const lx = r.x1 + ((ix + 0.5) * rw) / lxCount;
        const lz = r.z1 + ((iz + 0.5) * rd) / lzCount;
        const fixture = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 0.22, 10), mats.steel);
        fixture.position.set(lx, r.h - 0.35, lz);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), mats.lampGlow);
        bulb.position.set(lx, r.h - 0.5, lz);
        villageGroup.add(fixture, bulb);
        registerLightFixture(lx, r.h - 0.68, lz, isVar2 ? '#bae6fd' : '#fde68a', 15.0, 22);
      }
    }
  }

  // Steel roof trusses across Main Assembly Floor
  for (let tz = -12; tz <= 12; tz += 6) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(35.6, 0.32, 0.28), mats.steel);
    beam.position.set(0, MAIN_H - 0.25, tz);
    villageGroup.add(beam);
  }

  const winOpts = (w, top = 4.2) => ({
    windowWidth: w,
    windowBottom: 1.25,
    windowTop: top,
    frameMat: mats.steel,
    glassMat: mats.glass,
  });

  // Main Factory Floor exterior North & South walls with LARGE panoramic forest windows!
  addFactoryWall(villageGroup, -18, -16, 18, -16, MAIN_H, mats.wall, winOpts(24, 5.4));
  addFactoryWall(villageGroup, -18, 16, 18, 16, MAIN_H, mats.wall, winOpts(24, 5.4));

  // West boundary of Main Floor (solid corners + doorways into Packing Room & Ornament Lab)
  addFactoryWall(villageGroup, -18, -16, -18, -14, MAIN_H, mats.wall);
  addFactoryWall(villageGroup, -18, -14, -18, -2, MAIN_H, mats.wall, { doorWidth: 3.6, doorHeight: 3.4 });
  addFactoryWall(villageGroup, -18, -2, -18, 2, MAIN_H, mats.wall);
  addFactoryWall(villageGroup, -18, 2, -18, 14, MAIN_H, mats.wall, { doorWidth: 3.6, doorHeight: 3.4 });
  addFactoryWall(villageGroup, -18, 14, -18, 16, MAIN_H, mats.wall);

  // East boundary of Main Floor (connecting to the Long Side Hallway via 2 wide doorways)
  addFactoryWall(villageGroup, 18, -16, 18, -14, MAIN_H, mats.wall);
  addFactoryWall(villageGroup, 18, -14, 18, -2, MAIN_H, mats.wall, { doorWidth: 3.8, doorHeight: 3.4 });
  addFactoryWall(villageGroup, 18, -2, 18, 2, MAIN_H, mats.wall);
  addFactoryWall(villageGroup, 18, 2, 18, 14, MAIN_H, mats.wall, { doorWidth: 3.8, doorHeight: 3.4 });
  addFactoryWall(villageGroup, 18, 14, 18, 16, MAIN_H, mats.wall);

  // West Packing Room walls (big exterior forest window on West wall)
  addFactoryWall(villageGroup, -32, -14, -18, -14, ROOM_H, mats.roomWall, winOpts(7, 3.8));
  addFactoryWall(villageGroup, -32, -2, -18, -2, ROOM_H, mats.roomWall);
  addFactoryWall(villageGroup, -32, -14, -32, -2, ROOM_H, mats.roomWall, winOpts(8, 3.8));

  // West Ornament Lab walls (big exterior forest windows on West & South walls)
  addFactoryWall(villageGroup, -32, 2, -18, 2, ROOM_H, mats.roomWall);
  addFactoryWall(villageGroup, -32, 14, -18, 14, ROOM_H, mats.roomWall, winOpts(7, 3.8));
  addFactoryWall(villageGroup, -32, 2, -32, 14, ROOM_H, mats.roomWall, winOpts(8, 3.8));

  // Long East Corridor exterior ends & west stubs (north/south windows looking into forest!)
  addFactoryWall(villageGroup, 18, -24, 25, -24, ROOM_H, mats.wall, winOpts(4.4, 3.8));
  addFactoryWall(villageGroup, 18, 24, 25, 24, ROOM_H, mats.wall, winOpts(4.4, 3.8));
  addFactoryWall(villageGroup, 18, -24, 18, -16, ROOM_H, mats.wall, winOpts(5.0, 3.8));
  addFactoryWall(villageGroup, 18, 16, 18, 24, ROOM_H, mats.wall, winOpts(5.0, 3.8));

  // East Corridor -> 3 East Rooms divider wall (with doorways into each room)
  addFactoryWall(villageGroup, 25, -24, 25, -10, ROOM_H, mats.roomWall, { doorWidth: 3.4, doorHeight: 3.2 });
  addFactoryWall(villageGroup, 25, -10, 25, -7, ROOM_H, mats.roomWall);
  addFactoryWall(villageGroup, 25, -7, 25, 7, ROOM_H, mats.roomWall, { doorWidth: 3.4, doorHeight: 3.2 });
  addFactoryWall(villageGroup, 25, 7, 25, 10, ROOM_H, mats.roomWall);
  addFactoryWall(villageGroup, 25, 10, 25, 24, ROOM_H, mats.roomWall, { doorWidth: 3.4, doorHeight: 3.2 });

  // 3 East Rooms exterior walls (each with forest-facing windows!)
  // Control Room (NE)
  addFactoryWall(villageGroup, 25, -24, 37, -24, ROOM_H, mats.roomWall, winOpts(7, 3.8));
  addFactoryWall(villageGroup, 37, -24, 37, -10, ROOM_H, mats.roomWall, winOpts(8.5, 3.8));
  addFactoryWall(villageGroup, 25, -10, 37, -10, ROOM_H, mats.roomWall);
  // Elf Workshop (East Center)
  addFactoryWall(villageGroup, 25, -7, 37, -7, ROOM_H, mats.roomWall);
  addFactoryWall(villageGroup, 37, -7, 37, 7, ROOM_H, mats.roomWall, winOpts(8.5, 3.8));
  addFactoryWall(villageGroup, 25, 7, 37, 7, ROOM_H, mats.roomWall);
  // Gift Storage Vault (SE)
  addFactoryWall(villageGroup, 25, 10, 37, 10, ROOM_H, mats.roomWall);
  addFactoryWall(villageGroup, 37, 10, 37, 24, ROOM_H, mats.roomWall, winOpts(8.5, 3.8));
  addFactoryWall(villageGroup, 25, 24, 37, 24, ROOM_H, mats.roomWall, winOpts(7, 3.8));

  // Large Moving Conveyor Belts on the Main Assembly Floor!
  if (isVar2) {
    // Stage 07 Variation: Faster reversed twin belts + side feeder cross-belts!
    buildFactoryConveyor(villageGroup, 13.0, -5.8, -13.5, -5.8, 2.2, 3.0, rng, mats);
    buildFactoryConveyor(villageGroup, -13.5, 5.8, 13.0, 5.8, 2.2, 2.8, rng, mats);
    buildFactoryConveyor(villageGroup, -9.0, 14.0, -9.0, 7.6, 1.8, 2.3, rng, mats);
    buildFactoryConveyor(villageGroup, 9.0, -14.0, 9.0, -7.6, 1.8, 2.3, rng, mats);
  } else {
    buildFactoryConveyor(villageGroup, -13.5, -5.5, 13.0, -5.5, 2.3, 2.4, rng, mats);
    buildFactoryConveyor(villageGroup, 13.0, 5.5, -13.5, 5.5, 2.1, 2.1, rng, mats);
    buildFactoryConveyor(villageGroup, 0, -14.2, 0, -7.8, 1.9, 1.9, rng, mats);
  }

  // Room Props: Festive crates, control consoles, and a Christmas tree in the Elf Workshop!
  const addCrateStack = (cx, cz, col) => {
    const cm = sharedMat({ color: col, roughness: 0.72 });
    villageGroup.add(makeBox(1.5, 1.2, 1.5, cm, cx, 0.68, cz, true));
    villageGroup.add(makeBox(1.1, 0.9, 1.1, mats.gold, cx, 1.72, cz, true));
    factoryColliders.push({ minX: cx - 0.85, maxX: cx + 0.85, minZ: cz - 0.85, maxZ: cz + 0.85 });
  };
  addCrateStack(-28.5, -11.0, '#b91c1c');
  addCrateStack(-28.5, -4.5, '#15803d');
  addCrateStack(-28.5, 11.2, '#1d4ed8');
  addCrateStack(33.5, 13.0, '#b91c1c');
  addCrateStack(33.5, 20.5, '#15803d');
  // Control room console desk
  villageGroup.add(makeBox(4.8, 1.1, 1.4, mats.steel, 31.5, 0.63, -21.2));
  villageGroup.add(makeBox(4.2, 0.14, 0.9, sharedMat({ color: '#38bdf8', emissive: '#0284c7', emissiveIntensity: 1.4 }), 31.5, 1.24, -21.2));
  factoryColliders.push({ minX: 29.0, maxX: 34.0, minZ: -22.0, maxZ: -20.4 });
  // Christmas tree in the Elf Workshop!
  queueTree(villageGroup, 33.0, 0.08, 0, createRNG(Math.floor(rng() * 1e9)), selectedDetail, 1.0, 42);

  // Dense 3D Forest surrounding the factory outside every window!
  const treeCoords = [];
  for (let i = 0; i < 165; i++) {
    const tx = (rng() - 0.5) * 124;
    const tz = (rng() - 0.5) * 102;
    if (tx > -34.5 && tx < 39.5 && tz > -26.5 && tz < 26.5) continue;
    treeCoords.push([tx, tz, 1.0 + rng() * 0.95]);
  }
  const dummy = new THREE.Object3D();
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 1.8, 7);
  const cone1Geo = new THREE.ConeGeometry(1.75, 3.6, 7);
  const cone2Geo = new THREE.ConeGeometry(1.25, 2.8, 7);
  const trunkMat = sharedMat({ color: '#452c1e', roughness: 0.9 });
  const pineMat = sharedMat({ color: '#1b4332', roughness: 0.85 });
  const snowConeMat = sharedMat({ color: '#cfe0f0', roughness: 0.88 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);
  const c1 = new THREE.InstancedMesh(cone1Geo, pineMat, treeCoords.length);
  const c2 = new THREE.InstancedMesh(cone2Geo, snowConeMat, treeCoords.length);
  treeCoords.forEach(([tx, tz, sc], i) => {
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(sc);
    dummy.position.set(tx, 0.9 * sc, tz);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    dummy.position.set(tx, 3.0 * sc, tz);
    dummy.updateMatrix();
    c1.setMatrixAt(i, dummy.matrix);
    dummy.position.set(tx, 4.9 * sc, tz);
    dummy.updateMatrix();
    c2.setMatrixAt(i, dummy.matrix);
  });
  trunks.instanceMatrix.needsUpdate = true;
  c1.instanceMatrix.needsUpdate = true;
  c2.instanceMatrix.needsUpdate = true;
  villageGroup.add(trunks, c1, c2);

  // Conveyor belt animation updater (parts drop down clear glass tube from ceiling, then ride belt!)
  factoryUpdater = {
    update(elapsed, dt) {
      for (const conv of factoryConveyors) {
        conv.beltTex.offset.y = (conv.beltTex.offset.y - conv.speed * dt * 0.45) % 1;
        const travelSpan = conv.len * 0.5 - conv.dropZ;
        const dropFrac = conv.dropFrac || 0.15;
        for (const it of conv.items) {
          it.t = (it.t + (conv.speed * dt) / (conv.len + 3.2)) % 1;
          if (it.t < dropFrac) {
            // Falling inside the clear glass drop tube from ceiling to belt surface
            const u = it.t / dropFrac;
            it.mesh.position.z = conv.dropZ;
            it.mesh.position.y = it.dropStartY + (it.baseY - it.dropStartY) * (u * u);
          } else {
            // Riding along the moving conveyor belt into the exit machine chute
            const u = (it.t - dropFrac) / (1 - dropFrac);
            it.mesh.position.z = conv.dropZ + u * travelSpan;
            it.mesh.position.y = it.baseY;
          }
          if (it.spin) it.mesh.rotation.y += it.spin * dt;
        }
      }
    },
  };

  // 16 Cosmic Orbs distributed across the Factory Floor, West Rooms, Long Hallway & East Rooms
  const orbSpots = [
    [-12, 1.35, 0], [12, 1.35, 0], [-9, 1.35, -12], [9, 1.35, -12],
    [-9, 1.35, 11.5], [10, 1.35, 11.5],
    [-25, 1.35, -8], [-23, 1.35, -11.5],
    [-25, 1.35, 8], [-23, 1.35, 5],
    [21.5, 1.35, -19], [21.5, 1.35, 19],
    [31, 1.35, -16], [31, 1.35, -3.5],
    [31, 1.35, 4.0], [29.5, 1.35, 18],
  ];
  for (const [ox, oy, oz] of orbSpots.slice(0, stageCfg.orbCount)) {
    orbs.push(createFloatingCosmicOrb(ox, oy, oz, rng));
  }
  if (orbCountEl) orbCountEl.textContent = '0';
  if (orbTotalEl) orbTotalEl.textContent = String(orbs.length);

  // Abundant Snowballs + 5-snowball atom clusters
  const sbSpots = [
    [-4, 1.0, 10], [4, 1.0, 10], [-14, 1.0, 0], [14, 1.0, 0],
    [-6, 1.0, -11], [6, 1.0, -11], [0, 1.0, 0],
    [-22, 1.0, -8], [-22, 1.0, 8],
    [21.5, 1.0, -10], [21.5, 1.0, 0], [21.5, 1.0, 10],
    [29, 1.0, -17], [29, 1.0, 0], [29, 1.0, 17],
  ];
  for (const [sx, sy, sz] of sbSpots) {
    spawnSnowballPickup(sx, sy, sz, rng, rng() < 0.35 ? 5 : 1);
  }

  // Enemies patrolling the Factory Floor, Corridor & Side Rooms (clear of spawn at (0, 12.5))
  const enemySpots = [
    [-11, -11], [11, -11], [-10, 0], [10, 0],
    [-24, -8], [-24, 8], [21.5, -15], [21.5, 15], [30, -15],
  ];
  for (let r = 0; r < stageCfg.robots; r++) {
    const [rx, rz] = enemySpots[r % enemySpots.length];
    enemies.push(createRobotEnemy(rx, rz, rng));
  }
  for (let s = 0; s < stageCfg.snowmen; s++) {
    const [sx, sz] = enemySpots[(stageCfg.robots + s) % enemySpots.length];
    enemies.push(createSnowmanEnemy(sx, sz, rng));
  }

  scene.add(villageGroup);
  buildingsEl.textContent = isVar2 ? 'Holiday Factory • Night Shift' : 'Holiday Toy Factory';
  renderer.shadowMap.needsUpdate = true;

  // Spawn player on the south side of the Main Factory Floor facing the moving conveyor belts & windows!
  playerPos.set(0, 1.65, 12.5);
  yaw = 0.0;
  pitch = 0.0;
}

// ---------- Shared Custom Stage Collider Helper ----------
function pushCustomCollider(minX, maxX, minZ, maxZ, floor = 'all') {
  const c = { minX, maxX, minZ, maxZ, floor, enabled: true };
  customColliders.push(c);
  return c;
}

// ---------- Stages 08 & 09: Big City Levels ----------
const _skyWindowTexCache = {};
function getSkyscraperWindowTex(baseHex = '#1e293b', litHex = '#fef08a') {
  const key = baseHex + litHex;
  if (_skyWindowTexCache[key]) return _skyWindowTexCache[key];
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 256);
  const cols = 6;
  const rows = 14;
  const cw = 128 / cols;
  const ch = 256 / rows;
  let s = (baseHex.charCodeAt(1) || 7) * 31;
  const nextR = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const rnd = nextR();
      if (rnd < 0.62) {
        ctx.fillStyle = rnd < 0.14 ? '#93c5fd' : litHex;
        ctx.fillRect(col * cw + 4, r * ch + 4, cw - 8, ch - 8);
      } else {
        ctx.fillStyle = 'rgba(15,23,42,0.75)';
        ctx.fillRect(col * cw + 4, r * ch + 4, cw - 8, ch - 8);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.userData.shared = true;
  _skyWindowTexCache[key] = tex;
  return tex;
}

// Procedural neon spray graffiti matching the train tunnel style in villageGenerator.js
function createCityGraffitiTexture(rng) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 192);

  const sprayColors = ['#ff2d55', '#00e5ff', '#39ff14', '#ffd60a', '#bf5af2', '#ff6b00'];
  const c1 = sprayColors[Math.floor(rng() * sprayColors.length)];
  const c2 = sprayColors[Math.floor(rng() * sprayColors.length)];

  for (let i = 0; i < 4; i++) {
    const gx = 52 + rng() * 152;
    const gy = 52 + rng() * 88;
    const gr = 32 + rng() * 38;
    const grad = ctx.createRadialGradient(gx, gy, 3, gx, gy, gr);
    grad.addColorStop(0, i % 2 === 0 ? c1 : c2);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 0.96;

  const tags = ['XMAS', 'NOEL', 'HO HO', 'JOY', 'SNOW', '2026', 'PEACE', 'CITY', '★'];
  const tag = tags[Math.floor(rng() * tags.length)];

  ctx.save();
  ctx.translate(128, 96);
  ctx.rotate((rng() - 0.5) * 0.32);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 54px Impact, "Arial Black", sans-serif';
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#0f172a';
  ctx.strokeText(tag, 0, 0);
  ctx.fillStyle = c1;
  ctx.fillText(tag, 0, 0);

  // Paint drips
  ctx.fillStyle = c1;
  for (let d = 0; d < 6; d++) {
    const dx = -58 + rng() * 116;
    const dh = 14 + rng() * 34;
    ctx.fillRect(dx, 22, 4, dh);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createProjectorScreenTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 224;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 512, 224);
  g.addColorStop(0, '#0c4a6e');
  g.addColorStop(1, '#1e1b4b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 224);
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 208);

  // Crisp slide graphic: title + festive bar chart
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('HOLIDAY SUMMIT 2026', 256, 62);
  ctx.fillStyle = '#7dd3fc';
  ctx.font = '18px sans-serif';
  ctx.fillText('GRAND BALLROOM KEYNOTE PRESENTATION', 256, 94);

  const barColors = ['#ef4444', '#22c55e', '#38bdf8', '#facc15', '#c084fc'];
  const barHeights = [54, 82, 68, 94, 76];
  for (let i = 0; i < barColors.length; i++) {
    const bx = 118 + i * 58;
    const bh = barHeights[i];
    ctx.fillStyle = barColors[i];
    ctx.fillRect(bx, 198 - bh, 38, bh);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Realistic procedural city facade texture with real bordered windows, sills, lintels & masonry
// Inspired by classic limestone, brick, and modern glass curtain-wall buildings
function createRealisticCityFacadeTex(style, isNight, seedOffset = 0) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  let s = (1337 + seedOffset * 7919) >>> 0;
  const nextR = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  if (style === 'modern-glass') {
    // Sleek steel & reflective curtain-wall glass high-rise
    ctx.fillStyle = isNight ? '#1c2a3a' : '#425b73';
    ctx.fillRect(0, 0, 512, 512);
    const cols = 6;
    const rows = 5;
    const cw = 512 / cols;
    const ch = 512 / rows;
    for (let r = 0; r < rows; r++) {
      // Horizontal spandrel panel
      ctx.fillStyle = isNight ? '#15202b' : '#2d3f52';
      ctx.fillRect(0, r * ch, 512, ch * 0.24);
      for (let col = 0; col < cols; col++) {
        const px = col * cw + 5;
        const py = r * ch + ch * 0.24 + 4;
        const pw = cw - 10;
        const ph = ch * 0.76 - 9;
        // Subtle sky reflection gradient inside glass
        const g = ctx.createLinearGradient(px, py, px, py + ph);
        if (nextR() < (isNight ? 0.34 : 0.14)) {
          g.addColorStop(0, '#c8b489');
          g.addColorStop(1, '#6b5e47');
        } else if (isNight) {
          g.addColorStop(0, '#2a3d52');
          g.addColorStop(1, '#121d29');
        } else {
          g.addColorStop(0, '#9db7ce');
          g.addColorStop(0.55, '#627e96');
          g.addColorStop(1, '#3b5166');
        }
        ctx.fillStyle = g;
        ctx.fillRect(px, py, pw, ph);
        // Thin dark border & center aluminum mullion
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 3;
        ctx.strokeRect(px, py, pw, ph);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(px + pw * 0.5 - 1.5, py, 3, ph);
      }
      // Slim metallic horizontal mullion bar
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(0, r * ch + ch * 0.24 - 2, 512, 3);
    }
  } else {
    // Classic Limestone ('limestone') or Warm Brick ('brick')
    const isBrick = style === 'brick';
    const baseHex = isBrick
      ? (seedOffset % 2 === 0 ? '#8c5340' : '#784c3d')
      : (seedOffset % 2 === 0 ? '#cbbda3' : '#bfb198');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle masonry coursing / stone block variation
    if (isBrick) {
      for (let y = 0; y < 512; y += 12) {
        const off = (Math.floor(y / 12) % 2) * 14;
        for (let x = -14; x < 512; x += 28) {
          const shade = (nextR() - 0.5) * 20;
          ctx.fillStyle = shade > 0 ? `rgba(255,235,215,${shade / 240})` : `rgba(25,10,5,${-shade / 160})`;
          ctx.fillRect(x + off, y, 26, 10);
        }
      }
    } else {
      ctx.strokeStyle = 'rgba(70,60,46,0.22)';
      ctx.lineWidth = 1.5;
      for (let y = 0; y < 512; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(512, y);
        ctx.stroke();
        const off = (Math.floor(y / 32) % 2) * 32;
        for (let x = off; x < 512; x += 64) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + 32);
          ctx.stroke();
        }
      }
    }

    const cols = isBrick ? 4 : 4;
    const rows = 4;
    const cw = 512 / cols;
    const ch = 512 / rows;

    for (let r = 0; r < rows; r++) {
      // Subtle floor cornice band
      ctx.fillStyle = isBrick ? '#a39684' : '#e2d7c3';
      ctx.fillRect(0, r * ch, 512, 6);
      ctx.fillStyle = 'rgba(40,32,24,0.28)';
      ctx.fillRect(0, r * ch + 6, 512, 4);

      for (let col = 0; col < cols; col++) {
        const ww = cw * 0.56;
        const wh = ch * 0.62;
        const wx = col * cw + (cw - ww) * 0.5;
        const wy = r * ch + (ch - wh) * 0.52;

        // Recessed window lintel (header) & projecting stone sill
        const trimCol = isBrick ? '#d6cbb8' : '#e6dcc8';
        ctx.fillStyle = trimCol;
        ctx.fillRect(wx - 7, wy - 10, ww + 14, 10);
        ctx.fillStyle = 'rgba(30,24,18,0.35)';
        ctx.fillRect(wx - 5, wy, ww + 10, 4);
        ctx.fillStyle = trimCol;
        ctx.fillRect(wx - 8, wy + wh, ww + 16, 10);
        ctx.fillStyle = 'rgba(30,24,18,0.32)';
        ctx.fillRect(wx - 8, wy + wh + 10, ww + 16, 4);

        // Dark outer window border/casing
        ctx.fillStyle = '#1f2937';
        ctx.fillRect(wx - 4, wy - 2, ww + 8, wh + 4);

        // Reflective glass pane (occasionally softly lit warm interior, mostly dark reflective sky/room)
        const g = ctx.createLinearGradient(wx, wy, wx, wy + wh);
        const litRoll = nextR();
        if (litRoll < (isNight ? 0.36 : 0.12)) {
          g.addColorStop(0, '#d8c398');
          g.addColorStop(0.65, '#9d8458');
          g.addColorStop(1, '#5d4d35');
        } else if (isNight) {
          g.addColorStop(0, '#273445');
          g.addColorStop(1, '#0f1722');
        } else {
          g.addColorStop(0, '#6a8298');
          g.addColorStop(0.5, '#3b4e60');
          g.addColorStop(1, '#24313d');
        }
        ctx.fillStyle = g;
        ctx.fillRect(wx, wy, ww, wh);

        // Subtle diagonal glass glare
        ctx.fillStyle = 'rgba(226,238,255,0.12)';
        ctx.beginPath();
        ctx.moveTo(wx, wy + wh * 0.45);
        ctx.lineTo(wx + ww * 0.55, wy);
        ctx.lineTo(wx + ww * 0.78, wy);
        ctx.lineTo(wx, wy + wh * 0.72);
        ctx.closePath();
        ctx.fill();

        // Crisp sash/mullion window frame bars (different style for brick vs limestone!)
        ctx.fillStyle = '#1e242b';
        // Double-hung horizontal meeting rail
        ctx.fillRect(wx, wy + wh * 0.48, ww, 5);
        if (isBrick) {
          // Multi-pane vertical divider on brick buildings
          ctx.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
        }
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

// ---------- City Parks ----------
// The blocks behind the shops are small parks: North Park and South Park, each split in two by the
// avenue. Every quarter has its own centerpiece on a shared layout of lawn, paths and trees.
function addSolid(mesh, x, z, halfX, halfZ) {
  villageGroup.add(mesh);
  pushCustomCollider(x - halfX, x + halfX, z - halfZ, z + halfZ);
}

function addCylinder(parent, rTop, rBottom, h, sides, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, sides), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function buildCityParks(rng, { lampPoleMat, lampGlowMat, stoneTrimMat, frameMetalMat }) {
  const lawnMat = sharedMat({ color: '#5f8a55', roughness: 0.95 });
  const pathMat = sharedMat({ color: '#b9a88d', roughness: 0.92 });
  const hedgeMat = sharedMat({ color: '#2f5a37', roughness: 0.95, flatShading: true });
  const snowMat = sharedMat({ color: '#e8f0fa', roughness: 0.9 });
  const woodMat = sharedMat({ color: '#8a5a33', roughness: 0.85 });
  const barkMat = sharedMat({ color: '#4a3b2c', roughness: 0.92 });
  const pineMat = sharedMat({ color: '#24533a', roughness: 0.9, flatShading: true });
  const leafMats = ['#3f6b3f', '#54793f', '#8a6a34'].map((color) => sharedMat({ color, roughness: 0.9, flatShading: true }));
  const rockMat = sharedMat({ color: '#7c8591', roughness: 0.92, flatShading: true });
  const iceMat = sharedMat({ color: '#a9d8ee', roughness: 0.12, metalness: 0.25 });
  const redMat = sharedMat({ color: '#c0392b', roughness: 0.5 });
  const blueMat = sharedMat({ color: '#2f6fb3', roughness: 0.5 });
  const yellowMat = sharedMat({ color: '#e5b532', roughness: 0.5 });

  const lamp = (x, z) => {
    addCylinder(villageGroup, 0.06, 0.09, 3.2, 8, lampPoleMat, x, 1.7, z);
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), lampGlowMat);
    globe.position.set(x, 3.42, z);
    villageGroup.add(globe);
    pushCustomCollider(x - 0.12, x + 0.12, z - 0.12, z + 0.12);
    registerLightFixture(x, 3.3, z, '#ffd98a', 11, 16);
  };
  // `facing` is the direction the seat looks along z
  const bench = (x, z, facing) => {
    villageGroup.add(makeBox(2.0, 0.08, 0.5, woodMat, x, 0.6, z, true));
    villageGroup.add(makeBox(2.0, 0.42, 0.07, woodMat, x, 0.95, z - facing * 0.25, true));
    for (const s of [-1, 1]) villageGroup.add(makeBox(0.08, 0.5, 0.46, frameMetalMat, x + s * 0.8, 0.32, z));
    pushCustomCollider(x - 1.0, x + 1.0, z - 0.3, z + 0.3);
  };
  const pine = (x, z, s) => {
    addCylinder(villageGroup, 0.14 * s, 0.2 * s, 1.0 * s, 7, barkMat, x, 0.6 * s, z);
    [[1.5, 2.0, 1.9], [1.15, 1.8, 3.0], [0.75, 1.5, 4.0]].forEach(([r, h, y]) => {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r * s, h * s, 8), pineMat);
      cone.position.set(x, y * s, z);
      cone.castShadow = true;
      villageGroup.add(cone);
    });
    pushCustomCollider(x - 0.55 * s, x + 0.55 * s, z - 0.55 * s, z + 0.55 * s);
  };
  const oak = (x, z, s) => {
    addCylinder(villageGroup, 0.16 * s, 0.26 * s, 2.6 * s, 7, barkMat, x, 1.4 * s, z);
    [[0, 3.6, 0, 1.45], [0.85, 3.2, 0.3, 1.0], [-0.75, 3.3, -0.35, 1.05], [0.1, 4.5, -0.1, 0.95]].forEach(([dx, y, dz, r], i) => {
      const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(r * s, 1), leafMats[(i + Math.round(Math.abs(x))) % 3]);
      blob.position.set(x + dx * s, y * s, z + dz * s);
      blob.castShadow = true;
      villageGroup.add(blob);
    });
    pushCustomCollider(x - 0.3 * s, x + 0.3 * s, z - 0.3 * s, z + 0.3 * s);
  };
  const hedge = (x, z, w, d) => {
    addSolid(makeBox(w, 0.95, d, hedgeMat, x, 0.62, z, true), x, z, w / 2, d / 2);
    villageGroup.add(makeBox(w - 0.1, 0.06, d - 0.1, snowMat, x, 1.12, z));
  };

  const centerpieces = {
    pond(x, z) {
      addCylinder(villageGroup, 4.3, 4.3, 0.1, 28, iceMat, x, 0.17, z);
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42 + rng() * 0.25, 0), rockMat);
        rock.position.set(x + Math.cos(a) * 4.4, 0.24, z + Math.sin(a) * 4.4);
        rock.rotation.set(rng() * 3, rng() * 3, 0);
        // Leave two gaps so the ice can be walked on
        if (i % 9 < 2) continue;
        addSolid(rock, rock.position.x, rock.position.z, 0.4, 0.4);
      }
    },
    bandstand(x, z) {
      addCylinder(villageGroup, 3.6, 3.8, 0.12, 8, stoneTrimMat, x, 0.2, z);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const px = x + Math.cos(a) * 3.2;
        const pz = z + Math.sin(a) * 3.2;
        addCylinder(villageGroup, 0.1, 0.12, 3.0, 8, snowMat, px, 1.7, pz);
        pushCustomCollider(px - 0.14, px + 0.14, pz - 0.14, pz + 0.14);
      }
      addCylinder(villageGroup, 3.7, 3.7, 0.24, 8, redMat, x, 3.3, z);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.1, 1.7, 8), sharedMat({ color: '#2f5d50', roughness: 0.7, flatShading: true }));
      roof.position.set(x, 4.26, z);
      roof.castShadow = true;
      villageGroup.add(roof);
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), lampGlowMat);
      lantern.position.set(x, 2.95, z);
      villageGroup.add(lantern);
      registerLightFixture(x, 2.8, z, '#ffd98a', 12, 15);
    },
    fountain(x, z) {
      addCylinder(villageGroup, 3.0, 3.2, 0.7, 20, stoneTrimMat, x, 0.45, z);
      addCylinder(villageGroup, 2.65, 2.65, 0.06, 20, iceMat, x, 0.81, z);
      addCylinder(villageGroup, 0.3, 0.5, 1.7, 10, stoneTrimMat, x, 1.55, z);
      addCylinder(villageGroup, 1.4, 0.55, 0.4, 16, stoneTrimMat, x, 2.35, z);
      addCylinder(villageGroup, 1.25, 1.25, 0.05, 16, iceMat, x, 2.56, z);
      addCylinder(villageGroup, 0.14, 0.22, 0.8, 8, stoneTrimMat, x, 2.95, z);
      addCylinder(villageGroup, 0.6, 0.2, 0.25, 12, stoneTrimMat, x, 3.4, z);
      // Icicles where the water used to spill over
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        const h = 0.4 + rng() * 0.5;
        const icicle = new THREE.Mesh(new THREE.ConeGeometry(0.07, h, 5), iceMat);
        icicle.rotation.x = Math.PI;
        icicle.position.set(x + Math.cos(a) * 1.36, 2.46 - h / 2, z + Math.sin(a) * 1.36);
        villageGroup.add(icicle);
      }
      pushCustomCollider(x - 3.0, x + 3.0, z - 1.6, z + 1.6);
      pushCustomCollider(x - 1.6, x + 1.6, z - 3.0, z + 3.0);
      pushCustomCollider(x - 2.35, x + 2.35, z - 2.35, z + 2.35);
    },
    playground(x, z) {
      addCylinder(villageGroup, 5.2, 5.2, 0.05, 24, sharedMat({ color: '#9b7a52', roughness: 0.95 }), x, 0.185, z);
      // Swing set
      const sz = z - 2.4;
      for (const s of [-1, 1]) {
        for (const lean of [-1, 1]) {
          const leg = addCylinder(villageGroup, 0.06, 0.06, 2.75, 6, redMat, x + s * 2.0, 1.5, sz + lean * 0.42);
          leg.rotation.x = -lean * 0.31;
        }
      }
      const bar = addCylinder(villageGroup, 0.06, 0.06, 4.1, 6, redMat, x, 2.8, sz);
      bar.rotation.z = Math.PI / 2;
      for (const s of [-0.9, 0.9]) {
        for (const c of [-0.24, 0.24]) villageGroup.add(makeBox(0.025, 2.1, 0.025, frameMetalMat, x + s + c, 1.75, sz));
        villageGroup.add(makeBox(0.6, 0.06, 0.26, blueMat, x + s, 0.7, sz));
      }
      pushCustomCollider(x - 2.15, x + 2.15, sz - 0.75, sz + 0.75);
      // Climbing tower with a slide
      const tx = x + 1.6;
      const tz = z + 2.1;
      for (const a of [-0.65, 0.65]) for (const b of [-0.65, 0.65]) villageGroup.add(makeBox(0.12, 2.7, 0.12, blueMat, tx + a, 1.5, tz + b, true));
      villageGroup.add(makeBox(1.5, 0.1, 1.5, yellowMat, tx, 1.55, tz, true));
      const cap = new THREE.Mesh(new THREE.ConeGeometry(1.25, 0.9, 4), redMat);
      cap.rotation.y = Math.PI / 4;
      cap.position.set(tx, 3.3, tz);
      villageGroup.add(cap);
      const slide = makeBox(2.7, 0.08, 0.8, yellowMat, tx - 1.9, 0.92, tz, true);
      slide.rotation.z = 0.52;
      villageGroup.add(slide);
      pushCustomCollider(tx - 3.1, tx + 0.75, tz - 0.75, tz + 0.75);
    },
  };

  const quarters = [
    { sx: -1, sz: -1, name: 'City • North Park Pond', feature: 'pond' },
    { sx: 1, sz: -1, name: 'City • North Park Bandstand', feature: 'bandstand' },
    { sx: -1, sz: 1, name: 'City • South Park Fountain', feature: 'fountain' },
    { sx: 1, sz: 1, name: 'City • South Park Playground', feature: 'playground' },
  ];
  // Positions below are for the south-east quarter and mirrored into the others
  for (const { sx, sz, name, feature } of quarters) {
    const X = (x) => sx * x;
    const Z = (z) => sz * z;
    villageGroup.add(makeBox(31.6, 0.05, 17.6, lawnMat, X(26.4), 0.155, Z(32.4), false, true));
    // Path from the avenue around the centerpiece to the far end
    villageGroup.add(makeBox(29.4, 0.03, 2.6, pathMat, X(24.3), 0.19, Z(32), false, true));
    addCylinder(villageGroup, 6.4, 6.4, 0.03, 32, pathMat, X(25), 0.186, Z(32));
    centerpieces[feature](X(25), Z(32));

    // Iron fence and stone gateposts along the avenue
    for (const [z0, z1] of [[24.0, 29.6], [34.4, 41.0]]) {
      const len = z1 - z0;
      const mid = (z0 + z1) / 2;
      for (const y of [0.45, 1.15]) villageGroup.add(makeBox(0.06, 0.06, len, frameMetalMat, X(10.9), y, Z(mid)));
      for (let z = z0 + 0.3; z < z1; z += 0.42) villageGroup.add(makeBox(0.04, 1.15, 0.04, frameMetalMat, X(10.9), 0.75, Z(z)));
      pushCustomCollider(X(10.9) - 0.1, X(10.9) + 0.1, Z(mid) - len / 2, Z(mid) + len / 2);
    }
    for (const z of [29.6, 34.4]) {
      addSolid(makeBox(0.7, 2.6, 0.7, stoneTrimMat, X(10.9), 1.42, Z(z), true), X(10.9), Z(z), 0.35, 0.35);
      villageGroup.add(makeBox(0.9, 0.18, 0.9, stoneTrimMat, X(10.9), 2.8, Z(z)));
    }
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(4.3, 0.85, 0.12),
      new THREE.MeshBasicMaterial({ map: createSignTexture(sz < 0 ? 'North Park' : 'South Park', '#14432a', '#fef9c3', '#d4af37') })
    );
    sign.position.set(X(10.9), 3.35, Z(32));
    sign.rotation.y = Math.PI / 2;
    villageGroup.add(sign);

    // Hedges in front of the shop backs and the outer buildings
    hedge(X(17.5), Z(23.9), 10.0, 0.8);
    hedge(X(33.5), Z(23.9), 11.0, 0.8);
    hedge(X(26.0), Z(40.7), 27.0, 0.8);
    hedge(X(41.7), Z(28.0), 0.8, 6.6);
    hedge(X(41.7), Z(36.8), 0.8, 6.6);

    [[14.0, 26.4, 1.0], [31.8, 38.2, 1.15], [38.8, 26.6, 1.05], [19.6, 38.6, 0.9]].forEach(([x, z, s]) => pine(X(x), Z(z), s));
    [[14.2, 38.0, 1.0], [32.6, 26.4, 0.95], [38.4, 38.6, 0.9]].forEach(([x, z, s]) => oak(X(x), Z(z), s));
    bench(X(18.3), Z(27.2), sz);
    bench(X(26.4), Z(39.6), -sz);
    bench(X(35.2), Z(34.3), -sz);
    lamp(X(17.0), Z(34.2));
    lamp(X(33.0), Z(29.8));
    // Litter bin
    addCylinder(villageGroup, 0.26, 0.22, 0.75, 10, frameMetalMat, X(20.0), 0.55, Z(27.2));
    pushCustomCollider(X(20.0) - 0.26, X(20.0) + 0.26, Z(27.2) - 0.26, Z(27.2) + 0.26);

    customRegions.push({ name, x1: sx > 0 ? 10.6 : -42.5, z1: sz > 0 ? 23.2 : -41.5, x2: sx > 0 ? 42.5 : -10.6, z2: sz > 0 ? 41.5 : -23.2, color: '#2f6b3a' });
  }
}

function buildStage08City(seed, rng, stageCfg) {
  isCityStage = true;
  stageGroundY = 0.08;
  customColliders = [];
  customRegions = [];
  customStairs = [];
  customFloorZones = [];

  const isNight = stageCfg.tod === 'night';
  const roadMat = sharedMat({ color: '#1f2937', roughness: 0.9 });
  const walkMat = sharedMat({ color: '#a8adb3', roughness: 0.88 });
  const stripeMat = sharedMat({ color: '#f8fafc', roughness: 0.8 });
  const plazaMat = sharedMat({ color: '#cbd5e1', roughness: 0.82 });
  const lampPoleMat = sharedMat({ color: '#1f2937', metalness: 0.72, roughness: 0.35 });
  const lampGlowMat = sharedMat({ color: '#fef9c3', emissive: '#fde047', emissiveIntensity: 1.9 });
  const stoneTrimMat = sharedMat({ color: '#d4c9b6', roughness: 0.84 });
  const alleyBrickMat = sharedMat({ color: '#6b4739', roughness: 0.92 });
  const frameMetalMat = sharedMat({ color: '#1a2028', metalness: 0.6, roughness: 0.42 });
  const displayGlassMat = sharedMat({ color: '#94b3cc', transparent: true, opacity: 0.38, roughness: 0.08, metalness: 0.35 });
  const doorMat = sharedMat({ color: '#1e293b', metalness: 0.55, roughness: 0.45 });
  const dumpsterMat = sharedMat({ color: '#15803d', roughness: 0.65, metalness: 0.25 });
  const lidMat = sharedMat({ color: '#0f172a', roughness: 0.75 });
  const junkColors = ['#78350f', '#4b5563', '#334155', '#52525b'];
  const floorMat = sharedMat({ color: '#475569', roughness: 0.72 });
  const wallIntMat = sharedMat({ color: '#e2e8f0', roughness: 0.86 });
  const ceilMat = sharedMat({ color: '#cbd5e1', emissive: '#334155', emissiveIntensity: 0.35, roughness: 0.85 });
  const counterMat = sharedMat({ color: '#5c3317', roughness: 0.72 });

  // Asphalt downtown ground grid
  const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(116, 116), roadMat);
  asphalt.rotation.x = -Math.PI / 2;
  asphalt.position.y = 0.03;
  asphalt.receiveShadow = true;
  villageGroup.add(asphalt);

  // Sidewalk pads lining the 4 street quadrants
  const sidewalkPads = [
    [-27, -27, 36, 36], [27, -27, 36, 36],
    [-27, 27, 36, 36], [27, 27, 36, 36],
  ];
  for (const [bx, bz, bw, bd] of sidewalkPads) {
    villageGroup.add(makeBox(bw, 0.14, bd, walkMat, bx, 0.07, bz, false, true));
  }

  // Central City Plaza + Grand Downtown Christmas Tree
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.1, 0.16, 24), plazaMat);
  plaza.position.set(0, 0.08, 0);
  villageGroup.add(plaza);
  pushCustomCollider(-1.8, 1.8, -1.8, 1.8);
  queueTree(villageGroup, 0, 0.16, 0, createRNG(Math.floor(rng() * 1e9)), 'low', 2.45, 110);

  // Dashed lane stripes & crosswalks
  for (let i = -38; i <= 38; i += 6) {
    if (Math.abs(i) < 10) continue;
    villageGroup.add(makeBox(2.8, 0.015, 0.22, stripeMat, i, 0.045, 0));
    villageGroup.add(makeBox(0.22, 0.015, 2.8, stripeMat, 0, 0.045, i));
  }
  for (let s = -4.2; s <= 4.2; s += 1.4) {
    villageGroup.add(makeBox(0.7, 0.016, 2.2, stripeMat, s, 0.046, -9.8));
    villageGroup.add(makeBox(0.7, 0.016, 2.2, stripeMat, s, 0.046, 9.8));
    villageGroup.add(makeBox(2.2, 0.016, 0.7, stripeMat, -9.8, 0.046, s));
    villageGroup.add(makeBox(2.2, 0.016, 0.7, stripeMat, 9.8, 0.046, s));
  }

  // Helper: Build a realistic multi-story building with bordered windows & BUILT-IN enterable first-floor shop!
  const buildCityTowerWithShop = (cfg, idx) => {
    const { name, x, z, w, d, totalH, style, signColor, face } = cfg;
    const hw = w * 0.5;
    const hd = d * 0.5;
    const shopH = 4.4;
    const upperH = totalH - shopH;

    // 1. Upper architectural tower with realistic framed windows
    const tTex = createRealisticCityFacadeTex(style, isNight, idx + 1);
    tTex.repeat.set(Math.max(1, Math.round(w / 10)), Math.max(1, Math.round(upperH / 12)));
    const tMat = sharedMat({
      map: tTex,
      roughness: style === 'modern-glass' ? 0.28 : 0.78,
      metalness: style === 'modern-glass' ? 0.55 : 0.1,
    });
    villageGroup.add(makeBox(w, upperH, d, tMat, x, shopH + upperH * 0.5, z));

    // Classical projecting cornice ledges at shop roofline & tower roof
    const trimMat = style === 'modern-glass' ? frameMetalMat : stoneTrimMat;
    villageGroup.add(makeBox(w + 0.55, 0.42, d + 0.55, trimMat, x, shopH + 0.18, z));
    villageGroup.add(makeBox(w + 0.7, 0.55, d + 0.7, trimMat, x, totalH + 0.22, z));

    // 2. Built-in ground-floor shop interior (open doorway facing the avenue!)
    villageGroup.add(makeBox(w - 0.2, 0.18, d - 0.2, floorMat, x, 0.09, z, false, true));
    villageGroup.add(makeBox(w - 0.1, 0.2, d - 0.1, ceilMat, x, shopH - 0.1, z));

    // Solid side walls (brick facing alleys) & back wall
    const sideMat = style === 'brick' ? alleyBrickMat : stoneTrimMat;
    villageGroup.add(makeBox(0.28, shopH, d, sideMat, x - hw + 0.14, shopH * 0.5, z));
    villageGroup.add(makeBox(0.28, shopH, d, sideMat, x + hw - 0.14, shopH * 0.5, z));
    pushCustomCollider(x - hw, x - hw + 0.28, z - hd, z + hd);
    pushCustomCollider(x + hw - 0.28, x + hw, z - hd, z + hd);

    const backZ = face === 'south' ? z - hd + 0.14 : z + hd - 0.14;
    const frontZ = face === 'south' ? z + hd - 0.14 : z - hd + 0.14;
    // The back wall fits between the side walls so their edges never share a plane
    const inward = face === 'south' ? 1 : -1;
    const innerW = w - 0.56;
    villageGroup.add(makeBox(innerW, shopH, 0.24, sideMat, x, shopH * 0.5, backZ));
    villageGroup.add(makeBox(innerW, shopH, 0.04, wallIntMat, x, shopH * 0.5, backZ + inward * 0.15));
    pushCustomCollider(x - hw, x + hw, backZ - 0.14, backZ + 0.14);

    // Realistic framed ground-floor storefront with pilasters, display windows & wide 3.6m doorway
    const doorW = Math.min(3.6, w - 3.6);
    const sideW = (w - doorW) * 0.5;
    for (const side of [-1, 1]) {
      const sx = x + side * (hw - sideW * 0.5);
      // Lower stone/brick bulkhead under display window
      villageGroup.add(makeBox(sideW - 0.06, 0.9, 0.22, sideMat, sx, 0.45, frontZ));
      // Upper header above display window
      villageGroup.add(makeBox(sideW - 0.06, 0.9, 0.22, sideMat, sx, shopH - 0.45, frontZ));
      // Corner pilaster column (classic NYC look!)
      villageGroup.add(makeBox(0.58, shopH, 0.42, trimMat, x + side * (hw - 0.23), shopH * 0.5, frontZ));
      // Recessed display window glass with dark metal border & mullion
      const winW = Math.max(0.8, sideW - 0.72);
      const winH = shopH - 1.8;
      const winX = x + side * (doorW * 0.5 + 0.12 + winW * 0.5);
      villageGroup.add(makeBox(winW, winH, 0.08, displayGlassMat, winX, 0.9 + winH * 0.5, frontZ));
      villageGroup.add(makeBox(winW + 0.14, 0.12, 0.16, frameMetalMat, winX, 0.92, frontZ));
      villageGroup.add(makeBox(winW + 0.14, 0.12, 0.16, frameMetalMat, winX, shopH - 0.92, frontZ));
      villageGroup.add(makeBox(0.1, winH, 0.16, frameMetalMat, winX, 0.9 + winH * 0.5, frontZ));
    }
    villageGroup.add(makeBox(doorW + 0.2, 1.0, 0.25, sideMat, x, shopH - 0.5, frontZ));
    pushCustomCollider(x - hw, x - hw + sideW, frontZ - 0.14, frontZ + 0.14);
    pushCustomCollider(x + hw - sideW, x + hw, frontZ - 0.14, frontZ + 0.14);

    // Classic storefront sign mounted cleanly under cornice
    const signZ = face === 'south' ? z + hd + 0.34 : z - hd - 0.34;
    const signTex = createSignTexture(name.replace('City • ', ''), signColor, '#fef9c3', '#e2e8f0');
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(Math.min(w - 1.4, 7.2), 0.92, 0.16),
      new THREE.MeshBasicMaterial({ map: signTex })
    );
    sign.position.set(x, shopH + 0.2, signZ);
    villageGroup.add(sign);

    // Warm interior ceiling light & shop counter
    const lightDisc = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 8), lampGlowMat);
    lightDisc.position.set(x, shopH - 0.42, z);
    villageGroup.add(lightDisc);
    registerLightFixture(x, shopH - 0.62, z, '#ffe4b5', 11.5, 16);
    const counterZ = face === 'south' ? z - hd + 1.4 : z + hd - 1.4;
    villageGroup.add(makeBox(Math.min(w - 2.6, 4.4), 0.96, 1.0, counterMat, x, 0.54, counterZ));
    pushCustomCollider(x - 2.2, x + 2.2, counterZ - 0.5, counterZ + 0.5);

    customRegions.push({ name, x1: x - hw, z1: z - hd, x2: x + hw, z2: z + hd, color: signColor });
    orbs.push(createFloatingCosmicOrb(x, 1.35, z, rng));
  };

  // Helper: Populate an alleyway between two lined buildings with a BRICK BACK WALL, side doors, dumpsters, junk & graffiti!
  const populateAlley = (ax, zStart, zEnd, alleyW, backEnd = 'north') => {
    const minZ = Math.min(zStart, zEnd);
    const maxZ = Math.max(zStart, zEnd);
    const midZ = (minZ + maxZ) * 0.5;
    const leftWallX = ax - alleyW * 0.5 + 0.04;
    const rightWallX = ax + alleyW * 0.5 - 0.04;

    // Solid weathered brick wall blocking the rear end of every back alley!
    const backWallZ = backEnd === 'north' ? minZ + 0.3 : maxZ - 0.3;
    villageGroup.add(makeBox(alleyW, 4.8, 0.44, alleyBrickMat, ax, 2.4, backWallZ));
    villageGroup.add(makeBox(alleyW, 0.24, 0.58, stoneTrimMat, ax, 4.85, backWallZ));
    pushCustomCollider(ax - alleyW * 0.5 - 0.2, ax + alleyW * 0.5 + 0.2, backWallZ - 0.25, backWallZ + 0.25);

    // Metal side service doors on both alley walls
    const door1 = makeBox(0.12, 2.3, 1.25, doorMat, leftWallX, 1.2, midZ - 1.4);
    const door2 = makeBox(0.12, 2.3, 1.25, doorMat, rightWallX, 1.2, midZ + 1.4);
    villageGroup.add(door1, door2);

    // Green dumpster tucked against the left alley wall
    const dumpX = ax - alleyW * 0.5 + 0.72;
    const dumpZ = midZ + 1.2;
    villageGroup.add(makeBox(1.15, 1.12, 2.1, dumpsterMat, dumpX, 0.62, dumpZ));
    villageGroup.add(makeBox(1.22, 0.14, 2.18, lidMat, dumpX, 1.24, dumpZ));
    pushCustomCollider(dumpX - 0.62, dumpX + 0.62, dumpZ - 1.08, dumpZ + 1.08);

    // Pile of junk / cardboard & metal crates along the right alley wall
    const junkX = ax + alleyW * 0.5 - 0.62;
    const junkZ = midZ - 1.5;
    for (let j = 0; j < 4; j++) {
      const jm = sharedMat({ color: junkColors[j % junkColors.length], roughness: 0.9 });
      const jw = 0.55 + rng() * 0.35;
      const jh = 0.42 + rng() * 0.38;
      const jd = 0.55 + rng() * 0.35;
      const ox = (rng() - 0.5) * 0.35;
      const oz = (rng() - 0.5) * 1.4;
      villageGroup.add(makeBox(jw, jh, jd, jm, junkX + ox, jh * 0.5 + 0.08, junkZ + oz));
    }
    pushCustomCollider(junkX - 0.65, junkX + 0.55, junkZ - 1.15, junkZ + 1.15);

    // Randomized neon spray graffiti decals on BOTH alley brick walls + the brick back wall!
    for (const [gx, gz, rotY] of [
      [leftWallX + 0.05, midZ + 1.6, Math.PI / 2],
      [leftWallX + 0.05, midZ - 2.6, Math.PI / 2],
      [rightWallX - 0.05, midZ - 0.4, -Math.PI / 2],
      [rightWallX - 0.05, midZ + 2.8, -Math.PI / 2],
      [ax, backWallZ + (backEnd === 'north' ? 0.25 : -0.25), backEnd === 'north' ? 0 : Math.PI],
    ]) {
      const gTex = createCityGraffitiTexture(rng);
      const gMat = new THREE.MeshBasicMaterial({ map: gTex, transparent: true, depthWrite: false });
      const decal = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.95), gMat);
      decal.position.set(gx, 2.0 + (rng() - 0.5) * 0.45, gz);
      decal.rotation.y = rotY;
      villageGroup.add(decal);
    }

    // Alley overhead service bulb
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), lampGlowMat);
    bulb.position.set(ax, 3.9, midZ);
    villageGroup.add(bulb);
    registerLightFixture(ax, 3.72, midZ, '#ffd28a', 9.0, 14);
  };

  // 8 Large Multi-Story City Buildings with REAL Bordered Windows & Built-In Ground-Floor Shops!
  const shopTowers = [
    // North-West block (facing South onto E-W Avenue)
    { name: 'City • Holiday Bakery', x: -17.5, z: -17.5, w: 11, d: 11, totalH: 22, style: 'limestone', signColor: '#7f1d1d', face: 'south' },
    { name: 'City • Metro Books', x: -33.5, z: -17.5, w: 12, d: 11, totalH: 30, style: 'brick', signColor: '#1e3a8a', face: 'south' },
    // North-East block (facing South onto E-W Avenue)
    { name: 'City • Starlight Café', x: 17.5, z: -17.5, w: 11, d: 11, totalH: 28, style: 'limestone', signColor: '#134e4a', face: 'south' },
    { name: 'City • Toy Emporium', x: 33.5, z: -17.5, w: 12, d: 11, totalH: 34, style: 'modern-glass', signColor: '#581c87', face: 'south' },
    // South-West block (facing North onto E-W Avenue)
    { name: 'City • Winter Arcade', x: -17.5, z: 17.5, w: 11, d: 11, totalH: 25, style: 'brick', signColor: '#581c87', face: 'north' },
    { name: 'City • Alpine Gear', x: -33.5, z: 17.5, w: 12, d: 11, totalH: 32, style: 'modern-glass', signColor: '#134e4a', face: 'north' },
    // South-East block (facing North onto E-W Avenue)
    { name: 'City • City Cinema', x: 17.5, z: 17.5, w: 11, d: 11, totalH: 26, style: 'limestone', signColor: '#7f1d1d', face: 'north' },
    { name: 'City • Gift Gallery', x: 33.5, z: 17.5, w: 12, d: 11, totalH: 36, style: 'brick', signColor: '#1e3a8a', face: 'north' },
  ];
  shopTowers.forEach((st, idx) => buildCityTowerWithShop(st, idx));

  // Alleyways between each pair of buildings, each closed off at the back with a solid brick wall!
  populateAlley(-25.25, -23, -12, 4.5, 'north');
  populateAlley(25.25, -23, -12, 4.5, 'north');
  populateAlley(-25.25, 12, 23, 4.5, 'south');
  populateAlley(25.25, 12, 23, 4.5, 'south');

  // Solid Outer Perimeter Wall of Tall Realistic City Buildings (blocks leaving the area naturally!)
  const perimStyles = ['limestone', 'brick', 'modern-glass'];
  let pIdx = 10;
  const addPerimBlock = (x, z, w, d, h) => {
    const st = perimStyles[pIdx % perimStyles.length];
    const pTex = createRealisticCityFacadeTex(st, isNight, pIdx++);
    pTex.repeat.set(Math.max(1, Math.round(w / 10)), Math.max(1, Math.round(h / 12)));
    const pMat = sharedMat({
      map: pTex,
      roughness: st === 'modern-glass' ? 0.28 : 0.8,
      metalness: st === 'modern-glass' ? 0.55 : 0.1,
    });
    villageGroup.add(makeBox(w, h, d, pMat, x, h * 0.5, z));
    villageGroup.add(makeBox(w + 0.4, 0.5, d + 0.4, st === 'modern-glass' ? frameMetalMat : stoneTrimMat, x, h + 0.2, z));
    pushCustomCollider(x - w * 0.5, x + w * 0.5, z - d * 0.5, z + d * 0.5);
  };
  for (let px = -46; px <= 46; px += 11.5) {
    addPerimBlock(px, -45.5, 11.5, 8, 22 + rng() * 20);
    addPerimBlock(px, 45.5, 11.5, 8, 22 + rng() * 20);
  }
  for (let pz = -36; pz <= 36; pz += 12) {
    addPerimBlock(-46.5, pz, 8, 12, 22 + rng() * 20);
    addPerimBlock(46.5, pz, 8, 12, 22 + rng() * 20);
  }

  buildCityParks(rng, { lampPoleMat, lampGlowMat, stoneTrimMat, frameMetalMat });

  // Small Sidewalk Street Trees in Square Metal Grates (just like the reference photo!)
  const grateMat = sharedMat({ color: '#334155', metalness: 0.65, roughness: 0.45 });
  const barkMat = sharedMat({ color: '#4a3b2c', roughness: 0.92 });
  const leafMat1 = sharedMat({ color: '#2f5d38', roughness: 0.88, flatShading: true });
  const leafMat2 = sharedMat({ color: '#457343', roughness: 0.88, flatShading: true });
  const streetTreeSpots = [
    [-12.5, -10.0], [-25.0, -10.0], [12.5, -10.0], [25.0, -10.0],
    [-12.5, 10.0], [-25.0, 10.0], [12.5, 10.0], [25.0, 10.0],
    [-10.0, -16.0], [-10.0, 16.0], [10.0, -16.0], [10.0, 16.0],
  ];
  for (const [tx, tz] of streetTreeSpots) {
    const tGroup = new THREE.Group();
    tGroup.position.set(tx, 0.14, tz);
    // Flush square metal tree grate
    tGroup.add(makeBox(1.55, 0.04, 1.55, grateMat, 0, 0.01, 0));
    // Slender trunk
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 2.35, 7), barkMat);
    trunk.position.y = 1.18;
    trunk.castShadow = true;
    tGroup.add(trunk);
    // Airy layered small deciduous canopy
    const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.88, 0), leafMat1);
    c1.position.set(0, 2.75, 0);
    c1.scale.set(1.15, 0.85, 1.15);
    const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.68, 0), leafMat2);
    c2.position.set(0.35, 3.25, 0.2);
    const c3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.62, 0), leafMat1);
    c3.position.set(-0.32, 3.1, -0.22);
    tGroup.add(c1, c2, c3);
    villageGroup.add(tGroup);
    pushCustomCollider(tx - 0.35, tx + 0.35, tz - 0.35, tz + 0.35);
  }

  // Streetlamps lining the main avenues
  for (let p = -36; p <= 36; p += 14) {
    if (Math.abs(p) < 10) continue;
    for (const [lx, lz] of [[p, -9.8], [p, 9.8], [-9.8, p], [9.8, p]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 4.6, 8), lampPoleMat);
      pole.position.set(lx, 2.3, lz);
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), lampGlowMat);
      globe.position.set(lx, 4.75, lz);
      villageGroup.add(pole, globe);
      registerLightFixture(lx, 4.65, lz, '#ffcf66', 12.5, 20);
    }
  }

  // Cosmic Orbs in alleyways & along avenues (on top of the 8 built-in shop orbs!)
  const extraOrbs = [
    [-25.25, 1.35, -17.5], [25.25, 1.35, -17.5],
    [-25.25, 1.35, 17.5], [25.25, 1.35, 17.5],
    [-24, 1.35, 0], [24, 1.35, 0],
    // One in each corner of the city parks
    [-37.5, 1.35, -35.5], [37.5, 1.35, -35.5], [-37.5, 1.35, 35.5], [37.5, 1.35, 35.5],
    [0, 1.35, -22], [0, 1.35, 22],
  ];
  for (const [ox, oy, oz] of extraOrbs) {
    if (orbs.length >= stageCfg.orbCount) break;
    orbs.push(createFloatingCosmicOrb(ox, oy, oz, rng));
  }
  if (orbCountEl) orbCountEl.textContent = '0';
  if (orbTotalEl) orbTotalEl.textContent = String(orbs.length);

  // Abundant Snowballs across the avenues
  for (let i = 0; i < 24; i++) {
    const onX = i % 2 === 0;
    const sx = onX ? (rng() - 0.5) * 74 : (rng() - 0.5) * 14;
    const sz = onX ? (rng() - 0.5) * 14 : (rng() - 0.5) * 74;
    if (Math.hypot(sx, sz) < 5) continue;
    spawnSnowballPickup(sx, 1.05, sz, rng, rng() < 0.35 ? 5 : 1);
  }

  // Patrolling enemies across the downtown avenues
  const enemySpots = [
    [-16, 0], [16, 0], [0, -16], [0, 16], [-30, 0], [30, 0],
    [0, -28], [0, 28], [-12, -32], [12, -32], [-12, 32], [12, 32], [20, -29],
  ];
  for (let r = 0; r < stageCfg.robots; r++) {
    const [rx, rz] = enemySpots[r % enemySpots.length];
    enemies.push(createRobotEnemy(rx, rz, rng));
  }
  for (let s = 0; s < stageCfg.snowmen; s++) {
    const [sx, sz] = enemySpots[(stageCfg.robots + s) % enemySpots.length];
    enemies.push(createSnowmanEnemy(sx, sz, rng));
  }

  scene.add(villageGroup);
  buildingsEl.textContent = stageNum === 9 ? 'Snowy Metropolis' : 'Downtown City';
  renderer.shadowMap.needsUpdate = true;
  playerPos.set(-10.5, 1.65, 5.5);
  yaw = -0.5;
  pitch = 0.04;
}

// ---------- Stages 10 & 11: Forest Levels with Wooden Huts ----------
function buildStage10ForestHuts(seed, rng, stageCfg) {
  isForestHutsStage = true;
  stageGroundY = 0.08;
  customColliders = [];
  customRegions = [];
  customStairs = [];
  customFloorZones = [];

  // Rich forest floor covering the snow ground
  const floorColor = stageCfg.tod === 'night' ? '#1f2b1c' : '#324227';
  const forestFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 140),
    sharedMat({ color: floorColor, roughness: 0.96 })
  );
  forestFloor.rotation.x = -Math.PI / 2;
  forestFloor.position.y = 0.04;
  forestFloor.receiveShadow = true;
  villageGroup.add(forestFloor);

  const trailMat = sharedMat({ color: '#6b533b', roughness: 0.95 });
  const logWallMat = sharedMat({ color: '#784e2e', roughness: 0.9 });
  const trimMat = sharedMat({ color: '#452814', roughness: 0.88 });
  const roofMat = sharedMat({ color: '#5c3317', roughness: 0.86 });
  const hutFloorMat = sharedMat({ color: '#8c6239', roughness: 0.88 });
  const glowWinMat = sharedMat({ color: '#fef3c7', emissive: '#f59e0b', emissiveIntensity: 1.5 });

  // Central Campfire Clearing
  const clearing = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 8.2, 0.06, 20), trailMat);
  clearing.position.set(0, 0.05, 0);
  villageGroup.add(clearing);

  // Glowing animated campfire in the center
  const fireRingMat = sharedMat({ color: '#64748b', roughness: 0.9 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), fireRingMat);
    rock.position.set(Math.cos(a) * 0.95, 0.16, Math.sin(a) * 0.95);
    villageGroup.add(rock);
  }
  const flame1 = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.35, 8), new THREE.MeshBasicMaterial({ color: '#f97316' }));
  flame1.position.set(0, 0.72, 0);
  const flame2 = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.95, 8), new THREE.MeshBasicMaterial({ color: '#fde047' }));
  flame2.position.set(0, 0.62, 0);
  villageGroup.add(flame1, flame2);
  pushCustomCollider(-1.2, 1.2, -1.2, 1.2);
  campfireUpdater = {
    dynamicRoots: [flame1, flame2],
    update(elapsed) {
      const f = 1 + Math.sin(elapsed * 14) * 0.14;
      flame1.scale.set(1, f, 1);
      flame2.scale.set(1, 1 + Math.cos(elapsed * 18) * 0.18, 1);
    },
  };

  // 6 Rustic Wooden Huts around the forest connected by dirt trails
  const hutDefs = [
    { name: 'Forest • Pinewood Hut', x: -24, z: -18, w: 7.4, d: 6.4, face: 'south' },
    { name: 'Forest • Cedar Cabin', x: 24, z: -18, w: 7.4, d: 6.4, face: 'south' },
    { name: 'Forest • Timber Lodge', x: -30, z: 8, w: 7.8, d: 6.6, face: 'east' },
    { name: 'Forest • Mossy Hut', x: 30, z: 8, w: 7.8, d: 6.6, face: 'west' },
    { name: 'Forest • Birch Outpost', x: -16, z: 28, w: 7.0, d: 6.2, face: 'north' },
    { name: 'Forest • Ranger Cabin', x: 18, z: 28, w: 7.0, d: 6.2, face: 'north' },
  ];

  for (const h of hutDefs) {
    // Dirt trail from campfire clearing to hut
    const dx = h.x;
    const dz = h.z;
    const tLen = Math.hypot(dx, dz);
    const trail = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.04, tLen), trailMat);
    trail.position.set(dx * 0.5, 0.055, dz * 0.5);
    trail.rotation.y = Math.atan2(dx, dz);
    villageGroup.add(trail);

    const hw = h.w * 0.5;
    const hd = h.d * 0.5;
    const hh = 3.2;

    // Raised wooden hut floor
    villageGroup.add(makeBox(h.w, 0.16, h.d, hutFloorMat, h.x, 0.08, h.z, false, true));
    // Pitched rustic shingle roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(hw, hd) * 1.48, 2.55, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(h.x, hh + 1.28, h.z);
    villageGroup.add(roof);

    // Build 4 walls with a wide open doorway facing the clearing
    const sides = [
      { side: 'north', x1: h.x - hw, z1: h.z - hd, x2: h.x + hw, z2: h.z - hd },
      { side: 'south', x1: h.x - hw, z1: h.z + hd, x2: h.x + hw, z2: h.z + hd },
      { side: 'west', x1: h.x - hw, z1: h.z - hd, x2: h.x - hw, z2: h.z + hd },
      { side: 'east', x1: h.x + hw, z1: h.z - hd, x2: h.x + hw, z2: h.z + hd },
    ];
    for (const s of sides) {
      const horiz = Math.abs(s.z2 - s.z1) < 0.01;
      const sLen = Math.hypot(s.x2 - s.x1, s.z2 - s.z1);
      const mx = (s.x1 + s.x2) * 0.5;
      const mz = (s.z1 + s.z2) * 0.5;
      if (s.side === h.face) {
        const doorW = 2.4;
        const sw = (sLen - doorW) * 0.5;
        if (horiz) {
          villageGroup.add(makeBox(sw, hh, 0.28, logWallMat, s.x1 + sw * 0.5, hh * 0.5, mz));
          villageGroup.add(makeBox(sw, hh, 0.28, logWallMat, s.x2 - sw * 0.5, hh * 0.5, mz));
          villageGroup.add(makeBox(doorW + 0.1, 0.75, 0.28, trimMat, mx, hh - 0.375, mz));
          pushCustomCollider(s.x1, s.x1 + sw, mz - 0.14, mz + 0.14);
          pushCustomCollider(s.x2 - sw, s.x2, mz - 0.14, mz + 0.14);
        } else {
          villageGroup.add(makeBox(0.28, hh, sw, logWallMat, mx, hh * 0.5, s.z1 + sw * 0.5));
          villageGroup.add(makeBox(0.28, hh, sw, logWallMat, mx, hh * 0.5, s.z2 - sw * 0.5));
          villageGroup.add(makeBox(0.28, 0.75, doorW + 0.1, trimMat, mx, hh - 0.375, mz));
          pushCustomCollider(mx - 0.14, mx + 0.14, s.z1, s.z1 + sw);
          pushCustomCollider(mx - 0.14, mx + 0.14, s.z2 - sw, s.z2);
        }
      } else {
        if (horiz) {
          villageGroup.add(makeBox(sLen, hh, 0.28, logWallMat, mx, hh * 0.5, mz));
          villageGroup.add(makeBox(1.5, 1.0, 0.34, glowWinMat, mx, 1.75, mz));
          pushCustomCollider(s.x1, s.x2, mz - 0.14, mz + 0.14);
        } else {
          villageGroup.add(makeBox(0.28, hh, sLen, logWallMat, mx, hh * 0.5, mz));
          villageGroup.add(makeBox(0.34, 1.0, 1.5, glowWinMat, mx, 1.75, mz));
          pushCustomCollider(mx - 0.14, mx + 0.14, s.z1, s.z2);
        }
      }
    }

    // Warm interior lantern & rustic table
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), glowWinMat);
    lantern.position.set(h.x, hh - 0.45, h.z);
    villageGroup.add(lantern);
    registerLightFixture(h.x, hh - 0.62, h.z, '#fbbf24', 11.0, 14);
    customRegions.push({ name: h.name, x1: h.x - hw, z1: h.z - hd, x2: h.x + hw, z2: h.z + hd, color: '#784e2e' });
    orbs.push(createFloatingCosmicOrb(h.x, 1.35, h.z, rng));
  }

  // Dense instanced pine & woodland forest surrounding huts and trails
  const treeCoords = [];
  for (let i = 0; i < 250; i++) {
    const tx = (rng() - 0.5) * 120;
    const tz = (rng() - 0.5) * 108;
    if (Math.hypot(tx, tz) < 8.5 || Math.hypot(tx, tz - 9.5) < 4.8) continue;
    let blocked = false;
    for (const h of hutDefs) {
      if (Math.abs(tx - h.x) < h.w * 0.5 + 3.2 && Math.abs(tz - h.z) < h.d * 0.5 + 3.2) {
        blocked = true;
        break;
      }
    }
    if (!blocked) treeCoords.push([tx, tz, 0.9 + rng() * 0.95]);
  }
  const dummy = new THREE.Object3D();
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 2.2, 7);
  const cone1Geo = new THREE.ConeGeometry(1.75, 3.8, 7);
  const cone2Geo = new THREE.ConeGeometry(1.2, 2.9, 7);
  const trunkMat = sharedMat({ color: '#452c1e', roughness: 0.92 });
  const pineMat = sharedMat({ color: '#1b4332', roughness: 0.88 });
  const pine2Mat = sharedMat({ color: '#2d5a3b', roughness: 0.88 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);
  const c1 = new THREE.InstancedMesh(cone1Geo, pineMat, treeCoords.length);
  const c2 = new THREE.InstancedMesh(cone2Geo, pine2Mat, treeCoords.length);
  treeCoords.forEach(([tx, tz, sc], i) => {
    dummy.rotation.set(0, i * 0.5, 0);
    dummy.scale.setScalar(sc);
    dummy.position.set(tx, 1.1 * sc, tz);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    dummy.position.set(tx, 3.2 * sc, tz);
    dummy.updateMatrix();
    c1.setMatrixAt(i, dummy.matrix);
    dummy.position.set(tx, 5.2 * sc, tz);
    dummy.updateMatrix();
    c2.setMatrixAt(i, dummy.matrix);
    // Solid trunk collider so player & enemies cannot walk through forest trees!
    const tr = 0.32 * sc;
    pushCustomCollider(tx - tr, tx + tr, tz - tr, tz + tr, 'all');
  });
  trunks.instanceMatrix.needsUpdate = true;
  c1.instanceMatrix.needsUpdate = true;
  c2.instanceMatrix.needsUpdate = true;
  villageGroup.add(trunks, c1, c2);

  // Forest clearing orbs to reach stageCfg.orbCount
  const extraOrbs = [
    [-12, 1.35, -9], [12, 1.35, -9], [-15, 1.35, 4], [15, 1.35, 4],
    [-8, 1.35, 14], [9, 1.35, 14], [0, 1.35, -26], [0, 1.35, 32],
    [-38, 1.35, -14], [38, 1.35, -14],
  ];
  for (const [ox, oy, oz] of extraOrbs) {
    if (orbs.length >= stageCfg.orbCount) break;
    orbs.push(createFloatingCosmicOrb(ox, oy, oz, rng));
  }
  if (orbCountEl) orbCountEl.textContent = '0';
  if (orbTotalEl) orbTotalEl.textContent = String(orbs.length);

  // Abundant Snowballs along forest paths
  for (let i = 0; i < 24; i++) {
    const sx = (rng() - 0.5) * 66;
    const sz = (rng() - 0.5) * 58;
    if (Math.hypot(sx, sz) < 4) continue;
    spawnSnowballPickup(sx, 1.0, sz, rng, rng() < 0.35 ? 5 : 1);
  }

  // Enemies patrolling the forest clearings
  const enemySpots = [
    [-14, -10], [14, -10], [-18, 12], [18, 12], [0, -20],
    [-10, 20], [12, 20], [-26, -6], [26, -6], [0, 26], [26, 20], [-26, 20], [0, -30],
  ];
  for (let r = 0; r < stageCfg.robots; r++) {
    const [rx, rz] = enemySpots[r % enemySpots.length];
    enemies.push(createRobotEnemy(rx, rz, rng));
  }
  for (let s = 0; s < stageCfg.snowmen; s++) {
    const [sx, sz] = enemySpots[(stageCfg.robots + s) % enemySpots.length];
    enemies.push(createSnowmanEnemy(sx, sz, rng));
  }

  scene.add(villageGroup);
  buildingsEl.textContent = stageNum === 11 ? 'Misty Forest Huts' : 'Woodland Huts';
  renderer.shadowMap.needsUpdate = true;
  playerPos.set(0, 1.65, 9.5);
  yaw = 0.0;
  pitch = 0.0;
}

// ---------- Stages 12 & 13: Grand Hotel Lobby & Upper Conference Level ----------
function buildStage12Hotel(seed, rng, stageCfg) {
  isHotelStage = true;
  stageGroundY = 0.08;
  customUpperFloorY = 4.6;
  customColliders = [];
  customRegions = [];
  customStairs = [];
  customFloorZones = [];

  const LOBBY_HW = 22;
  const LOBBY_HD = 18;
  const TOTAL_H = 9.8;
  const UP_Y = customUpperFloorY;

  const marbleMat = sharedMat({ color: '#e2e8f0', roughness: 0.25, metalness: 0.1 });
  const carpetMat = sharedMat({ color: '#7f1d1d', roughness: 0.92 });
  const wallMat = sharedMat({ color: '#f1f5f9', roughness: 0.88 });
  const woodMat = sharedMat({ color: '#5c3317', roughness: 0.7 });
  const brassMat = sharedMat({ color: '#d4af37', metalness: 0.78, roughness: 0.28 });
  const ceilMat = sharedMat({ color: '#cbd5e1', emissive: '#334155', emissiveIntensity: 0.35, roughness: 0.85 });
  const glassMat = sharedMat({ color: '#dbeafe', transparent: true, opacity: 0.22, roughness: 0.08 });
  const glowMat = sharedMat({ color: '#fef9c3', emissive: '#fde047', emissiveIntensity: 1.75 });
  const screenMat = sharedMat({ color: '#0ea5e9', emissive: '#0284c7', emissiveIntensity: 1.2 });

  // Ground-floor polished marble lobby & red runner carpet
  villageGroup.add(makeBox(LOBBY_HW * 2, 0.16, LOBBY_HD * 2, marbleMat, 0, 0, 0, false, true));
  villageGroup.add(makeBox(6.8, 0.04, 16, carpetMat, 0, 0.095, 8.5));
  // Grand atrium ceiling
  villageGroup.add(makeBox(LOBBY_HW * 2 + 0.6, 0.28, LOBBY_HD * 2 + 0.6, ceilMat, 0, TOTAL_H, 0));

  // Outer atrium walls with panoramic front windows overlooking winter scene
  // Back wall (z = -LOBBY_HD) has a grand double door leading to the First-Floor Grand Conference Hall!
  const winOpts = (w) => ({ windowWidth: w, windowBottom: 1.1, windowTop: 7.4, frameMat: brassMat, glassMat });
  addFactoryWall(villageGroup, -LOBBY_HW, LOBBY_HD, LOBBY_HW, LOBBY_HD, TOTAL_H, wallMat, winOpts(30));
  addFactoryWall(villageGroup, -LOBBY_HW, -LOBBY_HD, -LOBBY_HW, LOBBY_HD, TOTAL_H, wallMat, winOpts(18));
  addFactoryWall(villageGroup, LOBBY_HW, -LOBBY_HD, LOBBY_HW, LOBBY_HD, TOTAL_H, wallMat, winOpts(18));
  factoryColliders = [];

  // North lobby wall split for the wide Double Doorway (4.4m wide, 3.6m tall) behind the staircase!
  const ddHalfW = 2.2;
  const sideWallW = LOBBY_HW - ddHalfW;
  villageGroup.add(makeBox(sideWallW, TOTAL_H, 0.34, wallMat, -LOBBY_HW + sideWallW * 0.5, TOTAL_H * 0.5, -LOBBY_HD));
  villageGroup.add(makeBox(sideWallW, TOTAL_H, 0.34, wallMat, LOBBY_HW - sideWallW * 0.5, TOTAL_H * 0.5, -LOBBY_HD));
  villageGroup.add(makeBox(ddHalfW * 2 + 0.1, TOTAL_H - 3.6, 0.34, wallMat, 0, 3.6 + (TOTAL_H - 3.6) * 0.5, -LOBBY_HD));
  pushCustomCollider(-LOBBY_HW, -ddHalfW, -LOBBY_HD - 0.18, -LOBBY_HD + 0.18, 'down');
  pushCustomCollider(ddHalfW, LOBBY_HW, -LOBBY_HD - 0.18, -LOBBY_HD + 0.18, 'down');
  pushCustomCollider(-LOBBY_HW, LOBBY_HW, -LOBBY_HD - 0.18, -LOBBY_HD + 0.18, 'up');

  // Grand propped-open mahogany & brass double doors framing the entrance
  for (const side of [-1, 1]) {
    const doorPivot = new THREE.Group();
    doorPivot.position.set(side * ddHalfW, 0.08, -LOBBY_HD);
    doorPivot.rotation.y = side * -1.15; // swung open cleanly into the Grand Conference Hall!
    const leaf = makeBox(ddHalfW - 0.05, 3.55, 0.14, woodMat, -side * (ddHalfW * 0.5), 1.775, 0);
    const handle = makeBox(0.08, 0.5, 0.22, brassMat, -side * (ddHalfW - 0.32), 1.35, 0);
    doorPivot.add(leaf, handle);
    villageGroup.add(doorPivot);
  }
  const hallSignTex = createSignTexture('GRAND CONFERENCE HALL', '#451a03', '#fef9c3', '#d4af37');
  const hallSign = new THREE.Mesh(
    new THREE.BoxGeometry(5.8, 0.85, 0.14),
    new THREE.MeshBasicMaterial({ map: hallSignTex })
  );
  hallSign.position.set(0, 4.15, -LOBBY_HD + 0.26);
  villageGroup.add(hallSign);

  // ---------- First-Floor Grand Conference Hall (behind the staircase, z: -42 .. -18) ----------
  const HALL_HW = 18;
  const HALL_Z1 = -42;
  const HALL_Z2 = -LOBBY_HD;
  const HALL_H = 4.4;
  const hallD = HALL_Z2 - HALL_Z1;
  const hallMidZ = (HALL_Z1 + HALL_Z2) * 0.5;
  const linenMat = sharedMat({ color: '#f8fafc', roughness: 0.82 });
  const silverMat = sharedMat({ color: '#e2e8f0', metalness: 0.85, roughness: 0.2 });

  // Banquet carpet floor & coffered ceiling
  villageGroup.add(makeBox(HALL_HW * 2, 0.16, hallD, carpetMat, 0, 0, hallMidZ, false, true));
  villageGroup.add(makeBox(HALL_HW * 2 + 0.4, 0.24, hallD + 0.4, ceilMat, 0, HALL_H, hallMidZ));
  // Perimeter walls of the Grand Conference Hall
  villageGroup.add(makeBox(HALL_HW * 2, HALL_H, 0.34, wallMat, 0, HALL_H * 0.5, HALL_Z1));
  villageGroup.add(makeBox(0.34, HALL_H, hallD, wallMat, -HALL_HW, HALL_H * 0.5, hallMidZ));
  villageGroup.add(makeBox(0.34, HALL_H, hallD, wallMat, HALL_HW, HALL_H * 0.5, hallMidZ));
  pushCustomCollider(-HALL_HW, HALL_HW, HALL_Z1 - 0.18, HALL_Z1 + 0.18, 'down');
  pushCustomCollider(-HALL_HW - 0.18, -HALL_HW + 0.18, HALL_Z1, HALL_Z2, 'down');
  pushCustomCollider(HALL_HW - 0.18, HALL_HW + 0.18, HALL_Z1, HALL_Z2, 'down');

  // Ceiling light fixtures across the banquet hall
  for (const lx of [-10, 0, 10]) {
    for (const lz of [-24, -34]) {
      const fixture = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 0.12, 12), glowMat);
      fixture.position.set(lx, HALL_H - 0.18, lz);
      villageGroup.add(fixture);
    }
  }

  // Raised Presentation Stage & Giant Projector Screen at far north end
  villageGroup.add(makeBox(12.4, 0.55, 4.4, woodMat, 0, 0.35, -39.2));
  villageGroup.add(makeBox(0.95, 1.15, 0.65, woodMat, 0, 1.18, -37.8)); // Speaker lectern
  pushCustomCollider(-6.2, 6.2, -41.4, -37.0, 'down');

  const projTex = createProjectorScreenTexture();
  const projScreen = new THREE.Mesh(
    new THREE.BoxGeometry(11.2, 3.45, 0.16),
    new THREE.MeshBasicMaterial({ map: projTex })
  );
  projScreen.position.set(0, 2.55, -41.68);
  villageGroup.add(projScreen);
  villageGroup.add(makeBox(11.5, 3.7, 0.1, brassMat, 0, 2.55, -41.76));

  // Rows of Banquet / Conference Tables with white tablecloths & chairs
  const tableRows = [-25.2, -31.8];
  const tableCols = [-6.2, 6.2];
  for (const tz of tableRows) {
    for (const tx of tableCols) {
      villageGroup.add(makeBox(5.2, 0.82, 2.1, linenMat, tx, 0.49, tz));
      villageGroup.add(makeBox(5.3, 0.08, 2.2, woodMat, tx, 0.92, tz));
      pushCustomCollider(tx - 2.65, tx + 2.65, tz - 1.1, tz + 1.1, 'down');
      // Simple chair backs along both sides facing the stage
      for (const cxOff of [-1.8, 0, 1.8]) {
        villageGroup.add(makeBox(0.55, 0.92, 0.12, woodMat, tx + cxOff, 0.54, tz + 1.48));
      }
    }
  }

  // Buffet Stations along both West & East walls (linen tables + shiny silver chafing dishes!)
  for (const side of [-1, 1]) {
    const bx = side * 15.2;
    for (const bz of [-25.5, -33.5]) {
      villageGroup.add(makeBox(1.85, 0.94, 5.4, linenMat, bx, 0.55, bz));
      // Shiny silver chafing dishes along the buffet top
      for (const dz of [-1.7, 0, 1.7]) {
        const dish = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.34, 1.1), silverMat);
        dish.position.set(bx, 1.18, bz + dz);
        villageGroup.add(dish);
      }
      // Overhead buffet heat-lamp canopy
      villageGroup.add(makeBox(1.4, 0.12, 5.0, brassMat, bx, 2.35, bz));
      pushCustomCollider(bx - 1.0, bx + 1.0, bz - 2.8, bz + 2.8, 'down');
    }
  }
  orbs.push(createFloatingCosmicOrb(0, 1.45, -28.5, rng));
  orbs.push(createFloatingCosmicOrb(-11.5, 1.35, -37.5, rng));
  spawnSnowballPickup(11.5, 1.0, -37.5, rng, 5);
  customRegions.push({ name: 'Hotel • Grand Conference Hall', x1: -HALL_HW, z1: HALL_Z1, x2: HALL_HW, z2: HALL_Z2, floor: 'down', color: '#7f1d1d' });

  // Giant Grand Center Stairway (6.0m wide carpeted staircase!)
  const stairHalfW = 3.0;
  const stairStartZ = 3.5;
  const stairEndZ = -4.5;
  const stepCount = 16;
  for (let s = 0; s < stepCount; s++) {
    const t = (s + 0.5) / stepCount;
    const sz = stairStartZ + (stairEndZ - stairStartZ) * t;
    const sy = 0.08 + (UP_Y - 0.08) * ((s + 1) / stepCount);
    villageGroup.add(makeBox(stairHalfW * 2, sy, (Math.abs(stairEndZ - stairStartZ) / stepCount) + 0.08, carpetMat, 0, sy * 0.5, sz));
  }
  // Brass side railings along the grand stairway
  for (const side of [-1, 1]) {
    addSlopedRail(villageGroup, side * (stairHalfW + 0.1), 0.08, stairStartZ, side * (stairHalfW + 0.1), UP_Y, stairEndZ, {
      rail: brassMat,
      cap: woodMat,
    });
  }
  customStairs.push({ minX: -stairHalfW - 0.1, maxX: stairHalfW + 0.1, startZ: stairStartZ, endZ: stairEndZ, startY: 0.08, endY: UP_Y });

  // Upper Mezzanine Floor Slab (spans back north gallery)
  const mezBackDepth = LOBBY_HD - 4.5;
  villageGroup.add(makeBox(LOBBY_HW * 2, 0.24, mezBackDepth, marbleMat, 0, UP_Y - 0.12, -LOBBY_HD + mezBackDepth * 0.5));
  // Mezzanine front balustrade railing (leaving 6.0m grand stair opening at center!)
  for (const [rx1, rx2] of [[-LOBBY_HW + 0.2, -stairHalfW - 0.1], [stairHalfW + 0.1, LOBBY_HW - 0.2]]) {
    const rLen = rx2 - rx1;
    const rMid = (rx1 + rx2) * 0.5;
    villageGroup.add(makeBox(rLen, 0.95, 0.16, brassMat, rMid, UP_Y + 0.48, -4.55));
    villageGroup.add(makeBox(rLen, 0.1, 0.24, woodMat, rMid, UP_Y + 1.0, -4.55));
    pushCustomCollider(rx1, rx2, -4.65, -4.45, 'up');
  }
  // Ground-floor reception desk & lobby Christmas tree
  villageGroup.add(makeBox(7.2, 1.15, 1.4, woodMat, -12.0, 0.65, 6.5));
  villageGroup.add(makeBox(7.4, 0.1, 1.6, brassMat, -12.0, 1.24, 6.5));
  pushCustomCollider(-15.7, -8.3, 5.7, 7.3, 'down');
  queueTree(villageGroup, 13.5, 0.08, 7.5, createRNG(Math.floor(rng() * 1e9)), selectedDetail, 1.35, 55);
  pushCustomCollider(11.6, 15.4, 5.6, 9.4, 'down');

  // Grand Atrium Chandelier + fixture registration
  const chanGroup = new THREE.Group();
  chanGroup.position.set(0, TOTAL_H - 1.8, 1.0);
  registerLightFixture(0, TOTAL_H - 2.4, 1.0, '#ffe4b5', 22.0, 32);
  registerLightFixture(-12, 3.8, 6.5, '#ffd28a', 12.0, 18);
  registerLightFixture(12, 3.8, 6.5, '#ffd28a', 12.0, 18);
  registerLightFixture(-14, UP_Y + 3.2, -10.5, '#fde68a', 11.0, 18);
  registerLightFixture(14, UP_Y + 3.2, -10.5, '#fde68a', 11.0, 18);
  registerLightFixture(0, 3.4, -26.0, '#ffe4b5', 16.0, 26);
  registerLightFixture(0, 3.4, -36.0, '#fde68a', 16.0, 24);
  const cRing1 = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.12, 10, 24), brassMat);
  cRing1.rotation.x = Math.PI / 2;
  const cRing2 = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.1, 10, 20), brassMat);
  cRing2.rotation.x = Math.PI / 2;
  cRing2.position.y = -0.65;
  chanGroup.add(cRing1, cRing2);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), glowMat);
    bulb.position.set(Math.cos(a) * 2.6, 0.15, Math.sin(a) * 2.6);
    chanGroup.add(bulb);
  }
  villageGroup.add(chanGroup);

  // 4 Upper-Level Conference Rooms along the Mezzanine Gallery!
  const confDefs = [
    { name: 'Hotel • West Strategy Room', x1: -21.6, x2: -11.4, z1: -17.6, z2: -8.6 },
    { name: 'Hotel • NW Boardroom', x1: -10.6, x2: -0.6, z1: -17.6, z2: -8.6 },
    { name: 'Hotel • NE Summit Hall', x1: 0.6, x2: 10.6, z1: -17.6, z2: -8.6 },
    { name: 'Hotel • East Keynote Room', x1: 11.4, x2: 21.6, z1: -17.6, z2: -8.6 },
  ];
  for (const cr of confDefs) {
    const cw = cr.x2 - cr.x1;
    const cd = cr.z2 - cr.z1;
    const cx = (cr.x1 + cr.x2) * 0.5;
    const cz = (cr.z1 + cr.z2) * 0.5;
    const rh = TOTAL_H - UP_Y - 0.15;

    // Conference divider walls on mezzanine (floor === 'up')
    villageGroup.add(makeBox(0.24, rh, cd, wallMat, cr.x1, UP_Y + rh * 0.5, cz));
    villageGroup.add(makeBox(0.24, rh, cd, wallMat, cr.x2, UP_Y + rh * 0.5, cz));
    pushCustomCollider(cr.x1 - 0.12, cr.x1 + 0.12, cr.z1, cr.z2, 'up');
    pushCustomCollider(cr.x2 - 0.12, cr.x2 + 0.12, cr.z1, cr.z2, 'up');

    // Front wall with wide 3.2m doorway onto the mezzanine hall
    const sw = (cw - 3.2) * 0.5;
    villageGroup.add(makeBox(sw, rh, 0.24, wallMat, cr.x1 + sw * 0.5, UP_Y + rh * 0.5, cr.z2));
    villageGroup.add(makeBox(sw, rh, 0.24, wallMat, cr.x2 - sw * 0.5, UP_Y + rh * 0.5, cr.z2));
    pushCustomCollider(cr.x1, cr.x1 + sw, cr.z2 - 0.12, cr.z2 + 0.12, 'up');
    pushCustomCollider(cr.x2 - sw, cr.x2, cr.z2 - 0.12, cr.z2 + 0.12, 'up');

    // Long conference table + glowing presentation screen on back wall
    villageGroup.add(makeBox(4.8, 0.82, 2.0, woodMat, cx, UP_Y + 0.41, cz));
    villageGroup.add(makeBox(4.4, 2.0, 0.12, screenMat, cx, UP_Y + 2.4, cr.z1 + 0.25));
    pushCustomCollider(cx - 2.4, cx + 2.4, cz - 1.0, cz + 1.0, 'up');

    customRegions.push({ name: cr.name, x1: cr.x1, z1: cr.z1, x2: cr.x2, z2: cr.z2, floor: 'up', color: '#4f46e5' });
    orbs.push(createFloatingCosmicOrb(cx, UP_Y + 1.5, cz + 2.4, rng));
    orbs.push(createFloatingCosmicOrb(cx - 2.6, UP_Y + 1.35, cz - 2.4, rng));
  }

  // Remaining Cosmic Orbs in the Grand Lobby & Mezzanine Hall
  const hotelOrbs = [
    [-16, 1.35, 11], [16, 1.35, 11], [-16, 1.35, -10], [16, 1.35, -10],
    [-8, 1.35, 0], [8, 1.35, 0], [-14, UP_Y + 1.35, -6.5], [14, UP_Y + 1.35, -6.5],
  ];
  for (const [ox, oy, oz] of hotelOrbs) {
    if (orbs.length >= stageCfg.orbCount) break;
    orbs.push(createFloatingCosmicOrb(ox, oy, oz, rng));
  }
  if (orbCountEl) orbCountEl.textContent = '0';
  if (orbTotalEl) orbTotalEl.textContent = String(orbs.length);

  // Abundant Snowballs in Lobby & Mezzanine
  const sbSpots = [
    [-6, 1.0, 10], [6, 1.0, 10], [-12, 1.0, 0], [12, 1.0, 0],
    [-8, 1.0, -8], [8, 1.0, -8], [0, UP_Y + 1.0, -6.5],
    [-10, UP_Y + 1.0, -6.5], [10, UP_Y + 1.0, -6.5],
  ];
  for (const [sx, sy, sz] of sbSpots) {
    spawnSnowballPickup(sx, sy, sz, rng, rng() < 0.35 ? 5 : 1);
  }

  // Enemies patrolling the Grand Lobby floor
  const enemySpots = [
    [-14, 0], [14, 0], [-12, -10], [12, -10], [-6, -12], [6, -12], [0, -10], [-16, 2], [16, 2],
  ];
  for (let r = 0; r < stageCfg.robots; r++) {
    const [rx, rz] = enemySpots[r % enemySpots.length];
    enemies.push(createRobotEnemy(rx, rz, rng));
  }
  for (let s = 0; s < stageCfg.snowmen; s++) {
    const [sx, sz] = enemySpots[(stageCfg.robots + s) % enemySpots.length];
    enemies.push(createSnowmanEnemy(sx, sz, rng));
  }

  // Define ground-floor lobby region & mezzanine for minimap
  customRegions.push({ name: 'Hotel • Mezzanine Gallery', x1: -LOBBY_HW, z1: -LOBBY_HD, x2: LOBBY_HW, z2: -4.5, floor: 'up', color: '#334155' });
  customRegions.push({ name: 'Hotel • Grand Lobby', x1: -LOBBY_HW, z1: -LOBBY_HD, x2: LOBBY_HW, z2: LOBBY_HD, floor: 'down', color: '#475569' });

  scene.add(villageGroup);
  buildingsEl.textContent = 'Grand Holiday Hotel';
  renderer.shadowMap.needsUpdate = true;

  // Spawn player at the front lobby entrance facing the giant center stairway!
  playerPos.set(0, 1.65, 13.5);
  yaw = 0.0;
  pitch = 0.05;
}

// ---------- Stages 15 & 16: Holiday Multiplex Movie Theater ----------
let _theaterCarpetTex = null;
function getTheaterCarpetTexture() {
  if (_theaterCarpetTex) return _theaterCarpetTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#4a141c';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.28)';
  ctx.lineWidth = 4;
  for (let y = 0; y < 256; y += 64) {
    for (let x = 0; x < 256; x += 64) {
      ctx.beginPath();
      ctx.arc(x + 32, y + 32, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(136, 24, 42, 0.55)';
      ctx.beginPath();
      ctx.arc(x + 32, y + 32, 11, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  _theaterCarpetTex = new THREE.CanvasTexture(c);
  _theaterCarpetTex.colorSpace = THREE.SRGBColorSpace;
  _theaterCarpetTex.wrapS = THREE.RepeatWrapping;
  _theaterCarpetTex.wrapT = THREE.RepeatWrapping;
  _theaterCarpetTex.repeat.set(6, 6);
  _theaterCarpetTex.userData.shared = true;
  return _theaterCarpetTex;
}

function createMovieScreenTex(title, subtitle, c1, c2) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 512, 256);
  g.addColorStop(0, c1);
  g.addColorStop(1, c2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  for (let i = 0; i < 40; i++) {
    const sx = ((i * 97) % 490) + 11;
    const sy = ((i * 53) % 190) + 12;
    ctx.fillRect(sx, sy, 3, 3);
  }
  ctx.fillStyle = '#fef9c3';
  ctx.font = 'bold 34px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 256, 122, 470);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(subtitle, 256, 166);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildStage15Theater(seed, rng, stageCfg) {
  isTheaterStage = true;
  stageGroundY = 0.08;
  customColliders = [];
  customRegions = [];
  customStairs = [];
  customFloorZones = [];

  const carpetTex = getTheaterCarpetTexture();
  const carpetMat = sharedMat({ map: carpetTex, emissive: '#3b1018', emissiveIntensity: 0.42, roughness: 0.9 });
  const darkWallMat = sharedMat({ color: '#2b2f3a', emissive: '#11131a', emissiveIntensity: 0.28, roughness: 0.88 });
  const crimsonWallMat = sharedMat({ color: '#9e1f33', emissive: '#3d0c16', emissiveIntensity: 0.35, roughness: 0.84 });
  const drapeMat = sharedMat({ color: '#1f222b', roughness: 0.92 });
  const velvetMat = sharedMat({ color: '#cf233a', emissive: '#470c16', emissiveIntensity: 0.38, roughness: 0.78 });
  const armrestMat = sharedMat({ color: '#27272a', roughness: 0.58 });
  const woodMat = sharedMat({ color: '#6b3212', emissive: '#261005', emissiveIntensity: 0.2, roughness: 0.68 });
  const brassMat = sharedMat({ color: '#e6c14c', metalness: 0.72, roughness: 0.28 });
  const glassMat = sharedMat({ color: '#dbeafe', transparent: true, opacity: 0.26, roughness: 0.08 });
  const ceilMat = sharedMat({ color: '#3b4150', emissive: '#222633', emissiveIntensity: 0.52, roughness: 0.88 });
  const sconceGlowMat = sharedMat({ color: '#fff0d4', emissive: '#fbbf24', emissiveIntensity: 2.3 });
  const projGlowMat = sharedMat({ color: '#e0f2fe', emissive: '#7dd3fc', emissiveIntensity: 1.85 });
  const stepLedMat = sharedMat({ color: '#fef08a', emissive: '#fbbf24', emissiveIntensity: 2.1 });

  // Warm interior ambient lighting so the entire multiplex feels bright & inviting
  hemiLight.color.set('#ffe9cc');
  hemiLight.groundColor.set('#6e303c');
  hemiLight.intensity = 1.9;
  moonLight.color.set('#fff3e0');
  moonLight.intensity = 1.45;

  // 1. GRAND THEATER LOBBY (x: -18..18, z: 4..20, h: 6.2)
  const LOB_H = 6.2;
  villageGroup.add(makeBox(36, 0.16, 16, carpetMat, 0, 0, 12, false, true));
  villageGroup.add(makeBox(36.4, 0.26, 16.4, ceilMat, 0, LOB_H, 12));
  villageGroup.add(makeBox(36, LOB_H, 0.34, crimsonWallMat, 0, LOB_H * 0.5, 20));
  villageGroup.add(makeBox(0.34, LOB_H, 16, crimsonWallMat, -18, LOB_H * 0.5, 12));
  villageGroup.add(makeBox(0.34, LOB_H, 16, crimsonWallMat, 18, LOB_H * 0.5, 12));
  pushCustomCollider(-18, 18, 19.8, 20.2);
  pushCustomCollider(-18.2, -17.8, 4, 20);
  pushCustomCollider(17.8, 18.2, 4, 20);
  for (const lx of [-10, 0, 10]) {
    for (const lz of [8, 15]) {
      const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.1, 10), sconceGlowMat);
      bulb.position.set(lx, LOB_H - 0.18, lz);
      villageGroup.add(bulb);
      registerLightFixture(lx, LOB_H - 0.45, lz, '#ffd28a', 12.5, 19);
    }
  }
  villageGroup.add(makeBox(14, LOB_H, 0.34, crimsonWallMat, -11, LOB_H * 0.5, 4));
  villageGroup.add(makeBox(14, LOB_H, 0.34, crimsonWallMat, 11, LOB_H * 0.5, 4));
  villageGroup.add(makeBox(8.2, LOB_H - 4.0, 0.34, darkWallMat, 0, 4.0 + (LOB_H - 4.0) * 0.5, 4));
  pushCustomCollider(-18, -4, 3.82, 4.18);
  pushCustomCollider(4, 18, 3.82, 4.18);
  const hallArchTex = createSignTexture('THEATERS 1  •  2  •  3', '#18181b', '#fde047', '#d4af37');
  const hallArchSign = new THREE.Mesh(
    new THREE.BoxGeometry(7.2, 0.95, 0.18),
    new THREE.MeshBasicMaterial({ map: hallArchTex })
  );
  hallArchSign.position.set(0, 4.55, 4.22);
  villageGroup.add(hallArchSign);

  // Ticket Booth (center-front of lobby)
  const tbX = 0;
  const tbZ = 14.5;
  villageGroup.add(makeBox(3.4, 1.15, 2.2, woodMat, tbX, 0.65, tbZ, true));
  villageGroup.add(makeBox(3.5, 0.12, 2.3, brassMat, tbX, 1.24, tbZ));
  villageGroup.add(makeBox(3.2, 1.5, 2.0, glassMat, tbX, 2.05, tbZ));
  villageGroup.add(makeBox(3.8, 0.55, 2.6, woodMat, tbX, 3.05, tbZ));
  const tktTex = createSignTexture('TICKETS', '#7f1d1d', '#fef08a', '#d4af37');
  const tktSign = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 0.52, 0.12),
    new THREE.MeshBasicMaterial({ map: tktTex })
  );
  tktSign.position.set(tbX, 3.05, tbZ + 1.32);
  villageGroup.add(tktSign);
  const tktSignB = tktSign.clone();
  tktSignB.position.z = tbZ - 1.32;
  tktSignB.rotation.y = Math.PI;
  villageGroup.add(tktSignB);
  pushCustomCollider(tbX - 1.75, tbX + 1.75, tbZ - 1.15, tbZ + 1.15);

  // Concession / Snack Stand along West Lobby Wall
  villageGroup.add(makeBox(2.2, 1.12, 8.8, woodMat, -14.2, 0.64, 11.8, true));
  villageGroup.add(makeBox(2.4, 0.1, 9.0, brassMat, -14.2, 1.22, 11.8));
  pushCustomCollider(-15.5, -13.0, 7.3, 16.3);
  const snackTex = createSignTexture('SNACKS & POPCORN', '#450a0a', '#fde047', '#f59e0b');
  const snackSign = new THREE.Mesh(
    new THREE.BoxGeometry(6.8, 0.9, 0.16),
    new THREE.MeshBasicMaterial({ map: snackTex })
  );
  snackSign.rotation.y = Math.PI / 2;
  snackSign.position.set(-14.2, 3.8, 11.8);
  villageGroup.add(snackSign);
  villageGroup.add(makeBox(1.1, 1.25, 1.1, glassMat, -14.2, 1.9, 9.2));
  villageGroup.add(makeBox(1.16, 0.14, 1.16, brassMat, -14.2, 2.55, 9.2));
  villageGroup.add(makeBox(0.82, 0.42, 0.82, sharedMat({ color: '#fde047', emissive: '#ca8a04', emissiveIntensity: 0.4 }), -14.2, 1.5, 9.2));
  villageGroup.add(makeBox(0.9, 0.95, 1.5, sharedMat({ color: '#dc2626', roughness: 0.35, metalness: 0.45 }), -14.2, 1.72, 14.0));

  // Glowing Movie Poster Frames along East Lobby Wall
  const posters = [
    ['WINTER', 'NOW PLAYING', '#1e3a8a', '#0f172a'],
    ['POLAR', 'COMING SOON', '#7f1d1d', '#450a0a'],
    ['STARLIGHT', 'IN 3D', '#3b0764', '#1e1b4b'],
  ];
  posters.forEach(([pt, ps, c1, c2], idx) => {
    const pTex = createMovieScreenTex(pt, ps, c1, c2);
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 2.5, 1.8),
      new THREE.MeshBasicMaterial({ map: pTex })
    );
    frame.position.set(17.72, 2.55, 8.2 + idx * 3.8);
    villageGroup.add(frame);
  });
  customRegions.push({ name: 'Theater • Grand Lobby', x1: -18, z1: 4, x2: 18, z2: 20, color: '#7f1d1d' });

  // 2. CONNECTING MULTIPLEX HALLWAY (x: -26..26, z: -4..4, h: 5.2)
  const HALL_H = 5.2;
  villageGroup.add(makeBox(52, 0.16, 8, carpetMat, 0, 0, 0, false, true));
  villageGroup.add(makeBox(52.4, 0.24, 8.4, ceilMat, 0, HALL_H, 0));
  villageGroup.add(makeBox(0.34, HALL_H, 8, crimsonWallMat, -26, HALL_H * 0.5, 0));
  villageGroup.add(makeBox(0.34, HALL_H, 8, crimsonWallMat, 26, HALL_H * 0.5, 0));
  pushCustomCollider(-26.2, -25.8, -4, 4);
  pushCustomCollider(25.8, 26.2, -4, 4);
  villageGroup.add(makeBox(8, HALL_H, 0.34, crimsonWallMat, -22, HALL_H * 0.5, 4));
  villageGroup.add(makeBox(8, HALL_H, 0.34, crimsonWallMat, 22, HALL_H * 0.5, 4));
  pushCustomCollider(-26, -18, 3.82, 4.18);
  pushCustomCollider(18, 26, 3.82, 4.18);
  for (let hx = -20; hx <= 20; hx += 8) {
    const sBulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), sconceGlowMat);
    sBulb.position.set(hx, 3.1, 3.65);
    villageGroup.add(sBulb);
    registerLightFixture(hx, 3.05, 3.35, '#fbbf24', 11.0, 16);
  }
  // Seal ALL gaps along the north hallway wall (z = -4) between and beside the 3 auditoriums!
  for (const [gx1, gx2] of [[-26.2, -24.6], [-9.4, -7.6], [7.6, 9.4], [24.6, 26.2]]) {
    const gw = gx2 - gx1;
    const gmx = (gx1 + gx2) * 0.5;
    villageGroup.add(makeBox(gw, HALL_H, 0.36, crimsonWallMat, gmx, HALL_H * 0.5, -4));
    pushCustomCollider(gx1, gx2, -4.2, -3.8);
  }
  customRegions.push({ name: 'Theater • Cinema Hallway', x1: -26, z1: -4, x2: 26, z2: 4, color: '#4a141c' });

  // 3. THREE STADIUM THEATER AUDITORIUMS (matching uploaded photo!)
  const seatBackGeo = new THREE.BoxGeometry(0.76, 0.92, 0.16);
  const seatBaseGeo = new THREE.BoxGeometry(0.76, 0.18, 0.62);
  const armGeo = new THREE.BoxGeometry(0.12, 0.12, 0.6);

  const theaters = [
    { name: 'Theater • Screen 1', label: 'THEATER 1', cx: -17, movie: ['WINTER WONDERLAND', 'NOW SHOWING • 7:00 PM', '#0c4a6e', '#1e1b4b'] },
    { name: 'Theater • Screen 2', label: 'THEATER 2', cx: 0, movie: ['NORTH POLE EXPRESS', 'NOW SHOWING • 7:30 PM', '#7f1d1d', '#18181b'] },
    { name: 'Theater • Screen 3', label: 'THEATER 3', cx: 17, movie: ['SNOWY NIGHTS', 'NOW SHOWING • 8:00 PM', '#065f46', '#0f172a'] },
  ];
  const TH_HW = 7.8;
  const TH_Z1 = -26;
  const TH_Z2 = -4;
  const TH_D = TH_Z2 - TH_Z1;
  const TH_MID_Z = (TH_Z1 + TH_Z2) * 0.5;
  const TH_H = 8.4;

  for (const th of theaters) {
    const cx = th.cx;
    villageGroup.add(makeBox(TH_HW * 2, 0.16, TH_D, carpetMat, cx, 0, TH_MID_Z, false, true));
    villageGroup.add(makeBox(TH_HW * 2 + 0.3, 0.24, TH_D + 0.3, ceilMat, cx, TH_H, TH_MID_Z));

    for (const dx of [-3.8, 3.8]) {
      for (const dz of [-9, -15, -21]) {
        const spot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 8), sconceGlowMat);
        spot.position.set(cx + dx, TH_H - 0.14, dz);
        villageGroup.add(spot);
      }
    }

    villageGroup.add(makeBox(TH_HW * 2, TH_H, 0.34, crimsonWallMat, cx, TH_H * 0.5, TH_Z1));
    villageGroup.add(makeBox(0.34, TH_H, TH_D, crimsonWallMat, cx - TH_HW, TH_H * 0.5, TH_MID_Z));
    villageGroup.add(makeBox(0.34, TH_H, TH_D, crimsonWallMat, cx + TH_HW, TH_H * 0.5, TH_MID_Z));
    pushCustomCollider(cx - TH_HW, cx + TH_HW, TH_Z1 - 0.18, TH_Z1 + 0.18);
    pushCustomCollider(cx - TH_HW - 0.18, cx - TH_HW + 0.18, TH_Z1, TH_Z2);
    pushCustomCollider(cx + TH_HW - 0.18, cx + TH_HW + 0.18, TH_Z1, TH_Z2);

    for (const side of [-1, 1]) {
      const wx = cx + side * (TH_HW - 0.22);
      for (const dz of [-8.5, -13.5, -18.5, -23.0]) {
        villageGroup.add(makeBox(0.14, TH_H - 0.6, 1.15, drapeMat, wx, TH_H * 0.5, dz));
        if (dz > -22) {
          const sc = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.34, 6), sconceGlowMat);
          sc.position.set(wx - side * 0.16, 4.4, dz - 2.5);
          villageGroup.add(sc);
        }
      }
    }

    const sideW = (TH_HW * 2 - 3.4) * 0.5;
    villageGroup.add(makeBox(sideW, TH_H, 0.34, crimsonWallMat, cx - TH_HW + sideW * 0.5, TH_H * 0.5, TH_Z2));
    villageGroup.add(makeBox(sideW, TH_H, 0.34, crimsonWallMat, cx + TH_HW - sideW * 0.5, TH_H * 0.5, TH_Z2));
    villageGroup.add(makeBox(3.6, TH_H - 3.6, 0.34, crimsonWallMat, cx, 3.6 + (TH_H - 3.6) * 0.5, TH_Z2));
    pushCustomCollider(cx - TH_HW, cx - 1.7, TH_Z2 - 0.18, TH_Z2 + 0.18);
    pushCustomCollider(cx + 1.7, cx + TH_HW, TH_Z2 - 0.18, TH_Z2 + 0.18);

    const marqTex = createSignTexture(th.label, '#18181b', '#fde047', '#d4af37');
    const marq = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 0.72, 0.14),
      new THREE.MeshBasicMaterial({ map: marqTex })
    );
    marq.position.set(cx, 4.08, TH_Z2 + 0.24);
    villageGroup.add(marq);

    // High glowing projector booth window on rear south wall
    const projWin = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.15, 0.12), projGlowMat);
    projWin.position.set(cx, 6.2, TH_Z2 - 0.22);
    villageGroup.add(projWin);

    // Giant Movie Screen on far North wall
    const mTex = createMovieScreenTex(th.movie[0], th.movie[1], th.movie[2], th.movie[3]);
    const screen = new THREE.Mesh(
      new THREE.BoxGeometry(11.8, 5.2, 0.16),
      new THREE.MeshBasicMaterial({ map: mTex })
    );
    screen.position.set(cx, 4.0, TH_Z1 + 0.32);
    villageGroup.add(screen);
    villageGroup.add(makeBox(12.2, 5.55, 0.1, drapeMat, cx, 4.0, TH_Z1 + 0.22));

    // Stepped Stadium Seating (3 seats per side -> generous 2.3m-wide side corridors beside the seats!)
    const rows = 5;
    const seatsPerSide = 3;
    const totalSeats = rows * seatsPerSide * 2;
    const backs = new THREE.InstancedMesh(seatBackGeo, velvetMat, totalSeats);
    const bases = new THREE.InstancedMesh(seatBaseGeo, velvetMat, totalSeats);
    const arms = new THREE.InstancedMesh(armGeo, armrestMat, totalSeats * 2);
    const dummy = new THREE.Object3D();
    let si = 0;
    let ai = 0;

    for (let r = 0; r < rows; r++) {
      const rz = -17.5 + r * 2.15;
      const tierH = 0.42 + r * 0.48;
      villageGroup.add(makeBox(3.7, tierH, 2.05, carpetMat, cx - 3.65, tierH * 0.5, rz));
      villageGroup.add(makeBox(3.7, tierH, 2.05, carpetMat, cx + 3.65, tierH * 0.5, rz));
      villageGroup.add(makeBox(3.4, tierH * 0.9, 2.05, carpetMat, cx, tierH * 0.45, rz));
      villageGroup.add(makeBox(0.14, 0.08, 1.85, stepLedMat, cx - 1.68, tierH + 0.02, rz));
      villageGroup.add(makeBox(0.14, 0.08, 1.85, stepLedMat, cx + 1.68, tierH + 0.02, rz));

      for (const side of [-1, 1]) {
        for (let s = 0; s < seatsPerSide; s++) {
          const sx = cx + side * (2.45 + s * 1.15);
          dummy.rotation.set(0, 0, 0);
          dummy.position.set(sx, tierH + 0.72, rz + 0.34);
          dummy.updateMatrix();
          backs.setMatrixAt(si, dummy.matrix);

          dummy.position.set(sx, tierH + 0.32, rz + 0.08);
          dummy.updateMatrix();
          bases.setMatrixAt(si, dummy.matrix);

          for (const aSide of [-1, 1]) {
            dummy.position.set(sx + aSide * 0.42, tierH + 0.5, rz + 0.12);
            dummy.updateMatrix();
            arms.setMatrixAt(ai++, dummy.matrix);
          }
          si++;
        }
      }
      pushCustomCollider(cx - 5.5, cx - 1.8, rz - 0.95, rz + 0.95);
      pushCustomCollider(cx + 1.8, cx + 5.5, rz - 0.95, rz + 0.95);
    }
    backs.instanceMatrix.needsUpdate = true;
    bases.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    villageGroup.add(backs, bases, arms);

    customStairs.push({ minX: cx - 1.75, maxX: cx + 1.75, startZ: -19.0, endZ: -7.8, startY: 0.08, endY: 2.34 });

    customRegions.push({ name: th.name, x1: cx - TH_HW, z1: TH_Z1, x2: cx + TH_HW, z2: TH_Z2, color: '#991b2b' });
    orbs.push(createFloatingCosmicOrb(cx, 1.35, -21.5, rng));
    orbs.push(createFloatingCosmicOrb(cx, 2.95, -9.0, rng));
    orbs.push(createFloatingCosmicOrb(cx - 4.0, 1.35, -23.0, rng));
  }

  // Remaining Cosmic Orbs in Lobby & Hallway
  const extraOrbs = [
    [-9.5, 1.35, 11.5], [10.5, 1.35, 12.5], [0, 1.35, 17.2],
    [-21.5, 1.35, 0], [21.5, 1.35, 0], [-9.0, 1.35, 0], [9.0, 1.35, 0],
  ];
  for (const [ox, oy, oz] of extraOrbs) {
    if (orbs.length >= stageCfg.orbCount) break;
    orbs.push(createFloatingCosmicOrb(ox, oy, oz, rng));
  }
  if (orbCountEl) orbCountEl.textContent = '0';
  if (orbTotalEl) orbTotalEl.textContent = String(orbs.length);

  // Abundant Snowballs in Lobby & Hallway
  const sbSpots = [
    [-5, 1.0, 12], [5, 1.0, 12], [-9, 1.0, 8], [9, 1.0, 8],
    [-17, 1.0, 0], [0, 1.0, 0], [17, 1.0, 0],
    [-17, 1.0, -21], [0, 1.0, -21], [17, 1.0, -21],
  ];
  for (const [sx, sy, sz] of sbSpots) {
    spawnSnowballPickup(sx, sy, sz, rng, rng() < 0.35 ? 5 : 1);
  }

  // Enemies patrolling the Lobby & Connecting Hallway
  const enemySpots = [
    [-8, 9], [8, 9], [-12, 0], [12, 0], [-20, 0], [20, 0], [0, 0], [-8, 16], [8, 16],
  ];
  for (let r = 0; r < stageCfg.robots; r++) {
    const [rx, rz] = enemySpots[r % enemySpots.length];
    enemies.push(createRobotEnemy(rx, rz, rng));
  }
  for (let s = 0; s < stageCfg.snowmen; s++) {
    const [sx, sz] = enemySpots[(stageCfg.robots + s) % enemySpots.length];
    enemies.push(createSnowmanEnemy(sx, sz, rng));
  }

  scene.add(villageGroup);
  buildingsEl.textContent = 'Holiday Multiplex Theater';
  renderer.shadowMap.needsUpdate = true;
  playerPos.set(0, 1.65, 18.2);
  yaw = 0.0;
  pitch = 0.04;
}

// ---------- Stage 20: Grand Deep-Sea Aquarium & Underwater Glass Tunnel ----------
function buildStage20Aquarium(seed, rng, stageCfg) {
  isAquariumStage = true;
  const H_MAIN = 6.4;

  // Low ambient lighting so the glowing aquarium tanks provide most of the light!
  hemiLight.color.set('#1e3a5f');
  hemiLight.groundColor.set('#050a14');
  hemiLight.intensity = 0.22;
  scene.fog.color.set('#050d1c');
  scene.fog.density = 0.011;

  const slateFloorMat = sharedMat({ color: '#101827', roughness: 0.36, metalness: 0.14 });
  const darkWallMat = sharedMat({ color: '#131d2e', roughness: 0.85, metalness: 0.08 });
  const darkCeilingMat = sharedMat({ color: '#090f1b', roughness: 0.92 });
  const frameMat = sharedMat({ color: '#1e293b', roughness: 0.42, metalness: 0.65 });
  const curbStoneMat = sharedMat({ color: '#334155', roughness: 0.82, metalness: 0.1 });
  const sandMat = sharedMat({ color: '#b8a27a', roughness: 0.94 });
  const rockMat = sharedMat({ color: '#334155', roughness: 0.9 });
  const rockDarkMat = sharedMat({ color: '#1e293b', roughness: 0.92 });
  const kelpMat = sharedMat({ color: '#15803d', roughness: 0.72, emissive: '#064e3b', emissiveIntensity: 0.22 });
  const kelpLightMat = sharedMat({ color: '#22c55e', roughness: 0.68, emissive: '#047857', emissiveIntensity: 0.28 });
  const coralColors = ['#fb7185', '#f97316', '#c084fc', '#facc15', '#2dd4bf', '#e879f9'];

  const acrylicGlassMat = new THREE.MeshStandardMaterial({
    color: '#7dd3fc',
    transparent: true,
    opacity: 0.22,
    roughness: 0.06,
    metalness: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ledCyanMat = new THREE.MeshBasicMaterial({ color: '#67e8f9' });
  const ledAmberMat = new THREE.MeshBasicMaterial({ color: '#fcd34d' });
  const bubbleMat = new THREE.MeshBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0.65 });

  // Animated collections updated by aquariumUpdater
  const swimmers = [];
  const kelpStalks = [];
  const jellyfish = [];
  const bubbles = [];

  // Helper: build a cute stylized fish mesh
  const makeFish = (bodyColor, finColor, scale = 1.0) => {
    const g = new THREE.Group();
    const bMat = sharedMat({ color: bodyColor, roughness: 0.35, emissive: bodyColor, emissiveIntensity: 0.22 });
    const fMat = sharedMat({ color: finColor, roughness: 0.4, emissive: finColor, emissiveIntensity: 0.16 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), bMat);
    body.scale.set(1.35, 0.78, 0.48);
    g.add(body);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.32, 4), fMat);
    tail.rotation.z = Math.PI / 2;
    tail.position.x = -0.34;
    tail.scale.set(1, 1, 0.35);
    g.add(tail);
    const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.18, 4), fMat);
    dorsal.position.set(0.0, 0.2, 0);
    dorsal.scale.set(1.2, 1, 0.35);
    g.add(dorsal);
    g.scale.setScalar(scale);
    return { group: g, tail };
  };

  // Helper: build a sleek shark for the tunnel tank
  const makeShark = (scale = 1.0) => {
    const g = new THREE.Group();
    const sMat = sharedMat({ color: '#64748b', roughness: 0.42, metalness: 0.15 });
    const bellyMat = sharedMat({ color: '#cbd5e1', roughness: 0.55 });
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.38, 2.2, 10), sMat);
    body.rotation.z = -Math.PI / 2;
    g.add(body);
    const tailBase = new THREE.Mesh(new THREE.ConeGeometry(0.36, 1.15, 10), sMat);
    tailBase.rotation.z = Math.PI / 2;
    tailBase.position.x = -1.6;
    g.add(tailBase);
    const belly = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.22, 0.42), bellyMat);
    belly.position.set(-0.2, -0.22, 0);
    g.add(belly);
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.62, 4), sMat);
    fin.position.set(-0.1, 0.42, 0);
    fin.rotation.z = 0.25;
    fin.scale.set(1.2, 1, 0.32);
    g.add(fin);
    const pecL = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.65, 4), sMat);
    pecL.position.set(0.1, -0.2, 0.42);
    pecL.rotation.x = Math.PI / 2.2;
    pecL.scale.set(1, 1, 0.28);
    g.add(pecL);
    const pecR = pecL.clone();
    pecR.position.z = -0.42;
    pecR.rotation.x = -Math.PI / 2.2;
    g.add(pecR);
    const tailFin = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.68, 4), sMat);
    tailFin.position.set(-2.22, 0.14, 0);
    tailFin.rotation.z = 0.45;
    tailFin.scale.set(1, 1, 0.24);
    g.add(tailFin);
    g.scale.setScalar(scale);
    return { group: g, tail: tailFin };
  };

  // Helper: build a graceful sea turtle
  const makeTurtle = (scale = 1.0) => {
    const g = new THREE.Group();
    const shellMat = sharedMat({ color: '#166534', roughness: 0.65, emissive: '#064e3b', emissiveIntensity: 0.18 });
    const skinMat = sharedMat({ color: '#4ade80', roughness: 0.6 });
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), shellMat);
    shell.scale.set(1.25, 0.46, 0.95);
    g.add(shell);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 8, 8), skinMat);
    head.position.set(0.75, 0.04, 0);
    g.add(head);
    const flL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.68), skinMat);
    flL.position.set(0.26, -0.04, 0.66);
    flL.rotation.y = -0.35;
    g.add(flL);
    const flR = flL.clone();
    flR.position.z = -0.66;
    flR.rotation.y = 0.35;
    g.add(flR);
    g.scale.setScalar(scale);
    return { group: g, flL, flR };
  };

  // Helper: build a manta ray
  const makeManta = (scale = 1.0) => {
    const g = new THREE.Group();
    const mMat = sharedMat({ color: '#1e3a5f', roughness: 0.4, emissive: '#0c4a6e', emissiveIntensity: 0.25 });
    const wingL = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.45, 4), mMat);
    wingL.rotation.x = Math.PI / 2;
    wingL.position.set(0, 0, 0.72);
    wingL.scale.set(1, 1, 0.09);
    g.add(wingL);
    const wingR = wingL.clone();
    wingR.rotation.x = -Math.PI / 2;
    wingR.position.z = -0.72;
    g.add(wingR);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.05, 0.05), mMat);
    tail.position.set(-1.15, 0, 0);
    g.add(tail);
    g.scale.setScalar(scale);
    return { group: g, wingL, wingR };
  };

  // Helper: build coral/rock cluster + swaying kelp
  const addReefCluster = (x, y, z, scale = 1.0) => {
    const r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.85 * scale, 0), rng() < 0.5 ? rockMat : rockDarkMat);
    r.position.set(x, y + 0.45 * scale, z);
    r.scale.set(1.2, 0.78, 1.0);
    r.rotation.y = rng() * Math.PI * 2;
    villageGroup.add(r);
    const cCount = 2 + Math.floor(rng() * 3);
    for (let i = 0; i < cCount; i++) {
      const col = coralColors[Math.floor(rng() * coralColors.length)];
      const cMat = sharedMat({ color: col, emissive: col, emissiveIntensity: 0.35, roughness: 0.55 });
      const branch = new THREE.Mesh(new THREE.ConeGeometry(0.16 * scale, (0.65 + rng() * 0.5) * scale, 6), cMat);
      branch.position.set(x + (rng() - 0.5) * 0.9 * scale, y + 0.78 * scale, z + (rng() - 0.5) * 0.9 * scale);
      branch.rotation.set((rng() - 0.5) * 0.5, rng() * Math.PI, (rng() - 0.5) * 0.5);
      villageGroup.add(branch);
    }
  };

  const addKelp = (x, y, z, h = 2.6) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.22, h, 0.06), rng() < 0.5 ? kelpMat : kelpLightMat);
    blade.position.y = h / 2;
    g.add(blade);
    villageGroup.add(g);
    kelpStalks.push({ group: g, phase: rng() * Math.PI * 2, speed: 1.0 + rng() * 0.7 });
  };

  // Helper: build a recessed glowing wall tank sitting INSIDE the gallery wall (never occluded by the outer wall!)
  const addWallTank = (cx, cz, width, height, depth, faceDir, waterHex, glowHex) => {
    // faceDir: 'east' (+x), 'west' (-x), 'north' (-z), 'south' (+z)
    const tankG = new THREE.Group();
    const rotY =
      faceDir === 'east' ? Math.PI / 2 : faceDir === 'west' ? -Math.PI / 2 : faceDir === 'north' ? Math.PI : 0;
    // Offset front of tank inward from the wall by `depth` so the whole habitat cavity is visible inside the room!
    const inX = Math.sin(rotY);
    const inZ = Math.cos(rotY);
    tankG.position.set(cx + inX * depth, 0, cz + inZ * depth);
    tankG.rotation.y = rotY;

    const backMat = new THREE.MeshBasicMaterial({ color: waterHex });
    const glowStripMat = new THREE.MeshBasicMaterial({ color: glowHex });
    // Glowing water backdrop (against the gallery wall)
    const back = new THREE.Mesh(new THREE.PlaneGeometry(width, height), backMat);
    back.position.set(0, 1.0 + height / 2, -depth + 0.05);
    tankG.add(back);
    // Floor sand & deep ceiling plate
    tankG.add(makeBox(width, 0.25, depth, sandMat, 0, 1.12, -depth / 2, false, false));
    // Solid framed side enclosures so you can view the tank at an angle cleanly
    tankG.add(makeBox(0.28, height + 0.35, depth + 0.15, frameMat, -width / 2 - 0.14, 1.0 + height / 2, -depth / 2, false, true));
    tankG.add(makeBox(0.28, height + 0.35, depth + 0.15, frameMat, width / 2 + 0.14, 1.0 + height / 2, -depth / 2, false, true));
    // Dark lower wainscoting & outer metallic frame around the viewing glass
    tankG.add(makeBox(width + 0.56, 1.05, depth + 0.15, frameMat, 0, 0.525, -depth / 2, false, true));
    tankG.add(makeBox(width + 0.56, 0.38, depth + 0.15, frameMat, 0, 1.0 + height + 0.16, -depth / 2, false, false));
    // Top glowing diffuser strip inside tank
    tankG.add(makeBox(width - 0.2, 0.09, 0.45, glowStripMat, 0, 1.0 + height - 0.08, -depth / 2, false, false));
    // Front clear glass pane
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), acrylicGlassMat);
    pane.position.set(0, 1.0 + height / 2, -0.02);
    tankG.add(pane);

    // Rich habitat: layered reef rocks, vibrant coral branches, swaying kelp & rising bubbles
    for (let i = 0; i < 4; i++) {
      const rx = ((i / 3) - 0.5) * (width - 1.5) + (rng() - 0.5) * 0.35;
      const rz = -0.55 - rng() * (depth - 0.85);
      const rMesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42 + rng() * 0.18, 0), i % 2 === 0 ? rockMat : rockDarkMat);
      rMesh.position.set(rx, 1.38, rz);
      rMesh.scale.set(1.3, 0.72, 0.8);
      tankG.add(rMesh);
      const col = coralColors[Math.floor(rng() * coralColors.length)];
      const cMesh = new THREE.Mesh(
        new THREE.ConeGeometry(0.14, 0.52 + rng() * 0.3, 6),
        sharedMat({ color: col, emissive: col, emissiveIntensity: 0.55 })
      );
      cMesh.position.set(rx + (rng() - 0.5) * 0.28, 1.78, rz);
      cMesh.rotation.z = (rng() - 0.5) * 0.3;
      tankG.add(cMesh);
    }
    for (let k = 0; k < 5; k++) {
      const kx = (rng() - 0.5) * (width - 0.9);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.6 + rng() * 1.15, 0.05), kelpLightMat);
      blade.position.set(kx, 1.95, -depth * (0.55 + rng() * 0.25));
      tankG.add(blade);
      kelpStalks.push({ group: blade, phase: rng() * Math.PI * 2, speed: 1.2 + rng() * 0.6 });
    }
    // Small rising bubbles inside every wall tank
    for (let bi = 0; bi < 6; bi++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.05, 5, 5), bubbleMat);
      b.position.set((rng() - 0.5) * (width - 0.8), 1.3 + rng() * (height - 0.4), -0.4 - rng() * (depth - 0.6));
      tankG.add(b);
      bubbles.push({ mesh: b, speed: 0.65 + rng() * 0.5, maxY: 1.0 + height - 0.25, minY: 1.3 });
    }
    // Animated colorful fish swimming clearly inside every wall tank!
    const fishPalette = ['#fb923c', '#38bdf8', '#fde047', '#f472b6', '#4ade80', '#a78bfa'];
    for (let f = 0; f < 7; f++) {
      const fObj = makeFish(fishPalette[f % fishPalette.length], '#fef08a', 0.72 + rng() * 0.32);
      const baseY = 1.75 + rng() * (height - 1.25);
      const baseZ = -0.42 - rng() * (depth - 0.75);
      fObj.group.position.set(0, baseY, baseZ);
      tankG.add(fObj.group);
      swimmers.push({
        kind: 'tankFish',
        obj: fObj,
        span: width * 0.38,
        baseY,
        baseZ,
        speed: 0.55 + rng() * 0.55,
        phase: rng() * Math.PI * 2,
      });
    }

    villageGroup.add(tankG);
    // Register light fixture just outside the glass pane so it washes the dark gallery floor!
    const lx = cx + inX * (depth + 1.8);
    const lz = cz + inZ * (depth + 1.8);
    registerLightFixture(lx, 3.0, lz, glowHex, 15.5, 22);
  };

  // Helper: build an openable side room off the gallery (closed door by default, optional exterior windows)
  const addAquariumSideRoom = (name, side, zCenter, hasWindows, accentHex) => {
    const isWest = side === 'west';
    const xWall = isWest ? -18.0 : 18.0;
    const xFar = isWest ? -28.0 : 28.0;
    const minX = Math.min(xWall, xFar);
    const maxX = Math.max(xWall, xFar);
    const halfD = 3.2; // z in [zCenter - 3.2, zCenter + 3.2]
    const doorHalf = 1.1;
    const dir = isWest ? -1 : 1; // outward direction
    const doorMat = sharedMat({ color: '#475569', roughness: 0.45, metalness: 0.55 });
    const winGlassMat = new THREE.MeshStandardMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0.24,
      roughness: 0.08,
      metalness: 0.3,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    // Floor & ceiling
    villageGroup.add(makeBox(10.2, 0.2, halfD * 2 + 0.4, slateFloorMat, (xWall + xFar) / 2, -0.02, zCenter, false, true));
    villageGroup.add(makeBox(10.2, 0.3, halfD * 2 + 0.4, darkCeilingMat, (xWall + xFar) / 2, H_MAIN, zCenter, false, false));
    // North & South side walls
    villageGroup.add(makeBox(10.2, H_MAIN, 0.45, darkWallMat, (xWall + xFar) / 2, H_MAIN / 2, zCenter - halfD, false, true));
    villageGroup.add(makeBox(10.2, H_MAIN, 0.45, darkWallMat, (xWall + xFar) / 2, H_MAIN / 2, zCenter + halfD, false, true));
    pushCustomCollider(minX, maxX, zCenter - halfD - 0.22, zCenter - halfD + 0.22, 'all');
    pushCustomCollider(minX, maxX, zCenter + halfD - 0.22, zCenter + halfD + 0.22, 'all');

    // Outer perimeter wall: either solid (equipment/lab) or panoramic windows to the outside!
    if (hasWindows) {
      // Lower wainscot & upper header leaving a big clear panoramic window band y in [1.1, 4.4]
      villageGroup.add(makeBox(0.45, 1.1, halfD * 2 + 0.4, darkWallMat, xFar, 0.55, zCenter, false, true));
      villageGroup.add(makeBox(0.45, H_MAIN - 4.4, halfD * 2 + 0.4, darkWallMat, xFar, 4.4 + (H_MAIN - 4.4) / 2, zCenter, false, false));
      const winPane = new THREE.Mesh(new THREE.PlaneGeometry(halfD * 2 - 0.4, 3.3), winGlassMat);
      winPane.position.set(xFar, 2.75, zCenter);
      winPane.rotation.y = isWest ? Math.PI / 2 : -Math.PI / 2;
      villageGroup.add(winPane);
      // Mullion frame bars
      for (const mz of [zCenter - 1.5, zCenter + 1.5]) {
        villageGroup.add(makeBox(0.22, 3.3, 0.14, frameMat, xFar, 2.75, mz, false, false));
      }
      // Subtle exterior terrace overhang glow
      villageGroup.add(makeBox(0.35, 0.12, halfD * 2 - 0.4, new THREE.MeshBasicMaterial({ color: accentHex }), xFar - dir * 0.2, 4.45, zCenter, false, false));
    } else {
      villageGroup.add(makeBox(0.45, H_MAIN, halfD * 2 + 0.4, darkWallMat, xFar, H_MAIN / 2, zCenter, false, true));
      // Equipment console / research bench inside
      villageGroup.add(makeBox(1.2, 1.0, 3.6, frameMat, xFar - dir * 1.1, 0.5, zCenter, true, true));
      villageGroup.add(makeBox(0.08, 0.85, 2.6, new THREE.MeshBasicMaterial({ color: accentHex }), xFar - dir * 0.55, 1.55, zCenter, false, false));
      pushCustomCollider(xFar - dir * 1.8 - 0.1, xFar - dir * 0.4 + 0.1, zCenter - 1.9, zCenter + 1.9, 'all');
    }
    pushCustomCollider(xFar - 0.25, xFar + 0.25, zCenter - halfD - 0.2, zCenter + halfD + 0.2, 'all');

    // Openable door (closed by default!) mounted at the gallery doorway
    const doorPivot = new THREE.Group();
    doorPivot.position.set(xWall, 0, zCenter - doorHalf);
    const doorMesh = makeBox(0.16, 2.75, doorHalf * 2 - 0.06, doorMat, 0, 1.375, doorHalf - 0.03, true, true);
    doorPivot.add(doorMesh);
    // Door handle bar
    doorPivot.add(makeBox(0.28, 0.14, 0.14, ledCyanMat, -dir * 0.12, 1.15, doorHalf * 1.6, false, false));
    villageGroup.add(doorPivot);
    const doorCollider = pushCustomCollider(xWall - 0.22, xWall + 0.22, zCenter - doorHalf, zCenter + doorHalf, 'all');
    doors.push({
      pivot: doorPivot,
      open: false,
      openFactor: 0,
      collider: doorCollider,
      wx: xWall,
      wz: zCenter,
    });

    // Overhead room sign facing into the gallery
    const sCanvas = document.createElement('canvas');
    sCanvas.width = 384;
    sCanvas.height = 64;
    const sctx = sCanvas.getContext('2d');
    sctx.fillStyle = '#0f172a';
    sctx.fillRect(0, 0, 384, 64);
    sctx.fillStyle = accentHex;
    sctx.font = 'bold 24px Inter, Arial, sans-serif';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.fillText(name, 192, 34);
    const sMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.8, 0.48),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sCanvas) })
    );
    sMesh.position.set(xWall - dir * 0.3, 3.25, zCenter);
    sMesh.rotation.y = isWest ? Math.PI / 2 : -Math.PI / 2;
    villageGroup.add(sMesh);

    registerLightFixture((xWall + xFar) / 2, 4.2, zCenter, accentHex, 11.5, 16);
    customRegions.push({
      name: `Aquarium • ${name}`,
      x1: minX,
      x2: maxX,
      z1: zCenter - halfD,
      z2: zCenter + halfD,
      floor: 'all',
      color: hasWindows ? '#0284c7' : '#334155',
    });
  };

  // --- 1. South Main Gallery (x in [-18, 18], z in [10, 28]) ---
  villageGroup.add(makeBox(36, 0.2, 18, slateFloorMat, 0, -0.02, 19, false, true));
  villageGroup.add(makeBox(36, 0.3, 18, darkCeilingMat, 0, H_MAIN, 19, false, false));
  // Perimeter walls (leaving x in [-3.4, 3.4] open at z=10 for tunnel, and doorways z in [17.9, 20.1] on West & East walls!)
  villageGroup.add(makeBox(36.6, H_MAIN, 0.5, darkWallMat, 0, H_MAIN / 2, 28.0, false, true)); // South
  // West wall split around doorway z=19.0
  villageGroup.add(makeBox(0.5, H_MAIN, 7.9, darkWallMat, -18.0, H_MAIN / 2, 13.95, false, true));
  villageGroup.add(makeBox(0.5, H_MAIN, 7.9, darkWallMat, -18.0, H_MAIN / 2, 24.05, false, true));
  villageGroup.add(makeBox(0.5, H_MAIN - 2.75, 2.2, darkWallMat, -18.0, 2.75 + (H_MAIN - 2.75) / 2, 19.0, false, false));
  // East wall split around doorway z=19.0
  villageGroup.add(makeBox(0.5, H_MAIN, 7.9, darkWallMat, 18.0, H_MAIN / 2, 13.95, false, true));
  villageGroup.add(makeBox(0.5, H_MAIN, 7.9, darkWallMat, 18.0, H_MAIN / 2, 24.05, false, true));
  villageGroup.add(makeBox(0.5, H_MAIN - 2.75, 2.2, darkWallMat, 18.0, 2.75 + (H_MAIN - 2.75) / 2, 19.0, false, false));

  villageGroup.add(makeBox(14.6, H_MAIN, 0.5, darkWallMat, -10.7, H_MAIN / 2, 10.0, false, true)); // North-West flanking tunnel
  villageGroup.add(makeBox(14.6, H_MAIN, 0.5, darkWallMat, 10.7, H_MAIN / 2, 10.0, false, true)); // North-East flanking tunnel
  villageGroup.add(makeBox(7.2, 2.2, 0.5, darkWallMat, 0, H_MAIN - 1.1, 10.0, false, false)); // Header above tunnel entrance

  // South gallery built-in glowing wall tanks (clear of doorways at z=19!)
  addWallTank(-17.75, 13.8, 5.2, 3.4, 1.4, 'east', '#0369a1', '#38bdf8');
  addWallTank(-17.75, 24.2, 5.2, 3.4, 1.4, 'east', '#0f766e', '#2dd4bf');
  addWallTank(17.75, 13.8, 5.2, 3.4, 1.4, 'west', '#1d4ed8', '#60a5fa');
  addWallTank(17.75, 24.2, 5.2, 3.4, 1.4, 'west', '#0e7490', '#22d3ee');
  addWallTank(-10.5, 27.75, 6.8, 3.4, 1.4, 'north', '#1e40af', '#7dd3fc');
  addWallTank(10.5, 27.75, 6.8, 3.4, 1.4, 'north', '#0f766e', '#5eead4');

  // South gallery side rooms (closed doors by default!)
  addAquariumSideRoom('CONTROL ROOM', 'west', 19.0, false, '#38bdf8');
  addAquariumSideRoom('OCEAN OVERLOOK', 'east', 19.0, true, '#7dd3fc');

  // South gallery colliders (leaving West/East doorways open when doors open)
  pushCustomCollider(-18.5, 18.5, 27.6, 28.5, 'all');
  pushCustomCollider(-18.5, -17.5, 9.5, 17.9, 'all');
  pushCustomCollider(-18.5, -17.5, 20.1, 28.5, 'all');
  pushCustomCollider(17.5, 18.5, 9.5, 17.9, 'all');
  pushCustomCollider(17.5, 18.5, 20.1, 28.5, 'all');
  pushCustomCollider(-18.5, -3.2, 9.6, 10.5, 'all');
  pushCustomCollider(3.2, 18.5, 9.6, 10.5, 'all');

  // --- 2. Iconic Arched Underwater Acrylic Glass Tunnel (x in [-3.2, 3.2], z in [-10, 10]) ---
  const TUNNEL_R = 3.2;
  const TUNNEL_LEN = 20.0;
  // Walkable floor inside tunnel
  villageGroup.add(makeBox(TUNNEL_R * 2, 0.2, TUNNEL_LEN, slateFloorMat, 0, -0.02, 0, false, true));
  // Low stone/concrete side curbs with glowing cyan under-rail LED strips (matching the photo!)
  villageGroup.add(makeBox(0.55, 0.85, TUNNEL_LEN, curbStoneMat, -TUNNEL_R + 0.12, 0.425, 0, true, true));
  villageGroup.add(makeBox(0.55, 0.85, TUNNEL_LEN, curbStoneMat, TUNNEL_R - 0.12, 0.425, 0, true, true));
  villageGroup.add(makeBox(0.1, 0.1, TUNNEL_LEN, ledCyanMat, -TUNNEL_R + 0.42, 0.72, 0, false, false));
  villageGroup.add(makeBox(0.1, 0.1, TUNNEL_LEN, ledCyanMat, TUNNEL_R - 0.42, 0.72, 0, false, false));
  // Tunnel side colliders keep player cleanly inside the acrylic arch
  pushCustomCollider(-4.0, -2.75, -10.2, 10.2, 'all');
  pushCustomCollider(2.75, 4.0, -10.2, 10.2, 'all');

  // Smooth curved acrylic glass barrel arch
  const archGeo = new THREE.CylinderGeometry(TUNNEL_R, TUNNEL_R, TUNNEL_LEN, 28, 1, true, 0, Math.PI);
  archGeo.rotateZ(Math.PI / 2);
  archGeo.rotateY(Math.PI / 2);
  const archMesh = new THREE.Mesh(archGeo, acrylicGlassMat);
  archMesh.position.set(0, 0.85, 0);
  villageGroup.add(archMesh);

  // Dark steel arched ribs framing the glass tunnel every 4m (iconic photo silhouette!)
  for (let rz = -8; rz <= 8; rz += 4.0) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(TUNNEL_R, 0.11, 8, 32, Math.PI), frameMat);
    rib.position.set(0, 0.85, rz);
    villageGroup.add(rib);
  }
  registerLightFixture(0, 3.2, 0, '#38bdf8', 14.0, 20);
  registerLightFixture(0, 3.2, -7.5, '#fbbf24', 10.5, 16);

  // Warm golden archway trim framing the far North exit of the tunnel (just like the reference image!)
  villageGroup.add(makeBox(0.45, 4.2, 0.55, ledAmberMat, -3.1, 2.1, -9.9, false, false));
  villageGroup.add(makeBox(0.45, 4.2, 0.55, ledAmberMat, 3.1, 2.1, -9.9, false, false));
  villageGroup.add(makeBox(6.6, 0.35, 0.55, ledAmberMat, 0, 4.15, -9.9, false, false));

  // Vast glowing blue ocean tank completely surrounding & overhanging the tunnel
  const oceanBackMat = new THREE.MeshBasicMaterial({ color: '#0284c7', side: THREE.DoubleSide });
  const oceanDeepMat = new THREE.MeshBasicMaterial({ color: '#0369a1', side: THREE.DoubleSide });
  const oceanTopMat = new THREE.MeshBasicMaterial({ color: '#38bdf8', side: THREE.DoubleSide });
  // Sandy ocean floor flanking tunnel
  villageGroup.add(makeBox(12.5, 0.25, TUNNEL_LEN, sandMat, -9.8, -0.05, 0, false, false));
  villageGroup.add(makeBox(12.5, 0.25, TUNNEL_LEN, sandMat, 9.8, -0.05, 0, false, false));
  // Outer illuminated water walls & top caustic surface
  const wL = new THREE.Mesh(new THREE.PlaneGeometry(TUNNEL_LEN, 11), oceanBackMat);
  wL.position.set(-15.5, 5.2, 0);
  wL.rotation.y = Math.PI / 2;
  villageGroup.add(wL);
  const wR = wL.clone();
  wR.position.x = 15.5;
  wR.rotation.y = -Math.PI / 2;
  villageGroup.add(wR);
  const wTop = new THREE.Mesh(new THREE.PlaneGeometry(31, TUNNEL_LEN), oceanTopMat);
  wTop.position.set(0, 10.2, 0);
  wTop.rotation.x = Math.PI / 2;
  villageGroup.add(wTop);

  // Lots of reef rocks, vibrant corals & swaying aquatic kelp along both sides of the tunnel!
  for (let z = -8.5; z <= 8.5; z += 3.2) {
    addReefCluster(-4.6 - rng() * 3.8, 0, z, 0.95 + rng() * 0.65);
    addReefCluster(4.6 + rng() * 3.8, 0, z, 0.95 + rng() * 0.65);
    addKelp(-4.2 - rng() * 2.5, 0, z + (rng() - 0.5) * 1.4, 2.8 + rng() * 2.6);
    addKelp(4.2 + rng() * 2.5, 0, z + (rng() - 0.5) * 1.4, 2.8 + rng() * 2.6);
    addKelp(-7.2 - rng() * 3.0, 0, z, 3.6 + rng() * 2.8);
    addKelp(7.2 + rng() * 3.0, 0, z, 3.6 + rng() * 2.8);
  }

  // Rising bubble streams along the tunnel flanks
  for (let i = 0; i < 36; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.06 + rng() * 0.08, 6, 6), bubbleMat);
    const side = i % 2 === 0 ? -1 : 1;
    const bx = side * (3.7 + rng() * 1.9);
    const bz = (rng() - 0.5) * 17.5;
    const by = rng() * 8.5;
    b.position.set(bx, by, bz);
    villageGroup.add(b);
    bubbles.push({ mesh: b, speed: 0.9 + rng() * 1.1, maxY: 9.4 });
  }

  // Animated Sharks, Sea Turtles, Manta Rays, Jellyfish & Tropical Fish swimming around/above tunnel!
  for (let i = 0; i < 2; i++) {
    const s = makeShark(1.0 + i * 0.2);
    villageGroup.add(s.group);
    swimmers.push({
      kind: 'orbit',
      obj: s,
      rx: 6.2 + i * 2.2,
      rz: 7.5,
      baseY: 5.8 + i * 1.6,
      speed: (i % 2 === 0 ? 1 : -1) * (0.28 + i * 0.06),
      phase: i * Math.PI,
    });
  }
  for (let i = 0; i < 3; i++) {
    const t = makeTurtle(0.9 + rng() * 0.3);
    villageGroup.add(t.group);
    swimmers.push({
      kind: 'turtle',
      obj: t,
      rx: 5.5 + i * 1.8,
      rz: 6.8,
      baseY: 3.4 + i * 1.35,
      speed: (i % 2 === 0 ? 1 : -1) * (0.2 + rng() * 0.08),
      phase: i * 2.1,
    });
  }
  for (let i = 0; i < 2; i++) {
    const m = makeManta(1.15);
    villageGroup.add(m.group);
    swimmers.push({
      kind: 'manta',
      obj: m,
      rx: 6.8,
      rz: 8.0,
      baseY: 7.4 + i * 1.1,
      speed: i === 0 ? 0.22 : -0.19,
      phase: i * 3.1,
    });
  }
  const schoolColors = ['#fb923c', '#38bdf8', '#fde047', '#f472b6', '#4ade80', '#a78bfa'];
  for (let i = 0; i < 24; i++) {
    const col = schoolColors[i % schoolColors.length];
    const f = makeFish(col, '#fef9c3', 0.8 + rng() * 0.55);
    villageGroup.add(f.group);
    swimmers.push({
      kind: 'orbit',
      obj: f,
      rx: 4.5 + rng() * 6.0,
      rz: 6.0 + rng() * 2.8,
      baseY: 1.6 + rng() * 6.2,
      speed: (rng() < 0.5 ? 1 : -1) * (0.35 + rng() * 0.35),
      phase: rng() * Math.PI * 2,
    });
  }
  for (let i = 0; i < 6; i++) {
    const jMat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? '#f472b6' : '#67e8f9',
      transparent: true,
      opacity: 0.65,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), jMat);
    const side = i % 2 === 0 ? -1 : 1;
    const jx = side * (4.4 + rng() * 2.6);
    const jz = (rng() - 0.5) * 14.0;
    const jy = 2.5 + rng() * 4.5;
    dome.position.set(jx, jy, jz);
    villageGroup.add(dome);
    jellyfish.push({ mesh: dome, baseY: jy, phase: rng() * Math.PI * 2 });
  }

  // --- 3. North Amber & Emerald Reef Gallery (x in [-18, 18], z in [-30, -10]) ---
  villageGroup.add(makeBox(36, 0.2, 20, slateFloorMat, 0, -0.02, -20, false, true));
  villageGroup.add(makeBox(36, 0.3, 20, darkCeilingMat, 0, H_MAIN, -20, false, false));
  villageGroup.add(makeBox(36.6, H_MAIN, 0.5, darkWallMat, 0, H_MAIN / 2, -30.0, false, true)); // North far wall
  // West wall split around doorway z=-20.0
  villageGroup.add(makeBox(0.5, H_MAIN, 8.9, darkWallMat, -18.0, H_MAIN / 2, -14.45, false, true));
  villageGroup.add(makeBox(0.5, H_MAIN, 8.9, darkWallMat, -18.0, H_MAIN / 2, -25.55, false, true));
  villageGroup.add(makeBox(0.5, H_MAIN - 2.75, 2.2, darkWallMat, -18.0, 2.75 + (H_MAIN - 2.75) / 2, -20.0, false, false));
  // East wall split around doorway z=-20.0
  villageGroup.add(makeBox(0.5, H_MAIN, 8.9, darkWallMat, 18.0, H_MAIN / 2, -14.45, false, true));
  villageGroup.add(makeBox(0.5, H_MAIN, 8.9, darkWallMat, 18.0, H_MAIN / 2, -25.55, false, true));
  villageGroup.add(makeBox(0.5, H_MAIN - 2.75, 2.2, darkWallMat, 18.0, 2.75 + (H_MAIN - 2.75) / 2, -20.0, false, false));

  villageGroup.add(makeBox(14.6, H_MAIN, 0.5, darkWallMat, -10.7, H_MAIN / 2, -10.0, false, true)); // South-West flanking tunnel
  villageGroup.add(makeBox(14.6, H_MAIN, 0.5, darkWallMat, 10.7, H_MAIN / 2, -10.0, false, true)); // South-East flanking tunnel
  villageGroup.add(makeBox(7.2, 2.2, 0.5, darkWallMat, 0, H_MAIN - 1.1, -10.0, false, false));

  // Warm golden-amber & emerald feature wall tanks in the North Gallery (clear of doorways at z=-20!)
  addWallTank(-17.75, -14.5, 5.2, 3.4, 1.4, 'east', '#b45309', '#fbbf24');
  addWallTank(-17.75, -25.5, 5.2, 3.4, 1.4, 'east', '#065f46', '#34d399');
  addWallTank(17.75, -14.5, 5.2, 3.4, 1.4, 'west', '#9a3412', '#fb923c');
  addWallTank(17.75, -25.5, 5.2, 3.4, 1.4, 'west', '#155e75', '#22d3ee');
  addWallTank(0, -29.75, 11.6, 3.8, 1.5, 'south', '#0f766e', '#5eead4');

  // North gallery side rooms (closed doors by default!)
  addAquariumSideRoom('MARINE LAB', 'west', -20.0, false, '#34d399');
  addAquariumSideRoom('HORIZON TERRACE', 'east', -20.0, true, '#fcd34d');

  // Central Glowing Cylindrical Jellyfish Column Tank at (0, 0, -21.5) with color-changing interior light!
  const cylGlowMat = new THREE.MeshBasicMaterial({
    color: '#22d3ee',
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const colCore = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 5.3, 14), cylGlowMat);
  colCore.position.set(0, 3.15, -21.5);
  villageGroup.add(colCore);
  const colGlassMat = new THREE.MeshStandardMaterial({
    color: '#bae6fd',
    transparent: true,
    opacity: 0.2,
    roughness: 0.08,
    metalness: 0.25,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const colGlass = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.45, 5.6, 24), colGlassMat);
  colGlass.position.set(0, 3.1, -21.5);
  villageGroup.add(colGlass);
  const colBase = new THREE.Mesh(new THREE.CylinderGeometry(2.65, 2.65, 0.85, 20), frameMat);
  colBase.position.set(0, 0.425, -21.5);
  villageGroup.add(colBase);
  const colCap = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.7, 0.45, 20), frameMat);
  colCap.position.set(0, 5.95, -21.5);
  villageGroup.add(colCap);

  // Dedicated color-changing point light INSIDE the cylinder shining through the jellyfish!
  const cylLight = new THREE.PointLight('#22d3ee', 20, 18, 1.4);
  cylLight.position.set(0, 3.3, -21.5);
  villageGroup.add(cylLight);

  // 14 translucent glowing jellyfish with trailing tentacles pulsing inside the cylinder!
  const cylJellies = [];
  for (let i = 0; i < 14; i++) {
    const jg = new THREE.Group();
    const ang = (i / 14) * Math.PI * 2 + rng() * 0.4;
    const rad = 0.72 + rng() * 1.2;
    const jx = Math.cos(ang) * rad;
    const jz = -21.5 + Math.sin(ang) * rad;
    const jy = 1.6 + rng() * 3.2;
    const jMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#38bdf8',
      emissiveIntensity: 0.75,
      transparent: true,
      opacity: 0.78,
      roughness: 0.25,
    });
    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.2 + rng() * 0.1, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), jMat);
    jg.add(bell);
    for (let t = 0; t < 4; t++) {
      const ta = (t / 4) * Math.PI * 2;
      const tent = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.008, 0.52 + rng() * 0.22, 4), jMat);
      tent.position.set(Math.cos(ta) * 0.09, -0.28, Math.sin(ta) * 0.09);
      jg.add(tent);
    }
    jg.position.set(jx, jy, jz);
    villageGroup.add(jg);
    cylJellies.push({ group: jg, mat: jMat, baseY: jy, phase: rng() * Math.PI * 2, speed: 0.9 + rng() * 0.7 });
  }

  pushCustomCollider(-2.65, 2.65, -24.15, -18.85, 'all');

  // North gallery colliders (leaving West/East doorways open when doors open)
  pushCustomCollider(-18.5, 18.5, -30.5, -29.6, 'all');
  pushCustomCollider(-18.5, -17.5, -30.5, -21.1, 'all');
  pushCustomCollider(-18.5, -17.5, -18.9, -9.5, 'all');
  pushCustomCollider(17.5, 18.5, -30.5, -21.1, 'all');
  pushCustomCollider(17.5, 18.5, -18.9, -9.5, 'all');
  pushCustomCollider(-18.5, -3.2, -10.5, -9.6, 'all');
  pushCustomCollider(3.2, 18.5, -10.5, -9.6, 'all');

  // Regions for HUD & Minimap
  customRegions.push(
    { name: 'Aquarium • Main Gallery', x1: -18, x2: 18, z1: 10, z2: 28, floor: 'all', color: '#0369a1' },
    { name: 'Aquarium • Glass Tunnel', x1: -3.2, x2: 3.2, z1: -10, z2: 10, floor: 'all', color: '#0284c7' },
    { name: 'Aquarium • North Reef Room', x1: -18, x2: 18, z1: -30, z2: -10, floor: 'all', color: '#0f766e' }
  );

  // Updater for swimming sea creatures (strictly OUTSIDE the glass tunnel!), color-changing jellyfish cylinder, kelp & bubbles
  aquariumUpdater = {
    dynamicRoots: [
      ...cylJellies.map((c) => c.group),
      ...swimmers.map((w) => w.obj.group),
      ...kelpStalks.map((k) => k.group),
      ...jellyfish.map((j) => j.mesh),
      ...bubbles.map((b) => b.mesh),
    ],
    update(elapsed, dt) {
      // Smoothly cycle jellyfish cylinder light color through ocean hues
      const hue = (elapsed * 0.08) % 1;
      cylLight.color.setHSL(hue, 0.88, 0.62);
      cylGlowMat.color.setHSL(hue, 0.9, 0.65);
      for (const cj of cylJellies) {
        cj.group.position.y = cj.baseY + Math.sin(elapsed * cj.speed + cj.phase) * 0.55;
        const p = 1 + Math.sin(elapsed * 2.5 + cj.phase) * 0.1;
        cj.group.scale.set(p, 1 / p, p);
        cj.mat.emissive.setHSL((hue + 0.08) % 1, 0.85, 0.58);
      }

      for (const s of swimmers) {
        if (s.kind === 'tankFish') {
          const t = elapsed * s.speed + s.phase;
          const x = Math.sin(t) * s.span;
          s.obj.group.position.x = x;
          s.obj.group.position.y = s.baseY + Math.sin(t * 2.1) * 0.14;
          s.obj.group.rotation.y = Math.cos(t) >= 0 ? 0 : Math.PI;
          if (s.obj.tail) s.obj.tail.rotation.y = Math.sin(elapsed * 8 + s.phase) * 0.3;
        } else {
          const a = elapsed * s.speed + s.phase;
          const nx = Math.cos(a) * s.rx;
          const nz = Math.sin(a) * s.rz;
          const dx = -Math.sin(a) * s.rx * s.speed;
          const dz = Math.cos(a) * s.rz * s.speed;
          // Enforce strict arch clearance OUTSIDE the acrylic glass tunnel (radius 3.2 centered at y=0.85 -> top y=4.05)!
          let ny = s.baseY + Math.sin(elapsed * 0.9 + s.phase) * 0.25;
          const tunnelClearR = 4.35;
          if (Math.abs(nx) < tunnelClearR) {
            const minArchY = 0.85 + Math.sqrt(Math.max(0, tunnelClearR * tunnelClearR - nx * nx));
            if (ny < minArchY) ny = minArchY;
          }
          s.obj.group.position.set(nx, ny, nz);
          s.obj.group.rotation.y = Math.atan2(-dz, dx);
          if (s.kind === 'turtle') {
            const flap = Math.sin(elapsed * 2.8 + s.phase) * 0.35;
            s.obj.flL.rotation.x = flap;
            s.obj.flR.rotation.x = -flap;
          } else if (s.kind === 'manta') {
            const wing = Math.sin(elapsed * 2.2 + s.phase) * 0.28;
            s.obj.wingL.rotation.z = wing;
            s.obj.wingR.rotation.z = -wing;
          } else if (s.obj.tail) {
            s.obj.tail.rotation.y = Math.sin(elapsed * 6.5 + s.phase) * 0.24;
          }
        }
      }
      for (const k of kelpStalks) {
        k.group.rotation.z = Math.sin(elapsed * k.speed + k.phase) * 0.12;
      }
      for (const j of jellyfish) {
        j.mesh.position.y = j.baseY + Math.sin(elapsed * 1.1 + j.phase) * 0.45;
        const pulse = 1 + Math.sin(elapsed * 2.6 + j.phase) * 0.08;
        j.mesh.scale.set(pulse, 1 / pulse, pulse);
      }
      for (const b of bubbles) {
        b.mesh.position.y += b.speed * dt;
        if (b.mesh.position.y > b.maxY) b.mesh.position.y = b.minY !== undefined ? b.minY : 0.25;
      }
    },
  };

  // 20 Cosmic Orbs spread across South Hall, Glass Tunnel, and North Reef Room
  const orbSpots = [
    [-13.5, 1.4, 15.0], [13.5, 1.4, 15.0], [-13.5, 1.4, 23.0], [13.5, 1.4, 23.0],
    [-8.0, 1.4, 14.0], [8.0, 1.4, 14.0], [-10.5, 1.4, 25.0], [10.5, 1.4, 25.0],
    [0, 1.4, 6.0], [0, 1.4, 0.0], [0, 1.4, -6.0],
    [-13.5, 1.4, -16.0], [13.5, 1.4, -16.0], [-13.5, 1.4, -24.5], [13.5, 1.4, -24.5],
    [-6.5, 1.4, -21.5], [6.5, 1.4, -21.5], [0, 1.4, -26.8],
    [-8.5, 1.4, -14.0], [8.5, 1.4, -14.0],
  ];
  for (const [ox, oy, oz] of orbSpots.slice(0, stageCfg.orbCount)) {
    orbs.push(createFloatingCosmicOrb(ox, oy, oz, rng));
  }
  if (orbCountEl) orbCountEl.textContent = '0';
  if (orbTotalEl) orbTotalEl.textContent = String(orbs.length);

  // Abundant Snowballs
  const snowSpots = [
    [-5.0, 18.0], [5.0, 18.0], [-10.0, 19.0], [10.0, 19.0], [0, 14.0],
    [0, 3.0], [0, -3.0], [-6.0, -16.0], [6.0, -16.0], [-10.0, -22.0], [10.0, -22.0],
    [0, -26.5], [-4.0, 23.0], [4.0, 23.0],
  ];
  for (const [sx, sz] of snowSpots) {
    spawnSnowballPickup(sx, 0.9, sz, rng, rng() < 0.3 ? 5 : 1);
  }

  // Enemies kept safely away from spawn (0, 24.5) and clear of the tunnel center view
  const robotSpots = [
    [-11.0, 12.5], [11.0, 12.5], [-12.0, -15.0], [12.0, -15.0],
    [-12.0, -25.0], [12.0, -25.0], [-6.0, -18.0], [6.0, -18.0],
  ];
  for (let i = 0; i < Math.min(stageCfg.robots, robotSpots.length); i++) {
    enemies.push(createRobotEnemy(robotSpots[i][0], robotSpots[i][1], rng));
  }
  const snowmanSpots = [
    [-14.5, 19.0], [14.5, 19.0], [-14.0, -20.0], [14.0, -20.0], [-7.0, -26.0], [7.0, -26.0],
  ];
  for (let i = 0; i < Math.min(stageCfg.snowmen, snowmanSpots.length); i++) {
    enemies.push(createSnowmanEnemy(snowmanSpots[i][0], snowmanSpots[i][1], rng));
  }

  scene.add(villageGroup);
  buildingsEl.textContent = 'Grand Deep-Sea Aquarium';
  renderer.shadowMap.needsUpdate = true;
  playerPos.set(0, 1.65, 24.5);
  yaw = 0.0; // Facing North straight down the glowing underwater glass tunnel!
  pitch = 0.04;
}

// ---------- Stages 18 & 19: Houston Galleria-Inspired 2-Floor Mall ----------
function buildStage18Galleria(seed, rng, stageCfg) {
  isMallStage = true;
  customUpperFloorY = 4.9;
  const WALL_H = 10.2;
  const FLOOR2_Y = customUpperFloorY;
  const MALL_HW = 28.0; // x in [-28, 28]
  const MALL_HD = 36.0; // z in [-36, 36]
  const ATRIUM_HW = 12.2; // central open void x in [-12.2, 12.2]
  const ATRIUM_N = -22.5;
  const ATRIUM_S = 22.0;

  const marbleFloorMat = sharedMat({ color: '#efeae0', roughness: 0.28, metalness: 0.08 });
  const tileFloor2Mat = sharedMat({ color: '#e5ddd0', roughness: 0.34, metalness: 0.06 });
  const wallCreamMat = sharedMat({ color: '#f3ede1', roughness: 0.8 });
  const warmWoodMat = sharedMat({ color: '#8b5a36', roughness: 0.55, metalness: 0.08 });
  const steelMat = sharedMat({ color: '#64748b', roughness: 0.35, metalness: 0.72 });
  const whiteSteelMat = sharedMat({ color: '#e2e8f0', roughness: 0.38, metalness: 0.45 });
  const darkTrimMat = sharedMat({ color: '#1e293b', roughness: 0.48, metalness: 0.35 });
  const iceMat = sharedMat({ color: '#d8f3ff', roughness: 0.14, metalness: 0.22, emissive: '#67e8f9', emissiveIntensity: 0.08 });
  const glassRailMat = new THREE.MeshStandardMaterial({
    color: '#cceeff',
    transparent: true,
    opacity: 0.34,
    roughness: 0.12,
    metalness: 0.2,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const skylightGlassMat = new THREE.MeshStandardMaterial({
    color: '#dbeafe',
    transparent: true,
    opacity: 0.2,
    roughness: 0.08,
    metalness: 0.25,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#fef9c3' });
  const twinkleMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
  const garlandMat = sharedMat({ color: '#15803d', roughness: 0.88 });
  const bathroomTileMat = sharedMat({ color: '#cbd5e1', roughness: 0.45, metalness: 0.06 });
  const stallMat = sharedMat({ color: '#64748b', roughness: 0.45, metalness: 0.25 });
  const doorWoodMat = sharedMat({ color: '#78350f', roughness: 0.55, metalness: 0.1 });

  // Ground floor marble slab
  villageGroup.add(makeBox(MALL_HW * 2, 0.2, MALL_HD * 2, marbleFloorMat, 0, -0.02, 0, false, true));

  // Outer perimeter walls (open glass top above wall rim for natural skylight look)
  villageGroup.add(makeBox(MALL_HW * 2 + 0.6, WALL_H, 0.6, wallCreamMat, 0, WALL_H / 2, -MALL_HD, false, true));
  villageGroup.add(makeBox(MALL_HW * 2 + 0.6, WALL_H, 0.6, wallCreamMat, 0, WALL_H / 2, MALL_HD, false, true));
  villageGroup.add(makeBox(0.6, WALL_H, MALL_HD * 2 + 0.6, wallCreamMat, -MALL_HW, WALL_H / 2, 0, false, true));
  villageGroup.add(makeBox(0.6, WALL_H, MALL_HD * 2 + 0.6, wallCreamMat, MALL_HW, WALL_H / 2, 0, false, true));

  // Perimeter colliders
  pushCustomCollider(-MALL_HW - 0.5, MALL_HW + 0.5, -MALL_HD - 0.5, -MALL_HD + 0.4, 'all');
  pushCustomCollider(-MALL_HW - 0.5, MALL_HW + 0.5, MALL_HD - 0.4, MALL_HD + 0.5, 'all');
  pushCustomCollider(-MALL_HW - 0.5, -MALL_HW + 0.4, -MALL_HD - 0.5, MALL_HD + 0.5, 'all');
  pushCustomCollider(MALL_HW - 0.4, MALL_HW + 0.5, -MALL_HD - 0.5, MALL_HD + 0.5, 'all');

  // Solid side roofs (leaving central atrium open under the glass barrel vault)
  const sideRoofW = MALL_HW - ATRIUM_HW;
  villageGroup.add(makeBox(sideRoofW, 0.35, MALL_HD * 2, wallCreamMat, -(ATRIUM_HW + sideRoofW / 2), WALL_H + 0.15, 0, false, true));
  villageGroup.add(makeBox(sideRoofW, 0.35, MALL_HD * 2, wallCreamMat, ATRIUM_HW + sideRoofW / 2, WALL_H + 0.15, 0, false, true));
  villageGroup.add(makeBox(ATRIUM_HW * 2 + 0.4, 0.35, MALL_HD + ATRIUM_N, wallCreamMat, 0, WALL_H + 0.15, -(MALL_HD - (MALL_HD + ATRIUM_N) / 2), false, true));
  villageGroup.add(makeBox(ATRIUM_HW * 2 + 0.4, 0.35, MALL_HD - ATRIUM_S, wallCreamMat, 0, WALL_H + 0.15, ATRIUM_S + (MALL_HD - ATRIUM_S) / 2, false, true));

  // Barrel-vaulted clear glass skylight over central atrium so you can see the sky!
  const vaultLen = MALL_HD * 2 - 4;
  const vaultGeo = new THREE.CylinderGeometry(ATRIUM_HW + 0.4, ATRIUM_HW + 0.4, vaultLen, 20, 1, true, 0, Math.PI);
  vaultGeo.rotateZ(Math.PI / 2);
  vaultGeo.rotateY(Math.PI / 2);
  const vaultMesh = new THREE.Mesh(vaultGeo, skylightGlassMat);
  vaultMesh.position.set(0, WALL_H - 0.2, 0);
  villageGroup.add(vaultMesh);

  // Curved steel ribs along the barrel vault
  for (let rz = -30; rz <= 30; rz += 6.0) {
    const ribGeo = new THREE.TorusGeometry(ATRIUM_HW + 0.2, 0.16, 8, 28, Math.PI);
    const rib = new THREE.Mesh(ribGeo, whiteSteelMat);
    rib.position.set(0, WALL_H - 0.2, rz);
    villageGroup.add(rib);
  }
  // Longitudinal steel purlins along the barrel vault
  for (const angDeg of [25, 55, 90, 125, 155]) {
    const a = THREE.MathUtils.degToRad(angDeg);
    const px = Math.cos(a) * (ATRIUM_HW + 0.18);
    const py = WALL_H - 0.2 + Math.sin(a) * (ATRIUM_HW + 0.18);
    villageGroup.add(makeBox(0.14, 0.14, vaultLen, steelMat, px, py, 0, false, false));
  }

  // Hanging Galleria twinkle-light rings & vertical light curtains above the rink
  for (const ringZ of [-12, 0, 12]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.08, 8, 28), steelMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, WALL_H + 3.2, ringZ);
    villageGroup.add(ring);
    registerLightFixture(0, WALL_H + 1.2, ringZ, '#fff4d6', 14.0, 26);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const sx = Math.cos(a) * 5.2;
      const sz = ringZ + Math.sin(a) * 5.2;
      const strandLen = 4.5 + (i % 3) * 1.1;
      for (let k = 0; k < 5; k++) {
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 6), twinkleMat);
        bulb.position.set(sx, WALL_H + 3.1 - (k / 4) * strandLen, sz);
        villageGroup.add(bulb);
      }
    }
  }

  // 2nd Floor Walkway slabs (leaving central atrium void open)
  const deckW = MALL_HW - ATRIUM_HW;
  // West & East 2F galleries
  villageGroup.add(makeBox(deckW, 0.36, MALL_HD * 2, tileFloor2Mat, -(ATRIUM_HW + deckW / 2), FLOOR2_Y - 0.18, 0, false, true));
  villageGroup.add(makeBox(deckW, 0.36, MALL_HD * 2, tileFloor2Mat, ATRIUM_HW + deckW / 2, FLOOR2_Y - 0.18, 0, false, true));
  // North 2F gallery
  const northD = MALL_HD + ATRIUM_N;
  villageGroup.add(makeBox(ATRIUM_HW * 2 + 0.4, 0.36, northD, tileFloor2Mat, 0, FLOOR2_Y - 0.18, -(MALL_HD - northD / 2), false, true));
  // South 2F gallery
  const southD = MALL_HD - ATRIUM_S;
  villageGroup.add(makeBox(ATRIUM_HW * 2 + 0.4, 0.36, southD, tileFloor2Mat, 0, FLOOR2_Y - 0.18, ATRIUM_S + southD / 2, false, true));

  // Warm wood fascia band along 2F balcony edge + glass railings + steel handrails
  const addBalconyEdge = (x1, z1, x2, z2, skipGap = false) => {
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;
    const len = Math.hypot(x2 - x1, z2 - z1);
    const isX = Math.abs(x2 - x1) > Math.abs(z2 - z1);
    if (isX) {
      villageGroup.add(makeBox(len, 0.65, 0.28, warmWoodMat, cx, FLOOR2_Y - 0.32, cz, false, true));
      villageGroup.add(makeBox(len, 1.0, 0.08, glassRailMat, cx, FLOOR2_Y + 0.5, cz, false, false));
      villageGroup.add(makeBox(len, 0.09, 0.14, steelMat, cx, FLOOR2_Y + 1.04, cz, false, false));
      if (!skipGap) pushCustomCollider(Math.min(x1, x2), Math.max(x1, x2), cz - 0.2, cz + 0.2, 'up');
    } else {
      villageGroup.add(makeBox(0.28, 0.65, len, warmWoodMat, cx, FLOOR2_Y - 0.32, cz, false, true));
      villageGroup.add(makeBox(0.08, 1.0, len, glassRailMat, cx, FLOOR2_Y + 0.5, cz, false, false));
      villageGroup.add(makeBox(0.14, 0.09, len, steelMat, cx, FLOOR2_Y + 1.04, cz, false, false));
      if (!skipGap) pushCustomCollider(cx - 0.2, cx + 0.2, Math.min(z1, z2), Math.max(z1, z2), 'up');
    }
  };
  addBalconyEdge(-ATRIUM_HW, ATRIUM_N, -ATRIUM_HW, ATRIUM_S);
  addBalconyEdge(ATRIUM_HW, ATRIUM_N, ATRIUM_HW, ATRIUM_S);
  addBalconyEdge(-ATRIUM_HW, ATRIUM_N, ATRIUM_HW, ATRIUM_N);
  // South balcony split for central stairway opening x in [-3.2, 3.2]
  addBalconyEdge(-ATRIUM_HW, ATRIUM_S, -3.2, ATRIUM_S);
  addBalconyEdge(3.2, ATRIUM_S, ATRIUM_HW, ATRIUM_S);

  // Structural columns supporting the 2F balcony
  for (const cz of [-22, -10, 2, 14, 22]) {
    for (const cx of [-ATRIUM_HW - 0.15, ATRIUM_HW + 0.15]) {
      villageGroup.add(makeBox(0.75, FLOOR2_Y, 0.75, whiteSteelMat, cx, FLOOR2_Y / 2, cz, true, true));
      pushCustomCollider(cx - 0.42, cx + 0.42, cz - 0.42, cz + 0.42, 'down');
    }
  }

  // Central Ice Skating Rink (16.5 x 26m)
  const rinkW = 16.5;
  const rinkD = 26.0;
  const rinkZ = -2.0;
  villageGroup.add(makeBox(rinkW, 0.16, rinkD, iceMat, 0, 0.08, rinkZ, false, true));
  // Subtle ice grid markings
  villageGroup.add(makeBox(rinkW - 0.6, 0.015, 0.12, sharedMat({ color: '#bae6fd', roughness: 0.2 }), 0, 0.17, rinkZ, false, false));
  // White perimeter dasher boards
  const boardMat = sharedMat({ color: '#f8fafc', roughness: 0.4 });
  villageGroup.add(makeBox(rinkW + 0.4, 0.95, 0.35, boardMat, 0, 0.475, rinkZ - rinkD / 2, false, true));
  villageGroup.add(makeBox(rinkW + 0.4, 0.95, 0.35, boardMat, 0, 0.475, rinkZ + rinkD / 2, false, true));
  villageGroup.add(makeBox(0.35, 0.95, rinkD + 0.4, boardMat, -rinkW / 2, 0.475, rinkZ, false, true));
  villageGroup.add(makeBox(0.35, 0.95, rinkD + 0.4, boardMat, rinkW / 2, 0.475, rinkZ, false, true));
  pushCustomCollider(-rinkW / 2 - 0.25, rinkW / 2 + 0.25, rinkZ - rinkD / 2 - 0.25, rinkZ - rinkD / 2 + 0.25, 'down');
  pushCustomCollider(-rinkW / 2 - 0.25, rinkW / 2 + 0.25, rinkZ + rinkD / 2 - 0.25, rinkZ + rinkD / 2 + 0.25, 'down');
  pushCustomCollider(-rinkW / 2 - 0.25, -rinkW / 2 + 0.25, rinkZ - rinkD / 2 - 0.25, rinkZ + rinkD / 2 + 0.25, 'down');
  pushCustomCollider(rinkW / 2 - 0.25, rinkW / 2 + 0.25, rinkZ - rinkD / 2 - 0.25, rinkZ + rinkD / 2 + 0.25, 'down');

  // Grand Christmas Tree at North edge of the rink
  queueTree(villageGroup, 0, 0.12, -18.5, createRNG(seed + 1800), selectedDetail, 2.25, 70);
  registerLightFixture(0, 4.2, -18.5, '#ffe8b6', 13.0, 22);
  pushCustomCollider(-1.8, 1.8, -20.3, -16.7, 'down');

  // Wide Central Stairway connecting 1F (z=14.0, y=0.08) -> 2F (z=22.0, y=4.9)
  const stMinX = -3.2;
  const stMaxX = 3.2;
  const stStartZ = 14.0;
  const stEndZ = 22.0;
  const stSteps = 20;
  for (let i = 0; i < stSteps; i++) {
    const t = (i + 0.5) / stSteps;
    const sy = 0.08 + t * (FLOOR2_Y - 0.08);
    const sz = stStartZ + t * (stEndZ - stStartZ);
    villageGroup.add(makeBox(stMaxX - stMinX, 0.28, 0.52, warmWoodMat, 0, sy - 0.1, sz, true, true));
  }
  // Sloped steel handrails + holiday garland along both sides of stairway
  const stLen = Math.hypot(stEndZ - stStartZ, FLOOR2_Y - 0.08);
  const stPitch = Math.atan2(FLOOR2_Y - 0.08, stEndZ - stStartZ);
  for (const sx of [stMinX, stMaxX]) {
    const rail = makeBox(0.14, 0.14, stLen, steelMat, sx, (FLOOR2_Y + 0.08) / 2 + 0.95, (stStartZ + stEndZ) / 2, false, false);
    rail.rotation.x = -stPitch;
    villageGroup.add(rail);
    const garland = makeBox(0.28, 0.28, stLen, garlandMat, sx, (FLOOR2_Y + 0.08) / 2 + 0.72, (stStartZ + stEndZ) / 2, false, false);
    garland.rotation.x = -stPitch;
    villageGroup.add(garland);
  }
  customStairs.push({ minX: stMinX - 0.1, maxX: stMaxX + 0.1, startZ: stStartZ, endZ: stEndZ, startY: 0.08, endY: FLOOR2_Y });

  // Helper to build enterable 1F / 2F Galleria storefronts
  const addMallShop = (name, side, zCenter, floorNum, signColor, accentColor) => {
    const isUp = floorNum === 2;
    const baseY = isUp ? FLOOR2_Y : 0;
    const flTag = isUp ? 'up' : 'down';
    const shopH = isUp ? WALL_H - FLOOR2_Y - 0.2 : FLOOR2_Y - 0.36;
    const depth = 9.0;
    const width = 10.2;
    const halfD = width / 2;
    const frontX = side === 'west' ? -19.0 : 19.0;
    const backX = side === 'west' ? -MALL_HW + 0.35 : MALL_HW - 0.35;
    const dir = side === 'west' ? 1 : -1; // faces toward atrium
    const minX = Math.min(frontX, backX);
    const maxX = Math.max(frontX, backX);

    // Side divider walls
    villageGroup.add(makeBox(Math.abs(backX - frontX), shopH, 0.35, wallCreamMat, (frontX + backX) / 2, baseY + shopH / 2, zCenter - halfD, false, true));
    villageGroup.add(makeBox(Math.abs(backX - frontX), shopH, 0.35, wallCreamMat, (frontX + backX) / 2, baseY + shopH / 2, zCenter + halfD, false, true));
    pushCustomCollider(minX, maxX, zCenter - halfD - 0.2, zCenter - halfD + 0.2, flTag);
    pushCustomCollider(minX, maxX, zCenter + halfD - 0.2, zCenter + halfD + 0.2, flTag);

    // Front storefront walls with wide 4.0m open doorway in the middle
    const doorHalf = 2.0;
    const sideLen = halfD - doorHalf;
    const leftZ = zCenter - doorHalf - sideLen / 2;
    const rightZ = zCenter + doorHalf + sideLen / 2;
    villageGroup.add(makeBox(0.35, shopH, sideLen, darkTrimMat, frontX, baseY + shopH / 2, leftZ, false, true));
    villageGroup.add(makeBox(0.35, shopH, sideLen, darkTrimMat, frontX, baseY + shopH / 2, rightZ, false, true));
    pushCustomCollider(frontX - 0.22, frontX + 0.22, zCenter - halfD, zCenter - doorHalf, flTag);
    pushCustomCollider(frontX - 0.22, frontX + 0.22, zCenter + doorHalf, zCenter + halfD, flTag);

    // Header & backlit sign above doorway
    villageGroup.add(makeBox(0.45, 0.9, width, darkTrimMat, frontX, baseY + shopH - 0.45, zCenter, false, true));
    const signCanvas = document.createElement('canvas');
    signCanvas.width = 512;
    signCanvas.height = 96;
    const sctx = signCanvas.getContext('2d');
    sctx.fillStyle = signColor;
    sctx.fillRect(0, 0, 512, 96);
    sctx.fillStyle = '#fefce8';
    sctx.font = 'bold 40px Inter, Arial, sans-serif';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.fillText(name, 256, 50);
    const signTex = new THREE.CanvasTexture(signCanvas);
    const signMat = new THREE.MeshBasicMaterial({ map: signTex });
    const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.8, 0.72), signMat);
    signMesh.position.set(frontX + dir * 0.26, baseY + shopH - 0.45, zCenter);
    signMesh.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    villageGroup.add(signMesh);

    // Interior counter + accent wall strip + ceiling light bulb
    const counterX = (frontX + backX) / 2 - dir * 1.4;
    villageGroup.add(makeBox(1.1, 1.0, 4.0, sharedMat({ color: accentColor, roughness: 0.45 }), counterX, baseY + 0.5, zCenter, true, true));
    pushCustomCollider(counterX - 0.6, counterX + 0.6, zCenter - 2.05, zCenter + 2.05, flTag);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), bulbMat);
    bulb.position.set((frontX + backX) / 2, baseY + shopH - 0.55, zCenter);
    villageGroup.add(bulb);
    registerLightFixture((frontX + backX) / 2, baseY + shopH - 0.9, zCenter, '#fff1d0', 9.5, 16);

    customRegions.push({
      name: `Galleria • ${name} (${floorNum}F)`,
      x1: minX,
      x2: maxX,
      z1: zCenter - halfD,
      z2: zCenter + halfD,
      floor: flTag,
      color: signColor,
    });
  };

  // 12 Enterable Shops across 1F & 2F (North-West 1F reserved for Restroom!)
  const westShops1F = [
    ['BANANA REPUBLIC', -14.0, '#1f2937', '#b45309'],
    ['SWEET TREATS', -2.0, '#9d174d', '#fbcfe8'],
    ['APEX TECH', 10.0, '#0f172a', '#38bdf8'],
  ];
  const eastShops1F = [
    ['HOLIDAY CO.', -14.0, '#7f1d1d', '#facc15'],
    ['STARLIGHT WATCH', -2.0, '#1e3a8a', '#93c5fd'],
    ['GLACIER BOOKS', 10.0, '#14532d', '#bbf7d0'],
  ];
  const westShops2F = [
    ['TOY PALACE', -14.0, '#b91c1c', '#fde047'],
    ['VELVET SHOES', -2.0, '#4c1d95', '#ddd6fe'],
    ['CAFE NOEL', 10.0, '#7c2d12', '#fed7aa'],
  ];
  const eastShops2F = [
    ['NORDIC HOME', -14.0, '#155e75', '#a5f3fc'],
    ['WINTER STYLE', -2.0, '#334155', '#e2e8f0'],
    ['GALLERIA ART', 10.0, '#701a75', '#f5d0fe'],
  ];
  for (const [n, z, sc, ac] of westShops1F) addMallShop(n, 'west', z, 1, sc, ac);
  for (const [n, z, sc, ac] of eastShops1F) addMallShop(n, 'east', z, 1, sc, ac);
  for (const [n, z, sc, ac] of westShops2F) addMallShop(n, 'west', z, 2, sc, ac);
  for (const [n, z, sc, ac] of eastShops2F) addMallShop(n, 'east', z, 2, sc, ac);

  // 1F North-West Wing: Enterable Public Restroom / Bathroom with Openable Main Door & 3 Openable Stall Doors
  const rrMinX = -27.4;
  const rrMaxX = -13.6;
  const rrMinZ = -35.4;
  const rrMaxZ = -24.2;
  const rrH = FLOOR2_Y - 0.36;
  villageGroup.add(makeBox(rrMaxX - rrMinX, 0.08, rrMaxZ - rrMinZ, bathroomTileMat, (rrMinX + rrMaxX) / 2, 0.04, (rrMinZ + rrMaxZ) / 2, false, true));
  // South wall of restroom (x in [-27.4, -13.6] at z=-24.2) with openable main door x in [-19.4, -17.4]
  villageGroup.add(makeBox(8.0, rrH, 0.35, wallCreamMat, -23.4, rrH / 2, rrMaxZ, false, true));
  villageGroup.add(makeBox(3.8, rrH, 0.35, wallCreamMat, -15.5, rrH / 2, rrMaxZ, false, true));
  pushCustomCollider(-27.4, -19.4, rrMaxZ - 0.22, rrMaxZ + 0.22, 'down');
  pushCustomCollider(-17.4, -13.6, rrMaxZ - 0.22, rrMaxZ + 0.22, 'down');
  // East wall of restroom
  villageGroup.add(makeBox(0.35, rrH, rrMaxZ - rrMinZ, wallCreamMat, rrMaxX, rrH / 2, (rrMinZ + rrMaxZ) / 2, false, true));
  pushCustomCollider(rrMaxX - 0.22, rrMaxX + 0.22, rrMinZ, rrMaxZ, 'down');

  // Restroom sign above door
  const rrSign = document.createElement('canvas');
  rrSign.width = 256;
  rrSign.height = 64;
  const rctx = rrSign.getContext('2d');
  rctx.fillStyle = '#0f172a';
  rctx.fillRect(0, 0, 256, 64);
  rctx.fillStyle = '#f8fafc';
  rctx.font = 'bold 30px Inter, Arial, sans-serif';
  rctx.textAlign = 'center';
  rctx.textBaseline = 'middle';
  rctx.fillText('RESTROOMS', 128, 34);
  const rrSignMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(rrSign) }));
  rrSignMesh.position.set(-18.4, 3.3, rrMaxZ + 0.22);
  villageGroup.add(rrSignMesh);

  // Openable Restroom Main Door (Spacebar)
  const mainDoorPivot = new THREE.Group();
  mainDoorPivot.position.set(-19.4, 0, rrMaxZ);
  const mainDoorMesh = makeBox(1.95, 2.35, 0.14, doorWoodMat, 0.975, 1.175, 0, true, true);
  mainDoorPivot.add(mainDoorMesh);
  villageGroup.add(mainDoorPivot);
  const mainDoorCollider = pushCustomCollider(-19.4, -17.4, rrMaxZ - 0.2, rrMaxZ + 0.2, 'down');
  doors.push({
    pivot: mainDoorPivot,
    open: false,
    openFactor: 0,
    collider: mainDoorCollider,
    wx: -18.4,
    wz: rrMaxZ,
  });

  // Vanity counter, sinks & mirror on East interior wall
  villageGroup.add(makeBox(0.95, 0.95, 5.4, sharedMat({ color: '#e2e8f0', roughness: 0.3 }), rrMaxX - 0.65, 0.475, -29.8, true, true));
  villageGroup.add(makeBox(0.08, 1.35, 5.0, sharedMat({ color: '#cbd5e1', roughness: 0.08, metalness: 0.92 }), rrMaxX - 0.22, 1.85, -29.8, false, false));
  pushCustomCollider(rrMaxX - 1.15, rrMaxX - 0.15, -32.6, -27.0, 'down');

  // 3 Bathroom Stalls along West wall with openable stall doors (Spacebar)
  const stallCentersZ = [-33.0, -29.8, -26.6];
  const toiletMat = sharedMat({ color: '#f8fafc', roughness: 0.2 });
  for (let si = 0; si < stallCentersZ.length; si++) {
    const sz = stallCentersZ[si];
    // Divider panels
    villageGroup.add(makeBox(2.8, 2.1, 0.12, stallMat, rrMinX + 1.4, 1.05, sz - 1.5, false, true));
    if (si === stallCentersZ.length - 1) {
      villageGroup.add(makeBox(2.8, 2.1, 0.12, stallMat, rrMinX + 1.4, 1.05, sz + 1.5, false, true));
    }
    pushCustomCollider(rrMinX, rrMinX + 2.8, sz - 1.56, sz - 1.44, 'down');
    // Toilet bowl & tank
    villageGroup.add(makeBox(0.55, 0.45, 0.65, toiletMat, rrMinX + 0.55, 0.225, sz, false, true));
    villageGroup.add(makeBox(0.28, 0.55, 0.55, toiletMat, rrMinX + 0.22, 0.65, sz, false, true));

    // Openable Stall Door
    const sp = new THREE.Group();
    sp.position.set(rrMinX + 2.8, 0, sz - 1.35);
    const sMesh = makeBox(0.1, 1.9, 2.65, stallMat, 0, 1.05, 1.325, true, true);
    sp.add(sMesh);
    villageGroup.add(sp);
    const sc = pushCustomCollider(rrMinX + 2.7, rrMinX + 2.9, sz - 1.4, sz + 1.4, 'down');
    doors.push({
      pivot: sp,
      open: false,
      openFactor: 0,
      collider: sc,
      wx: rrMinX + 2.8,
      wz: sz,
    });
  }
  registerLightFixture(-20.5, rrH - 0.6, -29.8, '#f0f9ff', 10.5, 18);
  customRegions.push({
    name: 'Galleria • Restrooms (1F)',
    x1: rrMinX,
    x2: rrMaxX,
    z1: rrMinZ,
    z2: rrMaxZ,
    floor: 'down',
    color: '#0284c7',
  });

  // 18 Cosmic Orbs spread across 1F shops, restroom, rink perimeter, and 2F balcony/shops
  const orbSpots = [
    [-23.5, 1.4, -14.0], [23.5, 1.4, -14.0],
    [-23.5, 1.4, -2.0], [23.5, 1.4, -2.0],
    [-23.5, 1.4, 10.0], [23.5, 1.4, 10.0],
    [-10.2, 1.4, -12.0], [10.2, 1.4, -12.0],
    [-10.2, 1.4, 6.0], [10.2, 1.4, 6.0],
    [-22.0, 1.4, -29.8], // inside restroom
    [-23.5, FLOOR2_Y + 1.4, -14.0], [23.5, FLOOR2_Y + 1.4, -14.0],
    [-23.5, FLOOR2_Y + 1.4, -2.0], [23.5, FLOOR2_Y + 1.4, -2.0],
    [-23.5, FLOOR2_Y + 1.4, 10.0], [23.5, FLOOR2_Y + 1.4, 10.0],
    [0, FLOOR2_Y + 1.4, -28.0],
  ];
  for (const [ox, oy, oz] of orbSpots) {
    orbs.push(createFloatingCosmicOrb(ox, oy, oz, rng));
  }
  if (orbCountEl) orbCountEl.textContent = '0';
  if (orbTotalEl) orbTotalEl.textContent = String(orbs.length);

  // Abundant Snowballs
  const snowSpots = [
    [-9.5, 18], [9.5, 18], [-10.0, 0], [10.0, 0], [-10.0, -14], [10.0, -14],
    [-5.0, 26], [5.0, 26], [-16, 26], [16, 26], [0, -28],
    [-15, -2], [15, -2], [-15, 10], [15, 10],
  ];
  for (const [sx, sz] of snowSpots) {
    spawnSnowballPickup(sx, 0.9, sz, rng, rng() < 0.25 ? 5 : 1);
  }
  // 2F Snowballs
  for (const [sx, sz] of [[-14.5, -14], [14.5, -14], [-14.5, 10], [14.5, 10], [0, -26]]) {
    spawnSnowballPickup(sx, FLOOR2_Y + 0.9, sz, rng, 5);
  }

  // Enemies kept well away from South Entry spawn (0, 31.5)
  const robotSpots = [
    [-10.2, -6], [10.2, -6], [-10.2, 8], [10.2, 8],
    [-6.0, -25.0], [6.0, -25.0], [-15.5, -8.0], [15.5, 4.0],
  ];
  for (let i = 0; i < Math.min(stageCfg.robots, robotSpots.length); i++) {
    enemies.push(createRobotEnemy(robotSpots[i][0], robotSpots[i][1], rng));
  }
  const snowmanSpots = [
    [-10.0, -18.0], [10.0, -18.0], [0, -28.0], [-16.0, 14.0], [16.0, 14.0], [0, 12.0],
  ];
  for (let i = 0; i < Math.min(stageCfg.snowmen, snowmanSpots.length); i++) {
    enemies.push(createSnowmanEnemy(snowmanSpots[i][0], snowmanSpots[i][1], rng));
  }

  scene.add(villageGroup);
  buildingsEl.textContent = 'Galleria Holiday Mall';
  renderer.shadowMap.needsUpdate = true;
  playerPos.set(0, 1.65, 31.5);
  yaw = 0.0; // Facing North toward stairway, ice rink, Grand Tree & glass skylight!
  pitch = 0.06;
}

// ---------- Stage 16 & 17: Modern Decorated Neighborhood ----------
function buildStage16ModernNeighborhood(seed, rng, stageCfg) {
  isModernStage = true;
  stageGroundY = 0.08;
  customColliders = [];
  customRegions = [];
  customStairs = [];
  customFloorZones = [];

  const roadMat = sharedMat({ color: '#1e293b', roughness: 0.9 });
  const walkMat = sharedMat({ color: '#cbd5e1', roughness: 0.85 });
  const driveMat = sharedMat({ color: '#64748b', roughness: 0.86 });
  const stripeMat = sharedMat({ color: '#f8fafc', roughness: 0.8 });
  const poleMat = sharedMat({ color: '#0f172a', metalness: 0.7, roughness: 0.35 });
  const warmGlow = sharedMat({ color: '#fef9c3', emissive: '#fde047', emissiveIntensity: 2.0 });
  const winGlow = sharedMat({ color: '#fef3c7', emissive: '#fbbf24', emissiveIntensity: 1.35 });
  const garDoorMat = sharedMat({ color: '#cbd5e1', roughness: 0.65, metalness: 0.15 });
  const darkTrimMat = sharedMat({ color: '#1e293b', roughness: 0.6 });
  const lightPalette = ['#fef08a', '#ef4444', '#22c55e', '#38bdf8', '#f472b6', '#fb923c'];
  const bulbGeo = new THREE.SphereGeometry(0.11, 6, 6);

  // Helper: String of glowing Christmas lights between two 3D points
  const addLightString = (x1, y1, z1, x2, y2, z2, colorMode = 'warm', spacing = 0.85) => {
    const dist = Math.hypot(x2 - x1, y2 - y1, z2 - z1);
    const count = Math.max(2, Math.round(dist / spacing));
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const col = colorMode === 'warm'
        ? '#fef08a'
        : colorMode === 'ice'
          ? (i % 2 === 0 ? '#e0f2fe' : '#38bdf8')
          : lightPalette[i % lightPalette.length];
      const mat = sharedMat({ color: col, emissive: col, emissiveIntensity: 2.4 });
      const b = new THREE.Mesh(bulbGeo, mat);
      b.position.set(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, z1 + (z2 - z1) * t);
      villageGroup.add(b);
    }
  };

  // Helper: Glowing wire reindeer yard decoration
  const addLitReindeer = (rx, rz, rotY, colorHex = '#fef08a') => {
    const rg = new THREE.Group();
    rg.position.set(rx, 0.08, rz);
    rg.rotation.y = rotY;
    const mat = sharedMat({ color: colorHex, emissive: colorHex, emissiveIntensity: 1.9 });
    rg.add(makeBox(0.32, 0.36, 0.82, mat, 0, 0.72, 0));
    rg.add(makeBox(0.18, 0.48, 0.18, mat, 0, 1.08, 0.34));
    rg.add(makeBox(0.22, 0.22, 0.34, mat, 0, 1.32, 0.46));
    for (const sx of [-0.11, 0.11]) {
      for (const sz of [-0.28, 0.28]) {
        rg.add(makeBox(0.06, 0.56, 0.06, mat, sx, 0.28, sz));
      }
      // Antlers
      const ant = makeBox(0.04, 0.36, 0.04, mat, sx * 1.1, 1.56, 0.36);
      ant.rotation.z = sx > 0 ? -0.35 : 0.35;
      rg.add(ant);
    }
    villageGroup.add(rg);
  };

  // Helper: Lit candy-cane walkway stakes
  const addCandyCaneStake = (cx, cz) => {
    const g = new THREE.Group();
    g.position.set(cx, 0.08, cz);
    const redMat = sharedMat({ color: '#ef4444', emissive: '#ef4444', emissiveIntensity: 1.7 });
    const whiteMat = sharedMat({ color: '#f8fafc', emissive: '#e0f2fe', emissiveIntensity: 1.4 });
    g.add(makeBox(0.08, 0.45, 0.08, redMat, 0, 0.225, 0));
    g.add(makeBox(0.08, 0.28, 0.08, whiteMat, 0, 0.58, 0));
    const top = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.04, 6, 10, Math.PI), redMat);
    top.position.set(0.12, 0.72, 0);
    g.add(top);
    villageGroup.add(g);
  };

  // Helper: Lit yard pine tree wrapped in glowing Christmas lights
  const addLitYardTree = (tx, tz, scale, lightMode) => {
    const tg = new THREE.Group();
    tg.position.set(tx, 0.08, tz);
    tg.scale.setScalar(scale);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.9, 6), sharedMat({ color: '#452c1e' }));
    trunk.position.y = 0.45;
    const c1 = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.2, 8), sharedMat({ color: '#14532d', roughness: 0.85 }));
    c1.position.y = 1.75;
    const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.82, 1.8, 8), sharedMat({ color: '#166534', roughness: 0.85 }));
    c2.position.y = 2.85;
    tg.add(trunk, c1, c2);
    // Spiral lights around the yard tree
    for (let i = 0; i < 18; i++) {
      const t = i / 17;
      const y = 0.85 + t * 2.65;
      const r = 1.05 * (1 - t * 0.72);
      const a = t * Math.PI * 6;
      const col = lightMode === 'warm'
        ? '#fef08a'
        : lightMode === 'ice'
          ? (i % 2 === 0 ? '#e0f2fe' : '#38bdf8')
          : lightPalette[i % lightPalette.length];
      const b = new THREE.Mesh(bulbGeo, sharedMat({ color: col, emissive: col, emissiveIntensity: 2.3 }));
      b.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      tg.add(b);
    }
    villageGroup.add(tg);
  };

  // Helper: Illuminated front-lawn gift box decoration
  const addLitLawnGift = (gx, gz, col) => {
    const mat = sharedMat({ color: col, emissive: col, emissiveIntensity: 1.15, transparent: true, opacity: 0.88 });
    villageGroup.add(makeBox(0.75, 0.7, 0.75, mat, gx, 0.43, gz));
    villageGroup.add(makeBox(0.8, 0.12, 0.16, warmGlow, gx, 0.82, gz));
    villageGroup.add(makeBox(0.16, 0.12, 0.8, warmGlow, gx, 0.82, gz));
  };

  // Main Neighborhood Street (Starlight Lane) & Sidewalks
  villageGroup.add(makeBox(108, 0.04, 10.5, roadMat, 0, 0.02, 0, false, true));
  villageGroup.add(makeBox(108, 0.1, 2.6, walkMat, 0, 0.05, -6.55, false, true));
  villageGroup.add(makeBox(108, 0.1, 2.6, walkMat, 0, 0.05, 6.55, false, true));
  for (let x = -46; x <= 46; x += 6) {
    villageGroup.add(makeBox(2.8, 0.015, 0.18, stripeMat, x, 0.045, 0));
  }

  // 6 Varied Modern Suburban Houses lined along both sides of Starlight Lane
  const houseDefs = [
    { name: 'Modern • Stucco Villa', x: -24, z: -18.5, w: 12, d: 9, h: 6.2, style: 'flat', body: '#e2e8f0', accent: '#334155', lights: 'warm', face: 'south' },
    { name: 'Modern • Timber Shed Home', x: 0, z: -19.0, w: 13, d: 9, h: 5.8, style: 'shed', body: '#d6c3a5', accent: '#1e293b', lights: 'multi', face: 'south' },
    { name: 'Modern • Slate Cube House', x: 24, z: -18.5, w: 12, d: 9, h: 6.8, style: 'flat', body: '#475569', accent: '#f1f5f9', lights: 'ice', face: 'south' },
    { name: 'Modern • Cedar Courtyard', x: -24, z: 18.5, w: 12, d: 9, h: 6.0, style: 'shed', body: '#8c5a3c', accent: '#f8fafc', lights: 'multi', face: 'north' },
    { name: 'Modern • Minimalist White', x: 0, z: 19.0, w: 13, d: 9, h: 6.5, style: 'flat', body: '#f1f5f9', accent: '#0f172a', lights: 'warm', face: 'north' },
    { name: 'Modern • Nordic Blue Home', x: 24, z: 18.5, w: 12, d: 9, h: 5.9, style: 'shed', body: '#3b526b', accent: '#e2e8f0', lights: 'ice', face: 'north' },
  ];

  for (const h of houseDefs) {
    const faceSign = h.face === 'south' ? 1 : -1;
    const frontZ = h.z + faceSign * (h.d * 0.5);
    const bodyMat = sharedMat({ color: h.body, roughness: 0.78 });
    const accentMat = sharedMat({ color: h.accent, roughness: 0.65 });

    // Main modern house mass & upper overhang
    villageGroup.add(makeBox(h.w, h.h, h.d, bodyMat, h.x, h.h * 0.5, h.z, true));
    pushCustomCollider(h.x - h.w * 0.5, h.x + h.w * 0.5, h.z - h.d * 0.5, h.z + h.d * 0.5);

    // Distinct roof style (flat parapet vs sloped shed roof!)
    const roofY = h.h + 0.25;
    if (h.style === 'flat') {
      villageGroup.add(makeBox(h.w + 1.1, 0.48, h.d + 1.1, accentMat, h.x, roofY, h.z));
    } else {
      const shed = makeBox(h.w + 1.2, 0.42, h.d + 1.4, accentMat, h.x, roofY + 0.45, h.z);
      shed.rotation.x = faceSign * 0.14;
      villageGroup.add(shed);
    }

    // Glowing roofline Christmas lights across front, back & sides!
    const lY = h.h + 0.08;
    addLightString(h.x - h.w * 0.5 - 0.45, lY, frontZ + faceSign * 0.45, h.x + h.w * 0.5 + 0.45, lY, frontZ + faceSign * 0.45, h.lights, 0.85);
    addLightString(h.x - h.w * 0.5 - 0.45, lY, h.z - h.d * 0.5, h.x - h.w * 0.5 - 0.45, lY, h.z + h.d * 0.5, h.lights, 1.1);
    addLightString(h.x + h.w * 0.5 + 0.45, lY, h.z - h.d * 0.5, h.x + h.w * 0.5 + 0.45, lY, h.z + h.d * 0.5, h.lights, 1.1);

    // Modern attached garage door + driveway + glowing light border
    const gx = h.x - h.w * 0.24;
    villageGroup.add(makeBox(4.2, 2.75, 0.16, garDoorMat, gx, 1.4, frontZ + faceSign * 0.08));
    villageGroup.add(makeBox(4.6, 0.05, 8.2, driveMat, gx, 0.055, frontZ + faceSign * 4.1));
    addLightString(gx - 2.15, 2.85, frontZ + faceSign * 0.2, gx + 2.15, 2.85, frontZ + faceSign * 0.2, h.lights, 0.65);

    // Large glowing modern windows on front facade (1F & 2F)
    const wx = h.x + h.w * 0.22;
    villageGroup.add(makeBox(3.4, 2.2, 0.14, winGlow, wx, 2.0, frontZ + faceSign * 0.07));
    villageGroup.add(makeBox(3.6, 0.14, 0.2, darkTrimMat, wx, 0.88, frontZ + faceSign * 0.08));
    villageGroup.add(makeBox(3.6, 0.14, 0.2, darkTrimMat, wx, 3.12, frontZ + faceSign * 0.08));
    villageGroup.add(makeBox(7.2, 1.5, 0.14, winGlow, h.x, h.h - 1.35, frontZ + faceSign * 0.07));
    // Porch walkway + real glowing porch fixture
    villageGroup.add(makeBox(1.8, 0.06, 7.6, walkMat, wx, 0.06, frontZ + faceSign * 3.8));
    registerLightFixture(wx, 3.0, frontZ + faceSign * 1.1, h.lights === 'ice' ? '#bae6fd' : '#fde68a', 9.5, 15);

    // Lit Front-Yard Decorations!
    const yardZ = frontZ + faceSign * 3.6;
    addLitReindeer(h.x + h.w * 0.36, yardZ, faceSign > 0 ? 0.5 : Math.PI - 0.5, h.lights === 'ice' ? '#7dd3fc' : '#fef08a');
    addLitYardTree(h.x - h.w * 0.45, yardZ + faceSign * 1.1, 0.85, h.lights);
    addLitLawnGift(h.x + 0.5, yardZ - faceSign * 0.6, h.lights === 'ice' ? '#38bdf8' : '#ef4444');
    addLitLawnGift(h.x + 1.35, yardZ - faceSign * 0.2, '#22c55e');
    // Candy cane stakes lining the front walkway
    for (let s = 0; s < 3; s++) {
      addCandyCaneStake(wx - 1.15, frontZ + faceSign * (1.8 + s * 2.0));
      addCandyCaneStake(wx + 1.15, frontZ + faceSign * (1.8 + s * 2.0));
    }
    customRegions.push({ name: h.name, x1: h.x - h.w * 0.5, z1: h.z - h.d * 0.5, x2: h.x + h.w * 0.5, z2: h.z + h.d * 0.5, color: '#1e3a8a' });
  }

  // Modern neighborhood streetlamps
  for (let x = -36; x <= 36; x += 18) {
    for (const lz of [-7.6, 7.6]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 4.4, 8), poleMat);
      pole.position.set(x, 2.2, lz);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.22), warmGlow);
      lamp.position.set(x, 4.4, lz);
      villageGroup.add(pole, lamp);
      registerLightFixture(x, 4.2, lz, '#fef08a', 14.0, 21);
    }
  }

  // 16 Cosmic Orbs across the street & decorated front yards
  const mOrbs = [
    [-20, 1.35, -10], [0, 1.35, -10], [20, 1.35, -10],
    [-20, 1.35, 10], [0, 1.35, 10], [20, 1.35, 10],
    [-34, 1.35, -8], [34, 1.35, -8], [-34, 1.35, 8], [34, 1.35, 8],
    [-12, 1.35, 0], [12, 1.35, 0], [-28, 1.35, 0], [28, 1.35, 0],
    [-12, 1.35, -16], [12, 1.35, 16],
  ];
  for (const [ox, oy, oz] of mOrbs.slice(0, stageCfg.orbCount)) {
    orbs.push(createFloatingCosmicOrb(ox, oy, oz, rng));
  }
  if (orbCountEl) orbCountEl.textContent = '0';
  if (orbTotalEl) orbTotalEl.textContent = String(orbs.length);

  // Abundant Snowballs along Starlight Lane
  for (let i = 0; i < 24; i++) {
    const sx = (rng() - 0.5) * 76;
    const sz = (rng() - 0.5) * 14;
    if (Math.abs(sx + 34) < 5 && Math.abs(sz) < 5) continue;
    spawnSnowballPickup(sx, 1.0, sz, rng, rng() < 0.35 ? 5 : 1);
  }

  // Spawn enemies well away from player spawn (-34, 0)
  const enemySpots = [
    [6, 0], [18, -2], [28, 2], [12, 4], [24, -4], [36, 0], [-4, -3], [14, -12], [20, 12], [-10, -12],
  ];
  for (let r = 0; r < stageCfg.robots; r++) {
    const [rx, rz] = enemySpots[r % enemySpots.length];
    enemies.push(createRobotEnemy(rx, rz, rng));
  }
  for (let s = 0; s < stageCfg.snowmen; s++) {
    const [sx, sz] = enemySpots[(stageCfg.robots + s) % enemySpots.length];
    enemies.push(createSnowmanEnemy(sx, sz, rng));
  }

  scene.add(villageGroup);
  buildingsEl.textContent = 'Modern Holiday Neighborhood';
  renderer.shadowMap.needsUpdate = true;
  playerPos.set(-34, 1.65, 0);
  yaw = -Math.PI / 2;
  pitch = 0.03;
}

// ---------- Stages 21 & 22: Christmas Tree Farm ----------
const FARM_HALF_X = 46;
const FARM_HALF_Z = 38;

// One low-poly farm tree (trunk plus drooping tiers) with its colors baked into the vertices.
// `snow` lightens the outer edge of each tier.
function createFarmTreeGeometry(tiers, radius, height, snow) {
  const rng = createRNG(tiers * 971 + Math.round(radius * 100));
  const parts = [];
  const paint = (geo, colorAt) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    g.computeVertexNormals();
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) colorAt(pos.getX(i), pos.getY(i), pos.getZ(i)).toArray(col, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
  };
  const bark = new THREE.Color('#4d3524');
  paint(new THREE.CylinderGeometry(0.09, 0.12, height * 0.2, 6).translate(0, height * 0.1, 0), () => bark);

  const inner = new THREE.Color('#1d4a31');
  const outer = new THREE.Color(snow ? '#dfeaf4' : '#3f7d4d');
  const sides = 11;
  const bottom = height * 0.13;
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers;
    const r = radius * (1 - f * 0.82);
    const h = ((height - bottom) / tiers) * 1.75;
    const y = bottom + (height - bottom) * f;
    const cone = new THREE.ConeGeometry(r, h, sides, 1, true).translate(0, y + h / 2, 0);
    const pos = cone.attributes.position;
    // Every other branch tip droops, which breaks up the cone outline
    const wobble = Array.from({ length: sides }, (_, i) => (i % 2 ? 0.8 : 1.04) + rng() * 0.08);
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > y + h * 0.5) continue;
      const k = Math.round(((Math.atan2(pos.getX(i), pos.getZ(i)) + Math.PI * 2) / (Math.PI * 2)) * sides) % sides;
      pos.setX(i, pos.getX(i) * wobble[k]);
      pos.setZ(i, pos.getZ(i) * wobble[k]);
      pos.setY(i, y - (k % 2 ? 0 : h * 0.12));
    }
    const c = new THREE.Color();
    // Snow only settles near the branch tips, and only on every other branch
    paint(cone, (x, py, z) => {
      const k = Math.min(1, Math.hypot(x, z) / r);
      return c.copy(inner).lerp(outer, snow ? (k > 0.95 ? 0.75 : k * 0.12) : k);
    });
  }
  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  return merged;
}

let _tentTexCache = new Map();
function getTentTexture(color) {
  if (_tentTexCache.has(color)) return _tentTexCache.get(color);
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f6efe2';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 32, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.userData.shared = true;
  _tentTexCache.set(color, tex);
  return tex;
}

// three.js shares one shadow material between all objects, and a textured object in that mix can
// trigger a shader compile mid-game. Tents get their own, so it is always built while loading.
const _tentShadowMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
_tentShadowMat.userData.shared = true;

const TENT_EAVE = 3.0;
const TENT_RISE = 2.7;
// Height of a two-pole marquee roof, in tent-local coordinates
function tentRoofY(x, z, w, d) {
  const edge = Math.min(1, Math.min((w / 2 - Math.abs(x)) / (w / 4), (d / 2 - Math.abs(z)) / (d / 2)));
  const ridgeDip = Math.abs(x) < w / 4 ? 1 - 0.28 * Math.pow(1 - Math.abs(x) / (w / 4), 1.5) : 1;
  return TENT_EAVE + TENT_RISE * ridgeDip * Math.pow(Math.max(0, edge), 1.35);
}

// Canvas roof with a scalloped edge
function createTentRoofGeometry(w, d) {
  const nx = Math.round(w / 0.75);
  const nz = Math.round(d / 0.75);
  const pos = [];
  const uv = [];
  const idx = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = (i / nx - 0.5) * w;
    const z = (j / nz - 0.5) * d;
    pos.push(x, tentRoofY(x, z, w, d), z);
    uv.push(x / 1.5, z / 1.5);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i;
    idx.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
  }
  const edges = [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]];
  for (const [ax, az, bx, bz] of edges) {
    const len = ax === bx ? d : w;
    const n = Math.round(len / 0.375);
    const start = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = ((ax + (bx - ax) * t) * w) / 2;
      const z = ((az + (bz - az) * t) * d) / 2;
      const u = (t * len) / 1.5;
      pos.push(x, TENT_EAVE, z, x, TENT_EAVE - (i % 2 ? 0.46 : 0.26), z);
      uv.push(u, 0, u, 0.3);
      if (i < n) {
        const a = start + i * 2;
        idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildStage21TreeFarm(seed, rng, stageCfg) {
  isTreeFarmStage = true;
  stageGroundY = 0.08;
  const isNight = stageCfg.tod === 'night';

  const dirtMat = sharedMat({ color: isNight ? '#a59681' : '#b39c7c', roughness: 0.96 });
  const strawMat = sharedMat({ color: '#d9b65f', roughness: 0.95 });
  const baleBandMat = sharedMat({ color: '#a8792f', roughness: 0.9 });
  const woodMat = sharedMat({ color: '#8a5a33', roughness: 0.86 });
  const darkWoodMat = sharedMat({ color: '#54351f', roughness: 0.9 });
  const whiteMat = sharedMat({ color: '#f3efe6', roughness: 0.7 });
  const redMat = sharedMat({ color: '#b3261e', roughness: 0.55 });
  const goldMat = sharedMat({ color: '#d8a72e', roughness: 0.35, metalness: 0.6 });
  const metalMat = sharedMat({ color: '#3b434d', roughness: 0.4, metalness: 0.65 });
  const blackMat = sharedMat({ color: '#16181c', roughness: 0.75 });
  const glowMat = sharedMat({ color: '#fff1c4', emissive: '#ffcf66', emissiveIntensity: 1.8 });
  const canvasMats = {};
  const tentMat = (color) => {
    if (!canvasMats[color]) {
      const map = getTentTexture(color);
      // A little self-illumination, as if the lights inside shine through the canvas
      canvasMats[color] = new THREE.MeshStandardMaterial({
        map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: isNight ? 0.1 : 0.14, roughness: 0.85, side: THREE.DoubleSide,
      });
    }
    return canvasMats[color];
  };
  const add = (...m) => villageGroup.add(...m);
  const solid = (x, z, hx, hz) => pushCustomCollider(x - hx, x + hx, z - hz, z + hz);

  // ---- Lanes ----
  add(makeBox(8.4, 0.05, 72, dirtMat, 0, 0.03, 0, false, true));
  add(makeBox(88, 0.05, 15.6, dirtMat, 0, 0.026, 1.2, false, true));

  // ---- Overhead string lights ----
  const wirePts = [];
  const bulbs = [];
  const BULB_COLORS = ['#ffd27a', '#ffd27a', '#ff6b5e', '#ffd27a', '#6fe39a', '#ffd27a', '#6fb7ff'];
  const string = (ax, ay, az, bx, by, bz, sag = 0.7, spacing = 0.85) => {
    const n = Math.max(4, Math.round(Math.hypot(bx - ax, bz - az) / spacing));
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = [ax + (bx - ax) * t, ay + (by - ay) * t - Math.sin(Math.PI * t) * sag, az + (bz - az) * t];
      if (prev) wirePts.push(...prev, ...p);
      if (i > 0 && i < n) bulbs.push(p);
      prev = p;
    }
  };
  const POLE_H = 5.2;
  const pole = (x, z) => {
    addCylinder(villageGroup, 0.07, 0.1, POLE_H, 7, darkWoodMat, x, POLE_H / 2, z);
    solid(x, z, 0.14, 0.14);
  };
  // Zigzag along the north-south aisle
  const aisleZ = [];
  for (let z = -34; z <= 34; z += 6.8) aisleZ.push(z);
  aisleZ.forEach((z, i) => {
    for (const s of [-1, 1]) {
      pole(s * 4.6, z);
      if (i > 0) string(s * 4.6, POLE_H, aisleZ[i - 1], s * 4.6, POLE_H, z, 0.55);
    }
    string(-4.6, POLE_H, z, 4.6, POLE_H, z, 0.8);
    if (i > 0) string(i % 2 ? -4.6 : 4.6, POLE_H, aisleZ[i - 1], i % 2 ? 4.6 : -4.6, POLE_H, z, 0.8);
    if (i % 2 === 0) registerLightFixture(0, 4.3, z, '#ffd9a0', 17, 19);
  });
  // ...and across the wide east-west lane
  for (const s of [-1, 1]) {
    const xs = [12.5, 20.5, 28.5, 36.5];
    xs.forEach((x, i) => {
      pole(s * x, -6.0);
      pole(s * x, 8.4);
      string(s * x, POLE_H, -6.0, s * x, POLE_H, 8.4, 1.0);
      const from = i === 0 ? 4.6 : xs[i - 1];
      string(s * from, POLE_H, i === 0 ? -6.8 : -6.0, s * x, POLE_H, 8.4, 1.0);
      string(s * from, POLE_H, i === 0 ? 6.8 : 8.4, s * x, POLE_H, -6.0, 1.0);
      if (i % 2 === 0) registerLightFixture(s * x, 4.1, 1.2, '#ffd9a0', 17, 19);
    });
  }
  // ...and out over the tree rows
  for (const z of [-34, -20.4, 13.6, 27.2]) {
    for (const s of [-1, 1]) {
      pole(s * 14.9, z);
      string(s * 4.6, POLE_H, z, s * 14.9, POLE_H, z, 0.8);
    }
  }
  for (const s of [-1, 1]) for (const [z0, z1] of [[-34, -20.4], [13.6, 27.2]]) string(s * 14.9, POLE_H, z0, s * 14.9, POLE_H, z1, 0.9);

  // ---- Tents ----
  const tents = [
    { name: 'Farm • Fresh-Cut Tree Tent', sign: 'Fresh-Cut Trees', x: -25.5, z: -15, w: 20, d: 13, color: '#b3261e', front: 1, kind: 'trees' },
    { name: 'Farm • Cocoa & Cider Tent', sign: 'Cocoa & Cider', x: 25.5, z: -15, w: 20, d: 13, color: '#1f6b43', front: 1, kind: 'cocoa' },
    { name: 'Farm • Wreath Market Tent', sign: 'Wreath Market', x: -25.5, z: 17.5, w: 20, d: 13, color: '#1f6b43', front: -1, kind: 'wreaths' },
    { name: 'Farm • Santa’s Tent', sign: 'Visit Santa', x: 25.5, z: 17.5, w: 20, d: 13, color: '#b3261e', front: -1, kind: 'santa' },
  ];
  const cutTrees = []; // [x, y, z, scale, tiltX, tiltZ, yaw]
  const giftColors = ['#c0392b', '#2e7d4f', '#2f6fb3', '#d8a72e', '#8e44ad'];
  const table = (x, z, w, d, h = 0.86) => {
    add(makeBox(w, 0.08, d, woodMat, x, h, z, true));
    for (const a of [-1, 1]) for (const b of [-1, 1]) add(makeBox(0.09, h, 0.09, darkWoodMat, x + a * (w / 2 - 0.12), h / 2, z + b * (d / 2 - 0.12)));
    solid(x, z, w / 2, d / 2);
  };
  const bale = (x, z, y = 0, rotated = false) => {
    const [w, d] = rotated ? [0.75, 1.3] : [1.3, 0.75];
    add(makeBox(w, 0.68, d, strawMat, x, y + 0.36, z, true));
    for (const o of [-0.3, 0.3]) {
      add(rotated ? makeBox(d * 0 + 0.77, 0.7, 0.05, baleBandMat, x, y + 0.36, z + o) : makeBox(0.05, 0.7, 0.77, baleBandMat, x + o, y + 0.36, z));
    }
    if (y === 0) solid(x, z, w / 2, d / 2);
  };
  const candyCane = (x, z, h = 2.2) => {
    const n = 8;
    for (let i = 0; i < n; i++) addCylinder(villageGroup, 0.09, 0.09, h / n, 8, i % 2 ? redMat : whiteMat, x, (h / n) * (i + 0.5), z);
    for (let i = 0; i < 6; i++) {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.09, 6, 4, Math.PI / 6), i % 2 ? whiteMat : redMat);
      arc.position.set(x + 0.32, h, z);
      arc.rotation.z = (i * Math.PI) / 6;
      add(arc);
    }
    solid(x, z, 0.12, 0.12);
  };

  for (const t of tents) {
    const { x, z, w, d, front } = t;
    const roof = new THREE.Mesh(createTentRoofGeometry(w, d), tentMat(t.color));
    roof.position.set(x, 0, z);
    roof.customDepthMaterial = _tentShadowMat;
    roof.castShadow = true;
    roof.receiveShadow = true;
    add(roof);
    add(makeBox(w - 0.4, 0.06, d - 0.4, sharedMat({ color: '#b98f5a', roughness: 0.97 }), x, 0.04, z, false, true));

    // Poles: two tall ones at the peaks, shorter ones around the edge
    for (const s of [-1, 1]) {
      const px = x + (s * w) / 4;
      const top = TENT_EAVE + TENT_RISE;
      addCylinder(villageGroup, 0.1, 0.1, top + 0.5, 8, whiteMat, px, (top + 0.5) / 2, z);
      const flag = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), goldMat);
      flag.position.set(px, top + 0.55, z);
      add(flag);
      solid(px, z, 0.14, 0.14);
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), glowMat);
      lantern.position.set(px, 3.5, z + 0.35);
      add(lantern);
      registerLightFixture(px, 3.35, z + 0.4, '#ffd9a0', 17, 16);
    }
    const edgePoles = [];
    for (const px of [-w / 2, -w / 6, w / 6, w / 2]) edgePoles.push([px, -d / 2], [px, d / 2]);
    edgePoles.push([-w / 2, 0], [w / 2, 0]);
    for (const [ex, ez] of edgePoles) {
      const px = x + ex * 0.985;
      const pz = z + ez * 0.985;
      addCylinder(villageGroup, 0.06, 0.06, TENT_EAVE, 7, whiteMat, px, TENT_EAVE / 2, pz);
      solid(px, pz, 0.1, 0.1);
    }
    // Lights around the eaves and from each peak to the corners, just under the canvas
    const hw = w / 2 - 0.25;
    const hd = d / 2 - 0.25;
    const y = TENT_EAVE - 0.05;
    string(x - hw, y, z - hd, x + hw, y, z - hd, 0.12, 0.7);
    string(x - hw, y, z + hd, x + hw, y, z + hd, 0.12, 0.7);
    string(x - hw, y, z - hd, x - hw, y, z + hd, 0.12, 0.7);
    string(x + hw, y, z - hd, x + hw, y, z + hd, 0.12, 0.7);
    for (const s of [-1, 1]) for (const b of [-1, 1]) string(x + (s * w) / 4, 4.5, z, x + s * hw, y, z + b * hd, 0.5, 0.7);

    const board = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 1.15, 0.1),
      new THREE.MeshBasicMaterial({ map: createSignTexture(t.sign, t.color, '#fff6dc', '#f3e3b0') })
    );
    board.position.set(x, TENT_EAVE + 0.35, z + front * (d / 2 + 0.1));
    add(board);

    // Everything below is placed relative to the open front: f(0) is the front edge, f(1) the back
    const f = (k) => z + front * (d / 2) * (1 - 2 * k);
    if (t.kind === 'trees') {
      for (const s of [-1, 1]) {
        for (let i = 0; i < 3; i++) for (const k of [0.3, 0.72]) {
          const px = x + s * (2.6 + i * 2.6);
          const pz = f(k);
          cutTrees.push([px, 0.12, pz, 0.72 + rng() * 0.18, 0, 0, rng() * 6]);
          add(makeBox(0.8, 0.09, 0.12, darkWoodMat, px, 0.13, pz), makeBox(0.12, 0.09, 0.8, darkWoodMat, px, 0.13, pz));
          solid(px, pz, 0.5, 0.5);
        }
      }
      // Netted trees stacked on a rack at the back
      for (let i = 0; i < 5; i++) {
        const roll = addCylinder(villageGroup, 0.1, 0.3, 2.6, 8, sharedMat({ color: '#2c5b3c', roughness: 0.95, flatShading: true }), x, 0.42 + (i > 2 ? 0.5 : 0), f(0.93) + (i % 3) * 0.55 * front - (i > 2 ? -0.28 : 0) * front);
        roll.rotation.z = Math.PI / 2;
      }
      solid(x, f(0.93) + 0.55 * front, 1.35, 0.9);
      // Netting funnel on legs
      const funnel = addCylinder(villageGroup, 0.62, 0.34, 1.1, 14, redMat, x - 0.1, 1.15, f(0.5));
      funnel.rotation.z = Math.PI / 2;
      for (const a of [-0.35, 0.35]) add(makeBox(0.08, 1.0, 0.7, metalMat, x - 0.1 + a, 0.5, f(0.5)));
      solid(x - 0.1, f(0.5), 0.65, 0.65);
    } else if (t.kind === 'cocoa') {
      const cz = f(0.82);
      add(makeBox(8.0, 1.0, 0.9, woodMat, x, 0.55, cz, true), makeBox(8.3, 0.09, 1.1, darkWoodMat, x, 1.1, cz));
      solid(x, cz, 4.15, 0.55);
      for (const o of [-2.8, -1.7, 1.7, 2.8]) {
        addCylinder(villageGroup, 0.3, 0.34, 0.62, 14, metalMat, x + o, 1.46, cz);
        addCylinder(villageGroup, 0.1, 0.31, 0.16, 14, goldMat, x + o, 1.85, cz);
      }
      for (let i = 0; i < 9; i++) addCylinder(villageGroup, 0.07, 0.055, 0.15, 8, i % 2 ? redMat : whiteMat, x - 0.8 + i * 0.2, 1.22, cz + front * 0.25);
      const menu = new THREE.Mesh(
        new THREE.BoxGeometry(4.6, 1.15, 0.08),
        new THREE.MeshBasicMaterial({ map: createSignTexture('Cocoa & Cookies', '#22282c', '#fef3c7', '#8a5a33') })
      );
      menu.position.set(x, 2.35, f(0.95));
      add(menu);
      for (const o of [-2.1, 2.1]) {
        add(makeBox(0.09, 2.4, 0.09, darkWoodMat, x + o, 1.2, f(0.965)));
        solid(x + o, f(0.965), 0.08, 0.08);
      }
      for (const o of [-6.6, 0, 6.6]) {
        const tz = f(0.32);
        table(x + o, tz, 2.4, 0.95, 0.8);
        for (const b of [-1, 1]) {
          add(makeBox(2.4, 0.07, 0.34, woodMat, x + o, 0.48, tz + b * 0.95, true));
          for (const a of [-0.9, 0.9]) add(makeBox(0.08, 0.46, 0.3, darkWoodMat, x + o + a, 0.24, tz + b * 0.95));
          solid(x + o, tz + b * 0.95, 1.2, 0.18);
        }
      }
    } else if (t.kind === 'wreaths') {
      for (const o of [-6.4, 0, 6.4]) {
        const pz = f(0.55);
        const px = x + o;
        add(makeBox(3.2, 2.1, 0.1, woodMat, px, 1.35, pz, true));
        for (const a of [-1.5, 1.5]) add(makeBox(0.12, 2.5, 0.16, darkWoodMat, px + a, 1.25, pz));
        for (const a of [-1.0, 0, 1.0]) for (const yy of [0.9, 1.85]) {
          addWreath(villageGroup, px + a, yy, pz + 0.12, 0);
          addWreath(villageGroup, px + a, yy, pz - 0.12, Math.PI);
        }
        solid(px, pz, 1.6, 0.18);
      }
      for (const o of [-4.0, 4.0]) {
        const tz = f(0.18);
        table(x + o, tz, 3.4, 1.0);
        for (let i = 0; i < 6; i++) {
          const px = x + o - 1.35 + i * 0.54;
          addCylinder(villageGroup, 0.13, 0.1, 0.2, 8, goldMat, px, 1.0, tz);
          const bloom = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 0), i % 3 === 1 ? whiteMat : redMat);
          bloom.position.set(px, 1.24, tz);
          add(bloom);
        }
      }
      table(x, f(0.87), 7.0, 1.0);
      for (let i = 0; i < 9; i++) {
        const gs = 0.34 + rng() * 0.28;
        const gx = x - 3.0 + i * 0.75;
        add(makeBox(gs, gs, gs, sharedMat({ color: giftColors[i % 5], roughness: 0.45 }), gx, 0.9 + gs / 2, f(0.87), true));
        add(makeBox(gs + 0.02, gs + 0.02, 0.07, whiteMat, gx, 0.9 + gs / 2, f(0.87)));
      }
    } else {
      // Santa's chair on a carpeted platform with a tree on either side
      const pz = f(0.78);
      const back = -front;
      add(makeBox(7.0, 0.1, 3.0, darkWoodMat, x, 0.1, pz, false, true));
      add(makeBox(2.0, 0.03, 7.6, redMat, x, 0.09, f(0.33), false, true));
      add(makeBox(1.5, 0.55, 1.0, redMat, x, 0.5, pz, true), makeBox(1.6, 1.9, 0.22, redMat, x, 1.35, pz + back * 0.5, true));
      add(makeBox(1.76, 0.12, 0.28, goldMat, x, 2.34, pz + back * 0.5), makeBox(1.9, 2.1, 0.12, goldMat, x, 1.25, pz + back * 0.6));
      for (const a of [-1, 1]) {
        add(makeBox(0.2, 0.9, 1.0, goldMat, x + a * 0.85, 0.6, pz, true));
        cutTrees.push([x + a * 2.6, 0.14, pz, 0.85, 0, 0, a]);
        solid(x + a * 2.6, pz, 0.55, 0.55);
        candyCane(x + a * 3.6 - 0.16, f(0.5));
        for (let i = 0; i < 3; i++) {
          const gs = 0.4 + i * 0.1;
          add(makeBox(gs, gs, gs, sharedMat({ color: giftColors[(i + a + 1) % 5], roughness: 0.45 }), x + a * (1.45 + i * 0.12), 0.15 + gs / 2, pz + front * (0.5 + i * 0.32), true));
        }
        solid(x + a * 1.55, pz + front * 0.8, 0.35, 0.65);
        for (const k of [0.25, 0.45]) for (const o of [5.6, 7.2]) bale(x + a * o, f(k));
      }
      solid(x, pz + back * 0.05, 0.98, 0.65);
    }
    customRegions.push({ name: t.name, x1: x - w / 2, z1: z - d / 2, x2: x + w / 2, z2: z + d / 2, color: t.color });
  }

  // ---- Rows of trees ----
  const rowSpots = [];
  const row = (xs, z0, z1, step) => {
    for (const x of xs) for (let z = z0; z <= z1; z += step) rowSpots.push([x, z]);
  };
  const sideXs = [6.9, 10.0, 13.1];
  for (const s of [-1, 1]) {
    row(sideXs.map((x) => x * s), -35, -9.4, 3.1);
    row(sideXs.map((x) => x * s), 11.4, 35, 3.1);
    row([39.6, 42.8].map((x) => x * s), -35, -7.6, 3.1);
    row([39.6, 42.8].map((x) => x * s), 9.8, 35, 3.1);
    for (const z of [-35, -31.9, -28.8, -25.7]) for (let x = 17.8; x < 37.5; x += 3.1) rowSpots.push([s * x, z]);
    for (const z of [28.2, 31.3, 34.4]) for (let x = 17.8; x < 37.5; x += 3.1) rowSpots.push([s * x, z]);
  }
  const poleSpots = customColliders.slice();
  const farmTrees = [];
  for (const [bx, bz] of rowSpots) {
    const x = bx + (rng() - 0.5) * 0.35;
    const z = bz + (rng() - 0.5) * 0.35;
    if (poleSpots.some((c) => x > c.minX - 0.9 && x < c.maxX + 0.9 && z > c.minZ - 0.9 && z < c.maxZ + 0.9)) continue;
    if (rng() < 0.07) {
      // Already cut: only the stump is left
      addCylinder(villageGroup, 0.15, 0.19, 0.28, 8, woodMat, x, 0.14, z);
      continue;
    }
    const scale = 0.72 + rng() * 0.5;
    farmTrees.push([x, 0, z, scale, 0, 0, rng() * 6]);
    solid(x, z, 0.62 * scale, 0.62 * scale);
  }

  const treeMat = sharedMat({ color: '#ffffff', vertexColors: true, roughness: 0.92, side: THREE.DoubleSide });
  const kinds = [createFarmTreeGeometry(6, 1.05, 3.0, isNight), createFarmTreeGeometry(7, 0.85, 3.3, isNight), createFarmTreeGeometry(5, 1.15, 2.6, isNight), createFarmTreeGeometry(6, 1.05, 3.0, false)];
  const batches = new Map();
  [...farmTrees, ...cutTrees].forEach((t, i) => {
    // Trees already cut and brought under the tents have no snow on them
    const kind = i >= farmTrees.length ? 3 : Math.floor(rng() * 3);
    // Batches are split by area so rows out of view are skipped
    const key = `${kind}|${t[0] < -15 ? 0 : t[0] < 15 ? 1 : 2}|${t[2] < 0 ? 0 : 1}`;
    if (!batches.has(key)) batches.set(key, { kind, list: [] });
    batches.get(key).list.push(t);
  });
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const usedKinds = new Set();
  for (const { kind, list } of batches.values()) {
    const mesh = new THREE.InstancedMesh(usedKinds.has(kind) ? kinds[kind].clone() : kinds[kind], treeMat, list.length);
    usedKinds.add(kind);
    list.forEach(([x, y, z, sc, rx, rz, yawA], i) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(rx, yawA, rz);
      dummy.scale.set(sc, sc * (0.94 + rng() * 0.14), sc);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, tint.setHSL(0.28 + rng() * 0.12, 0.18, 0.82 + rng() * 0.14));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    add(mesh);
  }

  // ---- The farm's showpiece tree in the middle ----
  addCylinder(villageGroup, 2.5, 2.7, 0.22, 10, darkWoodMat, 0, 0.12, 0);
  queueTree(villageGroup, 0, 0.23, 0, createRNG(Math.floor(rng() * 1e9)), 'low', 2.4, 110);
  solid(0, 0, 1.95, 1.95);
  for (const [bx, bz] of [[-3.1, 2.6], [3.1, 2.6], [-3.1, -2.6], [3.1, -2.6]]) bale(bx, bz);

  // ---- Entrance arch, just ahead of the starting point ----
  for (const s of [-1, 1]) {
    add(makeBox(0.4, 4.4, 0.4, darkWoodMat, s * 3.4, 2.2, 26.0, true));
    solid(s * 3.4, 26.0, 0.2, 0.2);
    addWreath(villageGroup, s * 3.4, 2.4, 26.25, 0);
  }
  add(makeBox(7.6, 0.35, 0.45, darkWoodMat, 0, 4.45, 26.0, true));
  const archSign = new THREE.Mesh(
    new THREE.BoxGeometry(5.8, 1.3, 0.14),
    new THREE.MeshBasicMaterial({ map: createSignTexture('Evergreen Tree Farm', '#14432a', '#fff6dc', '#d4af37') })
  );
  archSign.position.set(0, 3.6, 26.0);
  add(archSign);

  // ---- Red pickup with a tree in the bed ----
  const truck = (x, z) => {
    const glass = sharedMat({ color: '#9fc4d8', roughness: 0.15, metalness: 0.3 });
    add(makeBox(4.6, 0.5, 1.8, redMat, x, 0.82, z, true), makeBox(1.25, 0.42, 1.7, redMat, x - 1.65, 1.25, z, true));
    add(makeBox(1.35, 1.0, 1.66, redMat, x - 0.4, 1.55, z, true), makeBox(1.37, 0.5, 1.4, glass, x - 0.4, 1.72, z), makeBox(1.0, 0.5, 1.68, glass, x - 0.4, 1.72, z));
    for (const b of [-0.86, 0.86]) add(makeBox(2.0, 0.42, 0.1, redMat, x + 1.3, 1.25, z + b, true));
    add(makeBox(0.1, 0.42, 1.8, redMat, x + 2.26, 1.25, z), makeBox(0.12, 0.2, 1.9, whiteMat, x - 2.36, 0.68, z));
    for (const a of [-1.45, 1.45]) for (const b of [-0.88, 0.88]) {
      const wheel = addCylinder(villageGroup, 0.42, 0.42, 0.26, 14, blackMat, x + a, 0.42, z + b);
      wheel.rotation.x = Math.PI / 2;
      const hub = addCylinder(villageGroup, 0.2, 0.2, 0.28, 10, whiteMat, x + a, 0.42, z + b);
      hub.rotation.x = Math.PI / 2;
    }
    for (const b of [-0.6, 0.6]) {
      const lampMesh = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), glowMat);
      lampMesh.position.set(x - 2.3, 1.2, z + b);
      add(lampMesh);
    }
    const load = new THREE.Mesh(kinds[3].clone(), treeMat);
    load.scale.setScalar(0.72);
    load.rotation.z = -Math.PI / 2 + 0.12;
    load.position.set(x + 0.55, 1.55, z);
    load.castShadow = true;
    add(load);
    solid(x, z, 2.4, 0.98);
  };
  truck(-14.6, 2.2);

  // ---- Red barn at the east end of the lane ----
  const barnX = 41.2;
  add(makeBox(7.0, 4.2, 9.0, redMat, barnX, 2.1, 1.2, true));
  const gable = new THREE.Shape([new THREE.Vector2(-5.0, 0), new THREE.Vector2(5.0, 0), new THREE.Vector2(0, 3.0)]);
  const barnRoof = new THREE.Mesh(new THREE.ExtrudeGeometry(gable, { depth: 7.8, bevelEnabled: false }), sharedMat({ color: '#4a4f57', roughness: 0.85 }));
  barnRoof.rotation.y = -Math.PI / 2;
  barnRoof.position.set(barnX + 3.9, 4.2, 1.2);
  barnRoof.castShadow = true;
  add(barnRoof);
  const barnFront = barnX - 3.56;
  add(makeBox(0.08, 3.0, 3.6, darkWoodMat, barnFront, 1.55, 1.2));
  for (const [yy, zz, h, dd] of [[3.1, 1.2, 0.18, 3.9], [0.12, 1.2, 0.18, 3.9], [1.6, -0.7, 3.1, 0.18], [1.6, 3.1, 3.1, 0.18], [1.6, 1.2, 3.0, 0.14]]) {
    add(makeBox(0.14, h, dd, whiteMat, barnFront - 0.05, yy, zz));
  }
  for (const [dz, r] of [[0.26, 0.55], [2.14, -0.55]]) {
    const brace = makeBox(0.1, 3.3, 0.14, whiteMat, barnFront - 0.05, 1.6, dz);
    brace.rotation.x = r;
    add(brace);
  }
  addWreath(villageGroup, barnFront - 0.2, 3.8, 1.2, -Math.PI / 2);
  solid(barnX, 1.2, 3.6, 4.6);
  registerLightFixture(barnFront - 1.0, 3.6, 1.2, '#ffd9a0', 14, 14);

  // Stacked bales and a price board along the lane
  for (const [bx, bz] of [[-39, -3.2], [-37.6, -3.2], [-39, 5.2], [17.5, 6.6], [18.9, 6.6], [-20.5, -4.4]]) bale(bx, bz);
  bale(-38.3, -3.2, 0.68);
  bale(18.2, 6.6, 0.68);
  const price = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.7, 0.08),
    new THREE.MeshBasicMaterial({ map: createSignTexture('Cut Your Own!', '#22282c', '#fef3c7', '#8a5a33') })
  );
  price.position.set(7.6, 1.6, 8.6);
  add(price, makeBox(0.1, 1.9, 0.1, darkWoodMat, 6.6, 0.95, 8.52), makeBox(0.1, 1.9, 0.1, darkWoodMat, 8.6, 0.95, 8.52));
  solid(7.6, 8.55, 1.3, 0.12);

  // ---- Split-rail fence around the farm ----
  const fence = (x1, z1, x2, z2) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const alongX = Math.abs(x2 - x1) > 0.1;
    const mx = (x1 + x2) / 2;
    const mz = (z1 + z2) / 2;
    for (const y of [0.45, 0.95]) add(alongX ? makeBox(len, 0.12, 0.08, woodMat, mx, y, mz, true) : makeBox(0.08, 0.12, len, woodMat, mx, y, mz, true));
    const n = Math.round(len / 3);
    for (let i = 0; i <= n; i++) add(makeBox(0.16, 1.25, 0.16, darkWoodMat, x1 + ((x2 - x1) * i) / n, 0.62, z1 + ((z2 - z1) * i) / n, true));
    solid(mx, mz, alongX ? len / 2 : 0.12, alongX ? 0.12 : len / 2);
  };
  fence(-FARM_HALF_X, -FARM_HALF_Z, FARM_HALF_X, -FARM_HALF_Z);
  fence(-FARM_HALF_X, FARM_HALF_Z, FARM_HALF_X, FARM_HALF_Z);
  fence(-FARM_HALF_X, -FARM_HALF_Z, -FARM_HALF_X, FARM_HALF_Z);
  fence(FARM_HALF_X, -FARM_HALF_Z, FARM_HALF_X, FARM_HALF_Z);

  // ---- Bulbs and wires, drawn as a handful of batches that twinkle out of step ----
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
  add(new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: '#15181c' })));
  const bulbMats = [];
  for (let g = 0; g < 3; g++) {
    const list = bulbs.map((p, i) => [p, i]).filter(([, i]) => i % 3 === g);
    const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
    const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.075, 1), mat, list.length);
    list.forEach(([p, i], k) => {
      dummy.position.set(p[0], p[1] - 0.09, p[2]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1.25, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
      mesh.setColorAt(k, tint.set(BULB_COLORS[i % BULB_COLORS.length]));
    });
    add(mesh);
    bulbMats.push(mat);
  }
  treeFarmUpdater = {
    update(elapsed) {
      bulbMats.forEach((m, i) => m.color.setScalar(1.35 + Math.sin(elapsed * 1.7 + i * 2.1) * 0.3));
    },
  };

  // ---- Orbs, snowballs and enemies ----
  const orbSpots = [
    ...tents.flatMap((t) => [[t.x - 1.2, t.z + t.front * 1.2], [t.x + (t.w / 2 - 1.2), t.z - t.front * 1.6]]),
    [-8.4, -33.4], [8.4, -27.2], [-11.5, -17.9], [11.5, 19.0], [-8.4, 25.2], [8.4, 33.0],
    [-41.2, -21.0], [41.2, -30.3], [-41.2, 26.8], [41.2, 20.4], [-27.0, -30.4], [27.0, 29.8],
  ];
  for (const [ox, oz] of orbSpots.slice(0, stageCfg.orbCount)) orbs.push(createFloatingCosmicOrb(ox, 1.35, oz, rng));
  if (orbCountEl) orbCountEl.textContent = '0';
  if (orbTotalEl) orbTotalEl.textContent = String(orbs.length);

  const isClear = (x, z, r) => !customColliders.some((c) => x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r);
  for (let i = 0; i < 26; i++) {
    const alongLane = i % 2 === 0;
    const x = alongLane ? (rng() - 0.5) * 70 : (rng() - 0.5) * 6;
    const z = alongLane ? 1.2 + (rng() - 0.5) * 12 : (rng() - 0.5) * 66;
    if (isClear(x, z, 0.6)) spawnSnowballPickup(x, 1.0, z, rng, rng() < 0.35 ? 5 : 1);
  }
  const enemySpots = [
    [-10, -3], [10, -3], [-26, 3], [26, 3], [0, -12], [0, -22], [-33, 0], [33, 3],
    [0, -31], [-20, 6], [22, -3], [2, 12], [-30, -4], [12, 5], [30, 6], [-2, -27],
  ];
  for (let i = 0; i < stageCfg.robots + stageCfg.snowmen; i++) {
    const [ex, ez] = enemySpots[i % enemySpots.length];
    enemies.push(i < stageCfg.robots ? createRobotEnemy(ex, ez, rng) : createSnowmanEnemy(ex, ez, rng));
  }

  scene.add(villageGroup);
  buildingsEl.textContent = 'Christmas Tree Farm';
  renderer.shadowMap.needsUpdate = true;
  playerPos.set(0, 1.65, 33.5);
  yaw = 0;
  pitch = 0.03;
}

// Keep ALL enemies safely away from player spawn & enforce stage enemy progression + exact single floating snowballs!
function enforceEnemySpawnSafety() {
  const rng = createRNG(currentSeed + stageNum * 97);
  const baseStage = getBaseStage(stageNum);
  const bonusHp = getStageLoop(stageNum);

  // 1. Enforce exact Enemy Progression Schedule (using loop-aware baseStage):
  // Stages 1-2: standard robots only (Stage 2+ introduces raccoon thief via spawnStageGiftBoxes)
  // Stages 3-4: standard robots + raccoons
  // Stages 5-6: introduces evil snowmen
  // Stages 7-8: introduces shooting robots
  // Stages 9-10+: introduces shooting evil snowmen (always placed at far end of stage!)
  if (baseStage <= 4) {
    for (let i = enemies.length - 1; i >= 0; i--) {
      if (enemies[i].kind === 'snowman') {
        villageGroup.remove(enemies[i].group);
        enemies.splice(i, 1);
      }
    }
  }
  // Convert some robots to shooting robots on baseStages 7+
  if (baseStage >= 7) {
    const targetShooters = baseStage <= 8 ? 2 : 3;
    let added = 0;
    for (let i = enemies.length - 1; i >= 0 && added < targetShooters; i--) {
      if (enemies[i].kind === 'robot') {
        const { x, z } = enemies[i];
        villageGroup.remove(enemies[i].group);
        enemies.splice(i, 1);
        enemies.push(createShooterRobotEnemy(x, z, rng));
        added++;
      }
    }
  }
  // Convert some snowmen to catapult shooting snowmen on baseStages 9+ (and place them at far end!)
  if (baseStage >= 9) {
    const targetCatapults = 2;
    let added = 0;
    for (let i = enemies.length - 1; i >= 0 && added < targetCatapults; i--) {
      if (enemies[i].kind === 'snowman') {
        const { x, z } = enemies[i];
        villageGroup.remove(enemies[i].group);
        enemies.splice(i, 1);
        const ss = createShooterSnowmanEnemy(x, z, rng);
        enemies.push(ss);
        added++;
      }
    }
  }
  // Apply loop HP bonus: +1 HP on loop 2, +2 HP on loop 3!
  if (bonusHp > 0) {
    for (const e of enemies) {
      e.hp = (e.hp || 1) + bonusHp;
    }
  }

  // 2. Push enemies safely away from spawn (shooting snowmen placed extra far away so player sees them coming!)
  for (const e of enemies) {
    const minSafe =
      e.kind === 'shooterSnowman'
        ? 26.0
        : e.kind === 'snowman'
          ? 18.0
          : e.kind === 'robot' || e.kind === 'shooterRobot'
            ? 13.5
            : 10.0;
    const dx = e.x - playerPos.x;
    const dz = e.z - playerPos.z;
    const d = Math.hypot(dx, dz);
    if (d < minSafe) {
      const ang = d > 0.1 ? Math.atan2(dz, dx) : Math.random() * Math.PI * 2;
      const tryX = playerPos.x + Math.cos(ang) * (minSafe + 2.0);
      const tryZ = playerPos.z + Math.sin(ang) * (minSafe + 2.0);
      if (!isEnemyBlocked(tryX, tryZ)) {
        e.x = tryX;
        e.z = tryZ;
        e.group.position.x = e.x;
        e.group.position.z = e.z;
      } else {
        for (let step = 1; step <= 24; step++) {
          const testAng = ang + step * 0.52;
          const fx = playerPos.x + Math.cos(testAng) * (minSafe + 1.5);
          const fz = playerPos.z + Math.sin(testAng) * (minSafe + 1.5);
          if (!isEnemyBlocked(fx, fz)) {
            e.x = fx;
            e.z = fz;
            e.group.position.x = e.x;
            e.group.position.z = e.z;
            break;
          }
        }
      }
    }
  }

  // 3. Floating 5-snowball atom packs scattered across ALL stages (even loop 1),
  //    scaling up in Loops 1 & 2!
  const maxFloating5Packs = getStageLoop(stageNum) >= 2 ? 8 : getStageLoop(stageNum) >= 1 ? 5 : 3;
  let kept5Packs = 0;
  for (let i = snowballPickups.length - 1; i >= 0; i--) {
    const sp = snowballPickups[i];
    if (sp.powerup) continue;
    if (sp.value > 1) {
      if (kept5Packs < maxFloating5Packs) {
        kept5Packs++;
      } else {
        const { x, baseY, z } = sp;
        villageGroup.remove(sp.mesh);
        snowballPickups.splice(i, 1);
        spawnSnowballPickup(x, baseY, z, rng, 1);
      }
    }
  }
  // If a stage has fewer 5-packs than target, upgrade a few singles to 5-packs!
  for (let i = snowballPickups.length - 1; i >= 0 && kept5Packs < maxFloating5Packs; i--) {
    const sp = snowballPickups[i];
    if (!sp.powerup && sp.value === 1) {
      const { x, baseY, z } = sp;
      villageGroup.remove(sp.mesh);
      snowballPickups.splice(i, 1);
      spawnSnowballPickup(x, baseY, z, rng, 5);
      kept5Packs++;
    }
  }

  // 4. Guarantee NO Cosmic Orb is ever placed on/in a conveyor belt or unreachable location!
  enforceReachableOrbs();
}

function isInsideFactoryConveyor(wx, wz, margin = 1.15) {
  if (!isFactoryStage) return false;
  for (const cv of factoryConveyors) {
    const dx = cv.x2 - cv.x1;
    const dz = cv.z2 - cv.z1;
    const lenSq = Math.max(0.0001, dx * dx + dz * dz);
    const t = THREE.MathUtils.clamp(((wx - cv.x1) * dx + (wz - cv.z1) * dz) / lenSq, 0, 1);
    const px = cv.x1 + dx * t;
    const pz = cv.z1 + dz * t;
    if (Math.hypot(wx - px, wz - pz) < cv.width * 0.5 + margin) {
      return true;
    }
  }
  return false;
}

function isOrbSpotBlocked(wx, wz) {
  if (isInsideFactoryConveyor(wx, wz, 1.15)) return true;
  if (isWallBlockingRay(wx, wz)) return true;
  if (isBoardwalkStage) {
    let onWalkable = false;
    for (const w of boardwalkWalkables) {
      if (pointInsideWalkable(wx, wz, w, -0.35)) {
        onWalkable = true;
        break;
      }
    }
    if (!onWalkable) return true;
  }
  // Also reject spots directly inside an unopened building/wall collider margin
  const r = 0.55;
  if (
    isWallBlockingRay(wx + r, wz) ||
    isWallBlockingRay(wx - r, wz) ||
    isWallBlockingRay(wx, wz + r) ||
    isWallBlockingRay(wx, wz - r)
  ) {
    return true;
  }
  return false;
}

function enforceReachableOrbs() {
  for (const orb of orbs) {
    if (orb.collected) continue;
    if (!isOrbSpotBlocked(orb.worldX, orb.worldZ)) continue;
    let found = false;
    for (let rad = 1.0; rad <= 12.0 && !found; rad += 0.9) {
      const steps = 16;
      for (let s = 0; s < steps; s++) {
        const a = (s / steps) * Math.PI * 2;
        const tx = orb.worldX + Math.cos(a) * rad;
        const tz = orb.worldZ + Math.sin(a) * rad;
        if (!isOrbSpotBlocked(tx, tz)) {
          orb.worldX = tx;
          orb.worldZ = tz;
          orb.group.position.x = tx;
          orb.group.position.z = tz;
          found = true;
          break;
        }
      }
    }
  }
}

// ---------- Build Village Environment (Streets, Plaza, Lamp Posts, Trees) ----------
function buildVillage(seed) {
  beginStageLoad();
  resetAdaptiveResolution();
  disposeGroup(villageGroup);
  villageGroup = new THREE.Group();
  buildings = [];
  doors = [];
  treeUpdaters = [];
  fireplaceUpdaters = [];
  pendingTrees = [];
  bgUpdater = null;
  orbs = [];
  orbsFound = 0;
  enemies = [];
  snowballPickups = [];
  projectiles = [];
  enemyProjectiles = [];
  snowballTrails = [];
  explosions = [];
  activePortal = null;
  fountainUpdater = null;
  stageLightFixtures = [];
  villageRoomLights = [];
  villageRoomLightPool = [];
  giftBoxes = [];
  gemPickups = [];
  isBoardwalkStage = false;
  isFactoryStage = false;
  isCityStage = false;
  isForestHutsStage = false;
  isHotelStage = false;
  isTheaterStage = false;
  isModernStage = false;
  isMallStage = false;
  isAquariumStage = false;
  aquariumUpdater = null;
  isTreeFarmStage = false;
  treeFarmUpdater = null;
  spawnGraceTimer = 2.8;
  factoryColliders = [];
  factoryRooms = [];
  factoryConveyors = [];
  factoryUpdater = null;
  customColliders = [];
  customRegions = [];
  customStairs = [];
  customUpperFloorY = 0;
  customFloorZones = [];
  campfireUpdater = null;
  stageGroundY = 0.08;
  boardwalkWalkables = [];
  boardwalkObstacles = [];
  boardwalkGazebos = [];
  plazaCollisionRadius = stageNum === 2 ? 3.65 : 1.35;
  // Always start every stage with 5 snowballs!
  snowballAmmo = 5;
  updateAmmoUI();
  // Powerups only last until the stage is completed
  activePowerups.tripleShot = false;
  activePowerups.powerShot = false;
  activePowerups.rapidFire = false;
  activePowerups.scatterShot = false;
  activePowerups.speedBoost = false;
  updatePowerupsUI();
  nearbyDoor = null;

  const rng = createRNG(seed);
  seedEl.textContent = `Seed #${seed}`;
  if (stageLabelEl) stageLabelEl.textContent = formatStage(stageNum);

  // Apply Stage-specific or randomized Time of Day, Weather, and Background
  const stageCfg = getStageConfig(stageNum, rng);
  currentTod = stageCfg.tod;
  currentWeather = stageCfg.weather;
  applyAtmosphere(currentTod, currentWeather);

  applyPerimeterBackground(seed, stageCfg.bg);

  if (stageCfg.layout === 'boardwalk') {
    buildStage04Boardwalk(seed, rng, stageCfg);
    bakeCustomStage();
    spawnStageGiftBoxes('boardwalk', rng);
    enforceEnemySpawnSafety();
    return;
  }
  if (stageCfg.layout === 'factory') {
    buildStage06Factory(seed, rng, stageCfg);
    bakeCustomStage();
    spawnStageGiftBoxes('factory', rng);
    enforceEnemySpawnSafety();
    return;
  }
  if (stageCfg.layout === 'city') {
    buildStage08City(seed, rng, stageCfg);
    bakeCustomStage();
    spawnStageGiftBoxes('city', rng);
    enforceEnemySpawnSafety();
    return;
  }
  if (stageCfg.layout === 'forest-huts') {
    buildStage10ForestHuts(seed, rng, stageCfg);
    bakeCustomStage();
    spawnStageGiftBoxes('forest-huts', rng);
    enforceEnemySpawnSafety();
    return;
  }
  if (stageCfg.layout === 'hotel') {
    buildStage12Hotel(seed, rng, stageCfg);
    bakeCustomStage();
    spawnStageGiftBoxes('hotel', rng);
    enforceEnemySpawnSafety();
    return;
  }
  if (stageCfg.layout === 'theater') {
    buildStage15Theater(seed, rng, stageCfg);
    bakeCustomStage();
    spawnStageGiftBoxes('theater', rng);
    enforceEnemySpawnSafety();
    return;
  }
  if (stageCfg.layout === 'modern-neighborhood') {
    buildStage16ModernNeighborhood(seed, rng, stageCfg);
    bakeCustomStage();
    spawnStageGiftBoxes('modern-neighborhood', rng);
    enforceEnemySpawnSafety();
    return;
  }
  if (stageCfg.layout === 'mall') {
    buildStage18Galleria(seed, rng, stageCfg);
    bakeCustomStage();
    spawnStageGiftBoxes('mall', rng);
    enforceEnemySpawnSafety();
    return;
  }
  if (stageCfg.layout === 'tree-farm') {
    buildStage21TreeFarm(seed, rng, stageCfg);
    bakeCustomStage();
    spawnStageGiftBoxes('tree-farm', rng);
    enforceEnemySpawnSafety();
    return;
  }
  if (stageCfg.layout === 'aquarium') {
    buildStage20Aquarium(seed, rng, stageCfg);
    bakeCustomStage();
    spawnStageGiftBoxes('aquarium', rng);
    enforceEnemySpawnSafety();
    return;
  }

  // Streets & Sidewalks
  const roadMat = sharedMat({ color: '#273142', roughness: 0.88 });
  const sidewalkMat = sharedMat({ color: '#94a3b8', roughness: 0.85 });
  const stripeMat = new THREE.MeshBasicMaterial({ color: '#e2e8f0' });

  // Main Street (East-West)
  villageGroup.add(makeBox(110, 0.03, 9.0, roadMat, 0, 0.015, 0, false, true));
  villageGroup.add(makeBox(110, 0.07, 2.1, sidewalkMat, 0, 0.035, -5.55, false, true));
  villageGroup.add(makeBox(110, 0.07, 2.1, sidewalkMat, 0, 0.035, 5.55, false, true));

  // Evergreen Ave (North-South)
  villageGroup.add(makeBox(9.0, 0.032, 92, roadMat, 0, 0.016, 0, false, true));
  villageGroup.add(makeBox(2.1, 0.072, 92, sidewalkMat, -5.55, 0.036, 0, false, true));
  villageGroup.add(makeBox(2.1, 0.072, 92, sidewalkMat, 5.55, 0.036, 0, false, true));

  // Dashed lane lines
  for (let x = -48; x <= 48; x += 6) {
    if (Math.abs(x) < 7) continue;
    villageGroup.add(makeBox(2.6, 0.01, 0.16, stripeMat, x, 0.035, 0));
  }
  for (let z = -42; z <= 42; z += 6) {
    if (Math.abs(z) < 7) continue;
    villageGroup.add(makeBox(0.16, 0.01, 2.6, stripeMat, 0, 0.036, z));
  }

  // Central Town Square centerpiece: Stage 03 gets the grand animated water fountain!
  if (stageNum === 2) {
    fountainUpdater = createStage03Fountain();
    villageGroup.add(fountainUpdater.group);
  } else {
    const plaza = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.4, 0.14, 24),
      sharedMat({ color: '#cbd5e1', roughness: 0.8 })
    );
    plaza.position.set(0, 0.07, 0);
    villageGroup.add(plaza);

    queueTree(villageGroup, 0, 0.14, 0, createRNG(Math.floor(rng() * 1e9)), 'low', 1.95, 70);
  }

  // Shuffle house styles per seed for fresh neighborhoods every time
  const lots = [
    // North-West block
    { kind: 'shop', shopIdx: 0, x: -20, z: -15.5, rotY: 0 },
    { kind: 'house', x: -37, z: -16.0, rotY: 0 },
    { kind: 'house', x: -13.5, z: -30.5, rotY: Math.PI / 2 },
    // North-East block
    { kind: 'shop', shopIdx: 1, x: 20, z: -15.5, rotY: 0 },
    { kind: 'house', x: 37, z: -16.0, rotY: 0 },
    { kind: 'house', x: 13.5, z: -30.5, rotY: -Math.PI / 2 },
    // South-West block
    { kind: 'shop', shopIdx: 2, x: -20, z: 15.5, rotY: Math.PI },
    { kind: 'house', x: -37, z: 16.0, rotY: Math.PI },
    { kind: 'house', x: -13.5, z: 30.5, rotY: Math.PI / 2 },
    // South-East block
    { kind: 'shop', shopIdx: 3, x: 20, z: 15.5, rotY: Math.PI },
    { kind: 'house', x: 37, z: 16.0, rotY: Math.PI },
    { kind: 'house', x: 13.5, z: 30.5, rotY: -Math.PI / 2 },
  ];

  // Rotate which shop goes where slightly based on seed
  const shopOffset = Math.floor(rng() * SHOP_DEFS.length);
  let houseCounter = 0;
  for (const lot of lots) {
    if (lot.kind === 'shop') {
      const def = SHOP_DEFS[(lot.shopIdx + shopOffset) % SHOP_DEFS.length];
      buildShop(def, lot.x, lot.z, lot.rotY, rng);
    } else {
      const hDef = HOUSE_STYLES[Math.floor(rng() * HOUSE_STYLES.length)];
      buildHouse(hDef, lot.x, lot.z, lot.rotY, rng, houseCounter++);
    }
  }

  for (let i = 0; i < ROOM_LIGHT_POOL; i++) {
    const pl = new THREE.PointLight(ROOM_LIGHT.color, 0, ROOM_LIGHT.distance, ROOM_LIGHT.decay);
    villageRoomLightPool.push(pl);
    villageGroup.add(pl);
  }

  // Lamp Posts along Main Street & Evergreen Ave
  const lampPostPositions = [];
  for (let x = -42; x <= 42; x += 14) {
    if (Math.abs(x) < 6) continue;
    lampPostPositions.push([x, -5.8], [x, 5.8]);
  }
  for (let z = -36; z <= 36; z += 14) {
    if (Math.abs(z) < 6) continue;
    lampPostPositions.push([-5.8, z], [5.8, z]);
  }

  const poleGeo = new THREE.CylinderGeometry(0.06, 0.09, 3.6, 8);
  const poleMat = sharedMat({ color: '#111827', metalness: 0.7, roughness: 0.4 });
  const globeGeo = new THREE.SphereGeometry(0.24, 10, 8);
  const globeMat = sharedMat({ color: '#fff3c4', emissive: '#ffcf66', emissiveIntensity: 1.65, roughness: 0.2 });

  const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampPostPositions.length);
  const globes = new THREE.InstancedMesh(globeGeo, globeMat, lampPostPositions.length);
  const dummy = new THREE.Object3D();
  lampPostPositions.forEach(([lx, lz], i) => {
    dummy.position.set(lx, 1.8, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lx, 3.72, lz);
    dummy.updateMatrix();
    globes.setMatrixAt(i, dummy.matrix);
    registerLightFixture(lx, 3.62, lz, '#ffcf66', 11.5, 18);
  });
  poles.instanceMatrix.needsUpdate = true;
  globes.instanceMatrix.needsUpdate = true;
  villageGroup.add(poles, globes);

  // Outdoor Snowy Pine Trees (instanced for high performance)
  const treeCoords = [];
  for (let i = 0; i < 95; i++) {
    const tx = (rng() - 0.5) * 104;
    const tz = (rng() - 0.5) * 86;
    if (Math.abs(tz) < 8.5 || Math.abs(tx) < 8.5) continue;
    let blocked = false;
    for (const b of buildings) {
      if (Math.abs(tx - b.x) < b.halfW + 3.2 && Math.abs(tz - b.z) < b.halfD + 3.2) {
        blocked = true;
        break;
      }
    }
    if (!blocked) treeCoords.push([tx, tz, 0.8 + rng() * 0.65]);
  }

  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.2, 7);
  const cone1Geo = new THREE.ConeGeometry(1.5, 2.8, 7);
  const cone2Geo = new THREE.ConeGeometry(1.05, 2.2, 7);
  const trunkMat = sharedMat({ color: '#452c1e', roughness: 0.9 });
  const pineMat = sharedMat({ color: '#1b4332', roughness: 0.85 });
  const snowConeMat = sharedMat({ color: '#dce8f5', roughness: 0.88 });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);
  const c1 = new THREE.InstancedMesh(cone1Geo, pineMat, treeCoords.length);
  const c2 = new THREE.InstancedMesh(cone2Geo, snowConeMat, treeCoords.length);

  treeCoords.forEach(([tx, tz, sc], i) => {
    dummy.scale.setScalar(sc);
    dummy.position.set(tx, 0.6 * sc, tz);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, 2.2 * sc, tz);
    dummy.updateMatrix();
    c1.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, 3.6 * sc, tz);
    dummy.updateMatrix();
    c2.setMatrixAt(i, dummy.matrix);
  });
  trunks.instanceMatrix.needsUpdate = true;
  c1.instanceMatrix.needsUpdate = true;
  c2.instanceMatrix.needsUpdate = true;
  villageGroup.add(trunks, c1, c2);

  // Spawn 5 outdoor hidden cosmic orbs in random village locations
  for (let i = 0; i < 5; i++) {
    let ox = 0;
    let oz = 0;
    for (let attempt = 0; attempt < 25; attempt++) {
      ox = (rng() - 0.5) * 78;
      oz = (rng() - 0.5) * 68;
      if (Math.hypot(ox, oz) < 6) continue;
      let hit = false;
      for (const b of buildings) {
        if (Math.abs(ox - b.x) < b.halfW + 1.8 && Math.abs(oz - b.z) < b.halfD + 1.8) {
          hit = true;
          break;
        }
      }
      if (!hit) break;
    }
    orbs.push(createFloatingCosmicOrb(ox, 1.32, oz, rng));
  }

  // Keep exact stage orb count (e.g. 10 on Stage 01, 15 on Stage 02, 17 on later stages)
  if (orbs.length > stageCfg.orbCount) {
    for (let i = orbs.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = orbs[i];
      orbs[i] = orbs[j];
      orbs[j] = tmp;
    }
    const removed = orbs.splice(stageCfg.orbCount);
    for (const ro of removed) {
      villageGroup.remove(ro.group);
    }
  }

  if (orbCountEl) orbCountEl.textContent = '0';
  if (orbTotalEl) orbTotalEl.textContent = String(orbs.length);

  // Spawn abundant floating glowing snowball pickups (~30% are 5-snowball atom clusters!)
  for (let i = 0; i < 26; i++) {
    let sx = 0;
    let sz = 0;
    for (let attempt = 0; attempt < 25; attempt++) {
      sx = (rng() - 0.5) * 78;
      sz = (rng() - 0.5) * 68;
      if (Math.hypot(sx, sz) < 4.5) continue;
      let hit = false;
      for (const b of buildings) {
        if (Math.abs(sx - b.x) < b.halfW + 1.5 && Math.abs(sz - b.z) < b.halfD + 1.5) {
          hit = true;
          break;
        }
      }
      if (!hit) break;
    }
    const value = rng() < 0.30 ? 5 : 1;
    spawnSnowballPickup(sx, 1.05, sz, rng, value);
  }

  // Spawn enemies (explicit counts for Stage 01/02; scales up on Stages 03–20)
  const robotCount = stageCfg.robots;
  const snowmanCount = stageCfg.snowmen;
  const findOpenSpot = () => {
    for (let attempt = 0; attempt < 30; attempt++) {
      const ex = (rng() - 0.5) * 68;
      const ez = (rng() - 0.5) * 58;
      if (Math.hypot(ex - (-8.5), ez - 2.5) < 13) continue;
      if (Math.hypot(ex, ez) < 5) continue;
      if (!isEnemyBlocked(ex, ez)) return [ex, ez];
    }
    return [16, 2.0];
  };
  for (let r = 0; r < robotCount; r++) {
    const [rx, rz] = findOpenSpot();
    enemies.push(createRobotEnemy(rx, rz, rng));
  }
  for (let s = 0; s < snowmanCount; s++) {
    const [sx, sz] = findOpenSpot();
    enemies.push(createSnowmanEnemy(sx, sz, rng));
  }

  scene.add(villageGroup);
  spawnStageGiftBoxes('village', rng);
  buildingsEl.textContent = `${buildings.length} buildings`;

  // Pre-compute each door's world position once (used every frame for the interaction prompt)
  for (const d of doors) {
    const b = d.building;
    const cos = Math.cos(b.rotY);
    const sin = Math.sin(b.rotY);
    d.wx = b.x + (d.localX * cos + d.localZ * sin);
    d.wz = b.z + (-d.localX * sin + d.localZ * cos);
  }

  // Static scene: render the shadow map once for the new layout
  renderer.shadowMap.needsUpdate = true;

  // Spawn player on Main Street facing the plaza & north shops
  playerPos.set(-8.5, 1.65, 2.5);
  yaw = -0.35;
  pitch = 0.0;
  enforceEnemySpawnSafety();
}

// ---------- Collision Check (World -> Building Local Space) ----------
const PLAYER_RADIUS = 0.36;

function worldToLocal(b, wx, wz) {
  const dx = wx - b.x;
  const dz = wz - b.z;
  const cos = Math.cos(b.rotY);
  const sin = Math.sin(b.rotY);
  return {
    lx: dx * cos - dz * sin,
    lz: dx * sin + dz * cos,
  };
}

function isWallBlockingRay(wx, wz) {
  if (isBoardwalkStage) {
    for (const obs of boardwalkObstacles) {
      if (Math.hypot(wx - obs.x, wz - obs.z) < obs.r) return true;
    }
    return false;
  }
  if (isFactoryStage) {
    for (const c of factoryColliders) {
      if (c.enabled === false) continue;
      if (wx > c.minX && wx < c.maxX && wz > c.minZ && wz < c.maxZ) return true;
    }
    return false;
  }
  if (isCityStage || isForestHutsStage || isHotelStage || isTheaterStage || isModernStage || isMallStage || isAquariumStage || isTreeFarmStage) {
    const isUp = (isHotelStage && (playerPos.y - 1.65) > 2.2) || (isMallStage && (playerPos.y - 1.65) > 2.4);
    for (const c of customColliders) {
      if (c.enabled === false) continue;
      if (c.floor === 'up' && !isUp) continue;
      if (c.floor === 'down' && isUp) continue;
      if (wx > c.minX && wx < c.maxX && wz > c.minZ && wz < c.maxZ) return true;
    }
    return false;
  }
  for (const b of buildings) {
    const dx = wx - b.x;
    const dz = wz - b.z;
    if (dx * dx + dz * dz > (b.halfW + b.halfD + 1.5) ** 2) continue;
    const { lx, lz } = worldToLocal(b, wx, wz);
    for (const c of b.colliders) {
      if (!c.enabled) continue;
      if (c.floor === 'up') continue;
      if (lx > c.minX && lx < c.maxX && lz > c.minZ && lz < c.maxZ) return true;
    }
  }
  return false;
}

function hasLineOfSight(x1, z1, x2, z2) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.8) return true;
  const steps = Math.min(48, Math.ceil(dist / 0.75));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (isWallBlockingRay(x1 + dx * t, z1 + dz * t)) return false;
  }
  return true;
}

function isEnemyBlocked(nx, nz, px = nx, pz = nz) {
  if (isAquariumStage) {
    if (Math.abs(nx) > 17.5 || nz > 27.5 || nz < -29.5) return true;
    for (const c of customColliders) {
      if (c.enabled === false) continue;
      if (nx > c.minX - 0.55 && nx < c.maxX + 0.55 && nz > c.minZ - 0.55 && nz < c.maxZ + 0.55) {
        return true;
      }
    }
    return false;
  }
  if (isMallStage) {
    if (Math.abs(nx) > 27.4 || Math.abs(nz) > 35.4) return true;
    for (const c of customColliders) {
      if (c.enabled === false) continue;
      if (c.floor === 'up') continue;
      if (nx > c.minX - 0.55 && nx < c.maxX + 0.55 && nz > c.minZ - 0.55 && nz < c.maxZ + 0.55) {
        return true;
      }
    }
    return false;
  }
  if (isModernStage) {
    if (Math.abs(nx) > 50 || Math.abs(nz) > 40) return true;
    for (const c of customColliders) {
      if (nx > c.minX - 0.55 && nx < c.maxX + 0.55 && nz > c.minZ - 0.55 && nz < c.maxZ + 0.55) {
        return true;
      }
    }
    return false;
  }
  if (isTheaterStage) {
    if (Math.abs(nx) > 25.0 || nz > 19.2 || nz < -25.2) return true;
    for (const c of customColliders) {
      if (nx > c.minX - 0.55 && nx < c.maxX + 0.55 && nz > c.minZ - 0.55 && nz < c.maxZ + 0.55) {
        return true;
      }
    }
    return false;
  }
  if (isCityStage || isForestHutsStage || isTreeFarmStage) {
    if (Math.abs(nx) > 52 || Math.abs(nz) > 48) return true;
    for (const c of customColliders) {
      if (nx > c.minX - 0.55 && nx < c.maxX + 0.55 && nz > c.minZ - 0.55 && nz < c.maxZ + 0.55) {
        return true;
      }
    }
    return false;
  }
  if (isHotelStage) {
    if (Math.abs(nx) > 21.0 || nz > 17.0 || nz < -41.0) return true;
    for (const c of customColliders) {
      if (c.floor === 'up') continue;
      if (nx > c.minX - 0.55 && nx < c.maxX + 0.55 && nz > c.minZ - 0.55 && nz < c.maxZ + 0.55) {
        return true;
      }
    }
    return false;
  }
  if (isFactoryStage) {
    if (nx < -31.4 || nx > 36.4 || nz < -23.4 || nz > 23.4) return true;
    for (const c of factoryColliders) {
      if (nx > c.minX - 0.55 && nx < c.maxX + 0.55 && nz > c.minZ - 0.55 && nz < c.maxZ + 0.55) {
        return true;
      }
    }
    return false;
  }
  if (isBoardwalkStage) {
    for (const obs of boardwalkObstacles) {
      if (Math.hypot(nx - obs.x, nz - obs.z) < obs.r + 0.55) return true;
    }
    if (hitsBoardwalkWall(px, pz, nx, nz, BOARDWALK_DECK_Y, 0.5)) return true;
    if (boardwalkWalkables.some((w) => w.type === 'stair' && isOnStair(w, nx, nz))) return true;
    let onDeck = false;
    for (const w of boardwalkWalkables) {
      if (w.elevated || w.type === 'stair') continue;
      if (pointInsideWalkable(nx, nz, w, 0.55)) {
        onDeck = true;
        break;
      }
    }
    return !onDeck;
  }
  if (Math.abs(nx) > 54 || Math.abs(nz) > 46) return true;
  if (Math.hypot(nx, nz) < plazaCollisionRadius + 0.2) return true;
  for (const b of buildings) {
    const dx = nx - b.x;
    const dz = nz - b.z;
    if (dx * dx + dz * dz > (b.halfW + b.halfD + 2.0) ** 2) continue;
    const { lx, lz } = worldToLocal(b, nx, nz);
    // Keep enemies strictly outside every building footprint (even when doors are open)
    if (Math.abs(lx) < b.halfW + 0.72 && Math.abs(lz) < b.halfD + 0.72) {
      return true;
    }
  }
  return false;
}

function getFloorHeightAt(wx, wz, currentFootY) {
  if (isMallStage) {
    for (const st of customStairs) {
      if (wx >= st.minX && wx <= st.maxX && wz >= Math.min(st.startZ, st.endZ) && wz <= Math.max(st.startZ, st.endZ)) {
        const t = THREE.MathUtils.clamp((wz - st.startZ) / (st.endZ - st.startZ), 0, 1);
        return st.startY + (st.endY - st.startY) * t;
      }
    }
    const inAtriumVoid = Math.abs(wx) < 12.1 && wz > -22.4 && wz < 21.9;
    if (currentFootY > 2.4 && !inAtriumVoid) {
      return customUpperFloorY;
    }
    return 0.08;
  }
  if (isTheaterStage) {
    for (const st of customStairs) {
      if (wx >= st.minX && wx <= st.maxX && wz >= Math.min(st.startZ, st.endZ) && wz <= Math.max(st.startZ, st.endZ)) {
        const t = THREE.MathUtils.clamp((wz - st.startZ) / (st.endZ - st.startZ), 0, 1);
        return st.startY + (st.endY - st.startY) * t;
      }
    }
    return 0.08;
  }
  if (isHotelStage) {
    for (const st of customStairs) {
      if (wx >= st.minX && wx <= st.maxX && wz >= Math.min(st.startZ, st.endZ) && wz <= Math.max(st.startZ, st.endZ)) {
        const t = THREE.MathUtils.clamp((wz - st.startZ) / (st.endZ - st.startZ), 0, 1);
        return st.startY + (st.endY - st.startY) * t;
      }
    }
    if (currentFootY > 2.2 && wz <= -4.3) {
      return customUpperFloorY;
    }
    return 0.08;
  }
  if (isBoardwalkStage) {
    return getBoardwalkFloorY(wx, wz, currentFootY);
  }
  for (const b of buildings) {
    if (!b.isTwoStory) continue;
    const dx = wx - b.x;
    const dz = wz - b.z;
    if (dx * dx + dz * dz > (b.halfW + b.halfD + 1.5) ** 2) continue;
    const { lx, lz } = worldToLocal(b, wx, wz);
    if (Math.abs(lx) > b.halfW || Math.abs(lz) > b.halfD) continue;
    // Check walkable staircase interpolation
    for (const sz of b.stairZones) {
      if (lx >= sz.minX && lx <= sz.maxX && lz >= sz.minZ && lz <= sz.maxZ) {
        const t = THREE.MathUtils.clamp((lz - sz.startZ) / (sz.endZ - sz.startZ), 0, 1);
        return sz.startY + (sz.endY - sz.startY) * t;
      }
    }
    // Keep player on 2nd floor when already upstairs
    if (currentFootY > 1.8) {
      return b.upperFloorY;
    }
  }
  return 0.08;
}

function isBlocked(nx, nz) {
  if (isAquariumStage) {
    if (Math.abs(nx) > 27.6 || nz > 27.6 || nz < -29.6) return true;
    for (const gb of giftBoxes) {
      if (gb.opened || gb.removed) continue;
      if (Math.hypot(nx - gb.x, nz - gb.z) < gb.radius + PLAYER_RADIUS) {
        return true;
      }
    }
    for (const c of customColliders) {
      if (c.enabled === false) continue;
      if (
        nx > c.minX - PLAYER_RADIUS &&
        nx < c.maxX + PLAYER_RADIUS &&
        nz > c.minZ - PLAYER_RADIUS &&
        nz < c.maxZ + PLAYER_RADIUS
      ) {
        return true;
      }
    }
    return false;
  }
  if (isMallStage) {
    const isUp = (playerPos.y - 1.65) > 2.4;
    if (Math.abs(nx) > 27.6 || Math.abs(nz) > 35.6) return true;
    for (const gb of giftBoxes) {
      if (gb.opened || gb.removed) continue;
      if (isUp) continue;
      if (Math.hypot(nx - gb.x, nz - gb.z) < gb.radius + PLAYER_RADIUS) {
        return true;
      }
    }
    for (const c of customColliders) {
      if (c.enabled === false) continue;
      if (c.floor === 'up' && !isUp) continue;
      if (c.floor === 'down' && isUp) continue;
      if (
        nx > c.minX - PLAYER_RADIUS &&
        nx < c.maxX + PLAYER_RADIUS &&
        nz > c.minZ - PLAYER_RADIUS &&
        nz < c.maxZ + PLAYER_RADIUS
      ) {
        return true;
      }
    }
    return false;
  }
  if (isModernStage) {
    if (Math.abs(nx) > 52 || Math.abs(nz) > 42) return true;
    for (const gb of giftBoxes) {
      if (gb.opened || gb.removed) continue;
      if (Math.hypot(nx - gb.x, nz - gb.z) < gb.radius + PLAYER_RADIUS) {
        return true;
      }
    }
    for (const c of customColliders) {
      if (c.enabled === false) continue;
      if (
        nx > c.minX - PLAYER_RADIUS &&
        nx < c.maxX + PLAYER_RADIUS &&
        nz > c.minZ - PLAYER_RADIUS &&
        nz < c.maxZ + PLAYER_RADIUS
      ) {
        return true;
      }
    }
    return false;
  }
  // Unopened floating gift boxes are solid — you cannot walk through them!
  for (const gb of giftBoxes) {
    if (gb.opened || gb.removed) continue;
    if (Math.hypot(nx - gb.x, nz - gb.z) < gb.radius + PLAYER_RADIUS) {
      return true;
    }
  }
  if (isTheaterStage) {
    if (Math.abs(nx) > 25.5 || nz > 19.5 || nz < -25.5) return true;
    for (const c of customColliders) {
      if (
        nx > c.minX - PLAYER_RADIUS &&
        nx < c.maxX + PLAYER_RADIUS &&
        nz > c.minZ - PLAYER_RADIUS &&
        nz < c.maxZ + PLAYER_RADIUS
      ) {
        return true;
      }
    }
    return false;
  }
  if (isCityStage || isForestHutsStage || isTreeFarmStage) {
    if (Math.abs(nx) > 54 || Math.abs(nz) > 50) return true;
    for (const c of customColliders) {
      if (
        nx > c.minX - PLAYER_RADIUS &&
        nx < c.maxX + PLAYER_RADIUS &&
        nz > c.minZ - PLAYER_RADIUS &&
        nz < c.maxZ + PLAYER_RADIUS
      ) {
        return true;
      }
    }
    return false;
  }
  if (isHotelStage) {
    const isUp = (playerPos.y - 1.65) > 2.2;
    if (Math.abs(nx) > 21.4 || nz > 17.4 || (isUp ? nz < -17.4 : nz < -41.4)) return true;
    for (const c of customColliders) {
      if (c.floor === 'up' && !isUp) continue;
      if (c.floor === 'down' && isUp) continue;
      if (
        nx > c.minX - PLAYER_RADIUS &&
        nx < c.maxX + PLAYER_RADIUS &&
        nz > c.minZ - PLAYER_RADIUS &&
        nz < c.maxZ + PLAYER_RADIUS
      ) {
        return true;
      }
    }
    return false;
  }
  if (isFactoryStage) {
    if (nx < -31.6 || nx > 36.6 || nz < -23.6 || nz > 23.6) return true;
    for (const c of factoryColliders) {
      if (
        nx > c.minX - PLAYER_RADIUS &&
        nx < c.maxX + PLAYER_RADIUS &&
        nz > c.minZ - PLAYER_RADIUS &&
        nz < c.maxZ + PLAYER_RADIUS
      ) {
        return true;
      }
    }
    return false;
  }
  if (isBoardwalkStage) {
    for (const obs of boardwalkObstacles) {
      if (Math.hypot(nx - obs.x, nz - obs.z) < obs.r + PLAYER_RADIUS) return true;
    }
    const footY = playerPos.y - 1.65;
    if (hitsBoardwalkWall(playerPos.x, playerPos.z, nx, nz, footY, PLAYER_RADIUS)) return true;
    for (const w of boardwalkWalkables) {
      if (w.elevated && footY < w.y - 1.1) continue;
      if (pointInsideWalkable(nx, nz, w, 0.24)) {
        return false;
      }
    }
    return true;
  }
  if (Math.abs(nx) > 54 || Math.abs(nz) > 46) return true;
  // Plaza center tree or Stage 03 fountain
  if (Math.hypot(nx, nz) < plazaCollisionRadius) return true;

  const isUpstairs = (playerPos.y - 1.65) > 2.0;

  for (const b of buildings) {
    const dx = nx - b.x;
    const dz = nz - b.z;
    // Quick radius reject
    if (dx * dx + dz * dz > (b.halfW + b.halfD + 1.5) ** 2) continue;
    const { lx, lz } = worldToLocal(b, nx, nz);
    for (const c of b.colliders) {
      if (!c.enabled) continue;
      if (c.floor === 'up' && !isUpstairs) continue;
      if (c.floor === 'down' && isUpstairs) continue;
      if (
        lx > c.minX - PLAYER_RADIUS &&
        lx < c.maxX + PLAYER_RADIUS &&
        lz > c.minZ - PLAYER_RADIUS &&
        lz < c.maxZ + PLAYER_RADIUS
      ) {
        return true;
      }
    }
  }
  return false;
}

function getCurrentLocationLabel() {
  if (isCityStage || isForestHutsStage || isHotelStage || isTheaterStage || isMallStage || isAquariumStage || isTreeFarmStage) {
    const px = playerPos.x;
    const pz = playerPos.z;
    const isUp = (isHotelStage && (playerPos.y - 1.65) > 2.2) || (isMallStage && (playerPos.y - 1.65) > 2.4);
    for (const r of customRegions) {
      if (r.floor === 'up' && !isUp) continue;
      if (r.floor === 'down' && isUp) continue;
      if (px >= r.x1 && px <= r.x2 && pz >= r.z1 && pz <= r.z2) return r.name;
    }
    if (isTreeFarmStage) return 'Farm • Christmas Tree Rows';
    if (isCityStage) return 'City • Downtown Avenue';
    if (isForestHutsStage) return 'Forest • Woodland Trail';
    if (isTheaterStage) return 'Theater • Grand Lobby';
    if (isModernStage) return 'Neighborhood • Starlight Lane';
    if (isMallStage) return isUp ? 'Galleria • Upper Level (2F)' : 'Galleria • Ice Rink Atrium (1F)';
    if (isAquariumStage) return 'Aquarium • Main Gallery';
    return 'Hotel • Grand Lobby';
  }
  if (isFactoryStage) {
    const px = playerPos.x;
    const pz = playerPos.z;
    for (const r of factoryRooms) {
      if (px >= r.x1 && px <= r.x2 && pz >= r.z1 && pz <= r.z2) return r.name;
    }
    return 'Factory • Industrial Complex';
  }
  if (isBoardwalkStage) {
    const px = playerPos.x;
    const pz = playerPos.z;
    const py = playerPos.y - 1.65;
    if (py > 2.6) return 'Woodland • High Overlook Platform';
    if (Math.abs(px) < 11 && Math.abs(pz - 1.5) < 9.5) return 'Woodland • Grand Tree Lookout';
    if (Math.abs(px + 30) < 8.5 && Math.abs(pz + 6) < 8.5) return 'Woodland • West Gazebo Lookout';
    if (Math.abs(px - 30) < 8.5 && Math.abs(pz + 6) < 8.5) return 'Woodland • East Platform Lookout';
    if (Math.abs(px) < 13.0 && Math.abs(pz + 30.5) < 8.0) return 'Woodland • North Scenic Overlook';
    if (Math.abs(px) < 7 && Math.abs(pz - 32) < 5.5) return 'Woodland • South Entry Deck';
    return 'Woodland • Boardwalk Trail';
  }
  for (const b of buildings) {
    const { lx, lz } = worldToLocal(b, playerPos.x, playerPos.z);
    if (Math.abs(lx) < b.halfW - 0.1 && Math.abs(lz) < b.halfD - 0.1) {
      const fl = b.isTwoStory && (playerPos.y - 1.65) > 1.8 ? ' • 2F' : '';
      return `Inside • ${b.name}${fl}`;
    }
  }
  if (Math.hypot(playerPos.x, playerPos.z) < 7.5) return 'Outdoor • Town Square';
  if (Math.abs(playerPos.z) < 6.8) return 'Outdoor • Main Street';
  if (Math.abs(playerPos.x) < 6.8) return 'Outdoor • Evergreen Ave';
  return 'Outdoor • Snowy Neighborhood';
}

function renderMinimap() {
  if (!mapCtx || !mapWrapEl || mapWrapEl.classList.contains('hidden')) return;
  const cw = mapCanvas.width;
  const ch = mapCanvas.height;
  const scaleX = cw / 112;
  const scaleZ = ch / 94;
  const toX = (wx) => cw / 2 + wx * scaleX;
  const toY = (wz) => ch / 2 + wz * scaleZ;

  mapCtx.clearRect(0, 0, cw, ch);
  if (isCityStage) {
    mapCtx.fillStyle = '#111827';
    mapCtx.fillRect(0, 0, cw, ch);
    mapCtx.fillStyle = '#334155';
    mapCtx.fillRect(toX(-50), toY(-9), 100 * scaleX, 18 * scaleZ);
    mapCtx.fillRect(toX(-9), toY(-50), 18 * scaleX, 100 * scaleZ);
    for (const r of customRegions) {
      mapCtx.fillStyle = r.color || '#0f766e';
      mapCtx.fillRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
    }
    mapCtx.fillStyle = '#22c55e';
    mapCtx.beginPath();
    mapCtx.arc(toX(0), toY(0), 3.6, 0, Math.PI * 2);
    mapCtx.fill();
  } else if (isTreeFarmStage) {
    mapCtx.fillStyle = '#1b3a26';
    mapCtx.fillRect(0, 0, cw, ch);
    mapCtx.fillStyle = '#8a7657';
    mapCtx.fillRect(toX(-4.2), toY(-36), 8.4 * scaleX, 72 * scaleZ);
    mapCtx.fillRect(toX(-44), toY(-6.6), 88 * scaleX, 15.6 * scaleZ);
    for (const r of customRegions) {
      mapCtx.fillStyle = r.color;
      mapCtx.strokeStyle = '#fde68a';
      mapCtx.lineWidth = 1;
      mapCtx.fillRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
      mapCtx.strokeRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
    }
    mapCtx.fillStyle = '#22c55e';
    mapCtx.beginPath();
    mapCtx.arc(toX(0), toY(0), 3.6, 0, Math.PI * 2);
    mapCtx.fill();
  } else if (isForestHutsStage) {
    mapCtx.fillStyle = '#142416';
    mapCtx.fillRect(0, 0, cw, ch);
    mapCtx.fillStyle = '#5c442c';
    mapCtx.beginPath();
    mapCtx.arc(toX(0), toY(0), 7 * scaleX, 0, Math.PI * 2);
    mapCtx.fill();
    for (const r of customRegions) {
      mapCtx.fillStyle = r.color || '#784e2e';
      mapCtx.strokeStyle = '#fbbf24';
      mapCtx.lineWidth = 1;
      mapCtx.fillRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
      mapCtx.strokeRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
    }
  } else if (isModernStage) {
    mapCtx.fillStyle = '#0f172a';
    mapCtx.fillRect(0, 0, cw, ch);
    mapCtx.fillStyle = '#334155';
    mapCtx.fillRect(toX(-52), toY(-5.5), 104 * scaleX, 11 * scaleZ);
    for (const r of customRegions) {
      mapCtx.fillStyle = r.color || '#1e3a8a';
      mapCtx.strokeStyle = '#fde047';
      mapCtx.lineWidth = 1;
      mapCtx.fillRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
      mapCtx.strokeRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
    }
  } else if (isAquariumStage) {
    mapCtx.fillStyle = '#050d1c';
    mapCtx.fillRect(0, 0, cw, ch);
    for (const r of customRegions) {
      mapCtx.fillStyle = r.color || '#0369a1';
      mapCtx.strokeStyle = '#38bdf8';
      mapCtx.lineWidth = 1;
      mapCtx.fillRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
      mapCtx.strokeRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
    }
    mapCtx.fillStyle = '#2dd4bf';
    mapCtx.beginPath();
    mapCtx.arc(toX(0), toY(-21.5), 2.8, 0, Math.PI * 2);
    mapCtx.fill();
  } else if (isMallStage) {
    mapCtx.fillStyle = '#1e293b';
    mapCtx.fillRect(0, 0, cw, ch);
    mapCtx.fillStyle = '#cbd5e1';
    mapCtx.fillRect(toX(-28), toY(-36), 56 * scaleX, 72 * scaleZ);
    mapCtx.fillStyle = '#7dd3fc';
    mapCtx.fillRect(toX(-8.25), toY(-15), 16.5 * scaleX, 26 * scaleZ);
    const isUp = (playerPos.y - 1.65) > 2.4;
    for (const r of customRegions) {
      if (r.floor === 'up' && !isUp) continue;
      if (r.floor === 'down' && isUp) continue;
      mapCtx.fillStyle = r.color || '#475569';
      mapCtx.fillRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
    }
    mapCtx.fillStyle = '#f59e0b';
    mapCtx.fillRect(toX(-3.2), toY(14), 6.4 * scaleX, 8 * scaleZ);
  } else if (isTheaterStage) {
    mapCtx.fillStyle = '#0f0e13';
    mapCtx.fillRect(0, 0, cw, ch);
    for (const r of customRegions) {
      mapCtx.fillStyle = r.color || '#7f1d1d';
      mapCtx.strokeStyle = 'rgba(250, 204, 21, 0.4)';
      mapCtx.lineWidth = 1;
      mapCtx.fillRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
      mapCtx.strokeRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
    }
  } else if (isHotelStage) {
    mapCtx.fillStyle = '#1e293b';
    mapCtx.fillRect(0, 0, cw, ch);
    // First-floor Grand Conference Hall behind the staircase
    mapCtx.fillStyle = '#7f1d1d';
    mapCtx.fillRect(toX(-18), toY(-42), 36 * scaleX, 24 * scaleZ);
    // Main lobby
    mapCtx.fillStyle = '#475569';
    mapCtx.fillRect(toX(-22), toY(-18), 44 * scaleX, 36 * scaleZ);
    // Giant red stairway
    mapCtx.fillStyle = '#991b1b';
    mapCtx.fillRect(toX(-3), toY(-4.5), 6 * scaleX, 8 * scaleZ);
    for (const r of customRegions) {
      if (r.floor === 'up') {
        mapCtx.fillStyle = r.color || '#4f46e5';
        mapCtx.strokeStyle = 'rgba(255,255,255,0.35)';
        mapCtx.lineWidth = 1;
        mapCtx.fillRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
        mapCtx.strokeRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
      }
    }
  } else if (isFactoryStage) {
    mapCtx.fillStyle = '#0f1f18';
    mapCtx.fillRect(0, 0, cw, ch);
    for (const r of factoryRooms) {
      mapCtx.fillStyle = r.color;
      mapCtx.strokeStyle = 'rgba(226,232,240,0.45)';
      mapCtx.lineWidth = 1.2;
      mapCtx.fillRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
      mapCtx.strokeRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * scaleX, (r.z2 - r.z1) * scaleZ);
    }
    // Conveyor belts in yellow/slate
    mapCtx.strokeStyle = '#eab308';
    mapCtx.lineCap = 'butt';
    for (const cv of factoryConveyors) {
      mapCtx.lineWidth = Math.max(3, cv.width * scaleX);
      mapCtx.beginPath();
      mapCtx.moveTo(toX(cv.x1), toY(cv.z1));
      mapCtx.lineTo(toX(cv.x2), toY(cv.z2));
      mapCtx.stroke();
    }
  } else if (isBoardwalkStage) {
    mapCtx.fillStyle = '#18261a';
    mapCtx.fillRect(0, 0, cw, ch);

    // Draw boardwalk segments first
    mapCtx.strokeStyle = '#9a7b58';
    mapCtx.lineCap = 'round';
    for (const w of boardwalkWalkables) {
      if (w.type === 'seg') {
        mapCtx.lineWidth = w.halfW * 2 * scaleX;
        mapCtx.beginPath();
        mapCtx.moveTo(toX(w.x1), toY(w.z1));
        mapCtx.lineTo(toX(w.x2), toY(w.z2));
        mapCtx.stroke();
      }
    }
    // Draw ground-level lookout decks
    for (const w of boardwalkWalkables) {
      if (w.type === 'rect' && !w.elevated) {
        mapCtx.fillStyle = '#7c5d3f';
        mapCtx.strokeStyle = 'rgba(255,255,255,0.22)';
        mapCtx.lineWidth = 1;
        mapCtx.fillRect(toX(w.x - w.halfW), toY(w.z - w.halfD), w.halfW * 2 * scaleX, w.halfD * 2 * scaleZ);
        mapCtx.strokeRect(toX(w.x - w.halfW), toY(w.z - w.halfD), w.halfW * 2 * scaleX, w.halfD * 2 * scaleZ);
      }
    }
    // Draw stairs & elevated observation platforms
    for (const w of boardwalkWalkables) {
      if (w.type === 'stair') {
        mapCtx.strokeStyle = '#d4b483';
        mapCtx.lineWidth = w.halfW * 2 * scaleX;
        mapCtx.beginPath();
        mapCtx.moveTo(toX(w.x1), toY(w.z1));
        mapCtx.lineTo(toX(w.x2), toY(w.z2));
        mapCtx.stroke();
      } else if (w.type === 'rect' && w.elevated) {
        mapCtx.fillStyle = '#b48c5e';
        mapCtx.strokeStyle = '#fde68a';
        mapCtx.lineWidth = 1;
        mapCtx.fillRect(toX(w.x - w.halfW), toY(w.z - w.halfD), w.halfW * 2 * scaleX, w.halfD * 2 * scaleZ);
        mapCtx.strokeRect(toX(w.x - w.halfW), toY(w.z - w.halfD), w.halfW * 2 * scaleX, w.halfD * 2 * scaleZ);
      }
    }
    // Gazebos
    for (const gz of boardwalkGazebos) {
      mapCtx.fillStyle = '#5c3c28';
      mapCtx.strokeStyle = '#fbbf24';
      mapCtx.lineWidth = 1;
      mapCtx.beginPath();
      mapCtx.arc(toX(gz.x), toY(gz.z), gz.radius * scaleX, 0, Math.PI * 2);
      mapCtx.fill();
      mapCtx.stroke();
    }
    // Grand Christmas Tree marker
    mapCtx.fillStyle = '#22c55e';
    mapCtx.beginPath();
    mapCtx.arc(toX(boardwalkTreePos.x), toY(boardwalkTreePos.z), 3.6, 0, Math.PI * 2);
    mapCtx.fill();
  } else {
    mapCtx.fillStyle = '#0f1b2d';
    mapCtx.fillRect(0, 0, cw, ch);

    // Streets
    mapCtx.fillStyle = '#2b3a4f';
    mapCtx.fillRect(toX(-55), toY(-4.5), 110 * scaleX, 9 * scaleZ);
    mapCtx.fillRect(toX(-4.5), toY(-46), 9 * scaleX, 92 * scaleZ);

    // Town Square
    mapCtx.fillStyle = '#475569';
    mapCtx.beginPath();
    mapCtx.arc(toX(0), toY(0), 3.4 * scaleX, 0, Math.PI * 2);
    mapCtx.fill();

    // Buildings
    for (const b of buildings) {
      mapCtx.save();
      mapCtx.translate(toX(b.x), toY(b.z));
      mapCtx.rotate(-b.rotY);
      mapCtx.fillStyle = b.type === 'shop' ? '#0f766e' : b.isTwoStory ? '#4f46e5' : '#334155';
      mapCtx.strokeStyle = 'rgba(255,255,255,0.28)';
      mapCtx.lineWidth = 1;
      mapCtx.fillRect(-b.halfW * scaleX, -b.halfD * scaleZ, b.halfW * 2 * scaleX, b.halfD * 2 * scaleZ);
      mapCtx.strokeRect(-b.halfW * scaleX, -b.halfD * scaleZ, b.halfW * 2 * scaleX, b.halfD * 2 * scaleZ);
      mapCtx.restore();
    }
  }

  // Uncollected Cosmic Orbs (bright pulsing purple/gold dots)
  for (const orb of orbs) {
    if (orb.collected) continue;
    const ox = toX(orb.worldX);
    const oy = toY(orb.worldZ);
    mapCtx.fillStyle = 'rgba(192, 132, 252, 0.35)';
    mapCtx.beginPath();
    mapCtx.arc(ox, oy, 5.2, 0, Math.PI * 2);
    mapCtx.fill();
    mapCtx.fillStyle = orb.baseY > 3.0 ? '#fde047' : '#d8b4fe';
    mapCtx.beginPath();
    mapCtx.arc(ox, oy, 2.8, 0, Math.PI * 2);
    mapCtx.fill();
  }

  // Active Portal
  if (activePortal) {
    mapCtx.strokeStyle = '#38bdf8';
    mapCtx.lineWidth = 2;
    mapCtx.beginPath();
    mapCtx.arc(toX(activePortal.x), toY(activePortal.z), 6.5, 0, Math.PI * 2);
    mapCtx.stroke();
  }

  // Enemies
  mapCtx.fillStyle = '#ef4444';
  for (const e of enemies) {
    if (!e.alive) continue;
    mapCtx.beginPath();
    mapCtx.arc(toX(e.x), toY(e.z), 2.4, 0, Math.PI * 2);
    mapCtx.fill();
  }

  // Player arrow
  const px = toX(playerPos.x);
  const py = toY(playerPos.z);
  mapCtx.save();
  mapCtx.translate(px, py);
  mapCtx.rotate(-yaw);
  mapCtx.fillStyle = '#34d399';
  mapCtx.beginPath();
  mapCtx.moveTo(0, -5.5);
  mapCtx.lineTo(4, 4.5);
  mapCtx.lineTo(-4, 4.5);
  mapCtx.closePath();
  mapCtx.fill();
  mapCtx.restore();
}

function findNearestDoor() {
  let best = null;
  let bestDist2 = 3.5 * 3.5;
  for (const d of doors) {
    const dx = playerPos.x - d.wx;
    const dz = playerPos.z - d.wz;
    const dist2 = dx * dx + dz * dz;
    if (dist2 < bestDist2) {
      bestDist2 = dist2;
      best = d;
    }
  }
  return best;
}

// ---------- Controls & Events ----------
if (detailSelectEl) {
  detailSelectEl.addEventListener('change', (e) => {
    selectedDetail = e.target.value;
    buildVillage(currentSeed);
  });
}

if (bgSelectEl) {
  bgSelectEl.addEventListener('change', (e) => {
    selectedBgChoice = e.target.value;
    applyPerimeterBackground(currentSeed);
    beginStageLoad();
  });
}

if (lightingSelectEl) {
  lightingSelectEl.addEventListener('change', (e) => {
    applyLightingMode(e.target.value === 'advanced');
  });
}

let mouseLookActive = false;

function engageMouseLook(clientX, clientY) {
  mouseLookActive = true;
  if (typeof clientX === 'number') lastMouseX = clientX;
  if (typeof clientY === 'number') lastMouseY = clientY;
  if (renderer.domElement.requestPointerLock) {
    try {
      const res = renderer.domElement.requestPointerLock();
      if (res && typeof res.catch === 'function') res.catch(() => {});
    } catch {
      // Non-pointer-lock free mouse-look fallback stays active
    }
  }
}

if (stageSelectEl) {
  stageSelectEl.addEventListener('change', (e) => {
    stageNum = Math.max(1, Math.min(MAX_STAGES, Number(e.target.value) || 1));
    buildVillage(currentSeed);
  });
}

enterBtn.addEventListener('click', () => {
  warmUpAudio();
  overlayEl.classList.add('hidden');
  engageMouseLook();
  showStageBanner(stageNum);
});

if (v20ContinueBtn) {
  v20ContinueBtn.addEventListener('click', () => {
    if (victory20El) victory20El.classList.add('hidden');
    isGameOver = false;
    stageNum = MAX_STAGES + 1;
    currentSeed = Math.floor(Math.random() * 900000) + 100000;
    buildVillage(currentSeed);
    engageMouseLook();
    showStageBanner(stageNum);
  });
}

if (v60ReplayBtn) {
  v60ReplayBtn.addEventListener('click', () => {
    if (victory60El) victory60El.classList.add('hidden');
    lives = MAX_LIVES;
    invincibilityTimer = 0;
    isGameOver = false;
    gemCount = 0;
    stageNum = 1;
    totalOrbsCollectedRun = 0;
    updateHeartsUI();
    updateGemsUI();
    currentSeed = Math.floor(Math.random() * 900000) + 100000;
    buildVillage(currentSeed);
    engageMouseLook();
    showStageBanner(stageNum);
  });
}

if (retryBtn) {
  retryBtn.addEventListener('click', () => {
    lives = MAX_LIVES;
    invincibilityTimer = 0;
    isGameOver = false;
    snowballAmmo = 0;
    gemCount = 0;
    stageNum = stageSelectEl ? Number(stageSelectEl.value) || 1 : 1;
    totalOrbsCollectedRun = 0;
    if (damageVignetteEl) damageVignetteEl.classList.remove('pulsing');
    if (gameOverEl) gameOverEl.classList.add('hidden');
    updateHeartsUI();
    updateAmmoUI();
    updateGemsUI();
    currentSeed = Math.floor(Math.random() * 900000) + 100000;
    buildVillage(currentSeed);
    engageMouseLook();
    showStageBanner(stageNum);
  });
}

newBtn.addEventListener('click', () => {
  stageNum = 1;
  lives = MAX_LIVES;
  snowballAmmo = 0;
  isGameOver = false;
  invincibilityTimer = 0;
  if (damageVignetteEl) damageVignetteEl.classList.remove('pulsing');
  if (gameOverEl) gameOverEl.classList.add('hidden');
  updateHeartsUI();
  updateAmmoUI();
  currentSeed = Math.floor(Math.random() * 900000) + 100000;
  buildVillage(currentSeed);
  showStageBanner(stageNum);
});

document.addEventListener('pointerlockchange', () => {
  isLocked = document.pointerLockElement === renderer.domElement;
  if (isLocked) {
    mouseLookActive = true;
    overlayEl.classList.add('hidden');
  } else {
    mouseLookActive = false;
  }
});

renderer.domElement.addEventListener('click', (e) => {
  if (isGameOver || !overlayEl.classList.contains('hidden')) return;
  if (isLocked || mouseLookActive) {
    throwSnowball();
  } else {
    engageMouseLook(e.clientX, e.clientY);
  }
});

function openCheatsDialog() {
  if (!cheatsOverlayEl) return;
  isCheatsOpen = true;
  isFireHeld = false;
  mouseLookActive = false;
  if (isLocked && document.exitPointerLock) document.exitPointerLock();
  if (cheatsMsgEl) cheatsMsgEl.textContent = '';
  if (cheatsInputEl) {
    cheatsInputEl.value = '';
    setTimeout(() => cheatsInputEl.focus(), 30);
  }
  cheatsOverlayEl.classList.remove('hidden');
}

function closeCheatsDialog() {
  if (!cheatsOverlayEl) return;
  isCheatsOpen = false;
  cheatsOverlayEl.classList.add('hidden');
}

if (cheatsCloseBtn) {
  cheatsCloseBtn.addEventListener('click', closeCheatsDialog);
}
if (cheatsFormEl) {
  cheatsFormEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = (cheatsInputEl ? cheatsInputEl.value : '').trim().toLowerCase();
    let msg = '';
    if (code === 'lotsammo') {
      snowballAmmo += 100;
      updateAmmoUI();
      triggerPickupFlash('blue');
      msg = '❄️ +100 Snowballs added!';
    } else if (code === 'rapid') {
      setWeaponPowerup('rapid-fire');
      triggerPickupFlash('yellow');
      msg = '🔥 Rapid Fire activated!';
    } else if (code === 'gottagofast') {
      activePowerups.speedBoost = true;
      updatePowerupsUI();
      triggerPickupFlash('yellow');
      msg = '💨 Speed Boost activated!';
    } else if (code === 'spreadthelove') {
      setWeaponPowerup('triple-shot');
      triggerPickupFlash('yellow');
      msg = '🔱 Triple Shot activated!';
    } else if (code === 'poweredup') {
      setWeaponPowerup('power-shot');
      triggerPickupFlash('yellow');
      msg = '⚡ Power Shot activated!';
    } else if (code === 'spreadout') {
      setWeaponPowerup('scatter-shot');
      triggerPickupFlash('yellow');
      msg = '💥 Scatter Shot activated!';
    } else {
      msg = 'Unknown cheat code.';
    }
    if (cheatsMsgEl) cheatsMsgEl.textContent = msg;
    if (cheatsInputEl) cheatsInputEl.value = '';
    if (msg !== 'Unknown cheat code.') showOrbToast(msg);
  });
}

renderer.domElement.addEventListener('mousedown', (e) => {
  isDragging = true;
  if (e.button === 0 && !isGameOver && !isCheatsOpen && overlayEl.classList.contains('hidden')) {
    isFireHeld = true;
  }
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
});
window.addEventListener('mouseup', () => {
  isDragging = false;
  isFireHeld = false;
});
window.addEventListener('mousemove', (e) => {
  const sens = 0.0024;
  if (isLocked) {
    yaw -= e.movementX * sens;
    pitch = THREE.MathUtils.clamp(pitch - e.movementY * sens, -1.25, 1.25);
  } else if (mouseLookActive) {
    const dx = e.clientX - lastMouseX;
    const dy = e.clientY - lastMouseY;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    // Ignore huge jump when first entering mouseLookActive without initial coordinates
    if (Math.abs(dx) < 250 && Math.abs(dy) < 250) {
      yaw -= dx * sens * 1.4;
      pitch = THREE.MathUtils.clamp(pitch - dy * sens * 1.4, -1.25, 1.25);
    }
  } else if (isDragging) {
    yaw -= (e.clientX - lastMouseX) * sens * 1.4;
    pitch = THREE.MathUtils.clamp(pitch - (e.clientY - lastMouseY) * sens * 1.4, -1.25, 1.25);
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  }
});

window.addEventListener('keydown', (e) => {
  // Don't trigger game shortcuts while typing inside the Cheats input!
  if (isCheatsOpen) {
    if (e.code === 'Escape') {
      e.preventDefault();
      closeCheatsDialog();
    }
    return;
  }
  keys[e.code] = true;
  if (e.code === 'KeyC' && overlayEl.classList.contains('hidden') && !isGameOver) {
    e.preventDefault();
    openCheatsDialog();
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    if (nearbyDoor) {
      nearbyDoor.open = !nearbyDoor.open;
    }
  }
  if (e.code === 'KeyF' && !isGameOver && overlayEl.classList.contains('hidden')) {
    throwSnowball();
  }
  if (e.code === 'KeyM' && mapWrapEl) {
    mapWrapEl.classList.toggle('hidden');
  }
  if (e.code === 'Escape') {
    if (isLocked && document.exitPointerLock) {
      document.exitPointerLock();
    } else if (mouseLookActive) {
      mouseLookActive = false;
    } else {
      overlayEl.classList.toggle('hidden');
    }
  }
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});

// A key released in another window won't send us a keyup event.
window.addEventListener('blur', () => {
  for (const code of Object.keys(keys)) keys[code] = false;
});

if (mapBtn && mapWrapEl) {
  mapBtn.addEventListener('click', () => {
    mapWrapEl.classList.toggle('hidden');
  });
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  // Also picks up a new devicePixelRatio when the window moves to another display
  renderer.setPixelRatio(getMaxPixelRatio() * RES_STEPS[resState.step]);
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------- Adaptive Resolution ----------
// Safety net for slower machines: play at full resolution, and only step down when the frame rate
// stays low. If the lowest step doesn't help, the GPU's pixel load isn't the problem (or the display
// is capped), so full resolution is restored for the rest of the stage.
const RES_STEPS = [1, 0.83, 0.67];
const RES_LOW_FPS = 48;
const RES_GOOD_FPS = 57;
const RES_WINDOW = 1.5; // seconds per measurement
const resState = { step: 0, time: 0, frames: 0, settle: 3, slow: 0, good: 0, raiseAfter: 8, startFps: 0, locked: false };

function setResolutionStep(step) {
  resState.step = step;
  resState.settle = 0.5;
  resState.slow = 0;
  resState.good = 0;
  resState.time = 0;
  resState.frames = 0;
  renderer.setPixelRatio(getMaxPixelRatio() * RES_STEPS[step]);
}

// New stage: measure afresh after loading settles, keeping the current resolution.
function resetAdaptiveResolution() {
  Object.assign(resState, { time: 0, frames: 0, settle: 3, slow: 0, good: 0, raiseAfter: 8, startFps: 0, locked: false });
}

function updateAdaptiveResolution(frameTime) {
  const playing = overlayEl.classList.contains('hidden') && !isGameOver;
  // Ignore menus, tab switches and one-off stalls
  if (!playing || resState.locked || frameTime > 0.25) {
    resState.time = 0;
    resState.frames = 0;
    return;
  }
  if (resState.settle > 0) {
    resState.settle -= frameTime;
    return;
  }
  resState.time += frameTime;
  resState.frames++;
  if (resState.time < RES_WINDOW) return;
  const fps = resState.frames / resState.time;
  resState.time = 0;
  resState.frames = 0;

  if (fps < RES_LOW_FPS) {
    resState.good = 0;
    if (++resState.slow < 2) return;
    if (resState.step === 0) resState.startFps = fps;
    if (resState.step < RES_STEPS.length - 1) {
      // Dropping again soon after a raise means it didn't fit: wait longer before the next try
      resState.raiseAfter = Math.min(64, resState.raiseAfter * 2);
      setResolutionStep(resState.step + 1);
    } else if (resState.startFps > 0 && fps < resState.startFps * 1.1) {
      setResolutionStep(0);
      resState.locked = true;
    }
  } else {
    resState.slow = 0;
    resState.good = fps >= RES_GOOD_FPS ? resState.good + 1 : 0;
    if (resState.step > 0 && resState.good >= resState.raiseAfter) setResolutionStep(resState.step - 1);
  }
}

// ---------- Build Initial Village & Loop ----------
buildVillage(currentSeed);
applyLightingMode(true);

const clock = new THREE.Clock();
let frameCount = 0;
let fpsAccum = 0;
let lastPromptState = null;
let lastLocationLabel = '';

function animate() {
  requestAnimationFrame(animate);
  const frameTime = clock.getDelta();
  const dt = Math.min(frameTime, 0.08);
  const elapsed = clock.elapsedTime;
  if (stageLoad) {
    updateStageLoad();
    return;
  }
  if (isCheatsOpen) {
    renderer.render(scene, camera);
    return;
  }

  // Rapid Fire continuous shooting while holding left mouse button or F
  if (
    activePowerups.rapidFire &&
    (isFireHeld || keys['KeyF']) &&
    !isGameOver &&
    overlayEl.classList.contains('hidden') &&
    snowballAmmo > 0
  ) {
    rapidFireTimer -= dt;
    if (rapidFireTimer <= 0) {
      throwSnowball();
      rapidFireTimer = 0.13;
    }
  } else {
    rapidFireTimer = 0;
  }

  frameCount++;
  fpsAccum += dt;
  if (fpsAccum >= 0.5) {
    fpsEl.textContent = `${Math.round(frameCount / fpsAccum)} FPS`;
    frameCount = 0;
    fpsAccum = 0;
  }

  // Invincibility & spawn grace timers
  if (spawnGraceTimer > 0) {
    spawnGraceTimer = Math.max(0, spawnGraceTimer - dt);
  }
  if (invincibilityTimer > 0) {
    invincibilityTimer = Math.max(0, invincibilityTimer - dt);
    if (invincibilityTimer === 0 && damageVignetteEl) {
      damageVignetteEl.classList.remove('pulsing');
    }
  }

  // First-person movement (frozen during Game Over)
  const forward = isGameOver ? 0 : (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  const strafe = isGameOver ? 0 : (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  const speedMult = activePowerups.speedBoost ? 1.55 : 1.0;
  const speed = (keys.ShiftLeft || keys.ShiftRight ? 8.2 : 4.6) * speedMult * dt;

  let moving = false;
  if (forward !== 0 || strafe !== 0) {
    const len = Math.hypot(forward, strafe);
    const nf = forward / len;
    const ns = strafe / len;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const dx = (-sinY * nf + cosY * ns) * speed;
    const dz = (-cosY * nf - sinY * ns) * speed;
    // Take long moves in short steps so a slow frame can't carry the player through a wall
    const steps = Math.ceil(speed / 0.2);
    for (let i = 0; i < steps; i++) {
      if (!isBlocked(playerPos.x + dx / steps, playerPos.z)) playerPos.x += dx / steps;
      if (!isBlocked(playerPos.x, playerPos.z + dz / steps)) playerPos.z += dz / steps;
    }
    moving = true;
  }

  bobPhase = moving ? bobPhase + dt * (keys.ShiftLeft || keys.ShiftRight ? 13 : 9.5) : bobPhase;
  const targetFloorY = getFloorHeightAt(playerPos.x, playerPos.z, playerPos.y - 1.65);
  playerPos.y = THREE.MathUtils.lerp(playerPos.y, targetFloorY + 1.65, Math.min(1, dt * 16));
  camera.position.set(playerPos.x, playerPos.y + (moving ? Math.sin(bobPhase) * 0.045 : 0), playerPos.z);
  camera.rotation.set(pitch, yaw, 0);

  // Smooth door animations
  for (const d of doors) {
    const target = d.open ? 1 : 0;
    if (Math.abs(d.openFactor - target) > 0.005) {
      d.openFactor += (target - d.openFactor) * Math.min(1, dt * 7.5);
      d.pivot.rotation.y = d.openFactor * (d.openAngle || Math.PI * 0.52);
      d.collider.enabled = d.openFactor < 0.52;
      renderer.shadowMap.needsUpdate = true;
    }
  }

  // Nearest door prompt
  nearbyDoor = findNearestDoor();
  const promptState = nearbyDoor ? (nearbyDoor.open ? 'close' : 'open') : '';
  if (promptState !== lastPromptState) {
    lastPromptState = promptState;
    if (nearbyDoor) {
      promptEl.innerHTML = `Press <kbd>Space</kbd> to ${promptState} door`;
      promptEl.classList.add('visible');
    } else {
      promptEl.classList.remove('visible');
    }
  }

  // Location label (DOM only touched when it changes)
  const locLabel = getCurrentLocationLabel();
  if (locLabel !== lastLocationLabel) {
    lastLocationLabel = locLabel;
    locationEl.textContent = locLabel;
  }

  updateVillageRoomLights();

  // warmLightPool handles outdoor streetlamps & custom stages
  if (advancedLightingEnabled && stageLightFixtures.length > 0) {
    // Snap the fixed pool of 8 realtime PointLights directly to the 8 closest physical fixtures!
    const px = playerPos.x;
    const pz = playerPos.z;
    const nearest = stageLightFixtures
      .map((f) => ({ f, d2: (f.x - px) ** 2 + (f.z - pz) ** 2 }))
      .sort((a, b) => a.d2 - b.d2);
    for (let i = 0; i < warmLightPool.length; i++) {
      const pl = warmLightPool[i];
      if (i < nearest.length) {
        const fx = nearest[i].f;
        pl.color.set(fx.color);
        pl.position.set(fx.x, fx.y, fx.z);
        pl.distance = fx.distance;
        pl.intensity = fx.intensity;
      } else {
        pl.intensity = 0;
      }
    }
  } else if (isTheaterStage) {
    // Bath the player's current theater room/hallway/lobby in warm cinema lighting
    const offsets = [
      [0, 4.6, 0],
      [-5.5, 3.8, -3.5],
      [5.5, 3.8, -3.5],
      [-5.5, 3.8, 3.5],
      [5.5, 3.8, 3.5],
    ];
    for (let i = 0; i < warmLightPool.length; i++) {
      const pl = warmLightPool[i];
      const [ox, oy, oz] = offsets[i % offsets.length];
      pl.position.set(playerPos.x + ox, oy, playerPos.z + oz);
      pl.distance = 22;
      pl.intensity = i === 0 ? 5.2 : 3.4;
    }
  } else {
    for (let i = 0; i < warmLightPool.length; i++) {
      const pl = warmLightPool[i];
      pl.distance = 9.5;
      pl.decay = 2;
      if (i === POOL_LIGHT_COUNT - 1) {
        // One subtle warm plaza glow around the central square tree
        pl.position.set(0, 3.8, 0);
        pl.intensity = 4.5;
      } else {
        pl.intensity = 0;
      }
    }
  }

  // Efficient Advanced Realtime Lighting updates (dynamic orb bounce, feature glow & projectile flashes)
  if (advancedLightingEnabled) {
    // 1. Nearest uncollected Cosmic Orb casts soft purple-gold realtime light on walls/floors
    let nearOrb = null;
    let nearOrbD2 = 16 * 16;
    for (const orb of orbs) {
      if (orb.collected) continue;
      const od2 = (playerPos.x - orb.worldX) ** 2 + (playerPos.z - orb.worldZ) ** 2;
      if (od2 < nearOrbD2) {
        nearOrbD2 = od2;
        nearOrb = orb;
      }
    }
    if (nearOrb) {
      advOrbLight.position.set(nearOrb.worldX, nearOrb.baseY, nearOrb.worldZ);
      advOrbLight.intensity = 2.6 + Math.sin(elapsed * 4.2) * 0.45;
    } else {
      advOrbLight.intensity = 0;
    }

    // 2. Active Portal / Campfire / Stage 03 Fountain casts dynamic realtime accent glow
    if (activePortal) {
      advFeatureLight.color.set('#38bdf8');
      advFeatureLight.position.set(activePortal.x, (activePortal.y || 2.35), activePortal.z);
      advFeatureLight.intensity = 5.5 + Math.sin(elapsed * 6) * 1.1;
    } else if (isForestHutsStage) {
      advFeatureLight.color.set('#fb923c');
      advFeatureLight.position.set(0, 1.8, 0);
      advFeatureLight.intensity = 5.2 + Math.sin(elapsed * 12) * 0.9;
    } else if (stageNum === 2) {
      advFeatureLight.color.set('#7dd3fc');
      advFeatureLight.position.set(0, 2.5, 0);
      advFeatureLight.intensity = 3.6 + Math.sin(elapsed * 4) * 0.5;
    } else if (isBoardwalkStage) {
      advFeatureLight.color.set('#fde68a');
      advFeatureLight.position.set(boardwalkTreePos.x, BOARDWALK_DECK_Y + 4.5, boardwalkTreePos.z);
      advFeatureLight.intensity = 3.4;
    } else {
      advFeatureLight.intensity = 0;
    }

    // 3. Flying Power Shot snowball OR recent enemy explosion casts bright realtime flash!
    const powerProj = projectiles.find((pr) => pr.isPower);
    if (powerProj) {
      advFlashLight.color.set('#60a5fa');
      advFlashLight.position.copy(powerProj.mesh.position);
      advFlashLight.intensity = 6.0;
    } else if (explosions.length > 0 && explosions[explosions.length - 1].age < 0.75) {
      const ex = explosions[explosions.length - 1];
      const sp = ex.sparkPos;
      advFlashLight.color.set('#fde047');
      advFlashLight.position.set(sp[0], Math.max(1.2, sp[1]), sp[2]);
      advFlashLight.intensity = 6.5 * (1 - ex.age / 0.75);
    } else {
      advFlashLight.intensity = 0;
    }
  }

  // Only animate (and draw) trees near the player
  for (const te of treeUpdaters) {
    const tdx = playerPos.x - te.wx;
    const tdz = playerPos.z - te.wz;
    const near = tdx * tdx + tdz * tdz < te.range2;
    if (te.group.visible !== near) te.group.visible = near;
    if (near) te.tree.update(elapsed, dt);
  }

  // Animate fireplace flames inside nearby houses
  for (const fp of fireplaceUpdaters) {
    const fdx = playerPos.x - fp.wx;
    const fdz = playerPos.z - fp.wz;
    const near = fdx * fdx + fdz * fdz < 676;
    if (fp.fire.group.visible !== near) fp.fire.group.visible = near;
    if (near) fp.fire.update(elapsed, dt);
  }

  // Animate background (e.g. ocean waves)
  if (bgUpdater && bgUpdater.update) {
    bgUpdater.update(elapsed, dt);
  }

  // Animate Stage 03 water fountain jets & droplets
  if (fountainUpdater && fountainUpdater.update) {
    fountainUpdater.update(elapsed, dt);
  }

  if (treeFarmUpdater) treeFarmUpdater.update(elapsed);

  // Animate Stage 06/07 moving factory conveyor belts & parts
  if (factoryUpdater && factoryUpdater.update) {
    factoryUpdater.update(elapsed, dt);
  }

  // Animate Stage 10/11 forest campfire flames
  if (campfireUpdater && campfireUpdater.update) {
    campfireUpdater.update(elapsed, dt);
  }

  // Animate Stage 20 Aquarium sea creatures, kelp, jellyfish & bubbles
  if (aquariumUpdater && aquariumUpdater.update) {
    aquariumUpdater.update(elapsed, dt);
  }

  // Animate & collect floating Cosmic Orbs
  for (const orb of orbs) {
    if (orb.collected) continue;
    const odx = playerPos.x - orb.worldX;
    const odz = playerPos.z - orb.worldZ;
    const od2 = odx * odx + odz * odz;
    if (od2 < 2025) orb.update(elapsed);
    if (!isGameOver && od2 < 2.4025 && Math.abs(playerPos.y - orb.baseY) < 2.2) {
      orb.collected = true;
      orb.group.visible = false;
      orbsFound++;
      totalOrbsCollectedRun++;
      if (orbCountEl) orbCountEl.textContent = String(orbsFound);
      triggerPickupFlash('yellow');
      const allFound = orbsFound >= orbs.length;
      playOrbCollectChime(allFound);
      if (allFound) {
        spawnPortal();
      } else {
        showOrbToast(`✨ Found a Cosmic Orb! (${orbsFound} / ${orbs.length})`);
      }
    }
  }

  // Animate swirling portal & advance to next stage on entry 
  if (activePortal) {
    activePortal.outerRing.rotation.z = elapsed * 1.4;
    activePortal.swirlMat.uniforms.uTime.value = elapsed;
    if (!isGameOver && Math.hypot(playerPos.x - activePortal.x, playerPos.z - activePortal.z) < 2.1) {
      if (stageNum === MAX_STAGES) {
        isGameOver = true;
        mouseLookActive = false;
        if (isLocked && document.exitPointerLock) document.exitPointerLock();
        if (victory20El) victory20El.classList.remove('hidden');
      } else if (stageNum >= FINAL_STAGE) {
        isGameOver = true;
        mouseLookActive = false;
        if (isLocked && document.exitPointerLock) document.exitPointerLock();
        if (v60StatsEl) {
          v60StatsEl.textContent = `🎉 You cleared all ${FINAL_STAGE} stages and collected ${totalOrbsCollectedRun} Cosmic Orbs!`;
        }
        if (victory60El) victory60El.classList.remove('hidden');
      } else {
        stageNum++;
        currentSeed = Math.floor(Math.random() * 900000) + 100000;
        buildVillage(currentSeed);
        showStageBanner(stageNum);
      }
    }
  }

  // Animate & collect glowing Snowball & Powerup Card pickups
  for (const sp of snowballPickups) {
    if (sp.collected) continue;
    sp.mesh.position.y = sp.baseY + Math.sin(elapsed * 2.8 + sp.phase) * 0.1;
    if (sp.powerup) {
      sp.mesh.rotation.y = elapsed * 1.4 + sp.phase;
    }
    if (sp.orbits) {
      for (const orb of sp.orbits) {
        const a = elapsed * orb.speed + orb.phase;
        orb.electron.position.set(Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0);
      }
    }
    if (!isGameOver && (playerPos.x - sp.x) ** 2 + (playerPos.z - sp.z) ** 2 < 2.25) {
      sp.collected = true;
      sp.mesh.visible = false;
      if (sp.powerup === 'triple-shot') {
        const replaced = activePowerups.powerShot || activePowerups.rapidFire || activePowerups.scatterShot;
        setWeaponPowerup('triple-shot');
        triggerPickupFlash('yellow');
        playGameSfx('portal');
        showOrbToast(
          replaced
            ? '🔱 Triple Shot equipped!'
            : '🔱 Triple Shot! (3 snowballs, uses 1 ammo — lasts this stage)'
        );
      } else if (sp.powerup === 'power-shot') {
        const replaced = activePowerups.tripleShot || activePowerups.rapidFire || activePowerups.scatterShot;
        setWeaponPowerup('power-shot');
        triggerPickupFlash('yellow');
        playGameSfx('portal');
        showOrbToast(
          replaced
            ? '⚡ Power Shot equipped!'
            : '⚡ Power Shot! (Faster, farther & 2× damage — lasts this stage)'
        );
      } else if (sp.powerup === 'rapid-fire') {
        setWeaponPowerup('rapid-fire');
        triggerPickupFlash('yellow');
        playGameSfx('portal');
        showOrbToast('🔥 Rapid Fire! Hold fire to shoot (0.25 ammo/shot!)');
      } else if (sp.powerup === 'scatter-shot') {
        setWeaponPowerup('scatter-shot');
        triggerPickupFlash('yellow');
        playGameSfx('portal');
        showOrbToast('💥 Scatter Shot! Hits burst 3 extra snowballs!');
      } else if (sp.powerup === 'speed-boost') {
        activePowerups.speedBoost = true;
        updatePowerupsUI();
        triggerPickupFlash('yellow');
        playGameSfx('portal');
        showOrbToast('💨 Speed Boost! Move 55% faster (stacks with weapon powerups!)');
      } else if (sp.powerup === 'heart') {
        lives = Math.min(MAX_LIVES, lives + 1);
        updateHeartsUI();
        triggerPickupFlash('green');
        playGameSfx('pickup');
        showOrbToast('❤️ +1 Heart!');
      } else if (sp.powerup === 'golden-heart') {
        lives = MAX_LIVES;
        updateHeartsUI();
        triggerPickupFlash('green');
        playGameSfx('portal');
        showOrbToast('💛 Golden Heart! All Lives Restored!');
      } else {
        snowballAmmo += sp.value;
        updateAmmoUI();
        triggerPickupFlash('blue');
        playGameSfx('pickup');
        if (sp.value > 1) {
          showOrbToast(`❄️ +${sp.value} Snowballs!`);
        }
      }
    }
  }

  // Update thrown snowball projectiles & enemy hits
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.life -= dt;
    p.vy -= (p.gravity || 9.5) * dt;
    p.mesh.position.x += p.vx * dt;
    p.mesh.position.y += p.vy * dt;
    p.mesh.position.z += p.vz * dt;
    // Fading trail of glowing blue snowball copies when Power Shot is active!
    if (p.isPower) {
      p.trailTimer -= dt;
      if (p.trailTimer <= 0) {
        p.trailTimer = 0.022;
        const ghostMat = new THREE.MeshBasicMaterial({
          color: '#60a5fa',
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        });
        const ghost = new THREE.Mesh(_snowballGeo, ghostMat);
        ghost.position.copy(p.mesh.position);
        const startScale = p.mesh.scale.x * 0.96;
        ghost.scale.setScalar(startScale);
        villageGroup.add(ghost);
        snowballTrails.push({ mesh: ghost, mat: ghostMat, age: 0, duration: 0.36, startScale });
      }
    }
    let remove = p.life <= 0 || p.mesh.position.y < stageGroundY - 0.03;
    if (!remove) {
      for (const e of enemies) {
        if (!e.alive) continue;
        const d = Math.hypot(p.mesh.position.x - e.x, p.mesh.position.z - e.z);
        if (d < e.radius + 0.3 && Math.abs(p.mesh.position.y - e.hitHeight) < 1.2) {
          e.hp -= (p.damage || 1);
          e.hitFlash = 0.2;
          playGameSfx('hit');
          // Scatter Shot bursts 3 secondary snowballs from the impact point!
          if (p.isScatter && !p.isScatterChild) {
            const baseAng = Math.random() * Math.PI * 2;
            for (let si = 0; si < 3; si++) {
              const sa = baseAng + (si * Math.PI * 2) / 3;
              const sm = new THREE.Mesh(_snowballGeo, _snowballPickupMat);
              sm.scale.setScalar(0.72);
              sm.position.set(p.mesh.position.x, p.mesh.position.y + 0.15, p.mesh.position.z);
              villageGroup.add(sm);
              projectiles.push({
                mesh: sm,
                vx: Math.cos(sa) * 16,
                vy: 3.6,
                vz: Math.sin(sa) * 16,
                gravity: 10.0,
                damage: 1,
                life: 1.4,
                isPower: false,
                isScatter: false,
                isScatterChild: true,
                trailTimer: 0,
              });
            }
          }
          if (e.hp <= 0) {
            e.alive = false;
            e.group.visible = false;
            // Drop any stolen present right where the raccoon was defeated!
            if (e.carryingGift) {
              const dropped = e.carryingGift;
              dropped.carriedBy = null;
              dropped.baseY = stageGroundY + 0.48;
              e.carryingGift = null;
              showOrbToast('🎁 Raccoon defeated! It dropped the gift box!');
            }
            spawnEnemyExplosion(e);
          }
          remove = true;
          break;
        }
      }
    }
    // Check thrown snowball hits against floating Gift Boxes!
    if (!remove) {
      for (const gb of giftBoxes) {
        if (gb.opened || gb.removed) continue;
        const d = Math.hypot(p.mesh.position.x - gb.x, p.mesh.position.z - gb.z);
        const midY = gb.group.position.y + gb.h * 0.5;
        if (d < gb.radius + 0.35 && Math.abs(p.mesh.position.y - midY) < gb.h * 0.65 + 0.35) {
          openGiftBox(gb);
          remove = true;
          break;
        }
      }
    }
    if (remove) {
      villageGroup.remove(p.mesh);
      projectiles.splice(i, 1);
    }
  }

  // Update fading Power Shot snowball trails
  for (let i = snowballTrails.length - 1; i >= 0; i--) {
    const tr = snowballTrails[i];
    tr.age += dt;
    const f = Math.max(0, 1 - tr.age / tr.duration);
    tr.mat.opacity = f * 0.72;
    tr.mesh.scale.setScalar(tr.startScale * (0.58 + 0.42 * f));
    if (tr.age >= tr.duration) {
      villageGroup.remove(tr.mesh);
      tr.mat.dispose();
      snowballTrails.splice(i, 1);
    }
  }

  // Animate floating Gift Boxes (bob/rotate when closed; lid tumble & fade when opened)
  for (const gb of giftBoxes) {
    if (gb.removed) continue;
    if (!gb.opened) {
      if (gb.carriedBy && gb.carriedBy.alive) {
        // Carried in front of the raccoon's chest as it runs away!
        const rc = gb.carriedBy;
        const holdDist = 0.78;
        const rotY = rc.group.rotation.y;
        gb.x = rc.x + Math.sin(rotY) * holdDist;
        gb.z = rc.z + Math.cos(rotY) * holdDist;
        gb.group.position.set(gb.x, rc.group.position.y + 0.76 + Math.abs(Math.sin(rc.runPhase)) * 0.09, gb.z);
        gb.group.rotation.y = rotY;
      } else {
        gb.group.position.y = gb.baseY + Math.sin(elapsed * 2.2 + gb.phase) * 0.14;
        gb.group.rotation.y = elapsed * 0.55 + gb.phase;
      }
    } else {
      gb.openAge += dt;
      gb.lidVy -= 11.2 * dt;
      gb.lidGroup.position.x += gb.lidVx * dt;
      gb.lidGroup.position.y += gb.lidVy * dt;
      gb.lidGroup.position.z += gb.lidVz * dt;
      gb.lidGroup.rotation.x += gb.lidSpinX * dt;
      gb.lidGroup.rotation.z += gb.lidSpinZ * dt;
      const floorLocal = stageGroundY - gb.group.position.y + 0.08;
      if (gb.lidGroup.position.y < floorLocal) {
        gb.lidGroup.position.y = floorLocal;
        gb.lidVy = Math.abs(gb.lidVy) * 0.35;
        gb.lidVx *= 0.7;
        gb.lidVz *= 0.7;
        gb.lidSpinX *= 0.65;
        gb.lidSpinZ *= 0.65;
      }
      // Fold all 4 walls smoothly outward along their bottom edges connected to the box floor
      const foldProgress = Math.min(1, gb.openAge / 0.85);
      const foldAngle = foldProgress * foldProgress * (Math.PI * 0.52);
      gb.hingeF.rotation.x = foldAngle;
      gb.hingeB.rotation.x = -foldAngle;
      gb.hingeL.rotation.z = foldAngle;
      gb.hingeR.rotation.z = -foldAngle;

      // Fade the entire falling-apart box out smoothly
      const fade = Math.max(0, 1 - gb.openAge / 1.85);
      gb.wrapMat.opacity = fade;
      gb.innerMat.opacity = fade;
      gb.ribMat.opacity = fade;
      if (gb.openAge >= 1.85) {
        gb.removed = true;
        villageGroup.remove(gb.group);
        gb.wrapMat.dispose();
        gb.innerMat.dispose();
        gb.ribMat.dispose();
      }
    }
  }

  // Animate & collect semi-translucent glass Gem Stones burst from gift boxes
  for (let i = gemPickups.length - 1; i >= 0; i--) {
    const gm = gemPickups[i];
    if (gm.collected) continue;
    if (!gm.settled) {
      gm.vy -= 10.5 * dt;
      gm.x += gm.vx * dt;
      gm.y += gm.vy * dt;
      gm.z += gm.vz * dt;
      if (gm.y <= gm.settleY) {
        gm.y = gm.settleY;
        if (Math.abs(gm.vy) > 1.2) {
          gm.vy = Math.abs(gm.vy) * 0.42;
          gm.vx *= 0.58;
          gm.vz *= 0.58;
        } else {
          gm.settled = true;
        }
      }
      gm.mesh.position.set(gm.x, gm.y, gm.z);
    } else {
      gm.mesh.position.y = gm.settleY + Math.sin(elapsed * 3.1 + gm.phase) * 0.12;
    }
    gm.mesh.rotation.y = elapsed * 1.9 + gm.phase;
    if (!isGameOver && Math.hypot(playerPos.x - gm.x, playerPos.z - gm.z) < 1.65) {
      gm.collected = true;
      villageGroup.remove(gm.mesh);
      gm.mesh.material.dispose();
      gemCount++;
      updateGemsUI();
      triggerPickupFlash('white');
      playGameSfx('pickup');
      showOrbToast(`💎 +1 Gem! (${gemCount} collected)`);
      gemPickups.splice(i, 1);
    }
  }

  // Update enemy explosions (bouncing fading body parts over 5s + light particle burst)
  for (let i = explosions.length - 1; i >= 0; i--) {
    const ex = explosions[i];
    ex.age += dt;
    const fade = Math.max(0, 1 - ex.age / ex.duration);

    if (ex.raccoon && !updateRaccoonDefeat(ex.raccoon, ex.age, dt)) ex.raccoon = null;
    for (const part of ex.parts) {
      part.vy -= 11.5 * dt;
      part.mesh.position.x += part.vx * dt;
      part.mesh.position.y += part.vy * dt;
      part.mesh.position.z += part.vz * dt;
      part.mesh.rotation.x += part.vrx * dt;
      part.mesh.rotation.y += part.vry * dt;
      part.mesh.rotation.z += part.vrz * dt;

      if (part.mesh.position.y <= part.floorY) {
        part.mesh.position.y = part.floorY;
        part.vy = Math.abs(part.vy) * 0.42;
        if (part.vy < 0.35) part.vy = 0;
        part.vx *= 0.72;
        part.vz *= 0.72;
        part.vrx *= 0.68;
        part.vry *= 0.68;
        part.vrz *= 0.68;
      }
    }
    for (const m of ex.clonedMats) {
      m.opacity = fade;
    }

    // Light particles burst & settle
    for (let s = 0; s < ex.sparkVel.length; s++) {
      const v = ex.sparkVel[s];
      v.vy -= 5.2 * dt;
      ex.sparkPos[s * 3] += v.vx * dt;
      const ny = ex.sparkPos[s * 3 + 1] + v.vy * dt;
      if (ny <= stageGroundY + 0.08) {
        ex.sparkPos[s * 3 + 1] = stageGroundY + 0.08;
        v.vy = Math.abs(v.vy) * 0.35;
        v.vx *= 0.78;
        v.vz *= 0.78;
      } else {
        ex.sparkPos[s * 3 + 1] = ny;
      }
      ex.sparkPos[s * 3 + 2] += v.vz * dt;
    }
    ex.sparkGeo.attributes.position.needsUpdate = true;
    ex.sparkMat.opacity = Math.max(0, 1 - ex.age / 2.6);

    if (ex.age >= ex.duration) {
      for (const part of ex.parts) villageGroup.remove(part.mesh);
      for (const m of ex.clonedMats) m.dispose();
      villageGroup.remove(ex.sparkPts);
      ex.sparkGeo.dispose();
      ex.sparkMat.dispose();
      explosions.splice(i, 1);
    }
  }

  // Scroll the shared robot tank tread texture continuously
  if (_robotTreadTex) {
    _robotTreadTex.offset.y = (_robotTreadTex.offset.y - dt * 2.8) % 1;
  }

  // Update enemies (Evil Robots wander & bounce; Evil Snowmen chase within range)
  for (const e of enemies) {
    if (!e.alive) continue;
    // Animate tank-tread robot wheels & blinking red/green antenna light
    // Animate blinking top light on shooting robot
    if (e.kind === 'shooterRobot' && e.antMat) {
      const isGreen = Math.sin(elapsed * 6.8 + e.blinkPhase) >= 0;
      const hex = isGreen ? 0x22c55e : 0xef4444;
      e.antMat.color.setHex(hex);
      e.antMat.emissive.setHex(hex);
    }
    if (e.kind === 'robot') {
      if (e.wheels) {
        for (const wh of e.wheels) wh.rotation.x += dt * 7.2;
      }
      if (e.antMat) {
        const isGreen = Math.sin(elapsed * 6.8 + e.blinkPhase) >= 0;
        const hex = isGreen ? 0x22c55e : 0xef4444;
        e.antMat.color.setHex(hex);
        e.antMat.emissive.setHex(hex);
      }
    }
    if (e.hitFlash > 0) {
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.group.scale.setScalar(1 + e.hitFlash * 0.45);
    } else if (e.group.scale.x !== 1) {
      e.group.scale.setScalar(1);
    }

    const toPlayerX = playerPos.x - e.x;
    const toPlayerZ = playerPos.z - e.z;
    const distToPlayer = Math.hypot(toPlayerX, toPlayerZ);
    const canSeePlayer = !isGameOver && distToPlayer < 26 && hasLineOfSight(e.x, e.z, playerPos.x, playerPos.z);

    let moveSpeed = e.speed;
    if (e.kind === 'raccoon') {
      if (e.carryingGift) {
        // Run AWAY from the player with the stolen present!
        moveSpeed = e.runSpeed;
        const awayLen = Math.max(0.01, distToPlayer);
        if (distToPlayer < 22 && canSeePlayer) {
          e.vx = -toPlayerX / awayLen;
          e.vz = -toPlayerZ / awayLen;
        } else {
          e.dirTimer -= dt;
          if (e.dirTimer <= 0) {
            const ang = Math.random() * Math.PI * 2;
            e.vx = Math.cos(ang);
            e.vz = Math.sin(ang);
            e.dirTimer = 1.6 + Math.random() * 1.4;
          }
        }
      } else {
        // Wander randomly like the Evil Robot; grab any unopened gift box it gets close to!
        for (const gb of giftBoxes) {
          if (gb.opened || gb.removed || gb.carriedBy) continue;
          const gd = Math.hypot(gb.x - e.x, gb.z - e.z);
          if (gd < 2.25) {
            gb.carriedBy = e;
            e.carryingGift = gb;
            showOrbToast('🦝 A raccoon grabbed a gift box! Stop it!');
            break;
          }
        }
        e.dirTimer -= dt;
        if (e.dirTimer <= 0) {
          const ang = Math.random() * Math.PI * 2;
          e.vx = Math.cos(ang);
          e.vz = Math.sin(ang);
          e.dirTimer = 2.0 + Math.random() * 2.5;
        }
      }

      e.runPhase += dt * (e.carryingGift ? 14.5 : 10.5);
      poseRaccoon(e.model, e.runPhase, !!e.carryingGift);
    } else if (e.kind === 'shooterRobot') {
      if (e.shootState === 'moving') {
        if (distToPlayer < 22 && canSeePlayer) {
          e.shootState = 'aiming';
          e.shootTimer = 2.0; // Stop for 2 seconds before firing!
          moveSpeed = 0;
          e.vx = toPlayerX / Math.max(0.01, distToPlayer);
          e.vz = toPlayerZ / Math.max(0.01, distToPlayer);
        } else {
          e.dirTimer -= dt;
          if (e.dirTimer <= 0) {
            const ang = Math.random() * Math.PI * 2;
            e.vx = Math.cos(ang);
            e.vz = Math.sin(ang);
            e.dirTimer = 2.0 + Math.random() * 2.5;
          }
        }
      } else if (e.shootState === 'aiming') {
        moveSpeed = 0;
        e.vx = toPlayerX / Math.max(0.01, distToPlayer);
        e.vz = toPlayerZ / Math.max(0.01, distToPlayer);
        e.shootTimer -= dt;
        if (e.shootTimer <= 0) {
          if (canSeePlayer) {
            launchEnemyArcProjectile(e.x, 0.8 + (isBoardwalkStage ? BOARDWALK_DECK_Y : 0), e.z, playerPos.x, playerPos.y - 0.35, playerPos.z, '#ef4444');
          }
          e.shootState = 'cooldown';
          e.shootTimer = 2.0; // Stay still for 2 seconds after firing!
        }
      } else if (e.shootState === 'cooldown') {
        moveSpeed = 0;
        e.shootTimer -= dt;
        if (e.shootTimer <= 0) {
          e.shootState = 'moving';
          const ang = Math.random() * Math.PI * 2;
          e.vx = Math.cos(ang);
          e.vz = Math.sin(ang);
          e.dirTimer = 2.0 + Math.random() * 2.0;
        }
      }
    } else if (e.kind === 'shooterSnowman') {
      if (distToPlayer < 24 && distToPlayer > 0.1 && canSeePlayer) {
        e.vx = toPlayerX / distToPlayer;
        e.vz = toPlayerZ / distToPlayer;
        moveSpeed = e.chaseSpeed * 0.82;
        e.shootCooldown -= dt;
        if (e.launchAnim > 0) {
          e.launchAnim = Math.max(0, e.launchAnim - dt * 2.5);
          e.armPivot.rotation.x = Math.sin(e.launchAnim * Math.PI) * 1.35;
        } else {
          e.armPivot.rotation.x = 0;
        }
        if (e.shootCooldown <= 0) {
          e.launchAnim = 1.0;
          launchEnemyArcProjectile(e.x, 2.2 + (isBoardwalkStage ? BOARDWALK_DECK_Y : 0), e.z, playerPos.x, playerPos.y - 0.25, playerPos.z, '#bae6fd');
          e.shootCooldown = 3.2;
        }
      } else {
        e.dirTimer -= dt;
        if (e.dirTimer <= 0) {
          const ang = Math.random() * Math.PI * 2;
          e.vx = Math.cos(ang);
          e.vz = Math.sin(ang);
          e.dirTimer = 2.0 + Math.random() * 2.5;
        }
      }
    } else if (e.kind === 'snowman' && e.wanderTimer > 0) {
      e.wanderTimer = Math.max(0, e.wanderTimer - dt);
      e.dirTimer -= dt;
      if (e.dirTimer <= 0) {
        const ang = Math.random() * Math.PI * 2;
        e.vx = Math.cos(ang);
        e.vz = Math.sin(ang);
        e.dirTimer = 1.0 + Math.random() * 1.1;
      }
    } else if (e.kind === 'snowman' && distToPlayer < 14 && distToPlayer > 0.1 && canSeePlayer) {
      e.vx = toPlayerX / distToPlayer;
      e.vz = toPlayerZ / distToPlayer;
      moveSpeed = e.chaseSpeed;
    } else {
      e.dirTimer -= dt;
      if (e.dirTimer <= 0) {
        const ang = Math.random() * Math.PI * 2;
        e.vx = Math.cos(ang);
        e.vz = Math.sin(ang);
        e.dirTimer = 2.0 + Math.random() * 2.5;
      }
    }

    const nx = e.x + e.vx * moveSpeed * dt;
    const nz = e.z + e.vz * moveSpeed * dt;
    if (isEnemyBlocked(nx, nz, e.x, e.z)) {
      const ang = Math.random() * Math.PI * 2;
      e.vx = Math.cos(ang);
      e.vz = Math.sin(ang);
      e.dirTimer = 1.5 + Math.random() * 2.0;
    } else {
      e.x = nx;
      e.z = nz;
      e.group.position.set(e.x, isBoardwalkStage ? getBoardwalkFloorY(e.x, e.z, BOARDWALK_DECK_Y) : 0, e.z);
      e.group.rotation.y = Math.atan2(e.vx, e.vz);
    }

    if (!isGameOver && playerPos.y < stageGroundY + 2.9 && distToPlayer < e.radius + PLAYER_RADIUS + 0.25) {
      damagePlayer();
      if (e.kind === 'snowman') {
        // Reverse away from player first, then wander randomly like a robot for ~3 seconds
        if (Math.hypot(e.vx, e.vz) > 0.05) {
          e.vx = -e.vx;
          e.vz = -e.vz;
        } else {
          const awayLen = Math.max(0.01, distToPlayer);
          e.vx = -toPlayerX / awayLen;
          e.vz = -toPlayerZ / awayLen;
        }
        e.wanderTimer = 3.0;
        e.dirTimer = 1.1 + Math.random() * 0.5;
      }
    }
  }

  // Update arcing enemy projectiles (red robot balls & catapult snowballs)
  for (let i = enemyProjectiles.length - 1; i >= 0; i--) {
    const ep = enemyProjectiles[i];
    ep.life -= dt;
    ep.vy -= ep.gravity * dt;
    ep.mesh.position.x += ep.vx * dt;
    ep.mesh.position.y += ep.vy * dt;
    ep.mesh.position.z += ep.vz * dt;
    const hitWall = isWallBlockingRay(ep.mesh.position.x, ep.mesh.position.z);
    const hitPlayer =
      !hitWall &&
      !isGameOver &&
      Math.hypot(ep.mesh.position.x - playerPos.x, ep.mesh.position.z - playerPos.z) < PLAYER_RADIUS + 0.35 &&
      Math.abs(ep.mesh.position.y - (playerPos.y - 0.45)) < 1.1;
    if (hitPlayer) {
      damagePlayer();
    }
    if (hitWall || hitPlayer || ep.life <= 0 || ep.mesh.position.y < stageGroundY - 0.2) {
      villageGroup.remove(ep.mesh);
      ep.mat.dispose();
      enemyProjectiles.splice(i, 1);
    }
  }

  // Falling snow or rain
  if (snowPoints.visible) {
    const sArr = snowGeo.attributes.position.array;
    for (let i = 0; i < SNOW_COUNT; i++) {
      const yi = i * 3 + 1;
      let y = sArr[yi] - snowSpeeds[i] * dt;
      if (y < snowFloor[i]) y = Math.max(SNOW_TOP, snowFloor[i]);
      sArr[yi] = y;
    }
    snowGeo.attributes.position.needsUpdate = true;
  }
  if (rainLines.visible) {
    const rArr = rainGeo.attributes.position.array;
    for (let i = 0; i < RAIN_COUNT; i++) {
      const i6 = i * 6;
      let y = rArr[i6 + 1] - rainSpeeds[i] * dt;
      if (y < rainFloor[i]) y = Math.max(RAIN_TOP, rainFloor[i]);
      rArr[i6 + 1] = y;
      rArr[i6 + 4] = y - RAIN_LEN;
    }
    rainGeo.attributes.position.needsUpdate = true;
  }

  renderMinimap();
  updateAdaptiveResolution(frameTime);
  renderer.render(scene, camera);
}

animate();
