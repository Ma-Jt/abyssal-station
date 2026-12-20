import * as THREE from 'three';
import {
  PALETTE,
  PADS,
  fbm2D,
  smoothstep,
  getPlateauNormRadius,
  getTerrainHeight,
} from '../config.js';
import {
  createAbyssalDomeMaterial,
  createSonarPulseMaterial,
  createCausticPoolMaterial,
} from '../shaders.js';

/**
 * ABYSSAL STATION IX — Sculpted Seabed Rock Plateau, Architectural Diorama Plinth,
 * Hydrothermal Vent Field, and Deep-Ocean Underwater Atmosphere.
 */

// Deterministic PRNG so geological scatter and particle seeding never shift across runs
function createSeededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function distToSegment2D(x, z, x1, z1, x2, z2) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / lenSq));
  return Math.hypot(x - (x1 + t * dx), z - (z1 + t * dz));
}

/**
 * Solves exact polar point (x, z) along ray `ang` such that
 * getPlateauNormRadius(x, z) === targetR to ~1e-10 precision.
 */
function solvePolarPoint(ang, targetR) {
  if (targetR <= 1e-6) return { x: 0, z: 0 };
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const crag0 =
    0.055 * Math.sin(ang * 3.0 + 0.6) +
    0.042 * Math.cos(ang * 5.0 - 0.9) +
    0.028 * Math.sin(ang * 8.0 + 1.4);
  const baseEllip = 1.0 / Math.hypot(c / 36.2, s / 31.2);
  let dist = targetR * baseEllip * (1.0 + crag0);
  for (let iter = 0; iter < 7; iter++) {
    const cur = getPlateauNormRadius(dist * c, dist * s);
    if (cur > 1e-6) {
      dist *= targetR / cur;
    }
  }
  return { x: dist * c, z: dist * s };
}

/**
 * Computes calibrated linear RGB vertex color multipliers for materials.rockSeabed
 * (whose base albedo texture is deep cyan-grey #1b2b34).
 * Calibrating relative to #1b2b34 ensures crisp geological contrast without crushing to black.
 */
function computeGeologicalVertexColor(x, y, z, ny, nr, outColor) {
  // Natural deep cyan-grey basalt baseline (#1a2b34 -> #2b414d)
  const macroVar = fbm2D(x * 0.08 + 5.1, z * 0.08 - 3.7, 3);
  const microVar = fbm2D(x * 0.24 - 1.9, z * 0.24 + 2.3, 2);

  let r = 1.18 + macroVar * 0.28 + microVar * 0.14;
  let g = 1.24 + macroVar * 0.28 + microVar * 0.14;
  let b = 1.28 + macroVar * 0.26 + microVar * 0.14;

  // Paler slate sediment (#2e4450) on flat engineering pads & horizontal rock terraces
  const flatness = smoothstep(0.76, 0.96, ny);
  const aboveCliff = smoothstep(-2.4, 0.2, y);
  const terraceBlend = flatness * aboveCliff * (1.0 - smoothstep(0.80, 0.90, nr));
  r = THREE.MathUtils.lerp(r, 1.76 + microVar * 0.14, terraceBlend * 0.72);
  g = THREE.MathUtils.lerp(g, 1.76 + microVar * 0.14, terraceBlend * 0.72);
  b = THREE.MathUtils.lerp(b, 1.74 + microVar * 0.12, terraceBlend * 0.72);

  // Subtle highlight along craggy elevated North backdrop ridges
  if (y > 2.6) {
    const ridgeBoost = smoothstep(2.6, 6.8, y) * (0.5 + 0.5 * smoothstep(0.4, 0.9, ny));
    r += ridgeBoost * 0.34;
    g += ridgeBoost * 0.36;
    b += ridgeBoost * 0.38;
  }

  // Dark stratified horizontal rock bands along steep cliff edges (y < -1.5 or steep slopes)
  const cliffFactor = Math.max(smoothstep(-1.0, -3.2, y), 1.0 - smoothstep(0.35, 0.72, ny));
  if (cliffFactor > 0.01) {
    const warp = fbm2D(x * 0.11, z * 0.11, 2) * 1.4;
    const strata1 = Math.sin((y + warp * 0.45) * 2.85);
    const strata2 = Math.cos((y - warp * 0.25) * 6.4);
    const band = 0.5 + 0.36 * strata1 + 0.14 * strata2; // 0..1
    const depthDarken = 1.0 - smoothstep(-2.5, -11.8, y) * 0.48;
    const sr = (0.48 + band * 0.76) * depthDarken;
    const sg = (0.54 + band * 0.78) * depthDarken;
    const sb = (0.60 + band * 0.80) * depthDarken;
    r = THREE.MathUtils.lerp(r, sr, cliffFactor * 0.84);
    g = THREE.MathUtils.lerp(g, sg, cliffFactor * 0.84);
    b = THREE.MathUtils.lerp(b, sb, cliffFactor * 0.84);
  }

  // Deep flooded shadows inside Pad C Submarine Launch Basin
  const bs = PADS.subDock.basin;
  const cosY = Math.cos(0.26);
  const sinY = Math.sin(0.26);
  const lx = (x - bs.x) * cosY + (z - bs.z) * sinY;
  const lz = -(x - bs.x) * sinY + (z - bs.z) * cosY;
  const bx = Math.abs(lx) / 4.4;
  const bz = lz < 0 ? Math.abs(lz) / 5.4 : Math.max(0, (lz - 14.0) / 5.0);
  const wBasin = 1.0 - smoothstep(0.65, 1.15, Math.hypot(bx, bz));
  if (wBasin > 0.01) {
    const basinDepth = wBasin * smoothstep(-0.5, -3.8, y);
    r = THREE.MathUtils.lerp(r, 0.62, basinDepth * 0.65);
    g = THREE.MathUtils.lerp(g, 0.84, basinDepth * 0.55);
    b = THREE.MathUtils.lerp(b, 0.96, basinDepth * 0.5);
  }

  // Warm volcanic charcoal + mineral rust accents (#3b251c) in Hydrothermal Vent Fissure
  const vt = PADS.geothermal.ventTrench;
  const dVt = distToSegment2D(x, z, vt.x1, vt.z1, vt.x2, vt.z2);
  const wVt = 1.0 - smoothstep(0.9, 5.2, dVt);
  if (wVt > 0.01) {
    const rustNoise = smoothstep(-0.15, 0.55, fbm2D(x * 0.36 + 2.2, z * 0.36 - 4.1, 3));
    const coreRust = (1.0 - smoothstep(0.4, 2.7, dVt)) * (0.45 + 0.55 * rustNoise);
    // Dark volcanic basalt charcoal around trench walls
    r = THREE.MathUtils.lerp(r, 0.62, wVt * 0.68);
    g = THREE.MathUtils.lerp(g, 0.48, wVt * 0.72);
    b = THREE.MathUtils.lerp(b, 0.44, wVt * 0.76);
    // Warm iron-oxide / sulfide mineral rust veins along fissure floor
    r = THREE.MathUtils.lerp(r, 2.65, coreRust * 0.72);
    g = THREE.MathUtils.lerp(g, 0.74, coreRust * 0.68);
    b = THREE.MathUtils.lerp(b, 0.34, coreRust * 0.72);
  }

  // Volcanic charcoal & excavated mineral ore veins in Pad B Excavation Pit
  const pit = PADS.construction.pit;
  const dPit = Math.hypot((x - pit.x) / pit.rx, (z - pit.z) / pit.rz);
  const wPit = (1.0 - smoothstep(0.55, 1.08, dPit)) * smoothstep(0.1, -1.5, y);
  if (wPit > 0.01) {
    const oreNoise = smoothstep(-0.1, 0.5, fbm2D(x * 0.45 - 3.3, z * 0.45 + 1.8, 3));
    r = THREE.MathUtils.lerp(r, 0.78 + oreNoise * 1.45, wPit * 0.76);
    g = THREE.MathUtils.lerp(g, 0.58 + oreNoise * 0.16, wPit * 0.74);
    b = THREE.MathUtils.lerp(b, 0.46 - oreNoise * 0.12, wPit * 0.76);
  }

  // Boost geological slate strata legibility slightly along plateau rim & cliffs so the sculpted pedestal pops cleanly
  const cliffLift = smoothstep(0.62, 0.96, nr) * 0.22;
  const strataBand = 0.5 + 0.5 * Math.sin(y * 2.85 + fbm2D(x * 0.14, z * 0.14, 2) * 1.4);
  const rimBoost = 1.0 + cliffLift * (0.45 + 0.85 * strataBand);
  outColor.setRGB(r * rimBoost * 1.12, g * rimBoost * 1.16, b * rimBoost * 1.2);
}

/**
 * 1. High-Resolution Polar Seabed Rock Plateau + Stratified Cliff Skirt + Underside Cap
 */
