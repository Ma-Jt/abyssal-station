import * as THREE from 'three';
import { PALETTE, PADS, getTerrainHeight } from '../config.js';
import { createStencilDecalTexture } from '../textures.js';
import { createVolumetricBeamMesh, createCausticPoolMaterial } from '../shaders.js';

/**
 * ABYSSAL STATION IX — Pad B: Heavy Subsea Construction Platform
 *
 * Modular steel construction deck with open carved Excavation Pit & caisson ring,
 * rail-mounted 80T overhead gantry crane hoisting a 12T subsea junction module,
 * cantilevered deep-core drilling derrick with BOP & spinning fluted drill string,
 * dual IK-articulated robotic construction & plasma-welding arms with live arc/spark/bubble VFX,
 * and northern staging yard with ISO workshop/HPU containers, umbilical reel, pipe rack,
 * and perimeter floodlight towers.
 */

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function addMesh(parent, geo, mat, opts = {}) {
  const m = new THREE.Mesh(geo, mat);
  if (opts.pos) m.position.set(opts.pos[0], opts.pos[1], opts.pos[2]);
  if (opts.rot) m.rotation.set(opts.rot[0], opts.rot[1], opts.rot[2]);
  if (opts.scale) m.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
  m.castShadow = opts.castShadow ?? false;
  m.receiveShadow = opts.receiveShadow ?? false;
  if (opts.name) m.name = opts.name;
  parent.add(m);
  return m;
}

/**
 * Orient an Object3D so its local +Z axis points along dirVec (normalized).
 */
function orientZAlong(obj, dirVec) {
  const dir = dirVec.clone().normalize();
  if (dir.lengthSq() < 1e-8) return;
  if (dir.z < -0.9999 && Math.abs(dir.x) < 1e-5 && Math.abs(dir.y) < 1e-5) {
    obj.quaternion.setFromAxisAngle(UP_AXIS, Math.PI);
  } else {
    obj.quaternion.setFromUnitVectors(Z_AXIS, dir);
  }
}

/**
 * Create a structural beam or tubular strut spanning cleanly between two 3D points.
 */
function addStrut(parent, p1, p2, radiusOrSize, mat, { square = false, castShadow = false, receiveShadow = false } = {}) {
  const a = new THREE.Vector3(p1[0], p1[1], p1[2]);
  const b = new THREE.Vector3(p2[0], p2[1], p2[2]);
  const diff = b.clone().sub(a);
  const len = diff.length();
  if (len < 1e-4) return null;

  const geo = square
    ? new THREE.BoxGeometry(radiusOrSize, len, radiusOrSize)
    : new THREE.CylinderGeometry(radiusOrSize, radiusOrSize, len, 10);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(a).addScaledVector(diff, 0.5);
  const dir = diff.divideScalar(len);
  if (dir.y < -0.9999 && Math.abs(dir.x) < 1e-5 && Math.abs(dir.z) < 1e-5) {
    mesh.quaternion.setFromAxisAngle(Z_AXIS, Math.PI);
  } else {
    mesh.quaternion.setFromUnitVectors(UP_AXIS, dir);
  }
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

/**
 * True 3-piece steel I-beam (top flange, bottom flange, center web) oriented along local X.
 */
function createIBeamGroup(length, width, height, webMat, flangeMat, { castShadow = true, receiveShadow = true } = {}) {
  const g = new THREE.Group();
  const flangeT = Math.max(0.04, height * 0.16);
  const webT = Math.max(0.035, width * 0.24);
  const webH = Math.max(0.04, height - flangeT * 2);

  addMesh(g, new THREE.BoxGeometry(length, flangeT, width), flangeMat, {
    pos: [0, height * 0.5 - flangeT * 0.5, 0],
    castShadow,
    receiveShadow,
  });
  addMesh(g, new THREE.BoxGeometry(length, flangeT, width), flangeMat, {
    pos: [0, -height * 0.5 + flangeT * 0.5, 0],
    castShadow,
    receiveShadow,
  });
  addMesh(g, new THREE.BoxGeometry(length, webH, webT), webMat, {
    pos: [0, 0, 0],
    castShadow,
    receiveShadow,
  });
  return g;
}

function addInstanced(parent, geo, mat, matrices, { castShadow = false, receiveShadow = false } = {}) {
  if (!matrices.length) return null;
  const im = new THREE.InstancedMesh(geo, mat, matrices.length);
  for (let i = 0; i < matrices.length; i++) {
    im.setMatrixAt(i, matrices[i]);
  }
  im.instanceMatrix.needsUpdate = true;
  im.castShadow = castShadow;
  im.receiveShadow = receiveShadow;
  parent.add(im);
  return im;
}

/**
 * Bolted circular industrial flange ring with discrete hex bolts around circumference (instanced).
 */
function addBoltedFlange(parent, y, radius, height, boltCount, flangeMat, boltMat, { castShadow = false } = {}) {
  const g = new THREE.Group();
  g.position.y = y;
  addMesh(g, new THREE.CylinderGeometry(radius, radius, height, 20), flangeMat, {
    castShadow,
    receiveShadow: true,
  });
  const boltR = radius * 0.86;
  const boltGeo = new THREE.CylinderGeometry(0.032, 0.032, height + 0.055, 6);
  const mats = [];
  for (let i = 0; i < boltCount; i++) {
    const a = (i / boltCount) * Math.PI * 2;
    mats.push(new THREE.Matrix4().makeTranslation(Math.cos(a) * boltR, 0, Math.sin(a) * boltR));
  }
  addInstanced(g, boltGeo, boltMat, mats);
  parent.add(g);
  return g;
}

/**
 * Industrial double-bar handrail run with instanced vertical stanchions and safety-orange toe kickplate.
 */
function addHandrailRun(parent, x1, z1, x2, z2, deckY, frameMat, kickMat, { kickplate = true } = {}) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.2) return;
  const yaw = Math.atan2(-dz, dx);
  const g = new THREE.Group();
  g.position.set((x1 + x2) * 0.5, deckY, (z1 + z2) * 0.5);
  g.rotation.y = yaw;

  const railR = 0.026;
  const topGeo = new THREE.CylinderGeometry(railR, railR, len, 8);
  topGeo.rotateZ(Math.PI * 0.5);
  addMesh(g, topGeo, frameMat, { pos: [0, 1.05, 0] });
  addMesh(g, topGeo, frameMat, { pos: [0, 0.56, 0] });

  if (kickplate) {
    addMesh(g, new THREE.BoxGeometry(len, 0.14, 0.035), kickMat, {
      pos: [0, 0.08, 0],
      receiveShadow: true,
    });
  }

  const postCount = Math.max(2, Math.ceil(len / 1.95) + 1);
  const postGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.06, 8);
  const footGeo = new THREE.BoxGeometry(0.11, 0.03, 0.11);
  const postMats = [];
  const footMats = [];
  for (let i = 0; i < postCount; i++) {
    const px = -len * 0.5 + (i / (postCount - 1)) * len;
    postMats.push(new THREE.Matrix4().makeTranslation(px, 0.53, 0));
    footMats.push(new THREE.Matrix4().makeTranslation(px, 0.015, 0));
  }
  addInstanced(g, postGeo, frameMat, postMats);
  addInstanced(g, footGeo, frameMat, footMats);
  parent.add(g);
}

/**
 * Vertical industrial access ladder with side stringers, instanced rungs, and optional safety hoop cage.
 * Ladder front (climbing face) faces local +Z; ladder mounts against a wall at local -Z.
 */
function addCagedLadder(parent, x, z, bottomY, topY, facingYaw, railMat, cageMat, { caged = true, grabTop = true } = {}) {
  const g = new THREE.Group();
  g.position.set(x, bottomY, z);
  g.rotation.y = facingYaw;

  const h = topY - bottomY;
  const railH = grabTop ? h + 1.02 : h;
  const halfW = 0.24;

  // Vertical side stringers
  const stringerGeo = new THREE.BoxGeometry(0.045, railH, 0.065);
  addMesh(g, stringerGeo, railMat, { pos: [-halfW, railH * 0.5, 0], castShadow: true });
  addMesh(g, stringerGeo, railMat, { pos: [halfW, railH * 0.5, 0], castShadow: true });

  // Wall standoff brackets (instanced)
  const bracketCount = Math.max(2, Math.floor(h / 1.8) + 1);
  const bracketGeo = new THREE.BoxGeometry(0.05, 0.05, 0.18);
  const bracketMats = [];
  for (let i = 0; i < bracketCount; i++) {
    const by = (i / Math.max(1, bracketCount - 1)) * (h - 0.3) + 0.15;
    bracketMats.push(new THREE.Matrix4().makeTranslation(-halfW, by, -0.09));
    bracketMats.push(new THREE.Matrix4().makeTranslation(halfW, by, -0.09));
  }
  addInstanced(g, bracketGeo, railMat, bracketMats);

  // Horizontal steel rungs (instanced)
  const rungGeo = new THREE.CylinderGeometry(0.018, 0.018, halfW * 2, 8);
  rungGeo.rotateZ(Math.PI * 0.5);
  const rungMats = [];
  for (let ry = 0.28; ry < h - 0.06; ry += 0.34) {
    rungMats.push(new THREE.Matrix4().makeTranslation(0, ry, 0));
  }
  addInstanced(g, rungGeo, railMat, rungMats);

  // Semicircular safety cage hoops (instanced)
  if (caged && h > 1.8) {
    const startCage = h > 3.5 ? 2.1 : 0.65;
    const cageRadius = 0.39;
    const hoopGeo = new THREE.TorusGeometry(cageRadius, 0.018, 6, 16, Math.PI * 1.12);
    hoopGeo.rotateX(Math.PI * 0.5);
    hoopGeo.rotateY(-Math.PI * 0.06);
    const hoopMats = [];
    for (let cy = startCage; cy <= h + 0.6; cy += 1.05) {
      hoopMats.push(new THREE.Matrix4().makeTranslation(0, cy, 0.24));
    }
    addInstanced(g, hoopGeo, cageMat, hoopMats);
    const strapH = Math.max(0.6, h + 0.6 - startCage);
    const strapGeo = new THREE.BoxGeometry(0.028, strapH, 0.016);
    for (const ang of [-1.05, -0.45, 0.45, 1.05]) {
      const sx = Math.sin(ang) * cageRadius;
      const sz = 0.24 + Math.cos(ang) * cageRadius;
      addMesh(g, strapGeo, cageMat, {
        pos: [sx, startCage + strapH * 0.5, sz],
        rot: [0, ang, 0],
      });
    }
  }

  parent.add(g);
  return g;
}

/**
 * Hooded subsea LED floodlight fixture with yoke, heatsink fins, glowing emitter,
 * and oriented volumetric underwater beam cone (plus optional real SpotLight).
 */
function addFloodlightUnit(parent, {
  pos,
  targetPos,
  materials,
  beamMaterials,
  lights,
  lightEntries,
  beamOpts = {},
  scale = 1.0,
  spotOpts = null,
}) {
  const holder = new THREE.Group();
  holder.position.set(pos[0], pos[1], pos[2]);
  parent.add(holder);

  const dir = new THREE.Vector3(
    targetPos[0] - pos[0],
    targetPos[1] - pos[1],
    targetPos[2] - pos[2],
  ).normalize();

  // Mounting yoke base
  addMesh(holder, new THREE.CylinderGeometry(0.07 * scale, 0.09 * scale, 0.16 * scale, 10), materials.titaniumDark, {
    pos: [0, 0.04 * scale, 0],
  });

  const head = new THREE.Group();
  orientZAlong(head, dir);
  holder.add(head);

  // Ribbed lamp housing & side cowl shroud
  addMesh(head, new THREE.BoxGeometry(0.56 * scale, 0.34 * scale, 0.28 * scale), materials.titaniumDark, {
    pos: [0, 0, -0.08 * scale],
    castShadow: scale >= 0.9,
  });
  addMesh(head, new THREE.BoxGeometry(0.62 * scale, 0.06 * scale, 0.26 * scale), materials.industrialOrangeSolid, {
    pos: [0, 0.19 * scale, 0.08 * scale],
  });
  addMesh(head, new THREE.BoxGeometry(0.62 * scale, 0.05 * scale, 0.18 * scale), materials.titaniumFrame, {
    pos: [0, -0.18 * scale, 0.05 * scale],
  });

  // Glowing cool-white LED lens face
  const lensMesh = addMesh(
    head,
    new THREE.PlaneGeometry(0.46 * scale, 0.24 * scale),
    materials.emissiveSearchlight,
    { pos: [0, 0, 0.065 * scale] },
  );

  // Volumetric underwater scatter cone along +Z
  const beam = createVolumetricBeamMesh({
    topRadius: beamOpts.topRadius ?? 0.18 * scale,
    bottomRadius: beamOpts.bottomRadius ?? 2.8,
    length: beamOpts.length ?? 11.0,
    color: beamOpts.color ?? PALETTE.searchlightBeam,
    opacity: beamOpts.opacity ?? 0.19,
    power: beamOpts.power ?? 2.15,
  });
  beam.position.set(0, 0, 0.08 * scale);
  head.add(beam);
  beamMaterials.push(beam.material);

  let spot = null;
  if (spotOpts) {
    spot = new THREE.SpotLight(
      spotOpts.color ?? PALETTE.searchlightWhite,
      spotOpts.intensity ?? 55,
      spotOpts.distance ?? 34,
      spotOpts.angle ?? 0.62,
      spotOpts.penumbra ?? 0.58,
      spotOpts.decay ?? 1.5,
    );
    spot.position.set(pos[0], pos[1], pos[2]);
    spot.castShadow = false; // Avoid WebGL texture unit overflow while keeping crisp shadow-casting meshes
    const targetObj = new THREE.Object3D();
    targetObj.position.set(targetPos[0], targetPos[1], targetPos[2]);
    parent.add(spot);
    parent.add(targetObj);
    spot.target = targetObj;
    lights.push(spot);
    lightEntries.push({
      light: spot,
      baseIntensity: spotOpts.intensity ?? 55,
      kind: 'searchlight',
    });
  }

  return { holder, head, beam, lensMesh, spot };
}

/**
 * Closed-form 2-link elbow-up inverse kinematics solver in arm-local (u, v) vertical plane.
 */
function solve2LinkIK(u, v, L1, L2) {
  let dist = Math.hypot(u, v);
  const minR = Math.abs(L1 - L2) + 0.18;
  const maxR = L1 + L2 - 0.1;
  if (dist > maxR) {
    const s = maxR / dist;
    u *= s;
    v *= s;
    dist = maxR;
  } else if (dist < minR && dist > 1e-5) {
    const s = minR / dist;
    u *= s;
    v *= s;
    dist = minR;
  }
  const baseAngle = Math.atan2(v, u);
  const cosAlpha = clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1);
  const alpha = Math.acos(cosAlpha);
  const cosBeta = clamp((L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2), -1, 1);
  const beta = Math.acos(cosBeta);

  const pitch1 = baseAngle + alpha; // Elbow-up
  const pitch2 = -(Math.PI - beta); // Relative downward bend at elbow
  return { pitch1, pitch2 };
}

/**
 * Main exported builder for Pad B Heavy Construction Platform.
 */
