import * as THREE from 'three';

/**
 * ABYSSAL STATION IX — Offscreen HDR Post-Processing Pipeline (Pure Three.js r160)
 *
 * Pipeline stages:
 *   1. HDR Scene Render Pass -> `sceneRT` (HalfFloatType w/ UnsignedByteType fallback,
 *      4x MSAA on WebGL2 when supported for razor-sharp 4K railings, trusses & cables).
 *   2. Bright-Pass Extraction -> `bloomHalfA` (1/2 res, 4-tap anti-firefly downsample
 *      with smooth quadratic soft-knee luminance threshold ~0.82).
 *   3. Multi-Scale Separable 9-Tap Gaussian Blur across 2 mip levels:
 *      - Mip 1 (1/2 res): tight creamy halation around portholes, beacons & welding arcs.
 *      - Mip 2 (1/4 res): tent downsample + wide subtle anamorphic underwater scatter.
 *   4. Final Composite & Underwater Grade Pass -> Screen:
 *      - Subtle midtone optical micro-clarity (noise-free, compression-clean for 4K video).
 *      - Multi-scale bloom accumulation (`uBloomStrength`, default 0.48).
 *      - Deep ocean color balance (velvety #010a12 cool-cyan shadow floor, preserved warm
 *        amber interiors & safety-orange highlights).
 *      - Calibrated ACES Filmic tone mapping + gentle filmic S-curve.
 *      - Subtle deep midnight-blue optical edge vignette.
 *      - Exact IEC 61966-2-1 Linear-to-sRGB output encoding + sub-1-LSB static gradient
 *        dither to eliminate 8-bit banding in dark ocean gradients.
 */

const FULLSCREEN_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BRIGHT_PASS_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uInvSrcRes;
  uniform float uThreshold;
  uniform float uKnee;
  uniform float uClampMax;

  varying vec2 vUv;

  vec3 sampleClamped(vec2 uv) {
    vec3 c = max(texture2D(tDiffuse, uv).rgb, vec3(0.0));
    return min(c, vec3(uClampMax));
  }

  float karisWeight(vec3 c) {
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    return 1.0 / (1.0 + l * 0.25);
  }

  void main() {
    // 4-tap offset bilinear box downsample (effectively 4x4 texel footprint)
    // with gentle Karis weighting to prevent temporal fireflies on fine 4K highlights
    vec2 h = uInvSrcRes * 0.5;
    vec3 s0 = sampleClamped(vUv + vec2(-h.x, -h.y));
    vec3 s1 = sampleClamped(vUv + vec2( h.x, -h.y));
    vec3 s2 = sampleClamped(vUv + vec2(-h.x,  h.y));
    vec3 s3 = sampleClamped(vUv + vec2( h.x,  h.y));

    float w0 = karisWeight(s0);
    float w1 = karisWeight(s1);
    float w2 = karisWeight(s2);
    float w3 = karisWeight(s3);
    vec3 col = (s0 * w0 + s1 * w1 + s2 * w2 + s3 * w3) / max(w0 + w1 + w2 + w3, 1e-5);

    // Blend Rec.709 luminance with max channel so saturated warm amber windows
    // and industrial orange beacons bloom cleanly while white ceramic hulls stay crisp
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float maxC = max(col.r, max(col.g, col.b));
    float br = mix(lum, maxC, 0.35);

    // C1-continuous quadratic soft-knee threshold
    float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = (soft * soft) / max(4.0 * uKnee, 1e-5);
    float contribution = max(soft, br - uThreshold);
    float factor = contribution / max(br, 1e-5);

    gl_FragColor = vec4(col * factor, 1.0);
  }
`;

const GAUSSIAN_BLUR_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uDirection; // (spread / width, 0) or (0, spread / height)

  varying vec2 vUv;

  void main() {
    // Energy-conserving 9-tap Gaussian kernel (sigma = 2.25, sum = 1.0000)
    vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.185417;

    vec2 off1 = uDirection * 1.0;
    vec2 off2 = uDirection * 2.0;
    vec2 off3 = uDirection * 3.0;
    vec2 off4 = uDirection * 4.0;

    sum += (texture2D(tDiffuse, vUv + off1).rgb + texture2D(tDiffuse, vUv - off1).rgb) * 0.167980;
    sum += (texture2D(tDiffuse, vUv + off2).rgb + texture2D(tDiffuse, vUv - off2).rgb) * 0.124904;
    sum += (texture2D(tDiffuse, vUv + off3).rgb + texture2D(tDiffuse, vUv - off3).rgb) * 0.076227;
    sum += (texture2D(tDiffuse, vUv + off4).rgb + texture2D(tDiffuse, vUv - off4).rgb) * 0.038182;

    gl_FragColor = vec4(sum, 1.0);
  }
`;