function buildSeabedPlateau(materials) {
  const ANG_SEGS = 96; // High angular resolution (divisible by 16 for gussets)
  const INNER_RINGS = 44; // r in [0, 0.82] for crisp pads, pit, basin, and trench
  const RIM_RINGS = 20; // r in [0.82, 1.00] for smooth stratified cliff drop-off
  const RADIAL_RINGS = INNER_RINGS + RIM_RINGS; // 64 total radial rings

  // Precompute normalized radial values
  const radii = [];
  for (let j = 1; j <= RADIAL_RINGS; j++) {
    if (j <= INNER_RINGS) {
      radii.push((j / INNER_RINGS) * 0.82);
    } else {
      const t = (j - INNER_RINGS) / RIM_RINGS;
      radii.push(0.82 + t * 0.18);
    }
  }

  // Exact organic perimeter contour at r = 1.0 (reused by cliff skirt, plinth ring, and buttresses)
  const rimContour = [];
  for (let i = 0; i < ANG_SEGS; i++) {
    const ang = (i / ANG_SEGS) * Math.PI * 2;
    const pt = solvePolarPoint(ang, 1.0);
    rimContour.push({ x: pt.x, z: pt.z, ang, nx: 0, nz: 0 });
  }

  // Compute smooth outward 2D normals around the organic rim contour
  for (let i = 0; i < ANG_SEGS; i++) {
    const prev = rimContour[(i - 1 + ANG_SEGS) % ANG_SEGS];
    const next = rimContour[(i + 1) % ANG_SEGS];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    // As ang increases (+X -> +Z), outward normal is (+tz, -tx)
    let nx = tz;
    let nz = -tx;
    const len = Math.hypot(nx, nz) || 1;
    nx /= len;
    nz /= len;
    rimContour[i].nx = nx;
    rimContour[i].nz = nz;
  }
  // One light smoothing pass on contour normals for silky chamfered plinth bevels
  const smoothN = rimContour.map((_, i) => {
    const a = rimContour[(i - 1 + ANG_SEGS) % ANG_SEGS];
    const b = rimContour[i];
    const c = rimContour[(i + 1) % ANG_SEGS];
    const nx = a.nx * 0.25 + b.nx * 0.5 + c.nx * 0.25;
    const nz = a.nz * 0.25 + b.nz * 0.5 + c.nz * 0.25;
    const l = Math.hypot(nx, nz) || 1;
    return { nx: nx / l, nz: nz / l };
  });
  for (let i = 0; i < ANG_SEGS; i++) {
    rimContour[i].nx = smoothN[i].nx;
    rimContour[i].nz = smoothN[i].nz;
  }

  // --- Build Polar Plateau + Stratified Cliff Skirt BufferGeometry ---
  // Vertices:
  //   0                         : center (0, h(0,0), 0)
  //   1 .. RADIAL_RINGS*ANG_SEGS: concentric polar rings (r = radii[0..63])
  //   Followed by 4 bevelled stratified cliff skirt rings from y = -10.5 down to y = -12.2
  const skirtSteps = [
    { y: -10.88, out: 0.18, noiseAmp: 0.14 },
    { y: -11.35, out: 0.06, noiseAmp: 0.10 },
    { y: -11.82, out: 0.20, noiseAmp: 0.11 },
    { y: -12.20, out: -0.06, noiseAmp: 0.04 },
  ];

  const totalRings = RADIAL_RINGS + skirtSteps.length;
  const vertCount = 1 + totalRings * ANG_SEGS;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const nrList = new Float32Array(vertCount);

  // Center vertex
  const h0 = getTerrainHeight(0, 0);
  positions[0] = 0;
  positions[1] = h0;
  positions[2] = 0;
  uvs[0] = 0.5;
  uvs[1] = 0.5 + h0 * 0.045;
  nrList[0] = 0;

  let vIdx = 1;
  // Polar plateau rings
  for (let j = 0; j < RADIAL_RINGS; j++) {
    const r = radii[j];
    const isOuter = j === RADIAL_RINGS - 1;
    for (let i = 0; i < ANG_SEGS; i++) {
      const ang = (i / ANG_SEGS) * Math.PI * 2;
      const pt = isOuter ? rimContour[i] : solvePolarPoint(ang, r);
      const y = isOuter ? -10.5 : getTerrainHeight(pt.x, pt.z);
      positions[vIdx * 3] = pt.x;
      positions[vIdx * 3 + 1] = y;
      positions[vIdx * 3 + 2] = pt.z;
      // Blend planar XZ UVs with vertical elevation so cliff strata bands wrap cleanly
      uvs[vIdx * 2] = pt.x * 0.025 + 0.5;
      uvs[vIdx * 2 + 1] = pt.z * 0.025 + 0.5 + y * 0.045;
      nrList[vIdx] = r;
      vIdx++;
    }
  }

  // Stratified bevelled cliff wall skirt rings (y = -10.5 -> -12.2)
  for (let s = 0; s < skirtSteps.length; s++) {
    const st = skirtSteps[s];
    for (let i = 0; i < ANG_SEGS; i++) {
      const rc = rimContour[i];
      const cragJitter = fbm2D(rc.x * 0.22 + s * 3.1, rc.z * 0.22 - s * 2.4, 2) * st.noiseAmp;
      const offset = st.out + cragJitter;
      const x = rc.x + rc.nx * offset;
      const z = rc.z + rc.nz * offset;
      positions[vIdx * 3] = x;
      positions[vIdx * 3 + 1] = st.y;
      positions[vIdx * 3 + 2] = z;
      uvs[vIdx * 2] = x * 0.025 + 0.5;
      uvs[vIdx * 2 + 1] = z * 0.025 + 0.5 + st.y * 0.055;
      nrList[vIdx] = 1.02 + s * 0.01;
      vIdx++;
    }
  }

  // Build indices (CCW looking from +Y / outward normals)
  const indices = [];
  // Center triangle fan -> ring 0
  for (let i = 0; i < ANG_SEGS; i++) {
    const iNext = (i + 1) % ANG_SEGS;
    indices.push(0, 1 + iNext, 1 + i);
  }
  // Concentric quad rings (plateau + cliff skirt seamlessly stitched!)
  for (let r = 0; r < totalRings - 1; r++) {
    const rowA = 1 + r * ANG_SEGS;
    const rowB = 1 + (r + 1) * ANG_SEGS;
    for (let i = 0; i < ANG_SEGS; i++) {
      const iNext = (i + 1) % ANG_SEGS;
      const a0 = rowA + i;
      const a1 = rowA + iNext;
      const b0 = rowB + i;
      const b1 = rowB + iNext;
      indices.push(a0, a1, b0);
      indices.push(a1, b1, b0);
    }
  }

  const plateauGeo = new THREE.BufferGeometry();
  plateauGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  plateauGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  plateauGeo.setIndex(indices);
  plateauGeo.computeVertexNormals();

  // Compute rich geological vertex colors using actual computed surface normals
  const normAttr = plateauGeo.getAttribute('normal');
  const colors = new Float32Array(vertCount * 3);
  const tmpCol = new THREE.Color();
  for (let k = 0; k < vertCount; k++) {
    const x = positions[k * 3];
    const y = positions[k * 3 + 1];
    const z = positions[k * 3 + 2];
    const ny = normAttr.getY(k);
    computeGeologicalVertexColor(x, y, z, ny, nrList[k], tmpCol);
    colors[k * 3] = tmpCol.r;
    colors[k * 3 + 1] = tmpCol.g;
    colors[k * 3 + 2] = tmpCol.b;
  }
  plateauGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const plateauMesh = new THREE.Mesh(plateauGeo, materials.rockSeabed);
  plateauMesh.name = 'SeabedRockPlateau';
  plateauMesh.castShadow = true;
  plateauMesh.receiveShadow = true;

  // --- Solid Dark Flat Underside Closure Cap at y = -12.20 ---
  const capVerts = new Float32Array((1 + ANG_SEGS) * 3);
  const capUvs = new Float32Array((1 + ANG_SEGS) * 2);
  const capColors = new Float32Array((1 + ANG_SEGS) * 3);
  const capNormals = new Float32Array((1 + ANG_SEGS) * 3);
  const capIndices = [];

  capVerts[0] = 0;
  capVerts[1] = -12.2;
  capVerts[2] = 0;
  capUvs[0] = 0.5;
  capUvs[1] = 0.5;
  capColors[0] = 0.16;
  capColors[1] = 0.22;
  capColors[2] = 0.26;
  capNormals[1] = -1;

  for (let i = 0; i < ANG_SEGS; i++) {
    const rc = rimContour[i];
    // Extend out to +0.52m so underside fully seals behind the plinth foot
    const x = rc.x + rc.nx * 0.52;
    const z = rc.z + rc.nz * 0.52;
    const k = i + 1;
    capVerts[k * 3] = x;
    capVerts[k * 3 + 1] = -12.2;
    capVerts[k * 3 + 2] = z;
    capUvs[k * 2] = x * 0.02 + 0.5;
    capUvs[k * 2 + 1] = z * 0.02 + 0.5;
    capColors[k * 3] = 0.18;
    capColors[k * 3 + 1] = 0.24;
    capColors[k * 3 + 2] = 0.28;
    capNormals[k * 3 + 1] = -1;

    const nextK = 1 + ((i + 1) % ANG_SEGS);
    // Downward facing (-Y normal)
    capIndices.push(0, k, nextK);
  }

  const capGeo = new THREE.BufferGeometry();
  capGeo.setAttribute('position', new THREE.BufferAttribute(capVerts, 3));
  capGeo.setAttribute('normal', new THREE.BufferAttribute(capNormals, 3));
  capGeo.setAttribute('uv', new THREE.BufferAttribute(capUvs, 2));
  capGeo.setAttribute('color', new THREE.BufferAttribute(capColors, 3));
  capGeo.setIndex(capIndices);

  const capMesh = new THREE.Mesh(capGeo, materials.rockSeabed);
  capMesh.name = 'PlateauUndersideCap';
  capMesh.receiveShadow = true;

  const terrainGroup = new THREE.Group();
  terrainGroup.name = 'TerrainPlateauGroup';
  terrainGroup.add(plateauMesh, capMesh);

  return { terrainGroup, rimContour, ANG_SEGS };
}

/**
 * Helper: Lofts a hard-bevelled metallic cross-section `profile = [{ off, y }, ...]`
 * cleanly around `rimContour` with crisp facet crease normals between bevels
 * and smooth shading along the organic perimeter.
 */
