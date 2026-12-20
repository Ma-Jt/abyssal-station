import * as THREE from 'three';
import { PALETTE } from './config.js';

/**
 * Custom GLSL Shaders for ABYSSAL STATION IX:
 * 1. Abyssal Deep-Water Column Sky Dome (darkening vertical ocean gradient, zero sunlight)
 * 2. Volumetric Underwater Searchlight Cone (soft Fresnel + depth + drifting turbidity wisps)
 * 3. Expanding 3D Acoustic Sonar Pulse Dome/Ring
 * 4. Underwater Scattered Floodlight Pool & Caustic Floor Shimmer
 */

export function createAbyssalDomeMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uZenithColor: { value: new THREE.Color(PALETTE.waterZenith) },
      uMidColor: { value: new THREE.Color(PALETTE.waterMid) },
      uHorizonColor: { value: new THREE.Color(PALETTE.waterHorizon) },
      uAbyssBottom: { value: new THREE.Color(0x01060b) },
      uScatterBoost: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uZenithColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uAbyssBottom;
      uniform float uScatterBoost;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float y = d.y;

        // Vertical water-column gradient: subtle cyan scatter near station horizon,
        // darkening smoothly to deep ocean navy and pitch-black zenith above.
        vec3 col;
        if (y >= 0.0) {
          float t1 = smoothstep(0.0, 0.36, y);
          float t2 = smoothstep(0.28, 0.88, y);
          col = mix(uHorizonColor * uScatterBoost, uMidColor, t1);
          col = mix(col, uZenithColor, t2);
        } else {
          float tb = smoothstep(0.0, -0.45, y);
          col = mix(uHorizonColor * uScatterBoost, uAbyssBottom, tb);
        }

        // Very subtle drifting deep-sea water-column striations / scattering currents
        float angle = atan(d.z, d.x);
        float drift = noise(vec2(angle * 3.5 + uTime * 0.025, y * 6.0 - uTime * 0.04));
        float band = smoothstep(-0.15, 0.25, y) * (1.0 - smoothstep(0.25, 0.72, y));
        col += vec3(0.012, 0.042, 0.062) * drift * band * uScatterBoost;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Volumetric Searchlight Beam Cone Shader
 * Geometry convention: CylinderGeometry(topRadius, bottomRadius, length, 28, 1, true)
 * shifted so apex/emitter is at local Y = 0 and beam projects along local +Y (or -Y).
 * We standardize on: emitter at local Z = 0, beam projects along +Z (rotateX(+PI/2) on cylinder).
 * So vUv.y = 1 at emitter (small end), vUv.y = 0 at far end (wide end).
 */
export function createVolumetricBeamMaterial({
  color = PALETTE.searchlightBeam,
  opacity = 0.26,
  power = 2.0,
} = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uPower: { value: power },
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPos = viewMatrix * worldPos;
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uPower;
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vWorldPos;

      float hash3(vec3 p) {
        return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
      }
      float noise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float n000 = hash3(i);
        float n100 = hash3(i + vec3(1.0, 0.0, 0.0));
        float n010 = hash3(i + vec3(0.0, 1.0, 0.0));
        float n110 = hash3(i + vec3(1.0, 1.0, 0.0));
        float n001 = hash3(i + vec3(0.0, 0.0, 1.0));
        float n101 = hash3(i + vec3(1.0, 0.0, 1.0));
        float n011 = hash3(i + vec3(0.0, 1.0, 1.0));
        float n111 = hash3(i + vec3(1.0, 1.0, 1.0));
        return mix(
          mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
          mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
          f.z
        );
      }

      void main() {
        vec3 viewDir = normalize(vViewPos);
        // Soft silhouette fade so cone edges never look hard/polygonal (NaN-safe on Metal)
        float fresnel = max(abs(dot(normalize(vNormalView), viewDir)), 1e-4);
        float edgeFade = pow(clamp(fresnel, 1e-4, 1.0), uPower);

        // Axial fade: bright near lens (vUv.y = 1), smoothly dissipating into abyss (vUv.y = 0)
        float along = clamp(vUv.y, 0.0, 1.0);
        float axialFade =
          pow(max(along, 1e-4), 1.65) *
          smoothstep(0.03, 0.22, along) *
          (1.0 - smoothstep(0.95, 1.0, along) * 0.28);

        // Animated suspended seabed particulate shimmer inside the volumetric light cone
        float turb = noise3(vWorldPos * 0.28 + vec3(uTime * 0.09, -uTime * 0.16, uTime * 0.06));
        float wisps = 0.80 + 0.30 * turb;

        // Slightly hotter cool-white core near emitter, transitioning to cyan scatter outward
        vec3 col = mix(uColor, vec3(0.88, 0.98, 1.0), pow(max(along, 1e-4), 2.2) * 0.52);

        float alpha = edgeFade * axialFade * wisps * uOpacity * uIntensity;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });
}

