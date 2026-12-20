import * as THREE from 'three';
import { PALETTE, PADS, getTerrainHeight, smoothstep } from '../config.js';
import { createStencilDecalTexture } from '../textures.js';
import { createVolumetricBeamMesh } from '../shaders.js';

/**
 * ABYSSAL STATION IX — Living Underwater Fleet, Crew & Deep-Sea Actors
 *
 * Includes:
 * 1. Hero Deep-Sea Submersible "TRITON-09" (~8.8m) with illuminated cockpit interior,
 *    articulated bow manipulators, shrouded twin pump-jet thrusters, dual volumetric
 *    searchlights, cavitation/ballast bubble system, and grand scenic patrol state machine.
 * 2. Deep-Sea Saturation Diver Squad (3 articulated atmospheric hard-suit divers) with
 *    swimming/hover biomechanics, helmet headlamps, rebreather exhale bubbles, welding
 *    arc sparks, bathymetric laser fan, and Pad E airlock choreography.
 * 3. Autonomous Heavy ROV Inspection Drones ("MANTA-A" & "MANTA-B") with 4 spinning
 *    ducted thrusters, stereo optical domes, twin volumetric floodlamps, and underside
 *    cyan bathymetric scan sheets.
 * 4. Restrained Distant Deep-Sea Bioluminescent Jellyfish (6 ethereal abyssal medusae
 *    positioned strictly in the outer dark water column R in [36, 54]).
 */

// Pre-allocated scratch math objects for zero-GC per-frame animation
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _vX = new THREE.Vector3();
const _vY = new THREE.Vector3();
const _vZ = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quatA = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();

function setShadowRecursive(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}

function orientForwardWithBank(targetObj, forwardDir, bankAngle = 0, slerpAlpha = 1.0) {
  if (forwardDir.lengthSq() < 1e-6) return;
  _vZ.copy(forwardDir).normalize();
  // Guard near-vertical tangent
  if (Math.abs(_vZ.y) > 0.985) {
    _vX.set(1, 0, 0).cross(_vZ).normalize();
  } else {
    _vX.crossVectors(_vUp, _vZ).normalize();
  }
  _vY.crossVectors(_vZ, _vX).normalize();
  _mat4.makeBasis(_vX, _vY, _vZ);
  _quatA.setFromRotationMatrix(_mat4);
  if (Math.abs(bankAngle) > 1e-4) {
    _quatB.setFromAxisAngle(_vZ, bankAngle);
    _quatA.premultiply(_quatB);
  }
  if (slerpAlpha >= 0.999) {
    targetObj.quaternion.copy(_quatA);
  } else {
    targetObj.quaternion.slerp(_quatA, slerpAlpha);
  }
}

function createStencilPlateMesh(title, subtitle, width, height, { bg = '#dce4ea', fg = '#1a252d', accent = '#e8611a' } = {}) {
  const tex = createStencilDecalTexture(title, subtitle, bg, fg, accent);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.42,
    metalness: 0.22,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.022), mat);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Custom GLSL Bathymetric / Laser Scan Sheet Shader
 * Crisp cyan LIDAR swath with sweeping scanlines, bright emitter origin, soft depth dissipation.
 */
