import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { PALETTE, PADS, CAMERA_PRESETS, LIGHTING_MODES } from './config.js';
import { createMaterialLibrary } from './textures.js';
import { createPostFX } from './postfx.js';
import { createAbyssalAudio } from './audio.js';
import { createUI } from './ui.js';
import { buildTerrainAndEnv } from './modules/terrainAndEnv.js';
import { buildMainBase } from './modules/mainBase.js';
import { buildConstructionPlatform } from './modules/constructionPlatform.js';
import { buildDockAndInfra } from './modules/dockAndInfra.js';
import { buildFleetAndActors } from './modules/fleetAndActors.js';

/**
 * ABYSSAL STATION IX — Main Engine Orchestrator
 * Unifies the seabed rock plateau, central base, construction platform, drydock,
 * geothermal ridge, submarine/diver/ROV fleet, HDR underwater post-processing,
 * procedural audio, responsive 4K HUD, and deterministic 4K video director API.
 */

const params = new URLSearchParams(window.location.search);
const isRecordMode = params.get('record') === '1';
const isFastQA = params.get('qa') === '1';

const canvas = document.getElementById('viewport');

// ---------------------------------------------------------------------------
// 1. Renderer, Scene & Camera
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: isRecordMode || isFastQA,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isRecordMode ? 1 : 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping; // Handled in HDR postfx composite pass

const scene = new THREE.Scene();
scene.background = new THREE.Color(PALETTE.waterZenith);
scene.fog = new THREE.FogExp2(PALETTE.fogColor, PALETTE.fogDensity);

const camera = new THREE.PerspectiveCamera(
  42,
  window.innerWidth / window.innerHeight,
  0.4,
  420
);
const initCam = CAMERA_PRESETS.overview;
camera.position.set(initCam.pos[0] * 1.18, initCam.pos[1] * 1.15 + 4, initCam.pos[2] * 1.18);

const controls = new OrbitControls(camera, canvas);
controls.target.set(...initCam.target);
controls.enableDamping = true;
controls.dampingFactor = 0.065;
controls.rotateSpeed = 0.72;
controls.panSpeed = 0.75;
controls.zoomSpeed = 0.9;
controls.minDistance = 12;
controls.maxDistance = 118;
controls.maxPolarAngle = Math.PI * 0.56; // Allows inspecting sculpted rock plateau rim & underside slightly
controls.minPolarAngle = 0.14;
controls.update();

// ---------------------------------------------------------------------------
// 2. Global Underwater Bounce & Key Base Lighting (No Natural Sunlight!)
//    Low-level cyan water scatter simulating indirect reflection of the
//    station's own floodlights — preserving rich night-like light hierarchy.
// ---------------------------------------------------------------------------
const hemiScatter = new THREE.HemisphereLight(0x164a66, 0x051018, 0.72);
scene.add(hemiScatter);

// Subtle cool-cyan directional scatter rim simulating overhead/off-axis station backscatter
// Casts crisp soft ground shadows across the entire rock plateau without looking like sunlight
const keyRimLight = new THREE.DirectionalLight(0x98daf5, 1.35);
keyRimLight.position.set(28, 44, 30);
keyRimLight.castShadow = true;
keyRimLight.shadow.mapSize.set(2048, 2048);
keyRimLight.shadow.camera.near = 6;
keyRimLight.shadow.camera.far = 140;
keyRimLight.shadow.camera.left = -46;
keyRimLight.shadow.camera.right = 46;
keyRimLight.shadow.camera.top = 46;
keyRimLight.shadow.camera.bottom = -46;
keyRimLight.shadow.bias = -0.00045;
keyRimLight.shadow.normalBias = 0.035;
scene.add(keyRimLight);

// Subtle back-left deep-teal edge fill to separate rock plateau & silhouettes from the dark abyss
const backRimLight = new THREE.DirectionalLight(0x3286a8, 1.15);
backRimLight.position.set(-38, 22, -34);
scene.add(backRimLight);

// Delicate cool-cyan upward bounce sculpting the stratified cliff walls & machined titanium plinth
const plinthRimLight = new THREE.DirectionalLight(0x20607c, 0.62);
plinthRimLight.position.set(22, -16, 36);
scene.add(plinthRimLight);