export function buildConstructionPlatform({ scene, materials, sprites }) {
  const group = new THREE.Group();
  group.name = 'ConstructionPlatformPadB';
  if (scene) scene.add(group);

  const lights = [];
  const lightEntries = [];
  const beamMaterials = [];
  const animatedBeacons = [];
  const alertStrobes = [];
  const causticMaterials = [];

  const cfg = PADS.construction;
  const deckY = cfg.y + 0.14; // 0.54m steel deck top (14cm proud of Y=0.40 rock terrace -> zero Z-fighting!)
  const pit = cfg.pit; // { x: 17.5, z: 6.2, rx: 4.5, rz: 3.9, floorY: -1.8 }
  const craneCfg = cfg.crane;
  const drillCfg = cfg.drill;
  const dropCfg = cfg.junctionDrop;

  // Custom local materials (stencils & specialized industrial accents)
  const craneSignTex = createStencilDecalTexture(
    'CRANE-01 // 80T',
    'ABYSSAL HEAVY LIFT // 384 BAR',
    '#dce4ea',
    '#141f27',
    '#e8611a',
  );
  const craneSignMat = new THREE.MeshStandardMaterial({
    map: craneSignTex,
    roughness: 0.42,
    metalness: 0.22,
  });

  const workshopSignTex = createStencilDecalTexture(
    'WORKSHOP-02',
    'SUBSEA FAB // WELD SUPPORT',
    '#dce4ea',
    '#18242c',
    '#e8611a',
  );
  const workshopSignMat = new THREE.MeshStandardMaterial({
    map: workshopSignTex,
    roughness: 0.44,
    metalness: 0.25,
  });

  const hpuSignTex = createStencilDecalTexture(
    'HYDRAULIC-PWR',
    '380 BAR HPU // MANIFOLD B',
    '#202d36',
    '#dce4ea',
    '#e8611a',
  );
  const hpuSignMat = new THREE.MeshStandardMaterial({
    map: hpuSignTex,
    roughness: 0.42,
    metalness: 0.35,
  });

  const junctionSignTex = createStencilDecalTexture(
    'JUNC-04 // 12T',
    'PRESSURE NODE // DROP ZONE',
    '#dce4ea',
    '#17222b',
    '#e8611a',
  );
  const junctionSignMat = new THREE.MeshStandardMaterial({
    map: junctionSignTex,
    roughness: 0.38,
    metalness: 0.25,
  });

  const copperNozzleMat = new THREE.MeshStandardMaterial({
    color: 0xc97b4b,
    roughness: 0.28,
    metalness: 0.88,
  });

  const beaconAmberMat = materials.emissiveOrangeBeacon.clone();
  const beaconAlertMat = new THREE.MeshStandardMaterial({
    color: 0xff9f5a,
    emissive: new THREE.Color(0xff5a14),
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const geothermalVeinMat = materials.ventMineralGlow.clone();

  // =========================================================================
  // 1. MODULAR HEAVY STEEL CONSTRUCTION DECK & EXCAVATION PIT CAISSON
  // =========================================================================
  const deckGroup = new THREE.Group();
  deckGroup.name = 'ConstructionDeckAndPit';
  group.add(deckGroup);

  const deckMinX = 7.6;
  const deckMaxX = 26.4;
  const deckMinZ = -9.8;
  const deckMaxZ = 13.8;
  const deckThickness = 0.24;

  // 1a. Perforated Steel Deck Plate with clean 16-sided Elliptical Excavation Pit Cutout
  const deckShape = new THREE.Shape();
  // 2D Shape (sx = worldX, sy = -worldZ) -> rotateX(-PI/2) maps to (worldX, extrudeZ, worldZ)
  deckShape.moveTo(deckMinX, -deckMaxZ);
  deckShape.lineTo(deckMaxX, -deckMaxZ);
  deckShape.lineTo(deckMaxX, -deckMinZ);
  deckShape.lineTo(deckMinX, -deckMinZ);
  deckShape.closePath();

  const pitSegs = 16;
  const pitHole = new THREE.Path();
  for (let i = 0; i <= pitSegs; i++) {
    const a = (i / pitSegs) * Math.PI * 2; // Clockwise hole in (worldX, -worldZ) 2D shape space
    const hx = pit.x + Math.cos(a) * (pit.rx - 0.08);
    const hy = -(pit.z + Math.sin(a) * (pit.rz - 0.08));
    if (i === 0) pitHole.moveTo(hx, hy);
    else pitHole.lineTo(hx, hy);
  }
  deckShape.holes.push(pitHole);

  const deckGeo = new THREE.ExtrudeGeometry(deckShape, {
    depth: deckThickness,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  deckGeo.rotateX(-Math.PI * 0.5);
  // Scale UVs cleanly so perforated steel grating plates read at authentic ~1.1m industrial scale
  const uvAttr = deckGeo.attributes.uv;
  for (let i = 0; i < uvAttr.count; i++) {
    uvAttr.setXY(i, uvAttr.getX(i) * 0.22, uvAttr.getY(i) * 0.22);
  }
  uvAttr.needsUpdate = true;

  // Offset by (deckThickness + bevelThickness) so top grating face sits flush at exact deckY!
  addMesh(deckGroup, deckGeo, materials.grating, {
    pos: [0, deckY - deckThickness - 0.03, 0],
    castShadow: true,
    receiveShadow: true,
    name: 'PerforatedSteelDeck',
  });

  // Heavy perimeter titanium edge curb beams & hazard stripes framing Pad B
  const frameY = deckY - 0.14;
  const edgeSpecs = [
    { len: deckMaxX - deckMinX + 0.3, pos: [(deckMinX + deckMaxX) * 0.5, frameY, deckMinZ - 0.08], rotY: 0 },
    { len: deckMaxX - deckMinX + 0.3, pos: [(deckMinX + deckMaxX) * 0.5, frameY, deckMaxZ + 0.08], rotY: 0 },
    { len: deckMaxZ - deckMinZ + 0.3, pos: [deckMinX - 0.08, frameY, (deckMinZ + deckMaxZ) * 0.5], rotY: Math.PI * 0.5 },
    { len: deckMaxZ - deckMinZ + 0.3, pos: [deckMaxX + 0.08, frameY, (deckMinZ + deckMaxZ) * 0.5], rotY: Math.PI * 0.5 },
  ];
  for (const e of edgeSpecs) {
    const beam = createIBeamGroup(e.len, 0.36, 0.36, materials.titaniumDark, materials.titaniumFrame, {
      castShadow: true,
      receiveShadow: true,
    });
    beam.position.set(e.pos[0], e.pos[1], e.pos[2]);
    beam.rotation.y = e.rotY;
    deckGroup.add(beam);

    // Hazard chevron skirt band along exterior rim
    addMesh(deckGroup, new THREE.BoxGeometry(e.len - 0.4, 0.13, 0.38), materials.hazard, {
      pos: [e.pos[0], deckY - 0.06, e.pos[2]],
      rot: [0, e.rotY, 0],
      receiveShadow: true,
    });
  }

  // Modular panel divider ribs on deck (avoiding pit area)
  for (const gx of [10.2, 13.0, 17.5, 22.0, 24.4]) {
    if (gx === 17.5) {
      // Split north and south of pit
      addMesh(deckGroup, new THREE.BoxGeometry(0.16, 0.04, 11.4), materials.titaniumDark, {
        pos: [gx, deckY + 0.015, -3.9],
        receiveShadow: true,
      });
      addMesh(deckGroup, new THREE.BoxGeometry(0.16, 0.04, 3.2), materials.titaniumDark, {
        pos: [gx, deckY + 0.015, 12.0],
        receiveShadow: true,
      });
    } else if (gx === 13.0 || gx === 22.0) {
      addMesh(deckGroup, new THREE.BoxGeometry(0.14, 0.04, 12.0), materials.titaniumDark, {
        pos: [gx, deckY + 0.015, -3.8],
        receiveShadow: true,
      });
    }
  }
  for (const gz of [-6.0, -2.0, 1.8, 10.6]) {
    addMesh(deckGroup, new THREE.BoxGeometry(deckMaxX - deckMinX - 0.4, 0.04, 0.14), materials.titaniumDark, {
      pos: [(deckMinX + deckMaxX) * 0.5, deckY + 0.015, gz],
      receiveShadow: true,
    });
  }

  // 1b. Under-Deck Steel H-Beam Girder Grid (strictly outside pit!)
  const girderY = deckY - 0.42;
  for (const gz of [-9.0, -5.2, -1.6, 1.8, 10.8, 13.2]) {
    const gBeam = createIBeamGroup(deckMaxX - deckMinX - 0.4, 0.3, 0.36, materials.titaniumDark, materials.titaniumFrame, {
      castShadow: false,
      receiveShadow: true,
    });
    gBeam.position.set((deckMinX + deckMaxX) * 0.5, girderY, gz);
    deckGroup.add(gBeam);
  }
  // Longitudinal girders along crane rails & outer flanks (completely outside pit X ∈ [13.0, 22.0])
  for (const gx of [8.2, 10.2, 12.2, 22.8, 24.4, 25.8]) {
    const gBeam = createIBeamGroup(deckMaxZ - deckMinZ - 0.4, 0.32, 0.38, materials.titaniumDark, materials.titaniumFrame, {
      castShadow: false,
      receiveShadow: true,
    });
    gBeam.position.set(gx, girderY, (deckMinZ + deckMaxZ) * 0.5);
    gBeam.rotation.y = Math.PI * 0.5;
    deckGroup.add(gBeam);
  }

  // 1c. 22 Heavy Cylindrical Steel Foundation Pilings driven solidly below rock plateau (Y = -2.2+ to 0.4)
  const pilingCoords = [
    // Perimeter & rail load-bearing pilings
    [8.2, -9.0], [10.2, -9.0], [15.5, -9.0], [20.5, -9.0], [24.4, -9.0], [25.8, -9.0],
    [8.2, -3.5], [10.2, -3.5], [17.0, -3.5], [24.4, -3.5], [25.8, -3.5],
    [8.2, 2.0], [10.2, 2.0], [24.4, 2.0], [25.8, 2.0],
    [8.2, 8.0], [10.2, 8.0], [24.4, 8.0], [25.8, 8.0],
    [8.2, 13.2], [10.2, 13.2], [15.8, 13.2], [20.5, 13.2], [24.4, 13.2], [25.8, 13.2],
    // Dedicated heavy reinforced pilings directly under Robotic Arm 1 & Arm 2 pedestals
    [cfg.arm1.x, cfg.arm1.z],
    [cfg.arm2.x, cfg.arm2.z],
  ];

  const pilingCollarGeo = new THREE.CylinderGeometry(0.46, 0.5, 0.24, 12);
  const pilingFootGeo = new THREE.CylinderGeometry(0.54, 0.72, 0.48, 12);
  for (const [px, pz] of pilingCoords) {
    const groundY = getTerrainHeight(px, pz);
    const bottomY = Math.min(groundY - 1.35, -2.35);
    const topY = deckY - 0.16;
    const len = topY - bottomY;

    addMesh(deckGroup, new THREE.CylinderGeometry(0.32, 0.35, len, 12), materials.titaniumDark, {
      pos: [px, bottomY + len * 0.5, pz],
      castShadow: true,
      receiveShadow: true,
    });
    // Top bolted gusset collar under deck girders
    addMesh(deckGroup, pilingCollarGeo, materials.titaniumFrame, {
      pos: [px, deckY - 0.34, pz],
      receiveShadow: true,
    });
    // Concrete/titanium seabed footing anchored at rock interface
    addMesh(deckGroup, pilingFootGeo, materials.plinthSlate, {
      pos: [px, groundY - 0.05, pz],
      receiveShadow: true,
    });
  }

  // Diagonal sway bracing along visible South and East perimeter pilings
  const bracePairs = [
    [[8.2, 13.2], [10.2, 13.2]],
    [[10.2, 13.2], [15.8, 13.2]],
    [[20.5, 13.2], [24.4, 13.2]],
    [[25.8, 8.0], [25.8, 13.2]],
    [[25.8, 2.0], [25.8, 8.0]],
    [[25.8, -3.5], [25.8, 2.0]],
  ];
  for (const [a, b] of bracePairs) {
    const ya = Math.min(getTerrainHeight(a[0], a[1]), -0.4);
    const yb = Math.min(getTerrainHeight(b[0], b[1]), -0.4);
    addStrut(deckGroup, [a[0], deckY - 0.35, a[1]], [b[0], yb - 0.35, b[1]], 0.075, materials.titaniumFrame);
    addStrut(deckGroup, [b[0], deckY - 0.35, b[1]], [a[0], ya - 0.35, a[1]], 0.075, materials.titaniumFrame);
  }

  // West Equipment Access Ramp bridging Pad B steel deck (Y=0.54) cleanly onto West basalt slope (Y=0.71) toward Main Base
  const rampGroup = new THREE.Group();
  rampGroup.position.set(deckMinX - 0.88, deckY + 0.04, -0.5);
  addMesh(rampGroup, new THREE.BoxGeometry(1.9, 0.16, 3.2), materials.grating, {
    rot: [0, 0, -0.11],
    castShadow: true,
    receiveShadow: true,
  });
  addMesh(rampGroup, new THREE.BoxGeometry(1.9, 0.12, 0.14), materials.hazard, {
    pos: [0, 0.06, 1.56],
    rot: [0, 0, -0.11],
  });
  addMesh(rampGroup, new THREE.BoxGeometry(1.9, 0.12, 0.14), materials.hazard, {
    pos: [0, 0.06, -1.56],
    rot: [0, 0, -0.11],
  });
  deckGroup.add(rampGroup);

  // Perimeter Double-Bar Handrails + Safety-Orange Kickplates
  addHandrailRun(deckGroup, deckMinX + 0.12, deckMinZ + 0.12, deckMaxX - 0.12, deckMinZ + 0.12, deckY, materials.titaniumFrame, materials.industrialOrangeSolid);
  addHandrailRun(deckGroup, deckMaxX - 0.12, deckMinZ + 0.12, deckMaxX - 0.12, deckMaxZ - 0.12, deckY, materials.titaniumFrame, materials.industrialOrangeSolid);
  addHandrailRun(deckGroup, deckMinX + 0.12, deckMaxZ - 0.12, deckMaxX - 0.12, deckMaxZ - 0.12, deckY, materials.titaniumFrame, materials.industrialOrangeSolid);
  // West rail split for ramp entrance at Z ∈ [-2.1, 1.1]
  addHandrailRun(deckGroup, deckMinX + 0.12, deckMinZ + 0.12, deckMinX + 0.12, -2.15, deckY, materials.titaniumFrame, materials.industrialOrangeSolid);
  addHandrailRun(deckGroup, deckMinX + 0.12, 1.15, deckMinX + 0.12, deckMaxZ - 0.12, deckY, materials.titaniumFrame, materials.industrialOrangeSolid);

  // 1d. Excavation Pit Retaining Caisson Ring (16-segment dark-titanium cofferdam beams + battered retaining wall)
  const caissonGroup = new THREE.Group();
  caissonGroup.name = 'ExcavationPitCaisson';
  deckGroup.add(caissonGroup);

  const caissonPts = [];
  for (let i = 0; i < pitSegs; i++) {
    const a = (i / pitSegs) * Math.PI * 2;
    caissonPts.push([
      pit.x + Math.cos(a) * pit.rx,
      pit.z + Math.sin(a) * pit.rz,
      a,
    ]);
  }

  for (let i = 0; i < pitSegs; i++) {
    const pA = caissonPts[i];
    const pB = caissonPts[(i + 1) % pitSegs];
    const mx = (pA[0] + pB[0]) * 0.5;
    const mz = (pA[1] + pB[1]) * 0.5;
    const segLen = Math.hypot(pB[0] - pA[0], pB[1] - pA[1]) + 0.14;
    const segYaw = Math.atan2(-(pB[1] - pA[1]), pB[0] - pA[0]);

    // Upper heavy dark-titanium retaining beam lining the pit rim
    addMesh(caissonGroup, new THREE.BoxGeometry(segLen, 0.86, 0.44), materials.titaniumDark, {
      pos: [mx, deckY - 0.34, mz],
      rot: [0, segYaw, 0],
      castShadow: true,
      receiveShadow: true,
    });
    // Top hazard-striped safety curb coping
    addMesh(caissonGroup, new THREE.BoxGeometry(segLen - 0.04, 0.12, 0.48), materials.hazard, {
      pos: [mx, deckY + 0.08, mz],
      rot: [0, segYaw, 0],
      receiveShadow: true,
    });

    // Lower battered sheet-pile retaining wall curving down toward basalt pit floor
    const midAngle = Math.atan2(mz - pit.z, mx - pit.x);
    const inX = mx - Math.cos(midAngle) * 0.34;
    const inZ = mz - Math.sin(midAngle) * 0.34;
    addMesh(caissonGroup, new THREE.BoxGeometry(segLen * 0.92, 1.55, 0.24), materials.plinthSlate, {
      pos: [inX, -0.82, inZ],
      rot: [0, segYaw, 0],
      receiveShadow: true,
    });

    // Corner bolted gusset post at each polygon vertex
    addMesh(caissonGroup, new THREE.CylinderGeometry(0.19, 0.22, 1.95, 8), materials.titaniumFrame, {
      pos: [pA[0], -0.42, pA[1]],
      castShadow: true,
      receiveShadow: true,
    });
    addMesh(caissonGroup, new THREE.BoxGeometry(0.32, 0.16, 0.32), materials.industrialOrangeSolid, {
      pos: [pA[0], deckY + 0.11, pA[1]],
    });

    // Pit safety handrail on select rim segments (leave openings for West ladder, Arm 1, Arm 2, and Drill Cantilever)
    const deg = ((pA[2] * 180) / Math.PI + 360) % 360;
    const isDrillOpening = deg >= 340 || deg <= 75;
    const isArm2Opening = deg >= 88 && deg <= 135;
    const isLadderOrArm1Opening = deg >= 160 && deg <= 228;
    if (!isDrillOpening && !isArm2Opening && !isLadderOrArm1Opening) {
      addHandrailRun(
        caissonGroup,
        pA[0] + Math.cos(pA[2]) * 0.22,
        pA[1] + Math.sin(pA[2]) * 0.22,
        pB[0] + Math.cos(pB[2]) * 0.22,
        pB[1] + Math.sin(pB[2]) * 0.22,
        deckY + 0.12,
        materials.titaniumFrame,
        materials.industrialOrangeSolid,
        { kickplate: false },
      );
    }
  }

  // 4 Angled Recessed Pit Floodlights around the caisson rim illuminating carved basalt walls
  const pitLightAngles = [0.72, 2.38, 3.88, 5.42];
  for (const ang of pitLightAngles) {
    const lx = pit.x + Math.cos(ang) * (pit.rx - 0.34);
    const lz = pit.z + Math.sin(ang) * (pit.rz - 0.34);
    const tx = pit.x - Math.cos(ang) * 1.1;
    const tz = pit.z - Math.sin(ang) * 0.9;
    addFloodlightUnit(caissonGroup, {
      pos: [lx, deckY - 0.26, lz],
      targetPos: [tx, pit.floorY + 0.1, tz],
      materials,
      beamMaterials,
      lights,
      lightEntries,
      scale: 0.72,
      beamOpts: {
        topRadius: 0.12,
        bottomRadius: 1.85,
        length: 5.8,
        color: PALETTE.searchlightBeam,
        opacity: 0.16,
        power: 2.0,
      },
    });
  }

  // Dedicated Pit Excavation Work Fill Light (illuminates basalt pit floor, collector & lower drill string)
  const pitFillLight = new THREE.PointLight(0xb2ecff, 18, 17, 1.55);
  pitFillLight.position.set(16.8, -0.35, 5.7);
  caissonGroup.add(pitFillLight);
  lights.push(pitFillLight);
  lightEntries.push({ light: pitFillLight, baseIntensity: 18, kind: 'pit' });

  // Vertical Caged Access Ladder descending cleanly off cantilevered West pit landing straight to flat pit floor (Y = -1.8)
  const ladderX = 14.32;
  const ladderZ = 6.75;
  // Short cantilevered steel top grating walkway spanning West pit slope from caisson rim (13.0) out to ladder (14.32)
  addMesh(caissonGroup, new THREE.BoxGeometry(1.42, 0.12, 1.16), materials.grating, {
    pos: [13.66, deckY - 0.04, ladderZ],
    castShadow: true,
    receiveShadow: true,
  });
  addStrut(caissonGroup, [13.08, deckY - 0.92, ladderZ - 0.45], [14.28, deckY - 0.08, ladderZ - 0.45], 0.065, materials.titaniumFrame);
  addStrut(caissonGroup, [13.08, deckY - 0.92, ladderZ + 0.45], [14.28, deckY - 0.08, ladderZ + 0.45], 0.065, materials.titaniumFrame);
  addHandrailRun(caissonGroup, 13.05, ladderZ - 0.54, 14.32, ladderZ - 0.54, deckY + 0.02, materials.titaniumFrame, materials.industrialOrangeSolid, { kickplate: false });
  addHandrailRun(caissonGroup, 13.05, ladderZ + 0.54, 14.32, ladderZ + 0.54, deckY + 0.02, materials.titaniumFrame, materials.industrialOrangeSolid, { kickplate: false });

  addCagedLadder(
    caissonGroup,
    ladderX,
    ladderZ,
    pit.floorY,
    deckY + 0.02,
    Math.PI * 0.5, // Facing +X into open pit
    materials.titaniumFrame,
    materials.industrialOrangeSolid,
    { caged: true, grabTop: true },
  );
  // Steel grated landing pad resting cleanly on flat pit floor (getTerrainHeight(14.7, 6.75) === -1.80)
  addMesh(caissonGroup, new THREE.BoxGeometry(1.1, 0.14, 1.2), materials.grating, {
    pos: [ladderX + 0.45, pit.floorY + 0.06, ladderZ],
    receiveShadow: true,
  });

  // Exposed Geothermal Mineral-Core Seams & Carved Basalt Outcrops on Pit Floor
  const seamRand = seededRand(808);
  const seamPaths = [
    [[14.2, -1.78, 6.9], [15.8, -1.76, 6.4], [17.4, -1.78, 7.1], [18.5, -1.75, 6.6]],
    [[16.4, -1.77, 4.1], [17.8, -1.76, 4.9], [19.4, -1.75, 5.3]],
    [[15.9, -1.78, 7.8], [17.1, -1.77, 8.5], [18.3, -1.76, 8.9]],
  ];
  for (const pts of seamPaths) {
    const curvePts = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(curvePts);
    addMesh(caissonGroup, new THREE.TubeGeometry(curve, 18, 0.11, 6, false), geothermalVeinMat, {
      receiveShadow: true,
    });
    // Flanking dark basalt fissure lips
    for (let k = 0; k < 5; k++) {
      const pt = curve.getPoint(k / 4);
      addMesh(
        caissonGroup,
        new THREE.DodecahedronGeometry(0.24 + seamRand() * 0.22, 0),
        materials.plinthSlate,
        {
          pos: [pt.x + (seamRand() - 0.5) * 0.45, pt.y + 0.04, pt.z + (seamRand() - 0.5) * 0.45],
          scale: [1.3, 0.55, 1.1],
          rot: [seamRand(), seamRand() * 3, seamRand()],
          receiveShadow: true,
        },
      );
    }
  }

  // Animated Underwater Caustic Scatter Pool hovering over Pit Floor
  const pitCausticMat = createCausticPoolMaterial({ color: 0x62d6f4, opacity: 0.21 });
  causticMaterials.push(pitCausticMat);
  beamMaterials.push(pitCausticMat);
  const pitCausticPlane = new THREE.Mesh(new THREE.CircleGeometry(3.75, 32), pitCausticMat);
  pitCausticPlane.rotation.x = -Math.PI * 0.5;
  pitCausticPlane.position.set(pit.x, pit.floorY + 0.09, pit.z);
  pitCausticPlane.renderOrder = 4;
  caissonGroup.add(pitCausticPlane);

  // Anchored Flanged Junction Collector Collar at (15.2, -1.8, 4.4)
  const collarGroup = new THREE.Group();
  collarGroup.position.set(dropCfg.x, dropCfg.floorY, dropCfg.z);
  collarGroup.name = 'JunctionCollectorCollar';
  caissonGroup.add(collarGroup);

  // Concrete & dark-titanium octagonal anchor foundation sunk into pit floor
  addMesh(collarGroup, new THREE.CylinderGeometry(1.58, 1.82, 0.85, 8), materials.plinthSlate, {
    pos: [0, -0.18, 0],
    castShadow: true,
    receiveShadow: true,
  });
  // Main machined titanium receiver sleeve
  addMesh(collarGroup, new THREE.CylinderGeometry(1.16, 1.24, 0.62, 24), materials.titaniumDark, {
    pos: [0, 0.34, 0],
    castShadow: true,
    receiveShadow: true,
  });
  // Inner recessed dark docking bore
  addMesh(collarGroup, new THREE.CylinderGeometry(0.92, 0.92, 0.16, 24), materials.plinthSlate, {
    pos: [0, 0.62, 0],
  });
  // Glowing cyan docking alignment ring inside socket
  addMesh(collarGroup, new THREE.TorusGeometry(0.96, 0.036, 8, 32), materials.emissiveCyanHolo, {
    pos: [0, 0.64, 0],
    rot: [Math.PI * 0.5, 0, 0],
  });
  addBoltedFlange(collarGroup, 0.62, 1.32, 0.11, 16, materials.titaniumFrame, materials.chromeHydraulic);

  // 4 Self-Aligning Orange Guide Cones / Funnel Fins around receiver collar
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const gx = Math.cos(a) * 1.28;
    const gz = Math.sin(a) * 1.28;
    const fin = new THREE.Group();
    fin.position.set(gx, 0.62, gz);
    fin.rotation.y = -a;
    addMesh(fin, new THREE.BoxGeometry(0.14, 0.72, 0.26), materials.industrialOrangeSolid, {
      pos: [0.06, 0.28, 0],
      rot: [0, 0, -0.26],
      castShadow: true,
    });
    const led = addMesh(fin, new THREE.SphereGeometry(0.065, 10, 10), materials.emissiveGreenStatus, {
      pos: [0.14, 0.65, 0],
    });
    animatedBeacons.push({ mesh: led, phase: i * 1.57, speed: 3.4 });
    collarGroup.add(fin);
  }

  // Subsea export conduit pipes exiting collector collar into north pit retaining wall
  for (const offset of [-0.45, 0.45]) {
    const pipeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(offset, 0.35, -1.1),
      new THREE.Vector3(offset * 1.1, 0.22, -2.05),
      new THREE.Vector3(offset * 1.2, 0.62, -2.85),
    ]);
    addMesh(collarGroup, new THREE.TubeGeometry(pipeCurve, 14, 0.13, 10, false), materials.titaniumFrame, {
      castShadow: true,
    });
  }

  // Subsea Drill Casing Head / Borehole Mud Mat directly beneath Drill Derrick at (19.3, -1.8, 7.4)
  const wellheadGroup = new THREE.Group();
  wellheadGroup.position.set(drillCfg.x, pit.floorY, drillCfg.z);
  caissonGroup.add(wellheadGroup);
  addMesh(wellheadGroup, new THREE.CylinderGeometry(1.18, 1.38, 0.75, 16), materials.plinthSlate, {
    pos: [0, -0.12, 0],
    receiveShadow: true,
  });
  addMesh(wellheadGroup, new THREE.CylinderGeometry(0.58, 0.68, 0.56, 16), materials.titaniumDark, {
    pos: [0, 0.34, 0],
    castShadow: true,
    receiveShadow: true,
  });
  addBoltedFlange(wellheadGroup, 0.56, 0.72, 0.1, 12, materials.industrialOrangeSolid, materials.chromeHydraulic);

  // =========================================================================
  // 2. MONUMENTAL RAIL-MOUNTED OVERHEAD GANTRY CRANE (CRANE-01 // 80T)
  // =========================================================================
  const craneRoot = new THREE.Group();
  craneRoot.name = 'OverheadGantryCrane';
  group.add(craneRoot);

  const railLeftX = craneCfg.railLeftX; // 10.2
  const railRightX = craneCfg.railRightX; // 24.4
  const railMinZ = craneCfg.railMinZ; // -8.6
  const railMaxZ = craneCfg.railMaxZ; // 12.6
  const railLen = railMaxZ - railMinZ; // 21.2
  const railMidZ = (railMinZ + railMaxZ) * 0.5; // 2.0
  const railTopY = deckY + 0.44; // 0.84

  // 2a. Twin Bolted I-Beam Crane Rails with End-Stop Buffers & Orange Hazard Stripes
  for (const rx of [railLeftX, railRightX]) {
    // Sleeper plinth base
    addMesh(craneRoot, new THREE.BoxGeometry(0.56, 0.16, railLen + 0.6), materials.plinthSlate, {
      pos: [rx, deckY + 0.08, railMidZ],
      receiveShadow: true,
    });
    // Bolted steel I-beam rail
    const railBeam = createIBeamGroup(railLen, 0.34, 0.24, materials.titaniumDark, materials.titaniumFrame, {
      castShadow: true,
      receiveShadow: true,
    });
    railBeam.position.set(rx, deckY + 0.27, railMidZ);
    railBeam.rotation.y = Math.PI * 0.5;
    craneRoot.add(railBeam);
    // Polished steel running head bar
    addMesh(craneRoot, new THREE.BoxGeometry(0.11, 0.06, railLen), materials.chromeHydraulic, {
      pos: [rx, railTopY - 0.03, railMidZ],
    });
    // Bolted rail tie-plates every 1.4m (instanced)
    const tieMats = [];
    for (let tz = railMinZ + 0.4; tz <= railMaxZ - 0.4; tz += 1.4) {
      tieMats.push(new THREE.Matrix4().makeTranslation(rx, deckY + 0.17, tz));
    }
    addInstanced(craneRoot, new THREE.BoxGeometry(0.62, 0.04, 0.18), materials.titaniumFrame, tieMats);
    // End-stop hydraulic buffers at both ends of each rail
    for (const endZ of [railMinZ - 0.15, railMaxZ + 0.15]) {
      const inwardSign = endZ < railMidZ ? 1 : -1;
      const stopGroup = new THREE.Group();
      stopGroup.position.set(rx, deckY + 0.16, endZ);
      addMesh(stopGroup, new THREE.BoxGeometry(0.52, 0.68, 0.48), materials.hazard, {
        pos: [0, 0.34, 0],
        castShadow: true,
      });
      addMesh(stopGroup, new THREE.CylinderGeometry(0.11, 0.11, 0.32, 10), materials.chromeHydraulic, {
        pos: [0, 0.46, inwardSign * 0.34],
        rot: [Math.PI * 0.5, 0, 0],
      });
      addMesh(stopGroup, new THREE.BoxGeometry(0.32, 0.28, 0.1), materials.industrialOrangeSolid, {
        pos: [0, 0.46, inwardSign * 0.5],
      });
      craneRoot.add(stopGroup);
    }
  }

  // Festoon cable rail parallel to West crane rail
  addMesh(craneRoot, new THREE.BoxGeometry(0.12, 0.18, railLen - 1.0), materials.titaniumDark, {
    pos: [railLeftX - 0.58, deckY + 0.12, railMidZ],
  });

  // 2b. Animated Gantry Bridge Group (travels smoothly along Z rails)
  const gantryBridge = new THREE.Group();
  gantryBridge.name = 'GantryBridge';
  gantryBridge.position.set(0, 0, dropCfg.z);
  craneRoot.add(gantryBridge);

  const girderBottomY = 13.7;
  const girderTopY = craneCfg.topY; // 14.8
  const girderH = girderTopY - girderBottomY; // 1.1
  const girderHalfSpanZ = 0.94;
  const bridgeMinX = railLeftX - 1.25; // 8.95
  const bridgeMaxX = railRightX + 1.25; // 25.65
  const bridgeSpanX = bridgeMaxX - bridgeMinX; // 16.7
  const bridgeCenterX = (bridgeMinX + bridgeMaxX) * 0.5; // 17.3

  // Build Left & Right Wheeled Bogie Trucks + Double A-Frame Legs
  for (const sideIdx of [0, 1]) {
    const legX = sideIdx === 0 ? railLeftX : railRightX;
    const bogieGroup = new THREE.Group();
    bogieGroup.position.set(legX, 0, 0);
    gantryBridge.add(bogieGroup);

    // Main horizontal bogie sill beam
    addMesh(bogieGroup, new THREE.BoxGeometry(0.62, 0.54, 5.4), materials.titaniumDark, {
      pos: [0, railTopY + 0.48, 0],
      castShadow: true,
      receiveShadow: true,
    });
    addMesh(bogieGroup, new THREE.BoxGeometry(0.66, 0.16, 5.44), materials.hazard, {
      pos: [0, railTopY + 0.28, 0],
    });

    // 4 double-flanged steel rail wheels per sill (2 front bogie, 2 rear bogie)
    const wheelGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.24, 16);
    wheelGeo.rotateZ(Math.PI * 0.5);
    const flangeGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.04, 16);
    flangeGeo.rotateZ(Math.PI * 0.5);
    for (const wz of [-2.25, -1.45, 1.45, 2.25]) {
      addMesh(bogieGroup, wheelGeo, materials.chromeHydraulic, {
        pos: [0, railTopY + 0.26, wz],
        castShadow: true,
      });
      addMesh(bogieGroup, flangeGeo, materials.titaniumFrame, { pos: [-0.12, railTopY + 0.26, wz] });
      addMesh(bogieGroup, flangeGeo, materials.titaniumFrame, { pos: [0.12, railTopY + 0.26, wz] });
    }

    // End bumpers + amber rail-travel warning strobes at both ends of sill
    for (const endSign of [-1, 1]) {
      addMesh(bogieGroup, new THREE.BoxGeometry(0.46, 0.32, 0.22), materials.industrialOrangeSolid, {
        pos: [0, railTopY + 0.46, endSign * 2.78],
      });
      const strobe = addMesh(bogieGroup, new THREE.CylinderGeometry(0.085, 0.095, 0.18, 10), beaconAlertMat, {
        pos: [0, railTopY + 0.84, endSign * 2.55],
      });
      animatedBeacons.push({ mesh: strobe, phase: sideIdx * 1.5 + endSign * 0.8, speed: 4.5 });
      alertStrobes.push(strobe);
    }

    // Double A-Frame Main Orange Columns rising from sill (Y=1.55) to twin box girders (Y=13.75)
    const baseZ = 2.05;
    const topZ = girderHalfSpanZ;
    const legBotY = railTopY + 0.72; // 1.56
    const legTopY = girderBottomY + 0.1; // 13.8

    for (const zSign of [-1, 1]) {
      addStrut(
        bogieGroup,
        [0, legBotY, zSign * baseZ],
        [0, legTopY, zSign * topZ],
        0.46,
        materials.industrialOrange,
        { square: true, castShadow: true, receiveShadow: true },
      );
      // Dark titanium bolted splice collars along main A-frame leg
      for (const frac of [0.22, 0.48, 0.74]) {
        const sy = legBotY + (legTopY - legBotY) * frac;
        const sz = zSign * (baseZ + (topZ - baseZ) * frac);
        addMesh(bogieGroup, new THREE.BoxGeometry(0.56, 0.28, 0.56), materials.titaniumDark, {
          pos: [0, sy, sz],
          castShadow: true,
        });
      }
      // Heavy triangular foot gusset where A-frame meets sill
      addMesh(bogieGroup, new THREE.BoxGeometry(0.56, 0.75, 0.72), materials.titaniumDark, {
        pos: [0, legBotY + 0.28, zSign * baseZ],
        castShadow: true,
      });
    }

    // Horizontal tie-beams & diagonal X-bracing trusses between the A-frame legs
    const tierFracs = [0.04, 0.28, 0.54, 0.78, 0.96];
    for (let t = 0; t < tierFracs.length; t++) {
      const f = tierFracs[t];
      const ty = legBotY + (legTopY - legBotY) * f;
      const tz = baseZ + (topZ - baseZ) * f;
      addStrut(bogieGroup, [0, ty, -tz], [0, ty, tz], 0.16, materials.titaniumFrame, { square: true, castShadow: true });

      if (t < tierFracs.length - 1) {
        const fNext = tierFracs[t + 1];
        const ny = legBotY + (legTopY - legBotY) * fNext;
        const nz = baseZ + (topZ - baseZ) * fNext;
        addStrut(bogieGroup, [0, ty, -tz], [0, ny, nz], 0.085, materials.titaniumDark);
        addStrut(bogieGroup, [0, ty, tz], [0, ny, -nz], 0.085, materials.titaniumDark);
      }
    }

    // Top saddle gusset beam cradling the twin overhead girders
    addMesh(bogieGroup, new THREE.BoxGeometry(0.76, 0.62, girderHalfSpanZ * 2 + 0.9), materials.titaniumDark, {
      pos: [0, girderBottomY - 0.12, 0],
      castShadow: true,
    });
  }

  // Caged Access Ladder up the outer West face of Left A-Frame Leg (X = railLeftX - 0.36)
  addCagedLadder(
    gantryBridge,
    railLeftX - 0.38,
    0,
    railTopY + 0.75,
    girderTopY + 0.05,
    -Math.PI * 0.5, // Facing -X outward
    materials.titaniumFrame,
    materials.industrialOrangeSolid,
    { caged: true, grabTop: true },
  );

  // Cantilevered Operator Control Cab tucked under Left Top Girder (Y ≈ 11.4)
  const cabGroup = new THREE.Group();
  cabGroup.position.set(railLeftX + 1.48, 11.45, 0.42);
  cabGroup.name = 'CraneOperatorCab';
  gantryBridge.add(cabGroup);

  // Heavy cantilever brackets tying cab to left A-frame & girder underside
  addStrut(cabGroup, [-1.42, 0.9, -0.5], [0.2, 0.9, -0.5], 0.14, materials.titaniumDark, { square: true });
  addStrut(cabGroup, [-1.42, 0.9, 0.5], [0.2, 0.9, 0.5], 0.14, materials.titaniumDark, { square: true });
  addStrut(cabGroup, [-1.42, -0.7, -0.45], [-0.45, 0.85, -0.45], 0.11, materials.titaniumFrame);
  addStrut(cabGroup, [-1.42, -0.7, 0.45], [-0.45, 0.85, 0.45], 0.11, materials.titaniumFrame);

  // Cab structural shell (clean marine white + orange roof cap + dark frame)
  addMesh(cabGroup, new THREE.BoxGeometry(2.05, 0.24, 1.85), materials.industrialOrange, {
    pos: [0, 0.96, 0],
    castShadow: true,
  });
  addMesh(cabGroup, new THREE.BoxGeometry(1.95, 0.22, 1.75), materials.titaniumDark, {
    pos: [0, -0.84, 0],
    castShadow: true,
  });
  // Back solid bulkhead wall (-X side)
  addMesh(cabGroup, new THREE.BoxGeometry(0.18, 1.62, 1.78), materials.hullWhite, {
    pos: [-0.92, 0.06, 0],
    castShadow: true,
  });
  // Corner structural mullions
  for (const [mx, mz] of [[0.92, 0.82], [0.92, -0.82], [-0.88, 0.82], [-0.88, -0.82]]) {
    addMesh(cabGroup, new THREE.BoxGeometry(0.12, 1.68, 0.12), materials.titaniumDark, {
      pos: [mx, 0.06, mz],
    });
  }
  // Angled observation glass panes (East + South + North panoramic view into pit)
  addMesh(cabGroup, new THREE.PlaneGeometry(1.66, 1.48), materials.pressureGlass, {
    pos: [0.95, 0.06, 0],
    rot: [0, Math.PI * 0.5, 0],
  });
  addMesh(cabGroup, new THREE.PlaneGeometry(1.72, 1.48), materials.pressureGlass, {
    pos: [0.02, 0.06, 0.86],
  });
  addMesh(cabGroup, new THREE.PlaneGeometry(1.72, 1.48), materials.pressureGlass, {
    pos: [0.02, 0.06, -0.86],
    rot: [0, Math.PI, 0],
  });

  // Glowing Warm-Amber Interior Control Room inside cab
  addMesh(cabGroup, new THREE.BoxGeometry(1.55, 0.08, 1.35), materials.emissiveWarmCabin, {
    pos: [-0.04, 0.78, 0],
  });
  addMesh(cabGroup, new THREE.BoxGeometry(0.24, 1.25, 1.42), materials.emissiveWarmDim, {
    pos: [-0.74, 0.08, 0],
  });
  // Curved operator console & telemetry display screen
  addMesh(cabGroup, new THREE.BoxGeometry(0.45, 0.55, 1.28), materials.titaniumDark, {
    pos: [0.56, -0.45, 0],
  });
  addMesh(cabGroup, new THREE.PlaneGeometry(1.16, 0.36), materials.consoleScreen, {
    pos: [0.46, -0.1, 0],
    rot: [0, -Math.PI * 0.5, 0.42],
  });
  // Operator chair silhouette
  addMesh(cabGroup, new THREE.BoxGeometry(0.44, 0.72, 0.46), materials.titaniumFrame, {
    pos: [-0.14, -0.34, 0],
  });

  // Twin Parallel Box-Girder Overhead Beams spanning X = 8.95 to 25.65 at Y = 13.7..14.8
  for (const zSign of [-1, 1]) {
    const gz = zSign * girderHalfSpanZ;
    addMesh(gantryBridge, new THREE.BoxGeometry(bridgeSpanX, girderH, 0.62), materials.industrialOrange, {
      pos: [bridgeCenterX, girderBottomY + girderH * 0.5, gz],
      castShadow: true,
      receiveShadow: true,
    });
    // Top & bottom dark titanium flange plates
    addMesh(gantryBridge, new THREE.BoxGeometry(bridgeSpanX + 0.12, 0.1, 0.72), materials.titaniumDark, {
      pos: [bridgeCenterX, girderTopY, gz],
      castShadow: true,
    });
    addMesh(gantryBridge, new THREE.BoxGeometry(bridgeSpanX + 0.12, 0.1, 0.72), materials.titaniumDark, {
      pos: [bridgeCenterX, girderBottomY, gz],
      castShadow: true,
    });
    // Bolted vertical stiffening ribs along outer box-girder web (instanced)
    const ribMats = [];
    for (let rx = bridgeMinX + 0.65; rx <= bridgeMaxX - 0.65; rx += 1.54) {
      ribMats.push(new THREE.Matrix4().makeTranslation(rx, girderBottomY + girderH * 0.5, gz));
    }
    addInstanced(gantryBridge, new THREE.BoxGeometry(0.11, girderH - 0.12, 0.7), materials.titaniumFrame, ribMats);
    // Inner trolley running rails
    addMesh(gantryBridge, new THREE.BoxGeometry(bridgeSpanX - 1.6, 0.12, 0.12), materials.chromeHydraulic, {
      pos: [bridgeCenterX, girderBottomY + 0.35, gz - zSign * 0.36],
    });
  }

  // End-cap tie box beams joining the twin girders at both X ends
  for (const endX of [bridgeMinX + 0.25, bridgeMaxX - 0.25]) {
    addMesh(gantryBridge, new THREE.BoxGeometry(0.55, girderH, girderHalfSpanZ * 2 + 0.65), materials.titaniumDark, {
      pos: [endX, girderBottomY + girderH * 0.5, 0],
      castShadow: true,
    });
  }

  // Stenciled "CRANE-01 // 80T" Signage Plates cleanly mounted proud (+0.44m) on South (+Z) and North (-Z) outer girder faces (zero rib clipping!)
  addMesh(gantryBridge, new THREE.BoxGeometry(4.74, 1.08, 0.08), materials.titaniumDark, {
    pos: [bridgeCenterX, girderBottomY + girderH * 0.5, girderHalfSpanZ + 0.4],
  });
  addMesh(gantryBridge, new THREE.PlaneGeometry(4.5, 0.92), craneSignMat, {
    pos: [bridgeCenterX, girderBottomY + girderH * 0.5, girderHalfSpanZ + 0.46],
  });
  addMesh(gantryBridge, new THREE.BoxGeometry(4.74, 1.08, 0.08), materials.titaniumDark, {
    pos: [bridgeCenterX, girderBottomY + girderH * 0.5, -(girderHalfSpanZ + 0.4)],
  });
  addMesh(gantryBridge, new THREE.PlaneGeometry(4.5, 0.92), craneSignMat, {
    pos: [bridgeCenterX, girderBottomY + girderH * 0.5, -(girderHalfSpanZ + 0.46)],
    rot: [0, Math.PI, 0],
  });

  // Crisp linear LED under-girder work strips illuminating the 80T crane bridge silhouette
  for (const zSign of [-1, 1]) {
    addMesh(gantryBridge, new THREE.BoxGeometry(bridgeSpanX - 3.6, 0.08, 0.12), materials.emissiveSearchlight, {
      pos: [bridgeCenterX, girderBottomY - 0.05, zSign * (girderHalfSpanZ - 0.06)],
    });
  }

  // Top Girder Grating Walkway & Full Perimeter Handrails along South girder crown
  addMesh(gantryBridge, new THREE.BoxGeometry(bridgeSpanX - 0.6, 0.08, 0.78), materials.grating, {
    pos: [bridgeCenterX, girderTopY + 0.08, girderHalfSpanZ + 0.32],
    receiveShadow: true,
  });
  addHandrailRun(
    gantryBridge,
    bridgeMinX + 0.4,
    girderHalfSpanZ + 0.68,
    bridgeMaxX - 0.4,
    girderHalfSpanZ + 0.68,
    girderTopY + 0.1,
    materials.titaniumFrame,
    materials.industrialOrangeSolid,
  );
  addHandrailRun(
    gantryBridge,
    bridgeMinX + 0.4,
    -(girderHalfSpanZ + 0.32),
    bridgeMaxX - 0.4,
    -(girderHalfSpanZ + 0.32),
    girderTopY + 0.1,
    materials.titaniumFrame,
    materials.industrialOrangeSolid,
    { kickplate: false },
  );

  // Roof Telemetry & Obstruction Strobe Mast above left girder
  addMesh(gantryBridge, new THREE.CylinderGeometry(0.06, 0.09, 2.2, 8), materials.titaniumFrame, {
    pos: [railLeftX, girderTopY + 1.15, girderHalfSpanZ],
  });
  const craneTopBeacon = addMesh(gantryBridge, new THREE.SphereGeometry(0.16, 12, 12), beaconAmberMat, {
    pos: [railLeftX, girderTopY + 2.32, girderHalfSpanZ],
  });
  animatedBeacons.push({ mesh: craneTopBeacon, phase: 0.4, speed: 2.8 });
  alertStrobes.push(craneTopBeacon);

  // 2 Downward-Aimed Gantry Floodlights with Real SpotLights + Soft Volumetric Beam Cones
  addFloodlightUnit(gantryBridge, {
    pos: [13.9, girderBottomY - 0.22, 0.0],
    targetPos: [15.2, -1.6, 0.2],
    materials,
    beamMaterials,
    lights,
    lightEntries,
    scale: 1.25,
    beamOpts: {
      topRadius: 0.28,
      bottomRadius: 4.5,
      length: 15.2,
      color: PALETTE.searchlightBeam,
      opacity: 0.19,
      power: 2.25,
    },
    spotOpts: {
      color: PALETTE.searchlightWhite,
      intensity: 64,
      distance: 34,
      angle: 0.62,
      penumbra: 0.56,
      decay: 1.45,
    },
  });
  addFloodlightUnit(gantryBridge, {
    pos: [20.5, girderBottomY - 0.22, 0.0],
    targetPos: [19.4, -1.5, 0.8],
    materials,
    beamMaterials,
    lights,
    lightEntries,
    scale: 1.25,
    beamOpts: {
      topRadius: 0.28,
      bottomRadius: 4.4,
      length: 15.2,
      color: PALETTE.searchlightBeam,
      opacity: 0.18,
      power: 2.25,
    },
    spotOpts: {
      color: PALETTE.searchlightWhite,
      intensity: 58,
      distance: 34,
      angle: 0.62,
      penumbra: 0.56,
      decay: 1.45,
    },
  });

  // 2c. Animated Trolley Carriage, Spinning Winch Drums, 4 Dynamic Steel Cables & Spreader + 12T Junction Cylinder
  const trolleyGroup = new THREE.Group();
  trolleyGroup.name = 'CraneTrolleyCarriage';
  trolleyGroup.position.set(dropCfg.x, girderBottomY + 0.55, 0);
  gantryBridge.add(trolleyGroup);

  // Trolley chassis frame riding between twin girders
  addMesh(trolleyGroup, new THREE.BoxGeometry(2.35, 0.34, 1.56), materials.titaniumDark, {
    pos: [0, 0, 0],
    castShadow: true,
  });
  addMesh(trolleyGroup, new THREE.BoxGeometry(2.42, 0.14, 1.62), materials.industrialOrangeSolid, {
    pos: [0, 0.2, 0],
  });
  // Twin hoist electric drive motors & gearboxes
  for (const mx of [-0.72, 0.72]) {
    addMesh(trolleyGroup, new THREE.CylinderGeometry(0.24, 0.24, 0.72, 12), materials.hullGrey, {
      pos: [mx, 0.48, -0.42],
      rot: [Math.PI * 0.5, 0, 0],
      castShadow: true,
    });
  }
  // 2 Rotating Grooved Winch Cable Drums
  const winchDrums = [];
  for (const dz of [-0.34, 0.34]) {
    const drum = new THREE.Group();
    drum.position.set(0, 0.45, dz);
    addMesh(drum, new THREE.CylinderGeometry(0.28, 0.28, 1.22, 18), materials.titaniumFrame, {
      rot: [0, 0, Math.PI * 0.5],
      castShadow: true,
    });
    for (let sx = -0.52; sx <= 0.52; sx += 0.13) {
      addMesh(drum, new THREE.TorusGeometry(0.295, 0.022, 6, 18), materials.chromeHydraulic, {
        pos: [sx, 0, 0],
        rot: [0, Math.PI * 0.5, 0],
      });
    }
    trolleyGroup.add(drum);
    winchDrums.push(drum);
  }

  // 4 Dynamic Vertical Steel Lift Cables (scaled cleanly between trolley sheaves & spreader padeyes)
  const cableOffsets = [
    [-0.78, -0.48],
    [0.78, -0.48],
    [-0.78, 0.48],
    [0.78, 0.48],
  ];
  const hoistCables = [];
  const cableUnitGeo = new THREE.CylinderGeometry(0.032, 0.032, 1.0, 8);
  for (const [cx, cz] of cableOffsets) {
    // Upper trolley sheave block
    addMesh(trolleyGroup, new THREE.BoxGeometry(0.22, 0.26, 0.22), materials.titaniumFrame, {
      pos: [cx, -0.24, cz],
    });
    const cableMesh = addMesh(trolleyGroup, cableUnitGeo, materials.chromeHydraulic, {
      pos: [cx, -4.0, cz],
      castShadow: false,
    });
    hoistCables.push({ mesh: cableMesh, x: cx, z: cz });
  }

  // Heavy Multi-Claw Spreader Frame + 12-Ton Prefabricated Subsea Pressure Junction Cylinder
  const spreaderGroup = new THREE.Group();
  spreaderGroup.name = 'SpreaderAndJunctionPayload';
  spreaderGroup.position.set(0, -9.2, 0); // Relative to trolleyGroup (trolley Y = 14.25 -> spreaderY ≈ 5.05)
  trolleyGroup.add(spreaderGroup);

  // H-beam spreader frame
  addMesh(spreaderGroup, new THREE.BoxGeometry(2.15, 0.26, 1.32), materials.industrialOrange, {
    pos: [0, 0.46, 0],
    castShadow: true,
    receiveShadow: true,
  });
  addMesh(spreaderGroup, new THREE.BoxGeometry(2.22, 0.1, 1.38), materials.hazard, {
    pos: [0, 0.34, 0],
  });
  // Corner pulley sheave blocks & lift-status blinking amber lights
  for (let i = 0; i < cableOffsets.length; i++) {
    const [cx, cz] = cableOffsets[i];
    addMesh(spreaderGroup, new THREE.CylinderGeometry(0.14, 0.14, 0.14, 12), materials.titaniumDark, {
      pos: [cx, 0.64, cz],
      rot: [0, 0, Math.PI * 0.5],
    });
    addMesh(spreaderGroup, new THREE.CylinderGeometry(0.06, 0.06, 0.38, 8), materials.chromeHydraulic, {
      pos: [cx * 1.15, 0.2, cz * 1.15],
    });
    if (i === 0 || i === 3) {
      const spBeacon = addMesh(spreaderGroup, new THREE.SphereGeometry(0.085, 10, 10), beaconAmberMat, {
        pos: [cx * 1.24, 0.62, cz * 1.24],
      });
      animatedBeacons.push({ mesh: spBeacon, phase: i * 1.2, speed: 4.2 });
    }
  }

  // 4 Heavy Curved Grapple Claws clutching the suspended junction module
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const claw = new THREE.Group();
    claw.rotation.y = a;
    addStrut(claw, [1.08, 0.36, 0], [1.14, -0.35, 0], 0.085, materials.titaniumDark, { square: true, castShadow: true });
    addStrut(claw, [1.14, -0.35, 0], [0.95, -0.62, 0], 0.075, materials.industrialOrangeSolid, { square: true });
    spreaderGroup.add(claw);
  }

  // 12-Ton Prefabricated Subsea Pressure Junction Cylinder (vertical cylinder aligned with pit collector socket!)
  const payloadGroup = new THREE.Group();
  payloadGroup.position.set(0, -1.35, 0); // Cylinder spans local Y = -2.55 to -0.15 below spreader
  spreaderGroup.add(payloadGroup);

  // Main ceramic white pressure hull
  addMesh(payloadGroup, new THREE.CylinderGeometry(0.88, 0.88, 2.05, 24), materials.hullWhite, {
    pos: [0, 0, 0],
    castShadow: true,
    receiveShadow: true,
  });
  // Dome top cap + bottom male docking spigot
  addMesh(payloadGroup, new THREE.SphereGeometry(0.86, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.48), materials.hullWhiteClean, {
    pos: [0, 1.0, 0],
    scale: [1, 0.42, 1],
    castShadow: true,
  });
  addMesh(payloadGroup, new THREE.CylinderGeometry(0.76, 0.68, 0.36, 20), materials.titaniumDark, {
    pos: [0, -1.18, 0],
    castShadow: true,
  });
  // Heavy Safety-Orange Bolted End Flanges
  addBoltedFlange(payloadGroup, 0.94, 1.02, 0.16, 16, materials.industrialOrange, materials.chromeHydraulic, { castShadow: true });
  addBoltedFlange(payloadGroup, -0.94, 1.04, 0.18, 16, materials.industrialOrange, materials.chromeHydraulic, { castShadow: true });
  // Mid-body titanium stiffening pressure ring
  addMesh(payloadGroup, new THREE.TorusGeometry(0.91, 0.055, 8, 28), materials.titaniumDark, {
    pos: [0, 0.02, 0],
    rot: [Math.PI * 0.5, 0, 0],
  });

  // 4 Vertical crash-protection roll-cage ribs + radial pressure valve manifolds
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const vx = Math.cos(a);
    const vz = Math.sin(a);
    addStrut(payloadGroup, [vx * 1.04, -0.92, vz * 1.04], [vx * 1.04, 0.92, vz * 1.04], 0.042, materials.titaniumFrame);

    // Side manifold stub nozzle & manual valve handwheel
    const stub = new THREE.Group();
    stub.position.set(vx * 0.9, -0.22, vz * 0.9);
    stub.rotation.y = -a;
    addMesh(stub, new THREE.CylinderGeometry(0.14, 0.16, 0.34, 12), materials.titaniumDark, {
      pos: [0.12, 0, 0],
      rot: [0, 0, Math.PI * 0.5],
    });
    addMesh(stub, new THREE.TorusGeometry(0.16, 0.024, 6, 14), materials.industrialOrangeSolid, {
      pos: [0.3, 0, 0],
      rot: [0, Math.PI * 0.5, 0],
    });
    payloadGroup.add(stub);

    // Blinking lift-status amber telemetry LEDs around bottom flange
    const pLed = addMesh(payloadGroup, new THREE.SphereGeometry(0.06, 8, 8), beaconAmberMat, {
      pos: [Math.cos(a + 0.78) * 1.05, -0.84, Math.sin(a + 0.78) * 1.05],
    });
    animatedBeacons.push({ mesh: pLed, phase: i * 1.1, speed: 3.6 });
  }

  // Curved stenciled "JUNC-04 // 12T" nameplate plaque on cylinder side
  const plaqueGeo = new THREE.CylinderGeometry(0.905, 0.905, 0.56, 16, 1, true, -0.65, 1.3);
  addMesh(payloadGroup, plaqueGeo, junctionSignMat, {
    pos: [0, 0.36, 0],
    rot: [0, Math.PI * 0.25, 0],
  });

  // =========================================================================
  // 3. DEEP-CORE SEABED DRILLING DERRICK ((19.3, 0.4, 7.4))
  // =========================================================================
  const drillRoot = new THREE.Group();
  drillRoot.position.set(drillCfg.x, deckY, drillCfg.z);
  drillRoot.name = 'DeepCoreDrillingDerrick';
  group.add(drillRoot);

  // 3a. Reinforced Steel Cantilever Deck Pad over SE Pit Sector (with central drill moonpool cutout)
  const padHalf = 1.82;
  const padShape = new THREE.Shape();
  padShape.moveTo(-padHalf, -padHalf);
  padShape.lineTo(padHalf, -padHalf);
  padShape.lineTo(padHalf, padHalf);
  padShape.lineTo(-padHalf, padHalf);
  padShape.closePath();

  const moonHole = new THREE.Path();
  moonHole.absarc(0, 0, 0.62, 0, -Math.PI * 2, true);
  padShape.holes.push(moonHole);

  const drillPadGeo = new THREE.ExtrudeGeometry(padShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  drillPadGeo.rotateX(-Math.PI * 0.5);
  const dpUv = drillPadGeo.attributes.uv;
  for (let i = 0; i < dpUv.count; i++) {
    dpUv.setXY(i, dpUv.getX(i) * 0.28, dpUv.getY(i) * 0.28);
  }
  addMesh(drillRoot, drillPadGeo, materials.grating, {
    pos: [0, -0.26, 0],
    castShadow: true,
    receiveShadow: true,
  });

  // Heavy box-beam perimeter frame around cantilever pad + hazard curb
  for (const s of [-1, 1]) {
    addMesh(drillRoot, new THREE.BoxGeometry(padHalf * 2 + 0.12, 0.34, 0.24), materials.titaniumDark, {
      pos: [0, -0.14, s * padHalf],
      castShadow: true,
    });
    addMesh(drillRoot, new THREE.BoxGeometry(0.24, 0.34, padHalf * 2 + 0.12), materials.titaniumDark, {
      pos: [s * padHalf, -0.14, 0],
      castShadow: true,
    });
  }
  // Twin cantilever tie-girders connecting solidly back to main East deck (X ≈ 22.0) and South deck (Z ≈ 10.1)
  for (const gz of [-1.25, 1.25]) {
    const tieEast = createIBeamGroup(2.9, 0.3, 0.34, materials.titaniumDark, materials.titaniumFrame);
    tieEast.position.set(2.35, -0.14, gz);
    drillRoot.add(tieEast);
  }
  addMesh(drillRoot, new THREE.BoxGeometry(1.9, 0.12, 2.7), materials.grating, {
    pos: [2.5, -0.02, 0],
    receiveShadow: true,
  });
  for (const gx of [-1.1, 1.1]) {
    const tieSouth = createIBeamGroup(2.9, 0.28, 0.34, materials.titaniumDark, materials.titaniumFrame);
    tieSouth.position.set(gx, -0.14, 2.3);
    tieSouth.rotation.y = Math.PI * 0.5;
    drillRoot.add(tieSouth);
  }

  // 4 Heavy Tubular Substructure Legs + Diagonal K-Braces grounded deep into carved pit rock
  const legOffsets = [
    [-1.56, -1.56],
    [1.56, -1.56],
    [1.56, 1.56],
    [-1.56, 1.56],
  ];
  const legBottomYs = [];
  for (const [lx, lz] of legOffsets) {
    const wx = drillCfg.x + lx;
    const wz = drillCfg.z + lz;
    const gY = getTerrainHeight(wx, wz);
    const localBotY = Math.min(gY - 1.1, pit.floorY - 0.85) - deckY;
    legBottomYs.push(localBotY);
    const len = -0.16 - localBotY;

    addMesh(drillRoot, new THREE.CylinderGeometry(0.22, 0.25, len, 12), materials.titaniumDark, {
      pos: [lx, localBotY + len * 0.5, lz],
      castShadow: true,
      receiveShadow: true,
    });
    addMesh(drillRoot, new THREE.CylinderGeometry(0.38, 0.5, 0.36, 10), materials.plinthSlate, {
      pos: [lx, gY - deckY - 0.04, lz],
      receiveShadow: true,
    });
  }
  // Diagonal K-braces between substructure legs
  for (let i = 0; i < 4; i++) {
    const a = legOffsets[i];
    const b = legOffsets[(i + 1) % 4];
    const ya = Math.max(legBottomYs[i] + 0.5, -2.0);
    const yb = Math.max(legBottomYs[(i + 1) % 4] + 0.5, -2.0);
    addStrut(drillRoot, [a[0], -0.25, a[1]], [b[0], yb, b[1]], 0.085, materials.titaniumFrame);
    addStrut(drillRoot, [b[0], -0.25, b[1]], [a[0], ya, a[1]], 0.085, materials.titaniumFrame);
  }

  // Handrails around drill cantilever deck (leaving East gangway access open)
  addHandrailRun(drillRoot, -padHalf + 0.08, -padHalf + 0.08, padHalf - 0.08, -padHalf + 0.08, 0.0, materials.titaniumFrame, materials.industrialOrangeSolid);
  addHandrailRun(drillRoot, -padHalf + 0.08, -padHalf + 0.08, -padHalf + 0.08, padHalf - 0.08, 0.0, materials.titaniumFrame, materials.industrialOrangeSolid);
  addHandrailRun(drillRoot, -padHalf + 0.08, padHalf - 0.08, padHalf - 0.08, padHalf - 0.08, 0.0, materials.titaniumFrame, materials.industrialOrangeSolid);

  // 3b. Open-Lattice 4-Column Titanium Derrick Mast (height 12.8m, tapering 3.0m base -> 1.3m crown)
  const mastH = 12.8;
  const baseHalf = 1.5;
  const crownHalf = 0.65;
  const mastCorners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  for (const [sx, sz] of mastCorners) {
    addStrut(
      drillRoot,
      [sx * baseHalf, 0.04, sz * baseHalf],
      [sx * crownHalf, mastH, sz * crownHalf],
      0.13,
      materials.titaniumFrame,
      { castShadow: true, receiveShadow: true },
    );
    // Heavy bolted base shoe & orange collar
    addMesh(drillRoot, new THREE.BoxGeometry(0.42, 0.34, 0.42), materials.industrialOrange, {
      pos: [sx * baseHalf, 0.2, sz * baseHalf],
      castShadow: true,
    });
  }

  // 6 Horizontal Structural Tiers & 4-Sided Diagonal X-Bracing Lattice
  const mastTiers = 6;
  for (let t = 0; t <= mastTiers; t++) {
    const f = t / mastTiers;
    const y = 0.04 + f * mastH;
    const hw = baseHalf + (crownHalf - baseHalf) * f;
    for (let c = 0; c < 4; c++) {
      const a = mastCorners[c];
      const b = mastCorners[(c + 1) % 4];
      if (t > 0) {
        addStrut(drillRoot, [a[0] * hw, y, a[1] * hw], [b[0] * hw, y, b[1] * hw], 0.068, materials.titaniumDark, {
          castShadow: t % 2 === 0,
        });
      }
      if (t < mastTiers) {
        const fNext = (t + 1) / mastTiers;
        const yNext = 0.04 + fNext * mastH;
        const hwNext = baseHalf + (crownHalf - baseHalf) * fNext;
        addStrut(drillRoot, [a[0] * hw, y, a[1] * hw], [b[0] * hwNext, yNext, b[1] * hwNext], 0.048, materials.titaniumFrame);
        addStrut(drillRoot, [b[0] * hw, y, b[1] * hw], [a[0] * hwNext, yNext, a[1] * hwNext], 0.048, materials.titaniumFrame);
      }
    }
  }

  // Vertical Top-Drive Guide Rails inside derrick mast
  for (const gx of [-0.46, 0.46]) {
    addMesh(drillRoot, new THREE.BoxGeometry(0.08, mastH - 1.2, 0.08), materials.titaniumDark, {
      pos: [gx, mastH * 0.5 + 0.3, 0],
    });
  }

  // Cantilevered Pipe-Racking Monkeyboard Balcony at Y = 7.4
  addMesh(drillRoot, new THREE.BoxGeometry(1.15, 0.1, 1.55), materials.grating, {
    pos: [1.38, 7.4, 0],
    castShadow: true,
  });
  addHandrailRun(drillRoot, 0.92, -0.74, 1.92, -0.74, 7.45, materials.titaniumFrame, materials.industrialOrangeSolid, { kickplate: false });
  addHandrailRun(drillRoot, 1.92, -0.74, 1.92, 0.74, 7.45, materials.titaniumFrame, materials.industrialOrangeSolid, { kickplate: false });
  addHandrailRun(drillRoot, 0.92, 0.74, 1.92, 0.74, 7.45, materials.titaniumFrame, materials.industrialOrangeSolid, { kickplate: false });

  // Caged Derrick Access Ladder ascending East side
  addCagedLadder(drillRoot, 1.52, 0, 0.05, 11.8, Math.PI * 0.5, materials.titaniumFrame, materials.industrialOrangeSolid, {
    caged: true,
    grabTop: false,
  });

  // Crown Block Assembly, Rotating Pulley Sheave Wheel, Top Warning Beacon & Twin Work Floodlights
  const crownGroup = new THREE.Group();
  crownGroup.position.set(0, mastH, 0);
  drillRoot.add(crownGroup);

  addMesh(crownGroup, new THREE.BoxGeometry(1.52, 0.44, 1.52), materials.industrialOrange, {
    pos: [0, 0.22, 0],
    castShadow: true,
  });
  addMesh(crownGroup, new THREE.BoxGeometry(1.62, 0.14, 1.62), materials.titaniumDark, {
    pos: [0, 0.48, 0],
  });
  // Rotating Crown Pulley Sheave Wheel
  const crownSheave = new THREE.Group();
  crownSheave.position.set(0, 0.86, 0);
  addMesh(crownSheave, new THREE.CylinderGeometry(0.56, 0.56, 0.16, 20), materials.titaniumFrame, {
    rot: [Math.PI * 0.5, 0, 0],
    castShadow: true,
  });
  addMesh(crownSheave, new THREE.TorusGeometry(0.56, 0.055, 8, 22), materials.industrialOrangeSolid, {
    pos: [0, 0, 0],
  });
  addMesh(crownSheave, new THREE.BoxGeometry(0.95, 0.1, 0.2), materials.chromeHydraulic, { pos: [0, 0, 0] });
  crownGroup.add(crownSheave);
  // Sheave axle support A-brackets
  for (const sz of [-0.34, 0.34]) {
    addMesh(crownGroup, new THREE.BoxGeometry(0.52, 0.68, 0.14), materials.titaniumDark, {
      pos: [0, 0.78, sz],
    });
  }
  // Safety-Orange Top Warning Beacon Mast
  addMesh(crownGroup, new THREE.CylinderGeometry(0.05, 0.07, 1.25, 8), materials.titaniumFrame, {
    pos: [0.58, 1.02, -0.58],
  });
  const drillTopBeacon = addMesh(crownGroup, new THREE.SphereGeometry(0.16, 12, 12), beaconAmberMat, {
    pos: [0.58, 1.72, -0.58],
  });
  animatedBeacons.push({ mesh: drillTopBeacon, phase: 2.1, speed: 3.1 });
  alertStrobes.push(drillTopBeacon);

  // Twin Derrick Work Floodlights aimed straight down into the drill hole
  for (const sx of [-0.88, 0.88]) {
    addFloodlightUnit(drillRoot, {
      pos: [sx, 10.6, 0.62],
      targetPos: [0, -2.0, 0],
      materials,
      beamMaterials,
      lights,
      lightEntries,
      scale: 0.82,
      beamOpts: {
        topRadius: 0.14,
        bottomRadius: 2.25,
        length: 12.6,
        color: PALETTE.searchlightBeam,
        opacity: 0.16,
        power: 2.2,
      },
    });
  }

  // 3c. Traveling Top Drive, Rotary Table & Blowout Preventer (BOP) Stack
  const topDriveGroup = new THREE.Group();
  topDriveGroup.position.set(0, 6.4, 0);
  drillRoot.add(topDriveGroup);

  addMesh(topDriveGroup, new THREE.BoxGeometry(0.96, 1.25, 0.86), materials.industrialOrange, {
    pos: [0, 0, 0],
    castShadow: true,
  });
  addMesh(topDriveGroup, new THREE.CylinderGeometry(0.32, 0.36, 0.56, 14), materials.titaniumDark, {
    pos: [0, -0.84, 0],
  });
  addMesh(topDriveGroup, new THREE.BoxGeometry(0.56, 0.64, 0.42), materials.hullGrey, {
    pos: [0, 0.92, 0],
  });
  // Twin hoist cables running up from Top Drive to Crown Sheave (scaled dynamically in update)
  const drillHoistCables = [];
  for (const cx of [-0.22, 0.22]) {
    const dc = addMesh(drillRoot, cableUnitGeo, materials.chromeHydraulic, {
      pos: [cx, 9.8, 0],
    });
    drillHoistCables.push(dc);
  }

  // High-pressure flexible Kelly Mud Hose curving from standpipe on SE derrick leg
  const standpipeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(1.1, 0.1, -1.1),
    new THREE.Vector3(0.95, 5.5, -0.95),
    new THREE.Vector3(0.82, 8.2, -0.78),
    new THREE.Vector3(0.45, 7.5, -0.35),
    new THREE.Vector3(0.28, 6.6, -0.15),
  ]);
  addMesh(drillRoot, new THREE.TubeGeometry(standpipeCurve, 22, 0.072, 8, false), materials.rubberHose, {
    castShadow: true,
  });

  // Rotary Table at deck level (Y = 0.04 to 0.46)
  addMesh(drillRoot, new THREE.CylinderGeometry(0.86, 0.96, 0.38, 8), materials.titaniumDark, {
    pos: [0, 0.22, 0],
    castShadow: true,
    receiveShadow: true,
  });
  const rotaryInner = addMesh(drillRoot, new THREE.CylinderGeometry(0.46, 0.46, 0.44, 12), materials.industrialOrangeSolid, {
    pos: [0, 0.24, 0],
  });

  // Heavy Blowout Preventer (BOP) Stack underneath rotary table down toward seabed casing head
  const bopGroup = new THREE.Group();
  bopGroup.position.set(0, -1.02, 0);
  drillRoot.add(bopGroup);

  // Main BOP annular & ram body stack
  addMesh(bopGroup, new THREE.CylinderGeometry(0.52, 0.56, 1.65, 16), materials.titaniumDark, {
    pos: [0, 0, 0],
    castShadow: true,
  });
  addBoltedFlange(bopGroup, 0.72, 0.68, 0.14, 12, materials.industrialOrange, materials.chromeHydraulic);
  addBoltedFlange(bopGroup, 0.05, 0.7, 0.14, 12, materials.industrialOrange, materials.chromeHydraulic);
  addBoltedFlange(bopGroup, -0.68, 0.68, 0.14, 12, materials.titaniumFrame, materials.chromeHydraulic);

  // Opposing hydraulic BOP ram actuator cylinders
  for (const [ry, ang] of [[0.38, 0], [-0.28, Math.PI * 0.5]]) {
    for (const s of [-1, 1]) {
      const ram = new THREE.Group();
      ram.position.set(0, ry, 0);
      ram.rotation.y = ang;
      addMesh(ram, new THREE.BoxGeometry(0.55, 0.34, 0.44), materials.industrialOrange, {
        pos: [s * 0.62, 0, 0],
        castShadow: true,
      });
      addMesh(ram, new THREE.CylinderGeometry(0.14, 0.14, 0.42, 10), materials.chromeHydraulic, {
        pos: [s * 0.98, 0, 0],
        rot: [0, 0, Math.PI * 0.5],
      });
      bopGroup.add(ram);
    }
  }
  // Pressure gauge cluster on BOP West side
  addMesh(bopGroup, new THREE.BoxGeometry(0.24, 0.38, 0.42), materials.hullGrey, {
    pos: [-0.66, 0.4, 0.25],
  });
  // Mud-return manifold hoses curving gracefully from BOP back up onto East steel deck
  for (const hz of [-0.32, 0.32]) {
    const mudCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.58, -0.15, hz),
      new THREE.Vector3(1.55, -0.45, hz * 1.4),
      new THREE.Vector3(2.45, -0.12, hz * 1.8),
      new THREE.Vector3(3.15, 0.18, hz * 1.5),
    ]);
    addMesh(bopGroup, new THREE.TubeGeometry(mudCurve, 18, 0.095, 8, false), materials.rubberHose, {
      castShadow: true,
    });
  }

  // 3d. Spinning Fluted Drill String descending from Top Drive through BOP straight into pit floor (Y = -2.1)
  const drillStringGroup = new THREE.Group();
  drillRoot.add(drillStringGroup);

  const stemTopY = 6.2;
  const stemBotY = -2.75; // Local -2.75 => world Y = -2.21 (embedded deeply inside seabed casing head!)
  const stemLen = stemTopY - stemBotY;
  addMesh(drillStringGroup, new THREE.CylinderGeometry(0.125, 0.125, stemLen, 14), materials.chromeHydraulic, {
    pos: [0, stemBotY + stemLen * 0.5, 0],
    castShadow: true,
  });
  // Spiral helical fluting/auger blade wrapped along drill string
  const helixPts = [];
  const helixTurns = 16;
  const helixSteps = 128;
  for (let i = 0; i <= helixSteps; i++) {
    const f = i / helixSteps;
    const ang = f * helixTurns * Math.PI * 2;
    const y = stemBotY + 0.15 + f * (stemLen - 0.55);
    helixPts.push(new THREE.Vector3(Math.cos(ang) * 0.175, y, Math.sin(ang) * 0.175));
  }
  const helixCurve = new THREE.CatmullRomCurve3(helixPts);
  addMesh(drillStringGroup, new THREE.TubeGeometry(helixCurve, 140, 0.036, 6, false), materials.titaniumFrame, {
    castShadow: false,
  });
  // Tool-joint upset collars
  for (let jy = -1.6; jy <= 5.2; jy += 1.7) {
    addMesh(drillStringGroup, new THREE.CylinderGeometry(0.185, 0.185, 0.22, 12), materials.titaniumDark, {
      pos: [0, jy, 0],
    });
  }

  // 3e. Animated Seabed Sediment & Micro-Bubble Plume around Drill Borehole ((19.3, -1.72, 7.4))
  const plumeRand = seededRand(909);
  const siltCount = 110;
  const siltPositions = new Float32Array(siltCount * 3);
  const siltColors = new Float32Array(siltCount * 3);
  const siltData = [];
  for (let i = 0; i < siltCount; i++) {
    const p = {
      age: plumeRand(),
      life: 2.2 + plumeRand() * 2.4,
      angle: plumeRand() * Math.PI * 2,
      speedR: 0.32 + plumeRand() * 0.55,
      speedY: 0.35 + plumeRand() * 0.45,
      swirl: (plumeRand() - 0.5) * 1.4,
    };
    siltData.push(p);
  }
  const siltGeo = new THREE.BufferGeometry();
  siltGeo.setAttribute('position', new THREE.BufferAttribute(siltPositions, 3));
  siltGeo.setAttribute('color', new THREE.BufferAttribute(siltColors, 3));
  const siltMat = new THREE.PointsMaterial({
    map: sprites.glowWhite,
    size: 1.05,
    vertexColors: true,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const siltPoints = new THREE.Points(siltGeo, siltMat);
  siltPoints.frustumCulled = false;
  group.add(siltPoints);

  const drillBubbleCount = 92;
  const dbPositions = new Float32Array(drillBubbleCount * 3);
  const dbColors = new Float32Array(drillBubbleCount * 3);
  const dbData = [];
  for (let i = 0; i < drillBubbleCount; i++) {
    dbData.push({
      age: plumeRand(),
      life: 2.6 + plumeRand() * 2.8,
      angle: plumeRand() * Math.PI * 2,
      radius: 0.22 + plumeRand() * 0.55,
      speedY: 1.15 + plumeRand() * 1.15,
      wobbleFreq: 1.8 + plumeRand() * 2.4,
    });
  }
  const dbGeo = new THREE.BufferGeometry();
  dbGeo.setAttribute('position', new THREE.BufferAttribute(dbPositions, 3));
  dbGeo.setAttribute('color', new THREE.BufferAttribute(dbColors, 3));
  const dbMat = new THREE.PointsMaterial({
    map: sprites.bubble,
    size: 0.26,
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const drillBubbles = new THREE.Points(dbGeo, dbMat);
  drillBubbles.frustumCulled = false;
  group.add(drillBubbles);

  // =========================================================================
  // 4. DUAL ARTICULATED HEAVY ROBOTIC CONSTRUCTION & WELDING ARMS
  // =========================================================================
  const armsGroup = new THREE.Group();
  armsGroup.name = 'RoboticWeldingArms';
  group.add(armsGroup);

  /**
   * Build an articulated multi-axis subsea industrial robotic arm with live-tracking
   * chrome hydraulic pistons, braided umbilical loop, wrist floodlight cone, and plasma welder.
   */
  function createRoboticArm({
    name,
    basePos,
    L1,
    L2,
    L3,
    isGripperArm = false,
    lightIntensity = 30,
    lightDistance = 14,
  }) {
    const root = new THREE.Group();
    root.position.set(basePos.x, basePos.y, basePos.z);
    root.name = name;
    armsGroup.add(root);

    // Heavy bolted pedestal base on steel deck
    addMesh(root, new THREE.CylinderGeometry(0.68, 0.82, 0.58, 16), materials.titaniumDark, {
      pos: [0, 0.29, 0],
      castShadow: true,
      receiveShadow: true,
    });
    addMesh(root, new THREE.CylinderGeometry(0.75, 0.77, 0.14, 16), materials.hazard, {
      pos: [0, 0.12, 0],
    });
    addBoltedFlange(root, 0.58, 0.66, 0.1, 12, materials.titaniumFrame, materials.chromeHydraulic);
    // Hydraulic control valve box bolted to side of pedestal
    addMesh(root, new THREE.BoxGeometry(0.36, 0.44, 0.34), materials.hullGrey, {
      pos: [-0.66, 0.34, 0.28],
    });

    // Rotating Turret (yaw joint)
    const yawGroup = new THREE.Group();
    yawGroup.position.set(0, 0.64, 0);
    root.add(yawGroup);

    addMesh(yawGroup, new THREE.CylinderGeometry(0.56, 0.6, 0.48, 16), materials.industrialOrange, {
      pos: [0, 0.24, 0],
      castShadow: true,
    });
    // Turret rear counterweight bustle + shoulder clevis ears
    addMesh(yawGroup, new THREE.BoxGeometry(0.78, 0.46, 0.72), materials.titaniumDark, {
      pos: [-0.36, 0.38, 0],
      castShadow: true,
    });
    for (const sz of [-0.26, 0.26]) {
      addMesh(yawGroup, new THREE.BoxGeometry(0.46, 0.56, 0.12), materials.titaniumFrame, {
        pos: [0.16, 0.56, sz],
        castShadow: true,
      });
    }
    const turretBeacon = addMesh(yawGroup, new THREE.SphereGeometry(0.07, 8, 8), beaconAmberMat, {
      pos: [-0.66, 0.66, 0],
    });
    animatedBeacons.push({ mesh: turretBeacon, phase: isGripperArm ? 1.8 : 0.3, speed: 3.8 });

    // Lower Articulated Boom (pitch1 joint) — extends along local +X of boomGroup
    const shoulderOrigin = new THREE.Vector3(0.2, 0.62, 0);
    const boomGroup = new THREE.Group();
    boomGroup.position.copy(shoulderOrigin);
    yawGroup.add(boomGroup);

    // Shoulder axle pin
    addMesh(boomGroup, new THREE.CylinderGeometry(0.14, 0.14, 0.72, 14), materials.chromeHydraulic, {
      rot: [Math.PI * 0.5, 0, 0],
    });
    // Twin parallel industrial-orange box-truss boom side plates
    for (const sz of [-0.15, 0.15]) {
      addMesh(boomGroup, new THREE.BoxGeometry(L1, 0.32, 0.11), materials.industrialOrange, {
        pos: [L1 * 0.5, 0, sz],
        castShadow: true,
        receiveShadow: true,
      });
    }
    // Cross-webbing & hydraulic mount boss
    addMesh(boomGroup, new THREE.BoxGeometry(L1 * 0.86, 0.18, 0.2), materials.titaniumDark, {
      pos: [L1 * 0.5, 0, 0],
    });
    for (const frac of [0.25, 0.55, 0.82]) {
      addMesh(boomGroup, new THREE.CylinderGeometry(0.06, 0.06, 0.44, 8), materials.titaniumFrame, {
        pos: [L1 * frac, 0, 0],
        rot: [Math.PI * 0.5, 0, 0],
      });
    }

    // Shoulder Hydraulic Cylinder (Barrel anchored on turret, gleaming Chrome Rod anchored on boom!)
    const shAnchorA = new THREE.Vector3(0.52, 0.14, 0); // On yawGroup
    const shAnchorBLocal = new THREE.Vector3(L1 * 0.48, -0.22, 0); // On boomGroup
    const shBarrel = new THREE.Group();
    shBarrel.position.copy(shAnchorA);
    addMesh(shBarrel, new THREE.CylinderGeometry(0.085, 0.095, 0.88, 12), materials.titaniumDark, {
      pos: [0, 0, 0.44],
      rot: [Math.PI * 0.5, 0, 0],
      castShadow: true,
    });
    addMesh(shBarrel, new THREE.CylinderGeometry(0.105, 0.105, 0.1, 12), materials.industrialOrangeSolid, {
      pos: [0, 0, 0.86],
      rot: [Math.PI * 0.5, 0, 0],
    });
    yawGroup.add(shBarrel);

    const shRod = new THREE.Group();
    addMesh(shRod, new THREE.CylinderGeometry(0.048, 0.048, 0.92, 10), materials.chromeHydraulic, {
      pos: [0, 0, 0.46],
      rot: [Math.PI * 0.5, 0, 0],
    });
    yawGroup.add(shRod);

    // Elbow Joint Housing & Upper Forearm (pitch2 joint) — extends along local +X of forearmGroup
    const forearmGroup = new THREE.Group();
    forearmGroup.position.set(L1, 0, 0);
    boomGroup.add(forearmGroup);

    // Cylindrical titanium elbow gear reducer drum
    addMesh(forearmGroup, new THREE.CylinderGeometry(0.24, 0.24, 0.56, 16), materials.titaniumDark, {
      rot: [Math.PI * 0.5, 0, 0],
      castShadow: true,
    });
    addMesh(forearmGroup, new THREE.CylinderGeometry(0.14, 0.14, 0.64, 12), materials.industrialOrangeSolid, {
      rot: [Math.PI * 0.5, 0, 0],
    });

    // Tapered marine-white & gunmetal forearm housing
    addMesh(forearmGroup, new THREE.BoxGeometry(L2, 0.24, 0.28), materials.hullWhite, {
      pos: [L2 * 0.5, 0, 0],
      castShadow: true,
      receiveShadow: true,
    });
    addMesh(forearmGroup, new THREE.BoxGeometry(L2 * 0.72, 0.08, 0.32), materials.titaniumDark, {
      pos: [L2 * 0.46, 0.13, 0],
    });
    addMesh(forearmGroup, new THREE.BoxGeometry(0.32, 0.28, 0.31), materials.hazard, {
      pos: [L2 * 0.82, 0, 0],
    });

    // Braided dark rubber umbilical hose looping gracefully over the elbow!
    const hoseCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.62, 0.24, 0.18),
      new THREE.Vector3(-0.22, 0.54, 0.28),
      new THREE.Vector3(0.24, 0.46, 0.26),
      new THREE.Vector3(0.68, 0.16, 0.18),
    ]);
    addMesh(forearmGroup, new THREE.TubeGeometry(hoseCurve, 16, 0.044, 8, false), materials.rubberHose);

    // Elbow Hydraulic Cylinder (Barrel anchored atop boom, gleaming Chrome Rod anchored on forearm horn!)
    const elAnchorA = new THREE.Vector3(L1 * 0.44, 0.25, 0); // On boomGroup
    const elAnchorBLocal = new THREE.Vector3(-0.18, 0.32, 0); // On forearmGroup (upper clevis horn)
    const elBarrel = new THREE.Group();
    elBarrel.position.copy(elAnchorA);
    addMesh(elBarrel, new THREE.CylinderGeometry(0.068, 0.075, 0.78, 10), materials.titaniumDark, {
      pos: [0, 0, 0.39],
      rot: [Math.PI * 0.5, 0, 0],
    });
    boomGroup.add(elBarrel);

    const elRod = new THREE.Group();
    addMesh(elRod, new THREE.CylinderGeometry(0.038, 0.038, 1.0, 10), materials.chromeHydraulic, {
      pos: [0, 0, 0.5],
      rot: [Math.PI * 0.5, 0, 0],
    });
    boomGroup.add(elRod);

    // Articulated Wrist Housing (pitch3 joint)
    const wristGroup = new THREE.Group();
    wristGroup.position.set(L2, 0, 0);
    forearmGroup.add(wristGroup);

    addMesh(wristGroup, new THREE.CylinderGeometry(0.16, 0.16, 0.38, 12), materials.titaniumDark, {
      rot: [Math.PI * 0.5, 0, 0],
      castShadow: true,
    });
    addMesh(wristGroup, new THREE.BoxGeometry(0.32, 0.24, 0.28), materials.titaniumFrame, {
      pos: [0.18, 0, 0],
      castShadow: true,
    });

    // Dedicated Wrist Work Floodlight with glowing lens + crisp short volumetric cone (length 7.5m!)
    const wristLamp = new THREE.Group();
    wristLamp.position.set(0.22, 0.22, 0);
    wristGroup.add(wristLamp);
    addMesh(wristLamp, new THREE.BoxGeometry(0.22, 0.14, 0.2), materials.titaniumDark);
    addMesh(wristLamp, new THREE.PlaneGeometry(0.16, 0.1), materials.emissiveSearchlight, {
      pos: [0.115, 0, 0],
      rot: [0, Math.PI * 0.5, 0],
    });
    const wristBeam = createVolumetricBeamMesh({
      topRadius: 0.075,
      bottomRadius: 1.48,
      length: 7.5,
      color: PALETTE.searchlightBeam,
      opacity: 0.23,
      power: 2.05,
    });
    // Volumetric beam projects along local +Z; rotate +PI/2 around Y so it aims straight along tool +X!
    wristBeam.position.set(0.12, 0, 0);
    wristBeam.rotation.y = Math.PI * 0.5;
    wristLamp.add(wristBeam);
    beamMaterials.push(wristBeam.material);

    // End-Effector Tooling
    let gripperJawL = null;
    let gripperJawR = null;
    const tipMarker = new THREE.Object3D();

    if (!isGripperArm) {
      // Arm 1: Heavy Subsea Plasma-Arc Welding Torch Nozzle
      addMesh(wristGroup, new THREE.CylinderGeometry(0.085, 0.11, 0.24, 12), materials.hullWhiteClean, {
        pos: [0.42, 0, 0],
        rot: [0, 0, -Math.PI * 0.5],
      });
      addMesh(wristGroup, new THREE.CylinderGeometry(0.045, 0.08, 0.22, 12), copperNozzleMat, {
        pos: [0.6, 0, 0],
        rot: [0, 0, -Math.PI * 0.5],
      });
      // Plasma emitter tip glow nub
      addMesh(wristGroup, new THREE.SphereGeometry(0.036, 8, 8), materials.emissiveCyanHolo, {
        pos: [L3, 0, 0],
      });
      tipMarker.position.set(L3 + 0.04, 0, 0);
    } else {
      // Arm 2: Dual-Jaw Hydraulic Torque Gripper + Side-Mounted Auxiliary Plasma Weld Tip
      addMesh(wristGroup, new THREE.CylinderGeometry(0.13, 0.15, 0.22, 12), materials.industrialOrange, {
        pos: [0.36, 0, 0],
        rot: [0, 0, -Math.PI * 0.5],
      });
      gripperJawL = new THREE.Group();
      gripperJawL.position.set(0.45, 0, 0.12);
      addMesh(gripperJawL, new THREE.BoxGeometry(0.32, 0.09, 0.065), materials.titaniumDark, {
        pos: [0.14, 0, 0.04],
        rot: [0, -0.24, 0],
      });
      wristGroup.add(gripperJawL);

      gripperJawR = new THREE.Group();
      gripperJawR.position.set(0.45, 0, -0.12);
      addMesh(gripperJawR, new THREE.BoxGeometry(0.32, 0.09, 0.065), materials.titaniumDark, {
        pos: [0.14, 0, -0.04],
        rot: [0, 0.24, 0],
      });
      wristGroup.add(gripperJawR);

      // Side-mounted auxiliary plasma welding torch nozzle
      addMesh(wristGroup, new THREE.CylinderGeometry(0.035, 0.055, 0.28, 10), copperNozzleMat, {
        pos: [0.56, -0.1, 0],
        rot: [0, 0, -Math.PI * 0.5],
      });
      tipMarker.position.set(L3 + 0.02, -0.1, 0);
    }
    wristGroup.add(tipMarker);

    // Live Underwater Plasma Welding Arc Core Sprites & Dedicated Flickering Cyan-White PointLight
    const weldLight = new THREE.PointLight(PALETTE.weldingBlue, 0, lightDistance, 1.8);
    armsGroup.add(weldLight);
    lights.push(weldLight);
    lightEntries.push({ light: weldLight, baseIntensity: lightIntensity, kind: 'welding' });

    const arcOuterMat = new THREE.SpriteMaterial({
      map: sprites.glowCyan,
      color: PALETTE.weldingBlue,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const arcOuterSprite = new THREE.Sprite(arcOuterMat);
    arcOuterSprite.renderOrder = 8;
    armsGroup.add(arcOuterSprite);

    const arcCoreMat = new THREE.SpriteMaterial({
      map: sprites.glowWhite,
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const arcCoreSprite = new THREE.Sprite(arcCoreMat);
    arcCoreSprite.renderOrder = 9;
    armsGroup.add(arcCoreSprite);

    // Reusable scratch vectors to eliminate per-frame allocations
    const tmpBInYaw = new THREE.Vector3();
    const tmpShVec = new THREE.Vector3();
    const tmpElBInBoom = new THREE.Vector3();
    const tmpElVec = new THREE.Vector3();
    const tipPos = new THREE.Vector3();

    function aimAtWorldTarget(tx, ty, tz, toolAbsAngle = -0.45) {
      const dx = tx - basePos.x;
      const dz = tz - basePos.z;
      const yaw = Math.atan2(-dz, dx);
      yawGroup.rotation.y = yaw;

      const radial = Math.hypot(dx, dz);
      const localTipU = radial - shoulderOrigin.x;
      const localTipV = ty - (basePos.y + yawGroup.position.y + shoulderOrigin.y);

      const wristU = localTipU - L3 * Math.cos(toolAbsAngle);
      const wristV = localTipV - L3 * Math.sin(toolAbsAngle);

      const { pitch1, pitch2 } = solve2LinkIK(wristU, wristV, L1, L2);
      boomGroup.rotation.z = pitch1;
      forearmGroup.rotation.z = pitch2;
      wristGroup.rotation.z = toolAbsAngle - (pitch1 + pitch2);

      // Update Shoulder Hydraulic Cylinder alignment (exact geometric piston extension!)
      const c1 = Math.cos(pitch1);
      const s1 = Math.sin(pitch1);
      tmpBInYaw.set(
        shoulderOrigin.x + shAnchorBLocal.x * c1 - shAnchorBLocal.y * s1,
        shoulderOrigin.y + shAnchorBLocal.x * s1 + shAnchorBLocal.y * c1,
        0,
      );
      tmpShVec.copy(tmpBInYaw).sub(shAnchorA);
      const shDist = tmpShVec.length();
      orientZAlong(shBarrel, tmpShVec);
      shRod.position.copy(tmpBInYaw);
      shRod.scale.z = clamp((shDist - 0.12) / 0.92, 0.3, 1.0);
      tmpShVec.negate();
      orientZAlong(shRod, tmpShVec);

      // Update Elbow Hydraulic Cylinder alignment
      const c2 = Math.cos(pitch2);
      const s2 = Math.sin(pitch2);
      tmpElBInBoom.set(
        L1 + elAnchorBLocal.x * c2 - elAnchorBLocal.y * s2,
        elAnchorBLocal.x * s2 + elAnchorBLocal.y * c2,
        0,
      );
      tmpElVec.copy(tmpElBInBoom).sub(elAnchorA);
      const elDist = tmpElVec.length();
      orientZAlong(elBarrel, tmpElVec);
      elRod.position.copy(tmpElBInBoom);
      elRod.scale.z = clamp(elDist - 0.14, 0.32, 0.92);
      tmpElVec.negate();
      orientZAlong(elRod, tmpElVec);

      // Compute exact plasma nozzle tip position in group coordinates
      root.updateMatrixWorld(true);
      tipMarker.getWorldPosition(tipPos);
      group.worldToLocal(tipPos);
      return tipPos;
    }

    return {
      root,
      yawGroup,
      boomGroup,
      forearmGroup,
      wristGroup,
      gripperJawL,
      gripperJawR,
      weldLight,
      arcOuterSprite,
      arcCoreSprite,
      lightIntensity,
      tipPos,
      aimAtWorldTarget,
    };
  }

  const arm1 = createRoboticArm({
    name: 'RoboticArm1_PrimaryWelder',
    basePos: { x: cfg.arm1.x, y: deckY, z: cfg.arm1.z },
    L1: 2.1,
    L2: 1.85,
    L3: 0.72,
    isGripperArm: false,
    lightIntensity: 34,
    lightDistance: 15,
  });

  const arm2 = createRoboticArm({
    name: 'RoboticArm2_GripperWelder',
    basePos: { x: cfg.arm2.x, y: deckY, z: cfg.arm2.z },
    L1: 2.2,
    L2: 1.9,
    L3: 0.72,
    isGripperArm: true,
    lightIntensity: 26,
    lightDistance: 13,
  });

  // 4b. GPU-Friendly Animated Glowing Welding Sparks (150 particles) + Rising Welding Gas Bubble Stream (96 particles)
  const sparkRand = seededRand(1212);
  const sparkCount = 150;
  const sparkPositions = new Float32Array(sparkCount * 3);
  const sparkColors = new Float32Array(sparkCount * 3);
  const sparkPool = [];
  for (let i = 0; i < sparkCount; i++) {
    sparkPool.push({
      active: false,
      age: 1,
      life: 0.6,
      x: 15,
      y: -10,
      z: 5,
      vx: 0,
      vy: 0,
      vz: 0,
    });
    sparkPositions[i * 3 + 1] = -99;
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkColors, 3));
  const sparkMat = new THREE.PointsMaterial({
    map: sprites.glowOrange,
    size: 0.48,
    vertexColors: true,
    transparent: true,
    opacity: 0.98,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.frustumCulled = false;
  sparkPoints.renderOrder = 10;
  armsGroup.add(sparkPoints);

  const weldBubbleCount = 96;
  const wbPositions = new Float32Array(weldBubbleCount * 3);
  const wbColors = new Float32Array(weldBubbleCount * 3);
  const wbPool = [];
  for (let i = 0; i < weldBubbleCount; i++) {
    wbPool.push({
      active: false,
      age: 1,
      life: 2.0,
      x: 15,
      y: -10,
      z: 5,
      vx: 0,
      vy: 1.4,
      vz: 0,
      phase: sparkRand() * Math.PI * 2,
    });
    wbPositions[i * 3 + 1] = -99;
  }
  const wbGeo = new THREE.BufferGeometry();
  wbGeo.setAttribute('position', new THREE.BufferAttribute(wbPositions, 3));
  wbGeo.setAttribute('color', new THREE.BufferAttribute(wbColors, 3));
  const wbMat = new THREE.PointsMaterial({
    map: sprites.bubble,
    size: 0.24,
    vertexColors: true,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const weldBubbles = new THREE.Points(wbGeo, wbMat);
  weldBubbles.frustumCulled = false;
  weldBubbles.renderOrder = 9;
  armsGroup.add(weldBubbles);

  let sparkCursor = 0;
  let wbCursor = 0;

  function spawnSpark(origin, intensityMult = 1.0) {
    const p = sparkPool[sparkCursor];
    sparkCursor = (sparkCursor + 1) % sparkCount;
    p.active = true;
    p.age = 0;
    p.life = 0.38 + sparkRand() * 0.56;
    p.x = origin.x + (sparkRand() - 0.5) * 0.08;
    p.y = origin.y + (sparkRand() - 0.5) * 0.08;
    p.z = origin.z + (sparkRand() - 0.5) * 0.08;
    const theta = sparkRand() * Math.PI * 2;
    const speed = (1.6 + sparkRand() * 3.4) * intensityMult;
    p.vx = Math.cos(theta) * speed;
    p.vy = (sparkRand() - 0.15) * speed * 0.95;
    p.vz = Math.sin(theta) * speed;
  }

  function spawnWeldBubble(origin) {
    const b = wbPool[wbCursor];
    wbCursor = (wbCursor + 1) % weldBubbleCount;
    b.active = true;
    b.age = 0;
    b.life = 1.6 + sparkRand() * 2.1;
    b.x = origin.x + (sparkRand() - 0.5) * 0.16;
    b.y = origin.y + 0.06;
    b.z = origin.z + (sparkRand() - 0.5) * 0.16;
    b.vx = (sparkRand() - 0.5) * 0.3;
    b.vy = 1.35 + sparkRand() * 1.15;
    b.vz = (sparkRand() - 0.5) * 0.3;
  }

  // =========================================================================
  // 5. STAGING YARD INDUSTRIAL EQUIPMENT (NORTH DECK, Z ∈ [-9.2, -2.5])
  // =========================================================================
  const yardGroup = new THREE.Group();
  yardGroup.name = 'StagingYardEquipment';
  group.add(yardGroup);

  const coolingFans = [];

  /**
   * Build a detailed modular subsea ISO equipment container with ribbed panels,
   * ISO corner castings, glowing warm-amber inspection windows, louvers, and stencil signage.
   */
  function buildISOContainer({ pos, yaw = 0, size = [4.6, 2.65, 2.5], bodyMat, accentMat, signMat, hasAccumulators = false }) {
    const [w, h, d] = size;
    const c = new THREE.Group();
    c.position.set(pos[0], pos[1], pos[2]);
    c.rotation.y = yaw;
    yardGroup.add(c);

    // 4 Corner ISO twist-lock foundation pads sitting flush on steel deck
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addMesh(c, new THREE.BoxGeometry(0.32, 0.16, 0.32), materials.titaniumDark, {
          pos: [sx * (w * 0.5 - 0.16), 0.08, sz * (d * 0.5 - 0.16)],
        });
        // Vertical ISO corner structural posts & top lifting lugs
        addMesh(c, new THREE.BoxGeometry(0.24, h, 0.24), materials.titaniumDark, {
          pos: [sx * (w * 0.5 - 0.1), 0.14 + h * 0.5, sz * (d * 0.5 - 0.1)],
          castShadow: true,
        });
        addMesh(c, new THREE.BoxGeometry(0.28, 0.18, 0.28), accentMat, {
          pos: [sx * (w * 0.5 - 0.1), 0.14 + h + 0.06, sz * (d * 0.5 - 0.1)],
        });
      }
    }

    // Main ribbed hull body
    addMesh(c, new THREE.BoxGeometry(w - 0.14, h - 0.08, d - 0.14), bodyMat, {
      pos: [0, 0.14 + h * 0.5, 0],
      castShadow: true,
      receiveShadow: true,
    });
    // Top & bottom perimeter box rails
    addMesh(c, new THREE.BoxGeometry(w + 0.04, 0.16, d + 0.04), materials.titaniumDark, {
      pos: [0, 0.18, 0],
    });
    addMesh(c, new THREE.BoxGeometry(w + 0.04, 0.18, d + 0.04), accentMat, {
      pos: [0, 0.14 + h, 0],
      castShadow: true,
    });

    // Corrugated vertical stiffening ribs along North & South walls (instanced)
    const wallRibMats = [];
    for (let rx = -w * 0.5 + 0.45; rx <= w * 0.5 - 0.45; rx += 0.42) {
      wallRibMats.push(new THREE.Matrix4().makeTranslation(rx, 0.14 + h * 0.5, -d * 0.5 + 0.02));
      if (Math.abs(rx - 0.25) > 0.95) {
        wallRibMats.push(new THREE.Matrix4().makeTranslation(rx, 0.14 + h * 0.5, d * 0.5 - 0.02));
      }
    }
    addInstanced(c, new THREE.BoxGeometry(0.08, h - 0.36, 0.07), materials.titaniumFrame, wallRibMats);

    // Recessed Glowing Warm-Amber Interior Inspection Window on South (+Z) facade
    const winX = 0.28;
    const winY = 0.14 + h * 0.56;
    const winZ = d * 0.5 - 0.02;
    addMesh(c, new THREE.BoxGeometry(1.78, 0.92, 0.16), materials.titaniumDark, {
      pos: [winX, winY, winZ],
    });
    addMesh(c, new THREE.PlaneGeometry(1.56, 0.7), materials.emissiveWarmCabin, {
      pos: [winX, winY, winZ + 0.04],
    });
    // Interior workbench/mullion silhouette bars inside window
    addMesh(c, new THREE.BoxGeometry(0.06, 0.72, 0.05), materials.titaniumDark, {
      pos: [winX, winY, winZ + 0.06],
    });
    addMesh(c, new THREE.BoxGeometry(1.58, 0.05, 0.05), materials.titaniumDark, {
      pos: [winX, winY - 0.18, winZ + 0.06],
    });
    addMesh(c, new THREE.PlaneGeometry(1.58, 0.72), materials.pressureGlass, {
      pos: [winX, winY, winZ + 0.09],
    });

    // Heavy bulkhead access door with wheel handle on South-West corner
    const doorX = -w * 0.5 + 0.82;
    addMesh(c, new THREE.BoxGeometry(0.92, 1.92, 0.1), materials.titaniumDark, {
      pos: [doorX, 1.15, winZ],
    });
    addMesh(c, new THREE.BoxGeometry(0.76, 1.76, 0.08), materials.hullGrey, {
      pos: [doorX, 1.15, winZ + 0.03],
    });
    addMesh(c, new THREE.TorusGeometry(0.14, 0.025, 6, 12), materials.industrialOrangeSolid, {
      pos: [doorX + 0.2, 1.15, winZ + 0.1],
    });
    // Rain/drip hood & green active LED over door
    addMesh(c, new THREE.BoxGeometry(1.06, 0.08, 0.26), materials.titaniumFrame, {
      pos: [doorX, 2.18, winZ + 0.1],
    });
    const statusLed = addMesh(c, new THREE.SphereGeometry(0.055, 8, 8), materials.emissiveGreenStatus, {
      pos: [doorX + 0.36, 2.26, winZ + 0.12],
    });
    animatedBeacons.push({ mesh: statusLed, phase: pos[0] * 0.3, speed: 2.0 });

    // Stenciled identification signage plaque on South upper fascia
    addMesh(c, new THREE.PlaneGeometry(1.75, 0.54), signMat, {
      pos: [winX, 0.14 + h - 0.38, winZ + 0.07],
    });

    // Exterior HVAC / Cooling Louver Unit with Spinning Exhaust Fan on West (-X) end
    const louverX = -w * 0.5 - 0.16;
    addMesh(c, new THREE.BoxGeometry(0.36, 1.38, 1.36), materials.titaniumDark, {
      pos: [louverX, 1.48, 0],
      castShadow: true,
    });
    const fanHub = new THREE.Group();
    fanHub.position.set(louverX - 0.19, 1.48, 0);
    for (let b = 0; b < 4; b++) {
      addMesh(fanHub, new THREE.BoxGeometry(0.03, 0.44, 0.11), materials.hullGrey, {
        rot: [(b / 4) * Math.PI * 2, 0, 0],
      });
    }
    c.add(fanHub);
    coolingFans.push(fanHub);
    // Protective louver slats over fan
    for (let ly = -0.45; ly <= 0.45; ly += 0.18) {
      addMesh(c, new THREE.BoxGeometry(0.04, 0.045, 1.18), materials.titaniumFrame, {
        pos: [louverX - 0.21, 1.48 + ly, 0],
      });
    }

    // Optional roof hydraulic accumulator bank & exterior console for HPU container
    if (hasAccumulators) {
      for (let i = 0; i < 4; i++) {
        const ax = -1.2 + i * 0.8;
        addMesh(c, new THREE.CylinderGeometry(0.22, 0.22, 1.05, 14), materials.hullWhiteClean, {
          pos: [ax, 0.14 + h + 0.58, -0.42],
          castShadow: true,
        });
        addMesh(c, new THREE.SphereGeometry(0.22, 12, 8), materials.industrialOrangeSolid, {
          pos: [ax, 0.14 + h + 1.1, -0.42],
        });
      }
      // Header pipe linking accumulators
      addMesh(c, new THREE.CylinderGeometry(0.06, 0.06, 2.9, 8), materials.chromeHydraulic, {
        pos: [0, 0.14 + h + 0.35, -0.15],
        rot: [0, 0, Math.PI * 0.5],
      });
      // Illuminated telemetry status display on East end
      addMesh(c, new THREE.BoxGeometry(0.14, 0.68, 1.08), materials.titaniumDark, {
        pos: [w * 0.5 + 0.05, 1.55, 0.2],
      });
      addMesh(c, new THREE.PlaneGeometry(0.92, 0.52), materials.consoleScreen, {
        pos: [w * 0.5 + 0.13, 1.55, 0.2],
        rot: [0, Math.PI * 0.5, 0],
      });
    }
    return c;
  }

  // Container 1: WORKSHOP-02 at (14.5, 0.4, -6.5)
  buildISOContainer({
    pos: [14.5, deckY, -6.5],
    yaw: 0.0,
    size: [4.6, 2.65, 2.5],
    bodyMat: materials.hullWhite,
    accentMat: materials.industrialOrange,
    signMat: workshopSignMat,
    hasAccumulators: false,
  });

  // Container 2: HYDRAULIC-PWR at (20.2, 0.4, -6.8)
  buildISOContainer({
    pos: [20.2, deckY, -6.8],
    yaw: -0.05,
    size: [4.5, 2.65, 2.5],
    bodyMat: materials.industrialOrange,
    accentMat: materials.titaniumDark,
    signMat: hpuSignMat,
    hasAccumulators: true,
  });

  // Warm Interior Workshop Bounce Light bathing the northern staging yard aisle
  const yardWarmLight = new THREE.PointLight(PALETTE.interiorAmber, 12, 14, 1.75);
  yardWarmLight.position.set(17.3, deckY + 1.9, -4.7);
  yardGroup.add(yardWarmLight);
  lights.push(yardWarmLight);
  lightEntries.push({ light: yardWarmLight, baseIntensity: 12, kind: 'interior' });

  // 5b. Giant Armored Umbilical Cable Reel Drum at (23.4, 0.4, -2.5) (clear of right crane rail at X=24.4!)
  const reelGroup = new THREE.Group();
  reelGroup.position.set(23.38, deckY, -2.5);
  reelGroup.name = 'ArmoredUmbilicalCableReel';
  yardGroup.add(reelGroup);

  // Welded steel skid base & twin A-frame bearing stands (drum axis along X; total X span ∈ [-0.52, +0.48])
  addMesh(reelGroup, new THREE.BoxGeometry(1.42, 0.18, 2.45), materials.titaniumDark, {
    pos: [-0.14, 0.09, 0],
    castShadow: true,
    receiveShadow: true,
  });
  addMesh(reelGroup, new THREE.BoxGeometry(1.46, 0.09, 2.48), materials.hazard, {
    pos: [-0.14, 0.05, 0],
  });
  for (const fx of [-0.5, 0.44]) {
    addStrut(reelGroup, [fx, 0.16, -0.92], [fx, 1.32, 0], 0.11, materials.titaniumFrame, { square: true, castShadow: true });
    addStrut(reelGroup, [fx, 0.16, 0.92], [fx, 1.32, 0], 0.11, materials.titaniumFrame, { square: true, castShadow: true });
    addMesh(reelGroup, new THREE.BoxGeometry(0.16, 0.34, 0.34), materials.industrialOrangeSolid, {
      pos: [fx, 1.32, 0],
    });
  }

  // Rotating drum hub with twin spoked flanges & wound black/orange subsea umbilical cable layers
  const reelDrum = new THREE.Group();
  reelDrum.position.set(-0.03, 1.32, 0);
  reelGroup.add(reelDrum);

  const flangeDiscGeo = new THREE.CylinderGeometry(1.08, 1.08, 0.08, 24);
  flangeDiscGeo.rotateZ(Math.PI * 0.5);
  const flangeRimGeo = new THREE.TorusGeometry(1.06, 0.055, 8, 28);
  flangeRimGeo.rotateY(Math.PI * 0.5);
  for (const sideX of [-0.38, 0.38]) {
    addMesh(reelDrum, flangeDiscGeo, materials.titaniumDark, { pos: [sideX, 0, 0], castShadow: true });
    addMesh(reelDrum, flangeRimGeo, materials.industrialOrangeSolid, { pos: [sideX, 0, 0] });
    for (let s = 0; s < 6; s++) {
      addMesh(reelDrum, new THREE.BoxGeometry(0.12, 2.02, 0.08), materials.titaniumFrame, {
        pos: [sideX, 0, 0],
        rot: [(s / 6) * Math.PI, 0, 0],
      });
    }
  }
  // Wound subsea cable layers (alternating thick armored rubber & high-vis orange umbilical turns)
  const cableCoilGeo = new THREE.TorusGeometry(0.84, 0.062, 8, 26);
  cableCoilGeo.rotateY(Math.PI * 0.5);
  for (let i = 0; i < 6; i++) {
    const cx = -0.3 + i * 0.12;
    addMesh(reelDrum, cableCoilGeo, i % 3 === 1 ? materials.industrialOrangeSolid : materials.rubberHose, {
      pos: [cx, 0, 0],
      castShadow: true,
    });
  }
  addMesh(reelDrum, new THREE.CylinderGeometry(0.76, 0.76, 0.72, 20), materials.rubberHose, {
    rot: [0, 0, Math.PI * 0.5],
  });

  // Hydraulic reel motor drive box mounted on West (-X) side (keeps East edge clean of right crane rail!)
  addMesh(reelGroup, new THREE.BoxGeometry(0.54, 0.72, 0.82), materials.hullGrey, {
    pos: [-0.88, 0.96, 0],
    castShadow: true,
  });
  addMesh(reelGroup, new THREE.CylinderGeometry(0.2, 0.2, 0.42, 12), materials.titaniumDark, {
    pos: [-0.62, 1.32, 0],
    rot: [0, 0, Math.PI * 0.5],
  });
  // Armored umbilical tail exiting bottom of reel onto deck conduit gland
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.08, 0.52, 0.72),
    new THREE.Vector3(-0.24, 0.24, 1.55),
    new THREE.Vector3(-0.68, 0.14, 2.45),
    new THREE.Vector3(-1.35, 0.1, 3.15),
  ]);
  addMesh(reelGroup, new THREE.TubeGeometry(tailCurve, 16, 0.072, 8, false), materials.rubberHose);

  // 5c. Spare Prefabricated Titanium Pipe Rack at (11.8, 0.4, -3.5) (clear of left rail at X = 10.2!)
  const pipeRackGroup = new THREE.Group();
  pipeRackGroup.position.set(11.82, deckY, -3.5);
  pipeRackGroup.name = 'PrefabricatedTitaniumPipeRack';
  yardGroup.add(pipeRackGroup);

  // 3 heavy welded steel H-frame pipe cradles spaced along Z
  for (const cz of [-1.45, 0, 1.45]) {
    addMesh(pipeRackGroup, new THREE.BoxGeometry(1.42, 0.12, 0.16), materials.titaniumDark, {
      pos: [0, 0.06, cz],
      receiveShadow: true,
    });
    for (const sx of [-0.64, 0.64]) {
      addMesh(pipeRackGroup, new THREE.BoxGeometry(0.11, 1.28, 0.14), materials.industrialOrangeSolid, {
        pos: [sx, 0.68, cz],
        castShadow: true,
      });
    }
    // Two horizontal tier bars
    addMesh(pipeRackGroup, new THREE.BoxGeometry(1.36, 0.1, 0.12), materials.titaniumFrame, {
      pos: [0, 0.34, cz],
    });
    addMesh(pipeRackGroup, new THREE.BoxGeometry(1.36, 0.1, 0.12), materials.titaniumFrame, {
      pos: [0, 0.84, cz],
    });
  }

  // 6 Prefabricated Flanged Titanium Subsea Pipes stacked in 2 neat tiers
  const pipeSpec = [
    [-0.36, 0.54], [0.0, 0.54], [0.36, 0.54],
    [-0.32, 1.04], [0.06, 1.04], [0.38, 1.04],
  ];
  const pipeGeo = new THREE.CylinderGeometry(0.135, 0.135, 3.85, 14);
  pipeGeo.rotateX(Math.PI * 0.5);
  const pipeFlangeGeo = new THREE.CylinderGeometry(0.195, 0.195, 0.07, 14);
  pipeFlangeGeo.rotateX(Math.PI * 0.5);
  const capGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.09, 12);
  capGeo.rotateX(Math.PI * 0.5);

  for (const [px, py] of pipeSpec) {
    addMesh(pipeRackGroup, pipeGeo, materials.hullGrey, {
      pos: [px, py, 0],
      castShadow: true,
      receiveShadow: true,
    });
    for (const ez of [-1.86, 1.86]) {
      addMesh(pipeRackGroup, pipeFlangeGeo, materials.titaniumDark, { pos: [px, py, ez] });
      addMesh(pipeRackGroup, capGeo, materials.industrialOrangeSolid, { pos: [px, py, ez + Math.sign(ez) * 0.06] });
    }
  }

  // Compact Hydraulic Power Pack Cabinet & Shield-Gas Cylinder Rack in staging yard
  const hpuPack = new THREE.Group();
  hpuPack.position.set(17.4, deckY, -3.45);
  yardGroup.add(hpuPack);
  addMesh(hpuPack, new THREE.BoxGeometry(1.65, 1.28, 0.96), materials.titaniumDark, {
    pos: [0, 0.64, 0],
    castShadow: true,
    receiveShadow: true,
  });
  addMesh(hpuPack, new THREE.BoxGeometry(1.7, 0.14, 1.02), materials.industrialOrange, {
    pos: [0, 1.32, 0],
  });
  addMesh(hpuPack, new THREE.PlaneGeometry(0.68, 0.42), materials.consoleScreen, {
    pos: [-0.36, 0.86, 0.49],
  });
  // 4 Vertical shield-gas bottles in adjacent protective cage
  const gasCage = new THREE.Group();
  gasCage.position.set(19.35, deckY, -3.4);
  yardGroup.add(gasCage);
  addMesh(gasCage, new THREE.BoxGeometry(1.12, 0.12, 1.12), materials.titaniumDark, { pos: [0, 0.06, 0] });
  for (const [bx, bz] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) {
    addMesh(gasCage, new THREE.CylinderGeometry(0.16, 0.16, 1.36, 12), materials.hullWhiteClean, {
      pos: [bx, 0.78, bz],
      castShadow: true,
    });
    addMesh(gasCage, new THREE.SphereGeometry(0.16, 10, 8), materials.industrialOrangeSolid, {
      pos: [bx, 1.46, bz],
    });
    // Corner cage bars
    addMesh(gasCage, new THREE.BoxGeometry(0.05, 1.62, 0.05), materials.titaniumFrame, {
      pos: [bx * 2.0, 0.86, bz * 2.0],
    });
  }

  // 5d. 2 Tall Perimeter Floodlight Towers at NE (25.5, 0.4, -8.8) & SE (25.5, 0.4, 13.0)
  function buildFloodlightTower({ pos, height, targetPos }) {
    const tower = new THREE.Group();
    tower.position.set(pos[0], pos[1], pos[2]);
    yardGroup.add(tower);

    // Heavy bolted pedestal & hazard base collar
    addMesh(tower, new THREE.CylinderGeometry(0.46, 0.58, 0.62, 8), materials.titaniumDark, {
      pos: [0, 0.31, 0],
      castShadow: true,
      receiveShadow: true,
    });
    addMesh(tower, new THREE.CylinderGeometry(0.5, 0.52, 0.16, 8), materials.hazard, {
      pos: [0, 0.56, 0],
    });

    // Tapered 4-post open-lattice slender steel mast
    const bR = 0.34;
    const tR = 0.16;
    const tc = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const [sx, sz] of tc) {
      addStrut(tower, [sx * bR, 0.58, sz * bR], [sx * tR, height, sz * tR], 0.042, materials.titaniumFrame, {
        castShadow: true,
      });
    }
    const segs = 5;
    for (let s = 0; s < segs; s++) {
      const f0 = s / segs;
      const f1 = (s + 1) / segs;
      const y0 = 0.6 + f0 * (height - 0.6);
      const y1 = 0.6 + f1 * (height - 0.6);
      const r0 = bR + (tR - bR) * f0;
      const r1 = bR + (tR - bR) * f1;
      for (let k = 0; k < 4; k++) {
        const a = tc[k];
        const b = tc[(k + 1) % 4];
        addStrut(tower, [a[0] * r0, y0, a[1] * r0], [b[0] * r1, y1, b[1] * r1], 0.022, materials.titaniumDark);
        addStrut(tower, [a[0] * r1, y1, a[1] * r1], [b[0] * r1, y1, b[1] * r1], 0.026, materials.titaniumDark);
      }
    }

    // Mid-height electrical junction cabinet
    addMesh(tower, new THREE.BoxGeometry(0.36, 0.52, 0.32), materials.hullGrey, {
      pos: [0, 1.85, 0.28],
    });

    // Top luminaire crown crossbar + warning strobe
    addMesh(tower, new THREE.BoxGeometry(1.18, 0.16, 0.36), materials.industrialOrange, {
      pos: [0, height + 0.08, 0],
      castShadow: true,
    });
    const tBeacon = addMesh(tower, new THREE.SphereGeometry(0.11, 10, 10), beaconAmberMat, {
      pos: [0, height + 0.42, 0],
    });
    animatedBeacons.push({ mesh: tBeacon, phase: pos[2] * 0.2, speed: 3.0 });
    alertStrobes.push(tBeacon);

    // Twin stadium-style subsea floodlight heads with cool-white volumetric cones
    const localTarget = [targetPos[0] - pos[0], targetPos[1] - pos[1], targetPos[2] - pos[2]];
    for (const ox of [-0.36, 0.36]) {
      addFloodlightUnit(tower, {
        pos: [ox, height - 0.06, 0],
        targetPos: localTarget,
        materials,
        beamMaterials,
        lights,
        lightEntries,
        scale: 0.95,
        beamOpts: {
          topRadius: 0.2,
          bottomRadius: 3.6,
          length: 16.5,
          color: PALETTE.searchlightBeam,
          opacity: 0.16,
          power: 2.25,
        },
      });
    }
    return tower;
  }

  // NE Tower at (25.5, 0.4, -8.8) illuminating northern staging yard & crane rails
  buildFloodlightTower({
    pos: [25.5, deckY, -8.8],
    height: 8.8,
    targetPos: [17.8, deckY + 0.5, -4.6],
  });

  // SE Deck Corner Low-Profile Floodlight Stanchion tucked clear of CAM-03 lower frame!
  buildFloodlightTower({
    pos: [25.6, deckY, 10.4],
    height: 2.15,
    targetPos: [17.8, -0.8, 6.4],
  });

  // =========================================================================
  // 6. INTERACTIVE STATE & CONTINUOUS ANIMATION LOOP
  // =========================================================================
  let constructionActive = true;
  let weldBurstTimer = 0;
  let craneCycleTime = 1.6; // Start near active lowering alignment over excavation pit for instant visual drama!
  let craneZ = dropCfg.z;
  let trolleyX = dropCfg.x;
  let spreaderY = 2.6;
  let prevSpreaderY = spreaderY;
  let drillRpm = 68;
  let arm1ArcStrength = 0;
  let arm2ArcStrength = 0;
  let activePhaseLabel = 'LOWERING';
  let sparkEmitAccum1 = 0;
  let sparkEmitAccum2 = 0;
  let bubbleEmitAccum1 = 0;
  let bubbleEmitAccum2 = 0;

  function setConstructionActive(active) {
    constructionActive = Boolean(active);
  }

  function triggerWeldingBurst() {
    weldBurstTimer = 4.2;
  }

  function getState() {
    return {
      constructionActive,
      weldingBurstActive: weldBurstTimer > 0,
      craneZ: Number(craneZ.toFixed(2)),
      trolleyX: Number(trolleyX.toFixed(2)),
      hoistY: Number(spreaderY.toFixed(2)),
      drillRpm: Math.round(drillRpm),
      arm1Welding: arm1ArcStrength > 0.2,
      arm2Welding: arm2ArcStrength > 0.2,
      phase: constructionActive ? activePhaseLabel : 'STANDBY',
    };
  }

  function smooth01(x) {
    const t = clamp(x, 0, 1);
    return t * t * (3 - 2 * t);
  }

  function update(time, dt, lightingState = {}) {
    const safeDt = clamp(dt || 0.016, 0.001, 0.05);
    const searchlightMult = lightingState.searchlightMult ?? 1.0;
    const interiorMult = lightingState.interiorMult ?? 1.0;
    const alertFlash = Boolean(lightingState.alertFlash);

    if (weldBurstTimer > 0) {
      weldBurstTimer = Math.max(0, weldBurstTimer - safeDt);
    }

    // --- 6a. Overhead Gantry Crane Kinematics (Bridge Z, Trolley X, 4-Cable Hoist Y, Winch Drums) ---
    let targetZ = dropCfg.z;
    let targetX = dropCfg.x;
    let targetSpreaderY = 4.55;

    if (constructionActive) {
      const cycleDur = 28.0;
      craneCycleTime = (craneCycleTime + safeDt) % cycleDur;
      const p = craneCycleTime / cycleDur;

      if (p < 0.22) {
        // Precision lowering down into pit toward collector socket
        const f = smooth01(p / 0.22);
        targetZ = dropCfg.z;
        targetX = dropCfg.x;
        targetSpreaderY = 5.4 - f * 3.15; // 5.4 -> 2.25 (junction bottom reaches Y ≈ -0.45 right over socket!)
        activePhaseLabel = 'LOWERING';
      } else if (p < 0.54) {
        // Hold & micro-align while Arm 1 welds lower docking flange
        const sub = (p - 0.22) / 0.32;
        targetZ = dropCfg.z + Math.sin(sub * Math.PI * 2) * 0.08;
        targetX = dropCfg.x + Math.cos(sub * Math.PI * 2) * 0.06;
        targetSpreaderY = 2.25 + Math.sin(sub * Math.PI * 4) * 0.14;
        activePhaseLabel = 'ALIGNING';
      } else if (p < 0.74) {
        // Lift & translate North along rails to staging check zone
        const f = smooth01((p - 0.54) / 0.2);
        const liftF = smooth01((p - 0.54) / 0.12);
        const transF = smooth01((p - 0.62) / 0.12);
        targetSpreaderY = 2.25 + liftF * 3.65; // up to 5.9
        targetZ = dropCfg.z - transF * 3.2; // 4.4 -> 1.2 (clear of staging containers & cable reel!)
        targetX = dropCfg.x + transF * 1.05; // 15.2 -> 16.25
        activePhaseLabel = 'HOISTING';
      } else {
        // Return smoothly over excavation pit drop zone
        const f = smooth01((p - 0.74) / 0.26);
        targetZ = (dropCfg.z - 3.2) + f * 3.2;
        targetX = (dropCfg.x + 1.05) - f * 1.05;
        targetSpreaderY = 5.9 - f * 0.5;
        activePhaseLabel = 'POSITIONING';
      }
    } else {
      // Idle / ambient precision micro-positioning over excavation pit
      targetZ = dropCfg.z - 0.35 + Math.sin(time * 0.22) * 0.55;
      targetX = dropCfg.x + Math.sin(time * 0.31 + 0.8) * 0.42;
      targetSpreaderY = 3.85 + Math.sin(time * 0.38) * 0.55;
      activePhaseLabel = 'STANDBY';
    }

    const lerpRate = 1 - Math.exp(-safeDt * 2.8);
    craneZ += (targetZ - craneZ) * lerpRate;
    trolleyX += (targetX - trolleyX) * lerpRate;
    prevSpreaderY = spreaderY;
    spreaderY += (targetSpreaderY - spreaderY) * lerpRate;

    gantryBridge.position.z = craneZ;
    trolleyGroup.position.x = trolleyX;

    const trolleyWorldY = girderBottomY + 0.55; // 14.25
    const relSpreaderY = spreaderY - trolleyWorldY;
    spreaderGroup.position.y = relSpreaderY;

    // Gentle realistic underwater pendulum damping sway on hoisted payload
    const hoistVelY = (spreaderY - prevSpreaderY) / safeDt;
    spreaderGroup.rotation.z = Math.sin(time * 0.85) * 0.018 + clamp((targetX - trolleyX) * 0.03, -0.05, 0.05);
    spreaderGroup.rotation.x = Math.cos(time * 0.72) * 0.015 - clamp((targetZ - craneZ) * 0.025, -0.05, 0.05);

    // Rotate winch cable drums proportionally to hoist velocity
    const drumSpin = hoistVelY * safeDt * 3.6 + (constructionActive ? 0.15 * safeDt : 0);
    for (const drum of winchDrums) {
      drum.rotation.x += drumSpin;
    }

    // Dynamically stretch all 4 vertical steel hoist cables between trolley sheaves & spreader padeyes
    const cableTopY = -0.24; // Local to trolleyGroup
    const cableBotY = relSpreaderY + 0.64;
    const cableLen = Math.max(0.5, cableTopY - cableBotY);
    const cableMidY = (cableTopY + cableBotY) * 0.5;
    for (const c of hoistCables) {
      c.mesh.position.y = cableMidY;
      c.mesh.scale.y = cableLen;
    }

    // --- 6b. Deep-Core Drilling Derrick Animation (Spinning Drill String, Top Drive, Crown Sheave, Silt/Bubble Plume) ---
    const targetRpm = constructionActive ? 86 : 36;
    drillRpm += (targetRpm - drillRpm) * (1 - Math.exp(-safeDt * 2.0));
    const drillOmega = (drillRpm / 60) * Math.PI * 2;
    drillStringGroup.rotation.y += drillOmega * safeDt;
    rotaryInner.rotation.y += drillOmega * 0.75 * safeDt;

    const tdY = 6.25 + Math.sin(time * (constructionActive ? 0.52 : 0.22)) * (constructionActive ? 0.82 : 0.3);
    topDriveGroup.position.y = tdY;
    crownSheave.rotation.z = Math.sin(time * (constructionActive ? 0.52 : 0.22)) * 2.6;

    const dCableTop = mastH + 0.82;
    const dCableBot = tdY + 0.9;
    const dCableLen = Math.max(0.5, dCableTop - dCableBot);
    for (const dc of drillHoistCables) {
      dc.position.y = (dCableTop + dCableBot) * 0.5;
      dc.scale.y = dCableLen;
    }

    // Animate Seabed Sediment Silt Cloud & Rising Micro-Bubbles around Drill Borehole
    const plumeActivity = constructionActive ? 1.35 : 0.72;
    const sPosArr = siltGeo.attributes.position.array;
    const sColArr = siltGeo.attributes.color.array;
    for (let i = 0; i < siltCount; i++) {
      const p = siltData[i];
      p.age += (safeDt * plumeActivity) / p.life;
      if (p.age >= 1) {
        p.age -= 1;
        p.angle = plumeRand() * Math.PI * 2;
      }
      const f = p.age;
      const rad = 0.25 + f * p.speedR * 2.15 * plumeActivity;
      const ang = p.angle + f * p.swirl * 2.2;
      sPosArr[i * 3] = drillCfg.x + Math.cos(ang) * rad;
      sPosArr[i * 3 + 1] = pit.floorY + 0.14 + f * p.speedY * 2.6 * plumeActivity;
      sPosArr[i * 3 + 2] = drillCfg.z + Math.sin(ang) * rad;

      const fade = Math.sin(f * Math.PI) * (constructionActive ? 0.9 : 0.58);
      sColArr[i * 3] = 0.28 * fade;
      sColArr[i * 3 + 1] = 0.48 * fade;
      sColArr[i * 3 + 2] = 0.56 * fade;
    }
    siltGeo.attributes.position.needsUpdate = true;
    siltGeo.attributes.color.needsUpdate = true;

    const bPosArr = dbGeo.attributes.position.array;
    const bColArr = dbGeo.attributes.color.array;
    for (let i = 0; i < drillBubbleCount; i++) {
      const b = dbData[i];
      b.age += (safeDt * plumeActivity) / b.life;
      if (b.age >= 1) b.age -= 1;
      const f = b.age;
      const y = pit.floorY + 0.18 + f * b.speedY * 3.1 * plumeActivity;
      const wobble = Math.sin(time * b.wobbleFreq + b.angle) * 0.22;
      const rad = b.radius + f * 0.65;
      bPosArr[i * 3] = drillCfg.x + Math.cos(b.angle + f * 1.4) * rad + wobble;
      bPosArr[i * 3 + 1] = y;
      bPosArr[i * 3 + 2] = drillCfg.z + Math.sin(b.angle + f * 1.4) * rad;

      const fade = Math.sin(f * Math.PI) * (constructionActive ? 1.0 : 0.65);
      bColArr[i * 3] = 0.62 * fade;
      bColArr[i * 3 + 1] = 0.92 * fade;
      bColArr[i * 3 + 2] = 1.0 * fade;
    }
    dbGeo.attributes.position.needsUpdate = true;
    dbGeo.attributes.color.needsUpdate = true;

    // --- 6c. Dual Articulated Robotic Arms (IK Tracking + Hydraulic Pistons + Plasma Welding VFX) ---
    // Arm 1: welds lowered Junction Cylinder West flange when payload is near pit, else welds Pit Caisson Rim!
    const payloadWorldY = spreaderY - 1.35; // Center of cylinder
    const payloadNearArm1 = Math.abs(craneZ - dropCfg.z) < 1.15 && payloadWorldY < 2.2;
    let a1tx, a1ty, a1tz, a1ToolPitch;
    if (payloadNearArm1) {
      const seamAng = Math.PI + Math.sin(time * 0.95) * 0.52;
      a1tx = trolleyX + Math.cos(seamAng) * 1.02;
      a1tz = craneZ + Math.sin(seamAng) * 1.02;
      a1ty = clamp(payloadWorldY - 0.88 + Math.cos(time * 1.4) * 0.08, -0.8, 1.8);
      a1ToolPitch = -0.35;
    } else {
      // Weld & reinforce West pit caisson retaining flange near (14.2, -0.35, 5.2)
      const sweep = Math.sin(time * 0.65);
      a1tx = 14.32 + Math.cos(time * 0.45) * 0.14;
      a1ty = -0.25 + Math.sin(time * 1.1) * 0.16;
      a1tz = 5.18 + sweep * 0.58;
      a1ToolPitch = -0.58;
    }
    const tip1 = arm1.aimAtWorldTarget(a1tx, a1ty, a1tz, a1ToolPitch);

    // Arm 2: inspects, clamps & tack-welds Drill Cantilever Steel Strut / SE Pit Caisson Rim
    const a2Sweep = Math.sin(time * 0.72 + 1.1);
    const a2tx = 17.55 + a2Sweep * 0.48;
    const a2ty = 0.05 + Math.sin(time * 1.05 + 0.4) * 0.24;
    const a2tz = 8.48 - a2Sweep * 0.28;
    const tip2 = arm2.aimAtWorldTarget(a2tx, a2ty, a2tz, -0.42);

    // Animate Arm 2 hydraulic gripper jaws clamping gently
    if (arm2.gripperJawL && arm2.gripperJawR) {
      const clampAmt = 0.08 + Math.sin(time * 1.8) * 0.05;
      arm2.gripperJawL.rotation.y = -clampAmt;
      arm2.gripperJawR.rotation.y = clampAmt;
    }

    // Welding Arc Duty Cycles (alive in ambient mode, full intensity in constructionActive or triggerWeldingBurst!)
    const burstActive = weldBurstTimer > 0;
    const burstBoost = burstActive ? 1.55 : 1.0;

    const a1Duty = burstActive || constructionActive ? 1.0 : ((time % 5.4) < 3.4 ? 1.0 : 0.0);
    const a2Duty = burstActive
      ? 1.0
      : constructionActive
        ? ((time + 1.2) % 4.6) < 3.4 ? 1.0 : 0.15
        : ((time + 2.6) % 5.8) < 2.5 ? 0.9 : 0.0;

    // Realistic sharp high-frequency plasma arc flicker
    const flicker1 = 0.55 + 0.45 * Math.abs(Math.sin(time * 47.0) * Math.cos(time * 83.0) + 0.35 * Math.sin(time * 131.0));
    const flicker2 = 0.52 + 0.48 * Math.abs(Math.sin(time * 53.0 + 1.4) * Math.cos(time * 91.0) + 0.3 * Math.sin(time * 119.0));

    arm1ArcStrength = a1Duty * clamp(flicker1, 0.25, 1.35) * burstBoost;
    arm2ArcStrength = a2Duty * clamp(flicker2, 0.25, 1.35) * burstBoost;

    // Position & modulate welding arc lights + core sprites
    arm1.weldLight.position.copy(tip1);
    arm1.weldLight.intensity = arm1.lightIntensity * arm1ArcStrength * (0.75 + 0.25 * searchlightMult);
    arm1.arcOuterSprite.position.copy(tip1);
    arm1.arcCoreSprite.position.copy(tip1);
    const s1 = (0.72 + 0.58 * arm1ArcStrength) * (a1Duty > 0.05 ? 1 : 0);
    arm1.arcOuterSprite.scale.set(s1 * 1.45, s1 * 1.45, 1);
    arm1.arcOuterSprite.material.opacity = clamp(arm1ArcStrength * 0.88, 0, 1);
    arm1.arcCoreSprite.scale.set(s1 * 0.58, s1 * 0.58, 1);
    arm1.arcCoreSprite.material.opacity = clamp(arm1ArcStrength * 1.0, 0, 1);

    arm2.weldLight.position.copy(tip2);
    arm2.weldLight.intensity = arm2.lightIntensity * arm2ArcStrength * (0.75 + 0.25 * searchlightMult);
    arm2.arcOuterSprite.position.copy(tip2);
    arm2.arcCoreSprite.position.copy(tip2);
    const s2 = (0.62 + 0.52 * arm2ArcStrength) * (a2Duty > 0.05 ? 1 : 0);
    arm2.arcOuterSprite.scale.set(s2 * 1.3, s2 * 1.3, 1);
    arm2.arcOuterSprite.material.opacity = clamp(arm2ArcStrength * 0.82, 0, 1);
    arm2.arcCoreSprite.scale.set(s2 * 0.5, s2 * 0.5, 1);
    arm2.arcCoreSprite.material.opacity = clamp(arm2ArcStrength * 0.95, 0, 1);

    // Emit ballistic underwater glowing sparks & rising gas bubbles from active torch tips
    if (a1Duty > 0.1) {
      sparkEmitAccum1 += safeDt * (constructionActive || burstActive ? 145 : 85) * burstBoost;
      while (sparkEmitAccum1 >= 1) {
        sparkEmitAccum1 -= 1;
        spawnSpark(tip1, burstActive ? 1.28 : 1.0);
      }
      bubbleEmitAccum1 += safeDt * (constructionActive || burstActive ? 34 : 18);
      while (bubbleEmitAccum1 >= 1) {
        bubbleEmitAccum1 -= 1;
        spawnWeldBubble(tip1);
      }
    }
    if (a2Duty > 0.1) {
      sparkEmitAccum2 += safeDt * (constructionActive || burstActive ? 95 : 52) * burstBoost;
      while (sparkEmitAccum2 >= 1) {
        sparkEmitAccum2 -= 1;
        spawnSpark(tip2, burstActive ? 1.18 : 0.92);
      }
      bubbleEmitAccum2 += safeDt * (constructionActive || burstActive ? 24 : 12);
      while (bubbleEmitAccum2 >= 1) {
        bubbleEmitAccum2 -= 1;
        spawnWeldBubble(tip2);
      }
    }

    // Integrate ballistic sparks (strong underwater fluid drag + gentle upward thermal curl + thermal color cooling)
    const spPos = sparkGeo.attributes.position.array;
    const spCol = sparkGeo.attributes.color.array;
    const drag = Math.exp(-safeDt * 3.1);
    for (let i = 0; i < sparkCount; i++) {
      const p = sparkPool[i];
      if (!p.active) continue;
      p.age += safeDt / p.life;
      if (p.age >= 1) {
        p.active = false;
        spPos[i * 3 + 1] = -99;
        spCol[i * 3] = 0;
        spCol[i * 3 + 1] = 0;
        spCol[i * 3 + 2] = 0;
        continue;
      }
      p.vx *= drag;
      p.vz *= drag;
      // Initially ballistic, then curls gently upward as hot plasma gases rise underwater
      p.vy = p.vy * drag + (2.6 * p.age - 0.85) * safeDt;
      p.x += p.vx * safeDt;
      p.y += p.vy * safeDt;
      p.z += p.vz * safeDt;

      spPos[i * 3] = p.x;
      spPos[i * 3 + 1] = p.y;
      spPos[i * 3 + 2] = p.z;

      const cool = 1 - p.age;
      // White-cyan ignition -> scorching orange-amber -> deep fading ember
      spCol[i * 3] = clamp(cool * 1.4, 0, 1);
      spCol[i * 3 + 1] = clamp(cool * cool * 1.15, 0, 1);
      spCol[i * 3 + 2] = clamp(Math.pow(cool, 3.2) * 0.95, 0, 1);
    }
    sparkGeo.attributes.position.needsUpdate = true;
    sparkGeo.attributes.color.needsUpdate = true;

    // Integrate rising welding gas bubble stream
    const wbPos = wbGeo.attributes.position.array;
    const wbCol = wbGeo.attributes.color.array;
    for (let i = 0; i < weldBubbleCount; i++) {
      const b = wbPool[i];
      if (!b.active) continue;
      b.age += safeDt / b.life;
      if (b.age >= 1) {
        b.active = false;
        wbPos[i * 3 + 1] = -99;
        wbCol[i * 3] = 0;
        wbCol[i * 3 + 1] = 0;
        wbCol[i * 3 + 2] = 0;
        continue;
      }
      b.x += (b.vx + Math.sin(time * 4.2 + b.phase) * 0.25) * safeDt;
      b.y += b.vy * safeDt;
      b.z += (b.vz + Math.cos(time * 3.7 + b.phase) * 0.25) * safeDt;

      wbPos[i * 3] = b.x;
      wbPos[i * 3 + 1] = b.y;
      wbPos[i * 3 + 2] = b.z;

      const fade = Math.sin(b.age * Math.PI);
      wbCol[i * 3] = 0.65 * fade;
      wbCol[i * 3 + 1] = 0.94 * fade;
      wbCol[i * 3 + 2] = 1.0 * fade;
    }
    wbGeo.attributes.position.needsUpdate = true;
    wbGeo.attributes.color.needsUpdate = true;

    // --- 6d. Staging Yard Fans, Reel Micro-Tension, Beacons, Geothermal Glow & Lighting Mode Sync ---
    for (const fan of coolingFans) {
      fan.rotation.x += safeDt * 6.5;
    }
    reelDrum.rotation.x += safeDt * (constructionActive ? 0.18 : 0.03);

    // Subtle geothermal mineral-core breathing glow in pit floor
    geothermalVeinMat.emissiveIntensity = 1.25 + Math.sin(time * 1.45) * 0.35;

    // Beacon & Alert Strobe modulation
    const alertPulse = alertFlash ? 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(time * 8.5)) : 1.0;
    beaconAlertMat.emissiveIntensity = alertFlash ? 1.2 + alertPulse * 3.8 : 2.2;
    beaconAmberMat.emissiveIntensity = 1.8 + 1.1 * (0.5 + 0.5 * Math.sin(time * 3.4));
    for (const b of animatedBeacons) {
      const pulse = 0.72 + 0.28 * Math.sin(time * b.speed + b.phase);
      b.mesh.scale.setScalar(0.88 + 0.22 * pulse);
    }
    if (alertFlash) {
      for (const s of alertStrobes) {
        const p = 0.85 + 0.45 * Math.abs(Math.sin(time * 8.5));
        s.scale.setScalar(p);
      }
    }

    // Update all volumetric light beam & caustic shaders
    for (const bm of beamMaterials) {
      if (bm.uniforms?.uTime) bm.uniforms.uTime.value = time;
      if (bm.uniforms?.uIntensity) bm.uniforms.uIntensity.value = searchlightMult;
    }

    // Modulate non-welding real lights smoothly with lightingState
    for (const entry of lightEntries) {
      if (entry.kind === 'searchlight') {
        entry.light.intensity = entry.baseIntensity * searchlightMult;
      } else if (entry.kind === 'pit') {
        entry.light.intensity = entry.baseIntensity * (0.65 + 0.35 * searchlightMult);
      } else if (entry.kind === 'interior') {
        entry.light.intensity = entry.baseIntensity * interiorMult;
      }
    }
  }

  // Run one initial pose tick at t = 0 so every dynamic cable, hydraulic piston & IK arm is crisp before first render!
  update(0, 0.016, {});

  return {
    group,
    update,
    setConstructionActive,
    triggerWeldingBurst,
    getState,
    lights,
    beamMaterials,
  };
}
