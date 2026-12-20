import * as THREE from 'three';
import { PALETTE, PADS, getTerrainHeight } from '../config.js';
import { createStencilDecalTexture } from '../textures.js';
import { createVolumetricBeamMesh } from '../shaders.js';

/**
 * ABYSSAL STATION IX — Central Command & Research Main Base Module (Pad A)
 * Museum-grade procedural 3D subsea architecture with:
 *  1. Heavy octagonal foundation plinth, under-deck ballast manifold & 8 splayed hydraulic pilings
 *  2. Exterior grating catwalk ring, double handrails, access stairs & perimeter deck marker LEDs
 *  3. Two-tier armored command core with exo-ribs, blast doors, heat-exchangers, gas racks & warm slits
 *  4. Multi-ribbed geodesic pressure glass dome with fully modeled illuminated command interior & rotating hologram
 *  5. West Crew Habitat pressurized cylinder (HAB-01 // CREW) with portholes, dorsal catwalk & A-frame cradles
 *  6. North-East Deep-Sea Research Laboratory (LAB-02 // BIO-GEO) with cool bio-bays & Niskin rosette rack
 *  7. Tapered 4-leg truss communications spire, rotating sonar dish, counter-rotating radar & dual sweeping searchlights
 *  8. Three grounded pressurized transfer corridors connecting Pad B, Pad C, and Pad E
 */

const _up = new THREE.Vector3(0, 1, 0);
const _tmpDir = new THREE.Vector3();
const _tmpMid = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();

function setShadow(obj, cast = true, receive = true) {
  obj.castShadow = cast;
  obj.receiveShadow = receive;
  return obj;
}

/**
 * Creates a point-to-point structural cylinder/tube between p1 and p2 in parent space.
 */
function addTube(parent, p1, p2, radius, material, radialSegs = 8, castShadow = false, receiveShadow = true) {
  _tmpDir.subVectors(p2, p1);
  const len = _tmpDir.length();
  if (len < 1e-4) return null;
  const geo = new THREE.CylinderGeometry(radius, radius, len, radialSegs);
  const mesh = new THREE.Mesh(geo, material);
  _tmpMid.addVectors(p1, p2).multiplyScalar(0.5);
  mesh.position.copy(_tmpMid);
  _tmpQuat.setFromUnitVectors(_up, _tmpDir.normalize());
  mesh.quaternion.copy(_tmpQuat);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

/**
 * Creates a point-to-point rectangular structural box beam between p1 and p2.
 * Always aligns local +X strictly horizontally (width) and local +Y in the vertical plane (height),
 * so stringers, kickplates, gussets, and cantilever brackets maintain crisp orientation at any azimuth!
 */
function addBoxBeam(parent, p1, p2, width, height, material, castShadow = true, receiveShadow = true) {
  _tmpDir.subVectors(p2, p1);
  const len = _tmpDir.length();
  if (len < 1e-4) return null;
  _tmpMid.addVectors(p1, p2).multiplyScalar(0.5);

  const dirNorm = _tmpDir.clone().normalize();
  let mesh;
  if (Math.abs(dirNorm.y) > 0.999) {
    mesh = new THREE.Mesh(new THREE.BoxGeometry(width, len, height), material);
    mesh.position.copy(_tmpMid);
  } else {
    mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, len), material);
    mesh.position.copy(_tmpMid);
    mesh.lookAt(p2);
  }
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

/**
 * Plants a terrain-grounded vertical piling column at exact world (wx, wz),
 * extending at least embedDepth (default 1.6m) beneath getTerrainHeight(wx, wz)
 * with a heavy bevelled rock-anchor footpad right at terrain elevation.
 */
function addGroundedPiling(parent, wx, wz, topY, radius, materials, {
  embedDepth = 1.6,
  castShadow = true,
  footScale = 1.0,
} = {}) {
  const ty = getTerrainHeight(wx, wz);
  const botY = ty - embedDepth;
  const height = Math.max(0.4, topY - botY);

  // Main cylindrical column
  const col = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.12, height, 10), materials.titaniumDark),
    castShadow,
    true
  );
  col.position.set(wx, botY + height * 0.5, wz);
  parent.add(col);

  // Concrete / basalt anchor caisson sunk below terrain surface
  const caissonH = embedDepth + 0.34;
  const caisson = setShadow(
    new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 2.15 * footScale, radius * 2.55 * footScale, caissonH, 8),
      materials.plinthSlate
    ),
    castShadow,
    true
  );
  caisson.position.set(wx, ty - embedDepth + caissonH * 0.5, wz);
  parent.add(caisson);

  // Bolted titanium base flange collar just above terrain
  const flange = setShadow(
    new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 1.65 * footScale, radius * 1.95 * footScale, 0.18, 8),
      materials.titaniumFrame
    ),
    false,
    true
  );
  flange.position.set(wx, ty + 0.38, wz);
  parent.add(flange);

  // Upper mounting collar
  const topCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 1.42, radius * 1.32, 0.2, 8),
    materials.titaniumFrame
  );
  topCollar.position.set(wx, topY - 0.12, wz);
  parent.add(topCollar);

  return ty;
}

/**
 * Renders many point-to-point structural struts of uniform radius & material as a single InstancedMesh!
 */
function addInstancedTubes(parent, pairs, radius, material, radialSegs = 6, castShadow = false) {
  if (!pairs.length) return null;
  const geo = new THREE.CylinderGeometry(radius, radius, 1.0, radialSegs);
  const inst = new THREE.InstancedMesh(geo, material, pairs.length);
  const m = new THREE.Matrix4();
  const s = new THREE.Vector3();
  for (let i = 0; i < pairs.length; i++) {
    const [p1, p2] = pairs[i];
    _tmpDir.subVectors(p2, p1);
    const len = _tmpDir.length();
    _tmpMid.addVectors(p1, p2).multiplyScalar(0.5);
    _tmpQuat.setFromUnitVectors(_up, _tmpDir.normalize());
    s.set(1, len, 1);
    m.compose(_tmpMid, _tmpQuat, s);
    inst.setMatrixAt(i, m);
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.castShadow = castShadow;
  inst.receiveShadow = true;
  parent.add(inst);
  return inst;
}

/**
 * Adds a sleek circular double-rail industrial handrail ring using continuous TorusGeometry
 * and a single InstancedMesh for all perimeter stanchions (only 3 draw calls total!).
 */
function addCircularHandrail(parent, radius, baseY, height, stanchionCount, materials) {
  for (const hFrac of [0.52, 1.0]) {
    const rail = new THREE.Mesh(
      new THREE.TorusGeometry(radius, hFrac === 1.0 ? 0.03 : 0.02, 6, 40),
      materials.titaniumFrame
    );
    rail.rotation.x = Math.PI * 0.5;
    rail.position.y = baseY + height * hFrac;
    parent.add(rail);
  }

  const postGeo = new THREE.CylinderGeometry(0.024, 0.024, height, 6);
  const posts = new THREE.InstancedMesh(postGeo, materials.titaniumDark, stanchionCount);
  const m = new THREE.Matrix4();
  for (let i = 0; i < stanchionCount; i++) {
    const a = (i / stanchionCount) * Math.PI * 2;
    m.makeTranslation(Math.cos(a) * radius, baseY + height * 0.5, Math.sin(a) * radius);
    posts.setMatrixAt(i, m);
  }
  posts.instanceMatrix.needsUpdate = true;
  parent.add(posts);
}

/**
 * Builds a heavy A-frame titanium cradle bent under a horizontal cylindrical hull.
 * Both legs query exact getTerrainHeight(wx, wz) at their splayed foot positions
 * and embed 1.6m below the seabed rock.
 */
function addGroundedAFrameCradle(parent, worldCenter, perpXZ, hullRadius, materials, name = 'HullCradle') {
  const cradleGroup = new THREE.Group();
  cradleGroup.name = name;
  parent.add(cradleGroup);
  const targetParent = cradleGroup;
  const cx = worldCenter.x;
  const cy = worldCenter.y;
  const cz = worldCenter.z;
  const px = perpXZ.x;
  const pz = perpXZ.z;

  const shoulderSpan = hullRadius * 0.86;
  const footSpan = hullRadius * 1.28;
  const shoulderY = cy - hullRadius * 0.62;

  const leftShoulder = new THREE.Vector3(cx - px * shoulderSpan, shoulderY, cz - pz * shoulderSpan);
  const rightShoulder = new THREE.Vector3(cx + px * shoulderSpan, shoulderY, cz + pz * shoulderSpan);

  const lfx = cx - px * footSpan;
  const lfz = cz - pz * footSpan;
  const rfx = cx + px * footSpan;
  const rfz = cz + pz * footSpan;

  const lty = getTerrainHeight(lfx, lfz);
  const rty = getTerrainHeight(rfx, rfz);

  const leftFoot = new THREE.Vector3(lfx, lty + 0.25, lfz);
  const rightFoot = new THREE.Vector3(rfx, rty + 0.25, rfz);

  // Splayed A-frame steel legs
  addBoxBeam(targetParent, leftShoulder, leftFoot, 0.26, 0.28, materials.titaniumDark, true, true);
  addBoxBeam(targetParent, rightShoulder, rightFoot, 0.26, 0.28, materials.titaniumDark, true, true);

  // Grounded deep rock anchor pedestals beneath each foot (1.65m embed!)
  for (const [fx, fz, ty] of [[lfx, lfz, lty], [rfx, rfz, rty]]) {
    const padH = 1.95;
    const pad = setShadow(
      new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.58, padH, 8), materials.plinthSlate),
      true,
      true
    );
    pad.position.set(fx, ty - 1.65 + padH * 0.5, fz);
    targetParent.add(pad);

    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.56), materials.titaniumFrame);
    shoe.position.set(fx, ty + 0.34, fz);
    targetParent.add(shoe);

    const orangeCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.12, 8), materials.industrialOrangeSolid);
    orangeCollar.position.set(fx, ty + 0.44, fz);
    targetParent.add(orangeCollar);
  }

  // Horizontal cradle saddle cross-beam beneath hull
  addBoxBeam(targetParent, leftShoulder, rightShoulder, 0.24, 0.32, materials.titaniumFrame, true, true);

  // Lower horizontal tie-beam + diagonal K-braces
  const midY = Math.min(shoulderY - 0.85, Math.max(lty, rty) + 0.72);
  if (shoulderY - midY > 0.35) {
    const tL = Math.min(0.85, (shoulderY - midY) / Math.max(0.5, shoulderY - lty));
    const tR = Math.min(0.85, (shoulderY - midY) / Math.max(0.5, shoulderY - rty));
    const midL = new THREE.Vector3().lerpVectors(leftShoulder, leftFoot, tL);
    const midR = new THREE.Vector3().lerpVectors(rightShoulder, rightFoot, tR);
    addTube(targetParent, midL, midR, 0.085, materials.titaniumFrame, 8, false);
    const centerTop = new THREE.Vector3(cx, shoulderY - 0.08, cz);
    addTube(targetParent, centerTop, midL, 0.065, materials.titaniumDark, 8, false);
    addTube(targetParent, centerTop, midR, 0.065, materials.titaniumDark, 8, false);
  }

  // Curved steel hull saddle strap hugging lower underside of cylinder
  const saddleArc = new THREE.TorusGeometry(hullRadius + 0.06, 0.12, 8, 20, Math.PI * 0.72);
  const saddle = setShadow(new THREE.Mesh(saddleArc, materials.titaniumDark), true, true);
  saddle.position.set(cx, cy, cz);
  const axisAngle = Math.atan2(pz, px);
  saddle.rotation.y = -axisAngle;
  saddle.rotation.z = Math.PI + Math.PI * 0.14;
  targetParent.add(saddle);
}

/**
 * Adds a double-rail industrial handrail segment with safety-orange toe kickplate & stanchions.
 */
function addHandrail(parent, p1, p2, materials, {
  height = 1.02,
  kickplate = true,
  stanchionSpacing = 1.45,
} = {}) {
  const dist = p1.distanceTo(p2);
  if (dist < 0.15) return;

  const midTop1 = p1.clone().add(new THREE.Vector3(0, height, 0));
  const midTop2 = p2.clone().add(new THREE.Vector3(0, height, 0));
  const midBar1 = p1.clone().add(new THREE.Vector3(0, height * 0.52, 0));
  const midBar2 = p2.clone().add(new THREE.Vector3(0, height * 0.52, 0));

  addTube(parent, midTop1, midTop2, 0.032, materials.titaniumFrame, 6, false, false);
  addTube(parent, midBar1, midBar2, 0.022, materials.titaniumFrame, 6, false, false);

  if (kickplate) {
    const k1 = p1.clone().add(new THREE.Vector3(0, 0.08, 0));
    const k2 = p2.clone().add(new THREE.Vector3(0, 0.08, 0));
    addBoxBeam(parent, k1, k2, 0.04, 0.14, materials.industrialOrangeSolid, false, true);
  }

  const count = Math.max(2, Math.round(dist / stanchionSpacing) + 1);
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const base = new THREE.Vector3().lerpVectors(p1, p2, t);
    const top = base.clone().add(new THREE.Vector3(0, height, 0));
    addTube(parent, base, top, 0.026, materials.titaniumDark, 6, false, false);
  }
}

/**
 * Builds an industrial stair flight with twin stringers, grating treads, orange nosings,
 * dual angled handrails, and a grounded landing pad at the bottom.
 */