const DOWNSAMPLE_TENT_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uInvSrcRes;

  varying vec2 vUv;

  void main() {
    // Smooth 4-tap tent downsample (1/2 -> 1/4 res) for banding-free wide halation
    vec2 d = uInvSrcRes;
    vec3 c = texture2D(tDiffuse, vUv + vec2(-d.x, -d.y)).rgb
           + texture2D(tDiffuse, vUv + vec2( d.x, -d.y)).rgb
           + texture2D(tDiffuse, vUv + vec2(-d.x,  d.y)).rgb
           + texture2D(tDiffuse, vUv + vec2( d.x,  d.y)).rgb;
    gl_FragColor = vec4(c * 0.25, 1.0);
  }
`;

const COMPOSITE_GRADE_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloomHalf;
  uniform sampler2D tBloomQuarter;
  uniform vec2 uInvRes;
  uniform float uBloomStrength;
  uniform float uExposure;

  varying vec2 vUv;

  // Calibrated Three.js r160 ACES Filmic RRT+ODT fit (Stephen Hill)
  vec3 RRTAndODTFit(vec3 v) {
    vec3 a = v * (v + 0.0245786) - 0.000090537;
    vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
    return a / b;
  }

  vec3 acesFilmicToneMapping(vec3 color, float exposure) {
    const mat3 ACESInputMat = mat3(
      vec3(0.59719, 0.07600, 0.02840),
      vec3(0.35458, 0.90834, 0.13383),
      vec3(0.04823, 0.01566, 0.83777)
    );
    const mat3 ACESOutputMat = mat3(
      vec3( 1.60475, -0.10208, -0.00327),
      vec3(-0.53108,  1.10813, -0.07276),
      vec3(-0.07367, -0.00605,  1.07602)
    );
    color *= exposure / 0.6;
    color = ACESInputMat * color;
    color = RRTAndODTFit(color);
    color = ACESOutputMat * color;
    return clamp(color, 0.0, 1.0);
  }

  // Exact IEC 61966-2-1 Linear-to-sRGB transfer function
  vec3 linearToSRGB(vec3 c) {
    vec3 lo = c * 12.92;
    vec3 hi = 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055;
    return mix(lo, hi, step(vec3(0.0031308), c));
  }

  // Deterministic per-pixel Interleaved Gradient Noise for static sub-1-LSB anti-banding
  float interleavedGradientNoise(vec2 p) {
    vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
    return fract(magic.z * fract(dot(p, magic.xy)));
  }

  void main() {
    vec3 sceneCol = max(texture2D(tScene, vUv).rgb, vec3(0.0));

    // 1. Subtle compression-clean optical lens crispness on structural midtones
    //    (clamped & highlight-masked so searchlights stay creamy with zero ringing)
    vec3 nL = texture2D(tScene, vUv + vec2(-uInvRes.x, 0.0)).rgb;
    vec3 nR = texture2D(tScene, vUv + vec2( uInvRes.x, 0.0)).rgb;
    vec3 nD = texture2D(tScene, vUv + vec2(0.0, -uInvRes.y)).rgb;
    vec3 nU = texture2D(tScene, vUv + vec2(0.0,  uInvRes.y)).rgb;
    vec3 localAvg = 0.25 * (nL + nR + nD + nU);
    vec3 microDetail = clamp(sceneCol - localAvg, vec3(-0.07), vec3(0.07));
    float maxCh = max(sceneCol.r, max(sceneCol.g, sceneCol.b));
    float midMask = 1.0 - smoothstep(0.65, 1.35, maxCh);
    sceneCol = max(vec3(0.0), sceneCol + microDetail * (0.095 * midMask));

    // 2. Multi-scale bloom accumulation:
    //    - Tight 1/2-res halo keeps true emitter hue (warm amber domes & orange beacons)
    //    - Wide 1/4-res halo gets a whisper of deep-water cyan scatter
    vec3 bloomTight = max(texture2D(tBloomHalf, vUv).rgb, vec3(0.0));
    vec3 bloomWide  = max(texture2D(tBloomQuarter, vUv).rgb, vec3(0.0));
    vec3 bloom = bloomTight * 0.56 + bloomWide * vec3(0.96, 1.00, 1.05) * 0.60;

    vec3 col = sceneCol + bloom * uBloomStrength;

    // 3. Underwater color balance (in linear space prior to ACES Filmic):
    //    - Gentle cool-cyan shadow depth while preserving warm amber & safety-orange emitters
    float warmth = clamp((col.r - col.b) * 1.45, 0.0, 1.0);
    vec3 coolBalance = mix(vec3(0.965, 1.005, 1.035), vec3(1.03, 1.00, 0.965), warmth);
    col *= mix(vec3(1.0), coolBalance, 0.45);

    // 4. ACES Filmic Tone Mapping
    col = acesFilmicToneMapping(col, uExposure);

    // 5. Crisp cool-cyan shadow lift floor (~#010a12 in sRGB -> linear 0.00030, 0.00304, 0.00605)
    //    Applied gently post-ACES so deep abyssal rocks never crush to dead black
    float postLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float shadowWeight = 1.0 - smoothstep(0.0, 0.18, postLum);
    col += vec3(0.00030, 0.00295, 0.00585) * shadowWeight;

    // 6. Subtle filmic S-curve for crisp architectural separation
    vec3 sCurve = col * col * (3.0 - 2.0 * col);
    col = mix(col, sCurve, 0.13);

    // 7. Gentle optical edge vignette (attenuates extreme corners with midnight-blue lens falloff)
    vec2 centered = vUv * 2.0 - 1.0;
    centered.x *= 0.88;
    float r2 = dot(centered, centered);
    float vig = smoothstep(0.62, 2.05, r2);
    vec3 vigGain = mix(vec3(1.0), vec3(0.64, 0.72, 0.84), vig * 0.55);
    col *= vigGain;

    // 8. Linear -> sRGB encoding + static sub-1-LSB gradient dither (zero temporal noise)
    vec3 srgb = linearToSRGB(col);
    float dither = (interleavedGradientNoise(gl_FragCoord.xy) - 0.5) / 255.0;
    srgb = clamp(srgb + dither, 0.0, 1.0);

    gl_FragColor = vec4(srgb, 1.0);
  }
`;

