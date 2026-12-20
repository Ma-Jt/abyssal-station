import { CAMERA_PRESETS } from './config.js';

/**
 * ABYSSAL STATION IX — Interactive HUD, Entry Loading Sequence & Simulated Cursor Director
 */

const SUB_STATE_MAP = {
  docked: { label: '船坞待命', active: false, badgeState: 'idle' },
  idle: { label: '船坞待命', active: false, badgeState: 'idle' },
  standby: { label: '船坞待命', active: false, badgeState: 'idle' },
  deploying: { label: '正在出坞', active: true, badgeState: 'active' },
  launching: { label: '正在出坞', active: true, badgeState: 'active' },
  patrol: { label: '深海巡航', active: true, badgeState: 'active' },
  patrolling: { label: '深海巡航', active: true, badgeState: 'active' },
  cruising: { label: '深海巡航', active: true, badgeState: 'active' },
  deployed: { label: '深海巡航', active: true, badgeState: 'active' },
  active: { label: '深海巡航', active: true, badgeState: 'active' },
  returning: { label: '正在返航', active: true, badgeState: 'returning' },
  docking: { label: '对接进坞', active: true, badgeState: 'returning' },
};

const DIVER_STATE_MAP = {
  idle: { label: '气闸待命', active: false, badgeState: 'idle' },
  standby: { label: '气闸待命', active: false, badgeState: 'idle' },
  airlock: { label: '气闸待命', active: false, badgeState: 'idle' },
  docked: { label: '气闸待命', active: false, badgeState: 'idle' },
  deploying: { label: '出舱下潜', active: true, badgeState: 'cyan' },
  exiting: { label: '出舱下潜', active: true, badgeState: 'cyan' },
  working: { label: '海底管汇作业', active: true, badgeState: 'cyan' },
  welding: { label: '水下焊接作业', active: true, badgeState: 'active' },
  deployed: { label: '海底管汇作业', active: true, badgeState: 'cyan' },
  active: { label: '海底管汇作业', active: true, badgeState: 'cyan' },
  returning: { label: '返回气闸', active: true, badgeState: 'returning' },
};

const ROV_STATE_MAP = {
  idle: { label: '巡检待机', active: false, badgeState: 'idle' },
  standby: { label: '巡检待机', active: false, badgeState: 'idle' },
  docked: { label: '巡检待机', active: false, badgeState: 'idle' },
  deploying: { label: '正在布放', active: true, badgeState: 'cyan' },
  launching: { label: '正在布放', active: true, badgeState: 'cyan' },
  inspecting: { label: '编队巡检', active: true, badgeState: 'cyan' },
  patrolling: { label: '编队巡检', active: true, badgeState: 'cyan' },
  deployed: { label: '编队巡检', active: true, badgeState: 'cyan' },
  active: { label: '编队巡检', active: true, badgeState: 'cyan' },
  returning: { label: '返航回收', active: true, badgeState: 'returning' },
};

function resolveUnitState(raw, table, defaultIdleLabel, defaultActiveLabel, activeTone = 'cyan') {
  if (typeof raw === 'boolean') {
    return raw
      ? { label: defaultActiveLabel, active: true, badgeState: activeTone }
      : { label: defaultIdleLabel, active: false, badgeState: 'idle' };
  }
  if (raw && typeof raw === 'object') {
    const active = Boolean(raw.active);
    return {
      label: raw.label || (active ? defaultActiveLabel : defaultIdleLabel),
      active,
      badgeState: raw.badgeState || (active ? activeTone : 'idle'),
    };
  }
  if (typeof raw === 'string') {
    const key = raw.trim().toLowerCase();
    if (table[key]) return table[key];
    const isIdleText = /待命|待机|停靠|休眠|docked|idle|standby/i.test(raw);
    const isReturnText = /返航|返回|回收|对接|return/i.test(raw);
    return {
      label: raw.trim(),
      active: !isIdleText,
      badgeState: isIdleText ? 'idle' : (isReturnText ? 'returning' : activeTone),
    };
  }
  return { label: defaultIdleLabel, active: false, badgeState: 'idle' };
}

function setBadge(el, prefix, label, badgeState) {
  if (!el) return;
  el.dataset.state = badgeState;
  const textNode = el.querySelector('.badge-text');
  if (textNode) {
    textNode.textContent = `${prefix}: ${label}`;
  } else {
    el.textContent = `${prefix}: ${label}`;
  }
}