function addStairFlight(parent, topCenter, bottomCenter, width, materials) {
  const dx = bottomCenter.x - topCenter.x;
  const dz = bottomCenter.z - topCenter.z;
  const horizLen = Math.hypot(dx, dz);
  const dropY = topCenter.y - bottomCenter.y;
  const dirX = dx / horizLen;
  const dirZ = dz / horizLen;
  const perpX = -dirZ;
  const perpZ = dirX;
  const halfW = width * 0.5;

  // Twin sloped titanium stringers
  for (const side of [-1, 1]) {
    const pTop = new THREE.Vector3(
      topCenter.x + perpX * halfW * side,
      topCenter.y - 0.06,
      topCenter.z + perpZ * halfW * side
    );
    const pBot = new THREE.Vector3(
      bottomCenter.x + perpX * halfW * side,
      bottomCenter.y + 0.04,
      bottomCenter.z + perpZ * halfW * side
    );
    addBoxBeam(parent, pTop, pBot, 0.08, 0.24, materials.titaniumDark, true, true);

    // Angled handrails along each stringer
    addHandrail(parent, pTop.clone().add(new THREE.Vector3(0, 0.06, 0)), pBot.clone().add(new THREE.Vector3(0, 0.06, 0)), materials, {
      height: 0.96,
      kickplate: false,
      stanchionSpacing: 1.15,
    });
  }

  // Individual grating treads with crisp safety-orange nosing strips
  const stepCount = Math.max(3, Math.round(dropY / 0.22));
  const treadDepth = (horizLen / stepCount) * 1.04;
  const stairYaw = Math.atan2(dirX, dirZ);

  for (let i = 0; i < stepCount; i++) {
    const t = (i + 0.5) / stepCount;
    const sx = topCenter.x + dx * t;
    const sy = topCenter.y - dropY * t;
    const sz = topCenter.z + dz * t;

    const tread = setShadow(
      new THREE.Mesh(new THREE.BoxGeometry(width - 0.06, 0.055, treadDepth), materials.grating),
      false,
      true
    );
    tread.position.set(sx, sy, sz);
    tread.rotation.y = stairYaw;
    parent.add(tread);

    const nosing = new THREE.Mesh(
      new THREE.BoxGeometry(width - 0.08, 0.06, 0.045),
      materials.industrialOrangeSolid
    );
    nosing.position.set(sx + dirX * (treadDepth * 0.45), sy + 0.005, sz + dirZ * (treadDepth * 0.45));
    nosing.rotation.y = stairYaw;
    parent.add(nosing);
  }

  // Grounded concrete/titanium bottom landing pad
  const botTY = getTerrainHeight(bottomCenter.x, bottomCenter.z);
  const padH = Math.max(1.6, (bottomCenter.y - (botTY - 1.5)));
  const landing = setShadow(
    new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, padH, 1.1), materials.plinthSlate),
    true,
    true
  );
  landing.position.set(bottomCenter.x + dirX * 0.42, bottomCenter.y - padH * 0.5, bottomCenter.z + dirZ * 0.42);
  landing.rotation.y = stairYaw;
  parent.add(landing);

  // Mid-flight grounded stanchion pier if stair span is long
  if (horizLen > 2.4) {
    const mx = (topCenter.x + bottomCenter.x) * 0.5;
    const my = (topCenter.y + bottomCenter.y) * 0.5 - 0.14;
    const mz = (topCenter.z + bottomCenter.z) * 0.5;
    addGroundedPiling(parent, mx + perpX * (halfW - 0.05), mz + perpZ * (halfW - 0.05), my, 0.09, materials, {
      castShadow: false,
      footScale: 0.75,
    });
    addGroundedPiling(parent, mx - perpX * (halfW - 0.05), mz - perpZ * (halfW - 0.05), my, 0.09, materials, {
      castShadow: false,
      footScale: 0.75,
    });
  }
}

/**
 * Creates a framed bevelled stencil identification plate mesh group facing local +Z.
 */
function createStencilPlate(title, subtitle, width, height, materials, {
  bg = '#dce4ea',
  fg = '#18242c',
  accent = '#e8611a',
} = {}) {
  const g = new THREE.Group();
  const bezel = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.12, height + 0.12, 0.06),
    materials.titaniumDark
  );
  g.add(bezel);

  const tex = createStencilDecalTexture(title, subtitle, bg, fg, accent);
  const plateMat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.42,
    metalness: 0.22,
  });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(width, height), plateMat);
  plate.position.z = 0.036;
  g.add(plate);

  // Corner mounting bolts
  const boltGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.03, 6);
  boltGeo.rotateX(Math.PI / 2);
  for (const bx of [-width * 0.46, width * 0.46]) {
    for (const by of [-height * 0.42, height * 0.42]) {
      const bolt = new THREE.Mesh(boltGeo, materials.titaniumFrame);
      bolt.position.set(bx, by, 0.035);
      g.add(bolt);
    }
  }
  return g;
}

/**
 * Builds a high-pressure vertical breathing-gas / ballast cylinder cluster inside a steel cage.
 */
function createGasCylinderRack(count, cylRadius, cylHeight, materials) {
  const g = new THREE.Group();
  const spacing = cylRadius * 2.35;
  const totalW = (count - 1) * spacing + cylRadius * 2.6;

  // Steel back frame & bottom tray
  const tray = new THREE.Mesh(new THREE.BoxGeometry(totalW, 0.08, cylRadius * 2.5), materials.titaniumDark);
  tray.position.y = 0.04;
  g.add(tray);

  const backPlate = new THREE.Mesh(new THREE.BoxGeometry(totalW, cylHeight * 0.92, 0.06), materials.titaniumDark);
  backPlate.position.set(0, cylHeight * 0.48, -cylRadius * 1.15);
  g.add(backPlate);

  // Retaining straps
  for (const ry of [cylHeight * 0.28, cylHeight * 0.72]) {
    const strap = new THREE.Mesh(
      new THREE.BoxGeometry(totalW + 0.04, 0.06, cylRadius * 2.35),
      materials.industrialOrangeSolid
    );
    strap.position.set(0, ry, 0);
    g.add(strap);
  }

  // Individual pressure bottles + domes + manifold valves
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) * 0.5) * spacing;
    const body = setShadow(
      new THREE.Mesh(
        new THREE.CylinderGeometry(cylRadius, cylRadius, cylHeight * 0.82, 12),
        i % 2 === 0 ? materials.hullGrey : materials.hullWhiteClean
      ),
      true,
      true
    );
    body.position.set(x, 0.08 + cylHeight * 0.41, 0);
    g.add(body);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(cylRadius, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
      materials.industrialOrangeSolid
    );
    dome.position.set(x, 0.08 + cylHeight * 0.82, 0);
    g.add(dome);

    const valve = new THREE.Mesh(
      new THREE.CylinderGeometry(cylRadius * 0.26, cylRadius * 0.34, 0.16, 8),
      materials.chromeHydraulic
    );
    valve.position.set(x, 0.08 + cylHeight * 0.82 + cylRadius + 0.06, 0);
    g.add(valve);
  }

  // Top header manifold pipe
  const header = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, totalW * 0.86, 8),
    materials.titaniumFrame
  );
  header.rotation.z = Math.PI * 0.5;
  header.position.set(0, 0.08 + cylHeight * 0.82 + cylRadius + 0.15, 0);
  g.add(header);

  return g;
}

/**
 * Builds an armored heat-exchanger fin bank for the main pressure drum or research lab.
 */
function createHeatExchangerBank(width, height, finCount, materials) {
  const g = new THREE.Group();
  const housing = setShadow(
    new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.34), materials.titaniumDark),
    true,
    true
  );
  g.add(housing);

  const finSpacing = (width - 0.24) / Math.max(1, finCount - 1);
  const finGeo = new THREE.BoxGeometry(0.035, height - 0.16, 0.38);
  const finsInst = new THREE.InstancedMesh(finGeo, materials.titaniumFrame, finCount);
  const fm = new THREE.Matrix4();
  for (let i = 0; i < finCount; i++) {
    const fx = -width * 0.5 + 0.12 + i * finSpacing;
    fm.makeTranslation(fx, 0, 0.08);
    finsInst.setMatrixAt(i, fm);
  }
  finsInst.instanceMatrix.needsUpdate = true;
  g.add(finsInst);

  // Top & bottom thermal header manifolds
  for (const hy of [-height * 0.5 - 0.06, height * 0.5 + 0.06]) {
    const pipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.065, width + 0.18, 10),
      materials.industrialOrangeSolid
    );
    pipe.rotation.z = Math.PI * 0.5;
    pipe.position.set(0, hy, 0.08);
    g.add(pipe);
  }
  return g;
}

/**
 * Builds a recessed armored bulkhead blast door assembly facing local +Z.
 */
function createBulkheadDoor(materials) {
  const g = new THREE.Group();

  // Outer bevelled dark frame
  const frame = setShadow(
    new THREE.Mesh(new THREE.BoxGeometry(1.66, 2.24, 0.26), materials.titaniumDark),
    true,
    true
  );
  g.add(frame);

  // Recessed armored door leaf
  const leaf = setShadow(
    new THREE.Mesh(new THREE.BoxGeometry(1.28, 1.92, 0.16), materials.hullGrey),
    false,
    true
  );
  leaf.position.z = 0.09;
  g.add(leaf);

  // Horizontal reinforcement ribs on door leaf
  for (const ry of [-0.52, 0.52]) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.12, 0.07), materials.titaniumFrame);
    rib.position.set(0, ry, 0.18);
    g.add(rib);
  }

  // Heavy manual locking wheel in safety orange
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.035, 8, 20), materials.industrialOrangeSolid);
  wheel.position.set(0, 0.02, 0.23);
  g.add(wheel);

  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.46, 6), materials.titaniumFrame);
    spoke.rotation.z = (i * Math.PI) / 4;
    spoke.position.set(0, 0.02, 0.23);
    g.add(spoke);
  }

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10), materials.titaniumDark);
  hub.rotation.x = Math.PI * 0.5;
  hub.position.set(0, 0.02, 0.22);
  g.add(hub);

  // Overhead status indicator light bar
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.14, 0.18), materials.titaniumDark);
  hood.position.set(0, 1.2, 0.1);
  g.add(hood);

  const statusBar = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.055, 0.06), materials.emissiveGreenStatus);
  statusBar.position.set(0, 1.18, 0.18);
  g.add(statusBar);

  // Hazard chevron threshold plate
  const threshold = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.12, 0.34), materials.hazard);
  threshold.position.set(0, -1.08, 0.12);
  g.add(threshold);

  return g;
}

/**
 * Builds a recessed horizontal viewing slit window with dark-titanium mullions & warm cabin glow.
 */
function createRecessedSlitWindow(width, height, paneCount, materials, windowGlowMat) {
  const g = new THREE.Group();

  // Deep armored outer frame hood
  const hood = setShadow(
    new THREE.Mesh(new THREE.BoxGeometry(width + 0.22, height + 0.22, 0.28), materials.titaniumDark),
    true,
    true
  );
  g.add(hood);

  // Glowing interior cabin pane
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.04, height - 0.04), windowGlowMat);
  glow.position.z = 0.08;
  g.add(glow);

  // Outer protective pressure glass sheet
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(width, height), materials.pressureGlass);
  glass.position.z = 0.145;
  g.add(glass);

  // Vertical titanium mullions dividing panes
  for (let i = 1; i < paneCount; i++) {
    const mx = -width * 0.5 + (width * i) / paneCount;
    const mullion = new THREE.Mesh(
      new THREE.BoxGeometry(0.085, height + 0.06, 0.16),
      materials.titaniumDark
    );
    mullion.position.set(mx, 0, 0.12);
    g.add(mullion);
  }

  // Subtle top visor brow & orange accent line
  const brow = new THREE.Mesh(new THREE.BoxGeometry(width + 0.28, 0.07, 0.36), materials.titaniumFrame);
  brow.position.set(0, height * 0.5 + 0.12, 0.06);
  g.add(brow);

  return g;
}

/**
 * Builds a deep-bevelled circular pressure porthole with warm cabin glow & interior divider bar.
 */
function createCircularPorthole(radius, materials, windowGlowMat) {
  const g = new THREE.Group();

  // Machined dark-titanium outer coaming
  const coaming = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.13, radius + 0.16, 0.24, 18), materials.titaniumDark),
    true,
    true
  );
  coaming.rotation.x = Math.PI * 0.5;
  g.add(coaming);

  // Machined bevel ring
  const bezel = new THREE.Mesh(
    new THREE.TorusGeometry(radius + 0.05, 0.065, 8, 20),
    materials.titaniumFrame
  );
  bezel.position.z = 0.11;
  g.add(bezel);

  // Glowing warm interior disc
  const glow = new THREE.Mesh(new THREE.CircleGeometry(radius - 0.02, 18), windowGlowMat);
  glow.position.z = 0.075;
  g.add(glow);

  // Subtle vertical interior cabin partition silhouette
  const divider = new THREE.Mesh(
    new THREE.BoxGeometry(0.055, radius * 1.85, 0.03),
    materials.titaniumDark
  );
  divider.position.set(radius * 0.22, 0, 0.095);
  g.add(divider);

  // Glazed cover
  const glass = new THREE.Mesh(new THREE.CircleGeometry(radius, 18), materials.pressureGlass);
  glass.position.z = 0.125;
  g.add(glass);

  return g;
}

/**
 * Builds an armored, ribbed pressurized transfer corridor between two exact 3D points,
 * complete with observation slits, orange pressure seals, under-belly truss/conduits,
 * and terrain-grounded support bents.
 */
