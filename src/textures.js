import * as THREE from 'three';
import { PALETTE } from './config.js';

/**
 * Procedural PBR Texture & Shared Material Library for ABYSSAL STATION IX
 * Clean, crisp industrial sci-fi realism: marine ceramic white, safety orange,
 * brushed gunmetal titanium, stratified deep cyan-grey basalt, and warm lit interiors.
 */

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finalizeTexture(canvas, { repeatX = 1, repeatY = 1, srgb = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Industrial Marine Hull Plating (white ceramic or safety orange or gunmetal)
 * Generates matching albedo + bump + roughness maps with panel seams, bolts, and subtle brine streaks.
 */
function createHullPanelTextures(baseHex, seamHex, accentHex, seed = 101) {
  const size = 512;
  const rand = seededRand(seed);

  const albedoC = makeCanvas(size, size);
  const bumpC = makeCanvas(size, size);
  const roughC = makeCanvas(size, size);

  const actx = albedoC.getContext('2d');
  const bctx = bumpC.getContext('2d');
  const rctx = roughC.getContext('2d');

  // Base coats
  actx.fillStyle = baseHex;
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#747474'; // ~0.45 roughness
  rctx.fillRect(0, 0, size, size);

  // Subtle tonal panel variation in a 4x4 grid
  const cols = 4;
  const rows = 4;
  const cw = size / cols;
  const ch = size / rows;

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const shade = (rand() - 0.5) * 14;
      actx.fillStyle = shade > 0 ? `rgba(255,255,255,${shade / 255})` : `rgba(0,15,24,${-shade / 255})`;
      actx.fillRect(gx * cw + 2, gy * ch + 2, cw - 4, ch - 4);

      const rShade = 104 + Math.floor(rand() * 34);
      rctx.fillStyle = `rgb(${rShade},${rShade},${rShade})`;
      rctx.fillRect(gx * cw + 2, gy * ch + 2, cw - 4, ch - 4);
    }
  }

  // Fine brushed grain + subtle vertical brine weathering
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 1 + rand() * 2;
    const h = 14 + rand() * 55;
    actx.fillStyle = `rgba(12, 28, 38, ${0.015 + rand() * 0.03})`;
    actx.fillRect(x, y, w, h);
    rctx.fillStyle = `rgba(195, 195, 195, ${0.04 + rand() * 0.06})`;
    rctx.fillRect(x, y, w, h);
  }

  // Crisp bevelled panel seams
  actx.strokeStyle = seamHex;
  actx.lineWidth = 2.5;
  bctx.strokeStyle = '#303030';
  bctx.lineWidth = 3;
  rctx.strokeStyle = '#c8c8c8';
  rctx.lineWidth = 3;

  for (let i = 0; i <= cols; i++) {
    const x = i * cw;
    actx.beginPath(); actx.moveTo(x, 0); actx.lineTo(x, size); actx.stroke();
    bctx.beginPath(); bctx.moveTo(x, 0); bctx.lineTo(x, size); bctx.stroke();
    rctx.beginPath(); rctx.moveTo(x, 0); rctx.lineTo(x, size); rctx.stroke();
  }
  for (let j = 0; j <= rows; j++) {
    const y = j * ch;
    actx.beginPath(); actx.moveTo(0, y); actx.lineTo(size, y); actx.stroke();
    bctx.beginPath(); bctx.moveTo(0, y); bctx.lineTo(size, y); bctx.stroke();
    rctx.beginPath(); rctx.moveTo(0, y); rctx.lineTo(size, y); rctx.stroke();
  }

  // Subtle highlight lip along seam edges
  actx.strokeStyle = 'rgba(255,255,255,0.16)';
  actx.lineWidth = 1;
  for (let i = 0; i < cols; i++) {
    actx.beginPath(); actx.moveTo(i * cw + 2.5, 0); actx.lineTo(i * cw + 2.5, size); actx.stroke();
  }
  for (let j = 0; j < rows; j++) {
    actx.beginPath(); actx.moveTo(0, j * ch + 2.5); actx.lineTo(size, j * ch + 2.5); actx.stroke();
  }

  // Corner titanium rivets & fasteners
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const x0 = gx * cw;
      const y0 = gy * ch;
      const pts = [
        [x0 + 9, y0 + 9], [x0 + cw - 9, y0 + 9],
        [x0 + 9, y0 + ch - 9], [x0 + cw - 9, y0 + ch - 9],
        [x0 + cw * 0.5, y0 + 9], [x0 + cw * 0.5, y0 + ch - 9],
      ];
      for (const [px, py] of pts) {
        actx.fillStyle = 'rgba(20,30,38,0.45)';
        actx.beginPath(); actx.arc(px, py, 2.2, 0, Math.PI * 2); actx.fill();
        bctx.fillStyle = '#c8c8c8';
        bctx.beginPath(); bctx.arc(px, py, 2.2, 0, Math.PI * 2); bctx.fill();
      }
    }
  }

  // Optional clean technical accent stripe & micro-stencil
  if (accentHex) {
    actx.fillStyle = accentHex;
    actx.fillRect(0, ch * 2 - 14, size, 8);
    actx.fillStyle = 'rgba(18, 28, 36, 0.55)';
    actx.font = 'bold 11px monospace';
    actx.fillText('SEC-09 // 384 BAR', 16, ch * 2 - 20);
    actx.fillText('ABYSSAL-IX', cw * 2 + 16, ch - 18);
  }

  return {
    map: finalizeTexture(albedoC, { repeatX: 2, repeatY: 2, srgb: true }),
    bumpMap: finalizeTexture(bumpC, { repeatX: 2, repeatY: 2, srgb: false }),
    roughnessMap: finalizeTexture(roughC, { repeatX: 2, repeatY: 2, srgb: false }),
  };
}