// Subtle warm geothermal/interior upward counter-bounce on lower base facades
const warmCounterFill = new THREE.PointLight(0xff8432, 16, 42, 1.7);
warmCounterFill.position.set(-4, 6.2, -3.5);
scene.add(warmCounterFill);

// ---------------------------------------------------------------------------
// 3. Shared Materials, PostFX, Audio & UI Initialization
// ---------------------------------------------------------------------------
const { materials, sprites } = createMaterialLibrary();
const postfx = createPostFX(renderer, scene, camera);
postfx.setBloomStrength(0.36);
postfx.setExposure(1.08);

const audio = createAbyssalAudio();

// State container
const appState = {
  simTime: 0,
  deterministic: isRecordMode,
  lightingIndex: 0,
  autoOrbit: false,
  followSub: false,
  activeCamKey: 'overview',
  constructionActive: false,
  navInput: { up: false, down: false, left: false, right: false },
  loadingDone: false,
  loadingProgress: 0,
  camTween: null, // { startPos, endPos, startTarget, endTarget, t, duration }
  alertPulse: 0,
};

// Reusable vectors for camera controls (zero per-frame GC churn)
const _vOffset = new THREE.Vector3();
const _vSpherical = new THREE.Spherical();
const _vDesiredPos = new THREE.Vector3();
const _vDesiredTarget = new THREE.Vector3();

function startCameraTransition(posArr, targetArr, duration = 1.45, camKey = null) {
  appState.followSub = false;
  appState.camTween = {
    startPos: camera.position.clone(),
    endPos: new THREE.Vector3(...posArr),
    startTarget: controls.target.clone(),
    endTarget: new THREE.Vector3(...targetArr),
    t: 0,
    duration: Math.max(0.05, duration),
  };
  if (camKey) {
    appState.activeCamKey = camKey;
    ui.setActiveCamera(camKey);
  }
}