/**
 * Oversized single full-screen triangle covering NDC [-1, 1] with exact UV [0, 1].
 * Zero diagonal seam overdraw and zero matrix multiplication cost.
 */
function createFullscreenTriangleGeometry() {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array([
    -1, -1, 0,
     3, -1, 0,
    -1,  3, 0,
  ]);
  const uvs = new Float32Array([
    0, 0,
    2, 0,
    0, 2,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

/**
 * Detects optimal offscreen HDR texture type and WebGL2 MSAA sample count safely.
 */
function detectRenderCapabilities(renderer) {
  const isWebGL2 = Boolean(renderer.capabilities && renderer.capabilities.isWebGL2);

  let halfFloatSupported = false;
  if (isWebGL2) {
    halfFloatSupported =
      renderer.extensions.has('EXT_color_buffer_float') ||
      renderer.extensions.has('EXT_color_buffer_half_float');
  } else {
    halfFloatSupported =
      renderer.extensions.has('EXT_color_buffer_half_float') &&
      renderer.extensions.has('OES_texture_half_float_linear');
  }

  const targetType = halfFloatSupported ? THREE.HalfFloatType : THREE.UnsignedByteType;

  let msaaSamples = 0;
  if (isWebGL2 && renderer.capabilities.maxSamples > 1) {
    let maxForFormat = renderer.capabilities.maxSamples;
    if (targetType === THREE.HalfFloatType) {
      try {
        const gl = renderer.getContext();
        const formatSamples = gl.getInternalformatParameter(
          gl.RENDERBUFFER,
          gl.RGBA16F,
          gl.SAMPLES
        );
        if (formatSamples && formatSamples.length > 0) {
          maxForFormat = Math.max(...formatSamples);
        } else {
          maxForFormat = 0;
        }
      } catch {
        maxForFormat = renderer.extensions.has('EXT_color_buffer_float')
          ? renderer.capabilities.maxSamples
          : 0;
      }
    }
    msaaSamples = Math.min(4, maxForFormat);
  }

  return { isWebGL2, targetType, msaaSamples };
}

/**
 * Creates the pure Three.js r160 HDR Post-Processing pipeline for ABYSSAL STATION IX.
 *
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.Scene} scene
 * @param {THREE.Camera} camera
 * @returns {{ render: () => void, setSize: (w: number, h: number) => void, setBloomStrength: (v: number) => void, setExposure: (v: number) => void, dispose: () => void }}
 */
export function createPostFX(renderer, scene, camera) {
  const { targetType, msaaSamples } = detectRenderCapabilities(renderer);
  const isHDR = targetType === THREE.HalfFloatType;

  // Initial drawing buffer dimensions (accounts for pixelRatio cleanly)
  const _drawSize = new THREE.Vector2();
  renderer.getDrawingBufferSize(_drawSize);
  let curW = Math.max(1, Math.floor(_drawSize.x || 1280));
  let curH = Math.max(1, Math.floor(_drawSize.y || 720));
  let halfW = Math.max(1, Math.floor(curW / 2));
  let halfH = Math.max(1, Math.floor(curH / 2));
  let quarterW = Math.max(1, Math.floor(halfW / 2));
  let quarterH = Math.max(1, Math.floor(halfH / 2));

  const commonOpts = {
    format: THREE.RGBAFormat,
    type: targetType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    generateMipmaps: false,
    stencilBuffer: false,
  };

  // Stage 1: Full-resolution MSAA HDR Scene Render Target
  const sceneRT = new THREE.WebGLRenderTarget(curW, curH, {
    ...commonOpts,
    depthBuffer: true,
    samples: msaaSamples,
  });
  sceneRT.texture.colorSpace = THREE.NoColorSpace;

  // Stage 2 & 3 Mip 1 (1/2 res) Ping-Pong Bloom Buffers
  const bloomHalfA = new THREE.WebGLRenderTarget(halfW, halfH, {
    ...commonOpts,
    depthBuffer: false,
    samples: 0,
  });
  bloomHalfA.texture.colorSpace = THREE.NoColorSpace;

  const bloomHalfB = new THREE.WebGLRenderTarget(halfW, halfH, {
    ...commonOpts,
    depthBuffer: false,
    samples: 0,
  });
  bloomHalfB.texture.colorSpace = THREE.NoColorSpace;

  // Stage 3 Mip 2 (1/4 res) Ping-Pong Bloom Buffers
  const bloomQuarterA = new THREE.WebGLRenderTarget(quarterW, quarterH, {
    ...commonOpts,
    depthBuffer: false,
    samples: 0,
  });
  bloomQuarterA.texture.colorSpace = THREE.NoColorSpace;

  const bloomQuarterB = new THREE.WebGLRenderTarget(quarterW, quarterH, {
    ...commonOpts,
    depthBuffer: false,
    samples: 0,
  });
  bloomQuarterB.texture.colorSpace = THREE.NoColorSpace;

  // Fullscreen pass rig
  const fsGeometry = createFullscreenTriangleGeometry();
  const fsCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const fsScene = new THREE.Scene();

  const initialExposure =
    typeof renderer.toneMappingExposure === 'number' && renderer.toneMappingExposure > 0
      ? renderer.toneMappingExposure
      : 1.05;

  const brightPassMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uInvSrcRes: { value: new THREE.Vector2(1 / curW, 1 / curH) },
      uThreshold: { value: isHDR ? 0.82 : 0.68 },
      uKnee: { value: isHDR ? 0.34 : 0.24 },
      uClampMax: { value: 12.0 },
    },
    vertexShader: FULLSCREEN_VERTEX_SHADER,
    fragmentShader: BRIGHT_PASS_FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    toneMapped: false,
  });

  const blurMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uDirection: { value: new THREE.Vector2(1 / halfW, 0) },
    },
    vertexShader: FULLSCREEN_VERTEX_SHADER,
    fragmentShader: GAUSSIAN_BLUR_FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    toneMapped: false,
  });

  const downsampleMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uInvSrcRes: { value: new THREE.Vector2(1 / halfW, 1 / halfH) },
    },
    vertexShader: FULLSCREEN_VERTEX_SHADER,
    fragmentShader: DOWNSAMPLE_TENT_FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    toneMapped: false,
  });

  const compositeMat = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: null },
      tBloomHalf: { value: null },
      tBloomQuarter: { value: null },
      uInvRes: { value: new THREE.Vector2(1 / curW, 1 / curH) },
      uBloomStrength: { value: 0.48 },
      uExposure: { value: initialExposure },
    },
    vertexShader: FULLSCREEN_VERTEX_SHADER,
    fragmentShader: COMPOSITE_GRADE_FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    toneMapped: false,
  });

  const fsMesh = new THREE.Mesh(fsGeometry, compositeMat);
  fsMesh.frustumCulled = false;
  fsScene.add(fsMesh);

  let disposed = false;

  function resizeDrawingBuffers(drawingW, drawingH) {
    const nextW = Math.max(1, Math.floor(drawingW));
    const nextH = Math.max(1, Math.floor(drawingH));
    if (nextW === curW && nextH === curH) return;

    curW = nextW;
    curH = nextH;
    halfW = Math.max(1, Math.floor(curW / 2));
    halfH = Math.max(1, Math.floor(curH / 2));
    quarterW = Math.max(1, Math.floor(halfW / 2));
    quarterH = Math.max(1, Math.floor(halfH / 2));

    sceneRT.setSize(curW, curH);
    bloomHalfA.setSize(halfW, halfH);
    bloomHalfB.setSize(halfW, halfH);
    bloomQuarterA.setSize(quarterW, quarterH);
    bloomQuarterB.setSize(quarterW, quarterH);

    brightPassMat.uniforms.uInvSrcRes.value.set(1 / curW, 1 / curH);
    downsampleMat.uniforms.uInvSrcRes.value.set(1 / halfW, 1 / halfH);
    compositeMat.uniforms.uInvRes.value.set(1 / curW, 1 / curH);
  }

  function setSize(w, h) {
    if (disposed) return;
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return;
    const dpr = typeof renderer.getPixelRatio === 'function' ? renderer.getPixelRatio() : 1;
    resizeDrawingBuffers(Math.floor(w * dpr), Math.floor(h * dpr));
  }

  function setBloomStrength(v) {
    if (disposed || !Number.isFinite(v)) return;
    compositeMat.uniforms.uBloomStrength.value = Math.max(0, v);
  }

  function setExposure(v) {
    if (disposed || !Number.isFinite(v)) return;
    compositeMat.uniforms.uExposure.value = Math.max(0.05, v);
  }

  function render() {
    if (disposed) return;

    const prevTarget = renderer.getRenderTarget();
    const prevToneMapping = renderer.toneMapping;
    const prevAutoClear = renderer.autoClear;
    const prevShadowAutoUpdate = renderer.shadowMap ? renderer.shadowMap.autoUpdate : false;

    // Auto-sync native drawing buffer resolution if target size or DPR changed
    if (prevTarget) {
      if (
        prevTarget.width > 0 &&
        prevTarget.height > 0 &&
        (prevTarget.width !== curW || prevTarget.height !== curH)
      ) {
        resizeDrawingBuffers(prevTarget.width, prevTarget.height);
      }
    } else {
      renderer.getDrawingBufferSize(_drawSize);
      if (_drawSize.x > 0 && _drawSize.y > 0 && (_drawSize.x !== curW || _drawSize.y !== curH)) {
        resizeDrawingBuffers(_drawSize.x, _drawSize.y);
      }
    }

    try {
      // 1. Main Scene Pass into MSAA HDR target (NoToneMapping preserves HDR values > 1.0)
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.setRenderTarget(sceneRT);
      renderer.autoClear = true;
      renderer.render(scene, camera);

      // Full-screen post passes overwrite every pixel with zero scene lights
      if (renderer.shadowMap) renderer.shadowMap.autoUpdate = false;
      renderer.autoClear = false;

      // 2. Bright-Pass Extraction (Full -> 1/2 res)
      brightPassMat.uniforms.tDiffuse.value = sceneRT.texture;
      fsMesh.material = brightPassMat;
      renderer.setRenderTarget(bloomHalfA);
      renderer.render(fsScene, fsCamera);

      // 3. Mip 1 (1/2 res) Separable 9-Tap Gaussian Blur: H (subtle anamorphic bias) -> V
      blurMat.uniforms.tDiffuse.value = bloomHalfA.texture;
      blurMat.uniforms.uDirection.value.set(1.35 / halfW, 0.0);
      fsMesh.material = blurMat;
      renderer.setRenderTarget(bloomHalfB);
      renderer.render(fsScene, fsCamera);

      blurMat.uniforms.tDiffuse.value = bloomHalfB.texture;
      blurMat.uniforms.uDirection.value.set(0.0, 1.15 / halfH);
      renderer.setRenderTarget(bloomHalfA);
      renderer.render(fsScene, fsCamera);

      // 4. Downsample (1/2 -> 1/4 res) via smooth 4-tap tent filter
      downsampleMat.uniforms.tDiffuse.value = bloomHalfA.texture;
      fsMesh.material = downsampleMat;
      renderer.setRenderTarget(bloomQuarterA);
      renderer.render(fsScene, fsCamera);

      // 5. Mip 2 (1/4 res) Progressive Multi-Pass Separable 9-Tap Gaussian Blur:
      //    Pass A (tight smooth pre-filter) + Pass B (wide resolution-scaled underwater halation)
      //    Guarantees creamy, banding-free, proportional cinema glow at both 1080p and 4K.
      const resScale = Math.max(0.85, Math.min(2.0, curH / 1080));

      blurMat.uniforms.tDiffuse.value = bloomQuarterA.texture;
      blurMat.uniforms.uDirection.value.set(1.45 / quarterW, 0.0);
      fsMesh.material = blurMat;
      renderer.setRenderTarget(bloomQuarterB);
      renderer.render(fsScene, fsCamera);

      blurMat.uniforms.tDiffuse.value = bloomQuarterB.texture;
      blurMat.uniforms.uDirection.value.set(0.0, 1.35 / quarterH);
      renderer.setRenderTarget(bloomQuarterA);
      renderer.render(fsScene, fsCamera);

      blurMat.uniforms.tDiffuse.value = bloomQuarterA.texture;
      blurMat.uniforms.uDirection.value.set((2.45 * resScale) / quarterW, 0.0);
      renderer.setRenderTarget(bloomQuarterB);
      renderer.render(fsScene, fsCamera);

      blurMat.uniforms.tDiffuse.value = bloomQuarterB.texture;
      blurMat.uniforms.uDirection.value.set(0.0, (1.95 * resScale) / quarterH);
      renderer.setRenderTarget(bloomQuarterA);
      renderer.render(fsScene, fsCamera);

      // 6. Final Composite, ACES Filmic Tone Mapping, Underwater Grade & sRGB Output
      compositeMat.uniforms.tScene.value = sceneRT.texture;
      compositeMat.uniforms.tBloomHalf.value = bloomHalfA.texture;
      compositeMat.uniforms.tBloomQuarter.value = bloomQuarterA.texture;
      fsMesh.material = compositeMat;
      renderer.setRenderTarget(prevTarget);
      renderer.render(fsScene, fsCamera);
    } finally {
      // Strictly restore renderer state so zero WebGL state leaks across frames
      if (renderer.shadowMap) renderer.shadowMap.autoUpdate = prevShadowAutoUpdate;
      renderer.autoClear = prevAutoClear;
      renderer.toneMapping = prevToneMapping;
      renderer.setRenderTarget(prevTarget);
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;

    sceneRT.dispose();
    bloomHalfA.dispose();
    bloomHalfB.dispose();
    bloomQuarterA.dispose();
    bloomQuarterB.dispose();

    fsGeometry.dispose();
    brightPassMat.dispose();
    blurMat.dispose();
    downsampleMat.dispose();
    compositeMat.dispose();
  }

  return {
    render,
    setSize,
    setBloomStrength,
    setExposure,
    dispose,
  };
}
