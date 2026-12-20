/**
 * ABYSSAL STATION IX — Master Spatial, Material & Lighting Specification
 * Single source of truth for all procedural 3D modules.
 * Coordinate system: +X East, +Z South, +Y Up (meters).
 * Reference depth datum Y = 0 corresponds to -3,840m below sea level.
 */

export const PALETTE = {
  // Deep ocean water & fog — no sunlight, cold deep cyan-blue to abyssal black
  waterZenith: 0x000308,
  waterMid: 0x020c15,
  waterHorizon: 0x041724,
  fogColor: 0x03111c,
  fogDensity: 0.0078,

  // Seabed rock plateau & sediment (deep cyan-grey slate & basalt)
  rockDark: 0x101a21,
  rockMid: 0x1b2b34,
  rockLight: 0x293e4a,
  siltBase: 0x182730,
  plinthMetal: 0x0d151b,
  plinthTrim: 0x264454,

  // Industrial structures — clean marine white, gunmetal titanium, safety orange
  hullWhite: 0xdce4ea,
  hullLightGrey: 0xb9c7d1,
  hullMidGrey: 0x677987,
  titaniumDark: 0x222e37,
  titaniumFrame: 0x344450,
  industrialOrange: 0xe8611a,
  industrialOrangeBright: 0xf47a2a,
  industrialOrangeDark: 0xa83e0c,
  hazardYellow: 0xd99b26,

  // Lighting accents — cool-white searchlights, warm amber interiors, subtle cyan bounce
  searchlightWhite: 0xdcf4ff,
  searchlightBeam: 0x8ad9ff,
  interiorAmber: 0xff9a44,
  interiorWarm: 0xffb86b,
  weldingBlue: 0x9ceeff,
  weldingSpark: 0xffb35c,
  sonarCyan: 0x38e8ff,
  statusGreen: 0x34d399,
  statusRed: 0xff4d3d,
  bioCyan: 0x4ef2ff,
  bioBlue: 0x5aa8ff,
  ventGlow: 0xe85a1c,
};

export const PADS = {
  // Pad A: Central Command & Research Habitat Terrace
  mainBase: {
    x: -4.0,
    z: -3.5,
    y: 1.8,
    radius: 11.2,
  },
  // Pad B: East Heavy Construction Platform
  construction: {
    x: 17.0,
    z: 2.0,
    y: 0.4,
    minX: 7.2,
    maxX: 26.8,
    minZ: -10.2,
    maxZ: 14.2,
    pit: {
      x: 17.5,
      z: 6.2,
      rx: 4.5,
      rz: 3.9,
      floorY: -1.8,
    },
    crane: {
      railLeftX: 10.2,
      railRightX: 24.4,
      railMinZ: -8.6,
      railMaxZ: 12.6,
      deckY: 0.4,
      topY: 14.8,
    },
    drill: {
      x: 19.3,
      z: 7.4,
      y: 0.4,
    },
    junctionDrop: {
      x: 15.2,
      z: 4.4,
      floorY: -1.8,
    },
    arm1: { x: 12.6, z: 5.0, y: 0.4 },
    arm2: { x: 15.8, z: 10.6, y: 0.4 },
  },
  // Pad C: South-West Submarine Moonpool & Drydock Berth
  subDock: {
    x: -14.5,
    z: 13.5,
    y: 0.2,
    basin: {
      x: -15.0,
      z: 16.5,
      rx: 5.4,
      rz: 7.8,
      floorY: -4.2,
    },
    subHome: {
      x: -14.8,
      y: 0.75,
      z: 15.0,
      yaw: -0.26, // Points South-Southwest out of the carved rock trench
    },
  },
  // Pad D: North-West Geothermal Power & Comms Ridge
  geothermal: {
    x: -19.2,
    z: -14.2,
    y: 3.6,
    radius: 8.2,
    tower1: { x: -17.6, z: -14.6, y: 3.6 },
    tower2: { x: -22.2, z: -12.6, y: 3.6 },
    ventTrench: {
      x1: -26.5,
      z1: -6.0,
      x2: -13.5,
      z2: -22.5,
      floorY: -1.1,
    },
  },
  // Pad E: South-East Saturation Diver Airlock & Subsea Manifold Yard
  diverYard: {
    x: 2.0,
    z: 14.5,
    y: -0.2,
    radius: 6.8,
    airlockExit: { x: 4.8, y: 0.85, z: 14.4 },
    manifold: { x: 6.4, y: -0.2, z: 16.2 },
    rovPad: { x: -3.2, y: -0.2, z: 17.2 },
  },
};

// Shared deterministic hash / smooth noise for terrain & scatter placement
function hash2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x, z, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  let sum = 0;
  for (let i = 0; i < octaves; i++) {
    val += amp * (valueNoise2D(x * freq, z * freq) * 2 - 1);
    sum += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  return val / sum;
}