function easeInOutCubic(x) {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

// Cancel camera tween if user manually interacts with canvas
controls.addEventListener('start', () => {
  appState.camTween = null;
  if (appState.followSub) {
    appState.followSub = false;
    syncUIStatus();
  }
  audio.unlock();
});

// ---------------------------------------------------------------------------
// 4. Build All 5 Procedural 3D World Modules
// ---------------------------------------------------------------------------
const terrainMod = buildTerrainAndEnv({ scene, materials, sprites });
const mainBaseMod = buildMainBase({ scene, materials, sprites });
const constructionMod = buildConstructionPlatform({ scene, materials, sprites });
constructionMod.setConstructionActive(false); // Starts in rich ambient ops; surges when toggled
const dockMod = buildDockAndInfra({ scene, materials, sprites });
const fleetMod = buildFleetAndActors({
  scene,
  materials,
  sprites,
  dockApi: dockMod,
  constructionApi: constructionMod,
});

scene.add(terrainMod.group);
scene.add(mainBaseMod.group);
scene.add(constructionMod.group);
scene.add(dockMod.group);
scene.add(fleetMod.group);

// ---------------------------------------------------------------------------
// 5. Interactive Actions & HUD Wiring
// ---------------------------------------------------------------------------
function syncUIStatus() {
  const f = fleetMod.getFleetStatus();
  const mode = LIGHTING_MODES[appState.lightingIndex];
  ui.updateFleetUI({
    subState: f.subState,
    diverState: f.diverState,
    rovState: f.rovState,
    rigActive: appState.constructionActive,
    lightingLabel: mode.label,
    autoOrbit: appState.autoOrbit,
    followSub: appState.followSub,
    audioOn: !audio.isMuted(),
  });
}

const actions = {
  onCameraPreset(key) {
    audio.unlock();
    audio.playClick();
    const preset = CAMERA_PRESETS[key];
    if (!preset) return;
    startCameraTransition(preset.pos, preset.target, 1.35, key);
    ui.pushLog(preset.code, `切换机位至 · ${preset.label}`, 'cyan');
    syncUIStatus();
  },

  onToggleAutoOrbit() {
    audio.unlock();
    audio.playClick();
    appState.autoOrbit = !appState.autoOrbit;
    if (appState.autoOrbit) {
      appState.followSub = false;
      appState.camTween = null;
      ui.pushLog('CAM-SYS', '开启 360° 自动环绕巡航视角', 'cyan');
    } else {
      ui.pushLog('CAM-SYS', '停止自动环绕，已切换手动操控', 'cyan');
    }
    syncUIStatus();
  },

  onToggleFollowSub() {
    audio.unlock();
    audio.playClick();
    appState.followSub = !appState.followSub;
    appState.camTween = null;
    if (appState.followSub) {
      appState.autoOrbit = false;
      const status = fleetMod.getFleetStatus();
      if (status.subState === 'DOCKED' || status.subState === 'DOCKING') {
        fleetMod.dispatchSubmarine();
        audio.playSubmarineLaunch();
        ui.pushLog('DOCK-C', 'TRITON-09 离港并锁定第三视角跟随', 'orange');
      } else {
        ui.pushLog('CAM-TRK', '已锁定潜艇 TRITON-09 动态跟随视角', 'cyan');
      }
    } else {
      ui.pushLog('CAM-TRK', '解除潜艇跟随视角', 'cyan');
    }
    syncUIStatus();
  },

  onToggleAudio() {
    audio.unlock();
    const nextMuted = !audio.isMuted();
    audio.setMuted(nextMuted);
    if (!nextMuted) audio.playClick();
    ui.pushLog('AUDIO', nextMuted ? '已静音深海声学环境' : '已开启深海水听器与设备音效', 'cyan');
    syncUIStatus();
  },

  onDispatchSub() {
    audio.unlock();
    audio.playSubmarineLaunch();
    const before = fleetMod.getFleetStatus().subState;
    fleetMod.toggleSubmarine();
    if (before === 'DOCKED' || before === 'DOCKING') {
      ui.pushLog('DOCK-C', '液压锁扣解锁 · 派出 TRITON-09 深潜器巡航', 'orange');
    } else {
      appState.followSub = false;
      ui.pushLog('DOCK-C', '已发送返航指令 · TRITON-09 正在归坞对接', 'cyan');
    }
    syncUIStatus();
  },

  onDispatchDivers() {
    audio.unlock();
    audio.playDiverDeploy();
    const before = fleetMod.getFleetStatus().diverState;
    fleetMod.toggleDivers();
    if (before === 'STANDBY' || before === 'RETURNING') {
      ui.pushLog('BAY-E', '减压气闸开启 · 派出 3 名饱和潜水员出舱作业', 'orange');
    } else {
      ui.pushLog('BAY-E', '潜水员编队收到召回信号 · 正在返回饱和气闸', 'cyan');
    }
    syncUIStatus();
  },

  onDispatchROVs() {
    audio.unlock();
    audio.playClick();
    const before = fleetMod.getFleetStatus().rovState;
    fleetMod.toggleROVs();
    if (before === 'STANDBY' || before === 'RETURNING') {
      ui.pushLog('ROV-OPS', 'MANTA-A/B 自主巡检无人机升空 · 开启激光测绘', 'green');
    } else {
      ui.pushLog('ROV-OPS', '自主 ROV 编队正在返回南侧停机坪充电', 'cyan');
    }
    syncUIStatus();
  },

  onToggleConstruction() {
    audio.unlock();
    audio.playHydraulicActivate();
    appState.constructionActive = !appState.constructionActive;
    constructionMod.setConstructionActive(appState.constructionActive);
    if (appState.constructionActive) {
      constructionMod.triggerWeldingBurst();
      ui.pushLog('RIG-B', '重型施工启动 · 龙门吊吊装 + 钻机加速 + 双臂等离子焊接', 'orange');
    } else {
      ui.pushLog('RIG-B', '海底施工平台切回低功率常规维持状态', 'cyan');
    }
    syncUIStatus();
  },

  onSonarPulse() {
    audio.unlock();
    audio.playSonarPing();
    terrainMod.triggerSonarPulse();
    ui.pushLog('SONAR', '发射 360° 全向主动声呐扫描脉冲 (-3,840m)', 'cyan');
  },

  onCycleLighting() {
    audio.unlock();
    audio.playLightingSwitch();
    appState.lightingIndex = (appState.lightingIndex + 1) % LIGHTING_MODES.length;
    const mode = LIGHTING_MODES[appState.lightingIndex];
    ui.pushLog('LIGHT', `照明阵列切换：${mode.label}`, mode.alertFlash ? 'orange' : 'cyan');
    syncUIStatus();
  },

  onNavInput(dir, active) {
    audio.unlock();
    if (active) {
      appState.camTween = null;
      appState.followSub = false;
      appState.autoOrbit = false;
    }
    if (dir in appState.navInput) {
      appState.navInput[dir] = !!active;
    }
  },

  onZoom(delta) {
    audio.unlock();
    appState.camTween = null;
    applyZoomDelta(delta > 0 ? -4.2 : 4.2);
  },

  onResetView() {
    audio.unlock();
    audio.playClick();
    appState.autoOrbit = false;
    appState.followSub = false;
    const ov = CAMERA_PRESETS.overview;
    startCameraTransition(ov.pos, ov.target, 1.15, 'overview');
    ui.pushLog('CAM-01', '视角已重置为深海基地全景总览', 'cyan');
    syncUIStatus();
  },
};

const ui = createUI(actions);
ui.setActiveCamera('overview');
ui.pushLog('SYS-OK', '深渊九号全部压力舱与探照灯阵列在线 · 深度 -3,840m', 'green');
syncUIStatus();

// Keyboard shortcuts (Arrow keys / WASD + 1-6 + Space)
const keyMap = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};
window.addEventListener('keydown', (e) => {
  if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
  const dir = keyMap[e.code];
  if (dir) {
    appState.navInput[dir] = true;
    appState.camTween = null;
    appState.followSub = false;
    appState.autoOrbit = false;
    ui.setNavButtonPressed(dir, true);
  } else if (e.code === 'Equal' || e.code === 'NumpadAdd') {
    actions.onZoom(+1);
  } else if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
    actions.onZoom(-1);
  } else if (e.code === 'KeyR') {
    actions.onResetView();
  }
});
window.addEventListener('keyup', (e) => {
  const dir = keyMap[e.code];
  if (dir) {
    appState.navInput[dir] = false;
    ui.setNavButtonPressed(dir, false);
  }
});