/**
 * Stratified Deep-Sea Basalt & Cyan-Grey Sediment Rock Texture
 */
function createSeabedRockTextures() {
  const size = 512;
  const rand = seededRand(404);
  const albedoC = makeCanvas(size, size);
  const bumpC = makeCanvas(size, size);
  const roughC = makeCanvas(size, size);

  const actx = albedoC.getContext('2d');
  const bctx = bumpC.getContext('2d');
  const rctx = roughC.getContext('2d');

  actx.fillStyle = '#1b2b34';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#787878';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#d4d4d4';
  rctx.fillRect(0, 0, size, size);

  // Sedimentary bands + basalt mineral striations
  for (let y = 0; y < size; y += 3) {
    const wave = Math.sin(y * 0.06) * 0.5 + Math.cos(y * 0.17) * 0.5;
    const tone = wave > 0 ? `rgba(52, 79, 94, ${0.12 + wave * 0.14})` : `rgba(10, 18, 24, ${0.16 - wave * 0.15})`;
    actx.fillStyle = tone;
    actx.fillRect(0, y, size, 3);
    const bVal = Math.floor(120 + wave * 38);
    bctx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    bctx.fillRect(0, y, size, 3);
  }

  // Fine basalt fracture flecks & seabed silt ripples
  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 1 + rand() * 5.5;
    const bright = rand() > 0.48;
    actx.fillStyle = bright
      ? `rgba(68, 98, 114, ${0.06 + rand() * 0.12})`
      : `rgba(8, 14, 19, ${0.08 + rand() * 0.16})`;
    actx.beginPath();
    actx.ellipse(x, y, rad * 1.6, rad * 0.75, (rand() - 0.5) * 0.5, 0, Math.PI * 2);
    actx.fill();

    const bv = bright ? 155 + Math.floor(rand() * 75) : 35 + Math.floor(rand() * 65);
    bctx.fillStyle = `rgba(${bv},${bv},${bv},0.35)`;
    bctx.beginPath();
    bctx.ellipse(x, y, rad * 1.4, rad * 0.7, 0, 0, Math.PI * 2);
    bctx.fill();
  }

  // Subtle mineral fracture cracks
  for (let i = 0; i < 38; i++) {
    let x = rand() * size;
    let y = rand() * size;
    actx.strokeStyle = 'rgba(7, 13, 18, 0.45)';
    actx.lineWidth = 1 + rand() * 1.5;
    bctx.strokeStyle = '#202020';
    bctx.lineWidth = 2;
    actx.beginPath();
    bctx.beginPath();
    actx.moveTo(x, y);
    bctx.moveTo(x, y);
    for (let s = 0; s < 7; s++) {
      x += (rand() - 0.5) * 42;
      y += (rand() - 0.35) * 28;
      actx.lineTo(x, y);
      bctx.lineTo(x, y);
    }
    actx.stroke();
    bctx.stroke();
  }

  return {
    map: finalizeTexture(albedoC, { repeatX: 6, repeatY: 6, srgb: true }),
    bumpMap: finalizeTexture(bumpC, { repeatX: 6, repeatY: 6, srgb: false }),
    roughnessMap: finalizeTexture(roughC, { repeatX: 6, repeatY: 6, srgb: false }),
  };
}