function buildPressurizedCorridor(parent, pStart, pEnd, {
  radius = 1.08,
  hullMat,
  materials,
  windowMat,
  ribSpacing = 1.25,
  pierFractions = [0.35, 0.7],
  extendBack = 0.5,
  extendFront = 0.35,
  windowCount = 3,
} = {}) {
  const delta = new THREE.Vector3().subVectors(pEnd, pStart);
  const baseLen = delta.length();
  const dir = delta.clone().normalize();

  const actualStart = pStart.clone().addScaledVector(dir, -extendBack);
  const actualEnd = pEnd.clone().addScaledVector(dir, extendFront);
  const totalLen = actualStart.distanceTo(actualEnd);
  const mid = new THREE.Vector3().addVectors(actualStart, actualEnd).multiplyScalar(0.5);

  // Local group whose +Z points along `dir`
  const corrGroup = new THREE.Group();
  corrGroup.position.copy(mid);
  // Orient +Z along dir while keeping local +Y upright in the vertical plane
  const lookTarget = mid.clone().add(dir);
  corrGroup.lookAt(lookTarget);
  parent.add(corrGroup);

  // Octagonal pressurized hull tube along local Z
  const hullGeo = new THREE.CylinderGeometry(radius, radius, totalLen, 8);
  hullGeo.rotateX(Math.PI * 0.5);
  hullGeo.rotateZ(Math.PI / 8); // flat top/bottom/sides!
  const hull = setShadow(new THREE.Mesh(hullGeo, hullMat), true, true);
  corrGroup.add(hull);

  // Under-belly dark titanium structural spine beam & cable tray
  const spine = setShadow(
    new THREE.Mesh(new THREE.BoxGeometry(radius * 1.15, 0.28, totalLen - 0.1), materials.titaniumDark),
    true,
    true
  );
  spine.position.y = -radius * 0.94;
  corrGroup.add(spine);

  // Dorsal safety-orange trim stripe along roof crown
  const topStripe = new THREE.Mesh(
    new THREE.BoxGeometry(radius * 0.42, 0.08, totalLen - 0.25),
    materials.industrialOrangeSolid
  );
  topStripe.position.y = radius * 0.94;
  corrGroup.add(topStripe);

  // Exterior titanium pressure ribs along the corridor length
  const ribCount = Math.max(3, Math.floor(baseLen / ribSpacing) + 1);
  const ribGeo = new THREE.CylinderGeometry(radius + 0.09, radius + 0.09, 0.16, 8);
  ribGeo.rotateX(Math.PI * 0.5);
  ribGeo.rotateZ(Math.PI / 8);

  for (let i = 0; i < ribCount; i++) {
    const t = i / (ribCount - 1);
    const zPos = -baseLen * 0.5 + t * baseLen + (extendBack - extendFront) * 0.5;
    const isEndSeal = i === 0 || i === ribCount - 1;
    const rib = setShadow(
      new THREE.Mesh(ribGeo, isEndSeal ? materials.industrialOrangeSolid : materials.titaniumDark),
      true,
      true
    );
    rib.position.z = zPos;
    if (isEndSeal) rib.scale.set(1.04, 1.04, 1.85);
    corrGroup.add(rib);
  }

  // Recessed glowing observation slit windows along BOTH flanks
  const winSpan = baseLen * 0.72;
  const winW = Math.min(1.15, (winSpan / Math.max(1, windowCount)) * 0.68);
  for (let i = 0; i < windowCount; i++) {
    const t = (i + 0.5) / windowCount - 0.5;
    const zPos = t * winSpan + (extendBack - extendFront) * 0.5;
    for (const side of [-1, 1]) {
      const win = createRecessedSlitWindow(winW, 0.44, 2, materials, windowMat);
      win.position.set(side * (radius * 0.91), 0.12, zPos);
      win.rotation.y = side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      corrGroup.add(win);
    }
  }

  // Twin side external umbilical conduit pipes tucked along lower flanks
  for (const side of [-1, 1]) {
    const pipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, totalLen - 0.2, 8),
      materials.rubberHose
    );
    pipe.rotation.x = Math.PI * 0.5;
    pipe.position.set(side * (radius * 0.88), -radius * 0.56, 0);
    corrGroup.add(pipe);
  }

  // Grounded twin-column support stanchion piers along exact world corridor path
  const horizPerp = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
  const legSpread = radius * 0.82;

  for (const frac of pierFractions) {
    const wp = new THREE.Vector3().lerpVectors(pStart, pEnd, frac);
    const topAttachY = wp.y - radius * 0.85;

    // Transverse steel saddle beam beneath corridor
    const pLeft = new THREE.Vector3(wp.x - horizPerp.x * legSpread, topAttachY, wp.z - horizPerp.z * legSpread);
    const pRight = new THREE.Vector3(wp.x + horizPerp.x * legSpread, topAttachY, wp.z + horizPerp.z * legSpread);
    addBoxBeam(parent, pLeft, pRight, 0.26, 0.26, materials.titaniumFrame, true, true);

    // Two grounded columns sunk 1.6m below seabed rock
    const tyL = addGroundedPiling(parent, pLeft.x, pLeft.z, topAttachY + 0.08, 0.16, materials, {
      embedDepth: 1.6,
      castShadow: true,
      footScale: 1.0,
    });
    const tyR = addGroundedPiling(parent, pRight.x, pRight.z, topAttachY + 0.08, 0.16, materials, {
      embedDepth: 1.6,
      castShadow: true,
      footScale: 1.0,
    });

    // Diagonal cross-bracing between pier legs if clearance allows
    const clearH = topAttachY - Math.max(tyL, tyR);
    if (clearH > 0.75) {
      const botL = new THREE.Vector3(pLeft.x, tyL + 0.45, pLeft.z);
      const botR = new THREE.Vector3(pRight.x, tyR + 0.45, pRight.z);
      addTube(parent, pLeft, botR, 0.055, materials.titaniumDark, 6, false);
      addTube(parent, pRight, botL, 0.055, materials.titaniumDark, 6, false);
    }
  }

  return corrGroup;
}

/**
 * Main builder for Pad A Command & Research Main Base.
 */