function createLaserScanFanMaterial({ color = PALETTE.sonarCyan, opacity = 0.42 } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uActive: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uActive;
      varying vec2 vUv;

      void main() {
        // vUv.y = 1 near emitter, 0 at far edge; vUv.x = 0..1 across fan width (Metal NaN-safe)
        float distFade = pow(max(clamp(vUv.y, 0.0, 1.0), 1e-4), 1.15) * smoothstep(0.02, 0.18, vUv.y);
        float edgeX = smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.92, 1.0, vUv.x));
        float rimGlow = (1.0 - smoothstep(0.0, 0.06, vUv.x)) + smoothstep(0.94, 1.0, vUv.x);

        // Animated sweeping laser pulse lines moving outward from emitter
        float sweep = smoothstep(0.72, 0.99, sin((vUv.y * 16.0) + uTime * 7.5));
        float crossGrid = smoothstep(0.90, 0.99, abs(sin(vUv.x * 26.0 + sin(uTime * 1.6) * 0.4)));
        float brightLeading = smoothstep(0.88, 1.0, fract(-vUv.y * 1.4 + uTime * 0.85));

        float intensity = (0.34 + 0.42 * sweep + 0.24 * crossGrid + 0.75 * brightLeading) * edgeX + rimGlow * 0.55;
        float alpha = distFade * intensity * uOpacity * uActive;
        vec3 col = mix(uColor, vec3(0.85, 0.99, 1.0), brightLeading * 0.6 + rimGlow * 0.3);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.9));
      }
    `,
  });
}

/**
 * Reusable World-Space Micro-Bubble Sprite Pool
 * Used for submarine thruster cavitation, ballast purges, diver rebreather exhaust, and ROV lift-off puffs.
 */
class BubbleEmitterPool {
  constructor(count, bubbleTexture, parentGroup, { tint = 0xdff6ff, maxOpacity = 0.76 } = {}) {
    this.count = count;
    this.cursor = 0;
    this.maxOpacity = maxOpacity;
    this.particles = [];
    this.group = new THREE.Group();
    this.group.name = 'BubblePool';
    parentGroup.add(this.group);

    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({
        map: bubbleTexture,
        color: tint,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.NormalBlending,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 7;
      this.group.add(sprite);
      this.particles.push({
        sprite,
        mat,
        active: false,
        age: 0,
        life: 1.5,
        vel: new THREE.Vector3(),
        baseScale: 0.12,
        wobblePhase: (i * 2.39996) % (Math.PI * 2),
        wobbleFreq: 2.6 + (i % 7) * 0.45,
        wobbleAmp: 0.14 + (i % 5) * 0.04,
      });
    }
  }

  spawn(worldPos, initVel, scale = 0.12, life = 2.0) {
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.count;
    p.active = true;
    p.age = 0;
    p.life = life;
    p.baseScale = scale;
    p.vel.copy(initVel);
    p.sprite.position.copy(worldPos);
    p.sprite.scale.setScalar(scale * 0.5);
    p.mat.opacity = 0;
    p.sprite.visible = true;
  }

  update(dt, time) {
    if (dt <= 0) return;
    for (let i = 0; i < this.count; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.sprite.visible = false;
        p.mat.opacity = 0;
        continue;
      }
      const u = p.age / p.life;
      // Water drag on initial velocity + steady buoyant upward acceleration
      const drag = Math.exp(-2.1 * dt);
      p.vel.x *= drag;
      p.vel.z *= drag;
      p.vel.y = THREE.MathUtils.lerp(p.vel.y, 1.15 + p.baseScale * 2.4, Math.min(1, dt * 2.8));

      const wx = Math.sin(time * p.wobbleFreq + p.wobblePhase) * p.wobbleAmp;
      const wz = Math.cos(time * p.wobbleFreq * 0.85 + p.wobblePhase) * p.wobbleAmp;

      p.sprite.position.x += (p.vel.x + wx) * dt;
      p.sprite.position.y += p.vel.y * dt;
      p.sprite.position.z += (p.vel.z + wz) * dt;

      const grow = 0.55 + smoothstep(0.0, 0.25, u) * 0.55 + u * 0.35;
      p.sprite.scale.setScalar(p.baseScale * grow);
      const fadeIn = smoothstep(0.0, 0.1, u);
      const fadeOut = 1.0 - smoothstep(0.55, 1.0, u);
      p.mat.opacity = fadeIn * fadeOut * this.maxOpacity;
    }
  }
}

// ============================================================================
// 1. HERO DEEP-SEA SUBMERSIBLE — "TRITON-09" (~8.8m L x ~3.4m W x ~3.3m H)
// Local +Z = Bow (forward), +Y = Up, +X = Port (left), -X = Starboard (right)
// ============================================================================
function buildTritonSubmarine(materials, sprites, worldBubbleGroup, lights, beamMaterials) {
  const root = new THREE.Group();
  root.name = 'TRITON_09_Submersible';

  // Dedicated high-detail local materials (nav LEDs, titanium-brass props, interior trim)
  const propBrassMat = new THREE.MeshStandardMaterial({
    color: 0xc8a35f,
    roughness: 0.28,
    metalness: 0.88,
  });
  const portRedMat = new THREE.MeshStandardMaterial({
    color: 0xff5a4f,
    emissive: new THREE.Color(PALETTE.statusRed),
    emissiveIntensity: 3.0,
    roughness: 0.2,
  });
  const stbdGreenMat = new THREE.MeshStandardMaterial({
    color: 0x6ef0b4,
    emissive: new THREE.Color(PALETTE.statusGreen),
    emissiveIntensity: 3.0,
    roughness: 0.2,
  });
  const dorsalStrobeMat = new THREE.MeshStandardMaterial({
    color: 0xffb366,
    emissive: new THREE.Color(0xff6b1a),
    emissiveIntensity: 3.5,
    roughness: 0.15,
  });
  const thrusterGlowMat = new THREE.MeshBasicMaterial({
    color: PALETTE.sonarCyan,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // --- A. Streamlined Composite Pressure Hull (Lathe profile oriented along +Z) ---
  // Lathe revolves around Y; rotating X by +PI/2 maps local +Y -> +Z (bow forward)
  const hullProfile = [
    new THREE.Vector2(0.06, -3.95),
    new THREE.Vector2(0.32, -3.72),
    new THREE.Vector2(0.56, -3.15),
    new THREE.Vector2(0.84, -2.25),
    new THREE.Vector2(1.06, -1.20),
    new THREE.Vector2(1.20, -0.10),
    new THREE.Vector2(1.24, 0.95),
    new THREE.Vector2(1.18, 1.95),
    new THREE.Vector2(1.06, 2.75),
    new THREE.Vector2(0.96, 2.90),
  ];
  const mainHullGeo = new THREE.LatheGeometry(hullProfile, 40);
  mainHullGeo.rotateX(Math.PI / 2);
  mainHullGeo.scale(1.05, 0.94, 1.0);
  const mainHull = new THREE.Mesh(mainHullGeo, materials.hullWhite);
  mainHull.castShadow = true;
  mainHull.receiveShadow = true;
  root.add(mainHull);

  // Sculpted dorsal deck spine fairing blending aft of bow collar into sail
  const spineGeo = new THREE.BoxGeometry(1.16, 0.42, 4.15);
  const spineMesh = new THREE.Mesh(spineGeo, materials.hullWhiteClean);
  spineMesh.position.set(0, 0.96, 0.15);
  spineMesh.castShadow = true;
  spineMesh.receiveShadow = true;
  root.add(spineMesh);

  // Tapered nose & aft fairings on dorsal spine
  const spineFwdCap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 1.05, 16), materials.hullWhiteClean);
  spineFwdCap.rotation.x = Math.PI / 2;
  spineFwdCap.scale.set(1.0, 1.0, 0.52);
  spineFwdCap.position.set(0, 0.94, 2.42);
  root.add(spineFwdCap);

  const spineAftCap = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.65, 16), materials.hullWhiteClean);
  spineAftCap.rotation.x = -Math.PI / 2;
  spineAftCap.scale.set(0.92, 0.45, 1.0);
  spineAftCap.position.set(0, 0.88, -2.55);
  root.add(spineAftCap);

  // Dorsal cooling louvre vents & flush bolted hatch
  for (const zOff of [-0.95, -1.65]) {
    const ventFrame = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.08, 0.46), materials.titaniumDark);
    ventFrame.position.set(0, 1.18, zOff);
    root.add(ventFrame);
    const ventGrate = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.09, 0.36), materials.grating);
    ventGrate.position.set(0, 1.19, zOff);
    root.add(ventGrate);
  }

  // Structural Pressure Rings & Vivid Orange Trim Bands
  const ringSpecs = [
    { z: 0.65, r: 1.26, tube: 0.065, mat: materials.titaniumFrame },
    { z: -1.55, r: 1.01, tube: 0.058, mat: materials.titaniumFrame },
    { z: -2.72, r: 0.72, tube: 0.065, mat: materials.industrialOrange },
  ];
  for (const rs of ringSpecs) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(rs.r, rs.tube, 12, 40), rs.mat);
    ring.scale.set(1.05, 0.94, 1.0);
    ring.position.set(0, 0, rs.z);
    ring.castShadow = true;
    ring.receiveShadow = true;
    root.add(ring);
  }

  // --- B. Vivid Orange Bow Collar & Heavy Viewport Flange ---
  const bowCollarGroup = new THREE.Group();
  bowCollarGroup.position.set(0, -0.02, 2.86);
  root.add(bowCollarGroup);

  const orangeCollar = new THREE.Mesh(new THREE.TorusGeometry(1.04, 0.135, 16, 40), materials.industrialOrange);
  orangeCollar.castShadow = true;
  orangeCollar.receiveShadow = true;
  bowCollarGroup.add(orangeCollar);

  const innerFlange = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.065, 12, 36), materials.titaniumFrame);
  innerFlange.position.z = 0.05;
  bowCollarGroup.add(innerFlange);

  // 18 titanium perimeter clamping bolts around bow collar
  const boltGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.09, 8);
  boltGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 18; i++) {
    const ang = (i / 18) * Math.PI * 2;
    const bolt = new THREE.Mesh(boltGeo, materials.chromeHydraulic);
    bolt.position.set(Math.cos(ang) * 1.03, Math.sin(ang) * 1.03, 0.11);
    bowCollarGroup.add(bolt);
  }

  const ductDoubleMat = materials.titaniumDark.clone();
  ductDoubleMat.side = THREE.DoubleSide;

  // Armored forward lower bumper hoop wrapping horizontally around lower front of acrylic dome
  const bumperArc = new THREE.Mesh(
    new THREE.TorusGeometry(1.08, 0.044, 10, 28, Math.PI),
    materials.titaniumFrame
  );
  bumperArc.rotation.x = Math.PI / 2 + 0.22;
  bumperArc.position.set(0, -0.34, 0.06);
  bumperArc.castShadow = true;
  bowCollarGroup.add(bumperArc);

  for (const sx of [-0.98, 0.98]) {
    const bumperStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.32, 8), materials.titaniumDark);
    bumperStrut.position.set(sx, -0.20, 0.06);
    bumperStrut.rotation.z = sx > 0 ? 0.22 : -0.22;
    bowCollarGroup.add(bumperStrut);
  }

  // --- C. Crystal-Clear Acrylic Bow Viewport & Illuminated Cockpit Interior ---
  const cockpitGroup = new THREE.Group();
  cockpitGroup.position.set(0, -0.02, 2.86);
  root.add(cockpitGroup);

  // Rear curved pressure bulkhead wall inside cockpit
  const bulkhead = new THREE.Mesh(
    new THREE.CylinderGeometry(0.94, 0.94, 0.18, 28),
    materials.titaniumDark
  );
  bulkhead.rotation.x = Math.PI / 2;
  bulkhead.position.set(0, 0, -0.78);
  cockpitGroup.add(bulkhead);

  // Dark cockpit interior floor deck
  const cockpitFloor = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.1, 1.32), materials.titaniumDark);
  cockpitFloor.position.set(0, -0.58, -0.14);
  cockpitGroup.add(cockpitFloor);

  // Structural interior titanium roll-cage ribs arching over the cabin
  for (const zRib of [-0.52, -0.12]) {
    const rib = new THREE.Mesh(
      new THREE.TorusGeometry(0.86, 0.032, 8, 24, Math.PI * 1.1),
      materials.titaniumFrame
    );
    rib.rotation.z = -0.05 * Math.PI;
    rib.position.set(0, -0.05, zRib);
    cockpitGroup.add(rib);
  }
  const topSpineBar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.82, 8), materials.titaniumFrame);
  topSpineBar.rotation.x = Math.PI / 2;
  topSpineBar.position.set(0, 0.78, -0.25);
  cockpitGroup.add(topSpineBar);

  // Warm amber overhead cabin light bar
  const overheadLightStrip = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.05, 0.28), materials.emissiveWarmCabin);
  overheadLightStrip.position.set(0, 0.72, -0.18);
  cockpitGroup.add(overheadLightStrip);

  // Curved Pilot Instrument Dashboard & Glowing Telemetry Console Screen
  const dashBase = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.34, 0.42), materials.titaniumDark);
  dashBase.position.set(0, -0.36, 0.34);
  dashBase.rotation.x = 0.26;
  cockpitGroup.add(dashBase);

  const consoleCurvedGeo = new THREE.CylinderGeometry(0.76, 0.76, 0.24, 24, 1, true, Math.PI * 0.72, Math.PI * 0.56);
  const consoleScreenMesh = new THREE.Mesh(consoleCurvedGeo, materials.consoleScreen);
  consoleScreenMesh.position.set(0, -0.16, -0.22);
  consoleScreenMesh.rotation.y = Math.PI; // Facing back toward pilots AND visible from oblique front!
  cockpitGroup.add(consoleScreenMesh);

  // Second forward-angled display bezel so telemetry gleams brightly from exterior hero angles
  const consoleTopPanel = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.22), materials.consoleScreen);
  consoleTopPanel.position.set(0, -0.15, 0.42);
  consoleTopPanel.rotation.x = -0.68;
  cockpitGroup.add(consoleTopPanel);

  // Dual control joysticks
  for (const sx of [-0.34, 0.34]) {
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.22, 8), materials.chromeHydraulic);
    stick.position.set(sx, -0.14, 0.24);
    stick.rotation.x = 0.18;
    cockpitGroup.add(stick);
    const grip = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), materials.industrialOrangeSolid);
    grip.position.set(sx, -0.03, 0.26);
    cockpitGroup.add(grip);
  }

  // 2 Pilot Bucket Seats + Stylized Seated Deep-Sea Crew Silhouettes
  for (const sx of [-0.34, 0.34]) {
    const seatGroup = new THREE.Group();
    seatGroup.position.set(sx, -0.46, -0.24);
    cockpitGroup.add(seatGroup);

    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.38), materials.titaniumDark);
    seatGroup.add(cushion);
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.54, 0.09), materials.titaniumDark);
    backrest.position.set(0, 0.28, -0.17);
    backrest.rotation.x = -0.14;
    seatGroup.add(backrest);
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.1), materials.industrialOrangeSolid);
    headrest.position.set(0, 0.61, -0.21);
    seatGroup.add(headrest);

    // Side bolsters
    for (const bx of [-0.18, 0.18]) {
      const bolster = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 0.16), materials.titaniumFrame);
      bolster.position.set(bx, 0.24, -0.11);
      seatGroup.add(bolster);
    }

    // Subtle seated crew silhouette (flight suit + headset)
    const crewTorso = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.24, 6, 10), materials.hullGrey);
    crewTorso.position.set(0, 0.28, -0.05);
    seatGroup.add(crewTorso);
    const crewHead = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), materials.titaniumFrame);
    crewHead.position.set(0, 0.53, -0.02);
    seatGroup.add(crewHead);
  }

  // Subtle floating Cyan HUD Ring just inside acrylic dome
  const hudRingMat = new THREE.MeshBasicMaterial({
    color: PALETTE.sonarCyan,
    transparent: true,
    opacity: 0.45,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const hudRing = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.355, 36), hudRingMat);
  hudRing.position.set(0, 0.08, 0.58);
  cockpitGroup.add(hudRing);

  // Hemispherical Crystal-Clear Acrylic Nose Dome (apex extends to local z = +1.02 -> world +3.88)
  const domeGeo = new THREE.SphereGeometry(1.01, 36, 24, 0, Math.PI * 2, 0, Math.PI * 0.52);
  domeGeo.rotateX(Math.PI / 2);
  const acrylicDome = new THREE.Mesh(domeGeo, materials.pressureGlass);
  acrylicDome.renderOrder = 4;
  cockpitGroup.add(acrylicDome);

  // Warm Interior Cockpit PointLight (makes cabin glow richly through dome!)
  const subCabinLight = new THREE.PointLight(PALETTE.interiorAmber, 4.6, 6.8, 1.5);
  subCabinLight.position.set(0, 0.35, 0.15);
  cockpitGroup.add(subCabinLight);
  lights.push(subCabinLight);

  // --- D. Dark Ventral Keel, Landing Skids, Saddle Sponsons & Ballast Vent Grilles ---
  const keelBase = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.42, 4.85), materials.titaniumDark);
  keelBase.position.set(0, -0.94, -0.25);
  keelBase.castShadow = true;
  keelBase.receiveShadow = true;
  root.add(keelBase);

  // Twin parallel heavy landing skids + gusset struts (bottom at y = -1.32)
  for (const sx of [-0.74, 0.74]) {
    const skid = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 4.65), materials.titaniumFrame);
    skid.position.set(sx, -1.25, -0.15);
    skid.castShadow = true;
    skid.receiveShadow = true;
    root.add(skid);

    // Upward-beveled bow & stern skid tips
    const fwdTip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.62), materials.industrialOrangeSolid);
    fwdTip.position.set(sx, -1.14, 2.38);
    fwdTip.rotation.x = -0.38;
    root.add(fwdTip);

    for (const sz of [1.55, 0.25, -1.05, -2.05]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 0.18), materials.titaniumDark);
      strut.position.set(sx * 0.92, -1.06, sz);
      strut.rotation.z = sx > 0 ? -0.16 : 0.16;
      root.add(strut);
    }

    // Side ballast saddle sponsons with recessed flood-vent grilles
    const sponson = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.48, 3.35), materials.titaniumDark);
    sponson.position.set(sx * 1.56, -0.44, 0.05);
    sponson.castShadow = true;
    sponson.receiveShadow = true;
    root.add(sponson);

    // Tapered sponson endcaps
    const sponFwd = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.68, 8), materials.hullGrey);
    sponFwd.rotation.x = Math.PI / 2;
    sponFwd.scale.set(0.7, 0.9, 1.0);
    sponFwd.position.set(sx * 1.56, -0.44, 2.04);
    root.add(sponFwd);

    const sponAft = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.75, 8), materials.hullGrey);
    sponAft.rotation.x = -Math.PI / 2;
    sponAft.scale.set(0.7, 0.9, 1.0);
    sponAft.position.set(sx * 1.56, -0.44, -1.96);
    root.add(sponAft);

    // 3 recessed flood-vent louvre grates per side
    for (const vz of [1.05, 0.05, -0.95]) {
      const grate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 0.66), materials.grating);
      grate.position.set(sx * 1.78, -0.44, vz);
      root.add(grate);
    }
  }

  // --- E. Stenciled Hull Side Markings ("TRITON-09 / DSV // 4000M") ---
  const portDecal = createStencilPlateMesh('TRITON-09', 'DSV // 4000M', 1.48, 0.48);
  portDecal.rotation.y = Math.PI / 2;
  portDecal.position.set(1.31, 0.16, 0.95);
  root.add(portDecal);

  const stbdDecal = createStencilPlateMesh('TRITON-09', 'DSV // 4000M', 1.48, 0.48);
  stbdDecal.rotation.y = -Math.PI / 2;
  stbdDecal.position.set(-1.31, 0.16, 0.95);
  root.add(stbdDecal);

  // --- F. Dorsal Conning Tower (Sail), Dive Planes, Retractable Masts & Nav LEDs ---
  const sailGroup = new THREE.Group();
  sailGroup.position.set(0, 1.02, 0.55);
  root.add(sailGroup);

  // Airfoil extruded conning tower fin (nose oriented +Z, height along +Y)
  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 1.08);
  sailShape.bezierCurveTo(0.46, 0.96, 0.42, -0.25, 0.22, -1.08);
  sailShape.lineTo(-0.22, -1.08);
  sailShape.bezierCurveTo(-0.42, -0.25, -0.46, 0.96, 0, 1.08);

  const sailGeoClean = new THREE.ExtrudeGeometry(sailShape, {
    depth: 0.96,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 3,
  });
  sailGeoClean.rotateX(-Math.PI / 2);
  sailGeoClean.rotateY(Math.PI);
  const sailMesh = new THREE.Mesh(sailGeoClean, materials.hullWhite);
  sailMesh.castShadow = true;
  sailMesh.receiveShadow = true;
  sailGroup.add(sailMesh);

  // Vivid orange upper sail cap collar
  const sailCapGeo = new THREE.ExtrudeGeometry(sailShape, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  sailCapGeo.rotateX(-Math.PI / 2);
  sailCapGeo.rotateY(Math.PI);
  const sailCap = new THREE.Mesh(sailCapGeo, materials.industrialOrange);
  sailCap.position.y = 0.78;
  sailCap.scale.set(1.03, 1.0, 1.02);
  sailCap.castShadow = true;
  sailGroup.add(sailCap);

  // Sail side dive planes (hydrofoils)
  for (const sx of [-1, 1]) {
    const plane = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.07, 0.42), materials.hullGrey);
    plane.position.set(sx * 0.62, 0.56, 0.16);
    plane.rotation.y = sx * -0.18;
    plane.castShadow = true;
    sailGroup.add(plane);

    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.075, 0.40), materials.industrialOrangeSolid);
    tip.position.set(sx * 0.96, 0.56, 0.10);
    tip.rotation.y = sx * -0.18;
    sailGroup.add(tip);
  }

  // Dual Retractable Periscope & Sonar Masts (retract slightly when docked!)
  const mastsGroup = new THREE.Group();
  mastsGroup.position.set(0, 0.98, 0.18);
  sailGroup.add(mastsGroup);

  // Optical periscope mast (port side +X)
  const optMast = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.055, 0.56, 12), materials.titaniumFrame);
  optMast.position.set(0.12, 0.24, 0.14);
  mastsGroup.add(optMast);
  const optHead = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.14, 0.22), materials.titaniumDark);
  optHead.position.set(0.12, 0.54, 0.18);
  mastsGroup.add(optHead);
  const optLens = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.040, 0.04, 12), materials.emissiveCyanHolo);
  optLens.rotation.x = Math.PI / 2;
  optLens.position.set(0.12, 0.54, 0.30);
  mastsGroup.add(optLens);

  // Comms / acoustic whip mast (starboard side -X)
  const commMast = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.042, 0.66, 10), materials.chromeHydraulic);
  commMast.position.set(-0.13, 0.28, -0.06);
  mastsGroup.add(commMast);
  const commWhip = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.013, 0.48, 6), materials.titaniumFrame);
  commWhip.position.set(-0.13, 0.82, -0.06);
  mastsGroup.add(commWhip);

  // Aft Acoustic Transponder Dome on Sail
  const transponderBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.14, 16), materials.titaniumDark);
  transponderBase.position.set(0, 1.05, -0.52);
  sailGroup.add(transponderBase);
  const transponderDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.15, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    materials.hullWhiteClean
  );
  transponderDome.position.set(0, 1.11, -0.52);
  sailGroup.add(transponderDome);
  const transponderRing = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.016, 8, 24), materials.emissiveCyanHolo);
  transponderRing.rotation.x = Math.PI / 2;
  transponderRing.position.set(0, 1.11, -0.52);
  sailGroup.add(transponderRing);

  // Maritime Navigation LEDs: Port (+X) RED, Starboard (-X) GREEN, Dorsal Blinking ORANGE Strobe
  const portLed = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), portRedMat);
  portLed.position.set(0.39, 0.88, 0.44);
  sailGroup.add(portLed);
  const portGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sprites.glowOrange,
    color: PALETTE.statusRed,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  portGlow.scale.setScalar(0.42);
  portGlow.position.copy(portLed.position);
  sailGroup.add(portGlow);

  const stbdLed = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), stbdGreenMat);
  stbdLed.position.set(-0.39, 0.88, 0.44);
  sailGroup.add(stbdLed);
  const stbdGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sprites.glowCyan,
    color: PALETTE.statusGreen,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  stbdGlow.scale.setScalar(0.42);
  stbdGlow.position.copy(stbdLed.position);
  sailGroup.add(stbdGlow);

  const dorsalStrobe = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), dorsalStrobeMat);
  dorsalStrobe.position.set(0, 1.06, 0.58);
  sailGroup.add(dorsalStrobe);
  const dorsalStrobeSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sprites.glowOrange,
    color: 0xff8533,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  dorsalStrobeSprite.scale.setScalar(0.85);
  dorsalStrobeSprite.position.copy(dorsalStrobe.position);
  sailGroup.add(dorsalStrobeSprite);

  // --- G. Lateral Hydroplane Fins & Cruciform Tail Stabilizers ---
  for (const sx of [-1, 1]) {
    const hydroWing = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 0.72), materials.hullGrey);
    hydroWing.position.set(sx * 1.24, -0.18, -1.05);
    hydroWing.rotation.y = sx * -0.22;
    hydroWing.castShadow = true;
    root.add(hydroWing);

    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.28, 0.66), materials.industrialOrangeSolid);
    endplate.position.set(sx * 1.68, -0.18, -1.16);
    root.add(endplate);
  }

  // Cruciform tail fins at z = -3.35
  const tailRudderPivot = new THREE.Group();
  tailRudderPivot.position.set(0, 0, -3.45);
  root.add(tailRudderPivot);

  // Vertical dorsal + ventral fins
  const vertFin = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.92, 0.92), materials.hullGrey);
  vertFin.position.set(0, 0.08, 0);
  vertFin.castShadow = true;
  tailRudderPivot.add(vertFin);
  const vertOrangeTrim = new THREE.Mesh(new THREE.BoxGeometry(0.115, 1.88, 0.22), materials.industrialOrange);
  vertOrangeTrim.position.set(0, 0.08, -0.36);
  tailRudderPivot.add(vertOrangeTrim);

  // Horizontal port + starboard stabilizer fins
  const horizFin = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.10, 0.84), materials.hullGrey);
  horizFin.castShadow = true;
  root.add(horizFin);
  horizFin.position.set(0, -0.02, -3.38);
  const horizOrangeTrim = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.112, 0.20), materials.industrialOrange);
  horizOrangeTrim.position.set(0, -0.02, -3.72);
  root.add(horizOrangeTrim);

  // --- H. Twin Articulated Bow Manipulator Arms ---
  const manipulators = [];
  for (const sx of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(sx * 0.64, -0.84, 2.52);
    root.add(shoulder);

    const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.22, 12), materials.titaniumFrame);
    shoulder.add(mount);

    const upperArm = new THREE.Group();
    upperArm.position.set(0, -0.08, 0.08);
    shoulder.add(upperArm);

    const boom = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.72), materials.titaniumDark);
    boom.position.set(0, 0, 0.34);
    boom.castShadow = true;
    upperArm.add(boom);

    const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.56, 8), materials.chromeHydraulic);
    piston.rotation.x = Math.PI / 2;
    piston.position.set(0, 0.075, 0.30);
    upperArm.add(piston);

    const elbow = new THREE.Group();
    elbow.position.set(0, 0, 0.70);
    upperArm.add(elbow);

    const jointKnob = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), materials.industrialOrangeSolid);
    elbow.add(jointKnob);

    const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.085, 0.62), materials.titaniumFrame);
    forearm.position.set(0, 0, 0.30);
    elbow.add(forearm);

    const wrist = new THREE.Group();
    wrist.position.set(0, 0, 0.62);
    elbow.add(wrist);

    const jawL = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.045, 0.24), materials.chromeHydraulic);
    jawL.position.set(0.045, 0, 0.10);
    jawL.rotation.y = -0.18;
    wrist.add(jawL);

    const jawR = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.045, 0.24), materials.chromeHydraulic);
    jawR.position.set(-0.045, 0, 0.10);
    jawR.rotation.y = 0.18;
    wrist.add(jawR);

    manipulators.push({ sx, shoulder, upperArm, elbow, wrist, jawL, jawR });
  }

  // --- I. Twin Shrouded Aft Pump-Jet Thrusters + Twin Lateral Ducted Thrusters ---
  const aftPropellers = [];
  const aftNozzleAnchors = [];
  const aftGlowRings = [];

  for (const sx of [-1, 1]) {
    const podGroup = new THREE.Group();
    podGroup.position.set(sx * 0.92, -0.06, -3.55);
    root.add(podGroup);

    // Pylon strut joining thruster pod to aft hull
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.14, 0.54), materials.titaniumDark);
    pylon.position.set(-sx * 0.38, 0.04, 0.08);
    pylon.castShadow = true;
    podGroup.add(pylon);

    // Kort nozzle shroud (double-sided titanium outer/inner duct + chamfered front/rear lip rings)
    const shroud = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.36, 0.88, 24, 1, true),
      ductDoubleMat
    );
    shroud.rotation.x = Math.PI / 2;
    shroud.castShadow = true;
    podGroup.add(shroud);

    const frontLip = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.048, 10, 28), materials.industrialOrange);
    frontLip.position.z = 0.42;
    podGroup.add(frontLip);

    const rearLip = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.042, 10, 28), materials.titaniumFrame);
    rearLip.position.z = -0.42;
    podGroup.add(rearLip);

    // 4 internal stator vanes
    for (let k = 0; k < 4; k++) {
      const vane = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.35, 0.16), materials.titaniumFrame);
      const a = (k / 4) * Math.PI * 2;
      vane.position.set(Math.cos(a) * 0.19, Math.sin(a) * 0.19, -0.22);
      vane.rotation.z = a + Math.PI / 2;
      podGroup.add(vane);
    }

    // Spinning 5-blade propeller rotor
    const rotor = new THREE.Group();
    rotor.position.z = 0.06;
    podGroup.add(rotor);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.06, 0.46, 12), materials.titaniumFrame);
    hub.rotation.x = Math.PI / 2;
    rotor.add(hub);

    for (let b = 0; b < 5; b++) {
      const ang = (b / 5) * Math.PI * 2;
      const bladeWrap = new THREE.Group();
      bladeWrap.rotation.z = ang;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.27, 0.13), propBrassMat);
      blade.position.y = 0.17;
      blade.rotation.y = sx * 0.48;
      bladeWrap.add(blade);
      rotor.add(bladeWrap);
    }
    aftPropellers.push({ rotor, dir: sx });

    // Subtle cavitation ring inside thruster exhaust
    const glowRing = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.31, 20), thrusterGlowMat.clone());
    glowRing.position.z = -0.36;
    podGroup.add(glowRing);
    aftGlowRings.push(glowRing);

    const anchor = new THREE.Object3D();
    anchor.position.set(0, 0, -0.58);
    podGroup.add(anchor);
    aftNozzleAnchors.push(anchor);
  }

  // Twin Lateral Maneuvering Ducted Thrusters (mid-aft flanks)
  const lateralPropellers = [];
  for (const sx of [-1, 1]) {
    const latPod = new THREE.Group();
    latPod.position.set(sx * 1.18, 0.26, -1.78);
    root.add(latPod);

    const duct = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.20, 0.36, 16, 1, true), ductDoubleMat);
    duct.rotation.z = Math.PI / 2;
    latPod.add(duct);

    const ductLip = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.03, 8, 18), materials.industrialOrangeSolid);
    ductLip.rotation.y = Math.PI / 2;
    ductLip.position.x = sx * 0.18;
    latPod.add(ductLip);

    const imp = new THREE.Group();
    latPod.add(imp);
    for (let b = 0; b < 4; b++) {
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.025), propBrassMat);
      const a = (b / 4) * Math.PI * 2;
      bl.position.set(0, Math.cos(a) * 0.08, Math.sin(a) * 0.08);
      bl.rotation.x = a;
      imp.add(bl);
    }
    lateralPropellers.push(imp);
  }

  // Ballast purge vent anchors (4 lower hull emitters)
  const ballastAnchors = [];
  for (const sx of [-1, 1]) {
    for (const sz of [0.85, -0.65]) {
      const a = new THREE.Object3D();
      a.position.set(sx * 1.24, -0.45, sz);
      root.add(a);
      ballastAnchors.push(a);
    }
  }

  // --- J. Twin Powerful Bow Searchlights + Unified Real SpotLight + Dual Volumetric Cones ---
  const searchlightPivots = [];
  const subBeamMats = [];
  const subFlareSprites = [];

  for (const sx of [-1, 1]) {
    const mountYoke = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.16), materials.titaniumFrame);
    mountYoke.position.set(sx * 1.08, -0.22, 2.74);
    root.add(mountYoke);

    const pivot = new THREE.Group();
    pivot.position.set(sx * 1.12, -0.20, 2.94);
    root.add(pivot);

    // Armored searchlight cowl housing
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.34, 16), materials.titaniumDark);
    body.rotation.x = Math.PI / 2;
    pivot.add(body);

    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.028, 8, 18), materials.industrialOrangeSolid);
    bezel.position.z = 0.16;
    pivot.add(bezel);

    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.145, 16), materials.emissiveSearchlight);
    lens.position.z = 0.175;
    pivot.add(lens);

    // Subtle lens bloom flare sprite (trimmed so volumetric beams & cockpit dominate cleanly)
    const flare = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sprites.glowWhite,
      color: PALETTE.searchlightWhite,
      transparent: true,
      opacity: 0.46,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    flare.scale.setScalar(0.68);
    flare.position.z = 0.24;
    pivot.add(flare);
    subFlareSprites.push(flare);

    // Lush volumetric beam cone projecting along local +Z
    const beam = createVolumetricBeamMesh({
      topRadius: 0.16,
      bottomRadius: 4.0,
      length: 26.0,
      color: PALETTE.searchlightBeam,
      opacity: 0.24,
      power: 2.1,
    });
    beam.position.z = 0.18;
    pivot.add(beam);
    subBeamMats.push(beam.material);
    beamMaterials.push(beam.material);

    searchlightPivots.push({ pivot, sx });
  }

  // Unified crisp forward-downward SpotLight
  const subSearchSpot = new THREE.SpotLight(PALETTE.searchlightWhite, 90, 58, 0.42, 0.6, 1.5);
  subSearchSpot.position.set(0, -0.14, 3.45);
  subSearchSpot.castShadow = false;
  const subSpotTarget = new THREE.Object3D();
  subSpotTarget.position.set(0, -4.6, 24.0);
  root.add(subSpotTarget);
  subSearchSpot.target = subSpotTarget;
  root.add(subSearchSpot);
  lights.push(subSearchSpot);

  // --- K. Cavitation & Ballast Purge Micro-Bubble Pool (~145 sprites) ---
  const subBubbles = new BubbleEmitterPool(145, sprites.bubble, worldBubbleGroup, {
    tint: 0xdff7ff,
    maxOpacity: 0.46,
  });

  // --- L. Patrol Curve & Smooth State Machine ---
  const subHomePos = new THREE.Vector3(PADS.subDock.subHome.x, PADS.subDock.subHome.y, PADS.subDock.subHome.z);
  const subHomeYaw = PADS.subDock.subHome.yaw;
  const subHomeForward = new THREE.Vector3(Math.sin(subHomeYaw), 0, Math.cos(subHomeYaw)).normalize();

  // Grand continuous closed scenic patrol loop around the entire seabed rock plateau
  const patrolWaypoints = [
    new THREE.Vector3(-22.0, 3.8, 31.5),
    new THREE.Vector3(-12.0, 4.8, 32.0),
    new THREE.Vector3(6.0, 4.2, 29.0),
    new THREE.Vector3(24.0, 5.2, 23.0),
    new THREE.Vector3(33.0, 8.5, 8.0),
    new THREE.Vector3(31.0, 11.5, -10.0),
    new THREE.Vector3(14.0, 13.5, -24.0),
    new THREE.Vector3(-12.0, 13.0, -26.0),
    new THREE.Vector3(-30.0, 10.5, -14.0),
    new THREE.Vector3(-33.0, 6.5, 6.0),
    new THREE.Vector3(-26.0, 3.8, 25.0),
  ];
  const patrolCurve = new THREE.CatmullRomCurve3(patrolWaypoints, true, 'centripetal', 0.5);
  const patrolLength = patrolCurve.getLength();

  // Undocking launch curve out of the South-West rock trench seamlessly into patrolCurve(0)
  const undockCurve = new THREE.CatmullRomCurve3([
    subHomePos.clone(),
    new THREE.Vector3(-16.1, 0.98, 19.5),
    new THREE.Vector3(-18.5, 1.4, 24.5),
    new THREE.Vector3(-22.0, 3.8, 31.5),
  ], false, 'centripetal', 0.5);

  const approachEntry = new THREE.Vector3(-20.0, 1.6, 26.5);

  // Initial docked placement
  root.position.copy(subHomePos);
  orientForwardWithBank(root, subHomeForward, 0, 1.0);

  const state = {
    mode: 'DOCKED', // 'DOCKED' | 'UNDOCKING' | 'PATROL' | 'RETURNING' | 'DOCKING'
    phaseTime: 0,
    patrolU: 0,
    returnCurve: null,
    returnDuration: 10,
    dockStartPos: new THREE.Vector3(),
    dockStartQuat: new THREE.Quaternion(),
    bubbleAccum: 0,
    ballastBurstTimer: 0,
    thrusterRpm: 1.2,
    prevYaw: subHomeYaw,
    smoothBank: 0,
    smoothRudder: 0,
    manipDeploy: 0,
    mastExtend: 0,
  };

  function getForward(out = new THREE.Vector3()) {
    return out.set(0, 0, 1).applyQuaternion(root.quaternion).normalize();
  }

  function dispatch(dockApi) {
    if (state.mode === 'PATROL' || state.mode === 'UNDOCKING') return;
    dockApi?.setDockClampsOpen?.(true);
    if (state.mode === 'RETURNING') {
      // Smoothly rejoin patrol near closest patrol point
      let bestU = 0;
      let bestD = Infinity;
      for (let i = 0; i < 60; i++) {
        const u = i / 60;
        patrolCurve.getPointAt(u, _vA);
        const d = _vA.distanceToSquared(root.position);
        if (d < bestD) {
          bestD = d;
          bestU = u;
        }
      }
      state.patrolU = bestU;
      state.mode = 'PATROL';
      state.phaseTime = 0;
      return;
    }
    state.mode = 'UNDOCKING';
    state.phaseTime = 0;
    state.ballastBurstTimer = 1.65;
  }

  function recall(dockApi) {
    if (state.mode === 'DOCKED' || state.mode === 'DOCKING' || state.mode === 'RETURNING') return;
    dockApi?.setDockClampsOpen?.(true);
    const curPos = root.position.clone();
    const curFwd = getForward(new THREE.Vector3());

    // Build obstacle-safe exterior perimeter path back to the South-West trench approach entry
    const pts = [curPos];
    pts.push(curPos.clone().addScaledVector(curFwd, 4.5));

    if (curPos.z < 16) {
      if (curPos.x >= 0) {
        if (curPos.z < 4) pts.push(new THREE.Vector3(31.5, 8.2, 10.0));
        pts.push(new THREE.Vector3(21.0, 5.2, 24.5));
        pts.push(new THREE.Vector3(-4.0, 4.4, 31.5));
      } else {
        if (curPos.z < 2) pts.push(new THREE.Vector3(-33.0, 6.8, 5.0));
        pts.push(new THREE.Vector3(-27.0, 3.8, 25.0));
      }
    } else if (curPos.x > -4) {
      pts.push(new THREE.Vector3(-6.0, 4.0, 31.0));
    }

    pts.push(new THREE.Vector3(-22.2, 2.5, 30.2));
    pts.push(approachEntry.clone());

    state.returnCurve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
    const dist = state.returnCurve.getLength();
    state.returnDuration = Math.max(4.5, dist / 4.8);
    state.mode = 'RETURNING';
    state.phaseTime = 0;
  }

  function emitBubbles(dt, time, throttle, ballastBurst) {
    // Aft thruster cavitation trail
    const rate = 14 + throttle * 46;
    state.bubbleAccum += dt * rate;
    const subFwd = getForward(_vC);
    while (state.bubbleAccum >= 1.0) {
      state.bubbleAccum -= 1.0;
      for (const anchor of aftNozzleAnchors) {
        anchor.getWorldPosition(_vA);
        _vA.x += (Math.sin(time * 31.7 + state.bubbleAccum * 9) * 0.14);
        _vA.y += (Math.cos(time * 27.3 + anchor.id) * 0.14);
        _vB.copy(subFwd).multiplyScalar(-(1.4 + throttle * 2.8));
        _vB.y += 0.35;
        subBubbles.spawn(_vA, _vB, 0.045 + throttle * 0.055, 1.35 + throttle * 0.85);
      }
    }

    // Dramatic ballast purge micro-bubble burst from side hull vents
    if (ballastBurst > 0) {
      const burstCount = Math.ceil(dt * 42);
      for (let i = 0; i < burstCount; i++) {
        const anchor = ballastAnchors[i % ballastAnchors.length];
        anchor.getWorldPosition(_vA);
        const side = anchor.position.x > 0 ? 1 : -1;
        _vA.z += (Math.sin(time * 47.0 + i * 2.1) * 0.45);
        _vB.set(side * (0.9 + (i % 3) * 0.35), 1.3 + (i % 4) * 0.25, (Math.cos(i * 1.9) * 0.4));
        subBubbles.spawn(_vA, _vB, 0.075 + (i % 3) * 0.028, 2.0 + (i % 3) * 0.35);
      }
    }
  }

  function update(time, dt, lightingState, dockApi) {
    const searchMult = lightingState?.searchlightMult ?? 1.0;
    const interiorMult = lightingState?.interiorMult ?? 1.0;
    const alertFlash = Boolean(lightingState?.alertFlash);

    state.phaseTime += dt;
    if (state.ballastBurstTimer > 0) {
      state.ballastBurstTimer = Math.max(0, state.ballastBurstTimer - dt);
    }

    let targetThrottle = 0.08;
    let targetBank = 0;
    let targetRudder = 0;
    let targetManipDeploy = 0.0;
    let targetMastExtend = 0.0;

    if (state.mode === 'DOCKED') {
      // Gentle buoyant hover inside Pad C Moonpool berth
      const bobY = Math.sin(time * 1.15) * 0.075;
      const swayX = Math.cos(time * 0.72) * 0.035;
      root.position.set(subHomePos.x + swayX, subHomePos.y + bobY, subHomePos.z);
      orientForwardWithBank(root, subHomeForward, Math.sin(time * 0.85) * 0.016, Math.min(1, dt * 6));
      targetThrottle = 0.06;
      targetManipDeploy = 0.0;
      targetMastExtend = 0.0;
    } else if (state.mode === 'UNDOCKING') {
      const clampWait = 1.45;
      const glideDur = 6.2;
      targetMastExtend = 1.0;
      if (state.phaseTime < clampWait) {
        // Clamps opening + ballast bubble purge + subtle buoyant lift
        const u = smoothstep(0, clampWait, state.phaseTime);
        root.position.set(subHomePos.x, subHomePos.y + u * 0.18, subHomePos.z);
        orientForwardWithBank(root, subHomeForward, Math.sin(time * 3.0) * 0.018, Math.min(1, dt * 6));
        targetThrottle = 0.35 + u * 0.45;
      } else {
        const tRaw = Math.min(1, (state.phaseTime - clampWait) / glideDur);
        const tEased = tRaw * tRaw * (3 - 2 * tRaw);
        undockCurve.getPointAt(tEased, _vA);
        undockCurve.getTangentAt(Math.min(0.995, tEased), _vB);
        root.position.copy(_vA);
        orientForwardWithBank(root, _vB, -0.05 * Math.sin(tRaw * Math.PI), Math.min(1, dt * 5));
        targetThrottle = 0.82;
        targetManipDeploy = smoothstep(0.4, 1.0, tRaw);
        if (tRaw >= 1.0) {
          state.mode = 'PATROL';
          state.patrolU = 0;
          state.phaseTime = 0;
        }
      }
    } else if (state.mode === 'PATROL') {
      const cruiseSpeed = 3.9; // m/s monumental submarine glide
      state.patrolU = (state.patrolU + (cruiseSpeed / patrolLength) * dt) % 1.0;
      patrolCurve.getPointAt(state.patrolU, _vA);
      patrolCurve.getTangentAt(state.patrolU, _vB);
      // Add delicate abyssal surge heave
      _vA.y += Math.sin(time * 0.9) * 0.14;
      root.position.copy(_vA);

      // Compute gentle authentic banking roll into turns from yaw rate
      const yaw = Math.atan2(_vB.x, _vB.z);
      let dYaw = yaw - state.prevYaw;
      if (dYaw > Math.PI) dYaw -= Math.PI * 2;
      if (dYaw < -Math.PI) dYaw += Math.PI * 2;
      state.prevYaw = yaw;
      const yawRate = dt > 1e-4 ? dYaw / dt : 0;
      targetBank = THREE.MathUtils.clamp(-yawRate * 0.52, -0.22, 0.22);
      targetRudder = THREE.MathUtils.clamp(-yawRate * 1.4, -0.35, 0.35);

      orientForwardWithBank(root, _vB, state.smoothBank, Math.min(1, dt * 4.5));
      targetThrottle = 1.0;
      targetManipDeploy = 1.0;
      targetMastExtend = 1.0;
    } else if (state.mode === 'RETURNING') {
      const tRaw = Math.min(1, state.phaseTime / state.returnDuration);
      const tEased = tRaw * tRaw * (3 - 2 * tRaw);
      state.returnCurve.getPointAt(tEased, _vA);
      state.returnCurve.getTangentAt(Math.min(0.995, tEased), _vB);
      root.position.copy(_vA);

      const yaw = Math.atan2(_vB.x, _vB.z);
      let dYaw = yaw - state.prevYaw;
      if (dYaw > Math.PI) dYaw -= Math.PI * 2;
      if (dYaw < -Math.PI) dYaw += Math.PI * 2;
      state.prevYaw = yaw;
      const yawRate = dt > 1e-4 ? dYaw / dt : 0;
      targetBank = THREE.MathUtils.clamp(-yawRate * 0.45, -0.2, 0.2);

      orientForwardWithBank(root, _vB, state.smoothBank, Math.min(1, dt * 4.5));
      targetThrottle = 0.85 * (1 - 0.35 * tRaw);
      targetManipDeploy = 1.0 - tRaw;
      targetMastExtend = 0.6;

      if (tRaw >= 1.0) {
        state.mode = 'DOCKING';
        state.phaseTime = 0;
        state.dockStartPos.copy(root.position);
        state.dockStartQuat.copy(root.quaternion);
        state.ballastBurstTimer = 1.2;
      }
    } else if (state.mode === 'DOCKING') {
      // Smoothly maneuver stern-first into berth while aligning yaw cleanly to subHomeYaw (-0.26)
      const dockDur = 5.4;
      const tRaw = Math.min(1, state.phaseTime / dockDur);
      const tEased = tRaw * tRaw * (3 - 2 * tRaw);

      // Midpoint along trench center
      const midPt = new THREE.Vector3(-17.4, 1.15, 20.8);
      // Quadratic bezier from dockStartPos -> midPt -> subHomePos
      const inv = 1 - tEased;
      root.position.set(
        inv * inv * state.dockStartPos.x + 2 * inv * tEased * midPt.x + tEased * tEased * subHomePos.x,
        inv * inv * state.dockStartPos.y + 2 * inv * tEased * midPt.y + tEased * tEased * subHomePos.y,
        inv * inv * state.dockStartPos.z + 2 * inv * tEased * midPt.z + tEased * tEased * subHomePos.z
      );

      // Slerp smoothly to docked bow-out quaternion
      _vZ.copy(subHomeForward);
      _vX.crossVectors(_vUp, _vZ).normalize();
      _vY.crossVectors(_vZ, _vX).normalize();
      _mat4.makeBasis(_vX, _vY, _vZ);
      _quatA.setFromRotationMatrix(_mat4);
      root.quaternion.slerpQuaternions(state.dockStartQuat, _quatA, smoothstep(0.05, 0.88, tRaw));

      targetThrottle = 0.35 * (1 - tRaw) + 0.08;
      targetManipDeploy = 0.0;
      targetMastExtend = 0.0;

      if (tRaw >= 1.0) {
        state.mode = 'DOCKED';
        state.phaseTime = 0;
        dockApi?.setDockClampsOpen?.(false);
      }
    }

    // Smooth secondary mechanical states
    state.smoothBank = THREE.MathUtils.lerp(state.smoothBank, targetBank, Math.min(1, dt * 3.5));
    state.smoothRudder = THREE.MathUtils.lerp(state.smoothRudder, targetRudder, Math.min(1, dt * 5.0));
    state.thrusterRpm = THREE.MathUtils.lerp(state.thrusterRpm, 1.2 + targetThrottle * 14.5, Math.min(1, dt * 3.2));
    state.manipDeploy = THREE.MathUtils.lerp(state.manipDeploy, targetManipDeploy, Math.min(1, dt * 2.4));
    state.mastExtend = THREE.MathUtils.lerp(state.mastExtend, targetMastExtend, Math.min(1, dt * 2.2));

    // Spin aft pump-jet propellers & lateral maneuvering impellers
    for (const p of aftPropellers) {
      p.rotor.rotation.z += dt * state.thrusterRpm * p.dir;
    }
    const latSpeed = (state.mode === 'DOCKING' || state.mode === 'UNDOCKING') ? 11.0 : 2.2 + Math.abs(state.smoothRudder) * 14.0;
    for (let i = 0; i < lateralPropellers.length; i++) {
      lateralPropellers[i].rotation.x += dt * latSpeed * (i === 0 ? 1 : -1);
    }
    for (const gr of aftGlowRings) {
      gr.material.opacity = 0.02 + targetThrottle * 0.11;
    }

    // Tail rudder micro-deflection & periscope mast height
    tailRudderPivot.rotation.y = state.smoothRudder;
    mastsGroup.position.y = 0.86 + state.mastExtend * 0.16;

    // Articulated bow manipulator arms (folded tucked when docked, scanning/articulating on patrol)
    for (const m of manipulators) {
      const wave = Math.sin(time * 1.35 + m.sx * 1.1) * 0.16 * state.manipDeploy;
      const sway = Math.cos(time * 0.95 + m.sx * 0.7) * 0.12 * state.manipDeploy;
      m.shoulder.rotation.y = m.sx * (0.36 * (1 - state.manipDeploy) - 0.12 * state.manipDeploy) + sway;
      m.upperArm.rotation.x = 0.42 * (1 - state.manipDeploy) + 0.08 * state.manipDeploy + wave;
      m.elbow.rotation.x = -1.18 * (1 - state.manipDeploy) - 0.34 * state.manipDeploy - wave * 0.7;
      const pinch = 0.16 + Math.sin(time * 2.1 + m.sx) * 0.12 * state.manipDeploy;
      m.jawL.rotation.y = -pinch;
      m.jawR.rotation.y = pinch;
    }

    // Dynamic bow searchlight sweep & lighting state scaling
    const isMoving = state.mode !== 'DOCKED';
    const sweepYaw = isMoving ? Math.sin(time * 0.62) * 0.16 : Math.sin(time * 0.38) * 0.05;
    const sweepPitch = isMoving ? 0.14 + Math.cos(time * 0.48) * 0.06 : 0.10;
    for (const sp of searchlightPivots) {
      sp.pivot.rotation.y = sweepYaw + sp.sx * 0.03;
      sp.pivot.rotation.x = sweepPitch;
    }
    subSpotTarget.position.set(Math.sin(sweepYaw) * 24.0, -4.4 - sweepPitch * 10.0, 24.0);

    const beamFactor = (isMoving ? 1.08 : 0.72) * searchMult;
    subSearchSpot.intensity = 90 * beamFactor;
    subCabinLight.intensity = 4.6 * interiorMult;
    for (const bm of subBeamMats) {
      bm.uniforms.uTime.value = time;
      bm.uniforms.uIntensity.value = beamFactor;
    }
    for (const fl of subFlareSprites) {
      fl.material.opacity = Math.min(0.55, 0.42 * beamFactor);
    }

    // Dorsal orange navigation strobe pulse
    const strobePeriod = alertFlash ? 0.75 : 1.65;
    const strobePhase = (time % strobePeriod) / strobePeriod;
    const strobeOn = strobePhase < 0.16 ? 1.0 : 0.12;
    dorsalStrobeMat.emissiveIntensity = 0.6 + strobeOn * 3.4;
    dorsalStrobeSprite.material.opacity = 0.1 + strobeOn * 0.42;
    dorsalStrobeSprite.scale.setScalar(0.32 + strobeOn * 0.24);

    // Emit and step cavitation + ballast bubbles
    emitBubbles(dt, time, targetThrottle, state.ballastBurstTimer);
    subBubbles.update(dt, time);
  }

  return {
    root,
    state,
    dispatch,
    recall,
    update,
    getForward,
  };
}

// ============================================================================
// 2. DEEP-SEA SATURATION DIVERS SQUAD (3 Articulated Atmospheric Hard-Suit Divers)
// ============================================================================
function createDiverMesh(id, materials, sprites, beamMaterials) {
  const root = new THREE.Group();
  root.name = `SaturationDiver_${id}`;

  // Body tilt pivot (upright when hovering/working, pitched forward horizontal when swimming)
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  // --- Armored Ceramic White Upper Torso Carapace ---
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.50, 0.34), materials.hullWhite);
  torso.position.set(0, 0.24, 0);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyTilt.add(torso);

  // Sculpted upper chest bevel & back hump
  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.32, 0.10), materials.hullWhiteClean);
  chestPlate.position.set(0, 0.29, 0.17);
  chestPlate.rotation.x = -0.14;
  bodyTilt.add(chestPlate);

  // Chest Telemetry Control Panel (glowing cyan + green status indicators)
  const panelFrame = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.15, 0.05), materials.titaniumDark);
  panelFrame.position.set(0, 0.28, 0.22);
  bodyTilt.add(panelFrame);
  const panelCyan = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.045, 0.02), materials.emissiveCyanHolo);
  panelCyan.position.set(-0.01, 0.31, 0.246);
  bodyTilt.add(panelCyan);
  const panelGreen = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.02), materials.emissiveGreenStatus);
  panelGreen.position.set(0.06, 0.24, 0.246);
  bodyTilt.add(panelGreen);
  const panelAmber = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, 0.02), materials.emissiveOrangeBeacon);
  panelAmber.position.set(-0.04, 0.24, 0.246);
  bodyTilt.add(panelAmber);

  // Safety-Orange Sculpted Shoulder Pauldrons
  for (const sx of [-1, 1]) {
    const pauldron = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.65),
      materials.industrialOrangeSolid
    );
    pauldron.position.set(sx * 0.27, 0.43, 0);
    pauldron.rotation.z = sx * -0.45;
    pauldron.castShadow = true;
    bodyTilt.add(pauldron);
  }

  // Pressurized Waist Bellows & Ballast Weight Belt
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.21, 0.20, 14), materials.rubberHose);
  waist.position.set(0, -0.08, 0);
  bodyTilt.add(waist);

  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.11, 0.34), materials.titaniumFrame);
  belt.position.set(0, -0.17, 0);
  bodyTilt.add(belt);

  const beltStripe = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 0.35), materials.industrialOrangeSolid);
  beltStripe.position.set(0, -0.17, 0);
  bodyTilt.add(beltStripe);

  // --- Dual Dorsal Rebreather & Thruster Backpack Pods ---
  const packGroup = new THREE.Group();
  packGroup.position.set(0, 0.24, -0.25);
  bodyTilt.add(packGroup);

  const packFrame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.54, 0.16), materials.titaniumDark);
  packFrame.castShadow = true;
  packGroup.add(packFrame);

  for (const sx of [-1, 1]) {
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.48, 12), materials.hullWhiteClean);
    tank.position.set(sx * 0.11, 0, -0.06);
    tank.castShadow = true;
    packGroup.add(tank);

    const tankCap = new THREE.Mesh(new THREE.SphereGeometry(0.088, 10, 8), materials.industrialOrangeSolid);
    tankCap.position.set(sx * 0.11, 0.24, -0.06);
    packGroup.add(tankCap);

    // Compact dorsal thruster pod with tiny glowing cyan micro-jet pip
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.18, 10), materials.titaniumFrame);
    pod.position.set(sx * 0.24, 0.16, -0.02);
    pod.rotation.x = 0.25;
    packGroup.add(pod);

    const jetPip = new THREE.Mesh(new THREE.CircleGeometry(0.038, 10), materials.emissiveCyanHolo);
    jetPip.position.set(sx * 0.24, 0.06, -0.04);
    jetPip.rotation.x = Math.PI / 2 + 0.25;
    packGroup.add(jetPip);
  }

  // --- Spherical Clear Glass Pressure Helmet & Visor HUD ---
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.62, 0.02);
  bodyTilt.add(headPivot);

  const neckCollar = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.042, 10, 20), materials.titaniumFrame);
  neckCollar.rotation.x = Math.PI / 2;
  neckCollar.position.y = -0.10;
  headPivot.add(neckCollar);

  const neckAccent = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.018, 8, 20), materials.industrialOrangeSolid);
  neckAccent.rotation.x = Math.PI / 2;
  neckAccent.position.y = -0.10;
  headPivot.add(neckAccent);

  // Rear protective white ceramic shell behind glass dome (solid double-sided interior lining)
  const rearShellMat = materials.hullWhite.clone();
  rearShellMat.side = THREE.DoubleSide;
  const rearShell = new THREE.Mesh(
    new THREE.SphereGeometry(0.218, 18, 14, Math.PI * 0.65, Math.PI * 1.7),
    rearShellMat
  );
  rearShell.rotation.y = Math.PI / 2;
  rearShell.position.y = 0.06;
  headPivot.add(rearShell);

  // Inside helmet: diver head + glowing warm/cyan illuminated visor HUD reflection
  const innerHead = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 12), materials.titaniumDark);
  innerHead.position.set(0, 0.06, -0.01);
  headPivot.add(innerHead);

  const visorHud = new THREE.Mesh(
    new THREE.CylinderGeometry(0.145, 0.145, 0.085, 16, 1, true, -0.85, 1.7),
    materials.emissiveCyanHolo
  );
  visorHud.position.set(0, 0.08, 0.01);
  headPivot.add(visorHud);

  const faceWarmGlow = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 10, 8),
    materials.emissiveWarmDim
  );
  faceWarmGlow.position.set(0, 0.04, 0.065);
  faceWarmGlow.scale.set(1.0, 0.72, 0.55);
  headPivot.add(faceWarmGlow);

  // Spherical Clear Glass Helmet Dome
  const glassHelmet = new THREE.Mesh(new THREE.SphereGeometry(0.225, 22, 18), materials.pressureGlass);
  glassHelmet.position.y = 0.06;
  glassHelmet.renderOrder = 4;
  headPivot.add(glassHelmet);

  // Helmet-Mounted Headlamp + Volumetric Cone
  const lampHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.046, 0.14, 12), materials.titaniumDark);
  lampHousing.rotation.x = Math.PI / 2;
  lampHousing.position.set(0, 0.27, 0.10);
  headPivot.add(lampHousing);

  const lampBezel = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.012, 8, 14), materials.industrialOrangeSolid);
  lampBezel.position.set(0, 0.27, 0.17);
  headPivot.add(lampBezel);

  const lampLens = new THREE.Mesh(new THREE.CircleGeometry(0.048, 12), materials.emissiveSearchlight);
  lampLens.position.set(0, 0.27, 0.176);
  headPivot.add(lampLens);

  const lampFlare = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sprites.glowWhite,
    color: PALETTE.searchlightWhite,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  lampFlare.scale.setScalar(0.56);
  lampFlare.position.set(0, 0.27, 0.21);
  headPivot.add(lampFlare);

  const helmetBeam = createVolumetricBeamMesh({
    topRadius: 0.06,
    bottomRadius: 1.5,
    length: 9.5,
    color: PALETTE.searchlightBeam,
    opacity: 0.24,
    power: 2.0,
  });
  helmetBeam.position.set(0, 0.27, 0.18);
  helmetBeam.rotation.x = 0.12;
  headPivot.add(helmetBeam);
  beamMaterials.push(helmetBeam.material);

  // Rebreather exhaust bubble anchor
  const rebreatherAnchor = new THREE.Object3D();
  rebreatherAnchor.position.set(-0.18, 0.02, -0.14);
  headPivot.add(rebreatherAnchor);

  // --- Articulated Arms (Ribbed Pressure Sleeves + Forearms + Gloves) ---
  function buildArm(sx) {
    const shoulder = new THREE.Group();
    shoulder.position.set(sx * 0.29, 0.37, 0.02);
    bodyTilt.add(shoulder);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.064, 0.32, 10), materials.rubberHose);
    upper.position.y = -0.16;
    upper.castShadow = true;
    shoulder.add(upper);

    // Pressure bellows rings
    for (const ry of [-0.08, -0.17, -0.25]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.070, 0.012, 6, 12), materials.titaniumFrame);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = ry;
      shoulder.add(ring);
    }

    const elbow = new THREE.Group();
    elbow.position.y = -0.33;
    shoulder.add(elbow);

    const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), materials.hullGrey);
    elbow.add(elbowJoint);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.056, 0.28, 10), materials.hullWhite);
    forearm.position.y = -0.15;
    forearm.castShadow = true;
    elbow.add(forearm);

    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.05, 10), materials.industrialOrangeSolid);
    cuff.position.y = -0.27;
    elbow.add(cuff);

    const hand = new THREE.Group();
    hand.position.y = -0.32;
    elbow.add(hand);

    const glove = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.11, 0.095), materials.titaniumDark);
    glove.position.y = -0.04;
    hand.add(glove);

    return { shoulder, elbow, hand };
  }

  const leftArm = buildArm(1);
  const rightArm = buildArm(-1);

  // --- Articulated Legs (Ribbed Sleeves + Orange Knee Armor + Long Titanium Swim-Fins) ---
  function buildLeg(sx) {
    const hip = new THREE.Group();
    hip.position.set(sx * 0.135, -0.23, 0);
    bodyTilt.add(hip);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.080, 0.40, 12), materials.rubberHose);
    thigh.position.y = -0.20;
    thigh.castShadow = true;
    hip.add(thigh);

    for (const ry of [-0.11, -0.22, -0.32]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.013, 6, 12), materials.titaniumFrame);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = ry;
      hip.add(ring);
    }

    const knee = new THREE.Group();
    knee.position.y = -0.41;
    hip.add(knee);

    // Vivid safety-orange knee armor pad
    const kneeArmor = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.14, 0.14), materials.industrialOrangeSolid);
    kneeArmor.position.set(0, 0, 0.04);
    kneeArmor.castShadow = true;
    knee.add(kneeArmor);

    const calf = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.066, 0.38, 12), materials.rubberHose);
    calf.position.y = -0.20;
    calf.castShadow = true;
    knee.add(calf);

    const shinGuard = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.26, 0.06), materials.hullWhite);
    shinGuard.position.set(0, -0.19, 0.055);
    knee.add(shinGuard);

    const ankle = new THREE.Group();
    ankle.position.y = -0.40;
    knee.add(ankle);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.10, 0.22), materials.titaniumDark);
    boot.position.set(0, -0.04, 0.05);
    ankle.add(boot);

    // Long sculpted dark titanium swim-fin
    const finBlade = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.022, 0.56), materials.titaniumDark);
    finBlade.position.set(0, -0.07, 0.34);
    finBlade.rotation.x = 0.16;
    ankle.add(finBlade);

    // Stiffening side rails & orange fin tip
    for (const rx of [-0.085, 0.085]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.034, 0.54), materials.titaniumFrame);
      rail.position.set(rx, -0.068, 0.33);
      rail.rotation.x = 0.16;
      ankle.add(rail);
    }
    const finTip = new THREE.Mesh(new THREE.BoxGeometry(0.185, 0.024, 0.09), materials.industrialOrangeSolid);
    finTip.position.set(0, -0.11, 0.60);
    finTip.rotation.x = 0.16;
    ankle.add(finTip);

    return { hip, knee, ankle };
  }

  const leftLeg = buildLeg(1);
  const rightLeg = buildLeg(-1);

  // --- Specialized Handheld Tools per Diver ---
  const toolExtras = {
    weldingArcSprite: null,
    weldingSparkSprite: null,
    weldingTipAnchor: null,
    weldingSparks: [],
    laserFanMat: null,
    laserFanMesh: null,
    handBeamMat: null,
    handLampFlare: null,
  };

  if (id === 1) {
    // Diver 1: Hyperbaric Plasma-Inspection / Welding Wand (oriented along forearm extension -> hand -Y)
    const wandGroup = new THREE.Group();
    wandGroup.position.set(0, -0.06, 0.04);
    wandGroup.rotation.x = Math.PI;
    rightArm.hand.add(wandGroup);

    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.035, 0.26, 10), materials.titaniumDark);
    handle.position.y = 0.08;
    wandGroup.add(handle);

    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.10, 0.09), materials.industrialOrangeSolid);
    guard.position.set(0, 0.21, 0.02);
    wandGroup.add(guard);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.026, 0.36, 10), materials.chromeHydraulic);
    barrel.position.y = 0.39;
    wandGroup.add(barrel);

    const nozzle = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.09, 10), materials.emissiveCyanHolo);
    nozzle.position.y = 0.60;
    wandGroup.add(nozzle);

    const tipAnchor = new THREE.Object3D();
    tipAnchor.position.set(0, 0.66, 0);
    wandGroup.add(tipAnchor);
    toolExtras.weldingTipAnchor = tipAnchor;

    // Welding electric blue-white core flare & warm orange spark flare
    const arcSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sprites.glowCyan,
      color: PALETTE.weldingBlue,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    arcSprite.scale.setScalar(0.95);
    tipAnchor.add(arcSprite);
    toolExtras.weldingArcSprite = arcSprite;

    const sparkFlare = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sprites.glowOrange,
      color: PALETTE.weldingSpark,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    sparkFlare.scale.setScalar(0.68);
    tipAnchor.add(sparkFlare);
    toolExtras.weldingSparkSprite = sparkFlare;

    // 10 crisp radial welding sparks bursting intermittently from nozzle
    for (let s = 0; s < 10; s++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: sprites.glowOrange,
        color: s % 2 === 0 ? PALETTE.weldingSpark : PALETTE.weldingBlue,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }));
      sp.scale.setScalar(0.16);
      tipAnchor.add(sp);
      toolExtras.weldingSparks.push({
        sprite: sp,
        dir: new THREE.Vector3(
          Math.cos(s * 1.9) * 0.85,
          0.35 + (s % 4) * 0.28,
          Math.sin(s * 2.3) * 0.85
        ).normalize(),
        phase: (s / 10),
        speed: 1.8 + (s % 3) * 0.7,
      });
    }
  } else if (id === 2) {
    // Diver 2: Handheld Sonar / Bathymetric Laser Scanner with Translucent Cyan Triangular Fan
    const scannerGroup = new THREE.Group();
    scannerGroup.position.set(0, -0.06, 0.04);
    scannerGroup.rotation.x = Math.PI;
    rightArm.hand.add(scannerGroup);

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.11), materials.titaniumDark);
    body.position.y = 0.10;
    scannerGroup.add(body);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.07, 0.12), materials.industrialOrangeSolid);
    trim.position.y = 0.16;
    scannerGroup.add(trim);

    const emitterBar = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.03, 0.04), materials.emissiveCyanHolo);
    emitterBar.position.y = 0.23;
    scannerGroup.add(emitterBar);

    // Translucent cyan triangular scan fan projecting along local +Y (forward of scanner)
    const fanLen = 4.6;
    const fanHalfW = 1.95;
    const fanGeo = new THREE.BufferGeometry();
    const verts = new Float32Array([
      -0.06, 0.24, 0,
       0.06, 0.24, 0,
      -fanHalfW, 0.24 + fanLen, 0,
       fanHalfW, 0.24 + fanLen, 0,
    ]);
    const uvs = new Float32Array([
      0.0, 1.0,
      1.0, 1.0,
      0.0, 0.0,
      1.0, 0.0,
    ]);
    fanGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    fanGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    fanGeo.setIndex([0, 2, 1, 1, 2, 3]);
    fanGeo.computeVertexNormals();

    const fanMat = createLaserScanFanMaterial({ color: PALETTE.sonarCyan, opacity: 0.48 });
    const fanMesh = new THREE.Mesh(fanGeo, fanMat);
    fanMesh.renderOrder = 6;
    scannerGroup.add(fanMesh);

    // Cross-plane so fan is visible from any viewing azimuth
    const fanCross = new THREE.Mesh(fanGeo, fanMat);
    fanCross.rotation.y = Math.PI * 0.22;
    fanCross.renderOrder = 6;
    scannerGroup.add(fanCross);

    toolExtras.laserFanMat = fanMat;
    toolExtras.laserFanMesh = fanMesh;
  } else if (id === 3) {
    // Diver 3: High-Intensity Handheld Tether Inspection Floodlamp
    const lampGroup = new THREE.Group();
    lampGroup.position.set(0, -0.06, 0.04);
    lampGroup.rotation.x = Math.PI;
    rightArm.hand.add(lampGroup);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.08), materials.industrialOrangeSolid);
    grip.position.set(0, 0.05, -0.05);
    lampGroup.add(grip);

    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.065, 0.24, 14), materials.titaniumDark);
    can.position.y = 0.15;
    lampGroup.add(can);

    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.075, 14), materials.emissiveSearchlight);
    lens.rotation.x = -Math.PI / 2;
    lens.position.y = 0.272;
    lampGroup.add(lens);

    const flare = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sprites.glowWhite,
      color: PALETTE.searchlightWhite,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    flare.scale.setScalar(0.55);
    flare.position.y = 0.30;
    lampGroup.add(flare);
    toolExtras.handLampFlare = flare;

    const handBeam = createVolumetricBeamMesh({
      topRadius: 0.07,
      bottomRadius: 1.45,
      length: 8.5,
      color: PALETTE.searchlightBeam,
      opacity: 0.20,
      power: 2.1,
    });
    // Volumetric beam projects along +Z, so rotate -PI/2 around X to project along wand's +Y
    handBeam.rotation.x = -Math.PI / 2;
    handBeam.position.y = 0.28;
    lampGroup.add(handBeam);
    beamMaterials.push(handBeam.material);
    toolExtras.handBeamMat = handBeam.material;
  }

  return {
    id,
    root,
    bodyTilt,
    headPivot,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    rebreatherAnchor,
    helmetBeamMat: helmetBeam.material,
    lampFlare,
    toolExtras,
  };
}

function buildDiverSquad(materials, sprites, worldBubbleGroup, lights, beamMaterials) {
  const squadGroup = new THREE.Group();
  squadGroup.name = 'SaturationDiverSquad';

  const airlockStow = new THREE.Vector3(4.2, 0.85, 14.4);
  const airlockExit = new THREE.Vector3(
    PADS.diverYard.airlockExit.x,
    PADS.diverYard.airlockExit.y,
    PADS.diverYard.airlockExit.z
  );
  const manifoldTarget = new THREE.Vector3(PADS.diverYard.manifold.x, 0.65, PADS.diverYard.manifold.z);
  const pitFocus = new THREE.Vector3(PADS.construction.pit.x, PADS.construction.pit.floorY + 0.3, PADS.construction.pit.z);
  const dockFocus = new THREE.Vector3(-12.5, 0.5, 14.8);

  // Deploy curves for the 3 specialized divers
  const deploySpecs = [
    {
      id: 1,
      delay: 0.5,
      duration: 4.8,
      workPos: new THREE.Vector3(7.4, 1.35, 17.6),
      lookTarget: manifoldTarget,
      waypoints: [
        airlockStow.clone(),
        airlockExit.clone(),
        new THREE.Vector3(6.6, 1.48, 16.4),
        new THREE.Vector3(7.4, 1.35, 17.6),
      ],
    },
    {
      id: 2,
      delay: 1.1,
      duration: 9.2,
      workPos: new THREE.Vector3(15.6, 0.72, 7.0),
      lookTarget: pitFocus,
      waypoints: [
        airlockStow.clone(),
        airlockExit.clone(),
        new THREE.Vector3(9.4, 2.05, 12.2),
        new THREE.Vector3(14.4, 1.65, 8.6),
        new THREE.Vector3(15.6, 0.72, 7.0),
      ],
    },
    {
      id: 3,
      delay: 1.7,
      duration: 9.6,
      workPos: new THREE.Vector3(-6.8, 1.4, 15.4),
      lookTarget: dockFocus,
      waypoints: [
        airlockStow.clone(),
        airlockExit.clone(),
        new THREE.Vector3(1.5, 1.55, 15.2),
        new THREE.Vector3(-2.6, 1.65, 15.8),
        new THREE.Vector3(-6.8, 1.4, 15.4),
      ],
    },
  ];

  const divers = deploySpecs.map((spec) => {
    const rig = createDiverMesh(spec.id, materials, sprites, beamMaterials);
    rig.root.position.copy(airlockStow);
    rig.root.visible = false;
    squadGroup.add(rig.root);

    const bubbles = new BubbleEmitterPool(35, sprites.bubble, worldBubbleGroup, {
      tint: 0xdff8ff,
      maxOpacity: 0.72,
    });

    return {
      spec,
      rig,
      bubbles,
      deployCurve: new THREE.CatmullRomCurve3(spec.waypoints, false, 'centripetal', 0.5),
      returnCurve: null,
      returnDur: 6.0,
      phase: 'STOWED', // 'STOWED' | 'SWIM_OUT' | 'WORK' | 'SWIM_BACK'
      t: 0,
      swimBlend: 0,
      bubbleAccum: 0,
      workTime: 0,
      yaw: 0,
    };
  });

  // 1 subtle shared PointLight illuminating the active diver work zone (manifold welding / pit rim)
  const diverSquadLight = new THREE.PointLight(PALETTE.searchlightWhite, 0, 15, 1.6);
  diverSquadLight.position.set(6.2, 1.5, 15.6);
  squadGroup.add(diverSquadLight);
  lights.push(diverSquadLight);

  const state = {
    mode: 'STANDBY', // 'STANDBY' | 'DEPLOYING' | 'WORKING' | 'RETURNING'
    timer: 0,
  };

  function dispatch(dockApi) {
    if (state.mode === 'DEPLOYING' || state.mode === 'WORKING') return;
    dockApi?.setAirlockOpen?.(true);
    dockApi?.setDivingBellDepth?.(1);
    state.mode = 'DEPLOYING';
    state.timer = 0;

    for (const d of divers) {
      if (d.phase === 'SWIM_BACK') {
        // Turn right around to work position smoothly
        const cur = d.rig.root.position.clone();
        const mid = cur.clone().lerp(d.spec.workPos, 0.5);
        mid.y = Math.max(mid.y, getTerrainHeight(mid.x, mid.z) + 1.35);
        d.deployCurve = new THREE.CatmullRomCurve3([cur, mid, d.spec.workPos.clone()], false, 'centripetal', 0.5);
        d.phase = 'SWIM_OUT';
        d.t = 0;
      } else if (d.phase === 'STOWED') {
        d.deployCurve = new THREE.CatmullRomCurve3(d.spec.waypoints.map((p) => p.clone()), false, 'centripetal', 0.5);
        d.rig.root.position.copy(airlockStow);
        d.rig.root.visible = false;
        d.t = -d.spec.delay;
        d.phase = 'SWIM_OUT';
      }
    }
  }

  function recall(dockApi) {
    if (state.mode === 'STANDBY' || state.mode === 'RETURNING') return;
    dockApi?.setAirlockOpen?.(true);
    state.mode = 'RETURNING';
    state.timer = 0;

    for (const d of divers) {
      if (d.phase === 'STOWED') continue;
      const cur = d.rig.root.position.clone();
      const mid = cur.clone().lerp(airlockExit, 0.5);
      mid.y = Math.max(mid.y + 0.35, getTerrainHeight(mid.x, mid.z) + 1.45);
      d.returnCurve = new THREE.CatmullRomCurve3(
        [cur, mid, airlockExit.clone(), airlockStow.clone()],
        false,
        'centripetal',
        0.5
      );
      d.returnDur = Math.max(3.6, d.returnCurve.getLength() / 1.95);
      d.t = 0;
      d.phase = 'SWIM_BACK';
    }
  }

  function animateDiverBiomechanics(d, time, dt, isSwimming, isWorking, lightingState) {
    const { rig } = d;
    const searchMult = lightingState?.searchlightMult ?? 1.0;

    // Smooth blend between horizontal forward-swimming posture and upright neutral-buoyancy hover
    const targetSwim = isSwimming ? 1.0 : 0.0;
    d.swimBlend = THREE.MathUtils.lerp(d.swimBlend, targetSwim, Math.min(1, dt * 3.8));
    const sb = d.swimBlend;

    // Pitch body forward while swimming (+1.12 rad), upright hover (+0.16 rad) while working
    rig.bodyTilt.rotation.x = THREE.MathUtils.lerp(0.16, 1.12, sb);
    rig.bodyTilt.rotation.z = Math.sin(time * (1.8 + sb * 2.2) + d.spec.id) * (0.04 + sb * 0.06);

    // Realistic alternating flutter-kick across thighs, knees, and swim-fins
    const kickFreq = THREE.MathUtils.lerp(2.1, 5.4, sb);
    const kickAmp = THREE.MathUtils.lerp(0.18, 0.38, sb);
    const phaseL = time * kickFreq + d.spec.id * 1.3;
    const phaseR = phaseL + Math.PI;

    const hoverKneeBend = (1 - sb) * 0.34;
    const swimAnklePoint = sb * 0.88; // Pointed toes while swimming so fins trail hydrodynamically aft
    rig.leftLeg.hip.rotation.x = Math.sin(phaseL) * kickAmp - (1 - sb) * 0.14;
    rig.leftLeg.knee.rotation.x = hoverKneeBend + Math.max(0, Math.sin(phaseL - 0.75)) * (0.18 + sb * 0.28);
    rig.leftLeg.ankle.rotation.x = swimAnklePoint + Math.sin(phaseL - 1.35) * (0.18 + sb * 0.22);

    rig.rightLeg.hip.rotation.x = Math.sin(phaseR) * kickAmp - (1 - sb) * 0.14;
    rig.rightLeg.knee.rotation.x = hoverKneeBend + Math.max(0, Math.sin(phaseR - 0.75)) * (0.18 + sb * 0.28);
    rig.rightLeg.ankle.rotation.x = swimAnklePoint + Math.sin(phaseR - 1.35) * (0.18 + sb * 0.22);

    // Head looks forward smoothly while swimming (compensating for forward body tilt!) and scans while working
    const headPitchComp = -rig.bodyTilt.rotation.x * 0.74;
    const scanYaw = isWorking ? Math.sin(time * 0.95 + d.spec.id * 2.1) * 0.34 : Math.sin(time * 0.7 + d.spec.id) * 0.12;
    const scanPitch = isWorking && d.spec.id === 2 ? 0.28 : Math.sin(time * 0.6 + d.spec.id) * 0.08;
    rig.headPivot.rotation.x = headPitchComp + scanPitch;
    rig.headPivot.rotation.y = scanYaw;

    // Articulated arms & specialized work tools
    if (isSwimming) {
      // Sleek hydrodynamic arms swept smoothly forward-down along flanks
      rig.leftArm.shoulder.rotation.set(-0.35 + Math.sin(time * 2.0) * 0.08, 0, 0.22);
      rig.leftArm.elbow.rotation.x = -0.35;
      rig.rightArm.shoulder.rotation.set(-0.55 + Math.cos(time * 2.0) * 0.08, 0, -0.20);
      rig.rightArm.elbow.rotation.x = -0.45;
    } else if (d.spec.id === 1) {
      // Diver 1: Inspecting / welding subsea manifold valves
      const weldPass = Math.sin(time * 1.8) * 0.22;
      rig.leftArm.shoulder.rotation.set(-0.95, 0.25, 0.18);
      rig.leftArm.elbow.rotation.x = -0.62;
      rig.rightArm.shoulder.rotation.set(-1.12 + Math.cos(time * 2.4) * 0.09, -0.18 + weldPass, -0.12);
      rig.rightArm.elbow.rotation.x = -0.42 + Math.sin(time * 3.1) * 0.08;
    } else if (d.spec.id === 2) {
      // Diver 2: Sweeping bathymetric laser scanner downward over Excavation Pit
      const sweep = Math.sin(time * 1.15) * 0.42;
      rig.leftArm.shoulder.rotation.set(-0.78, 0.32, 0.24);
      rig.leftArm.elbow.rotation.x = -0.58;
      rig.rightArm.shoulder.rotation.set(-0.88 + Math.sin(time * 0.7) * 0.10, sweep, -0.14);
      rig.rightArm.elbow.rotation.x = -0.32;
    } else {
      // Diver 3: Sweeping handheld inspection floodlamp across Submarine Dock piers
      const sweep = Math.sin(time * 0.85) * 0.38;
      rig.leftArm.shoulder.rotation.set(-0.45, 0.15, 0.28);
      rig.leftArm.elbow.rotation.x = -0.45;
      rig.rightArm.shoulder.rotation.set(-1.02 + Math.cos(time * 0.65) * 0.14, sweep, -0.16);
      rig.rightArm.elbow.rotation.x = -0.28;
    }

    // Update helmet volumetric headlamp
    rig.helmetBeamMat.uniforms.uTime.value = time;
    rig.helmetBeamMat.uniforms.uIntensity.value = searchMult;
    rig.lampFlare.material.opacity = Math.min(0.95, 0.72 * searchMult);

    // Tool FX updates
    let weldIntensity = 0;
    if (d.spec.id === 1 && rig.toolExtras.weldingArcSprite) {
      // Intermittent realistic electric arc welding bursts (active 60% of cycle when working!)
      const cycle = (time * 0.42) % 1.0;
      const inBurst = isWorking && (cycle < 0.42 || (cycle > 0.56 && cycle < 0.78));
      const flicker = inBurst
        ? (0.55 + 0.45 * Math.abs(Math.sin(time * 47.0) * Math.cos(time * 29.3)))
        : 0;
      weldIntensity = flicker;
      rig.toolExtras.weldingArcSprite.material.opacity = flicker * 0.95;
      rig.toolExtras.weldingArcSprite.scale.setScalar(0.55 + flicker * 0.65);
      rig.toolExtras.weldingSparkSprite.material.opacity = flicker * 0.82;
      rig.toolExtras.weldingSparkSprite.scale.setScalar(0.4 + flicker * 0.52);

      for (const sp of rig.toolExtras.weldingSparks) {
        if (!inBurst) {
          sp.sprite.material.opacity = 0;
          continue;
        }
        const p = (time * sp.speed + sp.phase) % 1.0;
        const dist = p * 0.72;
        sp.sprite.position.set(
          sp.dir.x * dist,
          sp.dir.y * dist + p * 0.18,
          sp.dir.z * dist
        );
        sp.sprite.material.opacity = (1 - p) * flicker * 0.9;
        sp.sprite.scale.setScalar((1 - p * 0.5) * 0.15);
      }
    } else if (d.spec.id === 2 && rig.toolExtras.laserFanMat) {
      rig.toolExtras.laserFanMat.uniforms.uTime.value = time;
      const scanActive = isWorking ? 1.0 : 0.15;
      rig.toolExtras.laserFanMat.uniforms.uActive.value = scanActive;
    } else if (d.spec.id === 3 && rig.toolExtras.handBeamMat) {
      rig.toolExtras.handBeamMat.uniforms.uTime.value = time;
      rig.toolExtras.handBeamMat.uniforms.uIntensity.value = searchMult * (isWorking ? 1.1 : 0.8);
      rig.toolExtras.handLampFlare.material.opacity = Math.min(0.9, 0.68 * searchMult);
    }

    return weldIntensity;
  }

  function update(time, dt, lightingState, dockApi) {
    const searchMult = lightingState?.searchlightMult ?? 1.0;
    state.timer += dt;

    let anyActive = false;
    let allWorking = true;
    let allStowed = true;
    let weldPulse = 0;

    for (const d of divers) {
      if (d.phase === 'STOWED') {
        allWorking = false;
        d.bubbles.update(dt, time);
        continue;
      }

      allStowed = false;
      anyActive = true;

      let isSwimming = false;
      let isWorking = false;

      if (d.phase === 'SWIM_OUT') {
        allWorking = false;
        d.t += dt;
        if (d.t < 0) {
          d.rig.root.visible = false;
          d.bubbles.update(dt, time);
          continue;
        }
        d.rig.root.visible = true;
        isSwimming = true;
        const u = Math.min(1, d.t / d.spec.duration);
        const uEased = u * u * (3 - 2 * u);
        d.deployCurve.getPointAt(uEased, _vA);
        d.deployCurve.getTangentAt(Math.min(0.995, uEased), _vB);
        // Subtle natural swimming buoyancy bob + seabed clearance guard
        _vA.y = Math.max(_vA.y + Math.sin(time * 2.4 + d.spec.id) * 0.06, getTerrainHeight(_vA.x, _vA.z) + 1.02);
        d.rig.root.position.copy(_vA);

        const targetYaw = Math.atan2(_vB.x, _vB.z);
        d.yaw = targetYaw;
        d.rig.root.rotation.set(0, d.yaw, 0);

        if (u >= 1.0) {
          d.phase = 'WORK';
          d.workTime = 0;
        }
      } else if (d.phase === 'WORK') {
        d.rig.root.visible = true;
        isWorking = true;
        d.workTime += dt;

        // Specialized work hover choreography
        if (d.spec.id === 1) {
          // Hover neatly facing Subsea Pipeline Manifold valves
          d.rig.root.position.set(
            d.spec.workPos.x + Math.sin(time * 0.65) * 0.14,
            d.spec.workPos.y + Math.sin(time * 1.25) * 0.08,
            d.spec.workPos.z + Math.cos(time * 0.55) * 0.12
          );
        } else if (d.spec.id === 2) {
          // Gracefully drift along the Excavation Pit rim scanning downward
          d.rig.root.position.set(
            d.spec.workPos.x + Math.sin(time * 0.36) * 0.52,
            d.spec.workPos.y + Math.sin(time * 1.05 + 1.0) * 0.14,
            d.spec.workPos.z + Math.cos(time * 0.36) * 0.44
          );
        } else {
          // Patrol slowly along the illuminated Pad C Submarine Dock pilings
          const patrolOffset = Math.sin(time * 0.32) * 1.45;
          d.rig.root.position.set(
            d.spec.workPos.x + patrolOffset,
            d.spec.workPos.y + Math.sin(time * 1.15 + 2.0) * 0.12,
            d.spec.workPos.z + Math.cos(time * 0.28) * 0.55
          );
        }

        _vA.subVectors(d.spec.lookTarget, d.rig.root.position);
        const targetYaw = Math.atan2(_vA.x, _vA.z);
        let diff = targetYaw - d.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        d.yaw += diff * Math.min(1, dt * 3.5);
        d.rig.root.rotation.set(0, d.yaw, 0);
      } else if (d.phase === 'SWIM_BACK') {
        allWorking = false;
        d.rig.root.visible = true;
        isSwimming = true;
        d.t += dt;
        const u = Math.min(1, d.t / d.returnDur);
        const uEased = u * u * (3 - 2 * u);
        d.returnCurve.getPointAt(uEased, _vA);
        d.returnCurve.getTangentAt(Math.min(0.995, uEased), _vB);
        if (u < 0.92) {
          _vA.y = Math.max(_vA.y, getTerrainHeight(_vA.x, _vA.z) + 1.02);
        }
        d.rig.root.position.copy(_vA);

        const targetYaw = Math.atan2(_vB.x, _vB.z);
        let diff = targetYaw - d.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        d.yaw += diff * Math.min(1, dt * 5.0);
        d.rig.root.rotation.set(0, d.yaw, 0);

        if (u >= 1.0) {
          d.phase = 'STOWED';
          d.rig.root.visible = false;
          d.rig.root.position.copy(airlockStow);
        }
      }

      const wInt = animateDiverBiomechanics(d, time, dt, isSwimming, isWorking, lightingState);
      if (d.spec.id === 1) weldPulse = wInt;

      // Live exhale micro-bubble trail from helmet rebreather exhaust
      if (d.rig.root.visible) {
        // Rhythmic breathing exhale puffs (~every 0.14s with burst envelope)
        const breathWave = 0.45 + 0.55 * Math.max(0, Math.sin(time * 2.1 + d.spec.id * 1.7));
        d.bubbleAccum += dt * (7.5 + breathWave * 11.0);
        while (d.bubbleAccum >= 1.0) {
          d.bubbleAccum -= 1.0;
          d.rig.rebreatherAnchor.getWorldPosition(_vA);
          _vB.set(
            Math.sin(time * 17.3 + d.spec.id) * 0.14,
            0.55 + breathWave * 0.45,
            Math.cos(time * 13.7 + d.spec.id) * 0.14
          );
          d.bubbles.spawn(_vA, _vB, 0.055 + breathWave * 0.045, 2.2);
        }
      }
      d.bubbles.update(dt, time);
    }

    // Update Squad State Transitions
    if (state.mode === 'DEPLOYING' && allWorking) {
      state.mode = 'WORKING';
    } else if (state.mode === 'RETURNING' && allStowed) {
      state.mode = 'STANDBY';
      dockApi?.setDivingBellDepth?.(0);
      dockApi?.setAirlockOpen?.(false);
    }

    // Update subtle shared PointLight near active diver squad (with subtle welding flicker!)
    if (anyActive && divers[0].rig.root.visible) {
      if (divers[0].phase === 'WORK' && divers[0].rig.toolExtras.weldingTipAnchor) {
        divers[0].rig.toolExtras.weldingTipAnchor.getWorldPosition(_vA);
        diverSquadLight.position.lerp(_vA, Math.min(1, dt * 8));
      } else {
        _vA.copy(divers[0].rig.root.position).add(new THREE.Vector3(0, 0.6, 0));
        diverSquadLight.position.lerp(_vA, Math.min(1, dt * 6));
      }
      const targetInt = (12.0 + weldPulse * 24.0) * searchMult;
      diverSquadLight.intensity = THREE.MathUtils.lerp(diverSquadLight.intensity, targetInt, Math.min(1, dt * 10));
      diverSquadLight.color.setHex(weldPulse > 0.35 ? PALETTE.weldingBlue : PALETTE.searchlightWhite);
    } else {
      diverSquadLight.intensity = THREE.MathUtils.lerp(diverSquadLight.intensity, 0, Math.min(1, dt * 6));
    }
  }

  function getFocusPos() {
    if (state.mode === 'STANDBY') {
      return new THREE.Vector3(5.6, 0.9, 15.2);
    }
    const visibleDivers = divers.filter((d) => d.rig.root.visible);
    if (visibleDivers.length === 0) {
      return new THREE.Vector3(5.6, 0.9, 15.2);
    }
    // Frame Diver 1 (manifold) weighted with squad center so camera tracks smoothly
    const focus = new THREE.Vector3();
    for (const d of visibleDivers) focus.add(d.rig.root.position);
    focus.divideScalar(visibleDivers.length);
    focus.lerp(visibleDivers[0].rig.root.position, 0.45);
    return focus;
  }

  return {
    group: squadGroup,
    state,
    divers,
    dispatch,
    recall,
    update,
    getFocusPos,
  };
}

// ============================================================================
// 3. AUTONOMOUS HEAVY ROV INSPECTION DRONES ("MANTA-A" & "MANTA-B")
// ============================================================================
function createROVMesh(label, materials, sprites, beamMaterials) {
  const root = new THREE.Group();
  root.name = `ROV_${label}`;

  // --- Sculpted Safety-Orange Syntactic Foam Upper Buoyancy Block ---
  const foamMain = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.36, 1.44), materials.industrialOrange);
  foamMain.position.set(0, 0.24, 0);
  foamMain.castShadow = true;
  foamMain.receiveShadow = true;
  root.add(foamMain);

  // Tapered front & rear syntactic foam nose bevels
  const foamFront = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.24, 0.34), materials.industrialOrangeSolid);
  foamFront.position.set(0, 0.21, 0.74);
  foamFront.rotation.x = 0.28;
  foamFront.castShadow = true;
  root.add(foamFront);

  const foamTopCap = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.08, 1.18), materials.hullWhiteClean);
  foamTopCap.position.set(0, 0.44, -0.02);
  root.add(foamTopCap);

  // Dorsal lifting bail & tether umbilical junction box
  const tetherBox = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.32), materials.titaniumDark);
  tetherBox.position.set(0, 0.51, -0.18);
  root.add(tetherBox);

  const beaconLed = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), materials.emissiveOrangeBeacon);
  beaconLed.position.set(0, 0.61, -0.18);
  root.add(beaconLed);

  // Side stencil plates ("MANTA-A" / "MANTA-B")
  const leftPlate = createStencilPlateMesh(label, 'ROV // 4000M', 0.86, 0.24, {
    bg: '#e8611a',
    fg: '#121b22',
    accent: '#dce4ea',
  });
  leftPlate.rotation.y = Math.PI / 2;
  leftPlate.position.set(0.54, 0.24, 0);
  root.add(leftPlate);

  const rightPlate = createStencilPlateMesh(label, 'ROV // 4000M', 0.86, 0.24, {
    bg: '#e8611a',
    fg: '#121b22',
    accent: '#dce4ea',
  });
  rightPlate.rotation.y = -Math.PI / 2;
  rightPlate.position.set(-0.54, 0.24, 0);
  root.add(rightPlate);

  // --- Dark Titanium Protective Open-Frame Exo-Cage ---
  const railThickness = 0.052;
  // Horizontal lower frame bars + landing skids (skid bottom at y = -0.43)
  for (const sx of [-0.52, 0.52]) {
    const skid = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.065, 1.62), materials.titaniumDark);
    skid.position.set(sx, -0.40, 0.02);
    skid.castShadow = true;
    root.add(skid);

    const upperRail = new THREE.Mesh(new THREE.BoxGeometry(railThickness, railThickness, 1.50), materials.titaniumFrame);
    upperRail.position.set(sx, 0.04, 0);
    root.add(upperRail);

    for (const sz of [0.64, 0.0, -0.64]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(railThickness, 0.48, railThickness), materials.titaniumFrame);
      post.position.set(sx, -0.18, sz);
      root.add(post);
    }
  }
  for (const sz of [0.66, -0.66]) {
    const crossLow = new THREE.Mesh(new THREE.BoxGeometry(1.10, railThickness, railThickness), materials.titaniumFrame);
    crossLow.position.set(0, -0.37, sz);
    root.add(crossLow);
    const crossMid = new THREE.Mesh(new THREE.BoxGeometry(1.10, railThickness, railThickness), materials.titaniumFrame);
    crossMid.position.set(0, 0.04, sz);
    root.add(crossMid);
  }

  // Internal titanium electronics pressure bottle & battery pod inside open frame
  const elecBottle = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.96, 16), materials.hullGrey);
  elecBottle.rotation.x = Math.PI / 2;
  elecBottle.position.set(0, -0.14, -0.06);
  elecBottle.castShadow = true;
  root.add(elecBottle);

  // Compact lower-front sample manipulator micro-arm
  const microArm = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.08, 0.42), materials.titaniumFrame);
  microArm.position.set(0.24, -0.32, 0.72);
  microArm.rotation.x = 0.22;
  root.add(microArm);

  // --- 4 Spinning Ducted Vectored Thruster Fans ---
  const rovDuctMat = materials.titaniumDark.clone();
  rovDuctMat.side = THREE.DoubleSide;
  const thrusterConfigs = [
    { pos: [0.58, -0.12, -0.58], rot: [Math.PI / 2, 0, -0.35], spinAxis: 'y' },
    { pos: [-0.58, -0.12, -0.58], rot: [Math.PI / 2, 0, 0.35], spinAxis: 'y' },
    { pos: [0.58, -0.08, 0.44], rot: [0.22, 0, -0.32], spinAxis: 'y' },
    { pos: [-0.58, -0.08, 0.44], rot: [0.22, 0, 0.32], spinAxis: 'y' },
  ];
  const rotors = [];
  for (let i = 0; i < thrusterConfigs.length; i++) {
    const cfg = thrusterConfigs[i];
    const tGroup = new THREE.Group();
    tGroup.position.set(...cfg.pos);
    tGroup.rotation.set(...cfg.rot);
    root.add(tGroup);

    const duct = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.145, 0.22, 16, 1, true), rovDuctMat);
    tGroup.add(duct);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.022, 8, 18), materials.industrialOrangeSolid);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = 0.10;
    tGroup.add(lip);

    const rotor = new THREE.Group();
    tGroup.add(rotor);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.12, 8), materials.chromeHydraulic);
    rotor.add(hub);
    for (let b = 0; b < 4; b++) {
      const a = (b / 4) * Math.PI * 2;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.02, 0.045), materials.hullWhiteClean);
      blade.position.set(Math.cos(a) * 0.065, 0, Math.sin(a) * 0.065);
      blade.rotation.y = -a;
      blade.rotation.x = 0.42;
      rotor.add(blade);
    }
    rotors.push({ rotor, dir: i % 2 === 0 ? 1 : -1 });
  }

  // --- Front Stereo-Camera Glass Dome with Glowing Cyan Optical Sensor Rings ---
  const camHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.24, 18), materials.titaniumDark);
  camHousing.rotation.x = Math.PI / 2;
  camHousing.position.set(0, -0.09, 0.56);
  root.add(camHousing);

  const camDomeGeo = new THREE.SphereGeometry(0.21, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.52);
  camDomeGeo.rotateX(Math.PI / 2);
  const camDome = new THREE.Mesh(camDomeGeo, materials.pressureGlass);
  camDome.position.set(0, -0.09, 0.64);
  camDome.renderOrder = 4;
  root.add(camDome);

  for (const sx of [-0.075, 0.075]) {
    const lensRing = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.010, 8, 16), materials.emissiveCyanHolo);
    lensRing.position.set(sx, -0.09, 0.69);
    root.add(lensRing);
    const lensPupil = new THREE.Mesh(new THREE.CircleGeometry(0.038, 12), materials.titaniumDark);
    lensPupil.position.set(sx, -0.09, 0.688);
    root.add(lensPupil);
  }

  // --- Twin Cool-White LED Floodlamps + Volumetric Beams ---
  const rovBeamMats = [];
  const rovFlares = [];
  for (const sx of [-0.38, 0.38]) {
    const lampPivot = new THREE.Group();
    lampPivot.position.set(sx, 0.02, 0.66);
    lampPivot.rotation.x = 0.22; // Angled slightly downward toward structures/seabed
    root.add(lampPivot);

    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.064, 0.16, 12), materials.titaniumDark);
    can.rotation.x = Math.PI / 2;
    lampPivot.add(can);

    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.068, 12), materials.emissiveSearchlight);
    lens.position.z = 0.084;
    lampPivot.add(lens);

    const flare = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sprites.glowWhite,
      color: PALETTE.searchlightWhite,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    flare.scale.setScalar(0.62);
    flare.position.z = 0.12;
    lampPivot.add(flare);
    rovFlares.push(flare);

    const beam = createVolumetricBeamMesh({
      topRadius: 0.06,
      bottomRadius: 1.6,
      length: 10.5,
      color: PALETTE.searchlightBeam,
      opacity: 0.22,
      power: 2.1,
    });
    beam.position.z = 0.09;
    lampPivot.add(beam);
    rovBeamMats.push(beam.material);
    beamMaterials.push(beam.material);
  }

  // --- Underside Pulsing Translucent Cyan Bathymetric Scan Sheet ---
  const scanLen = 4.4;
  const scanHalfW = 2.15;
  const scanGeo = new THREE.BufferGeometry();
  const sVerts = new Float32Array([
    -0.14, -0.38, 0,
     0.14, -0.38, 0,
    -scanHalfW, -0.38 - scanLen, 0,
     scanHalfW, -0.38 - scanLen, 0,
  ]);
  const sUvs = new Float32Array([
    0.0, 1.0,
    1.0, 1.0,
    0.0, 0.0,
    1.0, 0.0,
  ]);
  scanGeo.setAttribute('position', new THREE.BufferAttribute(sVerts, 3));
  scanGeo.setAttribute('uv', new THREE.BufferAttribute(sUvs, 2));
  scanGeo.setIndex([0, 2, 1, 1, 2, 3]);
  scanGeo.computeVertexNormals();

  const scanMat = createLaserScanFanMaterial({ color: PALETTE.sonarCyan, opacity: 0.44 });
  const scanSheet = new THREE.Mesh(scanGeo, scanMat);
  scanSheet.renderOrder = 6;
  root.add(scanSheet);

  return {
    label,
    root,
    rotors,
    rovBeamMats,
    rovFlares,
    scanMat,
    scanSheet,
    beaconLed,
  };
}

function buildROVFleet(materials, sprites, worldBubbleGroup, lights, beamMaterials) {
  const rovGroup = new THREE.Group();
  rovGroup.name = 'AutonomousROVFleet';

  const mantaA = createROVMesh('MANTA-A', materials, sprites, beamMaterials);
  const mantaB = createROVMesh('MANTA-B', materials, sprites, beamMaterials);
  rovGroup.add(mantaA.root);
  rovGroup.add(mantaB.root);

  // Subtle inspection PointLight mounted cleanly on MANTA-A (illuminates ROV pad / pit / vents)
  const rovInspectLight = new THREE.PointLight(PALETTE.searchlightWhite, 10, 16, 1.6);
  rovInspectLight.position.set(0, -0.25, 0.9);
  mantaA.root.add(rovInspectLight);
  lights.push(rovInspectLight);

  const rovBubbles = new BubbleEmitterPool(55, sprites.bubble, worldBubbleGroup, {
    tint: 0xdff8ff,
    maxOpacity: 0.72,
  });

  // Pad E ROV Pad home coordinates (-3.2, 0.55, 17.2)
  const padPos = new THREE.Vector3(-3.2, 0.55, 17.2);
  const padHoverPos = new THREE.Vector3(-3.2, 3.45, 17.2);
  const padYaw = 0.52;
  const padForward = new THREE.Vector3(Math.sin(padYaw), 0, Math.cos(padYaw)).normalize();

  mantaA.root.position.copy(padPos);
  orientForwardWithBank(mantaA.root, padForward, 0, 1.0);

  // MANTA-A grand inspection loop: Excavation Pit -> Gantry Crane -> Geothermal Vents -> Main Base -> Pad E
  const mantaALoop = new THREE.CatmullRomCurve3([
    padHoverPos.clone(),
    new THREE.Vector3(6.8, 3.8, 15.2),
    new THREE.Vector3(14.6, 4.2, 9.8),
    new THREE.Vector3(18.6, 3.7, 5.2),
    new THREE.Vector3(22.5, 9.4, -2.5),
    new THREE.Vector3(13.8, 10.6, -9.2),
    new THREE.Vector3(-6.5, 9.6, -17.4),
    new THREE.Vector3(-18.2, 7.6, -15.6),
    new THREE.Vector3(-23.2, 5.6, -8.8),
    new THREE.Vector3(-15.8, 4.9, 4.2),
    new THREE.Vector3(-8.2, 4.2, 14.4),
  ], true, 'centripetal', 0.5);
  const mantaALen = mantaALoop.getLength();

  // MANTA-B ambient perimeter orbit around Main Base Observation Dome (-4, -3.5)
  const baseCenter = new THREE.Vector3(PADS.mainBase.x, 6.2, PADS.mainBase.z);

  const state = {
    mode: 'STANDBY', // 'STANDBY' | 'LAUNCHING' | 'ACTIVE' | 'RETURNING'
    phaseTime: 0,
    mantaAU: 0,
    mantaBPhase: 0.4,
    mantaBScanBlend: 0,
    returnCurve: null,
    returnDur: 6.0,
    returnStartQuat: new THREE.Quaternion(),
    puffTimer: 0,
  };

  function dispatch() {
    if (state.mode === 'LAUNCHING' || state.mode === 'ACTIVE') return;
    if (state.mode === 'RETURNING') {
      state.mode = 'ACTIVE';
      state.phaseTime = 0;
      return;
    }
    state.mode = 'LAUNCHING';
    state.phaseTime = 0;
    state.mantaAU = 0;
    state.puffTimer = 1.4;
  }

  function recall() {
    if (state.mode === 'STANDBY' || state.mode === 'RETURNING') return;
    const cur = mantaA.root.position.clone();
    const mid = cur.clone().lerp(padHoverPos, 0.5);
    mid.y = Math.max(mid.y, getTerrainHeight(mid.x, mid.z) + 3.2);
    state.returnCurve = new THREE.CatmullRomCurve3([cur, mid, padHoverPos.clone()], false, 'centripetal', 0.5);
    state.returnDur = Math.max(3.2, state.returnCurve.getLength() / 4.2);
    state.returnStartQuat.copy(mantaA.root.quaternion);
    state.mode = 'RETURNING';
    state.phaseTime = 0;
  }

  function update(time, dt, lightingState) {
    const searchMult = lightingState?.searchlightMult ?? 1.0;
    state.phaseTime += dt;

    // --- Update MANTA-A ---
    let aRpm = 1.8;
    let aBeamScale = 0.42;
    let aScanActive = 0.0;
    let aLightInt = 4.5;

    if (state.mode === 'STANDBY') {
      mantaA.root.position.copy(padPos);
      orientForwardWithBank(mantaA.root, padForward, 0, 1.0);
      aRpm = 1.4;
      aBeamScale = 0.38;
      aScanActive = 0.0;
      aLightInt = 4.5;
    } else if (state.mode === 'LAUNCHING') {
      const liftDur = 2.5;
      const u = Math.min(1, state.phaseTime / liftDur);
      const uEased = smoothstep(0, 1, u);
      mantaA.root.position.lerpVectors(padPos, padHoverPos, uEased);
      mantaA.root.position.x += Math.sin(time * 5.0) * 0.04 * (1 - u);
      orientForwardWithBank(mantaA.root, padForward, Math.sin(time * 3.5) * 0.04, Math.min(1, dt * 6));

      aRpm = 18.0;
      aBeamScale = 0.42 + uEased * 0.65;
      aScanActive = smoothstep(0.55, 1.0, u);
      aLightInt = 11.0;

      // Vertical thruster lift-off bubble puff
      if (state.puffTimer > 0) {
        state.puffTimer = Math.max(0, state.puffTimer - dt);
        const count = Math.ceil(dt * 30);
        for (let i = 0; i < count; i++) {
          _vA.copy(mantaA.root.position);
          _vA.x += (Math.cos(time * 23 + i * 1.7) * 0.52);
          _vA.y -= 0.26;
          _vA.z += (Math.sin(time * 19 + i * 2.1) * 0.52);
          _vB.set(Math.cos(i * 2.2) * 0.85, -0.35 + (i % 3) * 0.35, Math.sin(i * 2.2) * 0.85);
          rovBubbles.spawn(_vA, _vB, 0.09 + (i % 3) * 0.03, 1.5);
        }
      }

      if (u >= 1.0) {
        state.mode = 'ACTIVE';
        state.phaseTime = 0;
        state.mantaAU = 0;
      }
    } else if (state.mode === 'ACTIVE') {
      const speed = 3.5;
      state.mantaAU = (state.mantaAU + (speed / mantaALen) * dt) % 1.0;
      mantaALoop.getPointAt(state.mantaAU, _vA);
      mantaALoop.getTangentAt(state.mantaAU, _vB);
      _vA.y += Math.sin(time * 1.8) * 0.16;
      mantaA.root.position.copy(_vA);
      orientForwardWithBank(mantaA.root, _vB, Math.sin(time * 1.2) * 0.06, Math.min(1, dt * 4.5));

      aRpm = 14.5;
      aBeamScale = 1.08;
      aScanActive = 0.85 + 0.15 * Math.sin(time * 3.0);
      aLightInt = 14.0;

      // Light trailing thruster micro-bubbles
      if (Math.sin(time * 37.0) > 0.65) {
        _vC.copy(_vA).addScaledVector(_vB, -0.7);
        rovBubbles.spawn(_vC, new THREE.Vector3(0, 0.5, 0), 0.06, 1.1);
      }
    } else if (state.mode === 'RETURNING') {
      const approachDur = state.returnDur;
      const landDur = 2.4;
      if (state.phaseTime < approachDur) {
        const u = Math.min(1, state.phaseTime / approachDur);
        const uEased = smoothstep(0, 1, u);
        state.returnCurve.getPointAt(uEased, _vA);
        state.returnCurve.getTangentAt(Math.min(0.995, uEased), _vB);
        mantaA.root.position.copy(_vA);
        orientForwardWithBank(mantaA.root, _vB, 0, Math.min(1, dt * 5));
        aRpm = 12.5;
        aBeamScale = 0.85;
        aScanActive = 0.2;
        aLightInt = 10.0;
      } else {
        const u = Math.min(1, (state.phaseTime - approachDur) / landDur);
        const uEased = smoothstep(0, 1, u);
        mantaA.root.position.lerpVectors(padHoverPos, padPos, uEased);
        orientForwardWithBank(mantaA.root, padForward, 0, Math.min(1, dt * 4.5));
        aRpm = 12.0 * (1 - uEased * 0.85);
        aBeamScale = 0.85 - uEased * 0.47;
        aScanActive = 0.0;
        aLightInt = 10.0 - uEased * 5.5;

        if (u < 0.75 && Math.sin(time * 43.0) > 0.5) {
          _vA.copy(mantaA.root.position);
          _vA.y -= 0.3;
          rovBubbles.spawn(_vA, new THREE.Vector3(Math.cos(time * 9) * 0.4, 0.4, Math.sin(time * 9) * 0.4), 0.065, 1.0);
        }
        if (u >= 1.0) {
          state.mode = 'STANDBY';
          state.phaseTime = 0;
        }
      }
    }

    // --- Update MANTA-B (Always alive ambient perimeter drone, accelerating to close-range scan when ACTIVE) ---
    const bActiveTarget = (state.mode === 'ACTIVE' || state.mode === 'LAUNCHING') ? 1.0 : 0.0;
    state.mantaBScanBlend = THREE.MathUtils.lerp(state.mantaBScanBlend, bActiveTarget, Math.min(1, dt * 1.8));
    const bs = state.mantaBScanBlend;

    const bAngSpeed = THREE.MathUtils.lerp(0.15, 0.30, bs);
    state.mantaBPhase += dt * bAngSpeed;

    const rx = THREE.MathUtils.lerp(13.2, 9.6, bs);
    const rz = THREE.MathUtils.lerp(12.6, 9.2, bs);
    const bx = baseCenter.x + Math.cos(state.mantaBPhase) * rx;
    const bz = baseCenter.z + Math.sin(state.mantaBPhase) * rz;
    const by = THREE.MathUtils.lerp(10.2, 7.2, bs) + Math.sin(state.mantaBPhase * 2.0 + 0.6) * 1.35;
    mantaB.root.position.set(bx, by, bz);

    // When scanning closely, angle camera slightly inward toward the Main Base Observation Dome!
    _vA.set(-Math.sin(state.mantaBPhase) * rx, 0, Math.cos(state.mantaBPhase) * rz).normalize(); // Orbit tangent
    _vB.subVectors(baseCenter, mantaB.root.position).normalize(); // Look inward at dome
    _vC.copy(_vA).lerp(_vB, 0.25 + bs * 0.45).normalize();
    orientForwardWithBank(mantaB.root, _vC, Math.sin(time * 1.1) * 0.05, Math.min(1, dt * 4.0));

    // Spin thrusters & update shaders for both MANTA-A and MANTA-B
    for (const r of mantaA.rotors) r.rotor.rotation.y += dt * aRpm * r.dir;
    const bRpm = THREE.MathUtils.lerp(7.5, 16.5, bs);
    for (const r of mantaB.rotors) r.rotor.rotation.y += dt * bRpm * r.dir;

    for (const bm of mantaA.rovBeamMats) {
      bm.uniforms.uTime.value = time;
      bm.uniforms.uIntensity.value = aBeamScale * searchMult;
    }
    for (const fl of mantaA.rovFlares) fl.material.opacity = Math.min(0.9, 0.68 * aBeamScale * searchMult);
    mantaA.scanMat.uniforms.uTime.value = time;
    mantaA.scanMat.uniforms.uActive.value = aScanActive;
    mantaA.scanSheet.visible = aScanActive > 0.02;
    mantaA.scanSheet.rotation.y = Math.sin(time * 1.5) * 0.25;
    rovInspectLight.intensity = aLightInt * searchMult;

    const bBeamScale = THREE.MathUtils.lerp(0.75, 1.12, bs) * searchMult;
    for (const bm of mantaB.rovBeamMats) {
      bm.uniforms.uTime.value = time;
      bm.uniforms.uIntensity.value = bBeamScale;
    }
    for (const fl of mantaB.rovFlares) fl.material.opacity = Math.min(0.9, 0.65 * bBeamScale);
    const bScanAct = 0.14 + bs * 0.86;
    mantaB.scanMat.uniforms.uTime.value = time;
    mantaB.scanMat.uniforms.uActive.value = bScanAct;
    mantaB.scanSheet.visible = true;
    mantaB.scanSheet.rotation.y = Math.cos(time * 1.8) * 0.35;

    rovBubbles.update(dt, time);
  }

  return {
    group: rovGroup,
    state,
    mantaA,
    mantaB,
    dispatch,
    recall,
    update,
  };
}

// ============================================================================
// 4. RESTRAINED DISTANT DEEP-SEA BIOLUMINESCENT JELLYFISH (6 Ethereal Creatures)
// Positioned strictly in the dark outer water column R in [36, 54], Y in [5, 24]
// ============================================================================
function buildDistantJellyfish(sprites) {
  const jellyGroup = new THREE.Group();
  jellyGroup.name = 'AbyssalBioluminescentJellyfish';

  // Positioned strictly in distant background arcs (R in [54, 74]), keeping SE/SW foreground camera lines 100% clear!
  const specs = [
    { angle: -0.55, radius: 60.0, baseY: 16.5, scale: 0.44, color: 0x45d8ff, speed: 0.82, phase: 0.2 },
    { angle: -1.35, radius: 66.0, baseY: 22.0, scale: 0.38, color: 0x60a5fa, speed: 0.72, phase: 1.4 },
    { angle: -2.25, radius: 58.0, baseY: 14.2, scale: 0.42, color: 0x45d8ff, speed: 0.88, phase: 2.7 },
    { angle: -2.95, radius: 70.0, baseY: 20.2, scale: 0.46, color: 0x58c4ff, speed: 0.68, phase: 3.9 },
    { angle: 3.05,  radius: 62.0, baseY: 25.5, scale: 0.39, color: 0x60a5fa, speed: 0.76, phase: 5.1 },
    { angle: -0.15, radius: 68.0, baseY: 19.0, scale: 0.36, color: 0x45d8ff, speed: 0.84, phase: 0.9 },
  ];

  // Sculpted umbrella bell profile (LatheGeometry)
  const bellPts = [
    new THREE.Vector2(0.0, 0.48),
    new THREE.Vector2(0.18, 0.45),
    new THREE.Vector2(0.42, 0.34),
    new THREE.Vector2(0.62, 0.16),
    new THREE.Vector2(0.68, -0.02),
    new THREE.Vector2(0.62, -0.14),
    new THREE.Vector2(0.55, -0.10),
  ];
  const sharedBellGeo = new THREE.LatheGeometry(bellPts, 22);
  const sharedCoreGeo = new THREE.SphereGeometry(0.24, 14, 10);

  const jellies = specs.map((sp) => {
    const root = new THREE.Group();
    const x0 = Math.cos(sp.angle) * sp.radius;
    const z0 = Math.sin(sp.angle) * sp.radius;
    root.position.set(x0, sp.baseY, z0);
    root.scale.setScalar(sp.scale);
    jellyGroup.add(root);

    // Translucent outer umbrella bell
    const bellMat = new THREE.MeshBasicMaterial({
      color: sp.color,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const bellMesh = new THREE.Mesh(sharedBellGeo, bellMat);
    bellMesh.renderOrder = 5;
    root.add(bellMesh);

    // Subtle inner radial bioluminescent core
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0x8beeff,
      transparent: true,
      opacity: 0.30,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(sharedCoreGeo, coreMat);
    coreMesh.position.y = 0.14;
    coreMesh.scale.set(1.0, 0.72, 1.0);
    root.add(coreMesh);

    // Ultra-subtle ambient bioluminescent halo sprite
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sprites.glowCyan,
      color: sp.color,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    halo.scale.setScalar(2.4);
    halo.position.y = 0.16;
    root.add(halo);

    // 6 delicate undulating trailing tentacles (live ribbon strips!)
    const segs = 12;
    const tentacles = [];
    const tentMat = new THREE.MeshBasicMaterial({
      color: sp.color,
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    for (let t = 0; t < 6; t++) {
      const ang = (t / 6) * Math.PI * 2;
      const rad = 0.28 + (t % 2) * 0.14;
      const len = 2.0 + (t % 3) * 0.45;
      const positions = new Float32Array((segs + 1) * 2 * 3);
      const indices = [];
      for (let s = 0; s < segs; s++) {
        const i0 = s * 2;
        indices.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setIndex(indices);
      const mesh = new THREE.Mesh(geo, tentMat);
      mesh.renderOrder = 5;
      root.add(mesh);
      tentacles.push({
        mesh,
        geo,
        posAttr: geo.attributes.position,
        ang,
        rad,
        len,
        phaseOff: t * 1.05 + sp.phase,
      });
    }

    return { sp, root, bellMesh, bellMat, coreMesh, halo, tentacles, x0, z0 };
  });

  function update(time) {
    for (const j of jellies) {
      const { sp, root, bellMesh, bellMat, coreMesh, halo, tentacles } = j;
      const p = time * sp.speed + sp.phase;
      // Smooth slow bell contraction pulse (asymmetric organic swim stroke)
      const pulse = Math.pow(0.5 + 0.5 * Math.sin(p), 1.6);

      // Slow poetic abyssal drift staying strictly inside outer water column
      root.position.x = j.x0 + Math.sin(time * 0.08 + sp.phase) * 2.2;
      root.position.z = j.z0 + Math.cos(time * 0.07 + sp.phase) * 2.2;
      root.position.y = sp.baseY + Math.sin(time * 0.18 + sp.phase) * 1.6 + pulse * 0.22;
      root.rotation.z = Math.sin(time * 0.25 + sp.phase) * 0.14;
      root.rotation.x = Math.cos(time * 0.22 + sp.phase) * 0.11;

      // Bell expands radially while flattening slightly, then contracts to propel
      const sXZ = 0.88 + pulse * 0.22;
      const sY = 1.14 - pulse * 0.22;
      bellMesh.scale.set(sXZ, sY, sXZ);
      coreMesh.scale.set(0.92 + pulse * 0.16, 0.72, 0.92 + pulse * 0.16);
      bellMat.opacity = 0.12 + pulse * 0.08;
      halo.material.opacity = 0.08 + pulse * 0.06;

      // Update undulating tentacle ribbon vertices
      const segs = 12;
      for (const tn of tentacles) {
        const arr = tn.posAttr.array;
        const bx = Math.cos(tn.ang) * tn.rad * sXZ;
        const bz = Math.sin(tn.ang) * tn.rad * sXZ;
        const tx = -Math.sin(tn.ang);
        const tz = Math.cos(tn.ang);

        for (let s = 0; s <= segs; s++) {
          const frac = s / segs;
          const wave1 = Math.sin(p * 1.35 - frac * 4.4 + tn.phaseOff) * (0.16 * frac + 0.03);
          const wave2 = Math.cos(p * 0.95 - frac * 3.2 + tn.phaseOff) * (0.12 * frac);
          const cx = bx + Math.cos(tn.ang) * wave1 + tx * wave2;
          const cy = -0.06 - frac * tn.len;
          const cz = bz + Math.sin(tn.ang) * wave1 + tz * wave2;
          const halfW = 0.026 * (1 - frac * 0.78);

          const idx = s * 6;
          arr[idx] = cx - tx * halfW;
          arr[idx + 1] = cy;
          arr[idx + 2] = cz - tz * halfW;
          arr[idx + 3] = cx + tx * halfW;
          arr[idx + 4] = cy;
          arr[idx + 5] = cz + tz * halfW;
        }
        tn.posAttr.needsUpdate = true;
      }
    }
  }

  return { group: jellyGroup, update };
}

// ============================================================================
// MASTER MODULE EXPORT
// ============================================================================
export function buildFleetAndActors({ scene, materials, sprites, dockApi, constructionApi }) {
  // Reference constructionApi gently to keep signature clean & forward-compatible
  void constructionApi;

  const group = new THREE.Group();
  group.name = 'FleetAndActors';

  const lights = [];
  const beamMaterials = [];

  // Shared world-space bubble group so wake & rebreather trails linger naturally behind moving actors
  const bubbleGroup = new THREE.Group();
  bubbleGroup.name = 'FleetBubbles';
  group.add(bubbleGroup);

  // 1. Hero Submersible TRITON-09
  const sub = buildTritonSubmarine(materials, sprites, bubbleGroup, lights, beamMaterials);
  group.add(sub.root);

  // 2. Saturation Diver Squad (3 Articulated Hard-Suit Divers)
  const divers = buildDiverSquad(materials, sprites, bubbleGroup, lights, beamMaterials);
  group.add(divers.group);

  // 3. Autonomous Heavy ROVs (MANTA-A & MANTA-B)
  const rovs = buildROVFleet(materials, sprites, bubbleGroup, lights, beamMaterials);
  group.add(rovs.group);

  // 4. Distant Restrained Deep-Sea Bioluminescent Jellyfish (6 creatures)
  const jellyfish = buildDistantJellyfish(sprites);
  group.add(jellyfish.group);

  if (scene) {
    scene.add(group);
  }

  // Ensure initial dock/airlock states align cleanly on boot
  dockApi?.setDockClampsOpen?.(false);
  dockApi?.setAirlockOpen?.(false);
  dockApi?.setDivingBellDepth?.(0);

  // --- Public Fleet Action Controls ---
  function dispatchSubmarine() {
    sub.dispatch(dockApi);
  }
  function recallSubmarine() {
    sub.recall(dockApi);
  }
  function toggleSubmarine() {
    if (sub.state.mode === 'DOCKED' || sub.state.mode === 'DOCKING') {
      dispatchSubmarine();
    } else {
      recallSubmarine();
    }
  }

  function dispatchDivers() {
    divers.dispatch(dockApi);
  }
  function recallDivers() {
    divers.recall(dockApi);
  }
  function toggleDivers() {
    if (divers.state.mode === 'STANDBY' || divers.state.mode === 'RETURNING') {
      dispatchDivers();
    } else {
      recallDivers();
    }
  }

  function dispatchROVs() {
    rovs.dispatch();
  }
  function recallROVs() {
    rovs.recall();
  }
  function toggleROVs() {
    if (rovs.state.mode === 'STANDBY' || rovs.state.mode === 'RETURNING') {
      dispatchROVs();
    } else {
      recallROVs();
    }
  }

  function getSubmarineWorldPose() {
    return {
      position: sub.root.position.clone(),
      forward: sub.getForward(new THREE.Vector3()),
    };
  }

  function getDiverFocusPose() {
    return {
      position: divers.getFocusPos(),
    };
  }

  function getFleetStatus() {
    return {
      subState: sub.state.mode,
      diverState: divers.state.mode,
      rovState: rovs.state.mode,
      subPos: sub.root.position.clone(),
      diverPos: divers.getFocusPos(),
      rovPos: rovs.mantaA.root.position.clone(),
    };
  }

  function update(time, dt, lightingState) {
    // dt-clamped update for smooth real-time AND deterministic fixed-timestep 4K rendering
    const safeDt = dt === undefined || dt === null ? 0.016 : Math.min(Math.max(dt, 0), 0.1);
    sub.update(time, safeDt, lightingState, dockApi);
    divers.update(time, safeDt, lightingState, dockApi);
    rovs.update(time, safeDt, lightingState);
    jellyfish.update(time);
  }

  return {
    group,
    update,
    dispatchSubmarine,
    recallSubmarine,
    toggleSubmarine,
    dispatchDivers,
    recallDivers,
    toggleDivers,
    dispatchROVs,
    recallROVs,
    toggleROVs,
    getFleetStatus,
    getSubmarineWorldPose,
    getDiverFocusPose,
    lights,
    beamMaterials,
  };
}