/**
 * Industrial Perforated Metal Grating & Catwalk Texture
 */
function createGratingTextures() {
  const size = 256;
  const albedoC = makeCanvas(size, size);
  const bumpC = makeCanvas(size, size);
  const actx = albedoC.getContext('2d');
  const bctx = bumpC.getContext('2d');

  actx.fillStyle = '#27343e';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#9a9a9a';
  bctx.fillRect(0, 0, size, size);

  // Heavy border beams
  actx.strokeStyle = '#3d505e';
  actx.lineWidth = 8;
  actx.strokeRect(4, 4, size - 8, size - 8);

  // Perforated slots
  const step = 16;
  for (let y = 12; y < size - 12; y += step) {
    for (let x = 12; x < size - 12; x += step) {
      actx.fillStyle = '#0f171d';
      actx.fillRect(x, y, 10, 10);
      bctx.fillStyle = '#1d1d1d';
      bctx.fillRect(x, y, 10, 10);
      actx.fillStyle = 'rgba(180,210,225,0.14)';
      actx.fillRect(x, y - 1, 10, 1);
    }
  }

  return {
    map: finalizeTexture(albedoC, { repeatX: 4, repeatY: 4, srgb: true }),
    bumpMap: finalizeTexture(bumpC, { repeatX: 4, repeatY: 4, srgb: false }),
  };
}

/**
 * Caution Chevron Striping Texture (Industrial Orange / Dark Gunmetal)
 */
function createHazardTexture() {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1e2830';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#e8631a';
  const stripeW = 32;
  for (let i = -size; i < size * 2; i += stripeW * 2) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + stripeW, 0);
    ctx.lineTo(i + stripeW - size, size);
    ctx.lineTo(i - size, size);
    ctx.closePath();
    ctx.fill();
  }
  // Subtle grime overlay so it's industrial and crisp, not cartoonish
  ctx.fillStyle = 'rgba(10, 20, 28, 0.14)';
  ctx.fillRect(0, 0, size, size);
  return finalizeTexture(c, { repeatX: 2, repeatY: 1, srgb: true });
}

/**
 * Illuminated Interior Console / Telemetry Display Texture
 */
function createConsoleScreenTexture() {
  const w = 512;
  const h = 256;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#061520';
  ctx.fillRect(0, 0, w, h);

  // Subtle grid
  ctx.strokeStyle = 'rgba(56, 232, 255, 0.18)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 24) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  for (let y = 0; y < h; y += 24) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }

  // Bathymetry sonar ring on left
  ctx.strokeStyle = '#38e8ff';
  ctx.lineWidth = 2;
  for (const r of [24, 46, 68]) {
    ctx.beginPath(); ctx.arc(100, 128, r, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(56, 232, 255, 0.22)';
  ctx.beginPath(); ctx.moveTo(100, 128); ctx.arc(100, 128, 68, -0.7, 0.15); ctx.closePath(); ctx.fill();

  // Waveform / depth graph center
  ctx.strokeStyle = '#ff9a44';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let x = 200; x < 380; x += 6) {
    const y = 110 + Math.sin(x * 0.08) * 24 + Math.cos(x * 0.21) * 10;
    if (x === 200) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Telemetry status bars right
  const barColors = ['#38e8ff', '#38e8ff', '#ff9a44', '#34d399', '#38e8ff', '#ff9a44'];
  barColors.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(405, 34 + i * 30, 32 + ((i * 23) % 58), 14);
  });

  // Header bar
  ctx.fillStyle = '#ff9a44';
  ctx.font = 'bold 16px monospace';
  ctx.fillText('DEPTH -3840M   PRESSURE 384.2 BAR   SYS NOMINAL', 22, 26);

  return finalizeTexture(c, { repeatX: 1, repeatY: 1, srgb: true });
}

/**
 * Stenciled Industrial Module Decal Texture (e.g. "HAB-01", "TRITON-09", "BAY-C")
 */