function buildLoftedContourMesh(rimContour, profile, material, { castShadow = false, receiveShadow = false } = {}) {
  const N = rimContour.length;
  const segCount = profile.length - 1;
  const positions = [];
  const uvs = [];
  const indices = [];

  let baseVert = 0;
  for (let s = 0; s < segCount; s++) {
    const pA = profile[s];
    const pB = profile[s + 1];
    // Each facet strip has its own vertices so chamfer bevels stay CNC-sharp
    for (let i = 0; i <= N; i++) {
      const rc = rimContour[i % N];
      const u = (i / N) * 16.0;
      positions.push(rc.x + rc.nx * pA.off, pA.y, rc.z + rc.nz * pA.off);
      uvs.push(u, 0);
      positions.push(rc.x + rc.nx * pB.off, pB.y, rc.z + rc.nz * pB.off);
      uvs.push(u, 1);
    }
    for (let i = 0; i < N; i++) {
      const a0 = baseVert + i * 2;
      const b0 = a0 + 1;
      const a1 = baseVert + (i + 1) * 2;
      const b1 = a1 + 1;
      // Profile runs top-to-bottom along outer face -> outward winding matches skirt
      indices.push(a0, a1, b0);
      indices.push(a1, b1, b0);
    }
    baseVert += (N + 1) * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Stitch seam normals cleanly so i=0 and i=N match identically
  const nAttr = geo.getAttribute('normal');
  for (let s = 0; s < segCount; s++) {
    const stripStart = s * (N + 1) * 2;
    for (let k = 0; k < 2; k++) {
      const i0 = stripStart + k;
      const iN = stripStart + N * 2 + k;
      const nx = nAttr.getX(i0) + nAttr.getX(iN);
      const ny = nAttr.getY(i0) + nAttr.getY(iN);
      const nz = nAttr.getZ(i0) + nAttr.getZ(iN);
      const len = Math.hypot(nx, ny, nz) || 1;
      nAttr.setXYZ(i0, nx / len, ny / len, nz / len);
      nAttr.setXYZ(iN, nx / len, ny / len, nz / len);
    }
  }
  nAttr.needsUpdate = true;

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

/**
 * 2. Precision Architectural Diorama Base Plinth Rim + 16 Titanium Retaining Gussets + Depth Pips
 */
function buildDioramaPlinth(rimContour, materials) {
  const plinthGroup = new THREE.Group();
  plinthGroup.name = 'DioramaBasePlinth';

  // Sleek chamfered dark-titanium plinth ring following exact organic plateau contour (y = -10.40 to -12.22)
  const plinthProfile = [
    { off: -0.45, y: -10.40 }, // Inner top collar tucking cleanly under basalt cliff
    { off: 0.36, y: -10.40 },  // Crisp top deck shoulder
    { off: 0.56, y: -10.58 },  // Upper 45-deg precision chamfer
    { off: 0.56, y: -11.08 },  // Upper fascia wall
    { off: 0.42, y: -11.15 },  // Upper recess into waist trim groove
    { off: 0.42, y: -11.43 },  // Recessed waist channel backing
    { off: 0.60, y: -11.50 },  // Lower lip flare
    { off: 0.66, y: -11.98 },  // Lower tapered metallic skirt
    { off: 0.48, y: -12.22 },  // Bottom chamfer foot
    { off: -0.52, y: -12.22 }, // Underside seating flange
  ];
  const plinthSkirtMesh = buildLoftedContourMesh(rimContour, plinthProfile, materials.plinthSlate, {
    castShadow: true,
    receiveShadow: true,
  });
  plinthSkirtMesh.name = 'PlinthChamferedSkirt';
  plinthGroup.add(plinthSkirtMesh);

  // Crisp recessed cyan trim band running continuously around the plinth waist
  const plinthTrimMat = materials.plinthTrim.clone();
  plinthTrimMat.emissive.setHex(0x1e7ea0);
  plinthTrimMat.emissiveIntensity = 1.45;
  const trimProfile = [
    { off: 0.43, y: -11.17 },
    { off: 0.54, y: -11.19 },
    { off: 0.54, y: -11.39 },
    { off: 0.43, y: -11.41 },
  ];
  const trimBandMesh = buildLoftedContourMesh(rimContour, trimProfile, plinthTrimMat, {
    castShadow: false,
    receiveShadow: false,
  });
  trimBandMesh.name = 'PlinthCyanTrimBand';
  plinthGroup.add(trimBandMesh);

  // Thin upper machined retaining rail along the top chamfer lip
  const railProfile = [
    { off: 0.28, y: -10.35 },
    { off: 0.38, y: -10.35 },
    { off: 0.42, y: -10.41 },
    { off: 0.26, y: -10.41 },
  ];
  const upperRailMesh = buildLoftedContourMesh(rimContour, railProfile, materials.titaniumFrame, {
    castShadow: false,
    receiveShadow: true,
  });
  plinthGroup.add(upperRailMesh);

  // --- 16 Heavy Machined Titanium Retaining Gusset Fins / Buttresses ---
  const GUSSET_COUNT = 16;
  const N = rimContour.length;
  const step = N / GUSSET_COUNT; // 96 / 16 = 6

  // Shared hardware sub-geometries for buttresses
  const anchorBlockGeo = new THREE.BoxGeometry(0.62, 0.46, 0.68);
  const boltGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.26, 8);
  boltGeo.rotateZ(Math.PI / 2);
  const footShoeGeo = new THREE.BoxGeometry(0.84, 0.32, 0.78);
  const gaugeHousingGeo = new THREE.BoxGeometry(0.18, 0.34, 0.42);
  const pipCyanGeo = new THREE.BoxGeometry(0.07, 0.16, 0.24);
  const pipOrangeGeo = new THREE.BoxGeometry(0.075, 0.07, 0.07);
  const flangeSideGeo = new THREE.BoxGeometry(0.14, 0.12, 0.12);

  for (let k = 0; k < GUSSET_COUNT; k++) {
    const idx = Math.floor(k * step) % N;
    const rc = rimContour[idx];
    const isCardinal = k % 4 === 0;

    // Sample actual rock height slightly inward from the rim so every buttress embeds cleanly
    const inX = rc.x - rc.nx * 1.35;
    const inZ = rc.z - rc.nz * 1.35;
    const localRockY = getTerrainHeight(inX, inZ);
    const topY = THREE.MathUtils.clamp(localRockY - 0.15, -9.15, -7.25);

    const buttress = new THREE.Group();
    buttress.position.set(rc.x, 0, rc.z);
    // Align local +X to outward contour normal (nx, nz)
    buttress.rotation.y = Math.atan2(-rc.nz, rc.nx);

    // Swept machined triangular retaining gusset plate (ExtrudeGeometry with precision bevels)
    const finShape = new THREE.Shape();
    finShape.moveTo(-1.35, -12.18);
    finShape.lineTo(0.94, -12.18);
    finShape.lineTo(0.94, -11.52);
    finShape.lineTo(0.82, -10.55);
    finShape.lineTo(-0.35, topY + 0.15);
    finShape.lineTo(-1.35, topY + 0.15);
    finShape.closePath();

    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.055,
      bevelSize: 0.045,
      bevelSegments: 2,
    });
    finGeo.translate(0, 0, -0.17);
    const finMesh = new THREE.Mesh(finGeo, materials.titaniumDark);
    finMesh.castShadow = true;
    finMesh.receiveShadow = true;
    buttress.add(finMesh);

    // Twin chamfered outer spine stiffener rib running down the sloped buttress face
    const spineLen = Math.hypot(0.82 - -0.35, -10.55 - (topY + 0.15));
    const spineAngle = Math.atan2(-10.55 - (topY + 0.15), 0.82 - -0.35);
    const spineGeo = new THREE.BoxGeometry(spineLen + 0.12, 0.16, 0.56);
    const spineMesh = new THREE.Mesh(spineGeo, materials.titaniumFrame);
    spineMesh.position.set((0.82 - 0.35) * 0.5 + 0.04, (-10.55 + topY + 0.15) * 0.5 + 0.04, 0);
    spineMesh.rotation.z = spineAngle;
    spineMesh.castShadow = true;
    spineMesh.receiveShadow = true;
    buttress.add(spineMesh);

    // Top rock-anchor clamp block + twin chrome hydraulic tension bolts
    const anchorBlock = new THREE.Mesh(anchorBlockGeo, materials.titaniumFrame);
    anchorBlock.position.set(-0.55, topY + 0.08, 0);
    anchorBlock.receiveShadow = true;
    buttress.add(anchorBlock);

    for (const bz of [-0.18, 0.18]) {
      const bolt = new THREE.Mesh(boltGeo, materials.chromeHydraulic);
      bolt.position.set(-0.22, topY + 0.08, bz);
      buttress.add(bolt);
    }

    // Lower bolted plinth clamping shoe gripping the chamfered base skirt
    const footShoe = new THREE.Mesh(footShoeGeo, materials.titaniumFrame);
    footShoe.position.set(0.62, -12.04, 0);
    footShoe.receiveShadow = true;
    buttress.add(footShoe);

    // Recessed depth-marker gauge housing & indicator pips on outer buttress face
    const gaugeHousing = new THREE.Mesh(gaugeHousingGeo, materials.titaniumFrame);
    gaugeHousing.position.set(0.92, -11.28, 0);
    buttress.add(gaugeHousing);

    const cyanPip = new THREE.Mesh(pipCyanGeo, materials.emissiveCyanHolo);
    cyanPip.position.set(0.99, -11.28, 0);
    buttress.add(cyanPip);

    // Cardinal buttresses (N/E/S/W) get dual precision depth-datum orange micro-pips
    if (isCardinal) {
      for (const pz of [-0.15, 0.15]) {
        const oPip = new THREE.Mesh(pipOrangeGeo, materials.emissiveOrangeBeacon);
        oPip.position.set(0.99, -11.02, pz);
        buttress.add(oPip);
      }
    }

    // Side structural gusset bolts along the plinth waist
    for (const side of [-1, 1]) {
      const lug = new THREE.Mesh(flangeSideGeo, materials.titaniumFrame);
      lug.position.set(0.72, -10.72, side * 0.28);
      buttress.add(lug);
    }

    plinthGroup.add(buttress);
  }

  // --- 32 Subtle Depth-Marker Scale Ticks distributed along the waist trim between buttresses ---
  const tickGeo = new THREE.BoxGeometry(0.11, 0.14, 0.08);
  const tickCount = 32;
  const tickInst = new THREE.InstancedMesh(tickGeo, materials.titaniumFrame, tickCount);
  const dummy = new THREE.Object3D();
  for (let t = 0; t < tickCount; t++) {
    // Place ticks cleanly between the 16 buttresses
    const idx = Math.floor(((t + 0.5) / tickCount) * N) % N;
    const rc = rimContour[idx];
    dummy.position.set(rc.x + rc.nx * 0.54, -11.29, rc.z + rc.nz * 0.54);
    dummy.rotation.set(0, Math.atan2(-rc.nz, rc.nx), 0);
    dummy.scale.set(1, t % 2 === 0 ? 1.35 : 0.85, 1);
    dummy.updateMatrix();
    tickInst.setMatrixAt(t, dummy.matrix);
  }
  tickInst.instanceMatrix.needsUpdate = true;
  plinthGroup.add(tickInst);

  return plinthGroup;
}

/**
 * Helper: Sculpt non-primitive angular basalt rock geometry with strata planes & base AO vertex colors
 */
