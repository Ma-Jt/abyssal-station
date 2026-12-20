/**
 * ABYSSAL STATION IX — Pure Procedural Web Audio API Sound Engine
 *
 * Zero external audio assets. Synthesizes:
 *   - Deep pressurized habitat ambience (filtered brownian ocean rumble,
 *     breathing 46Hz / 69Hz titanium hull resonance, distant hydrophone creaks
 *     and subtle drifting bubble shimmers).
 *   - Tactical HUD click chirp (680Hz -> 920Hz, 35ms).
 *   - Deep-sea active sonar ping (1320Hz pure sine + metallic piezo overtone +
 *     2.2s reverberant underwater canyon decay).
 *   - Submarine launch (pneumatic clamp release hiss, twin pump-jet thruster
 *     spool-up, ballast vent bubble rumble).
 *   - Saturation diver deployment (metallic airlock unseal chime + rushing
 *     pressurized bubble stream).
 *   - Heavy hydraulics activation (subsea servo whine + rhythmic mechanical thumps).
 *   - High-voltage subsea floodlight relay switch (solenoid clunk + ballast hum).
 *
 * Safe graceful no-op fallback if Web Audio API is unavailable or blocked
 * (e.g., headless Playwright capture or autoplay-restricted environments).
 */

const MASTER_NOMINAL_GAIN = 0.85;

function getAudioContextCtor() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

/**
 * Checks whether the browser has received a user gesture so we never trigger
 * noisy autoplay-policy console warnings during headless Playwright captures.
 */
function canActivateAudio() {
  if (typeof navigator !== 'undefined' && navigator.userActivation) {
    return Boolean(navigator.userActivation.hasBeenActive || navigator.userActivation.isActive);
  }
  return true;
}

/**
 * Generates a seamless-looping Brownian (red) noise buffer for deep ocean rumble.
 */
function createBrownNoiseBuffer(ctx, durationSec = 4.0) {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let last = 0;
    let peak = 0.0001;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.025 * white) / 1.025;
      data[i] = last;
      const a = Math.abs(last);
      if (a > peak) peak = a;
    }
    // Normalize cleanly
    const norm = 0.85 / peak;
    for (let i = 0; i < length; i++) {
      data[i] *= norm;
    }
    // Crossfade last 6% into start for click-free seamless looping
    const fadeLen = Math.min(Math.floor(length * 0.06), Math.floor(sampleRate * 0.25));
    for (let i = 0; i < fadeLen; i++) {
      const t = i / fadeLen;
      const tailIdx = length - fadeLen + i;
      data[i] = data[i] * t + data[tailIdx] * (1 - t);
    }
  }
  return buffer;
}

/**
 * Generates a seamless-looping Paul Kellet pink noise buffer for water/bubble turbulence.
 */
function createPinkNoiseBuffer(ctx, durationSec = 3.0) {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let peak = 0.0001;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const sample = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
      b6 = white * 0.115926;
      data[i] = sample;
      const a = Math.abs(sample);
      if (a > peak) peak = a;
    }
    const norm = 0.85 / peak;
    for (let i = 0; i < length; i++) {
      data[i] *= norm;
    }
    const fadeLen = Math.min(Math.floor(length * 0.06), Math.floor(sampleRate * 0.2));
    for (let i = 0; i < fadeLen; i++) {
      const t = i / fadeLen;
      const tailIdx = length - fadeLen + i;
      data[i] = data[i] * t + data[tailIdx] * (1 - t);
    }
  }
  return buffer;
}

/**
 * Generates a crisp white noise buffer for pneumatic releases and mechanical transients.
 */
function createWhiteNoiseBuffer(ctx, durationSec = 2.0) {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

/**
 * Generates a procedural stereo underwater canyon convolution impulse response
 * (2.4s damped acoustic decay with subtle early metallic hull reflections).
 */
function createUnderwaterReverbIR(ctx, durationSec = 2.4) {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      // Exponential tail decay with slight early canyon cluster
      const env = Math.pow(1 - t, 2.75) * (0.85 + 0.15 * Math.sin(t * 28.0 + ch * 1.3));
      const white = Math.random() * 2 - 1;
      // Progressive lowpass damping over time (high frequencies absorb faster in seawater)
      const alpha = 0.16 * (1 - t * 0.72) + 0.03;
      lp += alpha * (white - lp);
      data[i] = lp * env * 1.45;
    }
    // Subtle discrete early basalt canyon reflections
    const taps = ch === 0 ? [0.065, 0.19, 0.41] : [0.082, 0.23, 0.46];
    const gains = [0.22, 0.14, 0.08];
    for (let k = 0; k < taps.length; k++) {
      const idx = Math.floor(taps[k] * sampleRate);
      if (idx < length) {
        data[idx] += gains[k] * (k % 2 === 0 ? 1 : -1);
      }
    }
  }
  return buffer;
}

