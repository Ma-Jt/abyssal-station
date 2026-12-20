import * as THREE from 'three';
import { PALETTE, PADS, getTerrainHeight } from '../config.js';
import { createStencilDecalTexture } from '../textures.js';
import { createVolumetricBeamMesh, createCausticPoolMaterial } from '../shaders.js';

/**
 * ABYSSAL STATION IX — Zones 1–4 Dock, Geothermal Ridge, Diver Yard & Subsea Infrastructure
 * Procedural industrial marine engineering assembly:
 *   Zone 1: Pad C Submarine Moonpool & Drydock Berth (clamps, gantries, approach strips, control bunker)
 *   Zone 2: Pad D Geothermal Power & Telemetry Ridge (twin condenser towers, transformer, conduit bridge, searchlight mast)
 *   Zone 3: Pad E Saturation Diver Habitat, Wet-Airlock, A-Frame Diving Bell Winch, ROV Pad & Subsea Manifold
 *   Zone 4: Seabed Flanged Pipeline Network & 6 Perimeter Floodlight Stanchions
 */

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vMid = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();

function setShadows(obj, cast = true, receive = true) {
  obj.castShadow = cast;
  obj.receiveShadow = receive;
  return obj;
}

function addBox(parent, w, h, d, mat, x = 0, y = 0, z = 0, { cast = true, receive = true, rx = 0, ry = 0, rz = 0 } = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  if (rx || ry || rz) mesh.rotation.set(rx, ry, rz);
  setShadows(mesh, cast, receive);
  parent.add(mesh);
  return mesh;
}

function addCyl(parent, rTop, rBot, h, segs, mat, x = 0, y = 0, z = 0, { cast = true, receive = true, rx = 0, ry = 0, rz = 0 } = {}) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, segs), mat);
  mesh.position.set(x, y, z);
  if (rx || ry || rz) mesh.rotation.set(rx, ry, rz);
  setShadows(mesh, cast, receive);
  parent.add(mesh);
  return mesh;
}

/**
 * Connects two 3D points with a structural strut cylinder or box beam.
 */
function addStrut(parent, p1, p2, radius, mat, { segs = 8, cast = true, receive = true } = {}) {
  _vDir.subVectors(p2, p1);
  const len = _vDir.length();
  if (len < 1e-4) return null;
  _vMid.addVectors(p1, p2).multiplyScalar(0.5);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, segs), mat);
  mesh.position.copy(_vMid);
  _quat.setFromUnitVectors(_vUp, _vDir.normalize());
  mesh.quaternion.copy(_quat);
  setShadows(mesh, cast, receive);
  parent.add(mesh);
  return mesh;
}

/**
 * Creates a soft additive underwater halo sprite for floodlights and beacons.
 */
function createGlowSprite(texture, scale = 1.6, color = 0xffffff, opacity = 0.72) {
  const mat = new THREE.SpriteMaterial({
    map: texture,
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(scale, scale, 1);
  sprite.renderOrder = 7;
  return sprite;
}

/**
 * Creates an industrial stenciled metal plate inside a beveled titanium bezel with hooded light strip.
 */
function createStenciledSign(title, subtitle, width, height, materials, {
  bg = '#dce4ea',
  fg = '#162129',
  accent = '#e8611a',
  illuminated = true,
} = {}) {
  const g = new THREE.Group();
  const tex = createStencilDecalTexture(title, subtitle, bg, fg, accent);

  // Heavy outer gunmetal backing frame
  addBox(g, width + 0.16, height + 0.16, 0.12, materials.titaniumDark, 0, 0, -0.04, { cast: true, receive: true });
  // Orange corner brackets
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      addBox(g, 0.18, 0.18, 0.15, materials.industrialOrangeSolid, sx * (width * 0.5 + 0.02), sy * (height * 0.5 + 0.02), -0.02, { cast: false, receive: true });
    }
  }

  // Printed decal face
  const faceMat = new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: illuminated ? tex : null,
    emissive: illuminated ? new THREE.Color(0xcdeeff) : new THREE.Color(0x000000),
    emissiveIntensity: illuminated ? 0.58 : 0.0,
    roughness: 0.36,
    metalness: 0.18,
  });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), faceMat);
  face.position.set(0, 0, 0.032);
  g.add(face);

  if (illuminated) {
    // Hooded top LED brow bar
    addBox(g, width * 0.92, 0.07, 0.18, materials.titaniumFrame, 0, height * 0.5 + 0.08, 0.08, { cast: false, receive: false });
    addBox(g, width * 0.86, 0.035, 0.05, materials.emissiveSearchlight, 0, height * 0.5 + 0.035, 0.11, { cast: false, receive: false });
  }
  return g;
}

/**
 * Helper to create a single InstancedMesh of cylinders connecting pairs of 3D points.
 * Dramatically lowers draw calls for handrails, lattice masts, and trusses with zero visual compromise.
 */
function addInstancedStruts(parent, segments, mat, { segs = 6, cast = false, receive = true } = {}) {
  if (!segments.length) return null;
  const geo = new THREE.CylinderGeometry(1, 1, 1, segs);
  const inst = new THREE.InstancedMesh(geo, mat, segments.length);
  const m4 = new THREE.Matrix4();
  const sVec = new THREE.Vector3();
  for (let i = 0; i < segments.length; i++) {
    const { p1, p2, r } = segments[i];
    _vDir.subVectors(p2, p1);
    const len = Math.max(1e-4, _vDir.length());
    _vMid.addVectors(p1, p2).multiplyScalar(0.5);
    _quat.setFromUnitVectors(_vUp, _vDir.normalize());
    sVec.set(r, len, r);
    m4.compose(_vMid, _quat, sVec);
    inst.setMatrixAt(i, m4);
  }
  inst.instanceMatrix.needsUpdate = true;
  setShadows(inst, cast, receive);
  parent.add(inst);
  return inst;
}

/**
 * Industrial double-bar steel safety handrail run between two local points (p1 -> p2).
 */
function addHandrailRun(parent, p1, p2, mat, { height = 0.98, postSpacing = 1.35, toePlate = true } = {}) {
  const dir = new THREE.Vector3().subVectors(p2, p1);
  const len = dir.length();
  if (len < 0.15) return;
  const count = Math.max(2, Math.ceil(len / postSpacing) + 1);
  const g = new THREE.Group();
  const segs = [];

  // Stanchion posts
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const px = p1.x + dir.x * t;
    const py = p1.y + dir.y * t;
    const pz = p1.z + dir.z * t;
    segs.push({
      p1: new THREE.Vector3(px, py, pz),
      p2: new THREE.Vector3(px, py + height, pz),
      r: 0.025,
    });
  }

  // Top & mid rails
  segs.push({
    p1: p1.clone().add(new THREE.Vector3(0, height, 0)),
    p2: p2.clone().add(new THREE.Vector3(0, height, 0)),
    r: 0.025,
  });
  segs.push({
    p1: p1.clone().add(new THREE.Vector3(0, height * 0.52, 0)),
    p2: p2.clone().add(new THREE.Vector3(0, height * 0.52, 0)),
    r: 0.018,
  });
  addInstancedStruts(g, segs, mat, { segs: 6, cast: false, receive: true });

  // Industrial toe kick-plate
  if (toePlate) {
    const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.12, len), mat);
    plate.position.set(mid.x, mid.y + 0.06, mid.z);
    plate.rotation.y = Math.atan2(dir.x, dir.z);
    setShadows(plate, false, true);
    g.add(plate);
  }
  parent.add(g);
}

/**
 * Cast-steel industrial valve handwheel with spokes and stem hub.
 */
function createValveHandwheel(radius, wheelMat, stemMat) {
  const g = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.14, 10, 20), wheelMat);
  setShadows(rim, false, true);
  g.add(rim);

  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 4;
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.07, radius * 0.07, radius * 1.9, 6), wheelMat);
    spoke.rotation.z = ang;
    g.add(spoke);
  }
  addCyl(g, radius * 0.24, radius * 0.28, radius * 0.34, 8, stemMat, 0, 0, 0, { rx: Math.PI / 2, cast: false, receive: true });
  return g;
}

/**
 * Tapered 4-chord industrial lattice mast with X-bracing, base flange bolts, and top collar.
 */
function buildLatticeMast(parent, height, baseHalfW, topHalfW, bays, frameMat, darkMat, accentMat) {
  const g = new THREE.Group();

  // Heavy bolted base plate
  addBox(g, baseHalfW * 2.5, 0.14, baseHalfW * 2.5, darkMat, 0, 0.07, 0, { cast: true, receive: true });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addCyl(g, 0.045, 0.045, 0.22, 6, accentMat, sx * baseHalfW * 1.05, 0.13, sz * baseHalfW * 1.05, { cast: false, receive: false });
    }
  }

  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  // 4 corner chords + horizontal bays & alternating diagonal bracing (batched cleanly into 1 InstancedMesh!)
  const chordSegs = [];
  const braceSegs = [];
  for (const [sx, sz] of corners) {
    chordSegs.push({
      p1: new THREE.Vector3(sx * baseHalfW, 0.1, sz * baseHalfW),
      p2: new THREE.Vector3(sx * topHalfW, height, sz * topHalfW),
      r: 0.055,
    });
  }

  for (let b = 0; b < bays; b++) {
    const t0 = b / bays;
    const t1 = (b + 1) / bays;
    const y0 = 0.1 + t0 * (height - 0.1);
    const y1 = 0.1 + t1 * (height - 0.1);
    const w0 = THREE.MathUtils.lerp(baseHalfW, topHalfW, t0);
    const w1 = THREE.MathUtils.lerp(baseHalfW, topHalfW, t1);

    for (let side = 0; side < 4; side++) {
      const [ax, az] = corners[side];
      const [bx, bz] = corners[(side + 1) % 4];
      const pA0 = new THREE.Vector3(ax * w0, y0, az * w0);
      const pB0 = new THREE.Vector3(bx * w0, y0, bz * w0);
      const pA1 = new THREE.Vector3(ax * w1, y1, az * w1);
      const pB1 = new THREE.Vector3(bx * w1, y1, bz * w1);

      braceSegs.push({ p1: pA1, p2: pB1, r: 0.028 });
      if (b % 2 === 0) {
        braceSegs.push({ p1: pA0, p2: pB1, r: 0.022 });
      } else {
        braceSegs.push({ p1: pB0, p2: pA1, r: 0.022 });
      }
    }
  }
  addInstancedStruts(g, chordSegs, frameMat, { segs: 6, cast: true, receive: true });
  addInstancedStruts(g, braceSegs, frameMat, { segs: 5, cast: false, receive: true });

  // Top collar & cable conduit
  addBox(g, topHalfW * 2.55, 0.16, topHalfW * 2.55, darkMat, 0, height, 0, { cast: true, receive: true });
  addBox(g, topHalfW * 2.65, 0.07, topHalfW * 2.65, accentMat, 0, height + 0.1, 0, { cast: false, receive: true });
  addCyl(g, 0.032, 0.032, height * 0.96, 6, darkMat, baseHalfW * 0.65, height * 0.49, 0, { cast: false, receive: false });

  parent.add(g);
  return g;
}

/**
 * Creates an armored twin-head floodlight pod oriented toward a target world position,
 * complete with glare cowl, glowing lens, glow sprite, and volumetric light cone.
 */
function buildFloodlightPod({
  originWorld,
  aimWorld,
  materials,
  sprites,
  beamLength = 26,
  beamBottomRadius = 4.6,
  beamOpacity = 0.19,
  beamColor = PALETTE.searchlightBeam,
  twin = true,
  beamMaterials,
}) {
  const pod = new THREE.Group();
  pod.position.copy(originWorld);
  pod.lookAt(aimWorld);

  // Mounting yoke bracket
  addBox(pod, twin ? 1.15 : 0.62, 0.1, 0.14, materials.titaniumFrame, 0, -0.22, -0.1, { cast: false, receive: true });

  const offsets = twin ? [-0.34, 0.34] : [0];
  for (const ox of offsets) {
    // Lamp housing body
    addBox(pod, 0.52, 0.34, 0.38, materials.titaniumDark, ox, 0, 0, { cast: true, receive: true });
    // Rear cooling fins
    for (let fi = -2; fi <= 2; fi++) {
      addBox(pod, 0.03, 0.28, 0.12, materials.titaniumFrame, ox + fi * 0.09, 0, -0.22, { cast: false, receive: false });
    }
    // White ceramic top glare cowl
    addBox(pod, 0.56, 0.06, 0.48, materials.hullWhiteClean, ox, 0.18, 0.08, { cast: false, receive: true });
    // Safety-orange cheek accents
    addBox(pod, 0.05, 0.22, 0.32, materials.industrialOrangeSolid, ox - 0.27, 0, 0.03, { cast: false, receive: false });
    addBox(pod, 0.05, 0.22, 0.32, materials.industrialOrangeSolid, ox + 0.27, 0, 0.03, { cast: false, receive: false });
    // Glowing recessed lens face
    addBox(pod, 0.42, 0.24, 0.04, materials.emissiveSearchlight, ox, 0, 0.19, { cast: false, receive: false });

    // Crisp subtle lens flare sprite (natural HDR postfx bloom creates soft halation)
    if (sprites?.glowWhite) {
      const sp = createGlowSprite(sprites.glowWhite, twin ? 0.62 : 0.54, 0xe8f9ff, 0.34);
      sp.position.set(ox, 0, 0.24);
      pod.add(sp);
    }
  }

  // Soft volumetric searchlight cone projecting cleanly along local +Z
  const beam = createVolumetricBeamMesh({
    topRadius: twin ? 0.42 : 0.22,
    bottomRadius: beamBottomRadius,
    length: beamLength,
    color: beamColor,
    opacity: beamOpacity,
    power: 2.15,
  });
  beam.position.set(0, 0, 0.22);
  beam.userData.baseOpacity = beamOpacity;
  pod.add(beam);
  beamMaterials.push(beam.material);

  return pod;
}

/**
 * Builds a terrain-hugging flanged subsea pipe along XZ waypoints using CatmullRomCurve3 + TubeGeometry,
 * adding bolted collar flanges and seabed-grounded concrete saddle sleepers along the span.
 */
function buildSeabedFlangedPipe(parent, waypointsXZ, {
  radius = 0.19,
  clearance = 0.35,
  pipeMat,
  flangeMat,
  accentMat = null,
  sleeperMat,
  flangeSpacing = 3.2,
  sleeperSpacing = 3.6,
  addSleepers = true,
  lateralOffset = 0,
  yOverrides = null,
}) {
  // Densify waypoints along terrain so the curve smoothly tracks every slope & crest
  const pts3 = [];
  for (let i = 0; i < waypointsXZ.length; i++) {
    const [x, z] = waypointsXZ[i];
    // Compute local perpendicular normal for parallel pipe bundles
    const prev = waypointsXZ[Math.max(0, i - 1)];
    const next = waypointsXZ[Math.min(waypointsXZ.length - 1, i + 1)];
    const tx = next[0] - prev[0];
    const tz = next[1] - prev[1];
    const tLen = Math.hypot(tx, tz) || 1;
    const nx = -tz / tLen;
    const nz = tx / tLen;
    const wx = x + nx * lateralOffset;
    const wz = z + nz * lateralOffset;
    const wy = yOverrides && yOverrides[i] !== undefined ? yOverrides[i] : getTerrainHeight(wx, wz) + clearance;
    pts3.push(new THREE.Vector3(wx, wy, wz));
  }

  const curve = new THREE.CatmullRomCurve3(pts3, false, 'catmullrom', 0.45);
  const totalLen = curve.getLength();
  const tubularSegs = Math.max(24, Math.round(totalLen * 3.2));
  const tubeGeo = new THREE.TubeGeometry(curve, tubularSegs, radius, 12, false);
  const tube = new THREE.Mesh(tubeGeo, pipeMat);
  setShadows(tube, true, true);
  parent.add(tube);

  // Bolted collar flanges along curve tangent (batched via InstancedMesh!)
  const flangeCount = Math.max(2, Math.floor(totalLen / flangeSpacing));
  const numFlanges = flangeCount - 1;
  if (numFlanges > 0) {
    const flangeGeo = new THREE.CylinderGeometry(radius * 1.48, radius * 1.48, 0.14, 12);
    const flangeInst = new THREE.InstancedMesh(flangeGeo, flangeMat, numFlanges);
    const bandMats = [];
    const m4 = new THREE.Matrix4();
    const oneScale = new THREE.Vector3(1, 1, 1);

    for (let i = 1; i < flangeCount; i++) {
      const u = i / flangeCount;
      const pos = curve.getPointAt(u);
      const tan = curve.getTangentAt(u).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(_vUp, tan);
      m4.compose(pos, q, oneScale);
      flangeInst.setMatrixAt(i - 1, m4);

      if (accentMat && i % 2 === 0) {
        const bPos = pos.clone().addScaledVector(tan, 0.22);
        const bm = new THREE.Matrix4().compose(bPos, q, oneScale);
        bandMats.push(bm);
      }
    }
    flangeInst.instanceMatrix.needsUpdate = true;
    setShadows(flangeInst, false, true);
    parent.add(flangeInst);

    if (accentMat && bandMats.length > 0) {
      const bandGeo = new THREE.CylinderGeometry(radius * 1.18, radius * 1.18, 0.24, 12);
      const bandInst = new THREE.InstancedMesh(bandGeo, accentMat, bandMats.length);
      for (let bi = 0; bi < bandMats.length; bi++) {
        bandInst.setMatrixAt(bi, bandMats[bi]);
      }
      bandInst.instanceMatrix.needsUpdate = true;
      parent.add(bandInst);
    }
  }

  // Seabed concrete saddle sleepers grounded well below rock surface
  if (addSleepers) {
    const sleeperCount = Math.max(2, Math.floor(totalLen / sleeperSpacing));
    for (let i = 1; i < sleeperCount; i++) {
      const u = i / sleeperCount;
      const pos = curve.getPointAt(u);
      const tan = curve.getTangentAt(u);
      const yaw = Math.atan2(tan.x, tan.z);
      const groundY = getTerrainHeight(pos.x, pos.z);
      const topY = pos.y - radius * 0.72;
      const botY = groundY - 0.85;
      const h = Math.max(0.55, topY - botY);

      const sleeper = new THREE.Group();
      sleeper.position.set(pos.x, botY + h * 0.5, pos.z);
      sleeper.rotation.y = yaw;
      addBox(sleeper, 1.38, h, 0.42, sleeperMat, 0, 0, 0, { cast: true, receive: true });
      // Top steel saddle beam & pipe U-clamp bar
      addBox(sleeper, 1.46, 0.1, 0.48, flangeMat, 0, h * 0.5, 0, { cast: false, receive: true });
      parent.add(sleeper);
    }
  }

  return curve;
}