// ---------------------------------------------------------------------------
// 6. Smooth Camera Manipulation Helpers (D-Pad, Zoom & Simulated Mouse Drag)
// ---------------------------------------------------------------------------
function applyOrbitDelta(dTheta, dPhi) {
  _vOffset.copy(camera.position).sub(controls.target);
  _vSpherical.setFromVector3(_vOffset);
  _vSpherical.theta += dTheta;
  _vSpherical.phi = THREE.MathUtils.clamp(
    _vSpherical.phi + dPhi,
    controls.minPolarAngle,
    controls.maxPolarAngle
  );
  _vOffset.setFromSpherical(_vSpherical);
  camera.position.copy(controls.target).add(_vOffset);
  camera.lookAt(controls.target);
}

function applyZoomDelta(dRadius) {
  _vOffset.copy(camera.position).sub(controls.target);
  _vSpherical.setFromVector3(_vOffset);
  _vSpherical.radius = THREE.MathUtils.clamp(
    _vSpherical.radius + dRadius,
    controls.minDistance,
    controls.maxDistance
  );
  _vOffset.setFromSpherical(_vSpherical);
  camera.position.copy(controls.target).add(_vOffset);
  camera.lookAt(controls.target);
}

// ---------------------------------------------------------------------------
// 7. Entry Loading Sequence (Smooth Descent & Opening Camera Reveal)
// ---------------------------------------------------------------------------
let loadingTimer = 0;
const LOADING_DURATION = isFastQA ? 0.01 : 3.2;