function createSculptedBasaltGeometry(archetype, seed) {
  let geo;
  if (archetype === 'boulder') {
    geo = new THREE.IcosahedronGeometry(1.0, 2);
  } else if (archetype === 'spire') {
    geo = new THREE.DodecahedronGeometry(1.0, 2);
  } else {
    geo = new THREE.IcosahedronGeometry(1.0, 2);
  }

  const pos = geo.getAttribute('position');
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const v = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    v.fromBufferAttribute(pos, i);
    const dir = v.clone().normalize();
    const ang = Math.atan2(dir.z, dir.x);

    // Multi-frequency geological faceting & stratified ledges
    const n1 = fbm2D(dir.x * 2.1 + seed, dir.z * 2.1 - seed * 0.7, 3);
    const n2 = fbm2D(dir.y * 2.8 - seed * 0.5, ang * 1.4 + seed, 2);
    const facet = Math.abs(Math.sin(ang * 3.0 + seed) * Math.cos(dir.y * 2.6 - seed));

    let rad = 0.84 + n1 * 0.28 + n2 * 0.16 + facet * 0.12;

    if (archetype === 'spire') {
      // Columnar craggy basalt outcrop: wider base, stepped hexagonal ridges tapering upward
      const taper = THREE.MathUtils.lerp(1.18, 0.42, THREE.MathUtils.clamp((dir.y + 1) * 0.5, 0, 1));
      const strataStep = Math.sin(dir.y * 7.5 + seed) * 0.08;
      rad = (rad + strataStep) * taper;
      v.set(dir.x * rad, dir.y * (1.55 + n1 * 0.22), dir.z * rad);
    } else if (archetype === 'slab') {
      // Stratified angular basalt slab / talus shelf
      const flatTop = dir.y > 0.35 ? 0.52 + (dir.y - 0.35) * 0.35 : dir.y * 0.65;
      v.set(dir.x * rad * 1.38, flatTop * 0.78 + n2 * 0.12, dir.z * rad * 0.92);
    } else {
      // Angular basalt boulder with slightly flattened underside for solid seating
      const ySquash = dir.y < -0.2 ? 0.68 : 0.92;
      v.set(dir.x * rad * 1.12, dir.y * rad * ySquash, dir.z * rad * 1.04);
    }

    pos.setXYZ(i, v.x, v.y, v.z);

    // Calibrated linear vertex colors (base AO darkening + pale basalt ridge edges)
    const heightNorm = THREE.MathUtils.clamp((dir.y + 1.0) * 0.5, 0, 1);
    const cr = 0.72 + heightNorm * 0.62 + n1 * 0.16;
    const cg = 0.78 + heightNorm * 0.64 + n1 * 0.16;
    const cb = 0.84 + heightNorm * 0.66 + n1 * 0.14;
    colors[i * 3] = cr;
    colors[i * 3 + 1] = cg;
    colors[i * 3 + 2] = cb;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Checks whether (x, z) is strictly clear of all flat engineering pads, basins,
 * connector walkways, and chimney mouths so boulders never clip structures.
 */
function isClearForRock(x, z, margin, chimneyPositions) {
  const nr = getPlateauNormRadius(x, z);
  if (nr > 0.90) return false; // Stay inside cliff drop-off edge

  // Pad A: Main Base
  if (Math.hypot(x - PADS.mainBase.x, z - PADS.mainBase.z) < PADS.mainBase.radius + margin + 1.2) {
    return false;
  }

  // Pad B: Construction Platform (including crane rails, pit, drill, arms)
  const pb = PADS.construction;
  const bm = margin + 1.4;
  if (x > pb.minX - bm && x < pb.maxX + bm && z > pb.minZ - bm && z < pb.maxZ + bm) {
    return false;
  }

  // Pad C: Submarine Dock Piers & Open Launch Channel
  const pc = PADS.subDock;
  if (Math.hypot((x - pc.x) / (11.2 + margin), (z - pc.z) / (9.4 + margin)) < 1.0) {
    return false;
  }
  const bs = pc.basin;
  const cosY = Math.cos(0.26);
  const sinY = Math.sin(0.26);
  const lx = (x - bs.x) * cosY + (z - bs.z) * sinY;
  const lz = -(x - bs.x) * sinY + (z - bs.z) * cosY;
  if (Math.abs(lx) < 6.4 + margin && lz > -6.8 - margin) {
    return false;
  }

  // Pad D: Geothermal Ridge & Power Towers
  if (Math.hypot(x - PADS.geothermal.x, z - PADS.geothermal.z) < PADS.geothermal.radius + margin + 0.6) {
    return false;
  }

  // Pad E: Diver Airlock, Manifold Yard & ROV Pad
  if (Math.hypot(x - PADS.diverYard.x, z - PADS.diverYard.z) < PADS.diverYard.radius + margin + 0.9) {
    return false;
  }
  if (Math.hypot(x - PADS.diverYard.rovPad.x, z - PADS.diverYard.rovPad.z) < 4.2 + margin) {
    return false;
  }

  // Keep primary inter-pad walkway / cable corridors clear
  const corridors = [
    [-4.0, -3.5, 10.0, 0.5, 3.0],
    [-4.0, -3.5, -19.2, -14.2, 2.8],
    [-4.0, -3.5, -14.5, 13.5, 2.8],
    [-4.0, -3.5, 2.0, 14.5, 2.8],
    [2.0, 14.5, 14.0, 10.5, 2.4],
  ];
  for (const [x1, z1, x2, z2, w] of corridors) {
    if (distToSegment2D(x, z, x1, z1, x2, z2) < w + margin * 0.5) {
      return false;
    }
  }

  // Keep CAM-05 Diver Ops South foreground sightline completely clear of tall boulders
  if (x > 3.5 && x < 16.0 && z > 18.0 && z < 28.0) {
    return false;
  }

  // Keep chimney cores clear so outcrops frame them rather than burying vents
  for (const ch of chimneyPositions) {
    if (Math.hypot(x - ch.x, z - ch.z) < 2.2 + margin * 0.5) {
      return false;
    }
  }

  return true;
}

/**
 * 3A. ~116 Sculpted Angular Basalt Boulders & Rock Spires via InstancedMesh
 */
function buildBasaltRockOutcrops(materials, chimneyPositions) {
  const rand = createSeededRandom(90421);
  const boulderGeo = createSculptedBasaltGeometry('boulder', 1.7);
  const spireGeo = createSculptedBasaltGeometry('spire', 4.3);
  const slabGeo = createSculptedBasaltGeometry('slab', 7.9);

  const placements = {
    boulder: [],
    spire: [],
    slab: [],
  };

  // Curated hero outcrop clusters: North backdrop ridge, rim crags, and flanking the hydrothermal fissure
  const curatedZones = [
    // North dramatic backdrop ridge behind Pad A & Pad B
    { type: 'spire', cx: -7.5, cz: -23.5, spread: 4.5, count: 8, minS: 1.35, maxS: 2.55 },
    { type: 'spire', cx: 3.5, cz: -23.0, spread: 5.5, count: 10, minS: 1.5, maxS: 2.85 },
    { type: 'spire', cx: 15.0, cz: -21.0, spread: 4.8, count: 7, minS: 1.35, maxS: 2.45 },
    // Flanking the NW hydrothermal vent fissure
    { type: 'spire', cx: -27.2, cz: -10.5, spread: 3.2, count: 5, minS: 1.05, maxS: 1.85 },
    { type: 'spire', cx: -14.8, cz: -24.5, spread: 3.0, count: 5, minS: 1.15, maxS: 2.05 },
    // Stratified rock slabs framing ridge toes & interstitial shelves
    { type: 'slab', cx: 0.0, cz: -19.5, spread: 9.5, count: 9, minS: 1.25, maxS: 2.35 },
    { type: 'slab', cx: 29.2, cz: -4.5, spread: 4.2, count: 6, minS: 1.1, maxS: 2.1 },
    { type: 'slab', cx: -28.8, cz: 3.5, spread: 4.2, count: 6, minS: 1.05, maxS: 1.95 },
    { type: 'slab', cx: 15.0, cz: 19.5, spread: 6.0, count: 7, minS: 1.0, maxS: 1.9 },
  ];

  const tryPush = (type, x, z, sx, sy, sz) => {
    const rFoot = Math.max(sx, sz) * 0.72;
    if (!isClearForRock(x, z, rFoot, chimneyPositions)) return false;

    // Sample minimum terrain height across rock footprint so nothing EVER floats on slopes
    const hCenter = getTerrainHeight(x, z);
    const hMin = Math.min(
      hCenter,
      getTerrainHeight(x + rFoot, z),
      getTerrainHeight(x - rFoot, z),
      getTerrainHeight(x, z + rFoot),
      getTerrainHeight(x, z - rFoot)
    );
    const embed = type === 'spire' ? sy * 0.55 : sy * 0.38;
    placements[type].push({
      x,
      y: hMin + sy * 0.42 - embed,
      z,
      sx,
      sy,
      sz,
      rx: (rand() - 0.5) * 0.24,
      ry: rand() * Math.PI * 2,
      rz: (rand() - 0.5) * 0.24,
      tint: 0.84 + rand() * 0.34,
      warmth: distToSegment2D(
        x,
        z,
        PADS.geothermal.ventTrench.x1,
        PADS.geothermal.ventTrench.z1,
        PADS.geothermal.ventTrench.x2,
        PADS.geothermal.ventTrench.z2
      ) < 7.5
        ? 0.28
        : 0.0,
    });
    return true;
  };

  for (const zone of curatedZones) {
    let added = 0;
    for (let attempt = 0; attempt < zone.count * 12 && added < zone.count; attempt++) {
      const x = zone.cx + (rand() - 0.5) * 2 * zone.spread;
      const z = zone.cz + (rand() - 0.5) * 2 * zone.spread;
      const baseS = zone.minS + rand() * (zone.maxS - zone.minS);
      const sx = baseS * (0.85 + rand() * 0.35);
      const sy = baseS * (0.82 + rand() * 0.45);
      const sz = baseS * (0.85 + rand() * 0.35);
      if (tryPush(zone.type, x, z, sx, sy, sz)) added++;
    }
  }

  // Rim crags & angular basalt boulders distributed organically around the plateau
  let boulderTarget = 54;
  for (let attempt = 0; attempt < 900 && placements.boulder.length < boulderTarget; attempt++) {
    // Bias 65% toward outer rim edges (r in [0.68, 0.89]) and 35% interior rocky ridges
    const rimBias = rand() < 0.65;
    const ang = rand() * Math.PI * 2;
    const r = rimBias ? 0.68 + rand() * 0.21 : 0.28 + rand() * 0.46;
    const pt = solvePolarPoint(ang, r);
    const baseS = rimBias ? 0.72 + rand() * 1.48 : 0.55 + rand() * 1.05;
    tryPush(
      'boulder',
      pt.x,
      pt.z,
      baseS * (0.85 + rand() * 0.35),
      baseS * (0.72 + rand() * 0.42),
      baseS * (0.85 + rand() * 0.35)
    );
  }

  const makeInstanced = (name, geo, list) => {
    const inst = new THREE.InstancedMesh(geo, materials.rockSeabed, list.length);
    inst.name = name;
    inst.castShadow = true;
    inst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.rx, p.ry, p.rz);
      dummy.scale.set(p.sx, p.sy, p.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      // Slight natural basalt tone variation + volcanic tint near hydrothermal fissure
      col.setRGB(
        p.tint * (1.0 + p.warmth * 0.45),
        p.tint * (1.0 - p.warmth * 0.14),
        p.tint * (1.03 - p.warmth * 0.26)
      );
      inst.setColorAt(i, col);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    return inst;
  };

  const rockGroup = new THREE.Group();
  rockGroup.name = 'SculptedBasaltOutcrops';
  if (placements.boulder.length > 0) rockGroup.add(makeInstanced('BasaltBoulders', boulderGeo, placements.boulder));
  if (placements.spire.length > 0) rockGroup.add(makeInstanced('BasaltSpires', spireGeo, placements.spire));
  if (placements.slab.length > 0) rockGroup.add(makeInstanced('BasaltSlabs', slabGeo, placements.slab));

  return rockGroup;
}

/**
 * Helper: Builds a sculpted tiered mineral black-smoker chimney geometry
 * with protruding horizontal precipitate flanges and a recessed vent crater throat.
 */
function buildVentChimneyGeometry(height, baseRad, topRad, seed) {
  const ANG = 20;
  const RINGS = 18;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  const leanX = Math.sin(seed * 2.3) * 0.22;
  const leanZ = Math.cos(seed * 1.9) * 0.22;

  for (let j = 0; j <= RINGS; j++) {
    const t = j / RINGS; // 0 = buried base (-1.2m), 0.90 = rim lip, 1.0 = recessed crater throat
    let y;
    let baseR;
    if (t <= 0.9) {
      const u = t / 0.9;
      y = THREE.MathUtils.lerp(-1.25, height, u);
      const taper = THREE.MathUtils.lerp(baseRad, topRad, Math.pow(u, 0.72));
      // Protruding horizontal hydrothermal mineral flange tiers
      const flange =
        Math.pow(Math.max(0, Math.sin(u * Math.PI * 3.6 + seed)), 4) *
        baseRad *
        0.34 *
        (1.0 - u * 0.4);
      baseR = taper + flange;
    } else {
      // Fold inward & downward into recessed glowing throat cavity
      const u = (t - 0.9) / 0.1;
      y = height - u * 0.34;
      baseR = THREE.MathUtils.lerp(topRad, topRad * 0.32, u);
    }

    const cx = leanX * Math.max(0, y / height);
    const cz = leanZ * Math.max(0, y / height);

    for (let i = 0; i <= ANG; i++) {
      const ang = (i / ANG) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const crag =
        1.0 +
        0.18 * fbm2D(ca * 1.8 + seed, y * 0.85 - seed, 2) +
        0.08 * Math.sin(ang * 5.0 + y * 1.9 + seed);
      const rad = Math.max(0.08, baseR * crag);
      const x = cx + ca * rad;
      const z = cz + sa * rad;
      const jaggedRimY = t > 0.82 && t < 0.96 ? Math.sin(ang * 4.0 + seed) * 0.11 : 0;

      positions.push(x, y + jaggedRimY, z);
      uvs.push((i / ANG) * 2.0, t * 2.5);

      // Calibrated linear vertex colors for materials.rockSeabed:
      // dark sulfide charcoal body, mineral ochre/rust flange accents, warm ember throat lip
      if (t >= 0.88) {
        colors.push(2.35, 0.78, 0.36); // Mineral rust & heated vent rim
      } else {
        const flangeTint = Math.pow(Math.max(0, Math.sin((t / 0.9) * Math.PI * 3.6 + seed)), 3);
        const cr = 0.56 + flangeTint * 1.35;
        const cg = 0.48 + flangeTint * 0.32;
        const cb = 0.46 - flangeTint * 0.08;
        colors.push(cr, cg, cb);
      }
    }
  }

  const stride = ANG + 1;
  for (let j = 0; j < RINGS; j++) {
    for (let i = 0; i < ANG; i++) {
      const a0 = j * stride + i;
      const a1 = a0 + 1;
      const b0 = (j + 1) * stride + i;
      const b1 = b0 + 1;
      // Outward facing normals around the chimney shaft
      indices.push(a0, b0, a1);
      indices.push(a1, b0, b1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Stitch i = 0 and i = ANG normals so each chimney is seamless around 360 degrees
  const cnAttr = geo.getAttribute('normal');
  for (let j = 0; j <= RINGS; j++) {
    const i0 = j * stride;
    const iN = j * stride + ANG;
    const nx = cnAttr.getX(i0) + cnAttr.getX(iN);
    const ny = cnAttr.getY(i0) + cnAttr.getY(iN);
    const nz = cnAttr.getZ(i0) + cnAttr.getZ(iN);
    const len = Math.hypot(nx, ny, nz) || 1;
    cnAttr.setXYZ(i0, nx / len, ny / len, nz / len);
    cnAttr.setXYZ(iN, nx / len, ny / len, nz / len);
  }
  cnAttr.needsUpdate = true;

  return { geo, mouthOffset: new THREE.Vector3(leanX, height - 0.12, leanZ) };
}

/**
 * 3B. 6 Sculpted Hydrothermal Black-Smoker Vent Chimneys + Deep-Sea Tube Worms + Trench Light
 *     + 2 Grounded Station Subsea Exhaust Diffuser Nozzles
 */
function buildHydrothermalVentsAndExhausts(materials, sprites) {
  const rand = createSeededRandom(38407);
  const ventGroup = new THREE.Group();
  ventGroup.name = 'HydrothermalVentField';

  // 6 chimneys spaced cleanly along PADS.geothermal.ventTrench (-26,-6.5) -> (-14,-22)
  // while staying well clear of geothermal tower1 (-17.6,-14.6) and tower2 (-22.2,-12.6)
  const chimneySpecs = [
    { x: -25.8, z: -6.8, height: 2.35, baseRad: 1.05, topRad: 0.36, seed: 1.2 },
    { x: -24.2, z: -9.2, height: 2.95, baseRad: 1.18, topRad: 0.40, seed: 2.7 },
    { x: -20.4, z: -14.8, height: 3.35, baseRad: 1.28, topRad: 0.44, seed: 4.1 },
    { x: -16.8, z: -18.5, height: 2.75, baseRad: 1.12, topRad: 0.38, seed: 5.8 },
    { x: -15.1, z: -20.5, height: 3.10, baseRad: 1.22, topRad: 0.42, seed: 7.4 },
    { x: -13.9, z: -22.1, height: 2.25, baseRad: 0.98, topRad: 0.34, seed: 9.1 },
  ];

  const throatCoreGeo = new THREE.IcosahedronGeometry(0.32, 1);
  const crackRibGeo = new THREE.BoxGeometry(0.08, 0.34, 0.22);
  const chimneyMouths = [];
  const mouthSprites = [];

  // Tube worm transform buckets (chitinous stalks + amber & pale-cyan bioluminescent tips)
  const wormStalkMatrices = [];
  const wormAmberMatrices = [];
  const wormCyanMatrices = [];
  const dummy = new THREE.Object3D();

  for (let i = 0; i < chimneySpecs.length; i++) {
    const spec = chimneySpecs[i];
    const groundY = getTerrainHeight(spec.x, spec.z);
    const chGroup = new THREE.Group();
    chGroup.position.set(spec.x, groundY, spec.z);

    // Main sculpted tiered mineral chimney
    const { geo, mouthOffset } = buildVentChimneyGeometry(
      spec.height,
      spec.baseRad,
      spec.topRad,
      spec.seed
    );
    const mainMesh = new THREE.Mesh(geo, materials.rockSeabed);
    mainMesh.castShadow = true;
    mainMesh.receiveShadow = true;
    chGroup.add(mainMesh);

    // Parasitic secondary side-vent spire sprouting from the flank
    const sideAng = spec.seed * 1.7;
    const sideH = spec.height * (0.48 + rand() * 0.22);
    const side = buildVentChimneyGeometry(sideH, spec.baseRad * 0.56, spec.topRad * 0.52, spec.seed + 11.3);
    const sideMesh = new THREE.Mesh(side.geo, materials.rockSeabed);
    sideMesh.position.set(Math.cos(sideAng) * spec.baseRad * 0.52, -0.15, Math.sin(sideAng) * spec.baseRad * 0.52);
    sideMesh.castShadow = true;
    sideMesh.receiveShadow = true;
    chGroup.add(sideMesh);

    // Glowing molten/mineral throat core recessed inside the chimney crater
    const core = new THREE.Mesh(throatCoreGeo, materials.ventMineralGlow);
    core.position.copy(mouthOffset).add(new THREE.Vector3(0, -0.18, 0));
    core.scale.set(spec.topRad * 2.1, 0.55, spec.topRad * 2.1);
    chGroup.add(core);

    // Thin glowing mineral veins tucked inside the upper vent fissure rim
    for (let c = 0; c < 3; c++) {
      const ca = (c / 3) * Math.PI * 2 + spec.seed;
      const rib = new THREE.Mesh(crackRibGeo, materials.ventMineralGlow);
      rib.position.set(
        mouthOffset.x + Math.cos(ca) * (spec.topRad * 0.72),
        mouthOffset.y - 0.16,
        mouthOffset.z + Math.sin(ca) * (spec.topRad * 0.72)
      );
      rib.rotation.y = -ca;
      rib.rotation.z = 0.28;
      chGroup.add(rib);
    }

    // Subtle warm thermal ember sprite tucked deeply inside the vent mouth (crisp, not a big halo)
    const glowMat = new THREE.SpriteMaterial({
      map: sprites.glowOrange,
      color: PALETTE.ventGlow,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glowSp = new THREE.Sprite(glowMat);
    glowSp.position.copy(mouthOffset).add(new THREE.Vector3(0, 0.04, 0));
    const baseScale = 0.72 + spec.topRad * 0.85;
    glowSp.scale.set(baseScale, baseScale, 1);
    glowSp.userData = { baseScale, phase: spec.seed * 1.9 };
    chGroup.add(glowSp);
    mouthSprites.push(glowSp);

    // Record world-space vent mouth for rising smoke plumes & bubbles
    chimneyMouths.push({
      x: spec.x + mouthOffset.x,
      y: groundY + mouthOffset.y + 0.08,
      z: spec.z + mouthOffset.z,
      strength: 0.85 + spec.topRad * 0.9,
    });

    // Seed 3–4 clusters of deep-sea hydrothermal tube worms around each chimney base
    const tuftCount = 3 + (i % 2);
    for (let t = 0; t < tuftCount; t++) {
      const tuftAng = (t / tuftCount) * Math.PI * 2 + spec.seed * 0.9 + (rand() - 0.5) * 0.5;
      const tuftDist = spec.baseRad * (0.78 + rand() * 0.55);
      const tx = spec.x + Math.cos(tuftAng) * tuftDist;
      const tz = spec.z + Math.sin(tuftAng) * tuftDist;
      const ty = getTerrainHeight(tx, tz);
      const wormsInTuft = 6 + Math.floor(rand() * 5);
      const isCyanCluster = (i + t) % 3 === 0;

      for (let w = 0; w < wormsInTuft; w++) {
        const wa = rand() * Math.PI * 2;
        const wr = rand() * 0.32;
        const wx = tx + Math.cos(wa) * wr;
        const wz = tz + Math.sin(wa) * wr;
        const wy = ty - 0.06;
        const hScale = 0.42 + rand() * 0.55;
        const tiltX = (rand() - 0.5) * 0.58;
        const tiltZ = (rand() - 0.5) * 0.58;
        const yaw = rand() * Math.PI * 2;

        dummy.position.set(wx, wy, wz);
        dummy.rotation.set(tiltX, yaw, tiltZ);
        dummy.scale.set(0.85 + rand() * 0.35, hScale, 0.85 + rand() * 0.35);
        dummy.updateMatrix();
        wormStalkMatrices.push(dummy.matrix.clone());

        // Tip sits right at the curved end of the stalk (local (0.04, 0.72, 0))
        const tipOffset = new THREE.Vector3(0.04, 0.72, 0)
          .multiply(dummy.scale)
          .applyEuler(dummy.rotation);
        dummy.position.set(wx + tipOffset.x, wy + tipOffset.y, wz + tipOffset.z);
        dummy.scale.setScalar(0.75 + rand() * 0.45);
        dummy.updateMatrix();
        if (isCyanCluster) {
          wormCyanMatrices.push(dummy.matrix.clone());
        } else {
          wormAmberMatrices.push(dummy.matrix.clone());
        }
      }
    }

    ventGroup.add(chGroup);
  }

  // Build instanced deep-sea hydrothermal tube worm colonies (3 draw calls total)
  const stalkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.03, 0.28, 0.01),
    new THREE.Vector3(0.05, 0.54, -0.01),
    new THREE.Vector3(0.04, 0.72, 0),
  ]);
  const wormStalkGeo = new THREE.TubeGeometry(stalkCurve, 7, 0.028, 6, false);
  const wormStalkMat = new THREE.MeshStandardMaterial({
    color: 0x9ca8ae,
    roughness: 0.76,
    metalness: 0.05,
  });
  const wormStalkInst = new THREE.InstancedMesh(wormStalkGeo, wormStalkMat, wormStalkMatrices.length);
  wormStalkMatrices.forEach((m, idx) => wormStalkInst.setMatrixAt(idx, m));
  wormStalkInst.instanceMatrix.needsUpdate = true;
  ventGroup.add(wormStalkInst);

  const wormTipGeo = new THREE.ConeGeometry(0.048, 0.14, 7);
  wormTipGeo.rotateX(Math.PI); // Feather-like flared gill plume cup
  const wormAmberMat = new THREE.MeshStandardMaterial({
    color: 0xffb366,
    emissive: new THREE.Color(0xe86e1c),
    emissiveIntensity: 1.35,
    roughness: 0.35,
    metalness: 0.0,
  });
  const wormCyanMat = new THREE.MeshStandardMaterial({
    color: 0xa2f4ff,
    emissive: new THREE.Color(0x3ad6ec),
    emissiveIntensity: 1.25,
    roughness: 0.35,
    metalness: 0.0,
  });

  if (wormAmberMatrices.length > 0) {
    const amberInst = new THREE.InstancedMesh(wormTipGeo, wormAmberMat, wormAmberMatrices.length);
    wormAmberMatrices.forEach((m, idx) => amberInst.setMatrixAt(idx, m));
    amberInst.instanceMatrix.needsUpdate = true;
    ventGroup.add(amberInst);
  }
  if (wormCyanMatrices.length > 0) {
    const cyanInst = new THREE.InstancedMesh(wormTipGeo, wormCyanMat, wormCyanMatrices.length);
    wormCyanMatrices.forEach((m, idx) => cyanInst.setMatrixAt(idx, m));
    cyanInst.instanceMatrix.needsUpdate = true;
    ventGroup.add(cyanInst);
  }

  // 1 Warm PointLight illuminating the hydrothermal trench crevices & chimney walls
  const ventLight = new THREE.PointLight(PALETTE.ventGlow, 12.0, 26.0, 1.7);
  ventLight.position.set(-19.8, 1.5, -14.8);
  ventLight.name = 'HydrothermalTrenchLight';
  ventLight.userData = { role: 'vent', baseIntensity: 12.0 };
  ventGroup.add(ventLight);

  // --- 2 Grounded Station Subsea Exhaust Diffuser Stacks (for station exhaust bubble streams) ---
  const exhaustLocations = [
    { x: -13.8, z: -10.2, name: 'GeothermalHeatExhaustVent' },
    { x: 8.8, z: 16.6, name: 'ManifoldReliefExhaustVent' },
  ];
  const exhaustMouths = [];
  const baseFlangeGeo = new THREE.CylinderGeometry(0.46, 0.56, 0.95, 12);
  const stackPipeGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.85, 12);
  const ringCollarGeo = new THREE.TorusGeometry(0.28, 0.045, 8, 16);
  ringCollarGeo.rotateX(Math.PI / 2);
  const cowlGeo = new THREE.CylinderGeometry(0.32, 0.26, 0.24, 12, 1, true);

  for (const loc of exhaustLocations) {
    const gy = getTerrainHeight(loc.x, loc.z);
    const exGroup = new THREE.Group();
    exGroup.name = loc.name;
    exGroup.position.set(loc.x, gy, loc.z);

    // Embedded bedrock footing flange (extends 0.65m into terrain)
    const flange = new THREE.Mesh(baseFlangeGeo, materials.titaniumDark);
    flange.position.y = -0.2;
    flange.castShadow = true;
    flange.receiveShadow = true;
    exGroup.add(flange);

    const pipe = new THREE.Mesh(stackPipeGeo, materials.titaniumFrame);
    pipe.position.y = 0.58;
    pipe.castShadow = true;
    pipe.receiveShadow = true;
    exGroup.add(pipe);

    const collar = new THREE.Mesh(ringCollarGeo, materials.industrialOrangeSolid);
    collar.position.y = 0.72;
    exGroup.add(collar);

    const cowl = new THREE.Mesh(cowlGeo, materials.titaniumDark);
    cowl.position.y = 1.02;
    exGroup.add(cowl);

    ventGroup.add(exGroup);
    exhaustMouths.push({ x: loc.x, y: gy + 1.08, z: loc.z, strength: 0.75 });
  }

  return {
    ventGroup,
    chimneySpecs,
    chimneyMouths,
    exhaustMouths,
    mouthSprites,
    ventLight,
  };
}

/**
 * 3C. Hydrothermal Shimmer Smoke Plumes (160) & Rising Micro-Bubbles (100) = 260 Total Particles
 */
function buildHydrothermalPlumeSystems(chimneyMouths, exhaustMouths, sprites) {
  const rand = createSeededRandom(55129);
  const pixelRatio = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

  // --- 160 Rising Black-Smoker Mineral Shimmer Plume Puffs (from 6 chimneys) ---
  const SMOKE_COUNT = 160;
  const smokePos = new Float32Array(SMOKE_COUNT * 3);
  const smokeSeed = new Float32Array(SMOKE_COUNT * 4); // phase, speed, maxH, spread
  const smokeSize = new Float32Array(SMOKE_COUNT);

  for (let i = 0; i < SMOKE_COUNT; i++) {
    const mouth = chimneyMouths[i % chimneyMouths.length];
    smokePos[i * 3] = mouth.x + (rand() - 0.5) * 0.24;
    smokePos[i * 3 + 1] = mouth.y;
    smokePos[i * 3 + 2] = mouth.z + (rand() - 0.5) * 0.24;
    smokeSeed[i * 4] = rand(); // initial life phase 0..1
    smokeSeed[i * 4 + 1] = (1.15 + rand() * 0.75) * mouth.strength; // rise speed m/s
    smokeSeed[i * 4 + 2] = 7.5 + rand() * 5.2; // max rise height
    smokeSeed[i * 4 + 3] = 0.55 + rand() * 0.95; // tighter realistic turbulent expansion
    smokeSize[i] = 0.72 + rand() * 0.68;
  }

  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
  smokeGeo.setAttribute('aSeed', new THREE.BufferAttribute(smokeSeed, 4));
  smokeGeo.setAttribute('aSize', new THREE.BufferAttribute(smokeSize, 1));

  const smokeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uMap: { value: sprites.glowWhite },
      uIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      attribute float aSize;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vLife;

      void main() {
        float life = fract(uTime * aSeed.y / aSeed.z + aSeed.x);
        vLife = life;
        float h = life * aSeed.z;
        float expand = mix(0.14, aSeed.w, pow(max(life, 1e-4), 0.78));
        // Gentle abyssal bottom current drift (+X/+Z) + buoyant turbulence
        vec3 drift = vec3(0.18 * h, 0.0, 0.12 * h);
        vec3 swirl = vec3(
          sin(uTime * 1.25 + aSeed.x * 37.7 + h * 0.75),
          0.0,
          cos(uTime * 1.05 + aSeed.x * 23.1 + h * 0.65)
        ) * expand;
        vec3 pos = position + vec3(0.0, h, 0.0) + drift + swirl;
        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        float growSize = aSize * mix(0.55, 1.85, pow(max(life, 1e-4), 0.65));
        gl_PointSize = clamp(growSize * uPixelRatio * (260.0 / max(-mvPos.z, 1.5)), 1.5, 36.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uIntensity;
      varying float vLife;

      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float softMask = smoothstep(0.12, 0.96, tex.a);
        float fadeIn = smoothstep(0.0, 0.12, vLife);
        float fadeOut = 1.0 - smoothstep(0.45, 1.0, vLife);
        // Subtle warm volcanic mineral underglow right at mouth cooling into wispy dark slate plume
        vec3 hotCol = vec3(0.32, 0.15, 0.08);
        vec3 coolPlume = vec3(0.055, 0.105, 0.142) * (0.75 + 0.30 * uIntensity);
        vec3 col = mix(hotCol, coolPlume, smoothstep(0.02, 0.22, vLife));
        float alpha = softMask * fadeIn * fadeOut * 0.20;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const smokePoints = new THREE.Points(smokeGeo, smokeMat);
  smokePoints.name = 'HydrothermalMineralPlumes';
  smokePoints.frustumCulled = false;
  smokePoints.renderOrder = 4;

  // --- 100 Rising Micro-Bubbles (60 from 6 chimneys + 40 from 2 station exhaust vents) ---
  const BUBBLE_COUNT = 100;
  const bubPos = new Float32Array(BUBBLE_COUNT * 3);
  const bubSeed = new Float32Array(BUBBLE_COUNT * 4);
  const bubSize = new Float32Array(BUBBLE_COUNT);

  for (let i = 0; i < BUBBLE_COUNT; i++) {
    const isExhaust = i >= 60;
    const src = isExhaust
      ? exhaustMouths[(i - 60) % exhaustMouths.length]
      : chimneyMouths[i % chimneyMouths.length];
    bubPos[i * 3] = src.x + (rand() - 0.5) * 0.22;
    bubPos[i * 3 + 1] = src.y;
    bubPos[i * 3 + 2] = src.z + (rand() - 0.5) * 0.22;
    bubSeed[i * 4] = rand();
    bubSeed[i * 4 + 1] = isExhaust ? 1.55 + rand() * 0.9 : 1.35 + rand() * 0.85;
    bubSeed[i * 4 + 2] = isExhaust ? 10.5 + rand() * 5.5 : 9.0 + rand() * 6.0;
    bubSeed[i * 4 + 3] = isExhaust ? 0.42 + rand() * 0.65 : 0.55 + rand() * 0.95;
    bubSize[i] = 0.20 + rand() * 0.28;
  }

  const bubGeo = new THREE.BufferGeometry();
  bubGeo.setAttribute('position', new THREE.BufferAttribute(bubPos, 3));
  bubGeo.setAttribute('aSeed', new THREE.BufferAttribute(bubSeed, 4));
  bubGeo.setAttribute('aSize', new THREE.BufferAttribute(bubSize, 1));

  const bubMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uMap: { value: sprites.bubble },
      uOpacityBoost: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      attribute float aSize;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vLife;

      void main() {
        float life = fract(uTime * aSeed.y / aSeed.z + aSeed.x);
        vLife = life;
        float h = life * aSeed.z;
        float swayAmp = mix(0.08, aSeed.w, pow(max(life, 1e-4), 0.7));
        vec3 drift = vec3(0.20 * h, 0.0, 0.12 * h);
        vec3 wobble = vec3(
          sin(uTime * 2.6 + aSeed.x * 62.8 + h * 1.4),
          0.0,
          cos(uTime * 2.3 + aSeed.x * 41.2 + h * 1.3)
        ) * swayAmp;
        vec3 pos = position + vec3(0.0, h, 0.0) + drift + wobble;
        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        float sz = aSize * mix(0.75, 1.35, life);
        gl_PointSize = clamp(sz * uPixelRatio * (340.0 / max(-mvPos.z, 1.2)), 1.8, 22.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uOpacityBoost;
      varying float vLife;

      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float fadeIn = smoothstep(0.0, 0.08, vLife);
        float fadeOut = 1.0 - smoothstep(0.68, 1.0, vLife);
        float alpha = tex.a * fadeIn * fadeOut * 0.56 * uOpacityBoost;
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(tex.rgb * vec3(0.84, 0.96, 1.0), alpha);
      }
    `,
  });

  const bubblePoints = new THREE.Points(bubGeo, bubMat);
  bubblePoints.name = 'RisingHydrothermalAndExhaustBubbles';
  bubblePoints.frustumCulled = false;
  bubblePoints.renderOrder = 5;

  const plumeGroup = new THREE.Group();
  plumeGroup.name = 'HydrothermalPlumeSystems';
  plumeGroup.add(smokePoints, bubblePoints);

  return { plumeGroup, smokeMat, bubMat };
}

/**
 * 4. Abyssal Underwater Atmosphere:
 *    - Deep-Water Column Sky Dome (R = 240)
 *    - 1,400 Drifting Marine Snow Particulate Points (140x80x140 volume)
 *    - 150 Sparse Distant Bioluminescent Specks (strictly outside plateau R in [38, 105], Y in [-4, 48])
 *    - 5 Terrain-Conforming Animated Underwater Caustic Scatter Pools
 *    - 3D Acoustic Sonar Scan Pulse centered at (-4, 5.5, -3.5)
 */
function buildUnderwaterAtmosphere(sprites) {
  const rand = createSeededRandom(84091);
  const pixelRatio = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
  const atmoGroup = new THREE.Group();
  atmoGroup.name = 'AbyssalUnderwaterAtmosphere';

  // --- 4A. Deep-Water Column Sky Dome (radius = 240) ---
  const domeGeo = new THREE.SphereGeometry(240, 48, 32);
  const domeMat = createAbyssalDomeMaterial();
  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  domeMesh.name = 'AbyssalSkyDome';
  domeMesh.frustumCulled = false;
  domeMesh.renderOrder = -10;
  atmoGroup.add(domeMesh);

  // --- 4B. 1,400 Drifting Marine Snow Points inside 140x80x140 volume ---
  const SNOW_COUNT = 1400;
  const snowPos = new Float32Array(SNOW_COUNT * 3);
  const snowMeta = new Float32Array(SNOW_COUNT * 3); // size, speed, phase

  for (let i = 0; i < SNOW_COUNT; i++) {
    snowPos[i * 3] = (rand() - 0.5) * 140.0;
    snowPos[i * 3 + 1] = -16.0 + rand() * 80.0;
    snowPos[i * 3 + 2] = (rand() - 0.5) * 140.0;
    snowMeta[i * 3] = 0.16 + rand() * 0.34;
    snowMeta[i * 3 + 1] = 0.65 + rand() * 0.75;
    snowMeta[i * 3 + 2] = rand() * Math.PI * 2;
  }

  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  snowGeo.setAttribute('aMeta', new THREE.BufferAttribute(snowMeta, 3));

  const snowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uMap: { value: sprites.glowWhite },
      uOpacityBoost: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aMeta; // x = size, y = speed, z = phase
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vFade;

      void main() {
        vec3 boxMin = vec3(-70.0, -16.0, -70.0);
        vec3 boxSize = vec3(140.0, 80.0, 140.0);

        // Slow downward organic settle + gentle abyssal sideways current
        vec3 rawPos = position + vec3(
          uTime * 0.26 * aMeta.y,
          -uTime * 0.24 * aMeta.y,
          uTime * 0.14 * aMeta.y
        );
        vec3 wrapped = mod(rawPos - boxMin, boxSize) + boxMin;

        // Subtle lazy current sway
        wrapped.x += sin(uTime * 0.38 + aMeta.z + wrapped.y * 0.08) * 0.55;
        wrapped.z += cos(uTime * 0.31 + aMeta.z * 1.3 + wrapped.x * 0.06) * 0.55;

        // Smooth edge-of-volume fade so particles never pop when wrapping
        vec3 normBox = (wrapped - boxMin) / boxSize; // 0..1
        vec3 edge = min(normBox, 1.0 - normBox);
        float edgeFade = smoothstep(0.0, 0.09, min(edge.x, min(edge.y, edge.z)));

        vec4 mvPos = modelViewMatrix * vec4(wrapped, 1.0);
        float distFade = 1.0 - smoothstep(55.0, 130.0, -mvPos.z);
        vFade = edgeFade * distFade * (0.72 + 0.28 * sin(uTime * 0.9 + aMeta.z));

        gl_PointSize = clamp(aMeta.x * uPixelRatio * (340.0 / max(-mvPos.z, 2.0)), 1.2, 8.5);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uOpacityBoost;
      varying float vFade;

      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float alpha = tex.a * 0.26 * vFade * uOpacityBoost;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(vec3(0.82, 0.95, 1.0), alpha);
      }
    `,
  });

  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.name = 'DriftingMarineSnow';
  snowPoints.frustumCulled = false;
  snowPoints.renderOrder = 2;
  atmoGroup.add(snowPoints);

  // --- 4C. 150 Sparse Distant Bioluminescent Specks (strictly outside plateau R in [38, 105], Y in [-4, 48]) ---
  const BIO_COUNT = 150;
  const bioPos = new Float32Array(BIO_COUNT * 3);
  const bioColors = new Float32Array(BIO_COUNT * 3);
  const bioMeta = new Float32Array(BIO_COUNT * 3); // size, pulseFreq, phase

  const colBioCyan = new THREE.Color(0x4ef2ff);
  const colBioAzure = new THREE.Color(0x60a5fa);

  for (let i = 0; i < BIO_COUNT; i++) {
    const ang = rand() * Math.PI * 2;
    // Area-balanced radial distribution strictly outside plateau (R in [38, 105])
    const r = Math.sqrt(38.0 * 38.0 + rand() * (105.0 * 105.0 - 38.0 * 38.0));
    const y = -4.0 + rand() * 52.0;
    bioPos[i * 3] = Math.cos(ang) * r;
    bioPos[i * 3 + 1] = y;
    bioPos[i * 3 + 2] = Math.sin(ang) * r;

    const c = i % 2 === 0 ? colBioCyan : colBioAzure;
    bioColors[i * 3] = c.r;
    bioColors[i * 3 + 1] = c.g;
    bioColors[i * 3 + 2] = c.b;

    bioMeta[i * 3] = 0.55 + rand() * 0.65;
    bioMeta[i * 3 + 1] = 0.42 + rand() * 0.68;
    bioMeta[i * 3 + 2] = rand() * Math.PI * 2;
  }

  const bioGeo = new THREE.BufferGeometry();
  bioGeo.setAttribute('position', new THREE.BufferAttribute(bioPos, 3));
  bioGeo.setAttribute('aColor', new THREE.BufferAttribute(bioColors, 3));
  bioGeo.setAttribute('aMeta', new THREE.BufferAttribute(bioMeta, 3));

  const bioMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uMap: { value: sprites.glowWhite },
      uBoost: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute vec3 aMeta; // x = size, y = freq, z = phase
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vPulse;

      void main() {
        vColor = aColor;
        // Delicate organic bioluminescent pulsing & lazy abyssal drift
        float wave = 0.5 + 0.5 * sin(uTime * aMeta.y + aMeta.z);
        vPulse = 0.16 + 0.72 * pow(max(wave, 1e-4), 1.75);

        vec3 pos = position;
        pos.y += sin(uTime * 0.32 + aMeta.z) * 1.15;
        pos.x += cos(uTime * 0.22 + aMeta.z * 1.4) * 0.85;
        pos.z += sin(uTime * 0.19 + aMeta.z * 0.7) * 0.85;

        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        gl_PointSize = clamp(aMeta.x * uPixelRatio * (360.0 / max(-mvPos.z, 6.0)), 2.0, 12.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uBoost;
      varying vec3 vColor;
      varying float vPulse;

      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float alpha = tex.a * vPulse * 0.62 * uBoost;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(vColor, alpha);
      }
    `,
  });

  const bioPoints = new THREE.Points(bioGeo, bioMat);
  bioPoints.name = 'DistantBioluminescentSpecks';
  bioPoints.frustumCulled = false;
  bioPoints.renderOrder = 2;
  atmoGroup.add(bioPoints);

  // --- 4D. 5 Animated Underwater Caustic Scatter Pools (terrain-conforming +0.06m above pads/floors) ---
  const causticSpecs = [
    { name: 'CausticPadARim', x: PADS.mainBase.x, z: PADS.mainBase.z, radius: 12.6, color: 0x62d2ee, opacity: 0.15 },
    { name: 'CausticPadBPit', x: PADS.construction.pit.x, z: PADS.construction.pit.z, radius: 4.5, color: 0x76e0f8, opacity: 0.24 },
    { name: 'CausticPadCBasin', x: PADS.subDock.basin.x, z: PADS.subDock.basin.z, radius: 6.4, color: 0x4cc4e8, opacity: 0.22 },
    { name: 'CausticPadEDiverYard', x: PADS.diverYard.x, z: PADS.diverYard.z, radius: 7.0, color: 0x5ed0ec, opacity: 0.18 },
    { name: 'CausticPadDGeothermal', x: PADS.geothermal.x, z: PADS.geothermal.z, radius: 8.2, color: 0x58bdd8, opacity: 0.16 },
  ];

  const causticMaterials = [];
  for (const cs of causticSpecs) {
    // Subdivided polar disc draped conformally 0.06m over exact getTerrainHeight(x, z)
    const segA = 36;
    const segR = 10;
    const verts = [];
    const cUvs = [];
    const idxs = [];

    verts.push(0, getTerrainHeight(cs.x, cs.z) + 0.06, 0);
    cUvs.push(0.5, 0.5);

    for (let jr = 1; jr <= segR; jr++) {
      const frac = jr / segR;
      const rad = frac * cs.radius;
      for (let ia = 0; ia < segA; ia++) {
        const ang = (ia / segA) * Math.PI * 2;
        const dx = Math.cos(ang) * rad;
        const dz = Math.sin(ang) * rad;
        const wy = getTerrainHeight(cs.x + dx, cs.z + dz) + 0.06;
        verts.push(dx, wy, dz);
        cUvs.push(0.5 + Math.cos(ang) * frac * 0.5, 0.5 + Math.sin(ang) * frac * 0.5);
      }
    }

    for (let ia = 0; ia < segA; ia++) {
      const iNext = (ia + 1) % segA;
      idxs.push(0, 1 + iNext, 1 + ia);
    }
    for (let jr = 0; jr < segR - 1; jr++) {
      const rA = 1 + jr * segA;
      const rB = 1 + (jr + 1) * segA;
      for (let ia = 0; ia < segA; ia++) {
        const iNext = (ia + 1) % segA;
        idxs.push(rA + ia, rA + iNext, rB + ia);
        idxs.push(rA + iNext, rB + iNext, rB + ia);
      }
    }

    const cGeo = new THREE.BufferGeometry();
    cGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    cGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUvs, 2));
    cGeo.setIndex(idxs);

    const cMat = createCausticPoolMaterial({ color: cs.color, opacity: cs.opacity });
    causticMaterials.push(cMat);

    const cMesh = new THREE.Mesh(cGeo, cMat);
    cMesh.name = cs.name;
    cMesh.position.set(cs.x, 0, cs.z);
    cMesh.renderOrder = 3;
    atmoGroup.add(cMesh);
  }

  // --- 4E. 3D Acoustic Sonar Scan Pulse centered at (-4, 5.5, -3.5) ---
  const sonarGroup = new THREE.Group();
  sonarGroup.name = 'AcousticSonarPulse';
  sonarGroup.position.set(-4.0, 5.5, -3.5);
  sonarGroup.visible = false;

  // Primary expanding 3D acoustic dome/sphere using createSonarPulseMaterial()
  const sonarSphereGeo = new THREE.SphereGeometry(1.0, 64, 36);
  const sonarMat = createSonarPulseMaterial();
  const sonarSphere = new THREE.Mesh(sonarSphereGeo, sonarMat);
  sonarSphere.renderOrder = 7;
  sonarSphere.frustumCulled = false;
  sonarGroup.add(sonarSphere);

  // Crisp razor-thin leading cyan equatorial highlight wave ring
  const waveRingGeo = new THREE.RingGeometry(0.982, 1.0, 96);
  waveRingGeo.rotateX(-Math.PI / 2);
  const waveRingMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uProgress: { value: 0 },
      uColor: { value: new THREE.Color(PALETTE.sonarCyan) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vPos;
      void main() {
        vPos = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform vec3 uColor;
      varying vec2 vPos;
      void main() {
        float r = length(vPos);
        float edge = smoothstep(0.982, 0.995, r) * (1.0 - smoothstep(0.996, 1.0, r));
        float fade = smoothstep(0.0, 0.06, uProgress) * (1.0 - smoothstep(0.55, 1.0, uProgress));
        float alpha = edge * fade * 0.56;
        gl_FragColor = vec4(uColor * 1.15, alpha);
      }
    `,
  });
  const leadingWaveRing = new THREE.Mesh(waveRingGeo, waveRingMat);
  leadingWaveRing.renderOrder = 8;
  leadingWaveRing.frustumCulled = false;
  sonarGroup.add(leadingWaveRing);

  // Subtle trailing secondary echo ring for authentic acoustic depth
  const echoRingMat = waveRingMat.clone();
  const echoRing = new THREE.Mesh(waveRingGeo, echoRingMat);
  echoRing.scale.setScalar(0.84);
  echoRing.renderOrder = 8;
  echoRing.frustumCulled = false;
  sonarGroup.add(echoRing);

  // Transient subtle cyan highlight wave PointLight (0 intensity when inactive)
  const sonarLight = new THREE.PointLight(PALETTE.sonarCyan, 0, 68, 1.45);
  sonarLight.position.set(-4.0, 5.5, -3.5);
  sonarLight.name = 'SonarPulseHighlightLight';
  sonarLight.userData = { role: 'sonar', baseIntensity: 0 };
  atmoGroup.add(sonarLight);

  atmoGroup.add(sonarGroup);

  return {
    atmoGroup,
    domeMat,
    snowMat,
    bioMat,
    causticMaterials,
    sonarGroup,
    sonarMat,
    waveRingMat,
    echoRingMat,
    sonarLight,
  };
}

/**
 * Master Terrain & Underwater Environment Builder
 */
export function buildTerrainAndEnv({ scene, materials, sprites }) {
  const group = new THREE.Group();
  group.name = 'TerrainAndEnvironmentModule';

  // 1. Sculpted polar seabed rock plateau, cliff skirt & underside closure cap
  const { terrainGroup, rimContour } = buildSeabedPlateau(materials);
  group.add(terrainGroup);

  // 2. Precision chamfered diorama base plinth rim, cyan trim band & 16 titanium gussets
  const plinthGroup = buildDioramaPlinth(rimContour, materials);
  group.add(plinthGroup);

  // 3B. 6 sculpted hydrothermal chimneys, deep-sea tube worms, trench light & 2 exhaust nozzles
  const {
    ventGroup,
    chimneySpecs,
    chimneyMouths,
    exhaustMouths,
    mouthSprites,
    ventLight,
  } = buildHydrothermalVentsAndExhausts(materials, sprites);
  group.add(ventGroup);

  // 3A. ~116 sculpted angular basalt boulders, rock spires & talus slabs avoiding all pads
  const rockGroup = buildBasaltRockOutcrops(materials, chimneySpecs);
  group.add(rockGroup);

  // 3C. 260 rising hydrothermal mineral plumes & micro-bubbles (6 chimneys + 2 station exhausts)
  const { plumeGroup, smokeMat, bubMat } = buildHydrothermalPlumeSystems(
    chimneyMouths,
    exhaustMouths,
    sprites
  );
  group.add(plumeGroup);

  // 4. Sky dome, marine snow (1,400), distant bioluminescence (150), 5 caustic pools, 3D sonar pulse
  const {
    atmoGroup,
    domeMat,
    snowMat,
    bioMat,
    causticMaterials,
    sonarGroup,
    sonarMat,
    waveRingMat,
    echoRingMat,
    sonarLight,
  } = buildUnderwaterAtmosphere(sprites);
  group.add(atmoGroup);

  if (scene) {
    scene.add(group);
  }

  // Sonar pulse animation state
  const SONAR_DURATION = 3.2;
  const SONAR_START_R = 2.0;
  const SONAR_END_R = 58.0;
  let sonarActive = false;
  let sonarElapsed = 0;

  function triggerSonarPulse() {
    sonarActive = true;
    sonarElapsed = 0;
    sonarGroup.visible = true;
    sonarGroup.scale.setScalar(SONAR_START_R);
    sonarMat.uniforms.uProgress.value = 0;
    waveRingMat.uniforms.uProgress.value = 0;
    echoRingMat.uniforms.uProgress.value = 0;
    sonarLight.intensity = 12.0;
  }

  function update(time, dt, lightingState = {}) {
    const safeDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0.016;
    const searchMult = lightingState?.searchlightMult ?? 1.0;
    const ambientMult = lightingState?.ambientMult ?? 1.0;

    // Update abyssal deep-water sky dome
    domeMat.uniforms.uTime.value = time;
    domeMat.uniforms.uScatterBoost.value = THREE.MathUtils.clamp(0.45 + ambientMult * 0.55, 0.45, 1.45);

    // Update drifting marine snow & distant bioluminescence
    snowMat.uniforms.uTime.value = time;
    snowMat.uniforms.uOpacityBoost.value = THREE.MathUtils.clamp(
      0.55 + ambientMult * 0.32 + searchMult * 0.18,
      0.45,
      1.35
    );
    bioMat.uniforms.uTime.value = time;
    bioMat.uniforms.uBoost.value = ambientMult < 0.7 ? 1.18 : 0.96;

    // Update hydrothermal mineral plumes & rising exhaust bubbles
    smokeMat.uniforms.uTime.value = time;
    smokeMat.uniforms.uIntensity.value = THREE.MathUtils.clamp(ambientMult * 0.7 + searchMult * 0.3, 0.4, 1.5);
    bubMat.uniforms.uTime.value = time;
    bubMat.uniforms.uOpacityBoost.value = THREE.MathUtils.clamp(0.65 + searchMult * 0.35, 0.5, 1.4);

    // Subtle organic volcanic flicker on hydrothermal trench PointLight & vent throat shimmer
    const flicker =
      0.88 +
      0.10 * Math.sin(time * 2.7) +
      0.06 * Math.sin(time * 6.1 + 1.4) +
      0.03 * Math.cos(time * 11.3);
    ventLight.intensity = ventLight.userData.baseIntensity * flicker * (0.82 + 0.18 * ambientMult);

    for (let i = 0; i < mouthSprites.length; i++) {
      const sp = mouthSprites[i];
      const ph = sp.userData.phase;
      const pulse = 0.88 + 0.16 * Math.sin(time * 3.1 + ph) + 0.06 * Math.cos(time * 7.4 + ph);
      const s = sp.userData.baseScale * pulse;
      sp.scale.set(s, s, 1);
      sp.material.opacity = 0.16 + 0.08 * pulse;
    }

    // Update 5 animated underwater caustic scatter pools
    const causticIntensity = THREE.MathUtils.clamp(searchMult * 0.82 + ambientMult * 0.24, 0.42, 1.75);
    for (let i = 0; i < causticMaterials.length; i++) {
      causticMaterials[i].uniforms.uTime.value = time;
      causticMaterials[i].uniforms.uIntensity.value = causticIntensity;
    }

    // Update 3D Acoustic Sonar Scan Pulse expansion (2m -> 58m over 3.2s)
    if (sonarActive) {
      sonarElapsed += safeDt;
      const p = Math.min(sonarElapsed / SONAR_DURATION, 1.0);
      if (p >= 1.0) {
        sonarActive = false;
        sonarGroup.visible = false;
        sonarMat.uniforms.uProgress.value = 0;
        waveRingMat.uniforms.uProgress.value = 0;
        echoRingMat.uniforms.uProgress.value = 0;
        sonarLight.intensity = 0;
      } else {
        const eased = 1.0 - Math.pow(1.0 - p, 1.32);
        const radius = SONAR_START_R + (SONAR_END_R - SONAR_START_R) * eased;
        sonarGroup.scale.setScalar(radius);
        sonarMat.uniforms.uProgress.value = p;
        waveRingMat.uniforms.uProgress.value = p;
        echoRingMat.uniforms.uProgress.value = Math.max(0, (p - 0.08) / 0.92);
        // Subtle tactical cyan highlight wave wash over station & rock plateau
        const waveEnv = Math.sin(p * Math.PI) * (1.0 - p * 0.35);
        sonarLight.intensity = 9.0 * waveEnv;
      }
    }
  }

  return {
    group,
    update,
    triggerSonarPulse,
    lights: [ventLight, sonarLight],
    beamMaterials: causticMaterials,
  };
}