export function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Signed radial boundary distance of the sculptural seabed rock plateau.
 * Returns <= 1.0 inside the plateau top rim, > 1.0 outside on the cliff skirt.
 */
export function getPlateauNormRadius(x, z) {
  const ang = Math.atan2(z, x);
  const crag =
    0.055 * Math.sin(ang * 3.0 + 0.6) +
    0.042 * Math.cos(ang * 5.0 - 0.9) +
    0.028 * Math.sin(ang * 8.0 + 1.4) +
    0.022 * fbm2D(x * 0.08, z * 0.08, 2);
  const rx = 36.2 * (1 + crag);
  const rz = 31.2 * (1 + crag);
  return Math.hypot(x / rx, z / rz);
}

/**
 * Distance from point (x, z) to line segment (x1, z1)-(x2, z2)
 */
function distToSegment(x, z, x1, z1, x2, z2) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / lenSq));
  return Math.hypot(x - (x1 + t * dx), z - (z1 + t * dz));
}

/**
 * Deterministic seabed rock plateau surface elevation Y(x, z).
 * Used identically by terrain mesh generation and every structure / prop grounding call.
 */
export function getTerrainHeight(x, z) {
  const nr = getPlateauNormRadius(x, z);

  // Base rolling basalt mesa with terraced stratification
  const macro = fbm2D(x * 0.045 + 1.3, z * 0.045 - 0.7, 4) * 2.4;
  const ridge = Math.abs(fbm2D(x * 0.09 - 2.1, z * 0.09 + 1.4, 3)) * 1.4;
  const micro = fbm2D(x * 0.25, z * 0.25, 2) * 0.35;

  // Higher natural relief toward North-West back-drop, sloping subtly South-East
  const slopeBias = (-x * 0.032 - z * 0.048) + 0.55;
  let h = 0.3 + slopeBias + macro + ridge * 0.65 + micro;

  // Subtle rock shelf terracing (geological strata feel)
  const terraceStep = 1.15;
  const tPhase = h / terraceStep;
  const terraced = (Math.floor(tPhase) + smoothstep(0.18, 0.82, tPhase - Math.floor(tPhase))) * terraceStep;
  h = h * 0.55 + terraced * 0.45;

  // Natural dramatic backdrop crag along North edge (behind Main Base & Construction Yard)
  const northRidgeDist = distToSegment(x, z, -8, -23, 18, -21);
  const northRidge = (1 - smoothstep(2.0, 11.0, northRidgeDist)) * (4.4 + fbm2D(x * 0.14, z * 0.14, 3) * 1.8);
  h += northRidge;

  // --- Blend engineered flat pads cleanly into the rock ---

  // Pad A: Main Base (-4, -3.5) -> Y = 1.8
  const dA = Math.hypot(x - PADS.mainBase.x, z - PADS.mainBase.z);
  const wA = 1 - smoothstep(PADS.mainBase.radius - 1.2, PADS.mainBase.radius + 4.8, dA);
  h = h * (1 - wA) + PADS.mainBase.y * wA;

  // Pad B: East Construction Platform (rounded rectangle) -> Y = 0.4
  const bCx = (PADS.construction.minX + PADS.construction.maxX) * 0.5;
  const bCz = (PADS.construction.minZ + PADS.construction.maxZ) * 0.5;
  const bHx = (PADS.construction.maxX - PADS.construction.minX) * 0.5;
  const bHz = (PADS.construction.maxZ - PADS.construction.minZ) * 0.5;
  const qx = Math.max(0, Math.abs(x - bCx) - bHx);
  const qz = Math.max(0, Math.abs(z - bCz) - bHz);
  const dB = Math.hypot(qx, qz);
  const wB = 1 - smoothstep(0.0, 4.6, dB);
  h = h * (1 - wB) + PADS.construction.y * wB;

  // Pad B Excavation Pit carved down to Y = -1.8
  const pit = PADS.construction.pit;
  const dPit = Math.hypot((x - pit.x) / pit.rx, (z - pit.z) / pit.rz);
  const wPit = 1 - smoothstep(0.68, 1.15, dPit);
  h = h * (1 - wPit) + pit.floorY * wPit;

  // Pad D: North-West Geothermal Ridge (-19.2, -14.2) -> Y = 3.6
  const dD = Math.hypot(x - PADS.geothermal.x, z - PADS.geothermal.z);
  const wD = 1 - smoothstep(PADS.geothermal.radius - 1.5, PADS.geothermal.radius + 4.5, dD);
  h = h * (1 - wD) + PADS.geothermal.y * wD;

  // Hydrothermal Vent Fissure Trench behind/beside Pad D
  const vt = PADS.geothermal.ventTrench;
  const dVt = distToSegment(x, z, vt.x1, vt.z1, vt.x2, vt.z2);
  const wVt = 1 - smoothstep(1.2, 4.4, dVt);
  h = h * (1 - wVt) + (vt.floorY + micro * 0.4) * wVt;

  // Pad E: South-East Diver Airlock & Manifold Yard (2.0, 14.5) -> Y = -0.2
  const dE = Math.hypot(x - PADS.diverYard.x, z - PADS.diverYard.z);
  const wE = 1 - smoothstep(PADS.diverYard.radius - 0.8, PADS.diverYard.radius + 4.2, dE);
  h = h * (1 - wE) + PADS.diverYard.y * wE;

  // ROV Pad subtle flat shelf at (-3.2, 17.2) -> Y = -0.2
  const dRov = Math.hypot(x - PADS.diverYard.rovPad.x, z - PADS.diverYard.rovPad.z);
  const wRov = 1 - smoothstep(2.6, 5.2, dRov);
  h = h * (1 - wRov) + PADS.diverYard.rovPad.y * wRov;

  // Pad C: Submarine Dock Piers -> Y = 0.2
  const dC = Math.hypot((x - PADS.subDock.x) / 10.5, (z - PADS.subDock.z) / 8.5);
  const wC = 1 - smoothstep(0.68, 1.18, dC);
  h = h * (1 - wC) + PADS.subDock.y * wC;

  // Pad C Submarine Launch Basin Trench carved down to Y = -4.2 and opening South-West!
  const bs = PADS.subDock.basin;
  const cosY = Math.cos(0.26);
  const sinY = Math.sin(0.26);
  const lx = (x - bs.x) * cosY + (z - bs.z) * sinY;
  const lz = -(x - bs.x) * sinY + (z - bs.z) * cosY;
  // Open-ended channel toward +lz (South-West exit)
  const bx = Math.abs(lx) / 4.2;
  const bz = lz < 0 ? Math.abs(lz) / 5.2 : Math.max(0, (lz - 14.0) / 5.0);
  const dBasin = Math.hypot(bx, bz);
  const wBasin = 1 - smoothstep(0.72, 1.18, dBasin);
  h = h * (1 - wBasin) + bs.floorY * wBasin;

  // Outer Plateau Cliff Rim drop-off down to architectural plinth base (Y = -10.5)
  const rimDrop = smoothstep(0.84, 1.0, nr);
  const cliffNoise = fbm2D(x * 0.16 + 4.2, z * 0.16 - 3.1, 3) * 1.1 * (1 - rimDrop * 0.7);
  const edgeTarget = -10.5;
  h = h * (1 - rimDrop) + edgeTarget * rimDrop + cliffNoise * rimDrop * (1 - rimDrop) * 3.0;

  return h;
}