// ============================================================================
// MASTER BUILDER
// ============================================================================

export function buildDockAndInfra({ scene, materials, sprites }) {
  const group = new THREE.Group();
  group.name = 'DockAndInfraRoot';

  const lights = [];
  const beamMaterials = [];
  const causticMaterials = [];
  const strobeEntries = []; // { mat, sprite, mode: 'dock'|'airlock'|'nav', phase }

  // Interactive animation states
  let clampTarget = 0;
  let clampProgress = 0;
  let airlockTarget = 0;
  let airlockProgress = 0;
  let bellDepthTarget = 0.32;
  let bellDepthCurrent = 0.32;

  // Dedicated animated materials (cloned/owned so we never mutate shared materials)
  const dockStrobeMat = materials.emissiveOrangeBeacon.clone();
  const airlockStrobeMat = materials.emissiveOrangeBeacon.clone();
  const navStrobeMat = materials.emissiveOrangeBeacon.clone();
  const geoCoreMat = new THREE.MeshStandardMaterial({
    color: 0xffa654,
    emissive: new THREE.Color(0xe05212),
    emissiveIntensity: 1.85,
    roughness: 0.26,
    metalness: 0.08,
  });
  const rovHoloMat = materials.emissiveCyanHolo.clone();
  rovHoloMat.color.setHex(0x62d6ec);
  rovHoloMat.emissive.setHex(0x2eb6d4);
  rovHoloMat.emissiveIntensity = 0.85;
  rovHoloMat.opacity = 0.68;
  const airlockInteriorGlowMat = materials.emissiveWarmCabin.clone();

  // ==========================================================================
  // ZONE 1 — PAD C SUBMARINE MOONPOOL & DRYDOCK BERTH
  // ==========================================================================
  const berthOrigin = new THREE.Vector3(PADS.subDock.subHome.x, PADS.subDock.y, PADS.subDock.subHome.z);
  const berthYaw = PADS.subDock.subHome.yaw; // -0.26 rad
  const cosBerth = Math.cos(berthYaw);
  const sinBerth = Math.sin(berthYaw);

  const berthLocalToWorldXZ = (lx, lz) => [
    berthOrigin.x + lx * cosBerth + lz * sinBerth,
    berthOrigin.z - lx * sinBerth + lz * cosBerth,
  ];

  const berthGroup = new THREE.Group();
  berthGroup.name = 'PadC_SubmarineBerth';
  berthGroup.position.copy(berthOrigin);
  berthGroup.rotation.y = berthYaw;
  group.add(berthGroup);

  // --- 1A. Port & Starboard Concrete-and-Steel Cantilever Piers (local X = ±4.5, Z = -5.8..+4.2) ---
  const pierLen = 10.0;
  const pierCenterZ = -0.8; // spans -5.8 to +4.2
  const pierWidth = 2.15;

  for (const side of [-1, 1]) {
    const px = side * 4.55;
    const innerEdgeX = side * (4.55 - pierWidth * 0.5); // ±3.475
    const outerEdgeX = side * (4.55 + pierWidth * 0.5); // ±5.625

    // Main concrete/titanium pier deck slab, heavy solid caisson skirt & under-deck apron girder
    addBox(berthGroup, pierWidth, 0.56, pierLen, materials.hullGrey, px, -0.26, pierCenterZ);
    addBox(berthGroup, pierWidth * 0.92, 1.35, pierLen - 0.16, materials.titaniumDark, px, -1.2, pierCenterZ);
    // Solid reinforced outer concrete seawall retaining apron descending deep into trench walls
    addBox(berthGroup, 0.52, 4.4, pierLen - 0.3, materials.titaniumDark, outerEdgeX - side * 0.36, -3.4, pierCenterZ);
    // Hazard-chevron inner coping edge beam
    addBox(berthGroup, 0.26, 0.24, pierLen + 0.04, materials.hazard, innerEdgeX + side * 0.1, -0.02, pierCenterZ, { cast: false, receive: true });
    // Perforated steel catwalk grating walkway running down center of pier
    addBox(berthGroup, 1.32, 0.08, pierLen - 0.36, materials.grating, px + side * 0.08, 0.04, pierCenterZ, { cast: false, receive: true });
    // Safety-orange edge curbs
    addBox(berthGroup, 0.1, 0.14, pierLen - 0.2, materials.industrialOrangeSolid, outerEdgeX - side * 0.08, 0.09, pierCenterZ, { cast: false, receive: true });

    // Heavy underwater support pilings extending straight down to Y = -5.8 (deep below -4.2 basin floor!)
    const pilingZs = [-5.2, -2.8, -0.4, 2.0, 3.85];
    for (let pi = 0; pi < pilingZs.length; pi++) {
      const pz = pilingZs[pi];
      for (const xOff of [-0.58, 0.58]) {
        const lx = px + xOff;
        const [wx, wz] = berthLocalToWorldXZ(lx, pz);
        const terrainY = getTerrainHeight(wx, wz);
        const footWorldY = Math.min(-5.8, terrainY - 1.5);
        const localFootY = footWorldY - berthOrigin.y;
        const topY = -0.85;
        const legH = Math.max(1.5, topY - localFootY);

        addCyl(berthGroup, 0.3, 0.36, legH, 10, materials.titaniumDark, lx, localFootY + legH * 0.5, pz);
        // Upper capital collar flange
        addCyl(berthGroup, 0.44, 0.4, 0.34, 10, materials.titaniumFrame, lx, topY - 0.1, pz, { cast: false, receive: true });
        // Mid sacrificial anode / collar band
        addCyl(berthGroup, 0.37, 0.37, 0.18, 10, materials.hullGrey, lx, -2.9, pz, { cast: false, receive: false });
      }
      // Transverse brace between piling pair
      addStrut(
        berthGroup,
        new THREE.Vector3(px - 0.58, -1.6, pz),
        new THREE.Vector3(px + 0.58, -3.5, pz),
        0.09,
        materials.titaniumFrame,
        { segs: 6, cast: false, receive: false }
      );
      if (pi < pilingZs.length - 1) {
        const nextZ = pilingZs[pi + 1];
        addStrut(
          berthGroup,
          new THREE.Vector3(px - side * 0.58, -1.4, pz),
          new THREE.Vector3(px - side * 0.58, -3.6, nextZ),
          0.085,
          materials.titaniumFrame,
          { segs: 6, cast: false, receive: false }
        );
      }
    }

    // Safety-orange dock bumpers & elastomer fenders lining inner berth wall
    for (const fz of [-4.6, -2.9, -0.5, 0.7, 2.75, 3.8]) {
      const fx = innerEdgeX - side * 0.12;
      addBox(berthGroup, 0.24, 0.92, 0.62, materials.industrialOrange, fx, -0.45, fz);
      addBox(berthGroup, 0.12, 0.78, 0.48, materials.rubberHose, fx - side * 0.14, -0.45, fz, { cast: false, receive: true });
      // Top steel bumper cap
      addBox(berthGroup, 0.28, 0.08, 0.66, materials.titaniumDark, fx, 0.02, fz, { cast: false, receive: false });
    }
    // Continuous dark rubber rubbing strake along lower inner pier face
    addBox(berthGroup, 0.12, 0.24, pierLen - 0.4, materials.rubberHose, innerEdgeX - side * 0.05, -0.95, pierCenterZ, { cast: false, receive: true });

    // Mooring bollards & coiled hawsers
    for (const bz of [-4.4, -0.8, 2.95]) {
      const bx = innerEdgeX + side * 0.42;
      addBox(berthGroup, 0.54, 0.08, 0.54, materials.titaniumDark, bx, 0.08, bz, { cast: false, receive: true });
      addCyl(berthGroup, 0.13, 0.16, 0.42, 10, materials.titaniumFrame, bx, 0.3, bz);
      addCyl(berthGroup, 0.21, 0.17, 0.1, 10, materials.industrialOrangeSolid, bx, 0.5, bz, { cast: false, receive: true });
      // Coiled mooring rope torus
      const rope = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.045, 8, 16), materials.rubberHose);
      rope.position.set(bx, 0.19, bz);
      rope.rotation.x = Math.PI / 2;
      berthGroup.add(rope);
    }

    // Outer pier double handrails + end return rail
    addHandrailRun(
      berthGroup,
      new THREE.Vector3(outerEdgeX - side * 0.1, 0.04, -5.6),
      new THREE.Vector3(outerEdgeX - side * 0.1, 0.04, 4.05),
      materials.titaniumFrame
    );
    addHandrailRun(
      berthGroup,
      new THREE.Vector3(outerEdgeX - side * 0.1, 0.04, 4.05),
      new THREE.Vector3(innerEdgeX + side * 0.25, 0.04, 4.05),
      materials.titaniumFrame
    );

    // Hydraulic power & shore-power service cabinet on pier
    const cabX = px + side * 0.46;
    const cabZ = side < 0 ? -1.4 : 0.4;
    addBox(berthGroup, 0.62, 1.25, 0.96, materials.hullWhite, cabX, 0.66, cabZ);
    addBox(berthGroup, 0.66, 0.12, 1.0, materials.industrialOrangeSolid, cabX, 1.32, cabZ, { cast: false, receive: true });
    addBox(berthGroup, 0.04, 0.36, 0.52, materials.consoleScreen, cabX - side * 0.31, 0.92, cabZ, { cast: false, receive: false });
  }

  // --- 1B. North End Headwall Bulkhead (local Z = -5.8) ---
  const headwallZ = -6.55;
  addBox(berthGroup, 11.4, 1.2, 1.75, materials.hullGrey, 0, -0.58, headwallZ);
  // Deep concrete seawall extending straight down into the basin floor (-5.8)
  addBox(berthGroup, 11.2, 5.1, 1.5, materials.titaniumDark, 0, -3.45, headwallZ - 0.1);
  // Grated connecting crossover walkway along headwall top
  addBox(berthGroup, 10.6, 0.08, 1.25, materials.grating, 0, 0.04, headwallZ, { cast: false, receive: true });
  // Headwall angled concrete buttress ribs facing berth (+Z)
  for (const rx of [-2.8, -0.7, 0.7, 2.8]) {
    addBox(berthGroup, 0.36, 3.8, 0.55, materials.titaniumFrame, rx, -2.0, -5.68);
  }
  // Heavy orange hydraulic impact cushion bumpers at local Z = -5.55
  for (const bx of [-1.55, 1.55]) {
    addBox(berthGroup, 1.35, 1.05, 0.44, materials.industrialOrange, bx, -0.35, -5.52);
    addBox(berthGroup, 1.15, 0.84, 0.18, materials.rubberHose, bx, -0.35, -5.24, { cast: false, receive: true });
    // Twin gleaming hydraulic shock pistons behind bumper
    for (const sx of [-0.36, 0.36]) {
      addCyl(berthGroup, 0.08, 0.08, 0.45, 8, materials.chromeHydraulic, bx + sx, -0.35, -5.78, { rx: Math.PI / 2, cast: false, receive: false });
    }
  }
  // North headwall rear safety handrail (port side clear of NE control bunker)
  addHandrailRun(
    berthGroup,
    new THREE.Vector3(-5.45, 0.04, -7.32),
    new THREE.Vector3(1.1, 0.04, -7.32),
    materials.titaniumFrame
  );

  // --- 1C. Illuminated Subsea Approach Guide Strips (local X = ±3.88) ---
  // 9 sequential longitudinal strip pairs for runway chase animation
  const guideStripMats = [];
  const guideCount = 9;
  for (let i = 0; i < guideCount; i++) {
    const stripMat = new THREE.MeshStandardMaterial({
      color: 0x8ef7ff,
      emissive: new THREE.Color(PALETTE.sonarCyan),
      emissiveIntensity: 1.6,
      roughness: 0.18,
      metalness: 0.05,
    });
    guideStripMats.push(stripMat);

    const gz = THREE.MathUtils.lerp(-4.6, 3.6, i / (guideCount - 1));
    for (const side of [-1, 1]) {
      const gx = side * 3.45;
      // Recessed titanium armored housing
      addBox(berthGroup, 0.14, 0.22, 0.72, materials.titaniumDark, gx, -0.32, gz, { cast: false, receive: true });
      // Glowing waterproof LED landing strip bar
      addBox(berthGroup, 0.08, 0.11, 0.56, stripMat, gx - side * 0.06, -0.32, gz, { cast: false, receive: false });
    }
  }

  // --- 1D. Twin Overhead Servicing Gantry Arches (local Z = -3.2 and +1.8, width 9.8m, height 6.6m) ---
  const archZs = [-3.2, 1.8];
  const archHalfSpan = 4.9;
  const archHeight = 6.6;
  const berthFloodSpotPositions = [];

  for (let ai = 0; ai < archZs.length; ai++) {
    const az = archZs[ai];
    const arch = new THREE.Group();
    arch.position.set(0, 0, az);
    berthGroup.add(arch);

    for (const side of [-1, 1]) {
      const lx = side * archHalfSpan;
      // Heavy bolted pedestal foot with triangular stiffening gussets
      addBox(arch, 1.05, 0.24, 1.25, materials.titaniumDark, lx, 0.12, 0);
      addBox(arch, 0.18, 0.65, 0.82, materials.industrialOrangeSolid, lx - side * 0.42, 0.45, 0, { cast: false, receive: true });

      // Sculpted white ceramic outer box-rib leg with dark titanium inner I-beam web
      addBox(arch, 0.68, archHeight - 1.1, 0.86, materials.hullWhite, lx, (archHeight - 1.1) * 0.5 + 0.22, 0);
      addBox(arch, 0.24, archHeight - 1.2, 0.94, materials.titaniumDark, lx - side * 0.26, (archHeight - 1.1) * 0.5 + 0.22, 0);
      // Horizontal pressure stiffening ribs along leg
      for (const ry of [1.4, 2.8, 4.2]) {
        addBox(arch, 0.8, 0.14, 0.98, materials.titaniumFrame, lx, ry, 0, { cast: false, receive: true });
      }

      // Sculpted Safety-Orange Corner Knee (chamfered 45° elbow transitioning to crown beam)
      const knee = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.86, 0.94), materials.industrialOrange);
      knee.position.set(side * (archHalfSpan - 0.32), archHeight - 0.66, 0);
      knee.rotation.z = side * 0.62;
      setShadows(knee, true, true);
      arch.add(knee);

      // Inner titanium diagonal haunch brace under knee
      addStrut(
        arch,
        new THREE.Vector3(side * (archHalfSpan - 0.34), archHeight - 2.15, 0),
        new THREE.Vector3(side * (archHalfSpan - 1.75), archHeight - 0.42, 0),
        0.13,
        materials.titaniumFrame
      );

      // Flashing amber clearance beacon atop each gantry arch shoulder
      const beaconX = side * (archHalfSpan - 0.35);
      addCyl(arch, 0.16, 0.2, 0.24, 8, materials.titaniumDark, beaconX, archHeight + 0.18, 0, { cast: false, receive: true });
      addCyl(arch, 0.11, 0.12, 0.24, 10, dockStrobeMat, beaconX, archHeight + 0.4, 0, { cast: false, receive: false });
      const bSprite = sprites?.glowOrange ? createGlowSprite(sprites.glowOrange, 0.62, 0xff9933, 0.38) : null;
      if (bSprite) {
        bSprite.position.set(beaconX, archHeight + 0.42, 0);
        arch.add(bSprite);
      }
      strobeEntries.push({ mat: dockStrobeMat, sprite: bSprite, mode: 'dock', phase: ai * 1.5 + (side > 0 ? 0.5 : 0) });
    }

    // Overhead white ceramic & dark titanium twin-box crown bridge beam
    addBox(arch, archHalfSpan * 2 - 0.6, 0.72, 0.86, materials.hullWhite, 0, archHeight - 0.22, 0);
    addBox(arch, archHalfSpan * 2 - 1.1, 0.32, 0.98, materials.titaniumDark, 0, archHeight - 0.58, 0);
    // Top grated maintenance catwalk & guardrails
    addBox(arch, archHalfSpan * 2 - 1.2, 0.08, 1.12, materials.grating, 0, archHeight + 0.18, 0, { cast: false, receive: true });
    addHandrailRun(
      arch,
      new THREE.Vector3(-archHalfSpan + 0.8, archHeight + 0.22, -0.52),
      new THREE.Vector3(archHalfSpan - 0.8, archHeight + 0.22, -0.52),
      materials.titaniumFrame,
      { height: 0.82, toePlate: false }
    );
    addHandrailRun(
      arch,
      new THREE.Vector3(-archHalfSpan + 0.8, archHeight + 0.22, 0.52),
      new THREE.Vector3(archHalfSpan - 0.8, archHeight + 0.22, 0.52),
      materials.titaniumFrame,
      { height: 0.82, toePlate: false }
    );

    // 2 Downward Berth Floodlights per arch (total 4 downward berth floodlights!)
    for (const fx of [-2.35, 2.35]) {
      const lamp = new THREE.Group();
      lamp.position.set(fx, archHeight - 0.82, 0);
      // Aim cleanly down toward submarine cradle center
      const aimLocal = new THREE.Vector3(fx * 0.22, 0.4, az * 0.04);
      lamp.lookAt(aimLocal);
      arch.add(lamp);

      addBox(lamp, 0.56, 0.32, 0.36, materials.titaniumDark, 0, 0, 0, { cast: false, receive: true });
      addBox(lamp, 0.6, 0.08, 0.42, materials.hullWhiteClean, 0, 0.17, 0.05, { cast: false, receive: true });
      addBox(lamp, 0.46, 0.22, 0.04, materials.emissiveSearchlight, 0, 0, 0.19, { cast: false, receive: false });

      if (sprites?.glowWhite) {
        const ls = createGlowSprite(sprites.glowWhite, 0.62, 0xe2f8ff, 0.34);
        ls.position.set(0, 0, 0.23);
        lamp.add(ls);
      }

      const cone = createVolumetricBeamMesh({
        topRadius: 0.26,
        bottomRadius: 2.65,
        length: 7.4,
        color: PALETTE.searchlightBeam,
        opacity: 0.22,
        power: 2.0,
      });
      cone.position.set(0, 0, 0.21);
      lamp.add(cone);
      beamMaterials.push(cone.material);
      berthFloodSpotPositions.push(new THREE.Vector3(fx, archHeight - 0.82, az));
    }
  }

  // Longitudinal overhead monorail hoist tracks linking both gantry arches + traveling chain-hoist trolley
  for (const hx of [-1.25, 1.25]) {
    addBox(berthGroup, 0.22, 0.34, 6.4, materials.titaniumFrame, hx, archHeight - 0.88, -0.7);
    addBox(berthGroup, 0.28, 0.08, 6.4, materials.hazard, hx, archHeight - 1.06, -0.7, { cast: false, receive: false });
  }
  // Overhead traveling bridge hoist trolley
  const hoistGroup = new THREE.Group();
  hoistGroup.position.set(0, archHeight - 1.18, -0.5);
  addBox(hoistGroup, 2.85, 0.28, 0.72, materials.industrialOrange, 0, 0, 0);
  addCyl(hoistGroup, 0.26, 0.26, 0.9, 12, materials.titaniumDark, 0, -0.22, 0, { rz: Math.PI / 2 });
  addCyl(hoistGroup, 0.03, 0.03, 1.05, 6, materials.chromeHydraulic, 0, -0.78, 0, { cast: false, receive: false });
  addBox(hoistGroup, 0.28, 0.32, 0.16, materials.hazard, 0, -1.35, 0, { cast: false, receive: true });
  berthGroup.add(hoistGroup);

  // Illuminated stenciled gantry sign mounted cleanly proud on the front (+Z) face of the South gantry arch (zero handrail clipping!)
  const dockSign = createStenciledSign('DOCK-C', 'TRITON-09 BERTH // 3840M', 4.4, 1.24, materials, {
    bg: '#16232c',
    fg: '#e4f0f6',
    accent: '#e8611a',
    illuminated: true,
  });
  dockSign.position.set(0, archHeight - 0.22, 2.34);
  berthGroup.add(dockSign);

  // Real Light #1: Overhead Cool-White Berth SpotLight illuminating submarine cradle
  const dockSpot = new THREE.SpotLight(PALETTE.searchlightWhite, 120, 34, 0.72, 0.56, 1.6);
  dockSpot.position.set(0, archHeight - 0.55, -0.5);
  dockSpot.castShadow = false;
  dockSpot.userData = { baseIntensity: 120, lightRole: 'searchlight' };
  const dockSpotTarget = new THREE.Object3D();
  dockSpotTarget.position.set(0, 0.2, 0.2);
  berthGroup.add(dockSpotTarget);
  dockSpot.target = dockSpotTarget;
  berthGroup.add(dockSpot);
  lights.push(dockSpot);

  // Subtle caustic water-scatter floor pool in the submarine berth
  const berthCausticMat = createCausticPoolMaterial({ color: 0x62d2f2, opacity: 0.22 });
  causticMaterials.push(berthCausticMat);
  const berthCaustic = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 11.5), berthCausticMat);
  berthCaustic.rotation.x = -Math.PI / 2;
  berthCaustic.position.set(0, -4.15, 0.4);
  berthGroup.add(berthCaustic);

  // --- 1E. 4 Articulated Animated Hydraulic Docking Clamps (local X = ±3.8, Z = -2.2 and +1.6) ---
  const dockingClamps = [];
  for (const side of [-1, 1]) {
    for (const cz of [-2.2, 1.6]) {
      const clampRoot = new THREE.Group();
      clampRoot.position.set(side * 3.78, 0.08, cz);
      berthGroup.add(clampRoot);

      // Heavy bolted pier trunnion base & dual clevis cheeks
      addBox(clampRoot, 0.92, 0.22, 0.96, materials.titaniumDark, side * 0.28, 0.05, 0);
      for (const dz of [-0.34, 0.34]) {
        addBox(clampRoot, 0.68, 0.56, 0.14, materials.titaniumFrame, side * 0.1, 0.36, dz);
      }
      // Heavy chrome hinge axle pin
      addCyl(clampRoot, 0.1, 0.1, 0.92, 10, materials.chromeHydraulic, 0, 0.44, 0, { rx: Math.PI / 2, cast: false, receive: true });

      // Pivoting articulated curved cradle arm (pivots outward 0° -> 62°!)
      const pivot = new THREE.Group();
      pivot.position.set(0, 0.44, 0);
      clampRoot.add(pivot);

      // Upper arm segment reaching inward & upward from hinge (0,0) -> elbow (-side*0.88, +0.76)
      const seg1 = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.34, 0.44), materials.industrialOrange);
      seg1.position.set(-side * 0.44, 0.38, 0);
      seg1.rotation.z = -side * 0.71;
      setShadows(seg1, true, true);
      pivot.add(seg1);

      // Side titanium reinforcing gusset plates & bolt boss on elbow (-side*0.88, +0.76)
      for (const dz of [-0.24, 0.24]) {
        addBox(pivot, 0.44, 0.44, 0.08, materials.titaniumDark, -side * 0.88, 0.76, dz, { cast: false, receive: true });
      }
      addCyl(pivot, 0.1, 0.1, 0.56, 10, materials.chromeHydraulic, -side * 0.88, 0.76, 0, { rx: Math.PI / 2, cast: false });

      // Curved inner cradle forearm going from elbow (-side*0.88, +0.76) -> wrist (-side*1.66, +0.12)
      const seg2 = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.3, 0.4), materials.titaniumDark);
      seg2.position.set(-side * 1.27, 0.44, 0);
      seg2.rotation.z = side * 0.68;
      setShadows(seg2, true, true);
      pivot.add(seg2);

      // White ceramic & rubber pressure cradle pad facing inward toward submarine hull
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.66, 0.78), materials.hullWhite);
      pad.position.set(-side * 1.72, 0.08, 0);
      pad.rotation.z = side * 0.18;
      setShadows(pad, true, true);
      pivot.add(pad);
      addBox(pivot, 0.12, 0.56, 0.68, materials.rubberHose, -side * 1.83, 0.06, 0, { rz: side * 0.18, cast: false, receive: true });

      // Tip status LED atop elbow
      addBox(pivot, 0.12, 0.12, 0.16, dockStrobeMat, -side * 0.88, 1.04, 0, { cast: false, receive: false });

      // Hydraulic actuator cylinder pinned between pier base and arm mid-strut
      const hydBasePos = new THREE.Vector3(side * 0.62, 0.22, 0);
      const hydElbowLocal = new THREE.Vector3(-side * 0.44, 0.38, 0);

      const hydBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.82, 10), materials.titaniumFrame);
      setShadows(hydBarrel, false, true);
      clampRoot.add(hydBarrel);

      const hydRod = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.95, 10), materials.chromeHydraulic);
      setShadows(hydRod, false, true);
      clampRoot.add(hydRod);

      dockingClamps.push({
        side,
        pivot,
        hydBasePos,
        hydElbowLocal,
        hydBarrel,
        hydRod,
      });
    }
  }

  // --- 1F. Dock Control Bunker on NE pier near world (-10.4, 0.2, 10.2) ---
  // Anchored cleanly at NE junction of Headwall + Starboard Pier, receiving Main Base SW crew tube!
  const bunkerGroup = new THREE.Group();
  bunkerGroup.name = 'PadC_DockControlBunker';
  const bunkerWorldX = -10.1;
  const bunkerWorldZ = 9.7;
  const bunkerGroundY = getTerrainHeight(bunkerWorldX, bunkerWorldZ);
  bunkerGroup.position.set(bunkerWorldX, PADS.subDock.y, bunkerWorldZ);
  bunkerGroup.rotation.y = berthYaw;
  group.add(bunkerGroup);

  // Deep armored foundation plinth extending well below terrain/pier
  const bPlinthH = Math.max(2.6, PADS.subDock.y - (bunkerGroundY - 2.2));
  addBox(bunkerGroup, 3.65, bPlinthH, 3.35, materials.titaniumDark, 0, -bPlinthH * 0.5 + 0.16, 0);
  addBox(bunkerGroup, 3.8, 0.22, 3.5, materials.hazard, 0, 0.12, 0, { cast: false, receive: true });

  // Ground story armored core (Y = 0.2..2.65)
  addBox(bunkerGroup, 3.32, 2.45, 3.05, materials.hullWhite, 0, 1.45, 0);
  // Heavy vertical structural titanium corner pilasters
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(bunkerGroup, 0.34, 2.55, 0.34, materials.titaniumFrame, sx * 1.62, 1.45, sz * 1.48);
    }
  }
  // Safety-orange horizontal beltline
  addBox(bunkerGroup, 3.44, 0.24, 3.16, materials.industrialOrange, 0, 2.55, 0);

  // Watertight lower personnel hatch on West face (facing pier headwall)
  addBox(bunkerGroup, 0.16, 1.68, 0.98, materials.titaniumDark, -1.68, 1.15, 0.2, { cast: false, receive: true });
  addBox(bunkerGroup, 0.1, 1.52, 0.82, materials.industrialOrangeSolid, -1.73, 1.15, 0.2, { cast: false, receive: true });
  const bunkerHatchWheel = createValveHandwheel(0.22, materials.titaniumFrame, materials.chromeHydraulic);
  bunkerHatchWheel.position.set(-1.82, 1.15, 0.2);
  bunkerHatchWheel.rotation.y = Math.PI / 2;
  bunkerGroup.add(bunkerHatchWheel);

  // Pressurized circular crew-tube docking collar on North-East face pointing toward Main Base (-4, -3.5)
  const collarDir = new THREE.Vector3(-4.0 - bunkerWorldX, 0, -3.5 - bunkerWorldZ).normalize();
  const collarYawLocal = Math.atan2(collarDir.x, collarDir.z) - berthYaw;
  const crewCollar = new THREE.Group();
  crewCollar.position.set(Math.sin(collarYawLocal) * 1.62, 1.55, Math.cos(collarYawLocal) * 1.62);
  crewCollar.rotation.y = collarYawLocal;
  addCyl(crewCollar, 1.02, 1.08, 0.82, 16, materials.titaniumDark, 0, 0, 0.25, { rx: Math.PI / 2 });
  addCyl(crewCollar, 1.14, 1.14, 0.16, 16, materials.industrialOrangeSolid, 0, 0, 0.62, { rx: Math.PI / 2, cast: false, receive: true });
  addCyl(crewCollar, 0.82, 0.82, 0.12, 16, materials.emissiveWarmDim, 0, 0, 0.68, { rx: Math.PI / 2, cast: false, receive: false });
  bunkerGroup.add(crewCollar);

  // 2nd Story Cantilevered Panoramic Watch House (Y = 2.68..5.15)
  addBox(bunkerGroup, 3.72, 0.22, 3.65, materials.titaniumDark, -0.1, 2.75, 0.22);
  // Rear & side solid white armored walls
  addBox(bunkerGroup, 3.45, 2.1, 1.32, materials.hullWhite, -0.05, 3.9, -0.82);
  addBox(bunkerGroup, 0.34, 2.1, 1.95, materials.hullWhite, 1.56, 3.9, 0.72);
  addBox(bunkerGroup, 0.34, 2.1, 1.95, materials.hullWhite, -1.66, 3.9, 0.72);

  // Warm illuminated interior watch room + glowing operator control desk + telemetry console
  addBox(bunkerGroup, 2.95, 1.75, 1.55, materials.emissiveWarmDim, -0.05, 3.88, 0.35, { cast: false, receive: false });
  // Ceiling light panel
  addBox(bunkerGroup, 2.6, 0.08, 1.35, materials.emissiveWarmCabin, -0.05, 4.72, 0.58, { cast: false, receive: false });
  // Operator control desk overlooking berth
  addBox(bunkerGroup, 2.55, 0.72, 0.62, materials.titaniumDark, -0.05, 3.22, 1.18, { cast: false, receive: true });
  const consolePanel = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.42, 0.08), materials.consoleScreen);
  consolePanel.position.set(-0.05, 3.72, 1.24);
  consolePanel.rotation.x = -0.35;
  bunkerGroup.add(consolePanel);

  // Slanted panoramic pressure-glass window overlooking the berth (+Z) and West flank
  const glassFront = new THREE.Mesh(new THREE.BoxGeometry(3.02, 1.78, 0.08), materials.pressureGlass);
  glassFront.position.set(-0.05, 3.92, 1.66);
  glassFront.rotation.x = 0.22;
  bunkerGroup.add(glassFront);
  // Heavy titanium window mullions
  for (const mx of [-1.45, -0.5, 0.45, 1.4]) {
    addBox(bunkerGroup, 0.11, 1.85, 0.14, materials.titaniumDark, mx, 3.92, 1.68, { rx: 0.22, cast: false, receive: true });
  }
  // Upper brow & slanted armored roof cap with orange fascia
  addBox(bunkerGroup, 3.85, 0.28, 3.78, materials.hullWhite, -0.05, 5.05, 0.22);
  addBox(bunkerGroup, 3.94, 0.14, 3.88, materials.industrialOrange, -0.05, 5.24, 0.22, { cast: false, receive: true });

  // Roof comms antenna mast, radar bar & chiller unit
  addBox(bunkerGroup, 1.15, 0.58, 0.85, materials.hullGrey, 0.75, 5.56, -0.65);
  addCyl(bunkerGroup, 0.05, 0.08, 2.6, 8, materials.titaniumFrame, -0.85, 6.55, -0.75);
  addBox(bunkerGroup, 0.92, 0.09, 0.14, materials.hullWhiteClean, -0.85, 7.25, -0.75, { cast: false, receive: false });
  addCyl(bunkerGroup, 0.09, 0.1, 0.18, 8, navStrobeMat, -0.85, 7.9, -0.75, { cast: false, receive: false });

  // Exterior steel access stairs on east side of bunker
  const stairSteps = 8;
  for (let s = 0; s < stairSteps; s++) {
    const f = s / (stairSteps - 1);
    addBox(bunkerGroup, 0.72, 0.07, 0.28, materials.grating, 2.15, 0.35 + f * 2.25, -1.2 + f * 2.2, { cast: false, receive: true });
  }
  addStrut(bunkerGroup, new THREE.Vector3(2.48, 0.25, -1.3), new THREE.Vector3(2.48, 2.75, 1.1), 0.055, materials.titaniumFrame, { cast: false });
  addStrut(bunkerGroup, new THREE.Vector3(2.48, 1.2, -1.3), new THREE.Vector3(2.48, 3.65, 1.1), 0.025, materials.titaniumFrame, { cast: false });

  // Articulated Umbilical Charging Crane Arm on SW corner of bunker projecting over the pier
  const craneArm = new THREE.Group();
  craneArm.position.set(-1.55, 2.8, 1.55);
  addCyl(craneArm, 0.22, 0.26, 0.75, 10, materials.titaniumDark, 0, 0.38, 0);
  const cBase = new THREE.Vector3(0, 0.7, 0);
  const cKnee = new THREE.Vector3(-0.52, 2.05, 1.42);
  const cTip = new THREE.Vector3(-0.98, 1.48, 2.75);
  addStrut(craneArm, cBase, cKnee, 0.14, materials.industrialOrange, { segs: 8 });
  addStrut(craneArm, new THREE.Vector3(0, 0.3, 0.18), new THREE.Vector3(-0.28, 1.32, 0.72), 0.06, materials.chromeHydraulic, { segs: 8, cast: false });
  addCyl(craneArm, 0.16, 0.16, 0.34, 10, materials.titaniumDark, cKnee.x, cKnee.y, cKnee.z, { rz: Math.PI / 2, cast: false });
  addStrut(craneArm, cKnee, cTip, 0.1, materials.titaniumFrame, { segs: 8 });
  addCyl(craneArm, 0.12, 0.14, 0.24, 8, materials.industrialOrangeSolid, cTip.x, cTip.y - 0.12, cTip.z, { cast: false });
  // Suspended braided charging umbilical hose hanging down toward berth pier
  const umbPts = [
    new THREE.Vector3(cTip.x, cTip.y - 0.18, cTip.z),
    new THREE.Vector3(cTip.x - 0.14, 0.45, cTip.z + 0.14),
    new THREE.Vector3(cTip.x + 0.05, -0.75, cTip.z - 0.1),
    new THREE.Vector3(cTip.x - 0.12, -1.95, cTip.z + 0.05),
  ];
  const umbCurve = new THREE.CatmullRomCurve3(umbPts);
  const umbMesh = new THREE.Mesh(new THREE.TubeGeometry(umbCurve, 18, 0.055, 8, false), materials.rubberHose);
  craneArm.add(umbMesh);
  bunkerGroup.add(craneArm);

  // ==========================================================================
  // ZONE 2 — PAD D GEOTHERMAL POWER & TELEMETRY RIDGE
  // ==========================================================================
  const geoGroup = new THREE.Group();
  geoGroup.name = 'PadD_GeothermalRidge';
  group.add(geoGroup);

  const deckY = PADS.geothermal.y; // 3.6

  /**
   * Builds a towering armored vertical geothermal condenser reactor anchored deep
   * through the hydrothermal vent fissure with heavy caisson pilings & glowing core chamber.
   */
  function buildGeothermalTower({ x, z, height, label }) {
    const tGroup = new THREE.Group();
    tGroup.position.set(x, deckY, z);
    geoGroup.add(tGroup);

    // 1. Deep Octagonal Caisson Foundation & 4 Splayed Steel Outrigger Pilings
    // (Extends down to world Y = -3.2 so even right over the -1.1 vent trench it is 100% anchored!)
    const localCaissonBot = -3.2 - deckY; // -6.8
    const caissonH = -localCaissonBot;

    // Top octagonal reactor deck platform at Y = 3.6
    addCyl(tGroup, 2.55, 2.68, 0.48, 8, materials.hullGrey, 0, -0.22, 0);
    addCyl(tGroup, 2.62, 2.62, 0.14, 8, materials.hazard, 0, -0.02, 0, { cast: false, receive: true });
    addCyl(tGroup, 2.38, 2.38, 0.08, 8, materials.grating, 0, 0.05, 0, { cast: false, receive: true });

    // Central armored octagonal caisson shaft descending into fissure floor
    addCyl(tGroup, 1.72, 2.15, caissonH, 8, materials.titaniumDark, 0, -0.45 - caissonH * 0.5, 0);
    // Horizontal collar bands along submerged caisson
    for (const cy of [-1.4, -3.2, -5.0]) {
      addCyl(tGroup, 2.02, 2.02, 0.24, 8, materials.titaniumFrame, 0, cy, 0, { cast: false, receive: true });
    }

    // 4 heavy splayed structural steel-and-concrete outrigger legs straddling the vent fissure
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const topPt = new THREE.Vector3(Math.cos(ang) * 2.15, -0.35, Math.sin(ang) * 2.15);
      const botPt = new THREE.Vector3(Math.cos(ang) * 3.15, localCaissonBot, Math.sin(ang) * 3.15);
      addStrut(tGroup, topPt, botPt, 0.24, materials.titaniumFrame, { segs: 8 });
      // Concrete seabed anchor foot block
      addCyl(tGroup, 0.52, 0.65, 0.9, 8, materials.titaniumDark, botPt.x, botPt.y + 0.35, botPt.z);
      // Cross brace to central caisson
      addStrut(
        tGroup,
        new THREE.Vector3(Math.cos(ang) * 1.78, -2.8, Math.sin(ang) * 1.78),
        new THREE.Vector3(Math.cos(ang) * 2.62, -1.6, Math.sin(ang) * 2.62),
        0.1,
        materials.industrialOrangeSolid,
        { segs: 6, cast: false }
      );
    }

    // Underside geothermal intake plenum directly above the fissure
    addCyl(tGroup, 1.05, 1.35, 0.95, 12, materials.industrialOrange, 0, -1.6, 0);

    // 2. Main Reactor Column: Pulsing Warm-Orange Geothermal Core + Slotted Shroud + Cooling Fins
    const coreH = height - 2.35;
    // Lower armored reactor base drum
    addCyl(tGroup, 1.48, 1.62, 1.45, 16, materials.hullWhite, 0, 0.72, 0);
    addCyl(tGroup, 1.56, 1.56, 0.22, 16, materials.industrialOrange, 0, 1.35, 0);

    // Inner pulsing warm-orange geothermal core chamber visible through vertical shroud slots!
    addCyl(tGroup, 0.76, 0.76, coreH, 16, geoCoreMat, 0, 1.45 + coreH * 0.5, 0, { cast: false, receive: false });
    // Internal dark helical heat-exchanger coil bands wrapped tightly around the glowing core
    const coilRings = Math.floor(coreH * 2.2);
    for (let ci = 0; ci < coilRings; ci++) {
      const cy = 1.65 + (ci / coilRings) * (coreH - 0.35);
      addCyl(tGroup, 0.84, 0.84, 0.08, 14, materials.titaniumDark, 0, cy, 0, { cast: false, receive: false });
    }

    // 8 Vertical Slotted Titanium Shroud Ribs framing the glowing orange core
    for (let r = 0; r < 8; r++) {
      const ang = (r * Math.PI) / 4;
      const rx = Math.cos(ang) * 1.12;
      const rz = Math.sin(ang) * 1.12;
      addBox(tGroup, 0.24, coreH + 0.2, 0.36, materials.titaniumDark, rx, 1.45 + coreH * 0.5, rz, { ry: -ang });
      // White ceramic armor fairing on alternating ribs
      if (r % 2 === 0) {
        addBox(tGroup, 0.12, coreH - 0.3, 0.22, materials.hullWhiteClean, Math.cos(ang) * 1.28, 1.45 + coreH * 0.5, Math.sin(ang) * 1.28, {
          ry: -ang,
          cast: false,
          receive: true,
        });
      }
    }

    // Stacked Horizontal Heat-Exchanger Titanium Cooling Fins
    const finCount = Math.round(coreH * 2.1);
    for (let fi = 0; fi < finCount; fi++) {
      const fy = 1.62 + (fi / Math.max(1, finCount - 1)) * (coreH - 0.28);
      const isAccent = fi % 4 === 0;
      const finR = isAccent ? 1.54 : 1.44;
      const finMat = isAccent ? materials.industrialOrangeSolid : materials.titaniumFrame;
      // Use a torus ring so the core remains vividly visible between stacked cooling fins!
      const fin = new THREE.Mesh(new THREE.TorusGeometry(finR - 0.14, isAccent ? 0.1 : 0.065, 8, 20), finMat);
      fin.rotation.x = Math.PI / 2;
      fin.position.y = fy;
      setShadows(fin, false, true);
      tGroup.add(fin);
    }

    // 3. White Ceramic Pressurized Dome Cap & Pressure Relief Valves
    const capBaseY = 1.45 + coreH;
    addCyl(tGroup, 1.46, 1.46, 0.52, 16, materials.hullWhite, 0, capBaseY + 0.26, 0);
    addCyl(tGroup, 1.54, 1.54, 0.16, 16, materials.industrialOrange, 0, capBaseY + 0.48, 0, { cast: false, receive: true });

    const dome = new THREE.Mesh(new THREE.SphereGeometry(1.38, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), materials.hullWhite);
    dome.position.y = capBaseY + 0.52;
    setShadows(dome, true, true);
    tGroup.add(dome);

    // Radial dome weld ribs
    for (let dr = 0; dr < 4; dr++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(1.39, 0.045, 6, 16, Math.PI), materials.titaniumFrame);
      rib.position.y = capBaseY + 0.52;
      rib.rotation.y = (dr * Math.PI) / 4;
      tGroup.add(rib);
    }

    // Twin vertical pressure relief valve stacks + top obstruction beacon
    for (const sx of [-0.55, 0.55]) {
      addCyl(tGroup, 0.12, 0.15, 0.95, 8, materials.titaniumFrame, sx, capBaseY + 1.55, 0);
      addCyl(tGroup, 0.18, 0.14, 0.18, 8, materials.industrialOrangeSolid, sx, capBaseY + 2.02, 0, { cast: false, receive: true });
    }
    addCyl(tGroup, 0.05, 0.06, 0.85, 6, materials.titaniumDark, 0, capBaseY + 2.25, 0, { cast: false });
    addCyl(tGroup, 0.11, 0.11, 0.22, 8, navStrobeMat, 0, capBaseY + 2.72, 0, { cast: false, receive: false });
    if (sprites?.glowOrange) {
      const topSp = createGlowSprite(sprites.glowOrange, 0.56, 0xff8833, 0.38);
      topSp.position.set(0, capBaseY + 2.75, 0);
      tGroup.add(topSp);
      strobeEntries.push({ mat: navStrobeMat, sprite: topSp, mode: 'nav', phase: height * 0.7 });
    }

    // 4. Elevated Ring Gallery Collar at world Y = 8.4 (local y = 8.4 - 3.6 = 4.8)
    const galY = 8.4 - deckY;
    const galRing = new THREE.Mesh(new THREE.TorusGeometry(1.88, 0.28, 6, 16), materials.grating);
    galRing.rotation.x = Math.PI / 2;
    galRing.scale.set(1, 1, 0.25);
    galRing.position.y = galY;
    setShadows(galRing, true, true);
    tGroup.add(galRing);
    const galRail = new THREE.Mesh(new THREE.TorusGeometry(2.12, 0.03, 6, 20), materials.titaniumFrame);
    galRail.rotation.x = Math.PI / 2;
    galRail.position.y = galY + 0.92;
    tGroup.add(galRail);
    const galMidRail = new THREE.Mesh(new THREE.TorusGeometry(2.12, 0.022, 6, 20), materials.titaniumFrame);
    galMidRail.rotation.x = Math.PI / 2;
    galMidRail.position.y = galY + 0.48;
    tGroup.add(galMidRail);
    for (let p = 0; p < 8; p++) {
      const a = (p * Math.PI) / 4;
      addCyl(tGroup, 0.025, 0.025, 0.94, 5, materials.titaniumFrame, Math.cos(a) * 2.12, galY + 0.47, Math.sin(a) * 2.12, { cast: false });
    }

    // Exterior caged maintenance ladder climbing SE side from deck (y=0) to gallery (y=4.8)
    const ladX = 1.62;
    addCyl(tGroup, 0.026, 0.026, galY + 0.9, 6, materials.titaniumFrame, ladX, (galY + 0.9) * 0.5, -0.22, { cast: false });
    addCyl(tGroup, 0.026, 0.026, galY + 0.9, 6, materials.titaniumFrame, ladX, (galY + 0.9) * 0.5, 0.22, { cast: false });
    for (let ly = 0.35; ly < galY + 0.5; ly += 0.36) {
      addCyl(tGroup, 0.016, 0.016, 0.46, 5, materials.titaniumFrame, ladX, ly, 0, { rx: Math.PI / 2, cast: false });
    }

    // Stenciled reactor unit collar sign facing NW (toward CAM-06 geothermal camera!)
    const unitSign = createStenciledSign(label, 'CONDENSER // 21MW', 1.65, 0.68, materials, {
      bg: '#dce4ea',
      fg: '#142029',
      accent: '#e8611a',
      illuminated: true,
    });
    unitSign.position.set(-1.12, 0.85, -1.12);
    unitSign.rotation.y = -Math.PI * 0.75;
    tGroup.add(unitSign);
  }

  // Build Twin Geothermal Condenser Towers
  buildGeothermalTower({ x: PADS.geothermal.tower1.x, z: PADS.geothermal.tower1.z, height: 9.5, label: 'GEO-01' });
  buildGeothermalTower({ x: PADS.geothermal.tower2.x, z: PADS.geothermal.tower2.z, height: 8.0, label: 'GEO-02' });

  // Elevated Catwalk Bridge linking Tower 1 & Tower 2 at Y = 8.4
  const t1Vec = new THREE.Vector3(PADS.geothermal.tower1.x, 8.4, PADS.geothermal.tower1.z);
  const t2Vec = new THREE.Vector3(PADS.geothermal.tower2.x, 8.4, PADS.geothermal.tower2.z);
  const catDir = new THREE.Vector3().subVectors(t2Vec, t1Vec);
  const catLen = catDir.length();
  const catMid = new THREE.Vector3().addVectors(t1Vec, t2Vec).multiplyScalar(0.5);
  const catYaw = Math.atan2(catDir.x, catDir.z);

  const catBridge = new THREE.Group();
  catBridge.position.copy(catMid);
  catBridge.rotation.y = catYaw;
  geoGroup.add(catBridge);

  const usableSpan = catLen - 2.6;
  addBox(catBridge, 1.24, 0.14, usableSpan, materials.grating, 0, 0, 0);
  addBox(catBridge, 1.34, 0.24, usableSpan, materials.titaniumDark, 0, -0.18, 0);
  for (const sx of [-0.62, 0.62]) {
    addHandrailRun(
      catBridge,
      new THREE.Vector3(sx, 0.08, -usableSpan * 0.5),
      new THREE.Vector3(sx, 0.08, usableSpan * 0.5),
      materials.titaniumFrame,
      { height: 0.94 }
    );
  }
  // Overhead insulated steam equalizer header pipe linking both towers at Y = 10.6
  addCyl(catBridge, 0.22, 0.22, catLen - 1.4, 12, materials.hullWhite, 0, 2.2, 0, { rx: Math.PI / 2 });
  for (const oz of [-1.2, 0, 1.2]) {
    addCyl(catBridge, 0.28, 0.28, 0.18, 12, materials.industrialOrangeSolid, 0, 2.2, oz, { rx: Math.PI / 2, cast: false });
  }

  // Real Light #2: Warm Geothermal Amber PointLight bathing condenser towers & basalt ridge
  const geoPointLight = new THREE.PointLight(0xff7d2c, 54, 26, 1.65);
  geoPointLight.position.set(-19.6, 7.6, -13.6);
  geoPointLight.castShadow = false;
  geoPointLight.userData = { baseIntensity: 54, lightRole: 'interior' };
  geoGroup.add(geoPointLight);
  lights.push(geoPointLight);

  // Heavy insulated collector pipes diving straight down into the hydrothermal vent trench
  const collectorRoutes = [
    {
      pts: [
        new THREE.Vector3(-22.2, 4.4, -12.6),
        new THREE.Vector3(-23.2, 3.4, -11.9),
        new THREE.Vector3(-24.2, 1.4, -11.0),
        new THREE.Vector3(-24.5, -1.0, -10.5),
        new THREE.Vector3(-24.5, -2.3, -10.5),
      ],
      ventPos: new THREE.Vector3(-24.5, getTerrainHeight(-24.5, -10.5), -10.5),
    },
    {
      pts: [
        new THREE.Vector3(-17.6, 4.4, -14.6),
        new THREE.Vector3(-17.4, 3.2, -16.6),
        new THREE.Vector3(-17.5, 1.2, -18.4),
        new THREE.Vector3(-17.5, -1.0, -19.5),
        new THREE.Vector3(-17.5, -2.2, -19.5),
      ],
      ventPos: new THREE.Vector3(-17.5, getTerrainHeight(-17.5, -19.5), -19.5),
    },
  ];
  for (const route of collectorRoutes) {
    const cCurve = new THREE.CatmullRomCurve3(route.pts);
    const cTube = new THREE.Mesh(new THREE.TubeGeometry(cCurve, 28, 0.34, 12, false), materials.hullGrey);
    setShadows(cTube, true, true);
    geoGroup.add(cTube);

    // Orange thermal collar bands along collector pipe
    for (let u = 0.15; u <= 0.85; u += 0.17) {
      const p = cCurve.getPointAt(u);
      const t = cCurve.getTangentAt(u).normalize();
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.22, 12), materials.industrialOrange);
      ring.position.copy(p);
      ring.quaternion.setFromUnitVectors(_vUp, t);
      geoGroup.add(ring);
    }

    // Heavy weathered titanium hydrothermal vent collector bell anchored cleanly into trench basalt
    const vp = route.ventPos;
    addCyl(geoGroup, 0.78, 1.24, 1.15, 10, materials.titaniumDark, vp.x, vp.y + 0.15, vp.z);
    addCyl(geoGroup, 1.28, 1.52, 0.36, 10, materials.titaniumFrame, vp.x, vp.y - 0.15, vp.z, { cast: true, receive: true });
  }

  // --- 2B. High-Voltage Subsea Transformer & Capacitor Skid (-15.5, 3.6, -11.8) ---
  const xfrmGroup = new THREE.Group();
  xfrmGroup.name = 'PadD_TransformerSkid';
  const xfrmGroundY = getTerrainHeight(-15.5, -11.8);
  xfrmGroup.position.set(-15.5, Math.max(deckY, xfrmGroundY), -11.8);
  xfrmGroup.rotation.y = 0.68;
  geoGroup.add(xfrmGroup);

  // Concrete anchor slab extending solidly down into bedrock
  addBox(xfrmGroup, 4.1, 1.8, 2.75, materials.titaniumDark, 0, -0.82, 0);
  addBox(xfrmGroup, 4.2, 0.16, 2.85, materials.hazard, 0, 0.08, 0, { cast: false, receive: true });

  // Main oil-cooled subsea transformer tank + dense vertical radiator cooling fins
  addBox(xfrmGroup, 2.25, 1.95, 1.68, materials.titaniumDark, -0.58, 1.12, 0);
  addBox(xfrmGroup, 2.35, 0.22, 1.76, materials.hullWhite, -0.58, 2.18, 0);
  for (let i = -5; i <= 5; i++) {
    addBox(xfrmGroup, 0.06, 1.55, 1.88, materials.titaniumFrame, -0.58 + i * 0.19, 1.08, 0, { cast: false, receive: true });
  }

  // Bank of 4 pressurized high-voltage capacitor vessels
  for (let ci = 0; ci < 4; ci++) {
    const cx = 0.92 + (ci % 2) * 0.62;
    const cz = -0.42 + Math.floor(ci / 2) * 0.84;
    addCyl(xfrmGroup, 0.26, 0.26, 1.68, 12, materials.hullWhite, cx, 0.98, cz);
    addCyl(xfrmGroup, 0.28, 0.28, 0.12, 12, materials.industrialOrangeSolid, cx, 1.62, cz, { cast: false });
  }

  // 6 Angled Glowing Cyan High-Voltage Insulator Bushings
  for (let bi = 0; bi < 6; bi++) {
    const bx = -1.3 + bi * 0.48;
    const bz = bi % 2 === 0 ? -0.42 : 0.42;
    const bush = new THREE.Group();
    bush.position.set(bx, 2.26, bz);
    bush.rotation.x = bi % 2 === 0 ? -0.22 : 0.22;
    addCyl(bush, 0.075, 0.11, 0.95, 10, materials.emissiveCyanHolo, 0, 0.46, 0, { cast: false, receive: false });
    for (const ry of [0.22, 0.44, 0.66]) {
      addCyl(bush, 0.16, 0.16, 0.055, 10, materials.hullWhiteClean, 0, ry, 0, { cast: false });
    }
    addCyl(bush, 0.05, 0.05, 0.14, 8, materials.chromeHydraulic, 0, 0.98, 0, { cast: false });
    xfrmGroup.add(bush);
  }

  // Telemetry status console + stenciled "GEO-PWR // 42MW" sign
  addBox(xfrmGroup, 0.65, 1.15, 0.45, materials.hullGrey, 1.62, 0.72, 0.95);
  addBox(xfrmGroup, 0.48, 0.34, 0.05, materials.consoleScreen, 1.62, 1.0, 1.19, { cast: false, receive: false });
  addBox(xfrmGroup, 0.08, 0.08, 0.06, materials.emissiveGreenStatus, 1.42, 0.68, 1.19, { cast: false, receive: false });

  const geoSign = createStenciledSign('GEO-PWR', '42MW SUBSEA GRID', 1.9, 0.78, materials, {
    bg: '#16232c',
    fg: '#e4f0f6',
    accent: '#e8611a',
    illuminated: true,
  });
  geoSign.position.set(-0.58, 1.18, 0.98);
  xfrmGroup.add(geoSign);
  const geoSignBack = createStenciledSign('GEO-PWR', '42MW SUBSEA GRID', 1.9, 0.78, materials, {
    bg: '#16232c',
    fg: '#e4f0f6',
    accent: '#e8611a',
    illuminated: true,
  });
  geoSignBack.position.set(-0.58, 1.18, -0.98);
  geoSignBack.rotation.y = Math.PI;
  xfrmGroup.add(geoSignBack);

  // Protective safety-orange crash-guard bumper rails around skid corners
  for (const sx of [-1.96, 1.96]) {
    addStrut(xfrmGroup, new THREE.Vector3(sx, 0.16, -1.28), new THREE.Vector3(sx, 0.16, 1.28), 0.055, materials.industrialOrangeSolid, { cast: false });
    addStrut(xfrmGroup, new THREE.Vector3(sx, 0.68, -1.28), new THREE.Vector3(sx, 0.68, 1.28), 0.055, materials.industrialOrangeSolid, { cast: false });
  }

  // --- 2C. Armored Elevated Power Conduit Bridge (-15.0, 5.2, -11.5) -> (-9.5, 4.4, -7.2) ---
  const bridgeP1 = new THREE.Vector3(-15.0, 5.2, -11.5);
  const bridgeP2 = new THREE.Vector3(-9.5, 4.4, -7.2);
  const bridgeVec = new THREE.Vector3().subVectors(bridgeP2, bridgeP1);
  const bridgeLen = bridgeVec.length();
  const bridgeDirNorm = bridgeVec.clone().normalize();
  const bridgeRight = new THREE.Vector3().crossVectors(_vUp, bridgeDirNorm).normalize();

  // Open-web 4-chord box truss gantry
  const bHalfW = 0.68;
  const bHalfH = 0.56;
  const trussCorners = [
    [-bHalfW, -bHalfH],
    [bHalfW, -bHalfH],
    [bHalfW, bHalfH],
    [-bHalfW, bHalfH],
  ];
  for (const [ox, oy] of trussCorners) {
    const a = bridgeP1.clone().addScaledVector(bridgeRight, ox).add(new THREE.Vector3(0, oy, 0));
    const b = bridgeP2.clone().addScaledVector(bridgeRight, ox).add(new THREE.Vector3(0, oy, 0));
    addStrut(geoGroup, a, b, 0.055, materials.titaniumFrame);
  }
  const bridgeBays = 6;
  for (let i = 0; i <= bridgeBays; i++) {
    const t = i / bridgeBays;
    const base = new THREE.Vector3().lerpVectors(bridgeP1, bridgeP2, t);
    // Rectangular cross-frame ring
    for (let s = 0; s < 4; s++) {
      const [ax, ay] = trussCorners[s];
      const [bx, by] = trussCorners[(s + 1) % 4];
      const pA = base.clone().addScaledVector(bridgeRight, ax).add(new THREE.Vector3(0, ay, 0));
      const pB = base.clone().addScaledVector(bridgeRight, bx).add(new THREE.Vector3(0, by, 0));
      addStrut(geoGroup, pA, pB, 0.032, materials.titaniumDark, { segs: 5, cast: false });
    }
    if (i < bridgeBays) {
      const next = new THREE.Vector3().lerpVectors(bridgeP1, bridgeP2, (i + 1) / bridgeBays);
      for (const side of [-1, 1]) {
        const p0 = base.clone().addScaledVector(bridgeRight, side * bHalfW).add(new THREE.Vector3(0, -bHalfH, 0));
        const p1 = next.clone().addScaledVector(bridgeRight, side * bHalfW).add(new THREE.Vector3(0, bHalfH, 0));
        addStrut(geoGroup, p0, p1, 0.025, materials.titaniumFrame, { segs: 5, cast: false });
      }
    }
  }

  // 3 thick braided power cables & pressure pipes carried inside the conduit bridge
  const conduitOffsets = [
    { ox: -0.36, oy: -0.14, r: 0.14, mat: materials.industrialOrange },
    { ox: 0.0, oy: 0.05, r: 0.16, mat: materials.hullWhite },
    { ox: 0.36, oy: -0.14, r: 0.13, mat: materials.rubberHose },
  ];
  for (const c of conduitOffsets) {
    const pA = bridgeP1.clone().addScaledVector(bridgeRight, c.ox).add(new THREE.Vector3(0, c.oy, 0));
    const pB = bridgeP2.clone().addScaledVector(bridgeRight, c.ox).add(new THREE.Vector3(0, c.oy, 0));
    addStrut(geoGroup, pA, pB, c.r, c.mat, { segs: 10 });
  }

  // 2 Terrain-grounded steel A-frame bents supporting the elevated conduit bridge
  for (const frac of [0.28, 0.72]) {
    const topC = new THREE.Vector3().lerpVectors(bridgeP1, bridgeP2, frac);
    const botY = getTerrainHeight(topC.x, topC.z) - 1.3;
    for (const side of [-1, 1]) {
      const pTop = topC.clone().addScaledVector(bridgeRight, side * bHalfW).add(new THREE.Vector3(0, -bHalfH, 0));
      const pBot = new THREE.Vector3(
        topC.x + bridgeRight.x * side * 1.15,
        botY,
        topC.z + bridgeRight.z * side * 1.15
      );
      addStrut(geoGroup, pTop, pBot, 0.11, materials.titaniumDark, { segs: 8 });
      // Ground concrete pier foot
      addCyl(geoGroup, 0.28, 0.36, 0.9, 8, materials.hullGrey, pBot.x, pBot.y + 0.45, pBot.z);
    }
    // Cross tie bar mid-bent
    const midY = (topC.y - bHalfH + botY + 1.0) * 0.5;
    addStrut(
      geoGroup,
      new THREE.Vector3(topC.x - bridgeRight.x * 0.9, midY, topC.z - bridgeRight.z * 0.9),
      new THREE.Vector3(topC.x + bridgeRight.x * 0.9, midY, topC.z + bridgeRight.z * 0.9),
      0.06,
      materials.industrialOrangeSolid,
      { segs: 6, cast: false }
    );
  }

  // --- 2D. Ridge Searchlight Mast at (-24.2, 3.6, -16.8) ---
  const ridgeMastX = -24.2;
  const ridgeMastZ = -16.8;
  const ridgeRockY = getTerrainHeight(ridgeMastX, ridgeMastZ);
  const ridgeDeckY = PADS.geothermal.y; // 3.6

  const ridgeMastGroup = new THREE.Group();
  ridgeMastGroup.position.set(ridgeMastX, ridgeDeckY, ridgeMastZ);
  geoGroup.add(ridgeMastGroup);

  // Heavy cliff-buttressed concrete abutment pier anchoring from Y = 3.6 deep into the basalt slope!
  const abutBotLocal = ridgeRockY - 2.6 - ridgeDeckY;
  const abutH = -abutBotLocal;
  addCyl(ridgeMastGroup, 1.25, 1.65, abutH, 8, materials.titaniumDark, 0, abutBotLocal + abutH * 0.5, 0);
  addCyl(ridgeMastGroup, 1.42, 1.42, 0.24, 8, materials.hullGrey, 0, 0.12, 0);
  addCyl(ridgeMastGroup, 1.48, 1.48, 0.1, 8, materials.hazard, 0, 0.26, 0, { cast: false, receive: true });

  const ridgeMastH = 8.4;
  buildLatticeMast(ridgeMastGroup, ridgeMastH, 0.62, 0.28, 7, materials.titaniumFrame, materials.titaniumDark, materials.industrialOrangeSolid);

  // Upper crow's nest service ring + microwave telemetry dish + beacon
  addCyl(ridgeMastGroup, 0.95, 0.82, 0.16, 8, materials.grating, 0, ridgeMastH - 0.12, 0);
  const rRail = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.028, 6, 16), materials.titaniumFrame);
  rRail.rotation.x = Math.PI / 2;
  rRail.position.y = ridgeMastH + 0.72;
  ridgeMastGroup.add(rRail);
  // Telemetry dish pointing toward Main Base
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.36), materials.hullWhiteClean);
  dish.position.set(0.45, ridgeMastH - 1.5, 0.45);
  dish.rotation.set(1.1, 0.75, 0);
  ridgeMastGroup.add(dish);

  // Top orange obstruction beacon
  addCyl(ridgeMastGroup, 0.09, 0.11, 0.24, 8, navStrobeMat, 0, ridgeMastH + 1.15, 0, { cast: false, receive: false });
  if (sprites?.glowOrange) {
    const rmSp = createGlowSprite(sprites.glowOrange, 0.58, 0xff8833, 0.38);
    rmSp.position.set(0, ridgeMastH + 1.2, 0);
    ridgeMastGroup.add(rmSp);
    strobeEntries.push({ mat: navStrobeMat, sprite: rmSp, mode: 'nav', phase: 0.4 });
  }

  // Twin heavy searchlight pod projecting long cool-white volumetric beam diagonally across North Ridge & Main Hub!
  const ridgeLampOrigin = new THREE.Vector3(ridgeMastX, ridgeDeckY + ridgeMastH + 0.32, ridgeMastZ);
  const ridgeLampAim = new THREE.Vector3(-4.5, 4.2, -3.5);
  const ridgePod = buildFloodlightPod({
    originWorld: ridgeLampOrigin,
    aimWorld: ridgeLampAim,
    materials,
    sprites,
    beamLength: 32,
    beamBottomRadius: 5.4,
    beamOpacity: 0.22,
    twin: true,
    beamMaterials,
  });
  geoGroup.add(ridgePod);

  // ==========================================================================
  // ZONE 3 — PAD E SATURATION DIVER AIRLOCK, DIVING BELL, ROV PAD & MANIFOLD
  // ==========================================================================
  const diverGroup = new THREE.Group();
  diverGroup.name = 'PadE_DiverYard';
  group.add(diverGroup);

  const padEY = PADS.diverYard.y; // -0.2

  // Low-profile armored concrete-and-steel yard deck apron under Habitat & Airlock
  addCyl(diverGroup, 5.4, 5.9, 1.15, 10, materials.titaniumDark, 2.5, padEY - 0.52, 14.3);
  addCyl(diverGroup, 5.15, 5.15, 0.1, 10, materials.grating, 2.5, padEY + 0.06, 14.3, { cast: false, receive: true });

  // --- 3A. Saturation Diving Habitat Cylinder (1.2, -0.2, 13.8) ---
  // Overall pressurized vessel length = 5.2m (3.2m barrel + twin 1.0m ellipsoidal pressure domes)
  const satGroup = new THREE.Group();
  satGroup.position.set(0.95, padEY, 13.75);
  satGroup.rotation.y = -0.18; // aligns gracefully into Airlock at (4.4, -0.2, 14.4)
  diverGroup.add(satGroup);

  const satLen = 3.2;
  const satR = 1.55;
  const satAxisY = 1.76;

  // Twin bolted concrete-and-titanium saddle mounts anchored solidly below seabed
  for (const sx of [-1.05, 1.05]) {
    addBox(satGroup, 0.76, 2.05, 2.6, materials.titaniumDark, sx, 0.22, 0);
    addBox(satGroup, 0.88, 0.2, 2.8, materials.hazard, sx, 0.12, 0, { cast: false, receive: true });
    // Curved upper cradle strap cradling hull cylinder
    const strap = new THREE.Mesh(new THREE.TorusGeometry(satR + 0.04, 0.1, 8, 20), materials.titaniumFrame);
    strap.position.set(sx, satAxisY, 0);
    strap.rotation.y = Math.PI / 2;
    setShadows(strap, true, true);
    satGroup.add(strap);
  }

  // Main horizontal white ceramic pressure hull cylinder + ellipsoidal pressure end-domes (total 5.2m)
  addCyl(satGroup, satR, satR, satLen, 24, materials.hullWhite, 0, satAxisY, 0, { rz: Math.PI / 2 });
  for (const side of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(satR, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), materials.hullWhite);
    cap.position.set(side * (satLen * 0.5), satAxisY, 0);
    cap.rotation.z = -side * (Math.PI / 2);
    cap.scale.set(1, 0.64, 1);
    setShadows(cap, true, true);
    satGroup.add(cap);

    // Safety-orange heavy pressure end-rings
    const endRing = new THREE.Mesh(new THREE.TorusGeometry(satR + 0.03, 0.12, 10, 24), materials.industrialOrange);
    endRing.position.set(side * (satLen * 0.5 - 0.06), satAxisY, 0);
    endRing.rotation.y = Math.PI / 2;
    setShadows(endRing, true, true);
    satGroup.add(endRing);
  }
  // Center stiffening pressure ring
  const midRing = new THREE.Mesh(new THREE.TorusGeometry(satR + 0.02, 0.09, 10, 24), materials.industrialOrangeSolid);
  midRing.position.set(0, satAxisY, 0);
  midRing.rotation.y = Math.PI / 2;
  satGroup.add(midRing);

  // Warm-lit circular recessed pressure portholes (3 on South front, 2 on North side)
  for (const px of [-1.05, 0, 1.05]) {
    for (const sz of [1, -1]) {
      if (sz < 0 && px === 0) continue;
      const port = new THREE.Group();
      port.position.set(px, satAxisY + 0.12, sz * (satR - 0.02));
      port.rotation.y = sz > 0 ? 0 : Math.PI;
      addCyl(port, 0.32, 0.36, 0.18, 14, materials.titaniumDark, 0, 0, 0.04, { rx: Math.PI / 2, cast: false, receive: true });
      addCyl(port, 0.24, 0.24, 0.06, 14, materials.emissiveWarmCabin, 0, 0, 0.09, { rx: Math.PI / 2, cast: false, receive: false });
      addCyl(port, 0.25, 0.25, 0.04, 14, materials.pressureGlass, 0, 0, 0.13, { rx: Math.PI / 2, cast: false, receive: false });
      satGroup.add(port);
    }
  }

  // Top vertical pressure transfer trunk hatch with spoked locking wheel
  addCyl(satGroup, 0.62, 0.68, 0.72, 14, materials.titaniumDark, -0.35, satAxisY + satR + 0.28, 0);
  addCyl(satGroup, 0.68, 0.68, 0.14, 14, materials.industrialOrange, -0.35, satAxisY + satR + 0.65, 0);
  const topWheel = createValveHandwheel(0.24, materials.titaniumFrame, materials.chromeHydraulic);
  topWheel.position.set(-0.35, satAxisY + satR + 0.78, 0);
  topWheel.rotation.x = Math.PI / 2;
  satGroup.add(topWheel);

  // External 6-tank Heliox Breathing-Gas Cylinder Rack mounted on North flank
  const gasRack = new THREE.Group();
  gasRack.position.set(-0.15, 0.1, -2.02);
  addBox(gasRack, 2.45, 0.16, 0.88, materials.titaniumDark, 0, 0.08, 0);
  addBox(gasRack, 2.45, 0.12, 0.88, materials.titaniumFrame, 0, 1.62, 0, { cast: false });
  for (let i = 0; i < 6; i++) {
    const gx = -0.95 + i * 0.38;
    addCyl(gasRack, 0.13, 0.13, 1.38, 10, i % 2 === 0 ? materials.hullGrey : materials.hazard, gx, 0.84, 0);
    addCyl(gasRack, 0.04, 0.06, 0.22, 8, materials.chromeHydraulic, gx, 1.62, 0, { cast: false });
  }
  // Copper/chrome high-pressure gas header bar
  addCyl(gasRack, 0.035, 0.035, 2.2, 8, materials.chromeHydraulic, 0, 1.78, 0, { rz: Math.PI / 2, cast: false });
  satGroup.add(gasRack);

  // Stenciled "DIVE-OPS // SAT-E" sign mounted cleanly on South hull fairing (visible from CAM-01 & CAM-05!)
  const satSign = createStenciledSign('DIVE-OPS', 'SAT-E // HELIOX 384M', 1.95, 0.68, materials, {
    bg: '#dce4ea',
    fg: '#15222b',
    accent: '#e8611a',
    illuminated: true,
  });
  satSign.position.set(0, satAxisY + 0.88, satR - 0.12);
  satSign.rotation.x = -0.52;
  satGroup.add(satSign);

  // Pressurized transfer tunnel collar cleanly joining Saturation Habitat East dome into Airlock rear bulkhead (zero interior clip!)
  addCyl(satGroup, 0.82, 0.86, 0.88, 16, materials.titaniumDark, satLen * 0.5 + 1.05, 1.62, 0, { rz: Math.PI / 2 });
  addCyl(satGroup, 0.94, 0.94, 0.16, 16, materials.industrialOrangeSolid, satLen * 0.5 + 1.15, 1.62, 0, { rz: Math.PI / 2, cast: false });

  // --- 3B. Wet-Airlock Chamber & Animated Pressure Hatch (4.4, -0.2, 14.4) ---
  const airlockGroup = new THREE.Group();
  airlockGroup.name = 'PadE_WetAirlock';
  airlockGroup.position.set(4.4, padEY, 14.4);
  airlockGroup.rotation.y = 0.95; // Faces East-South-East directly toward diver yard & CAM-05!
  diverGroup.add(airlockGroup);

  // Armored diver staging deck & front entry ramp stairs
  addBox(airlockGroup, 2.85, 0.36, 3.35, materials.titaniumDark, 0, 0.14, 0.35);
  addBox(airlockGroup, 2.65, 0.08, 3.15, materials.grating, 0, 0.34, 0.35, { cast: false, receive: true });
  addBox(airlockGroup, 1.85, 0.12, 0.95, materials.hazard, 0, 0.18, 2.38, { rx: 0.26, cast: false, receive: true });

  // Outer armored cylindrical-octagonal airlock housing shell
  const chamberCenterY = 1.62;
  addCyl(airlockGroup, 1.38, 1.44, 2.25, 12, materials.hullWhite, 0, chamberCenterY, -0.15, { rx: Math.PI / 2 });
  // Heavy front bulkhead collar frame around circular hatch opening
  const frameRing = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.24, 12, 24), materials.titaniumDark);
  frameRing.position.set(0, chamberCenterY, 0.98);
  setShadows(frameRing, true, true);
  airlockGroup.add(frameRing);
  const orangeRim = new THREE.Mesh(new THREE.TorusGeometry(1.26, 0.08, 10, 24), materials.industrialOrange);
  orangeRim.position.set(0, chamberCenterY, 0.96);
  airlockGroup.add(orangeRim);

  // Recessed Warmly Lit Decompression Chamber Interior (visible when circular hatch opens!)
  const interiorRecess = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 0.95, 1.45, 18, 1, true),
    new THREE.MeshStandardMaterial({
      color: 0xffc88a,
      emissive: new THREE.Color(PALETTE.interiorAmber),
      emissiveIntensity: 1.45,
      roughness: 0.35,
      metalness: 0.1,
      side: THREE.BackSide,
    })
  );
  interiorRecess.rotation.x = Math.PI / 2;
  interiorRecess.position.set(0, chamberCenterY, 0.24);
  airlockGroup.add(interiorRecess);

  // Glowing warm back bulkhead wall & telemetry pressure panel inside airlock
  const backDisk = new THREE.Mesh(new THREE.CircleGeometry(0.95, 18), airlockInteriorGlowMat);
  backDisk.position.set(0, chamberCenterY, -0.45);
  airlockGroup.add(backDisk);
  addBox(airlockGroup, 0.72, 0.42, 0.06, materials.consoleScreen, 0, chamberCenterY + 0.12, -0.4, { cast: false, receive: false });
  // Stainless diver grab rails inside vestibule
  for (const sx of [-0.74, 0.74]) {
    addCyl(airlockGroup, 0.025, 0.025, 1.1, 6, materials.chromeHydraulic, sx, chamberCenterY - 0.1, 0.45, { cast: false });
  }

  // Real Light #3: Warm Airlock Recessed Interior PointLight (brightens dynamically when hatch opens!)
  const airlockPointLight = new THREE.PointLight(PALETTE.interiorAmber, 22, 16, 1.75);
  airlockPointLight.position.set(0, chamberCenterY + 0.15, 0.78);
  airlockPointLight.castShadow = false;
  airlockPointLight.userData = { baseIntensity: 22, openIntensity: 62, lightRole: 'interior' };
  airlockGroup.add(airlockPointLight);
  lights.push(airlockPointLight);

  // Animated Heavy Submarine-Style Circular Vault Hatch (hinged on local -X so it swings cleanly SW!)
  const airlockDoorHinge = new THREE.Group();
  airlockDoorHinge.name = 'airlockDoor';
  airlockDoorHinge.position.set(-1.05, chamberCenterY, 1.12);
  airlockGroup.add(airlockDoorHinge);

  // Heavy cast-titanium exterior hinge knuckles
  for (const hy of [-0.42, 0.42]) {
    addCyl(airlockDoorHinge, 0.1, 0.1, 0.26, 8, materials.titaniumFrame, 0, hy, -0.04, { cast: false, receive: true });
    addBox(airlockDoorHinge, 0.42, 0.14, 0.12, materials.titaniumFrame, 0.22, hy, 0.04, { cast: false, receive: true });
  }

  // Circular armored domed orange-and-gunmetal vault hatch plate
  const hatchPlate = new THREE.Group();
  hatchPlate.position.set(1.05, 0, 0.02);
  airlockDoorHinge.add(hatchPlate);

  addCyl(hatchPlate, 0.96, 1.0, 0.16, 22, materials.titaniumDark, 0, 0, 0, { rx: Math.PI / 2 });
  addCyl(hatchPlate, 0.84, 0.88, 0.14, 22, materials.industrialOrange, 0, 0, 0.08, { rx: Math.PI / 2 });
  // Rubber watertight perimeter gasket
  const gasket = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.055, 8, 22), materials.rubberHose);
  gasket.position.z = -0.08;
  hatchPlate.add(gasket);

  // 6 Radial dogging locking lugs around door face
  for (let d = 0; d < 6; d++) {
    const a = (d * Math.PI) / 3;
    addBox(hatchPlate, 0.24, 0.09, 0.08, materials.chromeHydraulic, Math.cos(a) * 0.72, Math.sin(a) * 0.72, 0.16, { rz: a, cast: false });
  }
  // Small circular glass spy-port on upper hatch
  addCyl(hatchPlate, 0.17, 0.19, 0.09, 12, materials.titaniumDark, 0, 0.46, 0.14, { rx: Math.PI / 2, cast: false });
  addCyl(hatchPlate, 0.12, 0.12, 0.04, 12, materials.emissiveWarmDim, 0, 0.46, 0.18, { rx: Math.PI / 2, cast: false });

  // Central spoked titanium vault locking wheel (spins when unlatching!)
  const airlockWheel = createValveHandwheel(0.32, materials.chromeHydraulic, materials.titaniumDark);
  airlockWheel.position.set(0, -0.05, 0.25);
  hatchPlate.add(airlockWheel);

  // Caged amber warning strobe directly above airlock frame
  addBox(airlockGroup, 0.36, 0.16, 0.28, materials.titaniumDark, 0, chamberCenterY + 1.46, 1.05, { cast: false });
  addCyl(airlockGroup, 0.11, 0.13, 0.24, 10, airlockStrobeMat, 0, chamberCenterY + 1.66, 1.05, { cast: false, receive: false });
  const airlockStrobeSprite = sprites?.glowOrange ? createGlowSprite(sprites.glowOrange, 1.55, 0xff9433, 0.7) : null;
  if (airlockStrobeSprite) {
    airlockStrobeSprite.position.set(0, chamberCenterY + 1.68, 1.05);
    airlockGroup.add(airlockStrobeSprite);
  }
  strobeEntries.push({ mat: airlockStrobeMat, sprite: airlockStrobeSprite, mode: 'airlock', phase: 0 });

  // --- 3C. Cantilevered A-Frame Diving Bell Winch right outside airlock (6.0, -0.2, 12.6) ---
  const bellGroup = new THREE.Group();
  bellGroup.name = 'PadE_DivingBellWinch';
  bellGroup.position.set(6.0, padEY, 12.6);
  bellGroup.rotation.y = 0.82;
  diverGroup.add(bellGroup);

  // Heavy concrete & steel launch pad slab anchored into seabed (-1.4)
  addBox(bellGroup, 2.95, 1.25, 2.95, materials.titaniumDark, 0, -0.55, 0);
  addBox(bellGroup, 2.75, 0.08, 2.75, materials.grating, 0, 0.1, 0, { cast: false, receive: true });
  // Orange diving bell landing bumper skids at base
  for (const sx of [-0.72, 0.72]) {
    addBox(bellGroup, 0.22, 0.18, 1.65, materials.industrialOrangeSolid, sx, 0.18, 0.45, { cast: false, receive: true });
  }

  // Cantilevered A-Frame Steel Gantry (leaning gracefully over +Z drop point)
  const sheavePos = new THREE.Vector3(0, 5.55, 0.45);
  for (const side of [-1, 1]) {
    const legFootFront = new THREE.Vector3(side * 1.32, 0.08, -0.68);
    const legFootBack = new THREE.Vector3(side * 1.18, 0.08, -1.25);
    const legTop = new THREE.Vector3(side * 0.92, 5.65, 0.45);

    // Main A-frame inclined legs
    addStrut(bellGroup, legFootFront, legTop, 0.13, materials.industrialOrange, { segs: 8 });
    addStrut(bellGroup, legFootBack, new THREE.Vector3(side * 0.98, 3.85, -0.1), 0.085, materials.titaniumFrame, { segs: 6 });

    // Hydraulic luffing piston on each side
    addStrut(
      bellGroup,
      new THREE.Vector3(side * 1.24, 0.25, 0.55),
      new THREE.Vector3(side * 1.06, 2.85, -0.06),
      0.065,
      materials.chromeHydraulic,
      { segs: 8, cast: false }
    );
    // Bolted deck foot pedestals
    addBox(bellGroup, 0.42, 0.24, 0.48, materials.titaniumDark, legFootFront.x, 0.16, legFootFront.z);
  }
  // Top A-frame crossbeam & overhead sheave pulley block
  addBox(bellGroup, 2.35, 0.34, 0.42, materials.titaniumDark, 0, 5.65, 0.45);
  addBox(bellGroup, 2.42, 0.1, 0.46, materials.hazard, 0, 5.84, 0.45, { cast: false });
  addCyl(bellGroup, 0.32, 0.32, 0.16, 16, materials.titaniumFrame, sheavePos.x, sheavePos.y - 0.12, sheavePos.z, { rz: Math.PI / 2 });

  // Motorized Armored Winch Drum Housing at rear of A-frame
  addBox(bellGroup, 1.65, 0.85, 0.95, materials.titaniumDark, 0, 0.52, -1.12);
  const winchDrum = new THREE.Group();
  winchDrum.position.set(0, 0.82, -1.05);
  addCyl(winchDrum, 0.36, 0.36, 0.95, 14, materials.titaniumFrame, 0, 0, 0, { rz: Math.PI / 2 });
  // Steel cable coils wrapped on drum
  for (let w = -4; w <= 4; w++) {
    addCyl(winchDrum, 0.39, 0.39, 0.055, 14, materials.hullGrey, w * 0.085, 0, 0, { rz: Math.PI / 2, cast: false });
  }
  // Drum end flanges
  for (const sx of [-0.48, 0.48]) {
    addCyl(winchDrum, 0.48, 0.48, 0.06, 14, materials.industrialOrangeSolid, sx, 0, 0, { rz: Math.PI / 2, cast: false });
  }
  bellGroup.add(winchDrum);
  // Diagonal winch lead-line from drum up to top sheave
  addStrut(bellGroup, new THREE.Vector3(0, 1.15, -1.02), new THREE.Vector3(0, 5.55, 0.4), 0.025, materials.chromeHydraulic, { segs: 6, cast: false });

  // Dynamic taut vertical winch cable (unit height = 1, scaled dynamically in update!)
  const bellCable = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 1.0, 8), materials.chromeHydraulic);
  bellCable.position.set(0, 4.0, 0.45);
  bellGroup.add(bellCable);

  // Secondary orange umbilical hose parallel to cable
  const bellUmbilical = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.0, 8), materials.industrialOrangeSolid);
  bellUmbilical.position.set(0.18, 4.0, 0.36);
  bellGroup.add(bellUmbilical);

  // Articulated Open-Cage Diving Bell (`bellCage`) — smoothly raises & lowers via setDivingBellDepth(t)
  const bellCage = new THREE.Group();
  bellCage.name = 'bellCage';
  bellCage.position.set(0, 2.0, 0.45);
  bellGroup.add(bellCage);

  // Circular perforated steel diver floor deck & bumper skirt
  addCyl(bellCage, 0.88, 0.92, 0.14, 16, materials.grating, 0, 0.07, 0);
  const bellFloorRim = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.06, 8, 20), materials.industrialOrange);
  bellFloorRim.rotation.x = Math.PI / 2;
  bellFloorRim.position.y = 0.09;
  bellCage.add(bellFloorRim);

  // 4 Curved titanium protective roll-cage bars + waist safety rail
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const x0 = Math.cos(a) * 0.84;
    const z0 = Math.sin(a) * 0.84;
    addCyl(bellCage, 0.04, 0.04, 1.38, 8, materials.titaniumFrame, x0, 0.78, z0, { cast: true, receive: true });
  }
  const cageMidRing = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.032, 6, 20), materials.titaniumFrame);
  cageMidRing.rotation.x = Math.PI / 2;
  cageMidRing.position.y = 0.88;
  bellCage.add(cageMidRing);

  // Upper white-and-orange hemispherical dry gas-pocket dome hood + ballast bottles + lifting shackle
  addCyl(bellCage, 0.86, 0.86, 0.24, 18, materials.industrialOrange, 0, 1.48, 0);
  const bellHood = new THREE.Mesh(new THREE.SphereGeometry(0.84, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), materials.hullWhite);
  bellHood.position.y = 1.56;
  setShadows(bellHood, true, true);
  bellCage.add(bellHood);
  // Twin side ballast/heliox tanks on bell hood
  for (const sx of [-0.88, 0.88]) {
    addCyl(bellCage, 0.14, 0.14, 0.68, 10, materials.hullGrey, sx, 1.42, 0);
  }
  // Top shackle yoke (attach point at local y = 2.52)
  addCyl(bellCage, 0.14, 0.18, 0.18, 10, materials.titaniumDark, 0, 2.42, 0, { cast: false });

  // Twin underwater work LEDs under bell rim + subtle warm glow inside dome
  addCyl(bellCage, 0.62, 0.62, 0.05, 14, materials.emissiveWarmCabin, 0, 1.38, 0, { cast: false, receive: false });
  for (const sx of [-0.52, 0.52]) {
    addBox(bellCage, 0.18, 0.12, 0.14, materials.titaniumDark, sx, 1.32, 0.66, { cast: false });
    addBox(bellCage, 0.14, 0.08, 0.04, materials.emissiveSearchlight, sx, 1.32, 0.74, { cast: false });
    if (sprites?.glowWhite) {
      const bsp = createGlowSprite(sprites.glowWhite, 0.85, 0xdff8ff, 0.62);
      bsp.position.set(sx, 1.32, 0.78);
      bellCage.add(bsp);
    }
  }

  // --- 3D. Autonomous ROV Landing Pad (-3.2, -0.2, 17.2) ---
  const rovGroup = new THREE.Group();
  rovGroup.name = 'PadE_ROVLandingPad';
  rovGroup.position.set(PADS.diverYard.rovPad.x, PADS.diverYard.rovPad.y, PADS.diverYard.rovPad.z);
  diverGroup.add(rovGroup);

  const rovR = 2.7;
  const rovDeckY = 0.42;

  // Raised octagonal armored foundation skirt anchored deep into seabed (-1.2)
  addCyl(rovGroup, rovR + 0.12, rovR + 0.55, 1.48, 8, materials.titaniumDark, 0, rovDeckY - 0.76, 0);
  addCyl(rovGroup, rovR + 0.04, rovR + 0.08, 0.16, 8, materials.hazard, 0, rovDeckY - 0.06, 0, { cast: false, receive: true });
  // Perforated steel deck top
  addCyl(rovGroup, rovR - 0.16, rovR - 0.16, 0.06, 8, materials.grating, 0, rovDeckY + 0.01, 0, { cast: false, receive: true });

  // Glowing cyan octagonal perimeter light strip
  const rovPerimRing = new THREE.Mesh(new THREE.TorusGeometry(rovR - 0.24, 0.055, 8, 8), rovHoloMat);
  rovPerimRing.rotation.x = Math.PI / 2;
  rovPerimRing.rotation.z = Math.PI / 8;
  rovPerimRing.position.y = rovDeckY + 0.06;
  rovGroup.add(rovPerimRing);

  // Illuminated cyan central 'H' & corner landing target chevrons (raised slightly above grating)
  const hY = rovDeckY + 0.055;
  addBox(rovGroup, 0.22, 0.03, 1.65, rovHoloMat, -0.62, hY, 0, { cast: false, receive: false });
  addBox(rovGroup, 0.22, 0.03, 1.65, rovHoloMat, 0.62, hY, 0, { cast: false, receive: false });
  addBox(rovGroup, 1.24, 0.03, 0.22, rovHoloMat, 0, hY, 0, { cast: false, receive: false });

  // Target circle ring around H
  const targetCircle = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.045, 8, 24), rovHoloMat);
  targetCircle.rotation.x = Math.PI / 2;
  targetCircle.position.y = hY;
  rovGroup.add(targetCircle);

  // 4 Low armored safety-orange corner flood-beacons
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const bx = Math.cos(a) * (rovR - 0.15);
    const bz = Math.sin(a) * (rovR - 0.15);
    addBox(rovGroup, 0.34, 0.28, 0.34, materials.industrialOrange, bx, rovDeckY + 0.16, bz, { ry: -a, cast: false, receive: true });
    addBox(rovGroup, 0.18, 0.14, 0.1, materials.emissiveOrangeBeacon, bx - Math.cos(a) * 0.14, rovDeckY + 0.18, bz - Math.sin(a) * 0.14, { ry: -a, cast: false });
    if (sprites?.glowOrange) {
      const csp = createGlowSprite(sprites.glowOrange, 0.42, 0xff9a3c, 0.34);
      csp.position.set(bx, rovDeckY + 0.32, bz);
      rovGroup.add(csp);
    }
  }

  // Compact ROV Tether-Winch Cabinet on North rim of pad
  const winchCab = new THREE.Group();
  winchCab.position.set(0, rovDeckY, -rovR + 0.15);
  addBox(winchCab, 1.55, 1.18, 0.82, materials.hullWhite, 0, 0.59, -0.35);
  addBox(winchCab, 1.62, 0.14, 0.88, materials.industrialOrangeSolid, 0, 1.22, -0.35, { cast: false });
  addCyl(winchCab, 0.34, 0.34, 0.68, 12, materials.emissiveCyanHolo, -0.22, 0.58, 0.08, { rz: Math.PI / 2, cast: false });
  addBox(winchCab, 0.44, 0.34, 0.05, materials.consoleScreen, 0.44, 0.78, 0.08, { cast: false });
  rovGroup.add(winchCab);

  // Subtle cyan caustic scatter pool above ROV landing deck
  const rovCausticMat = createCausticPoolMaterial({ color: 0x38e8ff, opacity: 0.18 });
  causticMaterials.push(rovCausticMat);
  const rovCaustic = new THREE.Mesh(new THREE.CircleGeometry(rovR * 1.15, 24), rovCausticMat);
  rovCaustic.rotation.x = -Math.PI / 2;
  rovCaustic.position.y = rovDeckY + 0.075;
  rovGroup.add(rovCaustic);

  // --- 3E. Subsea Pipeline Distribution Manifold (6.4, -0.2, 16.2) ---
  const manGroup = new THREE.Group();
  manGroup.name = 'PadE_SubseaManifold';
  manGroup.position.set(PADS.diverYard.manifold.x, PADS.diverYard.manifold.y, PADS.diverYard.manifold.z);
  manGroup.rotation.y = -0.35;
  diverGroup.add(manGroup);

  // Heavy concrete-and-steel foundation mudmat slab anchored solidly below seabed
  addBox(manGroup, 3.55, 1.32, 2.38, materials.titaniumDark, 0, -0.56, 0);
  addBox(manGroup, 3.35, 0.08, 2.18, materials.grating, 0, 0.12, 0, { cast: false, receive: true });
  addBox(manGroup, 3.62, 0.14, 2.45, materials.hazard, 0, 0.06, 0, { cast: false, receive: true });

  // Protective Tubular Titanium Crash-Frame Cage with bright safety-orange top bumper bars
  const mfW = 1.62;
  const mfD = 1.04;
  const mfH = 2.42;
  for (const sx of [-mfW, mfW]) {
    for (const sz of [-mfD, mfD]) {
      addCyl(manGroup, 0.09, 0.105, mfH, 8, materials.titaniumFrame, sx, mfH * 0.5 + 0.1, sz);
      // Lifting padeye ear on top corner
      addBox(manGroup, 0.18, 0.24, 0.08, materials.industrialOrangeSolid, sx, mfH + 0.22, sz, { cast: false });
    }
    // Side orange crash-guard longitudinal rails
    addStrut(manGroup, new THREE.Vector3(sx, mfH + 0.08, -mfD), new THREE.Vector3(sx, mfH + 0.08, mfD), 0.08, materials.industrialOrange);
    addStrut(manGroup, new THREE.Vector3(sx, 1.15, -mfD), new THREE.Vector3(sx, 1.15, mfD), 0.055, materials.titaniumFrame, { cast: false });
  }
  for (const sz of [-mfD, mfD]) {
    addStrut(manGroup, new THREE.Vector3(-mfW, mfH + 0.08, sz), new THREE.Vector3(mfW, mfH + 0.08, sz), 0.08, materials.industrialOrange);
    addStrut(manGroup, new THREE.Vector3(-mfW, 1.15, sz), new THREE.Vector3(mfW, 1.15, sz), 0.055, materials.titaniumFrame, { cast: false });
  }

  // Horizontal Cross-Header Collector Manifold Pipes
  for (const hz of [-0.38, 0.38]) {
    addCyl(manGroup, 0.2, 0.2, 3.05, 14, materials.hullGrey, 0, 0.72, hz, { rz: Math.PI / 2 });
    addCyl(manGroup, 0.15, 0.15, 2.9, 12, materials.titaniumDark, 0, 1.54, hz, { rz: Math.PI / 2 });
    // End flange caps
    for (const sx of [-1.52, 1.52]) {
      addCyl(manGroup, 0.29, 0.29, 0.12, 12, materials.titaniumFrame, sx, 0.72, hz, { rz: Math.PI / 2, cast: false });
    }
  }

  // 5 Vertical Flanged Valve Risers + Stacked Collar Flanges + Bright Safety-Orange Handwheels!
  const riserPositions = [
    [-1.08, -0.38],
    [-0.36, 0.38],
    [0.0, -0.38],
    [0.48, 0.38],
    [1.08, -0.38],
  ];
  riserPositions.forEach(([rx, rz], idx) => {
    const rH = 1.9 + (idx % 2) * 0.24;
    addCyl(manGroup, 0.15, 0.17, rH, 12, materials.titaniumDark, rx, rH * 0.5 + 0.12, rz);
    // Bolted flange collars & bonnet cap
    for (const fy of [0.45, 1.05, 1.62]) {
      addCyl(manGroup, 0.25, 0.25, 0.11, 12, materials.hullGrey, rx, fy, rz, { cast: false, receive: true });
    }
    addCyl(manGroup, 0.21, 0.21, 0.26, 10, materials.industrialOrange, rx, rH + 0.2, rz);

    // Top horizontal orange handwheel
    const topW = createValveHandwheel(0.26, materials.industrialOrangeSolid, materials.chromeHydraulic);
    topW.position.set(rx, rH + 0.42, rz);
    topW.rotation.x = Math.PI / 2;
    manGroup.add(topW);

    // Side vertical orange handwheel facing South-East for clear silhouette readability!
    if (idx % 2 === 0 || idx === 3) {
      const sideW = createValveHandwheel(0.24, materials.industrialOrangeSolid, materials.chromeHydraulic);
      sideW.position.set(rx, 1.24, rz + 0.32);
      manGroup.add(sideW);
    }
  });

  // Twin Glowing Cyan & Green Pressure Telemetry Control Pods + Stenciled Plate
  const podL = new THREE.Group();
  podL.position.set(-1.12, 1.44, 0.78);
  addBox(podL, 0.66, 0.6, 0.32, materials.hullWhite, 0, 0, 0);
  addBox(podL, 0.48, 0.32, 0.05, materials.consoleScreen, 0, 0.08, 0.17, { cast: false });
  addBox(podL, 0.13, 0.07, 0.05, materials.emissiveCyanHolo, -0.14, -0.17, 0.17, { cast: false });
  addBox(podL, 0.13, 0.07, 0.05, materials.emissiveGreenStatus, 0.14, -0.17, 0.17, { cast: false });
  manGroup.add(podL);

  const podR = new THREE.Group();
  podR.position.set(1.06, 1.44, 0.78);
  addBox(podR, 0.7, 0.58, 0.32, materials.titaniumDark, 0, 0, 0);
  addBox(podR, 0.2, 0.36, 0.05, materials.emissiveCyanHolo, -0.14, 0.04, 0.17, { cast: false });
  addBox(podR, 0.2, 0.36, 0.05, materials.emissiveGreenStatus, 0.14, 0.04, 0.17, { cast: false });
  manGroup.add(podR);

  const manSign = createStenciledSign('MNF-E', 'SUBSEA TREE // 384 BAR', 1.42, 0.54, materials, {
    bg: '#16232c',
    fg: '#e4f0f6',
    accent: '#e8611a',
    illuminated: true,
  });
  manSign.position.set(0, 2.34, mfD + 0.08);
  manGroup.add(manSign);

  // 4 Arching Braided Hydraulic Jumper Hoses linking risers and control pods
  const jumpers = [
    [new THREE.Vector3(-1.08, 1.82, -0.38), new THREE.Vector3(-0.88, 2.32, 0.18), new THREE.Vector3(-1.12, 1.74, 0.7)],
    [new THREE.Vector3(0.0, 1.9, -0.38), new THREE.Vector3(0.24, 2.4, 0.02), new THREE.Vector3(0.48, 1.8, 0.38)],
    [new THREE.Vector3(1.08, 1.84, -0.38), new THREE.Vector3(1.16, 2.3, 0.18), new THREE.Vector3(1.06, 1.74, 0.7)],
    [new THREE.Vector3(-0.36, 1.82, 0.38), new THREE.Vector3(0.08, 2.24, 0.62), new THREE.Vector3(0.48, 1.8, 0.38)],
  ];
  jumpers.forEach((pts, idx) => {
    const jc = new THREE.CatmullRomCurve3(pts);
    const jTube = new THREE.Mesh(
      new THREE.TubeGeometry(jc, 18, 0.045, 8, false),
      idx % 2 === 0 ? materials.rubberHose : materials.industrialOrangeSolid
    );
    manGroup.add(jTube);
  });

  // Real Light #4: Balanced Cool-Cyan Work Fill PointLight illuminating Diver Yard, ROV Pad & Manifold without clipping DIVE-OPS hull
  const yardFillLight = new THREE.PointLight(0x8ae8ff, 14, 24, 1.75);
  yardFillLight.position.set(6.2, 5.2, 18.6);
  yardFillLight.castShadow = false;
  yardFillLight.userData = { baseIntensity: 14, lightRole: 'searchlight' };
  diverGroup.add(yardFillLight);
  lights.push(yardFillLight);

  // ==========================================================================
  // ZONE 4 — FULL SEABED FLANGED PIPELINE NETWORK & PERIMETER FLOODLIGHT TOWERS
  // ==========================================================================
  const infraGroup = new THREE.Group();
  infraGroup.name = 'Zone4_PipelinesAndPerimeterTowers';
  group.add(infraGroup);

  // --- 4A. Terrain-Hugging Subsea Flanged Pipelines (4 Major Routes) ---

  // Route 1: Geothermal Pad D -> Main Base Pad A (twin insulated orange-banded steam/power pipes)
  const routeGeoToMain = [
    [-15.6, -11.6],
    [-14.2, -10.6],
    [-12.6, -9.4],
    [-11.0, -8.1],
    [-9.6, -6.9],
    [-8.4, -5.9],
  ];
  buildSeabedFlangedPipe(infraGroup, routeGeoToMain, {
    radius: 0.21,
    clearance: 0.36,
    pipeMat: materials.hullGrey,
    flangeMat: materials.titaniumDark,
    accentMat: materials.industrialOrange,
    sleeperMat: materials.titaniumDark,
    lateralOffset: -0.34,
    addSleepers: true,
    sleeperSpacing: 3.4,
  });
  buildSeabedFlangedPipe(infraGroup, routeGeoToMain, {
    radius: 0.17,
    clearance: 0.34,
    pipeMat: materials.industrialOrange,
    flangeMat: materials.titaniumDark,
    sleeperMat: materials.titaniumDark,
    lateralOffset: 0.34,
    addSleepers: false,
  });

  // Route 2: Main Base Pad A -> Sub Dock Pad C (coolant & breathing-air supply lines)
  const routeMainToDock = [
    [-7.4, 2.2],
    [-8.0, 4.4],
    [-8.7, 6.6],
    [-9.5, 8.6],
    [-10.4, 10.2],
  ];
  buildSeabedFlangedPipe(infraGroup, routeMainToDock, {
    radius: 0.19,
    clearance: 0.35,
    pipeMat: materials.hullWhite,
    flangeMat: materials.titaniumDark,
    accentMat: materials.industrialOrangeSolid,
    sleeperMat: materials.titaniumDark,
    lateralOffset: -0.26,
    addSleepers: true,
    sleeperSpacing: 3.3,
  });
  buildSeabedFlangedPipe(infraGroup, routeMainToDock, {
    radius: 0.14,
    clearance: 0.32,
    pipeMat: materials.titaniumFrame,
    flangeMat: materials.industrialOrangeSolid,
    sleeperMat: materials.titaniumDark,
    lateralOffset: 0.26,
    addSleepers: false,
  });

  // Route 3: Main Base Pad A -> Diver Yard Manifold Pad E (triple parallel color-coded subsea pipes, cleanly routing outside Habitat & Bell!)
  const routeMainToManifold = [
    [-1.4, 4.8],
    [0.8, 7.2],
    [3.4, 9.2],
    [6.4, 10.6],
    [8.2, 12.6],
    [8.0, 14.6],
    [7.2, 15.8],
  ];
  const tripleSpecs = [
    { off: -0.46, r: 0.18, mat: materials.hullWhite, flange: materials.titaniumDark, sleepers: false },
    { off: 0.0, r: 0.19, mat: materials.titaniumFrame, flange: materials.hullGrey, sleepers: true },
    { off: 0.46, r: 0.16, mat: materials.industrialOrange, flange: materials.titaniumDark, sleepers: false },
  ];
  for (const sp of tripleSpecs) {
    buildSeabedFlangedPipe(infraGroup, routeMainToManifold, {
      radius: sp.r,
      clearance: 0.35,
      pipeMat: sp.mat,
      flangeMat: sp.flange,
      sleeperMat: materials.titaniumDark,
      lateralOffset: sp.off,
      addSleepers: sp.sleepers,
      sleeperSpacing: 3.5,
    });
  }

  // Route 4: Diver Yard Manifold Pad E -> Construction Pit Pad B (triple parallel color-coded subsea pipes)
  const routeManifoldToPit = [
    [7.4, 15.6],
    [9.2, 14.3],
    [11.0, 12.8],
    [12.7, 11.2],
    [14.2, 9.4],
    [15.4, 7.6],
  ];
  for (const sp of tripleSpecs) {
    buildSeabedFlangedPipe(infraGroup, routeManifoldToPit, {
      radius: sp.r,
      clearance: 0.35,
      pipeMat: sp.mat,
      flangeMat: sp.flange,
      sleeperMat: materials.titaniumDark,
      lateralOffset: sp.off,
      addSleepers: sp.sleepers,
      sleeperSpacing: 3.5,
    });
  }

  // --- 4B. 6 Perimeter Seabed Floodlight Towers & Navigation Beacons ---
  // Carefully sited on solid rock plateau promontories, grounded deep into getTerrainHeight(x, z)!
  const perimeterTowers = [
    {
      name: 'FloodTower_W',
      x: -26.5,
      z: 4.0,
      height: 7.8,
      aim: new THREE.Vector3(-11.0, 2.5, 5.5),
      beamLen: 28,
      beamRadius: 4.8,
      opacity: 0.17,
      phase: 0.2,
    },
    {
      name: 'FloodTower_E',
      x: 27.5,
      z: -4.0,
      height: 8.2,
      aim: new THREE.Vector3(15.0, 3.0, 2.0),
      beamLen: 27,
      beamRadius: 4.6,
      opacity: 0.17,
      phase: 1.4,
    },
    {
      name: 'FloodTower_SE',
      x: 27.6,
      z: 3.4,
      height: 6.8,
      aim: new THREE.Vector3(16.0, 2.4, 4.8),
      beamLen: 24,
      beamRadius: 4.2,
      opacity: 0.15,
      phase: 2.3,
    },
    {
      name: 'FloodTower_NWCrag',
      x: -8.0,
      z: -22.0,
      height: 7.2,
      aim: new THREE.Vector3(-4.5, 3.2, -3.5),
      beamLen: 31,
      beamRadius: 5.2,
      opacity: 0.19,
      phase: 3.5,
    },
    {
      name: 'FloodTower_NECrag',
      x: 10.0,
      z: -21.0,
      height: 7.4,
      aim: new THREE.Vector3(8.0, 3.4, -2.5),
      beamLen: 31,
      beamRadius: 5.2,
      opacity: 0.18,
      phase: 4.6,
    },
    {
      name: 'FloodTower_SWPromontory',
      x: -23.8,
      z: 18.2,
      height: 7.8,
      aim: new THREE.Vector3(-14.2, 1.2, 14.5),
      beamLen: 25,
      beamRadius: 4.4,
      opacity: 0.19,
      phase: 5.5,
    },
  ];

  for (const cfg of perimeterTowers) {
    const gy = getTerrainHeight(cfg.x, cfg.z);
    const tGroup = new THREE.Group();
    tGroup.name = cfg.name;
    tGroup.position.set(cfg.x, gy, cfg.z);
    infraGroup.add(tGroup);

    // Deep concrete rock-anchor plinth extending 2.4m below terrain so slopes never expose gaps
    addCyl(tGroup, 0.96, 1.38, 2.75, 8, materials.titaniumDark, 0, -1.2, 0);
    addCyl(tGroup, 1.04, 1.04, 0.16, 8, materials.hullGrey, 0, 0.22, 0);
    addCyl(tGroup, 1.08, 1.08, 0.08, 8, materials.hazard, 0, 0.34, 0, { cast: false });

    // Local junction box at base of mast
    addBox(tGroup, 0.56, 0.78, 0.42, materials.hullWhite, 0.62, 0.68, 0);
    addBox(tGroup, 0.1, 0.1, 0.04, materials.emissiveGreenStatus, 0.62, 0.85, 0.22, { cast: false });

    // Tapered steel lattice mast
    buildLatticeMast(tGroup, cfg.height, 0.5, 0.24, 6, materials.titaniumFrame, materials.titaniumDark, materials.industrialOrangeSolid);

    // Upper orange navigation marker beacon atop mast cap
    addCyl(tGroup, 0.04, 0.05, 0.65, 6, materials.titaniumDark, 0, cfg.height + 0.52, 0, { cast: false });
    addCyl(tGroup, 0.095, 0.11, 0.22, 8, navStrobeMat, 0, cfg.height + 0.92, 0, { cast: false, receive: false });
    const navSp = sprites?.glowOrange ? createGlowSprite(sprites.glowOrange, 0.54, 0xff8830, 0.38) : null;
    if (navSp) {
      navSp.position.set(0, cfg.height + 0.95, 0);
      tGroup.add(navSp);
    }
    strobeEntries.push({ mat: navStrobeMat, sprite: navSp, mode: 'nav', phase: cfg.phase });

    // Twin angled floodlight pod with soft volumetric beam cone aimed inward across the station
    const lampWorld = new THREE.Vector3(cfg.x, gy + cfg.height + 0.24, cfg.z);
    const pod = buildFloodlightPod({
      originWorld: lampWorld,
      aimWorld: cfg.aim,
      materials,
      sprites,
      beamLength: cfg.beamLen,
      beamBottomRadius: cfg.beamRadius,
      beamOpacity: cfg.opacity,
      twin: true,
      beamMaterials,
    });
    infraGroup.add(pod);
  }

  // Add root group to scene if provided
  if (scene) {
    scene.add(group);
  }

  // ==========================================================================
  // HELPER: SYNCHRONIZE CLAMP HYDRAULIC PISTONS & DIVING BELL CABLE
  // ==========================================================================
  function updateClampRig(progress) {
    const openAngle = THREE.MathUtils.degToRad(62) * progress;
    for (const c of dockingClamps) {
      // Pivot arm outward clear of berth channel
      c.pivot.rotation.z = -c.side * openAngle;

      // Compute elbow pin position in clampRoot coordinates
      _vA.copy(c.hydElbowLocal).applyAxisAngle(new THREE.Vector3(0, 0, 1), c.pivot.rotation.z).add(c.pivot.position);
      _vB.copy(c.hydBasePos);
      _vDir.subVectors(_vA, _vB);
      const dist = _vDir.length();
      if (dist > 0.05) {
        const dirNorm = _vDir.clone().normalize();
        _quat.setFromUnitVectors(_vUp, dirNorm);

        // Barrel anchored near pier base
        c.hydBarrel.position.copy(_vB).addScaledVector(dirNorm, 0.42);
        c.hydBarrel.quaternion.copy(_quat);

        // Chrome piston rod extends cleanly to moving elbow pin
        c.hydRod.position.copy(_vA).addScaledVector(dirNorm, -0.46);
        c.hydRod.quaternion.copy(_quat);
      }
    }
  }

  function updateDivingBellRig(depthT) {
    // t = 0: stowed under A-frame (local y = 2.65); t = 1: lowered to diver staging skids (local y = 0.26)
    const cageY = THREE.MathUtils.lerp(2.65, 0.26, depthT);
    bellCage.position.y = cageY;

    const topAttachY = sheavePos.y - 0.14; // 5.41
    const cageShackleY = cageY + 2.42;
    const cableLen = Math.max(0.15, topAttachY - cageShackleY);

    bellCable.scale.set(1, cableLen, 1);
    bellCable.position.set(0, cageShackleY + cableLen * 0.5, 0.45);

    bellUmbilical.scale.set(1, cableLen + 0.22, 1);
    bellUmbilical.position.set(0.18, cageShackleY + cableLen * 0.5 - 0.08, 0.36);

    // Rotate motorized winch drum proportionally to cable payout
    winchDrum.rotation.x = depthT * Math.PI * 5.0;
  }

  // Initialize rigs immediately so first rendered frame has zero misaligned pistons/cables
  updateClampRig(clampProgress);
  updateDivingBellRig(bellDepthCurrent);

  // ==========================================================================
  // PUBLIC API METHODS & ANIMATION UPDATE LOOP
  // ==========================================================================
  function setDockClampsOpen(open) {
    clampTarget = open ? 1 : 0;
  }

  function setAirlockOpen(open) {
    airlockTarget = open ? 1 : 0;
  }

  function setDivingBellDepth(t) {
    bellDepthTarget = THREE.MathUtils.clamp(Number(t) || 0, 0, 1);
  }

  function update(time, dt, lightingState) {
    const step = Math.min(Math.max(dt || 0.016, 0.001), 0.1);
    const searchMult = lightingState?.searchlightMult ?? 1.0;
    const interiorMult = lightingState?.interiorMult ?? 1.0;
    const alertFlash = Boolean(lightingState?.alertFlash);

    // 1. Smooth Hydraulic Docking Clamps (0° <-> 62°)
    const clampSmooth = 1 - Math.exp(-3.2 * step);
    const prevClamp = clampProgress;
    clampProgress += (clampTarget - clampProgress) * clampSmooth;
    if (Math.abs(clampProgress - prevClamp) > 1e-5) {
      updateClampRig(clampProgress);
    }

    // 2. Sequential Berth Approach Guide Strips (chase outward toward open trench when clamps open!)
    const activeLaunch = clampProgress > 0.08 || clampTarget > 0.5;
    const chaseSpeed = activeLaunch ? 4.8 : 1.7;
    for (let i = 0; i < guideStripMats.length; i++) {
      const m = guideStripMats[i];
      // Phase wave traveling from North Headwall (i=0) -> South-West Trench Exit (i=8)
      const wave = 0.5 + 0.5 * Math.sin(time * chaseSpeed - i * 0.78);
      const sharp = Math.pow(wave, activeLaunch ? 3.2 : 1.8);
      if (activeLaunch || alertFlash) {
        // High-visibility amber-cyan launch clearance runway chase
        m.emissive.setHex(alertFlash ? 0xff7324 : sharp > 0.55 ? 0xff9a38 : PALETTE.sonarCyan);
        m.emissiveIntensity = (0.75 + sharp * 3.1) * searchMult;
      } else {
        m.emissive.setHex(PALETTE.sonarCyan);
        m.emissiveIntensity = (0.7 + sharp * 1.45) * searchMult;
      }
    }

    // 3. Smooth Wet-Airlock Vault Wheel Spin & Circular Pressure Hatch Swing (0° <-> 106°)
    const airlockSmooth = 1 - Math.exp(-2.8 * step);
    airlockProgress += (airlockTarget - airlockProgress) * airlockSmooth;
    // First 25% unlatches wheel, remaining 75% smoothly swings heavy hatch outward
    const wheelPhase = THREE.MathUtils.clamp(airlockProgress / 0.32, 0, 1);
    const swingPhase = THREE.MathUtils.smoothstep(airlockProgress, 0.18, 1.0);
    airlockWheel.rotation.z = wheelPhase * Math.PI * 1.5;
    airlockDoorHinge.rotation.y = -swingPhase * 1.85; // ~106° outward toward open SW clearance!

    // Brighten recessed warm decompression chamber light as hatch swings open
    const baseAirlockInt = THREE.MathUtils.lerp(
      airlockPointLight.userData.baseIntensity,
      airlockPointLight.userData.openIntensity,
      swingPhase
    );
    airlockPointLight.intensity = baseAirlockInt * interiorMult;
    airlockInteriorGlowMat.emissiveIntensity = (1.6 + swingPhase * 1.35) * interiorMult;

    // 4. Smooth Diving Bell Hoist / Lower Winch
    const bellSmooth = 1 - Math.exp(-2.4 * step);
    const prevBell = bellDepthCurrent;
    bellDepthCurrent += (bellDepthTarget - bellDepthCurrent) * bellSmooth;
    if (Math.abs(bellDepthCurrent - prevBell) > 1e-5) {
      updateDivingBellRig(bellDepthCurrent);
    }

    // 5. Geothermal Condenser Core Thermal Breathing & Ridge Glow
    const geoPulse = 0.86 + 0.14 * Math.sin(time * 2.1) + 0.06 * Math.sin(time * 5.3);
    const geoAlertBoost = alertFlash ? 1.28 : 1.0;
    geoCoreMat.emissiveIntensity = 3.1 * geoPulse * interiorMult * geoAlertBoost;
    geoPointLight.intensity = geoPointLight.userData.baseIntensity * geoPulse * interiorMult * geoAlertBoost;

    // 6. Real Searchlights, ROV Holo Pad & Volumetric Beams Modulation
    dockSpot.intensity = dockSpot.userData.baseIntensity * searchMult;
    yardFillLight.intensity = yardFillLight.userData.baseIntensity * searchMult;
    rovHoloMat.emissiveIntensity = (1.55 + 0.45 * Math.sin(time * 2.4)) * searchMult;

    for (let i = 0; i < beamMaterials.length; i++) {
      const bm = beamMaterials[i];
      if (bm.uniforms?.uTime) bm.uniforms.uTime.value = time;
      if (bm.uniforms?.uIntensity) bm.uniforms.uIntensity.value = searchMult;
    }
    for (let i = 0; i < causticMaterials.length; i++) {
      const cm = causticMaterials[i];
      if (cm.uniforms?.uTime) cm.uniforms.uTime.value = time;
      if (cm.uniforms?.uIntensity) cm.uniforms.uIntensity.value = searchMult;
    }

    // 7. Clearance & Navigation Amber Strobe Beacons
    const dockFlashFast = activeLaunch || alertFlash;
    const dockBlink = dockFlashFast ? (Math.sin(time * 7.5) > 0 ? 1.0 : 0.18) : 0.48 + 0.35 * Math.sin(time * 1.9);
    dockStrobeMat.emissiveIntensity = 0.7 + dockBlink * 3.1;

    const airlockActive = airlockProgress > 0.05 || airlockTarget > 0.5 || alertFlash;
    const airlockBlink = airlockActive ? (Math.sin(time * 8.2) > 0 ? 1.0 : 0.15) : 0.35 + 0.25 * Math.sin(time * 1.6);
    airlockStrobeMat.emissiveIntensity = 0.6 + airlockBlink * 3.3;

    const navBlink = alertFlash ? (Math.sin(time * 6.5) > 0 ? 1.0 : 0.2) : 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(time * 2.2), 3.0);
    navStrobeMat.emissiveIntensity = 0.8 + navBlink * 2.6;

    for (const entry of strobeEntries) {
      if (!entry.sprite) continue;
      let val = navBlink;
      if (entry.mode === 'dock') val = dockBlink;
      else if (entry.mode === 'airlock') val = airlockBlink;
      else val = alertFlash ? navBlink : 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(time * 2.2 + entry.phase), 3.0);
      entry.sprite.material.opacity = 0.12 + val * 0.34;
    }
  }

  return {
    group,
    update,
    setDockClampsOpen,
    setAirlockOpen,
    setDivingBellDepth,
    lights,
    beamMaterials,
  };
}