/**
 * Creates the procedural Web Audio engine for ABYSSAL STATION IX.
 */
export function createAbyssalAudio() {
  let ctx = null;
  let unavailable = false;
  let muted = false;
  let ambienceLevel = 0.65;
  let ambienceStarted = false;
  let hydrophoneTimer = null;

  // Shared master graph nodes
  let masterGain = null;
  let masterCompressor = null;
  let ambienceBus = null;
  let sfxBus = null;
  let reverbSend = null;

  // Shared procedural audio buffers
  let brownBuf = null;
  let pinkBuf = null;
  let whiteBuf = null;

  function safePanConnect(sourceNode, destNode, panValue = 0) {
    if (ctx && typeof ctx.createStereoPanner === 'function' && panValue !== 0) {
      try {
        const panner = ctx.createStereoPanner();
        panner.pan.value = Math.max(-1, Math.min(1, panValue));
        sourceNode.connect(panner);
        panner.connect(destNode);
        return panner;
      } catch {
        // Fallback to direct connection
      }
    }
    sourceNode.connect(destNode);
    return null;
  }

  function initGraph() {
    if (ctx || unavailable) return Boolean(ctx);

    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) {
      unavailable = true;
      return false;
    }

    try {
      ctx = new AudioCtx();
    } catch {
      unavailable = true;
      ctx = null;
      return false;
    }

    try {
      // Master limiter/compressor bus for clean broadcast headroom
      masterCompressor = ctx.createDynamicsCompressor();
      masterCompressor.threshold.value = -14;
      masterCompressor.knee.value = 18;
      masterCompressor.ratio.value = 4;
      masterCompressor.attack.value = 0.006;
      masterCompressor.release.value = 0.18;

      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0.0 : MASTER_NOMINAL_GAIN;

      ambienceBus = ctx.createGain();
      ambienceBus.gain.value = ambienceLevel;

      sfxBus = ctx.createGain();
      sfxBus.gain.value = 0.92;

      ambienceBus.connect(masterGain);
      sfxBus.connect(masterGain);
      masterGain.connect(masterCompressor);
      masterCompressor.connect(ctx.destination);

      // Shared procedural noise buffers
      brownBuf = createBrownNoiseBuffer(ctx, 4.0);
      pinkBuf = createPinkNoiseBuffer(ctx, 3.0);
      whiteBuf = createWhiteNoiseBuffer(ctx, 2.0);

      // Shared underwater convolution reverb send
      reverbSend = ctx.createGain();
      reverbSend.gain.value = 0.42;
      try {
        const convolver = ctx.createConvolver();
        convolver.buffer = createUnderwaterReverbIR(ctx, 2.4);
        const reverbFilter = ctx.createBiquadFilter();
        reverbFilter.type = 'lowpass';
        reverbFilter.frequency.value = 2400;
        reverbSend.connect(convolver);
        convolver.connect(reverbFilter);
        reverbFilter.connect(sfxBus);
      } catch {
        // Fallback: subtle direct send if ConvolverNode fails
        const fbGain = ctx.createGain();
        fbGain.gain.value = 0.12;
        reverbSend.connect(fbGain);
        fbGain.connect(sfxBus);
      }

      startAmbientBed();
      return true;
    } catch {
      unavailable = true;
      ctx = null;
      return false;
    }
  }

  /**
   * Starts the continuous deep-ocean hull ambience & occasional subtle hydrophone events.
   */
  function startAmbientBed() {
    if (!ctx || ambienceStarted) return;
    ambienceStarted = true;

    try {
      const now = ctx.currentTime;

      // 1. Deep pressurized ocean rumble (filtered looping Brownian noise)
      const rumbleSrc = ctx.createBufferSource();
      rumbleSrc.buffer = brownBuf;
      rumbleSrc.loop = true;

      const rumbleFilter = ctx.createBiquadFilter();
      rumbleFilter.type = 'lowpass';
      rumbleFilter.frequency.setValueAtTime(135, now);
      rumbleFilter.Q.setValueAtTime(1.35, now);

      const rumbleLfo = ctx.createOscillator();
      rumbleLfo.type = 'sine';
      rumbleLfo.frequency.setValueAtTime(0.075, now);
      const rumbleLfoDepth = ctx.createGain();
      rumbleLfoDepth.gain.setValueAtTime(32, now);
      rumbleLfo.connect(rumbleLfoDepth);
      rumbleLfoDepth.connect(rumbleFilter.frequency);

      const rumbleGain = ctx.createGain();
      rumbleGain.gain.setValueAtTime(0.24, now);

      rumbleSrc.connect(rumbleFilter);
      rumbleFilter.connect(rumbleGain);
      rumbleGain.connect(ambienceBus);

      rumbleSrc.start(now);
      rumbleLfo.start(now);

      // 2. Pressurized titanium hull harmonic sub-drone (46Hz fundamental + 69Hz fifth)
      const drone46 = ctx.createOscillator();
      drone46.type = 'sine';
      drone46.frequency.setValueAtTime(46, now);

      const drone46Gain = ctx.createGain();
      drone46Gain.gain.setValueAtTime(0.105, now);

      const drone69 = ctx.createOscillator();
      drone69.type = 'sine';
      drone69.frequency.setValueAtTime(69, now);

      const drone69Gain = ctx.createGain();
      drone69Gain.gain.setValueAtTime(0.052, now);

      // Gentle slow breathing modulation on the 69Hz hull overtone
      const breathLfo = ctx.createOscillator();
      breathLfo.type = 'sine';
      breathLfo.frequency.setValueAtTime(0.11, now);
      const breathDepth = ctx.createGain();
      breathDepth.gain.setValueAtTime(0.02, now);
      breathLfo.connect(breathDepth);
      breathDepth.connect(drone69Gain.gain);

      // Subtle 92Hz warm body harmonic so laptop speakers still feel hull presence
      const drone92 = ctx.createOscillator();
      drone92.type = 'triangle';
      drone92.frequency.setValueAtTime(92, now);
      const drone92Filter = ctx.createBiquadFilter();
      drone92Filter.type = 'lowpass';
      drone92Filter.frequency.setValueAtTime(175, now);
      const drone92Gain = ctx.createGain();
      drone92Gain.gain.setValueAtTime(0.016, now);

      drone46.connect(drone46Gain);
      drone46Gain.connect(ambienceBus);

      drone69.connect(drone69Gain);
      drone69Gain.connect(ambienceBus);

      drone92.connect(drone92Filter);
      drone92Filter.connect(drone92Gain);
      drone92Gain.connect(ambienceBus);

      drone46.start(now);
      drone69.start(now);
      drone92.start(now);
      breathLfo.start(now);

      // 3. Occasional distant hydrophone creak or subtle bubble shimmer
      scheduleNextHydrophoneEvent();
    } catch {
      // Never throw from ambient initialization
    }
  }

  function triggerDistantHydrophoneEvent() {
    if (!ctx || muted || ambienceLevel <= 0.02 || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const pan = (Math.random() - 0.5) * 1.1;

    if (Math.random() < 0.48) {
      // Distant pressurized hull thermal creak (soft narrow resonant sweep)
      const src = ctx.createBufferSource();
      src.buffer = pinkBuf;
      src.loop = true;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      const startF = 185 + Math.random() * 95;
      bp.frequency.setValueAtTime(startF, now);
      bp.frequency.exponentialRampToValueAtTime(startF * 0.68, now + 1.35);
      bp.Q.setValueAtTime(11.5, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.038 * ambienceLevel, now + 0.32);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);

      src.connect(bp);
      bp.connect(g);
      safePanConnect(g, ambienceBus, pan);
      if (reverbSend) g.connect(reverbSend);

      src.start(now);
      src.stop(now + 1.5);
    } else {
      // Subtle hydrophone bubble shimmer (3-5 rising droplet tones)
      const count = 3 + Math.floor(Math.random() * 3);
      for (let i = 0; i < count; i++) {
        const t0 = now + i * (0.08 + Math.random() * 0.11);
        const dur = 0.055 + Math.random() * 0.045;
        const baseFreq = 620 + Math.random() * 520;

        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq, t0);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.75, t0 + dur);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.022 * ambienceLevel, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        osc.connect(g);
        safePanConnect(g, ambienceBus, pan + (Math.random() - 0.5) * 0.25);

        osc.start(t0);
        osc.stop(t0 + dur + 0.01);
      }
    }
  }

  function scheduleNextHydrophoneEvent() {
    if (typeof setTimeout === 'undefined') return;
    if (hydrophoneTimer !== null) clearTimeout(hydrophoneTimer);
    const delayMs = 6500 + Math.random() * 8000;
    hydrophoneTimer = setTimeout(() => {
      hydrophoneTimer = null;
      if (ctx && ctx.state !== 'closed') {
        try {
          triggerDistantHydrophoneEvent();
        } catch {
          // Ignore transient scheduling errors
        }
        scheduleNextHydrophoneEvent();
      }
    }, delayMs);
  }

  /**
   * Unlocks / resumes the Web Audio context cleanly inside a user gesture.
   */
  function unlock() {
    if (unavailable || !canActivateAudio()) return;
    if (!ctx) {
      if (!initGraph()) return;
    }
    if (ctx && ctx.state === 'suspended') {
      try {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {});
        }
      } catch {
        // Ignore autoplay policy rejections
      }
    }
  }

  /**
   * Executes a sound synthesis callback when audio is unlocked and unmuted.
   * Synchronous zero-latency path when running; safe resume-deferred path on first gesture;
   * zero leaks, warnings, or exceptions in headless/blocked browsers.
   */
  function withActiveAudio(fn) {
    if (muted || unavailable || !canActivateAudio()) return;
    if (!ctx) {
      if (!initGraph()) return;
    }
    if (!ctx || ctx.state === 'closed') return;

    if (ctx.state === 'running') {
      try {
        fn(ctx, ctx.currentTime);
      } catch {
        // Safe audio fallback
      }
      return;
    }

    if (ctx.state === 'suspended') {
      try {
        const p = ctx.resume();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            if (!muted && ctx && ctx.state === 'running') {
              try {
                fn(ctx, ctx.currentTime);
              } catch {
                // Safe audio fallback
              }
            }
          }).catch(() => {});
        }
      } catch {
        // Ignore resume failure in restricted environments
      }
    }
  }

  function setMuted(m) {
    muted = Boolean(m);
    if (!ctx || !masterGain || ctx.state === 'closed') return;
    try {
      const now = ctx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setTargetAtTime(muted ? 0.0 : MASTER_NOMINAL_GAIN, now, 0.035);
    } catch {
      // Ignore
    }
  }

  function isMuted() {
    return muted;
  }

  function setAmbienceLevel(v) {
    if (!Number.isFinite(v)) return;
    ambienceLevel = Math.max(0, Math.min(1.5, v));
    if (!ctx || !ambienceBus || ctx.state === 'closed') return;
    try {
      const now = ctx.currentTime;
      ambienceBus.gain.cancelScheduledValues(now);
      ambienceBus.gain.setTargetAtTime(ambienceLevel, now, 0.08);
    } catch {
      // Ignore
    }
  }

  /**
   * Crisp subtle high-tech tactical HUD tactile chirp (680Hz -> 920Hz, 35ms).
   */
  function playClick() {
    withActiveAudio((audioCtx, now) => {
      const dur = 0.035;

      const osc = audioCtx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(920, now + dur);

      const overtone = audioCtx.createOscillator();
      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(1360, now);
      overtone.frequency.exponentialRampToValueAtTime(1840, now + dur);

      const overtoneGain = audioCtx.createGain();
      overtoneGain.gain.setValueAtTime(0.22, now);

      const hp = audioCtx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(420, now);

      const env = audioCtx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.11, now + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(hp);
      overtone.connect(overtoneGain);
      overtoneGain.connect(hp);
      hp.connect(env);
      env.connect(sfxBus);

      osc.start(now);
      overtone.start(now);
      osc.stop(now + dur + 0.005);
      overtone.stop(now + dur + 0.005);
    });
  }

  /**
   * Iconic crisp deep-sea active sonar ping:
   * 1320Hz pure sine + subtle metallic transducer overtone, fast attack, 2.2s echoing decay.
   */
  function playSonarPing() {
    withActiveAudio((audioCtx, now) => {
      const decaySec = 2.2;

      // Primary 1320Hz pure active sonar tone
      const mainOsc = audioCtx.createOscillator();
      mainOsc.type = 'sine';
      mainOsc.frequency.setValueAtTime(1320, now);
      mainOsc.frequency.exponentialRampToValueAtTime(1316, now + decaySec);

      const mainEnv = audioCtx.createGain();
      mainEnv.gain.setValueAtTime(0.0001, now);
      mainEnv.gain.linearRampToValueAtTime(0.28, now + 0.005);
      mainEnv.gain.exponentialRampToValueAtTime(0.075, now + 0.28);
      mainEnv.gain.exponentialRampToValueAtTime(0.0001, now + decaySec);

      mainOsc.connect(mainEnv);
      mainEnv.connect(sfxBus);
      if (reverbSend) {
        const wetSend = audioCtx.createGain();
        wetSend.gain.setValueAtTime(0.85, now);
        mainEnv.connect(wetSend);
        wetSend.connect(reverbSend);
      }

      mainOsc.start(now);
      mainOsc.stop(now + decaySec + 0.05);

      // Slight metallic piezo-ceramic overtones (2.0045x & 2.996x) for crisp ping attack
      const metal1 = audioCtx.createOscillator();
      metal1.type = 'sine';
      metal1.frequency.setValueAtTime(2646, now);

      const metal1Env = audioCtx.createGain();
      metal1Env.gain.setValueAtTime(0.0001, now);
      metal1Env.gain.linearRampToValueAtTime(0.065, now + 0.003);
      metal1Env.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);

      metal1.connect(metal1Env);
      metal1Env.connect(sfxBus);
      metal1.start(now);
      metal1.stop(now + 0.45);

      const metal2 = audioCtx.createOscillator();
      metal2.type = 'sine';
      metal2.frequency.setValueAtTime(3955, now);

      const metal2Env = audioCtx.createGain();
      metal2Env.gain.setValueAtTime(0.0001, now);
      metal2Env.gain.linearRampToValueAtTime(0.025, now + 0.002);
      metal2Env.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

      metal2.connect(metal2Env);
      metal2Env.connect(sfxBus);
      metal2.start(now);
      metal2.stop(now + 0.19);

      // Discrete damped seabed canyon echo returns (+0.52s and +1.14s)
      const echoes = [
        { delay: 0.52, gain: 0.072, cutoff: 1450, dur: 1.45, pan: -0.35 },
        { delay: 1.14, gain: 0.034, cutoff: 980, dur: 1.15, pan: 0.42 },
      ];
      for (const echo of echoes) {
        const t0 = now + echo.delay;
        const eOsc = audioCtx.createOscillator();
        eOsc.type = 'sine';
        eOsc.frequency.setValueAtTime(1317, t0);

        const eFilter = audioCtx.createBiquadFilter();
        eFilter.type = 'lowpass';
        eFilter.frequency.setValueAtTime(echo.cutoff, t0);

        const eEnv = audioCtx.createGain();
        eEnv.gain.setValueAtTime(0.0001, t0);
        eEnv.gain.linearRampToValueAtTime(echo.gain, t0 + 0.025);
        eEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + echo.dur);

        eOsc.connect(eFilter);
        eFilter.connect(eEnv);
        safePanConnect(eEnv, sfxBus, echo.pan);
        if (reverbSend) eEnv.connect(reverbSend);

        eOsc.start(t0);
        eOsc.stop(t0 + echo.dur + 0.04);
      }
    });
  }

  /**
   * Submarine launch sequence:
   * Low pneumatic clamp release hiss + rising twin pump-jet thruster hum + ballast bubble rumble.
   */
  function playSubmarineLaunch() {
    withActiveAudio((audioCtx, now) => {
      // 1. Heavy docking clamp unlatch thud
      const clampOsc = audioCtx.createOscillator();
      clampOsc.type = 'sine';
      clampOsc.frequency.setValueAtTime(98, now);
      clampOsc.frequency.exponentialRampToValueAtTime(38, now + 0.24);

      const clampEnv = audioCtx.createGain();
      clampEnv.gain.setValueAtTime(0.0001, now);
      clampEnv.gain.linearRampToValueAtTime(0.32, now + 0.012);
      clampEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);

      clampOsc.connect(clampEnv);
      clampEnv.connect(sfxBus);
      clampOsc.start(now);
      clampOsc.stop(now + 0.34);

      // 2. Pneumatic clamp release hiss
      const hissSrc = audioCtx.createBufferSource();
      hissSrc.buffer = whiteBuf;

      const hissFilter = audioCtx.createBiquadFilter();
      hissFilter.type = 'bandpass';
      hissFilter.frequency.setValueAtTime(1750, now);
      hissFilter.frequency.exponentialRampToValueAtTime(580, now + 0.52);
      hissFilter.Q.setValueAtTime(2.0, now);

      const hissEnv = audioCtx.createGain();
      hissEnv.gain.setValueAtTime(0.0001, now);
      hissEnv.gain.linearRampToValueAtTime(0.16, now + 0.02);
      hissEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);

      hissSrc.connect(hissFilter);
      hissFilter.connect(hissEnv);
      hissEnv.connect(sfxBus);
      hissSrc.start(now);
      hissSrc.stop(now + 0.6);

      // 3. Rising twin pump-jet thruster hum (detuned dual impellers)
      const jetStart = now + 0.16;
      const jetEnd = now + 2.85;

      const jetFilter = audioCtx.createBiquadFilter();
      jetFilter.type = 'lowpass';
      jetFilter.frequency.setValueAtTime(155, jetStart);
      jetFilter.frequency.exponentialRampToValueAtTime(580, jetStart + 1.35);
      jetFilter.frequency.exponentialRampToValueAtTime(290, jetEnd);
      jetFilter.Q.setValueAtTime(2.3, jetStart);

      const jetEnv = audioCtx.createGain();
      jetEnv.gain.setValueAtTime(0.0001, jetStart);
      jetEnv.gain.linearRampToValueAtTime(0.22, jetStart + 0.55);
      jetEnv.gain.setValueAtTime(0.20, jetStart + 1.55);
      jetEnv.gain.exponentialRampToValueAtTime(0.0001, jetEnd);

      const jetA = audioCtx.createOscillator();
      jetA.type = 'sawtooth';
      jetA.frequency.setValueAtTime(52, jetStart);
      jetA.frequency.exponentialRampToValueAtTime(144, jetStart + 1.45);
      jetA.frequency.exponentialRampToValueAtTime(126, jetEnd);

      const jetB = audioCtx.createOscillator();
      jetB.type = 'triangle';
      jetB.frequency.setValueAtTime(53.7, jetStart);
      jetB.frequency.exponentialRampToValueAtTime(148.2, jetStart + 1.45);
      jetB.frequency.exponentialRampToValueAtTime(129.0, jetEnd);

      jetA.connect(jetFilter);
      jetB.connect(jetFilter);
      jetFilter.connect(jetEnv);
      jetEnv.connect(sfxBus);
      if (reverbSend) jetEnv.connect(reverbSend);

      jetA.start(jetStart);
      jetB.start(jetStart);
      jetA.stop(jetEnd + 0.05);
      jetB.stop(jetEnd + 0.05);

      // 4. Ballast vent bubble rumble + submerged propulsion cavitation pops
      const balStart = now + 0.22;
      const balEnd = now + 2.55;

      const balSrc = audioCtx.createBufferSource();
      balSrc.buffer = pinkBuf;
      balSrc.loop = true;

      const balFilter = audioCtx.createBiquadFilter();
      balFilter.type = 'bandpass';
      balFilter.frequency.setValueAtTime(260, balStart);
      balFilter.frequency.exponentialRampToValueAtTime(490, balStart + 0.85);
      balFilter.frequency.exponentialRampToValueAtTime(185, balEnd);
      balFilter.Q.setValueAtTime(1.7, balStart);

      const balEnv = audioCtx.createGain();
      balEnv.gain.setValueAtTime(0.0001, balStart);
      balEnv.gain.linearRampToValueAtTime(0.19, balStart + 0.35);
      balEnv.gain.exponentialRampToValueAtTime(0.0001, balEnd);

      balSrc.connect(balFilter);
      balFilter.connect(balEnv);
      balEnv.connect(sfxBus);
      balSrc.start(balStart);
      balSrc.stop(balEnd + 0.05);

      for (let i = 0; i < 8; i++) {
        const bt = balStart + 0.1 + i * 0.19 + Math.random() * 0.07;
        const bDur = 0.07 + Math.random() * 0.05;
        const f0 = 170 + Math.random() * 190;
        const bOsc = audioCtx.createOscillator();
        bOsc.type = 'sine';
        bOsc.frequency.setValueAtTime(f0, bt);
        bOsc.frequency.exponentialRampToValueAtTime(f0 * 2.1, bt + bDur);

        const bEnv = audioCtx.createGain();
        bEnv.gain.setValueAtTime(0.0001, bt);
        bEnv.gain.linearRampToValueAtTime(0.065, bt + 0.012);
        bEnv.gain.exponentialRampToValueAtTime(0.0001, bt + bDur);

        bOsc.connect(bEnv);
        safePanConnect(bEnv, sfxBus, (Math.random() - 0.5) * 0.6);
        bOsc.start(bt);
        bOsc.stop(bt + bDur + 0.01);
      }
    });
  }

  /**
   * Saturation diver deployment:
   * Metallic airlock unseal chime + rushing pressurized bubble stream.
   */
  function playDiverDeploy() {
    withActiveAudio((audioCtx, now) => {
      // 1. Metallic airlock unseal interlock chime (two-tone C5 -> G5 with bell overtone)
      const notes = [
        { freq: 523.25, time: now, dur: 0.55, gain: 0.15 },
        { freq: 783.99, time: now + 0.11, dur: 0.68, gain: 0.14 },
      ];

      for (const n of notes) {
        const osc = audioCtx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(n.freq, n.time);

        const bell = audioCtx.createOscillator();
        bell.type = 'triangle';
        bell.frequency.setValueAtTime(n.freq * 2.008, n.time);

        const bellGain = audioCtx.createGain();
        bellGain.gain.setValueAtTime(0.28, n.time);

        const env = audioCtx.createGain();
        env.gain.setValueAtTime(0.0001, n.time);
        env.gain.linearRampToValueAtTime(n.gain, n.time + 0.008);
        env.gain.exponentialRampToValueAtTime(0.0001, n.time + n.dur);

        osc.connect(env);
        bell.connect(bellGain);
        bellGain.connect(env);
        env.connect(sfxBus);
        if (reverbSend) env.connect(reverbSend);

        osc.start(n.time);
        bell.start(n.time);
        osc.stop(n.time + n.dur + 0.03);
        bell.stop(n.time + n.dur + 0.03);
      }

      // Low hatch unseal pressure thump
      const sealOsc = audioCtx.createOscillator();
      sealOsc.type = 'sine';
      sealOsc.frequency.setValueAtTime(122, now + 0.14);
      sealOsc.frequency.exponentialRampToValueAtTime(52, now + 0.38);

      const sealEnv = audioCtx.createGain();
      sealEnv.gain.setValueAtTime(0.0001, now + 0.14);
      sealEnv.gain.linearRampToValueAtTime(0.2, now + 0.16);
      sealEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);

      sealOsc.connect(sealEnv);
      sealEnv.connect(sfxBus);
      sealOsc.start(now + 0.14);
      sealOsc.stop(now + 0.45);

      // 2. Rushing pressurized bubble stream (bandpass noise sweep + bubble churn LFO)
      const streamStart = now + 0.18;
      const streamEnd = now + 2.15;

      const streamSrc = audioCtx.createBufferSource();
      streamSrc.buffer = pinkBuf;
      streamSrc.loop = true;

      const streamFilter = audioCtx.createBiquadFilter();
      streamFilter.type = 'bandpass';
      streamFilter.frequency.setValueAtTime(340, streamStart);
      streamFilter.frequency.exponentialRampToValueAtTime(1750, streamStart + 0.55);
      streamFilter.frequency.exponentialRampToValueAtTime(520, streamEnd);
      streamFilter.Q.setValueAtTime(2.5, streamStart);

      const streamEnv = audioCtx.createGain();
      streamEnv.gain.setValueAtTime(0.0001, streamStart);
      streamEnv.gain.linearRampToValueAtTime(0.18, streamStart + 0.2);
      streamEnv.gain.exponentialRampToValueAtTime(0.0001, streamEnd);

      // Subtle bubble turbulence flutter on filter frequency
      const churnLfo = audioCtx.createOscillator();
      churnLfo.type = 'sine';
      churnLfo.frequency.setValueAtTime(13.5, streamStart);
      const churnDepth = audioCtx.createGain();
      churnDepth.gain.setValueAtTime(140, streamStart);
      churnLfo.connect(churnDepth);
      churnDepth.connect(streamFilter.frequency);

      streamSrc.connect(streamFilter);
      streamFilter.connect(streamEnv);
      streamEnv.connect(sfxBus);
      if (reverbSend) streamEnv.connect(reverbSend);

      streamSrc.start(streamStart);
      churnLfo.start(streamStart);
      streamSrc.stop(streamEnd + 0.05);
      churnLfo.stop(streamEnd + 0.05);

      // 3. Cascade of ascending high-pressure regulator bubbles
      for (let i = 0; i < 12; i++) {
        const t0 = streamStart + 0.06 + i * 0.125 + Math.random() * 0.05;
        const dur = 0.05 + Math.random() * 0.045;
        const baseF = 340 + i * 55 + Math.random() * 220;

        const bOsc = audioCtx.createOscillator();
        bOsc.type = 'sine';
        bOsc.frequency.setValueAtTime(baseF, t0);
        bOsc.frequency.exponentialRampToValueAtTime(baseF * 1.95, t0 + dur);

        const bEnv = audioCtx.createGain();
        bEnv.gain.setValueAtTime(0.0001, t0);
        bEnv.gain.linearRampToValueAtTime(0.052 * (1 - i * 0.05), t0 + 0.008);
        bEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        bOsc.connect(bEnv);
        safePanConnect(bEnv, sfxBus, (Math.random() - 0.5) * 0.8);

        bOsc.start(t0);
        bOsc.stop(t0 + dur + 0.01);
      }
    });
  }

  /**
   * Heavy subsea hydraulics activation:
   * Deep industrial servo whine + rhythmic heavy mechanical thumps.
   */
  function playHydraulicActivate() {
    withActiveAudio((audioCtx, now) => {
      const end = now + 1.55;

      // 1. Deep industrial hydraulic pump / servo whine
      const servoSaw = audioCtx.createOscillator();
      servoSaw.type = 'sawtooth';
      servoSaw.frequency.setValueAtTime(112, now);
      servoSaw.frequency.exponentialRampToValueAtTime(268, now + 0.52);
      servoSaw.frequency.exponentialRampToValueAtTime(215, now + 1.15);
      servoSaw.frequency.exponentialRampToValueAtTime(135, end);

      const servoHarm = audioCtx.createOscillator();
      servoHarm.type = 'sine';
      servoHarm.frequency.setValueAtTime(224, now);
      servoHarm.frequency.exponentialRampToValueAtTime(536, now + 0.52);
      servoHarm.frequency.exponentialRampToValueAtTime(430, now + 1.15);
      servoHarm.frequency.exponentialRampToValueAtTime(270, end);

      const servoFilter = audioCtx.createBiquadFilter();
      servoFilter.type = 'lowpass';
      servoFilter.frequency.setValueAtTime(420, now);
      servoFilter.frequency.exponentialRampToValueAtTime(920, now + 0.55);
      servoFilter.frequency.exponentialRampToValueAtTime(360, end);
      servoFilter.Q.setValueAtTime(3.0, now);

      const servoEnv = audioCtx.createGain();
      servoEnv.gain.setValueAtTime(0.0001, now);
      servoEnv.gain.linearRampToValueAtTime(0.145, now + 0.09);
      servoEnv.gain.setValueAtTime(0.13, now + 1.05);
      servoEnv.gain.exponentialRampToValueAtTime(0.0001, end);

      servoSaw.connect(servoFilter);
      servoHarm.connect(servoFilter);
      servoFilter.connect(servoEnv);
      servoEnv.connect(sfxBus);

      servoSaw.start(now);
      servoHarm.start(now);
      servoSaw.stop(end + 0.04);
      servoHarm.stop(end + 0.04);

      // 2. Rhythmic heavy mechanical lock / actuator thumps
      const thumpOffsets = [0.06, 0.52, 0.98];
      for (let i = 0; i < thumpOffsets.length; i++) {
        const t0 = now + thumpOffsets[i];
        const impactGain = i === 1 ? 0.30 : 0.25;

        // Low sub impact
        const sub = audioCtx.createOscillator();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(118 - i * 8, t0);
        sub.frequency.exponentialRampToValueAtTime(34, t0 + 0.22);

        const subEnv = audioCtx.createGain();
        subEnv.gain.setValueAtTime(0.0001, t0);
        subEnv.gain.linearRampToValueAtTime(impactGain, t0 + 0.008);
        subEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.26);

        sub.connect(subEnv);
        subEnv.connect(sfxBus);
        sub.start(t0);
        sub.stop(t0 + 0.3);

        // Filtered titanium mechanical clank transient
        const clankSrc = audioCtx.createBufferSource();
        clankSrc.buffer = whiteBuf;

        const clankFilter = audioCtx.createBiquadFilter();
        clankFilter.type = 'bandpass';
        clankFilter.frequency.setValueAtTime(740 + i * 95, t0);
        clankFilter.Q.setValueAtTime(3.2, t0);

        const clankEnv = audioCtx.createGain();
        clankEnv.gain.setValueAtTime(0.0001, t0);
        clankEnv.gain.linearRampToValueAtTime(0.11, t0 + 0.004);
        clankEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.095);

        clankSrc.connect(clankFilter);
        clankFilter.connect(clankEnv);
        clankEnv.connect(sfxBus);
        clankSrc.start(t0);
        clankSrc.stop(t0 + 0.12);
      }
    });
  }

  /**
   * High-voltage subsea floodlight relay switch:
   * Heavy magnetic breaker clunk + short arc-ballast capacitor charge hum.
   */
  function playLightingSwitch() {
    withActiveAudio((audioCtx, now) => {
      // 1. Magnetic solenoid relay clunk
      const thump = audioCtx.createOscillator();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(175, now);
      thump.frequency.exponentialRampToValueAtTime(58, now + 0.075);

      const thumpEnv = audioCtx.createGain();
      thumpEnv.gain.setValueAtTime(0.0001, now);
      thumpEnv.gain.linearRampToValueAtTime(0.22, now + 0.004);
      thumpEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

      thump.connect(thumpEnv);
      thumpEnv.connect(sfxBus);
      thump.start(now);
      thump.stop(now + 0.11);

      // Crisp relay contact snap
      const snapSrc = audioCtx.createBufferSource();
      snapSrc.buffer = whiteBuf;
      const snapFilter = audioCtx.createBiquadFilter();
      snapFilter.type = 'bandpass';
      snapFilter.frequency.setValueAtTime(2200, now);
      snapFilter.Q.setValueAtTime(2.6, now);
      const snapEnv = audioCtx.createGain();
      snapEnv.gain.setValueAtTime(0.0001, now);
      snapEnv.gain.linearRampToValueAtTime(0.11, now + 0.002);
      snapEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

      snapSrc.connect(snapFilter);
      snapFilter.connect(snapEnv);
      snapEnv.connect(sfxBus);
      snapSrc.start(now);
      snapSrc.stop(now + 0.045);

      // 2. Subsea floodlight ballast charge-up hum
      const humStart = now + 0.025;
      const humEnd = now + 0.48;

      const humOsc = audioCtx.createOscillator();
      humOsc.type = 'sine';
      humOsc.frequency.setValueAtTime(240, humStart);
      humOsc.frequency.exponentialRampToValueAtTime(980, humStart + 0.24);
      humOsc.frequency.exponentialRampToValueAtTime(660, humEnd);

      const humSub = audioCtx.createOscillator();
      humSub.type = 'triangle';
      humSub.frequency.setValueAtTime(120, humStart);
      humSub.frequency.exponentialRampToValueAtTime(220, humStart + 0.22);

      const humFilter = audioCtx.createBiquadFilter();
      humFilter.type = 'lowpass';
      humFilter.frequency.setValueAtTime(1500, humStart);

      const humEnv = audioCtx.createGain();
      humEnv.gain.setValueAtTime(0.0001, humStart);
      humEnv.gain.linearRampToValueAtTime(0.075, humStart + 0.06);
      humEnv.gain.exponentialRampToValueAtTime(0.0001, humEnd);

      humOsc.connect(humFilter);
      humSub.connect(humFilter);
      humFilter.connect(humEnv);
      humEnv.connect(sfxBus);
      if (reverbSend) humEnv.connect(reverbSend);

      humOsc.start(humStart);
      humSub.start(humStart);
      humOsc.stop(humEnd + 0.03);
      humSub.stop(humEnd + 0.03);
    });
  }

  return {
    unlock,
    setMuted,
    isMuted,
    playClick,
    playSonarPing,
    playSubmarineLaunch,
    playDiverDeploy,
    playHydraulicActivate,
    playLightingSwitch,
    setAmbienceLevel,
  };
}