/**
 * Helper to create an oriented volumetric light cone mesh projecting along +Z from local origin.
 */
export function createVolumetricBeamMesh({
  topRadius = 0.18,
  bottomRadius = 3.2,
  length = 18.0,
  color = PALETTE.searchlightBeam,
  opacity = 0.24,
  power = 2.1,
} = {}) {
  const geo = new THREE.CylinderGeometry(topRadius, bottomRadius, length, 28, 1, true);
  // Shift along Y so top (emitter) is at Y = 0 and far end is at Y = -length
  geo.translate(0, -length * 0.5, 0);
  // Rotate so -Y maps to +Z (standard lookAt / forward direction)
  geo.rotateX(-Math.PI / 2);
  const mat = createVolumetricBeamMaterial({ color, opacity, power });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 6;
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Underwater Expanding Acoustic Sonar Pulse Ring / Dome Shader
 */
export function createSonarPulseMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uProgress: { value: 0 }, // 0 -> 1
      uColor: { value: new THREE.Color(PALETTE.sonarCyan) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      varying vec2 vUv;
      void main() {
        vLocalPos = position;
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform vec3 uColor;
      varying vec3 vLocalPos;
      varying vec2 vUv;

      void main() {
        float fadeOut = 1.0 - smoothstep(0.55, 1.0, uProgress);
        float fadeIn = smoothstep(0.0, 0.07, uProgress);
        vec3 n = normalize(vLocalPos);
        float elev = abs(n.y);
        // Sleek, razor-thin equatorial leading wave + subtle tactical scan contour (never washes out base!)
        float equatorRing = smoothstep(0.08, 0.0, elev);
        float upperWave = smoothstep(0.028, 0.0, abs(elev - 0.36)) * 0.22;
        float fineGrid = smoothstep(0.985, 0.997, abs(sin(atan(n.z, n.x) * 12.0))) * 0.075 * (1.0 - elev);
        float shellWhisper = (1.0 - smoothstep(0.0, 0.72, elev)) * 0.032;
        float alpha = (equatorRing * 0.34 + upperWave + fineGrid + shellWhisper) * fadeIn * fadeOut;
        gl_FragColor = vec4(uColor * (0.92 + equatorRing * 0.42), alpha);
      }
    `,
  });
}

/**
 * Animated Underwater Caustic / Floodlight Ground Scatter Pool Shader
 * Placed gently above lit engineering pads & excavation pit floor to simulate
 * light refracted & scattered through turbid deep-sea water!
 */
export function createCausticPoolMaterial({ color = 0x5cc9e8, opacity = 0.22 } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uIntensity: { value: 1.0 },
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
      uniform float uIntensity;
      varying vec2 vUv;

      float causticPattern(vec2 p, float t) {
        vec2 a = p * 5.2 + vec2(t * 0.24, -t * 0.18);
        vec2 b = p * 7.6 + vec2(-t * 0.21, t * 0.27);
        float v = sin(a.x + sin(a.y * 1.4 + t * 0.35)) + cos(b.y + cos(b.x * 1.3 - t * 0.28));
        return smoothstep(0.65, 1.85, abs(v));
      }

      void main() {
        vec2 d = vUv * 2.0 - 1.0;
        float radial = 1.0 - smoothstep(0.15, 1.0, length(d));
        float c = 0.55 + 0.45 * causticPattern(vUv, uTime);
        float alpha = radial * radial * c * uOpacity * uIntensity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}