function setButtonLabel(btn, label) {
  if (!btn) return;
  const labelNode = btn.querySelector('.cmd-label');
  if (labelNode) {
    labelNode.textContent = label;
  } else {
    btn.textContent = label;
  }
}

function formatMissionClock(elapsedSec) {
  const total = Math.max(0, Math.floor(elapsedSec));
  const mins = String(Math.floor(total / 60)).padStart(2, '0');
  const secs = String(total % 60).padStart(2, '0');
  return `T+${mins}:${secs}`;
}

export function createUI(callbacks = {}) {
  const startTime = performance.now();

  // --- Loading Overlay Elements ---
  const loadingScreenEl = document.getElementById('loading-screen');
  const loadDepthEl = document.getElementById('load-depth');
  const loadPressureEl = document.getElementById('load-pressure');
  const loadBarFillEl = document.getElementById('load-bar-fill');
  const loadPctEl = document.getElementById('load-pct');
  const loadStepEls = [0, 1, 2, 3, 4].map((idx) => document.getElementById(`load-step-${idx}`));

  // --- Main HUD Elements ---
  const hudEl = document.getElementById('hud');
  const hudLightModeEl = document.getElementById('hud-light-mode');
  const statusSubEl = document.getElementById('status-sub');
  const statusDiverEl = document.getElementById('status-diver');
  const statusRovEl = document.getElementById('status-rov');
  const statusRigEl = document.getElementById('status-rig');

  const cameraPresetsEl = document.getElementById('camera-presets');
  const btnAutoOrbit = document.getElementById('btn-auto-orbit');
  const btnFollowSub = document.getElementById('btn-follow-sub');
  const btnAudio = document.getElementById('btn-audio');
  const btnToggleHud = document.getElementById('btn-toggle-hud');

  const missionLogEl = document.getElementById('mission-log');

  const btnSub = document.getElementById('btn-sub');
  const btnDivers = document.getElementById('btn-divers');
  const btnRov = document.getElementById('btn-rov');
  const btnConstruction = document.getElementById('btn-construction');
  const btnSonar = document.getElementById('btn-sonar');
  const btnLighting = document.getElementById('btn-lighting');

  // --- Directional & Zoom Keypad Elements ---
  const navUpBtn = document.getElementById('nav-up');
  const navDownBtn = document.getElementById('nav-down');
  const navLeftBtn = document.getElementById('nav-left');
  const navRightBtn = document.getElementById('nav-right');
  const navResetBtn = document.getElementById('nav-reset');
  const navZoomInBtn = document.getElementById('nav-zoom-in');
  const navZoomOutBtn = document.getElementById('nav-zoom-out');

  const navButtonLookup = {
    'nav-up': navUpBtn,
    up: navUpBtn,
    'nav-down': navDownBtn,
    down: navDownBtn,
    'nav-left': navLeftBtn,
    left: navLeftBtn,
    'nav-right': navRightBtn,
    right: navRightBtn,
    'nav-reset': navResetBtn,
    reset: navResetBtn,
    'nav-zoom-in': navZoomInBtn,
    'zoom-in': navZoomInBtn,
    zoomin: navZoomInBtn,
    'nav-zoom-out': navZoomOutBtn,
    'zoom-out': navZoomOutBtn,
    zoomout: navZoomOutBtn,
  };

  // --- Simulated Cursor Elements ---
  const cursorLayerEl = document.getElementById('sim-cursor-layer');
  const cursorEl = document.getElementById('sim-cursor');
  const dragRingEl = document.getElementById('sim-drag-ring');

  // =========================================================================
  // 1. Dynamically Populate Camera Presets from config.js
  // =========================================================================
  const camButtons = new Map();
  if (cameraPresetsEl) {
    cameraPresetsEl.textContent = '';
    for (const [key, preset] of Object.entries(CAMERA_PRESETS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cam-btn';
      btn.dataset.cam = key;
      btn.setAttribute('aria-pressed', 'false');
      btn.title = `${preset.code} · ${preset.label}`;

      const codeSpan = document.createElement('span');
      codeSpan.className = 'cam-code';
      codeSpan.textContent = preset.code;

      const labelSpan = document.createElement('span');
      labelSpan.className = 'cam-label';
      labelSpan.textContent = preset.label;

      btn.append(codeSpan, labelSpan);
      btn.addEventListener('click', () => {
        setActiveCamera(key);
        callbacks.onCameraPreset?.(key);
      });

      cameraPresetsEl.appendChild(btn);
      camButtons.set(key, btn);
    }
  }

  function setActiveCamera(key) {
    for (const [camKey, btn] of camButtons.entries()) {
      const active = camKey === key;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  // Highlight initial overview camera
  if (camButtons.has('overview')) {
    setActiveCamera('overview');
  } else {
    const firstKey = camButtons.keys().next().value;
    if (firstKey) setActiveCamera(firstKey);
  }

  // =========================================================================
  // 2. Wire Utility & Mission Dock Controls
  // =========================================================================
  btnAutoOrbit?.addEventListener('click', () => callbacks.onToggleAutoOrbit?.());
  btnFollowSub?.addEventListener('click', () => callbacks.onToggleFollowSub?.());
  btnAudio?.addEventListener('click', () => callbacks.onToggleAudio?.());

  let minimalMode = false;
  btnToggleHud?.addEventListener('click', () => {
    minimalMode = !minimalMode;
    hudEl?.classList.toggle('is-minimal', minimalMode);
    btnToggleHud.classList.toggle('is-active', minimalMode);
    btnToggleHud.setAttribute('aria-pressed', minimalMode ? 'true' : 'false');
    const lbl = btnToggleHud.querySelector('.util-label');
    if (lbl) lbl.textContent = minimalMode ? '显示界面' : '精简视角';
  });

  btnSub?.addEventListener('click', () => callbacks.onDispatchSub?.());
  btnDivers?.addEventListener('click', () => callbacks.onDispatchDivers?.());
  btnRov?.addEventListener('click', () => callbacks.onDispatchROVs?.());
  btnConstruction?.addEventListener('click', () => callbacks.onToggleConstruction?.());
  btnLighting?.addEventListener('click', () => callbacks.onCycleLighting?.());

  let sonarPulseTimer = null;
  btnSonar?.addEventListener('click', () => {
    btnSonar.classList.add('is-pulsing');
    if (sonarPulseTimer) clearTimeout(sonarPulseTimer);
    sonarPulseTimer = setTimeout(() => {
      btnSonar.classList.remove('is-pulsing');
      sonarPulseTimer = null;
    }, 850);
    callbacks.onSonarPulse?.();
  });

  // =========================================================================
  // 3. Wire On-Screen Directional Orbit & Zoom Keypad (Continuous Hold + Tap)
  // =========================================================================
  const activeNavDirs = new Set();
  const dirButtons = [
    ['up', navUpBtn],
    ['down', navDownBtn],
    ['left', navLeftBtn],
    ['right', navRightBtn],
  ];

  function startNavDir(dir, btn) {
    btn?.classList.add('is-pressed');
    if (!activeNavDirs.has(dir)) {
      activeNavDirs.add(dir);
      callbacks.onNavInput?.(dir, true);
    }
  }

  function stopNavDir(dir, btn) {
    btn?.classList.remove('is-pressed');
    if (activeNavDirs.has(dir)) {
      activeNavDirs.delete(dir);
      callbacks.onNavInput?.(dir, false);
    }
  }

  for (const [dir, btn] of dirButtons) {
    if (!btn) continue;
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      startNavDir(dir, btn);
    });
    btn.addEventListener('pointerup', () => stopNavDir(dir, btn));
    btn.addEventListener('pointercancel', () => stopNavDir(dir, btn));
    btn.addEventListener('pointerleave', () => stopNavDir(dir, btn));
  }

  // Center Reset Button
  if (navResetBtn) {
    navResetBtn.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      navResetBtn.classList.add('is-pressed');
    });
    const clearResetPress = () => navResetBtn.classList.remove('is-pressed');
    navResetBtn.addEventListener('pointerup', clearResetPress);
    navResetBtn.addEventListener('pointercancel', clearResetPress);
    navResetBtn.addEventListener('pointerleave', clearResetPress);
    navResetBtn.addEventListener('click', () => {
      callbacks.onResetView?.();
    });
  }

  // Zoom In (+1) & Zoom Out (-1) with tap + continuous hold repeat
  const zoomControllers = [];
  function wireZoomButton(btn, delta) {
    if (!btn) return;
    let holdDelayTimer = null;
    let holdRepeatTimer = null;
    let lastPointerDownTs = 0;

    const stopZoomHold = () => {
      btn.classList.remove('is-pressed');
      if (holdDelayTimer) {
        clearTimeout(holdDelayTimer);
        holdDelayTimer = null;
      }
      if (holdRepeatTimer) {
        clearInterval(holdRepeatTimer);
        holdRepeatTimer = null;
      }
    };

    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      stopZoomHold();
      lastPointerDownTs = performance.now();
      btn.classList.add('is-pressed');
      callbacks.onZoom?.(delta);
      holdDelayTimer = setTimeout(() => {
        holdRepeatTimer = setInterval(() => {
          callbacks.onZoom?.(delta);
        }, 105);
      }, 240);
    });

    btn.addEventListener('pointerup', stopZoomHold);
    btn.addEventListener('pointercancel', stopZoomHold);
    btn.addEventListener('pointerleave', stopZoomHold);

    // Handle keyboard activation or programmatic .click() without double-firing on pointer clicks
    btn.addEventListener('click', () => {
      if (performance.now() - lastPointerDownTs > 320) {
        callbacks.onZoom?.(delta);
      }
    });

    zoomControllers.push(stopZoomHold);
  }

  wireZoomButton(navZoomInBtn, 1);
  wireZoomButton(navZoomOutBtn, -1);

  const releaseAllNavInputs = () => {
    for (const [dir, btn] of dirButtons) {
      if (activeNavDirs.has(dir)) {
        stopNavDir(dir, btn);
      }
    }
    for (const stopZoom of zoomControllers) {
      stopZoom();
    }
    navResetBtn?.classList.remove('is-pressed');
  };

  window.addEventListener('pointerup', releaseAllNavInputs);
  window.addEventListener('blur', releaseAllNavInputs);

  function setNavButtonPressed(id, pressed) {
    if (!id) return;
    const normalized = String(id).replace(/^#/, '').trim().toLowerCase();
    const btn = navButtonLookup[normalized] || document.getElementById(normalized);
    if (btn) {
      btn.classList.toggle('is-pressed', Boolean(pressed));
    }
  }

  // =========================================================================
  // 4. Entry Loading Progress & Reveal Controls
  // =========================================================================
  function setLoadingProgress(progress01, activeStepIndex) {
    const p = Math.max(0, Math.min(1, Number(progress01) || 0));

    // Depth: -0,000 m -> -3,840 m (stable tabular width)
    if (loadDepthEl) {
      const depthMeters = Math.round(p * 3840);
      const padded = String(depthMeters).padStart(4, '0');
      loadDepthEl.textContent = `-${padded[0]},${padded.slice(1)} m`;
    }

    // Pressure: 1.0 BAR -> 384.2 BAR
    if (loadPressureEl) {
      const pressureBar = 1.0 + p * 383.2;
      loadPressureEl.textContent = `${pressureBar.toFixed(1)} BAR`;
    }

    if (loadBarFillEl) {
      loadBarFillEl.style.width = `${(p * 100).toFixed(1)}%`;
    }
    if (loadPctEl) {
      loadPctEl.textContent = `${Math.round(p * 100)}%`;
    }

    const inferredIdx = p >= 1 ? loadStepEls.length : Math.min(loadStepEls.length - 1, Math.floor(p * loadStepEls.length));
    const currentIdx = typeof activeStepIndex === 'number' ? activeStepIndex : inferredIdx;

    loadStepEls.forEach((stepEl, i) => {
      if (!stepEl) return;
      const stateNode = stepEl.querySelector('.step-state');
      const isDone = p >= 1 || i < currentIdx;
      const isActive = !isDone && i === currentIdx;

      stepEl.classList.toggle('is-done', isDone);
      stepEl.classList.toggle('is-active', isActive);

      if (stateNode) {
        stateNode.textContent = isDone ? '就绪' : (isActive ? '同步中' : '待命');
      }
    });
  }

  function hideLoading(immediate = false) {
    if (immediate) {
      loadingScreenEl?.classList.add('is-instant');
      hudEl?.classList.add('is-instant');
    } else {
      loadingScreenEl?.classList.remove('is-instant');
      hudEl?.classList.remove('is-instant');
    }

    if (loadingScreenEl) {
      loadingScreenEl.classList.add('is-hidden');
      loadingScreenEl.setAttribute('aria-hidden', 'true');
    }
    if (hudEl) {
      hudEl.classList.remove('is-hidden');
    }

    if (immediate) {
      if (loadingScreenEl) void loadingScreenEl.offsetWidth;
      requestAnimationFrame(() => {
        loadingScreenEl?.classList.remove('is-instant');
        hudEl?.classList.remove('is-instant');
      });
    }
  }

  // =========================================================================
  // 5. Fleet Telemetry & Control State Synchronization
  // =========================================================================
  function updateFleetUI(state = {}) {
    if (!state || typeof state !== 'object') return;

    if (state.subState !== undefined) {
      const sub = resolveUnitState(state.subState, SUB_STATE_MAP, '船坞待命', '深海巡航', 'active');
      setBadge(statusSubEl, '潜艇', sub.label, sub.badgeState);
      if (btnSub) {
        btnSub.classList.toggle('is-active', sub.active);
        btnSub.setAttribute('aria-pressed', sub.active ? 'true' : 'false');
        setButtonLabel(btnSub, sub.active ? '召回潜艇' : '派出潜艇');
      }
    }

    if (state.diverState !== undefined) {
      const diver = resolveUnitState(state.diverState, DIVER_STATE_MAP, '气闸待命', '海底管汇作业', 'cyan');
      setBadge(statusDiverEl, '潜水员', diver.label, diver.badgeState);
      if (btnDivers) {
        btnDivers.classList.toggle('is-active', diver.active);
        btnDivers.setAttribute('aria-pressed', diver.active ? 'true' : 'false');
        setButtonLabel(btnDivers, diver.active ? '召回潜水员' : '派出潜水员');
      }
    }

    if (state.rovState !== undefined) {
      const rov = resolveUnitState(state.rovState, ROV_STATE_MAP, '巡检待机', '编队巡检', 'cyan');
      setBadge(statusRovEl, 'ROV', rov.label, rov.badgeState);
      if (btnRov) {
        btnRov.classList.toggle('is-active', rov.active);
        btnRov.setAttribute('aria-pressed', rov.active ? 'true' : 'false');
        setButtonLabel(btnRov, rov.active ? '召回ROV' : '派出ROV巡检');
      }
    }

    if (state.rigActive !== undefined) {
      const rigIsActive = typeof state.rigActive === 'string'
        ? !/常规|待机|停止|idle|normal/i.test(state.rigActive)
        : Boolean(state.rigActive);
      const rigLabel = typeof state.rigActive === 'string'
        ? state.rigActive
        : (rigIsActive ? '重载钻掘' : '常规运转');
      setBadge(statusRigEl, '施工', rigLabel, rigIsActive ? 'active' : 'idle');
      if (btnConstruction) {
        btnConstruction.classList.toggle('is-active', rigIsActive);
        btnConstruction.setAttribute('aria-pressed', rigIsActive ? 'true' : 'false');
      }
    }

    if (state.lightingLabel !== undefined) {
      const label = String(state.lightingLabel);
      const isAlert = /警戒|警报|alert/i.test(label);
      if (hudLightModeEl) {
        hudLightModeEl.textContent = label;
        hudLightModeEl.classList.toggle('is-alert', isAlert);
      }
      btnLighting?.classList.toggle('is-alert', isAlert);
    }

    if (state.autoOrbit !== undefined && btnAutoOrbit) {
      const on = Boolean(state.autoOrbit);
      btnAutoOrbit.classList.toggle('is-active', on);
      btnAutoOrbit.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    if (state.followSub !== undefined && btnFollowSub) {
      const on = Boolean(state.followSub);
      btnFollowSub.classList.toggle('is-active', on);
      btnFollowSub.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    if (state.audioOn !== undefined && btnAudio) {
      const on = Boolean(state.audioOn);
      btnAudio.classList.toggle('is-active', on);
      btnAudio.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  // =========================================================================
  // 6. Tactical Event Log (Compact 3-Line Feed)
  // =========================================================================
  const MAX_LOG_ITEMS = 3;

  function pushLog(tag, message, tone = 'cyan') {
    if (!missionLogEl) return;
    const safeTone = tone === 'orange' || tone === 'green' ? tone : 'cyan';

    const row = document.createElement('div');
    row.className = `log-entry tone-${safeTone}`;

    const timeSpan = document.createElement('span');
    timeSpan.className = 'log-time';
    timeSpan.textContent = formatMissionClock((performance.now() - startTime) / 1000);

    const tagSpan = document.createElement('span');
    tagSpan.className = 'log-tag';
    tagSpan.textContent = String(tag || 'SYS').toUpperCase();

    const msgSpan = document.createElement('span');
    msgSpan.className = 'log-msg';
    msgSpan.textContent = String(message ?? '');

    row.append(timeSpan, tagSpan, msgSpan);
    missionLogEl.appendChild(row);

    while (missionLogEl.children.length > MAX_LOG_ITEMS) {
      missionLogEl.removeChild(missionLogEl.firstElementChild);
    }
  }

  // Seed initial baseline telemetry status
  pushLog('SYS', '深渊九号基地遥测链路在线 · 深度 -3,840m', 'cyan');

  // =========================================================================
  // 7. Simulated Mouse Cursor Director Overlay Controller
  // =========================================================================
  let cursorNx = 0.5;
  let cursorNy = 0.5;

  function applyCursorTransform() {
    const px = cursorNx * window.innerWidth;
    const py = cursorNy * window.innerHeight;
    const tf = `translate3d(${px.toFixed(2)}px, ${py.toFixed(2)}px, 0)`;
    if (cursorEl) cursorEl.style.transform = tf;
    if (dragRingEl) dragRingEl.style.transform = tf;
  }

  window.addEventListener('resize', applyCursorTransform);
  applyCursorTransform();

  const cursor = {
    setVisible(v) {
      if (!cursorLayerEl) return;
      const visible = Boolean(v);
      cursorLayerEl.classList.toggle('is-visible', visible);
      if (visible) applyCursorTransform();
    },

    setPosition(nx, ny) {
      cursorNx = Math.max(0, Math.min(1, Number(nx) || 0));
      cursorNy = Math.max(0, Math.min(1, Number(ny) || 0));
      applyCursorTransform();
    },

    setClicking(down) {
      cursorEl?.classList.toggle('is-clicking', Boolean(down));
    },

    setDragging(dragging) {
      cursorLayerEl?.classList.toggle('is-dragging', Boolean(dragging));
    },

    spawnRipple(nx = cursorNx, ny = cursorNy) {
      if (!cursorLayerEl) return;
      const x = Math.max(0, Math.min(1, Number(nx) || 0)) * window.innerWidth;
      const y = Math.max(0, Math.min(1, Number(ny) || 0)) * window.innerHeight;

      const ripple = document.createElement('div');
      ripple.className = 'sim-ripple';
      ripple.style.left = `${x.toFixed(2)}px`;
      ripple.style.top = `${y.toFixed(2)}px`;
      cursorLayerEl.appendChild(ripple);

      let removed = false;
      const cleanup = () => {
        if (removed) return;
        removed = true;
        ripple.remove();
      };
      ripple.addEventListener('animationend', cleanup, { once: true });
      setTimeout(cleanup, 700);
    },

    getElementCenterNormalized(selector) {
      if (!selector || typeof selector !== 'string') return null;
      let el = null;
      try {
        el = document.querySelector(selector);
      } catch {
        el = null;
      }
      if (!el && !/^[#.\[]/.test(selector)) {
        el = document.getElementById(selector);
      }
      if (!el) return null;

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return null;

      const vw = window.innerWidth || 1;
      const vh = window.innerHeight || 1;
      const nx = (rect.left + rect.width * 0.5) / vw;
      const ny = (rect.top + rect.height * 0.5) / vh;
      return { nx, ny, x: nx, y: ny };
    },
  };

  // Initialize loading display to clean 0% state
  setLoadingProgress(0, 0);

  return {
    setLoadingProgress,
    hideLoading,
    setActiveCamera,
    updateFleetUI,
    pushLog,
    setNavButtonPressed,
    cursor,
  };
}