export const CAMERA_PRESETS = {
  overview: {
    label: '全景总览',
    code: 'CAM-01',
    pos: [48.5, 29.0, 49.5],
    target: [0.0, 1.8, 1.5],
  },
  mainBase: {
    label: '核心主舱',
    code: 'CAM-02',
    pos: [12.5, 13.5, 16.5],
    target: [-4.0, 5.2, -3.5],
  },
  construction: {
    label: '施工平台',
    code: 'CAM-03',
    pos: [32.0, 14.5, 20.5],
    target: [16.5, 3.8, 4.8],
  },
  subDock: {
    label: '潜艇船坞',
    code: 'CAM-04',
    pos: [-32.0, 11.0, 33.5],
    target: [-14.8, 1.2, 15.2],
  },
  diverOps: {
    label: '潜水作业',
    code: 'CAM-05',
    pos: [14.5, 7.6, 25.0],
    target: [5.0, 1.0, 13.8],
  },
  geothermal: {
    label: '地热岩脊',
    code: 'CAM-06',
    pos: [-36.5, 15.5, -24.5],
    target: [-17.5, 5.0, -12.5],
  },
  topDown: {
    label: '战略俯视',
    code: 'CAM-07',
    pos: [4.0, 62.0, 26.0],
    target: [0.0, 1.0, 1.0],
  },
  lowHero: {
    label: '海底仰视',
    code: 'CAM-08',
    pos: [-29.0, 5.2, 36.0],
    target: [2.0, 6.5, 1.0],
  },
};

export const LIGHTING_MODES = [
  {
    id: 'standard',
    label: '标准作业照明',
    searchlightMult: 1.0,
    interiorMult: 1.0,
    ambientMult: 1.0,
    fogDensity: 0.0076,
    alertFlash: false,
  },
  {
    id: 'flood',
    label: '全域强光探照',
    searchlightMult: 1.65,
    interiorMult: 1.15,
    ambientMult: 1.35,
    fogDensity: 0.0064,
    alertFlash: false,
  },
  {
    id: 'abyssal',
    label: '深渊暗夜模式',
    searchlightMult: 1.25,
    interiorMult: 1.35,
    ambientMult: 0.45,
    fogDensity: 0.0092,
    alertFlash: false,
  },
  {
    id: 'alert',
    label: '警戒橙光演练',
    searchlightMult: 0.85,
    interiorMult: 1.45,
    ambientMult: 0.72,
    fogDensity: 0.0082,
    alertFlash: true,
  },
];