export function createStencilDecalTexture(title, subtitle = '3840M // HIGH PRESSURE', bg = '#dce4ea', fg = '#1a252d', accent = '#e8611a') {
  const w = 512;
  const h = 256;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, w, 28);
  ctx.fillRect(0, h - 14, w, 14);

  ctx.strokeStyle = 'rgba(20,30,38,0.28)';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 42, w - 28, h - 70);

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let titleSize = 74;
  ctx.font = `bold ${titleSize}px "SF Mono", Menlo, Consolas, monospace`;
  const maxTitleW = w - 58;
  const measuredTitle = ctx.measureText(title).width;
  if (measuredTitle > maxTitleW) {
    titleSize = Math.max(30, Math.floor(titleSize * (maxTitleW / measuredTitle)));
    ctx.font = `bold ${titleSize}px "SF Mono", Menlo, Consolas, monospace`;
  }
  ctx.fillText(title, w / 2, h / 2 - 4);

  let subSize = 22;
  ctx.font = `bold ${subSize}px "SF Mono", Menlo, Consolas, monospace`;
  const measuredSub = ctx.measureText(subtitle).width;
  if (measuredSub > maxTitleW) {
    subSize = Math.max(13, Math.floor(subSize * (maxTitleW / measuredSub)));
    ctx.font = `bold ${subSize}px "SF Mono", Menlo, Consolas, monospace`;
  }
  ctx.fillStyle = accent;
  ctx.fillText(subtitle, w / 2, h - 54);

  return finalizeTexture(c, { repeatX: 1, repeatY: 1, srgb: true });
}

/**
 * Soft Radial Glow Sprite (for bubbles, marine snow, searchlight flares, sparks, bioluminescence)
 */
export function createSoftGlowSprite(innerColor = '#ffffff', outerColor = 'rgba(138, 217, 255, 0)') {
  const size = 128;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, innerColor);
  g.addColorStop(0.28, innerColor);
  g.addColorStop(0.65, outerColor.replace(/[\d.]+\)$/, '0.28)'));
  g.addColorStop(1.0, outerColor);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Bubble ring sprite with crisp specular highlight
 */