function updateLoadingSequence(dt) {
  if (appState.loadingDone) return;
  if (isFastQA) {
    appState.loadingProgress = 1;
    appState.loadingDone = true;
    ui.setLoadingProgress(1, 4);
    ui.hideLoading(true);
    camera.position.set(...CAMERA_PRESETS.overview.pos);
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.update();
    return;
  }

  loadingTimer += dt;
  const p = Math.min(1, loadingTimer / LOADING_DURATION);
  // Eased telemetry feel
  const eased = p < 0.85 ? (p / 0.85) * 0.92 : 0.92 + ((p - 0.85) / 0.15) * 0.08;
  appState.loadingProgress = eased;
  const stepIdx = Math.min(4, Math.floor(eased * 5));
  ui.setLoadingProgress(eased, stepIdx);

  if (p >= 1) {
    appState.loadingDone = true;
    ui.hideLoading(false);
    // Dramatic opening swoop down into the hero 3/4 establishing view
    startCameraTransition(CAMERA_PRESETS.overview.pos, CAMERA_PRESETS.overview.target, 2.2, 'overview');
  }
}

// ---------------------------------------------------------------------------
// 8. Core Frame Step Function (Used Both Live & Deterministically in 4K Video)
// ---------------------------------------------------------------------------
let uiSyncAccumulator = 0;

function stepSimulation(dt) {
  const clampedDt = Math.min(dt, 0.1);
  appState.simTime += clampedDt;
  const t = appState.simTime;

  // Loading sequence (when not manually driven by director)
  if (!appState.deterministic && !appState.loadingDone) {
    updateLoadingSequence(clampedDt);
  }

  // Lighting mode state
  const mode = LIGHTING_MODES[appState.lightingIndex];
  const alertWave = mode.alertFlash ? 0.5 + 0.5 * Math.sin(t * 5.2) : 0;
  const lightingState = {
    searchlightMult: mode.searchlightMult,
    interiorMult: mode.interiorMult,
    ambientMult: mode.ambientMult,
    alertFlash: mode.alertFlash,
    alertWave,
  };

  // Smooth global underwater fog & bounce adjustments
  scene.fog.density = THREE.MathUtils.lerp(scene.fog.density, mode.fogDensity, Math.min(1, clampedDt * 3.5));
  hemiScatter.intensity = 0.78 * mode.ambientMult;
  keyRimLight.intensity = 1.42 * mode.ambientMult;
  backRimLight.intensity = 1.15 * mode.ambientMult;
  plinthRimLight.intensity = 0.62 * mode.ambientMult;
  warmCounterFill.intensity = (16 + alertWave * 14) * mode.interiorMult;

  // Update all 5 procedural 3D modules (each manages its own beams, lights & particles)
  terrainMod.update(t, clampedDt, lightingState);
  mainBaseMod.update(t, clampedDt, lightingState);
  constructionMod.update(t, clampedDt, lightingState);
  dockMod.update(t, clampedDt, lightingState);
  fleetMod.update(t, clampedDt, lightingState);

  // Camera navigation: D-Pad buttons / Arrow keys
  const orbitRate = 0.92 * clampedDt;
  const tiltRate = 0.68 * clampedDt;
  if (appState.navInput.left) applyOrbitDelta(-orbitRate, 0);
  if (appState.navInput.right) applyOrbitDelta(orbitRate, 0);
  if (appState.navInput.up) applyOrbitDelta(0, -tiltRate);
  if (appState.navInput.down) applyOrbitDelta(0, tiltRate);

  // Smooth camera preset tween
  if (appState.camTween) {
    const tw = appState.camTween;
    tw.t += clampedDt / tw.duration;
    const e = easeInOutCubic(Math.min(1, tw.t));
    camera.position.lerpVectors(tw.startPos, tw.endPos, e);
    controls.target.lerpVectors(tw.startTarget, tw.endTarget, e);
    if (tw.t >= 1) {
      appState.camTween = null;
    }
  } else if (appState.followSub) {
    // Cinematic third-person chase camera behind TRITON-09
    const subPose = fleetMod.getSubmarineWorldPose();
    if (subPose) {
      _vDesiredTarget.copy(subPose.position).add(new THREE.Vector3(0, 0.8, 0));
      _vDesiredPos
        .copy(subPose.position)
        .addScaledVector(subPose.forward, -15.5)
        .add(new THREE.Vector3(0, 6.2, 0));
      const lerpFactor = Math.min(1, clampedDt * 3.2);
      camera.position.lerp(_vDesiredPos, lerpFactor);
      controls.target.lerp(_vDesiredTarget, lerpFactor);
    }
  } else if (appState.autoOrbit && appState.loadingDone) {
    applyOrbitDelta(0.16 * clampedDt, 0);
  }

  if (!appState.deterministic) {
    controls.update();
  } else {
    camera.lookAt(controls.target);
  }

  // Periodic UI fleet badge synchronization
  uiSyncAccumulator += clampedDt;
  if (uiSyncAccumulator >= 0.25) {
    uiSyncAccumulator = 0;
    syncUIStatus();
  }

  // Render HDR scene + underwater bloom + ACES Filmic grade
  postfx.render();
}

