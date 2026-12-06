/**
 * Default Settings for the 3D Christmas Tree Simulator.
 * Edit any value below to change the initial startup configuration.
 */
export const DEFAULTS = {
  // Tree
  species: 'fraser-fir', // 'fraser-fir' | 'blue-spruce' | 'douglas-fir' | 'scots-pine'
  colorPreset: 'classic-green', // 'classic-green' | 'blue-spruce' | 'deep-emerald' | 'frosted' | 'flocked-white' | 'midnight-pine' | 'multi-branch' | 'multi-needle'
  multiColors: [
    '#2d6a3e', // Forest Green
    '#2563eb', // Royal Blue
    '#9333ea', // Purple
    '#dc2626', // Crimson Red
    '#eab308', // Gold
    '#cbd5e1', // Silver
  ],
  seed: 2026,
  presentsSeed: 2026,
  trainSeed: 2026,

  // Decorations
  topperType: 'star', // 'star' | 'finial' | 'snowflake' | 'waterfall' | 'bow' | 'none'
  topperGlow: 100, // 0..200 (%)
  garlandStyle: 'none', // 'none' | 'gold-tinsel' | 'silver-tinsel' | 'red-gold-beads' | 'popcorn-cranberry'
  skirtStyle: 'red-velvet', // 'red-velvet' | 'white-fur' | 'tartan' | 'burlap' | 'none'
  ornBalls: true,
  ornCanes: false,
  ornRibbons: false,
  ornSnowflakes: false,
  ornLetters: false,
  ornCosmic: false,
  ornPortraits: false,
  ornTeardrops: false,

  // Lights
  lightsEnabled: true,
  lightType: 'mini', // 'mini' | 'c9'
  lightPalette: 'multicolor', // 'warm-white' | 'multicolor' | 'ice-blue' | 'red-green' | 'candy-cane'
  lightEffect: 'twinkle', // 'steady' | 'twinkle' | 'sparkle' | 'chase'
  lightDensity: 100, // 40..160 (%)
  lightGlow: 100, // 20..200 (%)

  // Scene & Special Effects
  presentsEnabled: true,
  trainEnabled: false,
  snowEnabled: true,
  autoRotate: false,
  fireEnabled: false,
  roomLight: 25, // 0..100

  // Detail & Performance
  detail: 'high', // 'low' | 'medium' | 'high' | 'ultra'
  bloomEnabled: true,
  shadowsEnabled: true,
  advancedLighting: false,

  // View Panel
  viewMode: 'free-roam', // 'free-roam' | 'train' | 'coaster' | 'cinematic'
  cinematicDuration: 6.5, // seconds per shot: 4 | 6.5 | 10 | 15 | 20
  cinematicShowLowUpward: true,
  cinematicShowDetailPan: true,
  cinematicShowWideOrbit: true,
  cinematicShowTrain: true,
  cinematicShowCoaster: true,

  // Christmas Village
  villageEnabled: false,
  villageSeed: 2026,
  villageHeight: 0.75, // 0.25..2.20 (m)
  villageDistance: 2.6, // 2.20..4.00 (m)
  villageWidth: 'narrow', // 'narrow' | 'wide' | 'extra-wide'
  villageSurface: 'snow', // 'wood' | 'grass' | 'snow'
  villageBuildingTheme: 'default', // 'default' | 'frosted-glass' | 'clear-glass'
  villageTreeTheme: 'default', // 'default' | 'frosted-glass' | 'clear-glass'
  villageLightTheme: 'default', // 'default' | 'solid-colored' | 'fading-colored'
  villageHouses: true,
  villageTwoStory: false,
  villageShops: false,
  villageFountains: false,
  villageTrees: true,
  villageLamps: true,
  villageTrain: false,
  villageTunnel: false,
  villageCoaster: false,
  coasterHills: true,
  coasterLoops: true,
  coasterCorkscrews: true,
  coasterTurns: true,
  coasterHelix: false,

  // Background
  backgroundType: 'default', // 'default' | 'mountain-vista' | 'forest-escape' | 'cozy-room' | 'cozy-room-2' | 'waffle-domicile' | 'gradient'
  backgroundSeed: 2026,
  backgroundDistance: 16, // 8..36 (m) flat clearing radius
  backgroundTimeOfDay: 'sunset', // 'dawn' | 'day' | 'sunset' | 'night'
  backgroundWeather: 'clear', // 'clear' | 'cloudy' | 'foggy' | 'snowy'
  backgroundGradient: 'aurora', // 'aurora' | 'sunset-glow' | 'winter-frost' | 'cozy-hearth' | 'midnight-sky'
  backgroundGradientSurface: 'reflective', // 'reflective' | 'snow' | 'grass' | 'wood' | 'stone' | 'gradient-match' | 'studio'
  forestStyle: 'sparse', // 'sparse' | 'deep'
  forestRocks: true,
  forestLogs: true,
  forestStumps: true,
  forestFerns: true,
  forestSunbeams: true,
  roomFireplace: true,
  roomFurniture: true,
  roomBookshelves: true,
  roomWindow: true,
  roomLamps: true,
  roomTwoStory: true,
  roomDog: true,
  roomPlant: true,
  roomOutsideMountains: true,
  roomOutsideTrees: true,
};