export function createBubbleSprite() {
  const size = 128;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const g = ctx.createRadialGradient(cx - 14, cy - 14, 6, cx, cy, 52);
  g.addColorStop(0.0, 'rgba(235, 252, 255, 0.92)');
  g.addColorStop(0.22, 'rgba(165, 232, 255, 0.32)');
  g.addColorStop(0.76, 'rgba(110, 200, 235, 0.14)');
  g.addColorStop(0.92, 'rgba(205, 244, 255, 0.62)');
  g.addColorStop(1.0, 'rgba(160, 225, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, 54, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates the full shared material library for the station so every module shares
 * consistent PBR calibration, roughness, metalness, and clean underwater look.
 */
export function createMaterialLibrary() {
  const whiteHullTex = createHullPanelTextures('#dce4ea', '#788996', '#e8611a', 101);
  const greyHullTex = createHullPanelTextures('#9eb0bd', '#556573', null, 202);
  const orangeHullTex = createHullPanelTextures('#e8611a', '#8c340b', '#dce4ea', 303);
  const darkMetalTex = createHullPanelTextures('#25323c', '#121a20', null, 405);
  const rockTex = createSeabedRockTextures();
  const gratingTex = createGratingTextures();
  const hazardTex = createHazardTexture();
  const consoleTex = createConsoleScreenTexture();

  const materials = {
    hullWhite: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: whiteHullTex.map,
      bumpMap: whiteHullTex.bumpMap,
      bumpScale: 0.035,
      roughnessMap: whiteHullTex.roughnessMap,
      roughness: 0.44,
      metalness: 0.28,
    }),
    hullWhiteClean: new THREE.MeshStandardMaterial({
      color: PALETTE.hullWhite,
      roughness: 0.36,
      metalness: 0.25,
    }),
    hullGrey: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: greyHullTex.map,
      bumpMap: greyHullTex.bumpMap,
      bumpScale: 0.035,
      roughnessMap: greyHullTex.roughnessMap,
      roughness: 0.5,
      metalness: 0.45,
    }),
    industrialOrange: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: orangeHullTex.map,
      bumpMap: orangeHullTex.bumpMap,
      bumpScale: 0.03,
      roughnessMap: orangeHullTex.roughnessMap,
      roughness: 0.4,
      metalness: 0.22,
    }),
    industrialOrangeSolid: new THREE.MeshStandardMaterial({
      color: PALETTE.industrialOrange,
      roughness: 0.38,
      metalness: 0.24,
    }),
    titaniumDark: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: darkMetalTex.map,
      bumpMap: darkMetalTex.bumpMap,
      bumpScale: 0.04,
      roughnessMap: darkMetalTex.roughnessMap,
      roughness: 0.46,
      metalness: 0.72,
    }),
    titaniumFrame: new THREE.MeshStandardMaterial({
      color: PALETTE.titaniumFrame,
      roughness: 0.38,
      metalness: 0.78,
    }),
    chromeHydraulic: new THREE.MeshStandardMaterial({
      color: 0xd9e8f0,
      roughness: 0.16,
      metalness: 0.94,
    }),
    rubberHose: new THREE.MeshStandardMaterial({
      color: 0x151e24,
      roughness: 0.82,
      metalness: 0.08,
    }),
    grating: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: gratingTex.map,
      bumpMap: gratingTex.bumpMap,
      bumpScale: 0.06,
      roughness: 0.52,
      metalness: 0.68,
    }),
    hazard: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: hazardTex,
      roughness: 0.48,
      metalness: 0.22,
    }),
    rockSeabed: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: rockTex.map,
      bumpMap: rockTex.bumpMap,
      bumpScale: 0.28,
      roughnessMap: rockTex.roughnessMap,
      roughness: 0.92,
      metalness: 0.06,
      vertexColors: true,
    }),
    plinthSlate: new THREE.MeshStandardMaterial({
      color: PALETTE.plinthMetal,
      roughness: 0.42,
      metalness: 0.78,
    }),
    plinthTrim: new THREE.MeshStandardMaterial({
      color: PALETTE.plinthTrim,
      emissive: new THREE.Color(0x0d384c),
      emissiveIntensity: 0.6,
      roughness: 0.35,
      metalness: 0.8,
    }),
    pressureGlass: new THREE.MeshPhysicalMaterial({
      color: 0x89cde6,
      roughness: 0.08,
      metalness: 0.05,
      transmission: 0.72,
      thickness: 0.45,
      ior: 1.48,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
    // Emissive lighting materials (drive selective bloom cleanly!)
    emissiveWarmCabin: new THREE.MeshStandardMaterial({
      color: 0xffd2a1,
      emissive: new THREE.Color(PALETTE.interiorAmber),
      emissiveIntensity: 2.1,
      roughness: 0.2,
      metalness: 0.0,
    }),
    emissiveWarmDim: new THREE.MeshStandardMaterial({
      color: 0xffb370,
      emissive: new THREE.Color(0xd96b22),
      emissiveIntensity: 1.25,
      roughness: 0.3,
      metalness: 0.0,
    }),
    emissiveSearchlight: new THREE.MeshStandardMaterial({
      color: 0xf4fcff,
      emissive: new THREE.Color(PALETTE.searchlightWhite),
      emissiveIntensity: 3.4,
      roughness: 0.1,
      metalness: 0.0,
    }),
    emissiveCyanHolo: new THREE.MeshStandardMaterial({
      color: 0x9cf4ff,
      emissive: new THREE.Color(PALETTE.sonarCyan),
      emissiveIntensity: 1.9,
      roughness: 0.15,
      metalness: 0.1,
      transparent: true,
      opacity: 0.86,
    }),
    emissiveOrangeBeacon: new THREE.MeshStandardMaterial({
      color: 0xffa654,
      emissive: new THREE.Color(0xff6a1a),
      emissiveIntensity: 2.8,
      roughness: 0.2,
      metalness: 0.0,
    }),
    emissiveGreenStatus: new THREE.MeshStandardMaterial({
      color: 0x86efac,
      emissive: new THREE.Color(PALETTE.statusGreen),
      emissiveIntensity: 2.0,
      roughness: 0.2,
      metalness: 0.0,
    }),
    consoleScreen: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: consoleTex,
      emissiveMap: consoleTex,
      emissive: new THREE.Color(0xa6ecff),
      emissiveIntensity: 1.35,
      roughness: 0.2,
      metalness: 0.1,
    }),
    ventMineralGlow: new THREE.MeshStandardMaterial({
      color: 0x3b1e14,
      emissive: new THREE.Color(PALETTE.ventGlow),
      emissiveIntensity: 1.4,
      roughness: 0.78,
      metalness: 0.1,
    }),
  };

  const sprites = {
    glowWhite: createSoftGlowSprite('#f0fbff', 'rgba(135, 220, 255, 0)'),
    glowCyan: createSoftGlowSprite('#7ef7ff', 'rgba(34, 211, 238, 0)'),
    glowOrange: createSoftGlowSprite('#ffd499', 'rgba(255, 110, 30, 0)'),
    bubble: createBubbleSprite(),
  };

  return { materials, sprites };
}