// ---------------------------------------------------------------------------
// 9. Resize Handling & Live Animation Loop
// ---------------------------------------------------------------------------
function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isRecordMode ? 1 : 2));
  renderer.setSize(w, h, false);
  postfx.setSize(w, h);
}
window.addEventListener('resize', onResize);

let lastNow = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  if (appState.deterministic) return;
  const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;
  stepSimulation(dt);
}

// Initial render
if (isFastQA) {
  updateLoadingSequence(1);
  stepSimulation(0.016);
} else if (isRecordMode) {
  // Deterministic 4K recording starts cleanly at loading 0%
  ui.setLoadingProgress(0, 0);
  stepSimulation(0.016);
} else {
  ui.setLoadingProgress(0, 0);
}
requestAnimationFrame(animate);

// ---------------------------------------------------------------------------
// 10. Exposed 4K Director & Automated Visual QA Interface
// ---------------------------------------------------------------------------
window.__ABYSSAL_DIRECTOR__ = {
  setDeterministicMode(enabled) {
    appState.deterministic = !!enabled;
  },
  stepFrame(dt = 1 / 30) {
    stepSimulation(dt);
  },
  setLoadingState(progress01, activeStepIndex, hidden = false, immediate = false) {
    ui.setLoadingProgress(progress01, activeStepIndex);
    if (hidden) {
      appState.loadingDone = true;
      ui.hideLoading(immediate);
    }
  },
  setCameraPose(pos, target) {
    appState.camTween = null;
    appState.followSub = false;
    appState.autoOrbit = false;
    camera.position.set(pos[0], pos[1], pos[2]);
    controls.target.set(target[0], target[1], target[2]);
    camera.lookAt(controls.target);
    controls.update();
  },
  flyToPreset(key, duration = 1.4) {
    const preset = CAMERA_PRESETS[key];
    if (preset) {
      startCameraTransition(preset.pos, preset.target, duration, key);
    }
  },
  orbitDelta(dTheta, dPhi) {
    appState.camTween = null;
    applyOrbitDelta(dTheta, dPhi);
  },
  zoomDelta(dRadius) {
    appState.camTween = null;
    applyZoomDelta(dRadius);
  },
  pressNavButton(dir, pressed) {
    ui.setNavButtonPressed(dir, pressed);
    if (dir in appState.navInput) {
      appState.navInput[dir] = !!pressed;
    }
  },
  setFollowSub(on) {
    appState.followSub = !!on;
    appState.camTween = null;
    appState.autoOrbit = false;
    syncUIStatus();
  },
  setAutoOrbit(on) {
    appState.autoOrbit = !!on;
    appState.followSub = false;
    syncUIStatus();
  },
  triggerButton(selector) {
    const el = document.querySelector(selector);
    if (el) el.click();
  },
  setHudVisible(visible) {
    const hud = document.getElementById('hud');
    if (hud) {
      hud.style.transition = 'none';
      hud.style.opacity = visible ? '1' : '0';
      hud.style.visibility = visible ? 'visible' : 'hidden';
      hud.style.pointerEvents = visible ? '' : 'none';
    }
  },
  cursor: ui.cursor,
  actions,
  fleet: fleetMod,
  construction: constructionMod,
  dock: dockMod,
  terrain: terrainMod,
  postfx,
  getDiagnostics() {
    return {
      simTime: appState.simTime,
      cameraPos: camera.position.toArray(),
      target: controls.target.toArray(),
      fleet: fleetMod.getFleetStatus(),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      lightingMode: LIGHTING_MODES[appState.lightingIndex].id,
      constructionActive: appState.constructionActive,
    };
  },
};
