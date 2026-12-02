/** Sky dome (palette-faithful gradient, sun glow, drifting golden clouds), lights, fog. Node-safe. */
import * as THREE from 'three';
import type { LightingPreset } from '../contracts';

export interface LightingSpec {
  readonly elevationDeg: number;
  readonly azimuthDeg: number;
  readonly top: number;
  readonly horizon: number;
  readonly sunColor: number;
  readonly sunIntensity: number;
  readonly hemiSky: number;
  readonly hemiGround: number;
  readonly hemiIntensity: number;
  readonly exposure: number;
  readonly fog: number;
}
export const LIGHTING: Readonly<Record<LightingPreset, LightingSpec>> = {
  golden_hour: { elevationDeg: 17, azimuthDeg: 215, top: 0x2f9fe8, horizon: 0xffd9a6, sunColor: 0xffc27d, sunIntensity: 3.6, hemiSky: 0x9fd8ff, hemiGround: 0xe8c99a, hemiIntensity: 1.25, exposure: 0.74, fog: 0xf2dcbc },
  day: { elevationDeg: 52, azimuthDeg: 215, top: 0x37a8ef, horizon: 0xcdeeff, sunColor: 0xfff0d8, sunIntensity: 3.2, hemiSky: 0xbfe6ff, hemiGround: 0xdfe8c8, hemiIntensity: 1.3, exposure: 0.78, fog: 0xd7efff },
};

/** Fog range in multiples of the city extent: light aerial haze only on the far hills. */
const FOG_NEAR = 2.6;
const FOG_FAR = 7.5;

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.99999; }`;
const SKY_FRAG = /* glsl */ `
varying vec3 vDir;
uniform vec3 uTop, uHorizon, uSunDir, uSunCol; uniform float uTime;
float h21(vec2 p){ p = fract(p * vec2(233.34, 851.73)); p += dot(p, p + 23.45); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += vn(p) * a; p *= 2.03; a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vDir);
  float y = max(d.y, 0.0);
  // warm haze band hugging the horizon, then a quick climb into clear blue (not all peach)
  vec3 mid = mix(uTop, vec3(0.62, 0.84, 0.96), 0.55);
  float t1 = smoothstep(0.0, 0.11, y);
  float t2 = smoothstep(0.08, 0.5, y);
  vec3 col = mix(mix(uHorizon, mid, t1), uTop, t2);
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunCol * (pow(sd, 5.0) * 0.28 + pow(sd, 40.0) * 0.4 + pow(sd, 1400.0) * 3.0);
  // clouds
  if (d.y > 0.015) {
    vec2 p = d.xz / (d.y + 0.22) * 1.35 + vec2(uTime * 0.012, uTime * 0.004);
    float c = smoothstep(0.58, 0.8, fbm(p));
    float lit = 0.55 + 0.45 * pow(sd, 3.0);
    vec3 cc = mix(vec3(1.0, 0.88, 0.72), vec3(1.0, 0.99, 0.96), lit);
    float fade = smoothstep(0.015, 0.2, d.y);
    col = mix(col, cc, c * 0.8 * fade);
  }
  if (d.y <= 0.0) col = mix(uHorizon, uHorizon * 0.97, clamp(-d.y * 4.0, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export interface SkyRig {
  readonly dome: THREE.Mesh;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly fog: THREE.Fog;
  readonly sunDir: THREE.Vector3;
  readonly spec: () => LightingSpec;
  setPreset(p: LightingPreset): void;
  fitShadow(extent: number, mapSize: number, enabled: boolean): void;
  update(time: number): void;
  dispose(): void;
}

export function createSky(preset: LightingPreset, extent: number): SkyRig {
  let spec = LIGHTING[preset];
  const sunDir = new THREE.Vector3();
  const uniforms = {
    uTop: { value: new THREE.Color(spec.top) },
    uHorizon: { value: new THREE.Color(spec.horizon) },
    uSunDir: { value: sunDir },
    uSunCol: { value: new THREE.Color(spec.sunColor) },
    uTime: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  dome.scale.setScalar(900);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  dome.name = 'sky';
  const sun = new THREE.DirectionalLight(spec.sunColor, spec.sunIntensity);
  sun.name = 'sun';
  sun.castShadow = true;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  const hemi = new THREE.HemisphereLight(spec.hemiSky, spec.hemiGround, spec.hemiIntensity);
  const fog = new THREE.Fog(spec.fog, extent * FOG_NEAR, extent * FOG_FAR);
  let ext = extent;

  const apply = () => {
    const el = (spec.elevationDeg * Math.PI) / 180, az = (spec.azimuthDeg * Math.PI) / 180;
    sunDir.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
    sun.position.copy(sunDir).multiplyScalar(ext * 3);
    sun.target.position.set(0, 0, 0);
    sun.color.setHex(spec.sunColor);
    sun.intensity = spec.sunIntensity;
    hemi.color.setHex(spec.hemiSky);
    hemi.groundColor.setHex(spec.hemiGround);
    hemi.intensity = spec.hemiIntensity;
    fog.color.setHex(spec.fog);
    (uniforms.uTop.value as THREE.Color).setHex(spec.top);
    (uniforms.uHorizon.value as THREE.Color).setHex(spec.horizon);
    (uniforms.uSunCol.value as THREE.Color).setHex(spec.sunColor);
  };
  apply();
  return {
    dome, sun, hemi, fog, sunDir,
    spec: () => spec,
    setPreset(p) {
      spec = LIGHTING[p];
      apply();
    },
    fitShadow(extentNow, mapSize, enabled) {
      ext = extentNow;
      sun.castShadow = enabled;
      const c = sun.shadow.camera;
      const s = extentNow * 1.3;
      c.left = -s; c.right = s; c.top = s; c.bottom = -s;
      c.near = 1;
      c.far = extentNow * 7;
      c.updateProjectionMatrix();
      sun.shadow.mapSize.set(mapSize, mapSize);
      sun.shadow.map?.dispose();
      (sun.shadow as THREE.LightShadow).map = null;
      sun.position.copy(sunDir).multiplyScalar(extentNow * 3);
      fog.near = extentNow * FOG_NEAR;
      fog.far = extentNow * FOG_FAR;
    },
    update(time) {
      uniforms.uTime.value = time;
    },
    dispose() {
      dome.geometry.dispose();
      mat.dispose();
      sun.shadow.map?.dispose();
    },
  };
}