export function buildMainBase({ scene, materials, sprites }) {
  const group = new THREE.Group();
  group.name = 'AbyssalMainBase';

  const lights = [];
  const beamMaterials = [];

  const BX = PADS.mainBase.x; // -4.0
  const BZ = PADS.mainBase.z; // -3.5
  const PAD_Y = PADS.mainBase.y; // 1.8

  // Dedicated cloned emissive materials for safe per-module animation without mutating shared library
  const warmWindowMat = materials.emissiveWarmCabin.clone();
  const beaconMat = materials.emissiveOrangeBeacon.clone();
  const markerLedMat = materials.emissiveWarmDim.clone();
  const searchLensMat = materials.emissiveSearchlight.clone();
  const bioLabGlowMat = new THREE.MeshStandardMaterial({
    color: 0xd8faff,
    emissive: new THREE.Color(0x5ae6ff),
    emissiveIntensity: 1.75,
    roughness: 0.18,
    metalness: 0.06,
  });

  // =========================================================================
  // 1. HEAVY OCTAGONAL FOUNDATION PLATFORM, HYDRAULIC SHOCK PILINGS & CATWALK
  // =========================================================================
  const foundationGroup = new THREE.Group();
  foundationGroup.name = 'MainBaseFoundation';
  group.add(foundationGroup);

  // Deep subterranean caisson anchored solidly down to Y = -0.2 (2.0m below Pad A!)
  const subCaisson = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(7.85, 8.35, 2.05, 8), materials.plinthSlate),
    true,
    true
  );
  subCaisson.position.set(BX, PAD_Y - 1.0, BZ);
  subCaisson.rotation.y = Math.PI / 8;
  foundationGroup.add(subCaisson);

  // Lower bevelled concrete-and-titanium foundation plinth (Y = 1.45 to 2.25)
  const lowerPlinth = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(7.52, 7.82, 0.82, 8), materials.titaniumDark),
    true,
    true
  );
  lowerPlinth.position.set(BX, 1.86, BZ);
  lowerPlinth.rotation.y = Math.PI / 8;
  foundationGroup.add(lowerPlinth);

  // Upper foundation deck slab (Y = 2.22 to 2.48)
  const upperSlab = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(7.15, 7.45, 0.28, 8), materials.hullGrey),
    true,
    true
  );
  upperSlab.position.set(BX, 2.34, BZ);
  upperSlab.rotation.y = Math.PI / 8;
  foundationGroup.add(upperSlab);

  // Safety-orange perimeter foundation bumper band
  const plinthAccent = new THREE.Mesh(
    new THREE.CylinderGeometry(7.56, 7.58, 0.14, 8),
    materials.industrialOrangeSolid
  );
  plinthAccent.position.set(BX, 2.18, BZ);
  plinthAccent.rotation.y = Math.PI / 8;
  foundationGroup.add(plinthAccent);

  // Under-deck ballast manifold pipes & pressure accumulator spheres tucked beneath catwalk
  for (const [ringR, ringY, tubeR, mat] of [
    [6.68, 2.16, 0.11, materials.titaniumFrame],
    [6.92, 1.98, 0.085, materials.industrialOrangeSolid],
  ]) {
    const manifold = new THREE.Mesh(new THREE.TorusGeometry(ringR, tubeR, 8, 32), mat);
    manifold.rotation.x = Math.PI * 0.5;
    manifold.position.set(BX, ringY, BZ);
    foundationGroup.add(manifold);
  }

  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4 + Math.PI / 8;
    const ax = BX + Math.cos(ang) * 6.82;
    const az = BZ + Math.sin(ang) * 6.82;
    const tank = setShadow(
      new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), materials.hullGrey),
      false,
      true
    );
    tank.position.set(ax, 2.02, az);
    foundationGroup.add(tank);

    const valveWheel = new THREE.Mesh(
      new THREE.TorusGeometry(0.11, 0.022, 6, 12),
      materials.industrialOrangeSolid
    );
    valveWheel.position.set(BX + Math.cos(ang) * 7.16, 2.04, BZ + Math.sin(ang) * 7.16);
    valveWheel.rotation.y = -ang + Math.PI * 0.5;
    foundationGroup.add(valveWheel);
  }

  // 8 Massive Splayed Hydraulic-Damper Support Legs at angles 0, 45, 90... deg
  // (Leaving clean 45..90 deg bay for the low South Transfer Corridor!)
  const legBoltMatrices = [];
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);

    const upperX = BX + cosA * 6.32;
    const upperZ = BZ + sinA * 6.32;
    const upperY = 2.68;

    const footX = BX + cosA * 8.65;
    const footZ = BZ + sinA * 8.65;
    const footTY = getTerrainHeight(footX, footZ);

    // Massive grounded rock anchor caisson + bolted footpad extending 1.7m below terrain!
    const anchorH = 2.15;
    const anchorBase = setShadow(
      new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.88, anchorH, 8), materials.plinthSlate),
      true,
      true
    );
    anchorBase.position.set(footX, footTY - 1.7 + anchorH * 0.5, footZ);
    foundationGroup.add(anchorBase);

    const footPlate = setShadow(
      new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.22, 8), materials.titaniumDark),
      true,
      true
    );
    footPlate.position.set(footX, footTY + 0.36, footZ);
    foundationGroup.add(footPlate);

    // Collect 6 perimeter anchor bolt transforms for single InstancedMesh
    for (let b = 0; b < 6; b++) {
      const ba = (b * Math.PI * 2) / 6;
      legBoltMatrices.push(
        new THREE.Matrix4().makeTranslation(footX + Math.cos(ba) * 0.52, footTY + 0.48, footZ + Math.sin(ba) * 0.52)
      );
    }

    // Upper yoke housing mounted to plinth
    const upperYoke = setShadow(
      new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.85, 0.74), materials.titaniumDark),
      true,
      true
    );
    upperYoke.position.set(upperX, upperY - 0.12, upperZ);
    upperYoke.rotation.y = -ang;
    foundationGroup.add(upperYoke);

    const pTop = new THREE.Vector3(upperX, upperY, upperZ);
    const pFoot = new THREE.Vector3(footX, footTY + 0.44, footZ);
    const pMid = new THREE.Vector3().lerpVectors(pTop, pFoot, 0.54);

    // Upper heavy titanium hydraulic damper barrel
    addTube(foundationGroup, pTop, pMid, 0.29, materials.titaniumDark, 12, true, true);
    // Safety-orange shock seal collar at cylinder mid-joint
    const pCollarA = new THREE.Vector3().lerpVectors(pTop, pFoot, 0.48);
    const pCollarB = new THREE.Vector3().lerpVectors(pTop, pFoot, 0.58);
    addTube(foundationGroup, pCollarA, pCollarB, 0.34, materials.industrialOrangeSolid, 12, false, true);
    // Gleaming chrome hydraulic piston rod extending down to footpad
    addTube(foundationGroup, pMid, pFoot, 0.18, materials.chromeHydraulic, 12, true, true);

    // Twin triangular steel gusset plates bracing leg shoulder into foundation
    const pGussetIn = new THREE.Vector3(BX + cosA * 7.25, 2.38, BZ + sinA * 7.25);
    const pGussetLow = new THREE.Vector3(BX + cosA * 7.45, footTY + 0.45, BZ + sinA * 7.45);
    addBoxBeam(foundationGroup, pGussetIn, pGussetLow, 0.14, 0.36, materials.titaniumFrame, true, true);
    addTube(foundationGroup, pGussetLow, pFoot, 0.11, materials.titaniumDark, 8, false, true);
  }

  // Single instanced draw call for all 48 leg footpad anchor bolts
  const legBoltInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.045, 0.045, 0.14, 6),
    materials.chromeHydraulic,
    legBoltMatrices.length
  );
  legBoltMatrices.forEach((m, idx) => legBoltInst.setMatrixAt(idx, m));
  legBoltInst.instanceMatrix.needsUpdate = true;
  foundationGroup.add(legBoltInst);

  // Exterior Circular Maintenance Catwalk Ring (radius ~7.4m, Y = 2.45)
  const catwalkY = 2.45;
  const cwInnerR = 6.22;
  const cwOuterR = 7.62;
  const cwSegs = 16;

  // Openings on catwalk:
  //   seg 0 (0..22.5°): East Skybridge overhead -> keep deck, skip tall handrail
  //   seg 1 (22.5..45°): Stair Flight 2 -> open handrail for stairs
  //   seg 2 & 3 (45..90°): South Transfer Corridor exits at 68° -> clear portal cutout
  //   seg 4 (90..112.5°): Stair Flight 1 -> open handrail for stairs
  //   seg 5 (112.5..135°): SW Crew Boarding Tube overhead -> keep deck, skip handrail
  //   seg 7 (157.5..180°): West Crew Habitat hull -> clean deck & rail clearance
  //   seg 14 (315..337.5°): NE Research Lab hull -> clean deck & rail clearance
  const railGapIndices = new Set([0, 1, 2, 3, 4, 5, 7, 14]);
  const deckSkipIndices = new Set([3, 7, 14]);

  const markerLedPositions = [];

  for (let i = 0; i < cwSegs; i++) {
    const a0 = (i / cwSegs) * Math.PI * 2;
    const a1 = ((i + 1) / cwSegs) * Math.PI * 2;
    const am = (a0 + a1) * 0.5;

    if (!deckSkipIndices.has(i)) {
      // Faceted grating deck panel
      const midR = (cwInnerR + cwOuterR) * 0.5;
      const segW = 2 * midR * Math.sin(Math.PI / cwSegs) * 1.03;
      const segD = cwOuterR - cwInnerR;

      const panel = setShadow(
        new THREE.Mesh(new THREE.BoxGeometry(segD, 0.11, segW), materials.grating),
        true,
        true
      );
      panel.position.set(BX + Math.cos(am) * midR, catwalkY, BZ + Math.sin(am) * midR);
      panel.rotation.y = -am;
      foundationGroup.add(panel);

      // Cantilever steel support bracket beneath catwalk
      const brkP1 = new THREE.Vector3(BX + Math.cos(am) * 6.08, catwalkY - 0.52, BZ + Math.sin(am) * 6.08);
      const brkP2 = new THREE.Vector3(BX + Math.cos(am) * 7.42, catwalkY - 0.08, BZ + Math.sin(am) * 7.42);
      addBoxBeam(foundationGroup, brkP1, brkP2, 0.1, 0.14, materials.titaniumDark, false, true);
    }

    // Perimeter double-rail handrail + safety-orange kickplate
    if (!railGapIndices.has(i)) {
      const rp1 = new THREE.Vector3(BX + Math.cos(a0) * (cwOuterR - 0.04), catwalkY + 0.05, BZ + Math.sin(a0) * (cwOuterR - 0.04));
      const rp2 = new THREE.Vector3(BX + Math.cos(a1) * (cwOuterR - 0.04), catwalkY + 0.05, BZ + Math.sin(a1) * (cwOuterR - 0.04));
      addHandrail(foundationGroup, rp1, rp2, materials, {
        height: 1.04,
        kickplate: true,
        stanchionSpacing: 1.45,
      });
    }

    // Recessed perimeter deck marker LEDs at every vertex around the catwalk rim
    const lx = BX + Math.cos(a0) * (cwOuterR - 0.08);
    const lz = BZ + Math.sin(a0) * (cwOuterR - 0.08);
    const ledHood = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.16), materials.titaniumDark);
    ledHood.position.set(lx, catwalkY + 0.08, lz);
    ledHood.rotation.y = -a0;
    foundationGroup.add(ledHood);

    const ledBulb = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.1), markerLedMat);
    ledBulb.position.set(lx + Math.cos(a0) * 0.04, catwalkY + 0.085, lz + Math.sin(a0) * 0.04);
    ledBulb.rotation.y = -a0;
    foundationGroup.add(ledBulb);
    markerLedPositions.push(ledBulb.position.clone());
  }

  // Two Exterior Access Stair Flights descending cleanly from Catwalk (Y = 2.45) to Pad A (Y = 1.8)
  for (const stairIdx of [1, 4]) {
    const ang = ((stairIdx + 0.5) / cwSegs) * Math.PI * 2;
    const topP = new THREE.Vector3(BX + Math.cos(ang) * cwOuterR, catwalkY, BZ + Math.sin(ang) * cwOuterR);
    const botX = BX + Math.cos(ang) * (cwOuterR + 1.45);
    const botZ = BZ + Math.sin(ang) * (cwOuterR + 1.45);
    const botY = getTerrainHeight(botX, botZ);
    addStairFlight(foundationGroup, topP, new THREE.Vector3(botX, botY, botZ), 1.28, materials);
  }

  // =========================================================================
  // 2. TWO-TIER PRESSURIZED COMMAND CORE (-4.0, 2.4 -> 5.8, -3.5)
  // =========================================================================
  const coreGroup = new THREE.Group();
  coreGroup.name = 'MainBaseCommandCore';
  coreGroup.position.set(BX, 0, BZ);
  group.add(coreGroup);

  // Lower bevelled grey armor skirt (Y = 2.4 to 2.92)
  const coreSkirt = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(6.14, 6.26, 0.54, 8), materials.hullGrey),
    true,
    true
  );
  coreSkirt.position.y = 2.67;
  coreSkirt.rotation.y = Math.PI / 8;
  coreGroup.add(coreSkirt);

  // Main armored octagonal white pressure drum (Y = 2.88 to 5.65, radius 6.1m)
  const coreDrum = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(6.05, 6.12, 2.78, 8), materials.hullWhite),
    true,
    true
  );
  coreDrum.position.y = 4.26;
  coreDrum.rotation.y = Math.PI / 8;
  coreGroup.add(coreDrum);

  // Bold safety-orange horizontal trim collar around upper drum waist (Y = 5.18 to 5.54)
  const orangeTrimCollar = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(6.16, 6.18, 0.36, 8), materials.industrialOrange),
    true,
    true
  );
  orangeTrimCollar.position.y = 5.36;
  orangeTrimCollar.rotation.y = Math.PI / 8;
  coreGroup.add(orangeTrimCollar);

  // Crisp upper dark-titanium shoulder bevel crown (Y = 5.54 to 5.92)
  const coreShoulder = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(5.58, 6.18, 0.42, 8), materials.titaniumDark),
    true,
    true
  );
  coreShoulder.position.y = 5.74;
  coreShoulder.rotation.y = Math.PI / 8;
  coreGroup.add(coreShoulder);

  // 8 Massive Dark-Titanium Exterior Structural Exo-Ribs clamping the drum corners
  // CylinderGeometry(..., 8) rotated by PI/8 has vertices at angles: i*PI/4 + PI/8
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4 + Math.PI / 8;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);

    const ribGroup = new THREE.Group();
    ribGroup.position.set(cosA * 6.08, 4.18, sinA * 6.08);
    ribGroup.rotation.y = -ang;
    coreGroup.add(ribGroup);

    // Rib i=1 (67.5°) sits directly above the South Transfer Corridor portal (Y=1.6..3.6),
    // so frame it as an armored upper portal buttress above Y = 3.85!
    const isPortalRib = i === 1;
    const spineH = isPortalRib ? 1.85 : 3.38;
    const spineY = isPortalRib ? 0.78 : 0;

    // Main armored spine buttress
    const spine = setShadow(
      new THREE.Mesh(new THREE.BoxGeometry(0.68, spineH, 0.48), materials.titaniumDark),
      true,
      true
    );
    spine.position.y = spineY;
    ribGroup.add(spine);

    // Outer chamfered rib fin
    const fin = setShadow(
      new THREE.Mesh(new THREE.BoxGeometry(0.32, isPortalRib ? 1.65 : 3.12, 0.24), materials.titaniumFrame),
      true,
      true
    );
    fin.position.set(0.34, isPortalRib ? 0.76 : -0.05, 0);
    ribGroup.add(fin);

    // Upper knee shoulder clamping over the dome terrace
    const topKnee = setShadow(
      new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.34, 0.42), materials.titaniumDark),
      true,
      true
    );
    topKnee.position.set(-0.22, 1.66, 0);
    topKnee.rotation.z = 0.28;
    ribGroup.add(topKnee);

    // Safety-orange stress clamp band & heavy bolts
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.22, 0.54), materials.industrialOrangeSolid);
    clamp.position.set(0.14, 1.18, 0);
    ribGroup.add(clamp);

    if (!isPortalRib) {
      const lowerClamp = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.24, 0.54), materials.titaniumFrame);
      lowerClamp.position.set(0.12, -1.28, 0);
      ribGroup.add(lowerClamp);
    } else {
      // Heavy portal lintel header beam over South Transfer Corridor
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.24, 1.15), materials.industrialOrangeSolid);
      lintel.position.set(0.14, -0.14, 0);
      ribGroup.add(lintel);
    }
  }

  // Detail the 8 flat faces of the octagonal drum (face normals at i * PI/4: E, SE, S, SW, W, NW, N, NE)
  // Apothem of radius 6.08 octagon = 6.08 * cos(PI/8) = 5.617m
  const faceDist = 5.65;
  for (let i = 0; i < 8; i++) {
    const faceAng = (i * Math.PI) / 4; // 0:E, 1:SE, 2:S, 3:SW, 4:W, 5:NW, 6:N, 7:NE
    const fg = new THREE.Group();
    fg.position.set(Math.cos(faceAng) * faceDist, 0, Math.sin(faceAng) * faceDist);
    // Align local +Z radially outward along (cos(faceAng), 0, sin(faceAng))
    fg.rotation.y = Math.atan2(Math.cos(faceAng), Math.sin(faceAng));
    coreGroup.add(fg);

    if (i === 1) {
      // Hero South-East face: left bulkhead blast door + right viewing slit + ABYSSAL-IX stencil plate below
      const door = createBulkheadDoor(materials);
      door.scale.set(0.92, 0.92, 0.92);
      door.position.set(-1.02, 3.55, 0.12);
      fg.add(door);

      const slit = createRecessedSlitWindow(1.52, 0.64, 2, materials, warmWindowMat);
      slit.position.set(0.95, 4.44, 0.06);
      fg.add(slit);

      const plate = createStencilPlate('ABYSSAL-IX', 'DEEP CORE // -3840M', 1.54, 0.74, materials);
      plate.position.set(0.95, 3.24, 0.08);
      fg.add(plate);
    } else if (i === 2) {
      // Hero South face: wide 3-pane viewing slit + ABYSSAL-IX command plate cleanly below
      const slit = createRecessedSlitWindow(2.75, 0.68, 3, materials, warmWindowMat);
      slit.position.set(0, 4.44, 0.06);
      fg.add(slit);

      const plate = createStencilPlate('ABYSSAL-IX', 'CMD HUB // 384 BAR', 1.85, 0.8, materials);
      plate.position.set(0, 3.24, 0.08);
      fg.add(plate);
    } else if (i === 5) {
      // North-West face: left bulkhead blast door + right viewing slit + heat-exchanger bank below
      const door = createBulkheadDoor(materials);
      door.scale.set(0.92, 0.92, 0.92);
      door.position.set(-1.02, 3.55, 0.12);
      fg.add(door);

      const slit = createRecessedSlitWindow(1.52, 0.64, 2, materials, warmWindowMat);
      slit.position.set(0.95, 4.44, 0.06);
      fg.add(slit);

      const hx = createHeatExchangerBank(1.52, 0.92, 7, materials);
      hx.position.set(0.95, 3.18, 0.16);
      fg.add(hx);
    } else if (i === 6) {
      // North face: wide 3-pane viewing slit + large heat-exchanger fin bank below
      const slit = createRecessedSlitWindow(2.75, 0.68, 3, materials, warmWindowMat);
      slit.position.set(0, 4.44, 0.06);
      fg.add(slit);

      const hx = createHeatExchangerBank(2.45, 1.02, 11, materials);
      hx.position.set(0, 3.18, 0.16);
      fg.add(hx);
    } else if (i === 3 || i === 7) {
      // External high-pressure gas cylinder racks flanking the catwalk on SW & NE open corners
      const rack = createGasCylinderRack(4, 0.13, 1.38, materials);
      rack.position.set(i === 3 ? -1.18 : 1.18, 2.52, 0.24);
      fg.add(rack);
    }
  }

  // =========================================================================
  // 3. PANORAMIC GEODESIC OBSERVATION DOME & FULLY MODELED INTERIOR (Y = 5.8..10.4)
  // =========================================================================
  const domeGroup = new THREE.Group();
  domeGroup.name = 'GeodesicObservationDome';
  domeGroup.position.set(BX, 0, BZ);
  group.add(domeGroup);

  // Raised armored observation collar (radius 5.15m, Y = 5.82 to 6.46)
  const obsCollarBase = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(5.16, 5.42, 0.56, 24), materials.hullWhite),
    true,
    true
  );
  obsCollarBase.position.y = 6.12;
  domeGroup.add(obsCollarBase);

  const obsCollarRim = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(5.26, 5.26, 0.16, 24), materials.titaniumDark),
    true,
    true
  );
  obsCollarRim.position.y = 6.42;
  domeGroup.add(obsCollarRim);

  // 24 Perimeter titanium pressure flange bolts on the collar rim (single InstancedMesh!)
  const collarBolts = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.06, 0.06, 0.12, 6),
    materials.chromeHydraulic,
    24
  );
  const cbMat = new THREE.Matrix4();
  for (let i = 0; i < 24; i++) {
    const ba = (i / 24) * Math.PI * 2;
    cbMat.makeTranslation(Math.cos(ba) * 5.04, 6.52, Math.sin(ba) * 5.04);
    collarBolts.setMatrixAt(i, cbMat);
  }
  collarBolts.instanceMatrix.needsUpdate = true;
  domeGroup.add(collarBolts);

  // Crisp safety-orange pressure seal ring directly under glass dome
  const domeBaseOrangeRing = new THREE.Mesh(
    new THREE.TorusGeometry(4.78, 0.11, 10, 36),
    materials.industrialOrangeSolid
  );
  domeBaseOrangeRing.rotation.x = Math.PI * 0.5;
  domeBaseOrangeRing.position.y = 6.48;
  domeGroup.add(domeBaseOrangeRing);

  // Low continuous safety railing around upper drum service terrace (R = 5.55m, Y = 5.95)
  addCircularHandrail(domeGroup, 5.55, 5.95, 0.72, 16, materials);

  // --- FULLY MODELED ILLUMINATED COMMAND DECK INTERIOR ---
  const interiorGroup = new THREE.Group();
  interiorGroup.name = 'DomeCommandInterior';
  domeGroup.add(interiorGroup);

  // Circular metallic command deck floor at Y = 6.05
  const deckFloor = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(4.72, 4.72, 0.18, 32), materials.titaniumDark),
    false,
    true
  );
  deckFloor.position.y = 6.02;
  interiorGroup.add(deckFloor);

  // Raised central command dais (Y = 6.18)
  const centerDais = new THREE.Mesh(
    new THREE.CylinderGeometry(1.92, 2.04, 0.14, 24),
    materials.hullGrey
  );
  centerDais.position.y = 6.16;
  interiorGroup.add(centerDais);

  // Glowing cyan floor trim ring framing the central tactical dais + outer warm floor trim ring
  const cyanFloorRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.98, 0.045, 8, 48),
    materials.emissiveCyanHolo
  );
  cyanFloorRing.rotation.x = Math.PI * 0.5;
  cyanFloorRing.position.y = 6.16;
  interiorGroup.add(cyanFloorRing);

  const outerFloorStrip = new THREE.Mesh(
    new THREE.TorusGeometry(4.22, 0.035, 8, 48),
    warmWindowMat
  );
  outerFloorStrip.rotation.x = Math.PI * 0.5;
  outerFloorStrip.position.y = 6.14;
  interiorGroup.add(outerFloorStrip);

  // Central Holographic Bathymetry Tactical Table
  const tablePedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.86, 0.82, 8),
    materials.titaniumDark
  );
  tablePedestal.position.y = 6.62;
  interiorGroup.add(tablePedestal);

  const tableRim = new THREE.Mesh(
    new THREE.CylinderGeometry(1.34, 1.18, 0.16, 16),
    materials.titaniumFrame
  );
  tableRim.position.y = 7.06;
  interiorGroup.add(tableRim);

  const tableOrangeAccent = new THREE.Mesh(
    new THREE.TorusGeometry(1.32, 0.032, 8, 32),
    materials.industrialOrangeSolid
  );
  tableOrangeAccent.rotation.x = Math.PI * 0.5;
  tableOrangeAccent.position.y = 7.08;
  interiorGroup.add(tableOrangeAccent);

  const holoEmitterPlateMat = materials.emissiveCyanHolo.clone();
  holoEmitterPlateMat.emissiveIntensity = 0.72;
  holoEmitterPlateMat.opacity = 0.55;
  const holoEmitterPlate = new THREE.Mesh(
    new THREE.CircleGeometry(1.16, 24),
    holoEmitterPlateMat
  );
  holoEmitterPlate.rotation.x = -Math.PI * 0.5;
  holoEmitterPlate.position.y = 7.15;
  interiorGroup.add(holoEmitterPlate);

  // Rotating 3D Bathymetry Terrain Hologram hovering above tactical table
  const holoTerrainGroup = new THREE.Group();
  holoTerrainGroup.position.y = 7.36;
  interiorGroup.add(holoTerrainGroup);

  const holoSize = 2.05;
  const holoGeo = new THREE.PlaneGeometry(holoSize, holoSize, 18, 18);
  holoGeo.rotateX(-Math.PI * 0.5);
  const posAttr = holoGeo.attributes.position;
  for (let vi = 0; vi < posAttr.count; vi++) {
    const vx = posAttr.getX(vi);
    const vz = posAttr.getZ(vi);
    const r = Math.hypot(vx, vz) / (holoSize * 0.5);
    const mask = Math.max(0, 1 - r * r);
    const ridge =
      0.34 * Math.exp(-((vx - 0.18) ** 2 + (vz + 0.15) ** 2) * 5.2) +
      0.24 * Math.exp(-((vx + 0.36) ** 2 + (vz - 0.24) ** 2) * 6.5) +
      0.14 * Math.sin(vx * 5.4) * Math.cos(vz * 4.8) * mask;
    const trench = -0.18 * Math.exp(-((vx + 0.22) ** 2 + (vz + 0.32) ** 2) * 9.0);
    posAttr.setY(vi, (0.08 + ridge + trench) * mask);
  }
  holoGeo.computeVertexNormals();

  const holoWireMat = new THREE.MeshBasicMaterial({
    color: 0x35d0ee,
    wireframe: true,
    transparent: true,
    opacity: 0.58,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const holoCoreMat = new THREE.MeshBasicMaterial({
    color: 0x1690b5,
    transparent: true,
    opacity: 0.11,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const holoWireMesh = new THREE.Mesh(holoGeo, holoWireMat);
  holoWireMesh.renderOrder = 2;
  holoTerrainGroup.add(holoWireMesh);

  const holoSolidMesh = new THREE.Mesh(holoGeo, holoCoreMat);
  holoSolidMesh.renderOrder = 2;
  holoTerrainGroup.add(holoSolidMesh);

  // Subtle vertical glowing holographic target beacons above key terrain peaks
  for (const [hx, hz, hh] of [[0.18, -0.15, 0.62], [-0.36, 0.24, 0.52], [0.42, 0.32, 0.42]]) {
    const pin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, hh, 6),
      materials.emissiveCyanHolo
    );
    pin.position.set(hx, hh * 0.5 + 0.12, hz);
    pin.renderOrder = 2;
    holoTerrainGroup.add(pin);

    const pip = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), materials.emissiveOrangeBeacon);
    pip.position.set(hx, hh + 0.15, hz);
    pip.renderOrder = 2;
    holoTerrainGroup.add(pip);
  }

  // Counter-rotating holographic azimuth compass ring around the terrain projection
  const holoRingGroup = new THREE.Group();
  holoRingGroup.position.y = 7.62;
  interiorGroup.add(holoRingGroup);

  const holoCompass = new THREE.Mesh(
    new THREE.TorusGeometry(1.16, 0.016, 6, 48),
    holoWireMat
  );
  holoCompass.rotation.x = Math.PI * 0.5;
  holoCompass.renderOrder = 2;
  holoRingGroup.add(holoCompass);

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const tick = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.11), materials.emissiveCyanHolo);
    tick.position.set(Math.cos(a) * 1.16, 0, Math.sin(a) * 1.16);
    tick.rotation.y = -a + Math.PI * 0.5;
    holoRingGroup.add(tick);
  }

  // Curved Bank of 6 Telemetry Operator Consoles + 4 Ergonomic Operator Chairs
  const consoleRadius = 2.95;
  const chairRadius = 2.18;
  for (let i = 0; i < 6; i++) {
    // Arranged gracefully from -145 deg to +145 deg (opening on North hatch side)
    const ang = -Math.PI * 0.25 + i * 0.84;
    const cg = new THREE.Group();
    cg.position.set(Math.cos(ang) * consoleRadius, 6.12, Math.sin(ang) * consoleRadius);
    // Face inward toward the central holographic table
    cg.lookAt(0, 6.12, 0);
    interiorGroup.add(cg);

    // Pedestal base
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.72, 0.54), materials.titaniumDark);
    base.position.y = 0.36;
    cg.add(base);

    // Sloped keyboard desk deck
    const desk = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.08, 0.64), materials.titaniumFrame);
    desk.position.set(0, 0.75, 0.06);
    desk.rotation.x = 0.14;
    cg.add(desk);

    // Tiny illuminated keyboard strip
    const keyGlow = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.02, 0.16), warmWindowMat);
    keyGlow.position.set(0, 0.79, 0.14);
    keyGlow.rotation.x = 0.14;
    cg.add(keyGlow);

    // Angled hooded telemetry display frame + glowing console screen
    const screenHood = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.58, 0.14), materials.titaniumDark);
    screenHood.position.set(0, 1.08, -0.14);
    screenHood.rotation.x = -0.26;
    cg.add(screenHood);

    const screenFace = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.46), materials.consoleScreen);
    screenFace.position.set(0, 1.08, -0.065);
    screenFace.rotation.x = -0.26;
    cg.add(screenFace);

    // Ergonomic operator chair placed at 4 of the 6 primary consoles
    if (i < 4) {
      const chair = new THREE.Group();
      chair.position.set(Math.cos(ang) * chairRadius, 6.12, Math.sin(ang) * chairRadius);
      chair.lookAt(Math.cos(ang) * consoleRadius, 6.12, Math.sin(ang) * consoleRadius);
      interiorGroup.add(chair);

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.16, 0.42, 8), materials.titaniumFrame);
      post.position.y = 0.21;
      chair.add(post);

      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.44), materials.titaniumDark);
      seat.position.y = 0.46;
      chair.add(seat);

      const back = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.62, 0.09), materials.titaniumDark);
      back.position.set(0, 0.76, -0.2);
      back.rotation.x = -0.14;
      chair.add(back);

      const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.1), materials.industrialOrangeSolid);
      headrest.position.set(0, 1.08, -0.23);
      chair.add(headrest);
    }
  }

  // Interior vertical structural columns, warm amber ceiling light ring & radial glow strips
  const ceilingRingY = 8.45;
  const ceilingRingR = 3.55;
  const interiorRing = new THREE.Mesh(
    new THREE.TorusGeometry(ceilingRingR, 0.09, 8, 36),
    materials.titaniumFrame
  );
  interiorRing.rotation.x = Math.PI * 0.5;
  interiorRing.position.y = ceilingRingY;
  interiorGroup.add(interiorRing);

  // Warm amber glowing curved ceiling light strip tucked beneath the interior ring
  const warmCeilingRing = new THREE.Mesh(
    new THREE.TorusGeometry(ceilingRingR - 0.06, 0.065, 8, 36),
    warmWindowMat
  );
  warmCeilingRing.rotation.x = Math.PI * 0.5;
  warmCeilingRing.position.y = ceilingRingY - 0.08;
  interiorGroup.add(warmCeilingRing);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const pBot = new THREE.Vector3(Math.cos(a) * 3.92, 6.12, Math.sin(a) * 3.92);
    const pTop = new THREE.Vector3(Math.cos(a) * ceilingRingR, ceilingRingY, Math.sin(a) * ceilingRingR);
    addTube(interiorGroup, pBot, pTop, 0.085, materials.titaniumDark, 8, false, false);

    // Radial warm ceiling light ribs climbing inward toward the crown bulkhead
    const pCrown = new THREE.Vector3(Math.cos(a) * 1.85, 9.72, Math.sin(a) * 1.85);
    addTube(interiorGroup, pTop, pCrown, 0.055, warmWindowMat, 8, false, false);
  }

  // Interior perimeter safety rail right inside the glass skirt (continuous circular ring)
  addCircularHandrail(interiorGroup, 4.35, 6.12, 0.85, 16, materials);

  // Dedicated Warm Interior PointLight bathing consoles & casting warm glow outward onto titanium ribs!
  const domeInteriorLight = new THREE.PointLight(PALETTE.interiorAmber, 28, 19, 1.8);
  domeInteriorLight.position.set(0, 7.65, 0);
  domeInteriorLight.userData = { baseIntensity: 28, role: 'interior' };
  domeGroup.add(domeInteriorLight);
  lights.push(domeInteriorLight);

  // --- GEODESIC PRESSURE GLASS DOME & STRUCTURAL TITANIUM RIBS ---
  const domeCenterY = 6.15;
  const domeR = 4.65;
  const phiCrown = 0.49; // Leaves R = 4.65 * sin(0.49) = 2.19m at Y = 6.15 + 4.65 * cos(0.49) = 10.25m

  // Translucent curved pressure glass shell
  const glassDomeGeo = new THREE.SphereGeometry(
    domeR - 0.03,
    36,
    18,
    0,
    Math.PI * 2,
    phiCrown,
    Math.PI * 0.5 - phiCrown + 0.03
  );
  const glassDome = new THREE.Mesh(glassDomeGeo, materials.pressureGlass);
  glassDome.position.y = domeCenterY;
  glassDome.renderOrder = 3;
  glassDome.castShadow = false;
  glassDome.receiveShadow = false;
  domeGroup.add(glassDome);

  // 12 Crisp Titanium Meridian Structural Arch Ribs
  const meridianCount = 12;
  const latPhis = [0.76, 1.08, 1.38];

  for (let i = 0; i < meridianCount; i++) {
    const theta = (i / meridianCount) * Math.PI * 2;
    const pts = [];
    const segs = 14;
    for (let s = 0; s <= segs; s++) {
      const phi = phiCrown + (s / segs) * (Math.PI * 0.5 - phiCrown);
      pts.push(new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta) * (domeR + 0.03),
        domeCenterY + Math.cos(phi) * (domeR + 0.03),
        Math.sin(phi) * Math.sin(theta) * (domeR + 0.03)
      ));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const ribTube = setShadow(
      new THREE.Mesh(new THREE.TubeGeometry(curve, 14, i % 2 === 0 ? 0.082 : 0.056, 7, false), materials.titaniumDark),
      true,
      true
    );
    domeGroup.add(ribTube);
  }

  // 3 Horizontal Latitude Structural Rings + Geodesic Diagonal Cross-Struts (instanced!)
  const geodesicDiagPairs = [];
  for (let li = 0; li < latPhis.length; li++) {
    const phi = latPhis[li];
    const ringR = Math.sin(phi) * (domeR + 0.035);
    const ringY = domeCenterY + Math.cos(phi) * (domeR + 0.035);
    const latRing = new THREE.Mesh(
      new THREE.TorusGeometry(ringR, 0.058, 8, 36),
      materials.titaniumFrame
    );
    latRing.rotation.x = Math.PI * 0.5;
    latRing.position.y = ringY;
    domeGroup.add(latRing);

    // Geodesic triangulating diagonal struts between adjacent latitude bands
    if (li < latPhis.length - 1) {
      const phiNext = latPhis[li + 1];
      for (let i = 0; i < meridianCount; i++) {
        const th0 = (i / meridianCount) * Math.PI * 2;
        const th1 = ((i + 1) / meridianCount) * Math.PI * 2;
        const pA = new THREE.Vector3(
          Math.sin(phi) * Math.cos(th0) * (domeR + 0.02),
          domeCenterY + Math.cos(phi) * (domeR + 0.02),
          Math.sin(phi) * Math.sin(th0) * (domeR + 0.02)
        );
        const pB = new THREE.Vector3(
          Math.sin(phiNext) * Math.cos(th1) * (domeR + 0.02),
          domeCenterY + Math.cos(phiNext) * (domeR + 0.02),
          Math.sin(phiNext) * Math.sin(th1) * (domeR + 0.02)
        );
        geodesicDiagPairs.push([pA, pB]);
      }
    }
  }
  addInstancedTubes(domeGroup, geodesicDiagPairs, 0.03, materials.titaniumFrame, 6, false);

  // Heavy Safety-Orange Docking Ring Crown topping the dome (Y = 10.12 to 10.56)
  const crownBase = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(2.22, 2.38, 0.24, 16), materials.titaniumDark),
    true,
    true
  );
  crownBase.position.y = 10.22;
  domeGroup.add(crownBase);

  const crownOrangeRing = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(2.14, 2.22, 0.28, 16), materials.industrialOrange),
    true,
    true
  );
  crownOrangeRing.position.y = 10.44;
  domeGroup.add(crownOrangeRing);

  const crownCap = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(1.96, 2.12, 0.16, 16), materials.hullGrey),
    true,
    true
  );
  crownCap.position.y = 10.62;
  domeGroup.add(crownCap);

  // =========================================================================
  // 4. WEST CREW HABITAT PRESSURIZED CYLINDER MODULE (HAB-01 // CREW)
  //    Extends W-SW from (-9.5, 4.1, -2.5) to (-15.0, 4.1, -1.8)
  // =========================================================================
  const habStart = new THREE.Vector3(-9.5, 4.1, -2.5);
  const habEnd = new THREE.Vector3(-15.0, 4.1, -1.8);
  const habMid = new THREE.Vector3().addVectors(habStart, habEnd).multiplyScalar(0.5); // (-12.25, 4.1, -2.15)
  const habDx = habStart.x - habEnd.x; // +5.5 (local +X points toward Main Core)
  const habDz = habStart.z - habEnd.z; // -0.7
  const habYaw = Math.atan2(-habDz, habDx); // +0.1266 rad -> local +X maps to (+cos, 0, -sin) = (+0.992, 0, -0.126)

  const habGroup = new THREE.Group();
  habGroup.name = 'WestCrewHabitat';
  habGroup.position.copy(habMid);
  habGroup.rotation.y = habYaw;
  group.add(habGroup);

  const habR = 2.15;
  const habLen = 5.8;

  // Armored ribbed rubber-and-titanium bellows airlock collar visibly bridging Main Core to Hab
  for (let b = 0; b < 5; b++) {
    const bx = 2.02 + b * 0.23;
    const bellowsRib = setShadow(
      new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.13, 10, 24), b % 2 === 0 ? materials.rubberHose : materials.titaniumDark),
      true,
      true
    );
    bellowsRib.rotation.y = Math.PI * 0.5;
    bellowsRib.position.x = bx;
    habGroup.add(bellowsRib);
  }

  const habAirlockTube = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(1.56, 1.56, 2.0, 20), materials.titaniumDark),
    true,
    true
  );
  habAirlockTube.rotation.z = Math.PI * 0.5;
  habAirlockTube.position.x = 2.75;
  habGroup.add(habAirlockTube);

  const habDockCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(2.22, 2.22, 0.34, 24),
    materials.industrialOrangeSolid
  );
  habDockCollar.rotation.z = Math.PI * 0.5;
  habDockCollar.position.x = 2.02;
  habGroup.add(habDockCollar);

  // Main cylindrical white pressure hull (radius 2.15m, length 5.8m, spanning x = -3.78 to +2.02)
  const habHullCenterX = -0.88;
  const habHull = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(habR, habR, habLen, 28), materials.hullWhite),
    true,
    true
  );
  habHull.rotation.z = Math.PI * 0.5;
  habHull.position.x = habHullCenterX;
  habGroup.add(habHull);

  // 4 Bolted Titanium Pressure Hoops encircling the crew habitat
  for (const hx of [-3.08, -1.58, -0.08, 1.42]) {
    const hoop = setShadow(
      new THREE.Mesh(new THREE.TorusGeometry(habR + 0.05, 0.115, 10, 28), materials.titaniumDark),
      true,
      true
    );
    hoop.rotation.y = Math.PI * 0.5;
    hoop.position.x = hx;
    habGroup.add(hoop);

    const clampFlange = new THREE.Mesh(
      new THREE.TorusGeometry(habR + 0.14, 0.04, 6, 28),
      materials.titaniumFrame
    );
    clampFlange.rotation.y = Math.PI * 0.5;
    clampFlange.position.x = hx;
    habGroup.add(clampFlange);
  }

  // Safety-Orange End-Cap Hemisphere + Emergency Escape Hatch at West outer end
  const habCap = setShadow(
    new THREE.Mesh(
      new THREE.SphereGeometry(habR - 0.01, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.5),
      materials.industrialOrange
    ),
    true,
    true
  );
  habCap.rotation.z = Math.PI * 0.5;
  habCap.position.x = habHullCenterX - habLen * 0.5;
  habGroup.add(habCap);

  const habEndRing = new THREE.Mesh(
    new THREE.TorusGeometry(habR + 0.04, 0.1, 10, 28),
    materials.titaniumDark
  );
  habEndRing.rotation.y = Math.PI * 0.5;
  habEndRing.position.x = habHullCenterX - habLen * 0.5;
  habGroup.add(habEndRing);

  // Emergency Escape Hatch on the West hemisphere tip
  const escapeHatch = new THREE.Group();
  escapeHatch.position.x = habHullCenterX - habLen * 0.5 - habR + 0.05;
  escapeHatch.rotation.y = -Math.PI * 0.5;
  habGroup.add(escapeHatch);

  const hatchCoaming = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.82, 0.34, 16), materials.titaniumDark),
    true,
    true
  );
  hatchCoaming.rotation.x = Math.PI * 0.5;
  escapeHatch.add(hatchCoaming);

  const hatchLid = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.68, 0.12, 16), materials.hullGrey);
  hatchLid.rotation.x = Math.PI * 0.5;
  hatchLid.position.z = 0.16;
  escapeHatch.add(hatchLid);

  const hatchWheel = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.032, 8, 16), materials.industrialOrangeSolid);
  hatchWheel.position.z = 0.28;
  escapeHatch.add(hatchWheel);

  const hatchBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), materials.emissiveGreenStatus);
  hatchBeacon.position.set(0, 0.88, 0.08);
  escapeHatch.add(hatchBeacon);

  // 5 Deep-Bevelled Circular Pressure Portholes along BOTH South (+Z) and North (-Z) walls
  const portholeXs = [-2.7, -2.06, -0.86, 0.34, 0.98];
  for (const side of [-1, 1]) {
    for (const px of portholeXs) {
      const ph = createCircularPorthole(0.32, materials, warmWindowMat);
      ph.position.set(px, 0.18, side * (habR - 0.04));
      ph.rotation.y = side > 0 ? 0 : Math.PI;
      habGroup.add(ph);
    }

    // Stenciled HAB-01 // CREW identification plate on South & North flanks
    const habPlate = createStencilPlate('HAB-01', 'CREW // 384 BAR', 1.48, 0.66, materials);
    habPlate.position.set(-0.86, -0.78, side * (habR + 0.04));
    habPlate.rotation.y = side > 0 ? 0 : Math.PI;
    habPlate.rotation.x = side > 0 ? 0.34 : -0.34;
    habGroup.add(habPlate);
  }

  // Dorsal Exterior Maintenance Catwalk & Gas Tank Racks atop West Crew Habitat
  const dorsalCatwalkY = habR + 0.24;
  const dorsalWalk = setShadow(
    new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.08, 1.05), materials.grating),
    true,
    true
  );
  dorsalWalk.position.set(habHullCenterX, dorsalCatwalkY, 0);
  habGroup.add(dorsalWalk);

  const habPostPairs = [];
  for (const sx of [-2.9, -1.3, 0.3, 1.45]) {
    for (const sz of [-0.46, 0.46]) {
      habPostPairs.push([new THREE.Vector3(sx, habR - 0.1, sz), new THREE.Vector3(sx, dorsalCatwalkY, sz)]);
    }
  }
  addInstancedTubes(habGroup, habPostPairs, 0.04, materials.titaniumDark, 6, false);

  for (const sz of [-0.5, 0.5]) {
    addHandrail(
      habGroup,
      new THREE.Vector3(habHullCenterX - 2.5, dorsalCatwalkY + 0.04, sz),
      new THREE.Vector3(habHullCenterX + 2.5, dorsalCatwalkY + 0.04, sz),
      materials,
      { height: 0.92, kickplate: true, stanchionSpacing: 1.3 }
    );
  }

  // Dorsal twin horizontal pressurized gas bottle racks strapped along upper flanks
  for (const side of [-1, 1]) {
    for (let t = 0; t < 2; t++) {
      const tank = setShadow(
        new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 2.15, 12), materials.hullGrey),
        false,
        true
      );
      tank.rotation.z = Math.PI * 0.5;
      tank.position.set(habHullCenterX, habR - 0.18 + t * 0.28, side * (0.98 + t * 0.26));
      habGroup.add(tank);

      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.03, 6, 12), materials.industrialOrangeSolid);
      strap.rotation.y = Math.PI * 0.5;
      strap.position.set(habHullCenterX - 0.7, habR - 0.18 + t * 0.28, side * (0.98 + t * 0.26));
      habGroup.add(strap);

      const strap2 = strap.clone();
      strap2.position.x = habHullCenterX + 0.7;
      habGroup.add(strap2);
    }
  }

  // 2 Heavy Terrain-Grounded A-Frame Titanium Cradle Bents under West Crew Habitat
  const habPerpXZ = new THREE.Vector3(Math.sin(habYaw), 0, Math.cos(habYaw)).normalize();
  const habCradleXs = [-2.45, 0.75];
  habCradleXs.forEach((localX, idx) => {
    const wx = habMid.x + Math.cos(habYaw) * localX;
    const wz = habMid.z - Math.sin(habYaw) * localX;
    addGroundedAFrameCradle(group, new THREE.Vector3(wx, habMid.y, wz), habPerpXZ, habR, materials, `HabCradle_${idx}`);
  });

  // Warm exterior accent PointLight spilling from the West Crew Habitat portholes
  const habWarmFill = new THREE.PointLight(PALETTE.interiorAmber, 12, 14, 1.85);
  habWarmFill.position.set(-12.2, 3.8, 0.3);
  habWarmFill.userData = { baseIntensity: 12, role: 'interior' };
  group.add(habWarmFill);
  lights.push(habWarmFill);

  // =========================================================================
  // 5. NORTH-EAST DEEP-SEA RESEARCH LABORATORY (LAB-02 // BIO-GEO)
  //    Extends NE from (+0.4, 4.1, -7.2) to (+5.4, 4.1, -9.2)
  //    Ends cleanly around X = 5.8 (4.4m clearance from Pad B crane left rail X = 10.2!)
  // =========================================================================
  const labStart = new THREE.Vector3(0.4, 4.1, -7.2);
  const labEnd = new THREE.Vector3(4.55, 4.1, -8.86); // End-cap & Niskin rack reach X ~ 5.82
  const labMid = new THREE.Vector3().addVectors(labStart, labEnd).multiplyScalar(0.5);
  const labDx = labEnd.x - labStart.x; // +4.15
  const labDz = labEnd.z - labStart.z; // -1.66
  const labYaw = Math.atan2(-labDz, labDx); // +0.3805 rad (+21.8 deg) -> local +X points NE

  const labGroup = new THREE.Group();
  labGroup.name = 'NorthEastResearchLab';
  labGroup.position.copy(labMid);
  labGroup.rotation.y = labYaw;
  group.add(labGroup);

  const labR = 1.86;
  const labLen = 3.8;
  const labHullCenterX = 0.32;

  // Armored airlock bellows visibly bridging Main Core (x ~ -2.3) into LAB-02 hull (x = -1.58)
  const labBellowsCore = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(1.56, 1.56, 1.75, 18), materials.titaniumDark),
    true,
    true
  );
  labBellowsCore.rotation.z = Math.PI * 0.5;
  labBellowsCore.position.x = -2.35;
  labGroup.add(labBellowsCore);

  for (let b = 0; b < 4; b++) {
    const rib = new THREE.Mesh(
      new THREE.TorusGeometry(1.62, 0.12, 8, 20),
      b % 2 === 0 ? materials.rubberHose : materials.titaniumFrame
    );
    rib.rotation.y = Math.PI * 0.5;
    rib.position.x = -1.72 - b * 0.22;
    labGroup.add(rib);
  }

  // Main white-and-grey pressurized laboratory cylinder hull (local x = -1.58 to +2.22)
  const labHull = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(labR, labR, labLen, 24), materials.hullWhite),
    true,
    true
  );
  labHull.rotation.z = Math.PI * 0.5;
  labHull.position.x = labHullCenterX;
  labGroup.add(labHull);

  // Grey instrumentation center sleeve & safety-orange outer pressure collar
  const labGreyBelt = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(labR + 0.03, labR + 0.03, 1.4, 24), materials.hullGrey),
    true,
    true
  );
  labGreyBelt.rotation.z = Math.PI * 0.5;
  labGreyBelt.position.x = -0.1;
  labGroup.add(labGreyBelt);

  const labOrangeCollar = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(labR + 0.06, labR + 0.06, 0.44, 24), materials.industrialOrange),
    true,
    true
  );
  labOrangeCollar.rotation.z = Math.PI * 0.5;
  labOrangeCollar.position.x = 1.54;
  labGroup.add(labOrangeCollar);

  // 3 Heavy titanium pressure hoops
  for (const lx of [-1.42, 0.52, 2.02]) {
    const hoop = setShadow(
      new THREE.Mesh(new THREE.TorusGeometry(labR + 0.06, 0.1, 8, 24), materials.titaniumDark),
      true,
      true
    );
    hoop.rotation.y = Math.PI * 0.5;
    hoop.position.x = lx;
    labGroup.add(hoop);
  }

  // Bevelled NE outer bulkhead end dome (reaches local X = 2.22 + 0.92 = 3.14 -> world X = 5.42!)
  const labOuterEnd = labHullCenterX + labLen * 0.5; // +2.22
  const labCap = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(1.18, labR, 0.78, 24), materials.hullGrey),
    true,
    true
  );
  labCap.rotation.z = -Math.PI * 0.5;
  labCap.position.x = labOuterEnd + 0.39;
  labGroup.add(labCap);

  const labEndHatch = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.24, 16), materials.titaniumDark),
    true,
    true
  );
  labEndHatch.rotation.z = Math.PI * 0.5;
  labEndHatch.position.x = labOuterEnd + 0.84;
  labGroup.add(labEndHatch);

  // Cool Cyan-White Bio-Lab Observation Bays along South-East (+Z) and North-West (-Z) flanks
  for (const side of [-1, 1]) {
    for (const bx of [-0.62, 1.02]) {
      const bay = createRecessedSlitWindow(1.18, 0.74, 3, materials, bioLabGlowMat);
      bay.position.set(bx, 0.14, side * (labR - 0.02));
      bay.rotation.y = side > 0 ? 0 : Math.PI;
      labGroup.add(bay);
    }

    // Stenciled LAB-02 // BIO-GEO module plate
    const labPlate = createStencilPlate('LAB-02', 'BIO-GEO // RESEARCH', 1.45, 0.64, materials, {
      bg: '#dce4ea',
      fg: '#152530',
      accent: '#1b89a6',
    });
    labPlate.position.set(0.24, -0.78, side * (labR + 0.05));
    labPlate.rotation.y = side > 0 ? 0 : Math.PI;
    labPlate.rotation.x = side > 0 ? 0.36 : -0.36;
    labGroup.add(labPlate);
  }

  // Dorsal Thermal Radiator Fin Banks atop LAB-02
  for (const side of [-1, 1]) {
    const rad = createHeatExchangerBank(2.1, 0.56, 12, materials);
    rad.position.set(0.2, labR + 0.26, side * 0.76);
    rad.rotation.x = side * 0.58;
    labGroup.add(rad);
  }

  // Exterior Water-Sampling Niskin Rosette Carousel Rack mounted at NE outer tip (reaches X ~ 5.82)
  const rosetteGroup = new THREE.Group();
  rosetteGroup.position.set(labOuterEnd + 1.24, -0.22, 0);
  labGroup.add(rosetteGroup);

  // Compact davit support boom from lab end cap
  addBoxBeam(
    labGroup,
    new THREE.Vector3(labOuterEnd + 0.65, 1.05, 0),
    new THREE.Vector3(labOuterEnd + 1.24, 1.05, 0),
    0.12,
    0.14,
    materials.industrialOrangeSolid,
    false,
    true
  );
  addTube(
    labGroup,
    new THREE.Vector3(labOuterEnd + 1.24, 1.05, 0),
    new THREE.Vector3(labOuterEnd + 1.24, 0.45, 0),
    0.025,
    materials.chromeHydraulic,
    6,
    false
  );

  // Rosette protective titanium cage rings
  for (const ry of [-0.42, 0.0, 0.42]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.032, 6, 18), materials.titaniumFrame);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = ry;
    rosetteGroup.add(ring);
  }
  // 10 Cylindrical Niskin water-sampling bottles arranged in carousel (instanced!)
  const niskinBodies = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.058, 0.058, 0.74, 8), materials.hullGrey, 10);
  const niskinCaps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.064, 0.064, 0.06, 8), materials.industrialOrangeSolid, 10);
  const nm = new THREE.Matrix4();
  for (let n = 0; n < 10; n++) {
    const na = (n / 10) * Math.PI * 2;
    const bx = Math.cos(na) * 0.36;
    const bz = Math.sin(na) * 0.36;
    nm.makeTranslation(bx, 0, bz);
    niskinBodies.setMatrixAt(n, nm);
    nm.makeTranslation(bx, 0.38, bz);
    niskinCaps.setMatrixAt(n, nm);
  }
  niskinBodies.instanceMatrix.needsUpdate = true;
  niskinCaps.instanceMatrix.needsUpdate = true;
  rosetteGroup.add(niskinBodies);
  rosetteGroup.add(niskinCaps);
  // Central CTD telemetry probe cylinder
  const ctdProbe = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.96, 10), materials.titaniumDark);
  rosetteGroup.add(ctdProbe);

  // 2 Grounded A-Frame Titanium Cradle Bents supporting LAB-02 into sloped NE seabed
  const labPerpXZ = new THREE.Vector3(Math.sin(labYaw), 0, Math.cos(labYaw)).normalize();
  const labCradleXs = [-1.05, 1.55];
  labCradleXs.forEach((localX, idx) => {
    const wx = labMid.x + Math.cos(labYaw) * localX;
    const wz = labMid.z - Math.sin(labYaw) * localX;
    addGroundedAFrameCradle(group, new THREE.Vector3(wx, labMid.y, wz), labPerpXZ, labR, materials, `LabCradle_${idx}`);
  });

  // Cool bio-lab exterior accent PointLight contrasting cleanly with warm amber main core
  const labCyanFill = new THREE.PointLight(0x7aeaff, 11, 14, 1.85);
  labCyanFill.position.set(2.8, 4.0, -6.5);
  labCyanFill.userData = { baseIntensity: 11, role: 'interior' };
  group.add(labCyanFill);
  lights.push(labCyanFill);

  // =========================================================================
  // 6. ELEVATED SENSOR, ACOUSTIC & COMMUNICATIONS SPIRE (Y = 10.2 to 22.6)
  // =========================================================================
  const spireGroup = new THREE.Group();
  spireGroup.name = 'CommunicationsSpire';
  spireGroup.position.set(BX, 0, BZ);
  group.add(spireGroup);

  const spireLevels = [
    { y: 10.62, hw: 1.42 },
    { y: 12.5, hw: 1.24 },
    { y: 14.4, hw: 1.06 }, // Lower maintenance deck
    { y: 16.3, hw: 0.9 },
    { y: 18.2, hw: 0.74 }, // Upper maintenance deck
    { y: 19.65, hw: 0.6 },
    { y: 21.0, hw: 0.44 }, // Pinnacle cap
  ];

  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  // Base bolted leg shoes anchored squarely on the dome crown cap
  for (const [cx, cz] of corners) {
    const shoe = setShadow(
      new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.42), materials.titaniumDark),
      true,
      true
    );
    shoe.position.set(cx * spireLevels[0].hw, spireLevels[0].y + 0.08, cz * spireLevels[0].hw);
    spireGroup.add(shoe);
  }

  // Tapered 4-leg titanium lattice tower with horizontal girts & X-bracing (instanced!)
  const spireLegPairs = [];
  const spireGirtPairs = [];
  const spireDiagPairs = [];
  for (let li = 0; li < spireLevels.length - 1; li++) {
    const L0 = spireLevels[li];
    const L1 = spireLevels[li + 1];

    for (let ci = 0; ci < 4; ci++) {
      const [x0, z0] = corners[ci];
      const [x1, z1] = corners[(ci + 1) % 4];

      const pA0 = new THREE.Vector3(x0 * L0.hw, L0.y, z0 * L0.hw);
      const pA1 = new THREE.Vector3(x0 * L1.hw, L1.y, z0 * L1.hw);
      const pB0 = new THREE.Vector3(x1 * L0.hw, L0.y, z1 * L0.hw);
      const pB1 = new THREE.Vector3(x1 * L1.hw, L1.y, z1 * L1.hw);

      spireLegPairs.push([pA0, pA1]);
      spireGirtPairs.push([pA1, pB1]);
      spireDiagPairs.push([pA0, pB1], [pB0, pA1]);
    }
  }
  addInstancedTubes(spireGroup, spireLegPairs, 0.092, materials.titaniumDark, 8, true);
  addInstancedTubes(spireGroup, spireGirtPairs, 0.055, materials.titaniumFrame, 6, false);
  addInstancedTubes(spireGroup, spireDiagPairs, 0.036, materials.titaniumFrame, 6, false);

  // Central internal core conduit & vertical access ladder up the spire
  const coreConduit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.18, 10.4, 10),
    materials.titaniumDark
  );
  coreConduit.position.y = 15.8;
  spireGroup.add(coreConduit);

  const orangeUmbilical = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.055, 10.2, 8),
    materials.industrialOrangeSolid
  );
  orangeUmbilical.position.set(0.22, 15.7, 0.05);
  spireGroup.add(orangeUmbilical);

  // Two Cantilevered Octagonal Maintenance Decks at Y = 14.4 and Y = 18.2
  const spireDeckSpecs = [
    { y: 14.4, r: 2.26, legHw: 1.06 },
    { y: 18.2, r: 1.66, legHw: 0.74 },
  ];
  for (const ds of spireDeckSpecs) {
    const deck = setShadow(
      new THREE.Mesh(new THREE.CylinderGeometry(ds.r, ds.r * 0.96, 0.14, 8), materials.grating),
      true,
      true
    );
    deck.position.y = ds.y;
    deck.rotation.y = Math.PI / 8;
    spireGroup.add(deck);

    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(ds.r + 0.04, ds.r + 0.04, 0.16, 8),
      materials.titaniumDark
    );
    rim.position.y = ds.y - 0.02;
    rim.rotation.y = Math.PI / 8;
    spireGroup.add(rim);

    // 8 Diagonal cantilever knee braces supporting deck rim from lower tower legs
    for (let i = 0; i < 8; i++) {
      const a0 = (i * Math.PI) / 4 + Math.PI / 8;
      const a1 = ((i + 1) * Math.PI) / 4 + Math.PI / 8;
      const pRim0 = new THREE.Vector3(Math.cos(a0) * (ds.r - 0.06), ds.y + 0.08, Math.sin(a0) * (ds.r - 0.06));
      const pRim1 = new THREE.Vector3(Math.cos(a1) * (ds.r - 0.06), ds.y + 0.08, Math.sin(a1) * (ds.r - 0.06));

      addHandrail(spireGroup, pRim0, pRim1, materials, {
        height: 0.96,
        kickplate: true,
        stanchionSpacing: 1.4,
      });

      const braceTop = new THREE.Vector3(Math.cos(a0) * (ds.r - 0.18), ds.y - 0.08, Math.sin(a0) * (ds.r - 0.18));
      const braceBot = new THREE.Vector3(Math.cos(a0) * ds.legHw, ds.y - 1.15, Math.sin(a0) * ds.legHw);
      addTube(spireGroup, braceBot, braceTop, 0.048, materials.titaniumFrame, 6, false);
    }
  }

  // Rotating Flat-Panel Telemetry Radar Bar (Y = 16.5, counter-rotating in update)
  const radarAssembly = new THREE.Group();
  radarAssembly.position.y = 16.5;
  spireGroup.add(radarAssembly);

  const radarPedestal = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.56, 12), materials.titaniumDark),
    true,
    true
  );
  radarAssembly.add(radarPedestal);

  const radarCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.36, 0.12, 12),
    materials.industrialOrangeSolid
  );
  radarCollar.position.y = 0.22;
  radarAssembly.add(radarCollar);

  const radarBar = setShadow(
    new THREE.Mesh(new THREE.BoxGeometry(2.95, 0.34, 0.24), materials.hullWhiteClean),
    true,
    true
  );
  radarBar.position.y = 0.44;
  radarAssembly.add(radarBar);

  const radarBack = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.24, 0.14), materials.titaniumDark);
  radarBack.position.set(0, 0.44, -0.14);
  radarAssembly.add(radarBack);

  const radarStrip = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.07, 0.04), materials.industrialOrangeSolid);
  radarStrip.position.set(0, 0.44, 0.13);
  radarAssembly.add(radarStrip);

  // Rotating Multi-Beam Acoustic Sonar Dish (Y = 19.6, smoothly rotating in update)
  const sonarDishAssembly = new THREE.Group();
  sonarDishAssembly.position.y = 19.4;
  spireGroup.add(sonarDishAssembly);

  const sonarTurntable = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.54, 0.42, 14), materials.titaniumDark),
    true,
    true
  );
  sonarDishAssembly.add(sonarTurntable);

  // Yoke arms supporting angled parabolic dish
  for (const sx of [-0.42, 0.42]) {
    const yokeArm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.72, 0.24), materials.industrialOrangeSolid);
    yokeArm.position.set(sx, 0.46, 0);
    sonarDishAssembly.add(yokeArm);
  }

  const dishPivot = new THREE.Group();
  dishPivot.position.set(0, 0.78, 0.12);
  dishPivot.rotation.x = -0.32; // Slightly tilted upward scanning the water column
  sonarDishAssembly.add(dishPivot);

  // Parabolic dish geometry via LatheGeometry
  const dishPts = [];
  for (let i = 0; i <= 10; i++) {
    const r = (i / 10) * 1.24;
    const y = (r * r) * 0.28;
    dishPts.push(new THREE.Vector2(r, y));
  }
  const dishGeo = new THREE.LatheGeometry(dishPts, 24);
  dishGeo.rotateX(Math.PI * 0.5);

  const dishFrontMat = materials.hullWhiteClean.clone();
  dishFrontMat.side = THREE.DoubleSide;
  const dishMesh = setShadow(new THREE.Mesh(dishGeo, dishFrontMat), true, true);
  dishPivot.add(dishMesh);

  const dishRim = new THREE.Mesh(new THREE.TorusGeometry(1.24, 0.055, 8, 28), materials.titaniumDark);
  dishRim.position.z = 1.24 * 1.24 * 0.28;
  dishPivot.add(dishRim);

  const dishBacking = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.26, 0.28, 12), materials.titaniumDark);
  dishBacking.rotation.x = Math.PI * 0.5;
  dishBacking.position.z = -0.14;
  dishPivot.add(dishBacking);

  // Feed-horn tripod struts + glowing cyan acoustic transducer
  const hornTip = new THREE.Vector3(0, 0, 1.05);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const basePt = new THREE.Vector3(Math.cos(a) * 1.02, Math.sin(a) * 1.02, 0.3);
    addTube(dishPivot, basePt, hornTip, 0.025, materials.titaniumFrame, 6, false);
  }
  const feedHorn = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.08, 0.26, 12), materials.titaniumDark);
  feedHorn.rotation.x = Math.PI * 0.5;
  feedHorn.position.copy(hornTip);
  dishPivot.add(feedHorn);

  const hornGlow = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 10), materials.emissiveCyanHolo);
  hornGlow.position.set(0, 0, 0.92);
  dishPivot.add(hornGlow);

  // Dual Sweeping High-Intensity Searchlight Turrets on Opposing Outriggers at Y = 14.6
  const searchlightTurrets = [];

  function buildSearchlightTurret({
    armAngle,
    baseYaw,
    sweepAmp,
    sweepSpeed,
    sweepPhase,
    pitchBase,
    intensity,
    distance,
    castShadow,
  }) {
    const armLen = 2.65;
    const tipX = Math.cos(armAngle) * armLen;
    const tipZ = Math.sin(armAngle) * armLen;
    const mountY = 14.6;

    // Cantilevered titanium outrigger truss arm
    const pInner = new THREE.Vector3(Math.cos(armAngle) * 1.02, mountY, Math.sin(armAngle) * 1.02);
    const pOuter = new THREE.Vector3(tipX, mountY, tipZ);
    const pLow = new THREE.Vector3(Math.cos(armAngle) * 1.15, mountY - 1.25, Math.sin(armAngle) * 1.15);

    addBoxBeam(spireGroup, pInner, pOuter, 0.18, 0.22, materials.titaniumDark, true, true);
    addTube(spireGroup, pLow, pOuter, 0.075, materials.titaniumFrame, 8, false, true);

    const mountCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.32, 0.24, 12),
      materials.industrialOrangeSolid
    );
    mountCollar.position.set(tipX, mountY + 0.14, tipZ);
    spireGroup.add(mountCollar);

    // Yaw pivot group
    const yawGroup = new THREE.Group();
    yawGroup.position.set(tipX, mountY + 0.36, tipZ);
    yawGroup.rotation.y = baseYaw;
    spireGroup.add(yawGroup);

    // Gimbal U-yoke
    const yokeBase = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.1, 0.26), materials.titaniumDark);
    yawGroup.add(yokeBase);
    for (const sx of [-0.36, 0.36]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.48, 0.22), materials.titaniumFrame);
      arm.position.set(sx, 0.24, 0);
      yawGroup.add(arm);
    }

    // Pitch pivot group (local +Z is forward beam direction; positive X rotation pitches DOWNWARD!)
    const pitchGroup = new THREE.Group();
    pitchGroup.position.set(0, 0.42, 0);
    pitchGroup.rotation.x = pitchBase;
    yawGroup.add(pitchGroup);

    // Armored floodlight housing drum
    const housing = setShadow(
      new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.28, 0.72, 16), materials.titaniumDark),
      true,
      true
    );
    housing.rotation.x = Math.PI * 0.5;
    pitchGroup.add(housing);

    // 8 Radial cooling fins along housing body
    for (let f = 0; f < 8; f++) {
      const fa = (f / 8) * Math.PI * 2;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.52), materials.titaniumFrame);
      fin.position.set(Math.cos(fa) * 0.32, Math.sin(fa) * 0.32, -0.05);
      fin.rotation.z = fa + Math.PI * 0.5;
      pitchGroup.add(fin);
    }

    // Safety-orange front weatherproof bezel cowl
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.33, 0.16, 16), materials.industrialOrangeSolid);
    bezel.rotation.x = Math.PI * 0.5;
    bezel.position.z = 0.36;
    pitchGroup.add(bezel);

    // Protective front wire cage bars
    for (let c = 0; c < 2; c++) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.64, 6), materials.titaniumDark);
      bar.rotation.z = c * Math.PI * 0.5;
      bar.position.z = 0.43;
      pitchGroup.add(bar);
    }

    // High-intensity glowing white emitter lens
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.28, 18), searchLensMat);
    lens.position.z = 0.39;
    pitchGroup.add(lens);

    // Crisp subtle white lens flare sprite (natural HDR bloom provides halation)
    let flareSprite = null;
    if (sprites?.glowWhite) {
      const flareMat = new THREE.SpriteMaterial({
        map: sprites.glowWhite,
        color: PALETTE.searchlightWhite,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      flareSprite = new THREE.Sprite(flareMat);
      flareSprite.position.z = 0.46;
      flareSprite.scale.set(0.95, 0.95, 1);
      flareSprite.renderOrder = 7;
      pitchGroup.add(flareSprite);
    }

    // Real Three.js SpotLight aligned strictly along local +Z
    const spotLight = new THREE.SpotLight(
      PALETTE.searchlightWhite,
      intensity,
      distance,
      0.38,
      0.65,
      1.35
    );
    spotLight.position.set(0, 0, 0.38);
    spotLight.target.position.set(0, 0, 26);
    spotLight.castShadow = castShadow;
    if (castShadow) {
      spotLight.shadow.mapSize.set(1024, 1024);
      spotLight.shadow.bias = -0.0005;
      spotLight.shadow.camera.near = 2.0;
      spotLight.shadow.camera.far = distance;
    }
    spotLight.userData = { baseIntensity: intensity, role: 'searchlight' };
    pitchGroup.add(spotLight);
    pitchGroup.add(spotLight.target);
    lights.push(spotLight);

    // Soft underwater volumetric beam cone aligned along local +Z
    const beamMesh = createVolumetricBeamMesh({
      topRadius: 0.22,
      bottomRadius: 4.8,
      length: 30,
      color: PALETTE.searchlightBeam,
      opacity: 0.20,
      power: 2.15,
    });
    beamMesh.position.set(0, 0, 0.42);
    pitchGroup.add(beamMesh);
    beamMaterials.push(beamMesh.material);

    searchlightTurrets.push({
      yawGroup,
      pitchGroup,
      spotLight,
      flareSprite,
      baseYaw,
      sweepAmp,
      sweepSpeed,
      sweepPhase,
      pitchBase,
    });
  }

  // Primary Hero Searchlight (East-South-East outrigger -> sweeps Pad B, Pad E & seabed plateau)
  buildSearchlightTurret({
    armAngle: 0.42, // ESE outrigger
    baseYaw: 1.28, // Sweeps across East Construction Yard & South-East Diver Yard
    sweepAmp: 0.56,
    sweepSpeed: 0.34,
    sweepPhase: 0.2,
    pitchBase: 0.45,
    intensity: 105,
    distance: 70,
    castShadow: true,
  });

  // Secondary Sweeping Searchlight (West-South-West outrigger -> sweeps Pad C Sub Dock & West Hab)
  buildSearchlightTurret({
    armAngle: 2.52, // WSW outrigger
    baseYaw: -0.58, // Sweeps across SW Sub Dock & West Crew Habitat
    sweepAmp: 0.54,
    sweepSpeed: 0.29,
    sweepPhase: 2.35,
    pitchBase: 0.43,
    intensity: 90,
    distance: 66,
    castShadow: false,
  });

  // Top Pinnacle Telemetry Antenna Whip & Blinking Navigation Warning Beacons (Y = 21.0 to 22.6)
  const pinnacleCap = setShadow(
    new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.68, 0.22, 8), materials.titaniumDark),
    true,
    true
  );
  pinnacleCap.position.y = 21.05;
  spireGroup.add(pinnacleCap);

  const whipMast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.085, 1.55, 8),
    materials.chromeHydraulic
  );
  whipMast.position.y = 21.85;
  spireGroup.add(whipMast);

  // Crossed hydro-acoustic / VHF telemetry dipole arms
  for (let d = 0; d < 2; d++) {
    const dy = 21.5 + d * 0.42;
    const dLen = 1.15 - d * 0.32;
    for (const rotY of [0, Math.PI * 0.5]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, dLen, 6), materials.titaniumFrame);
      arm.rotation.z = Math.PI * 0.5;
      arm.rotation.y = rotY;
      arm.position.y = dy;
      spireGroup.add(arm);
    }
  }

  // Blinking safety-orange navigation warning beacons (pinnacle crown + 2 upper deck corners)
  const beaconFlares = [];
  const beaconCoords = [
    new THREE.Vector3(0, 22.62, 0),
    new THREE.Vector3(1.58, 19.35, 0.64),
    new THREE.Vector3(-1.58, 19.35, -0.64),
  ];

  for (let bi = 0; bi < beaconCoords.length; bi++) {
    const pos = beaconCoords[bi];
    const bRadius = bi === 0 ? 0.14 : 0.095;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(bRadius, 12, 10), beaconMat);
    bulb.position.copy(pos);
    spireGroup.add(bulb);

    // Tiny protective cage ring around beacon
    const cage = new THREE.Mesh(new THREE.TorusGeometry(bRadius * 1.25, 0.018, 6, 12), materials.titaniumDark);
    cage.rotation.x = Math.PI * 0.5;
    cage.position.copy(pos);
    spireGroup.add(cage);

    if (sprites?.glowOrange) {
      const fMat = new THREE.SpriteMaterial({
        map: sprites.glowOrange,
        color: 0xff8a33,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const flare = new THREE.Sprite(fMat);
      flare.position.copy(pos);
      const baseScale = bi === 0 ? 0.68 : 0.48;
      flare.scale.set(baseScale, baseScale, 1);
      flare.userData.baseScale = baseScale;
      flare.renderOrder = 7;
      spireGroup.add(flare);
      beaconFlares.push(flare);
    }
  }

  // =========================================================================
  // 7. ELEVATED PRESSURIZED TRANSFER BRIDGES & ARMORED CORRIDORS
  // =========================================================================
  const bridgesGroup = new THREE.Group();
  bridgesGroup.name = 'PressurizedTransferBridges';
  group.add(bridgesGroup);

  // 7A. East Pressurized Skybridge to Pad B: (+2.0, 3.8, -2.5) -> (+7.8, 3.8, -2.5)
  //     Leaves clean clearance west of Pad B crane left rail (X = 10.2)!
  buildPressurizedCorridor(
    bridgesGroup,
    new THREE.Vector3(2.0, 3.8, -2.5),
    new THREE.Vector3(7.8, 3.8, -2.5),
    {
      radius: 1.05,
      hullMat: materials.hullWhite,
      materials,
      windowMat: warmWindowMat,
      ribSpacing: 1.15,
      pierFractions: [0.5],
      extendBack: 0.65,
      extendFront: 0.0,
      windowCount: 3,
    }
  );

  // Pad B Landing Tower Vestibule at (+7.8, 3.8, -2.5) + Exterior Staircase down to Pad B (Y = 0.4)
  const towerX = 7.8;
  const towerZ = -2.5;
  const towerDeckY = 2.82;

  const vestibule = setShadow(
    new THREE.Mesh(new THREE.BoxGeometry(2.05, 2.35, 2.25), materials.hullWhite),
    true,
    true
  );
  vestibule.position.set(towerX, towerDeckY + 1.18, towerZ);
  bridgesGroup.add(vestibule);

  const vestibuleRoof = setShadow(
    new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.24, 2.46), materials.titaniumDark),
    true,
    true
  );
  vestibuleRoof.position.set(towerX, towerDeckY + 2.42, towerZ);
  bridgesGroup.add(vestibuleRoof);

  const vestibuleBand = new THREE.Mesh(
    new THREE.BoxGeometry(2.12, 0.28, 2.32),
    materials.industrialOrangeSolid
  );
  vestibuleBand.position.set(towerX, towerDeckY + 2.02, towerZ);
  bridgesGroup.add(vestibuleBand);

  // South exit bulkhead door on Pad B landing tower opening onto the staircase landing
  const towerDoor = createBulkheadDoor(materials);
  towerDoor.scale.set(0.86, 0.86, 0.86);
  towerDoor.position.set(towerX, towerDeckY + 1.02, towerZ + 1.12);
  bridgesGroup.add(towerDoor);

  // Stencil plate facing East toward Pad B construction yard
  const towerPlate = createStencilPlate('BAY-B', 'PAD B TRANSFER', 1.32, 0.58, materials);
  towerPlate.position.set(towerX + 1.06, towerDeckY + 1.25, towerZ);
  towerPlate.rotation.y = Math.PI * 0.5;
  bridgesGroup.add(towerPlate);

  // Elevated grating landing deck & handrails wrapping South exit of landing tower
  const landingDeck = setShadow(
    new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.14, 3.65), materials.grating),
    true,
    true
  );
  landingDeck.position.set(towerX, towerDeckY, towerZ + 0.58);
  bridgesGroup.add(landingDeck);

  // Landing deck handrails (East & West flanks of the south porch)
  for (const sx of [-1.12, 1.12]) {
    addHandrail(
      bridgesGroup,
      new THREE.Vector3(towerX + sx, towerDeckY + 0.06, towerZ + 1.1),
      new THREE.Vector3(towerX + sx, towerDeckY + 0.06, towerZ + 2.36),
      materials,
      { height: 0.98, kickplate: true, stanchionSpacing: 1.1 }
    );
  }

  // 4 Grounded corner support legs for Pad B Landing Tower (extending 1.6m below Pad B deck Y = 0.4)
  const towerLegPts = [
    [towerX - 0.95, towerZ - 0.95],
    [towerX + 0.95, towerZ - 0.95],
    [towerX - 0.95, towerZ + 2.25],
    [towerX + 0.95, towerZ + 2.25],
  ];
  for (const [lx, lz] of towerLegPts) {
    addGroundedPiling(bridgesGroup, lx, lz, towerDeckY, 0.16, materials, {
      embedDepth: 1.6,
      castShadow: true,
      footScale: 0.95,
    });
  }
  // Cross-bracing under landing tower
  addTube(
    bridgesGroup,
    new THREE.Vector3(towerX - 0.95, towerDeckY - 0.2, towerZ - 0.95),
    new THREE.Vector3(towerX + 0.95, 0.75, towerZ - 0.95),
    0.055,
    materials.titaniumFrame,
    6,
    false
  );
  addTube(
    bridgesGroup,
    new THREE.Vector3(towerX + 0.95, towerDeckY - 0.2, towerZ - 0.95),
    new THREE.Vector3(towerX - 0.95, 0.75, towerZ - 0.95),
    0.055,
    materials.titaniumFrame,
    6,
    false
  );

  // Exterior Titanium Staircase descending cleanly from (+7.8, 2.82, -0.14) down to Pad B deck Y = 0.4 at (+7.8, 0.4, +3.45)
  addStairFlight(
    bridgesGroup,
    new THREE.Vector3(towerX, towerDeckY, towerZ + 2.36),
    new THREE.Vector3(towerX, PADS.construction.y, towerZ + 5.95),
    1.55,
    materials
  );

  // 7B. South-West Crew Boarding Tube toward Pad C Sub Dock:
  //     Sloped armored pressure corridor from (-7.2, 3.5, +1.8) into Pad C dock control house (-10.4, 2.2, +9.6)
  buildPressurizedCorridor(
    bridgesGroup,
    new THREE.Vector3(-7.2, 3.5, 1.8),
    new THREE.Vector3(-10.4, 2.2, 9.6),
    {
      radius: 1.04,
      hullMat: materials.hullWhite,
      materials,
      windowMat: warmWindowMat,
      ribSpacing: 1.25,
      pierFractions: [0.34, 0.68],
      extendBack: 0.85,
      extendFront: 0.45,
      windowCount: 4,
    }
  );

  // Grounded Pad C docking abutment collar at (-10.4, 2.2, +9.6)
  const subDockCollarY = getTerrainHeight(-10.4, 9.6);
  const subDockAbutH = (2.2 - 1.0) - (subDockCollarY - 1.6);
  const subDockAbut = setShadow(
    new THREE.Mesh(new THREE.BoxGeometry(2.15, Math.max(1.2, subDockAbutH), 1.45), materials.plinthSlate),
    true,
    true
  );
  subDockAbut.position.set(-10.4, subDockCollarY - 1.6 + Math.max(1.2, subDockAbutH) * 0.5, 9.6);
  subDockAbut.rotation.y = Math.atan2(-3.2, 7.8);
  bridgesGroup.add(subDockAbut);

  // 7C. South Transfer Corridor toward Pad E Diver Yard:
  //     Armored seabed walkway tunnel from (-1.6, 2.6, +2.4) down gently to (+0.4, 1.1, +10.8)
  buildPressurizedCorridor(
    bridgesGroup,
    new THREE.Vector3(-1.6, 2.6, 2.4),
    new THREE.Vector3(0.4, 1.1, 10.8),
    {
      radius: 1.02,
      hullMat: materials.hullGrey,
      materials,
      windowMat: warmWindowMat,
      ribSpacing: 1.22,
      pierFractions: [0.28, 0.62, 0.92],
      extendBack: 0.95,
      extendFront: 0.35,
      windowCount: 4,
    }
  );

  // Grounded Pad E airlock portal & entry threshold apron at (+0.4, 1.1, +10.8)
  const padETY = getTerrainHeight(0.4, 10.8);
  const padEPadH = 1.6 + (0.25);
  const padEThreshold = setShadow(
    new THREE.Mesh(new THREE.BoxGeometry(2.55, padEPadH, 1.85), materials.plinthSlate),
    true,
    true
  );
  padEThreshold.position.set(0.45, padETY - 1.6 + padEPadH * 0.5, 11.15);
  padEThreshold.rotation.y = Math.atan2(2.0, 8.4);
  bridgesGroup.add(padEThreshold);

  const padEPortal = createBulkheadDoor(materials);
  padEPortal.scale.set(0.84, 0.84, 0.84);
  padEPortal.position.set(0.48, 1.1, 11.15);
  padEPortal.rotation.y = Math.atan2(2.0, 8.4);
  bridgesGroup.add(padEPortal);

  // Attach main base assembly to scene if provided
  if (scene) {
    scene.add(group);
  }

  // =========================================================================
  // ANIMATION & LIGHTING MODE UPDATE LOOP
  // =========================================================================
  function update(time, dt, lightingState) {
    const searchMult = lightingState?.searchlightMult ?? 1.0;
    const interiorMult = lightingState?.interiorMult ?? 1.0;
    const alertFlash = Boolean(lightingState?.alertFlash);

    // 1. Rotating multi-beam acoustic sonar dish & counter-rotating flat-panel radar bar
    sonarDishAssembly.rotation.y = time * 0.52;
    radarAssembly.rotation.y = -time * 1.18;

    // 2. Central rotating holographic bathymetry tabletop display
    holoTerrainGroup.rotation.y = time * 0.32;
    holoTerrainGroup.position.y = 7.36 + Math.sin(time * 1.6) * 0.028;
    holoRingGroup.rotation.y = -time * 0.48;

    // 3. Dual sweeping high-intensity searchlight turrets + volumetric beams
    for (const turret of searchlightTurrets) {
      turret.yawGroup.rotation.y =
        turret.baseYaw + Math.sin(time * turret.sweepSpeed + turret.sweepPhase) * turret.sweepAmp;
      turret.pitchGroup.rotation.x =
        turret.pitchBase + Math.sin(time * turret.sweepSpeed * 1.7 + turret.sweepPhase) * 0.055;
      turret.spotLight.intensity = turret.spotLight.userData.baseIntensity * searchMult;
      if (turret.flareSprite) {
        turret.flareSprite.material.opacity = Math.min(0.62, 0.38 * searchMult);
      }
    }

    searchLensMat.emissiveIntensity = 3.2 * (0.65 + 0.35 * searchMult);

    for (const bMat of beamMaterials) {
      if (bMat.uniforms?.uTime) bMat.uniforms.uTime.value = time;
      if (bMat.uniforms?.uIntensity) bMat.uniforms.uIntensity.value = searchMult;
    }

    // 4. Blinking navigation warning beacons & alert-mode strobe response
    const cycle = (time * 0.48) % 1.0;
    const doubleBlink =
      Math.exp(-Math.pow((cycle - 0.12) * 18, 2)) +
      0.82 * Math.exp(-Math.pow((cycle - 0.28) * 18, 2));
    const alertPulse = 0.5 + 0.5 * Math.sin(time * 8.5);
    const beaconSignal = alertFlash ? (0.35 + 0.95 * alertPulse) : (0.18 + 0.95 * doubleBlink);

    beaconMat.emissiveIntensity = 0.65 + beaconSignal * 2.8;
    for (const flare of beaconFlares) {
      const s = flare.userData.baseScale * (0.65 + beaconSignal * 0.45);
      flare.scale.set(s, s, 1);
      flare.material.opacity = 0.14 + beaconSignal * 0.38;
    }

    // 5. Interior warm amber / cool bio-lab modulation & perimeter deck LEDs
    const alertTintMult = alertFlash ? (0.88 + 0.24 * alertPulse) : 1.0;
    domeInteriorLight.intensity = domeInteriorLight.userData.baseIntensity * interiorMult * alertTintMult;
    habWarmFill.intensity = habWarmFill.userData.baseIntensity * interiorMult;
    labCyanFill.intensity = labCyanFill.userData.baseIntensity * interiorMult;
    warmWindowMat.emissiveIntensity = 2.1 * interiorMult;
    bioLabGlowMat.emissiveIntensity = 1.75 * interiorMult;

    if (alertFlash) {
      markerLedMat.emissive.setHex(0xff5214);
      markerLedMat.emissiveIntensity = 0.8 + alertPulse * 2.4;
    } else {
      markerLedMat.emissive.setHex(0xd96b22);
      markerLedMat.emissiveIntensity = 1.25 * interiorMult;
    }
  }

  return {
    group,
    update,
    lights,
    beamMaterials,
  };
}
