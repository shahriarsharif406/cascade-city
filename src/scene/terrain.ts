/** Ground (vertex-coloured, river-carved, hills), animated river water, road ribbons, parks. */
import * as THREE from 'three';
import type { CityGraph, Vec2 } from '../contracts';
import { ROAD_HALF_WIDTH, WATER_LEVEL, fbm, smoothstep, type TerrainField } from './layout';
import { makeRoadMaterial } from './materials';
import { deriveSeed } from '../contracts';

const SHORE = new THREE.Color(0xf1dca8);
const GRASS_A = new THREE.Color(0x96b95a);
const GRASS_B = new THREE.Color(0x6ea152);
const PARK = new THREE.Color(0x63b455);
const HILL = new THREE.Color(0x78b058);
const DRY = new THREE.Color(0xc9c878);
const MEADOW_LIGHT = new THREE.Color(0xb7d46a);
const MEADOW_DEEP = new THREE.Color(0x5e9a48);
const BANK_LUSH = new THREE.Color(0x4fa35a);
const HILL_TOP = new THREE.Color(0xa7c25f);
const TOWN_EARTH = new THREE.Color(0xd2c29c);
const ROCK = new THREE.Color(0xb9a58a);
const SNOW = new THREE.Color(0xf7f2e8);
const TMP = new THREE.Color();

const GROUND_FARM_GLSL = /* glsl */ `
float ccFh(vec2 p){ p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 19.19); return fract(p.x * p.y); }
`;

/** Ground material: vertex colours + crisp per-fragment farmland patchwork where aFarm > 0. */
function groundMaterial(seed: number): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  const ang = ((seed % 360) * Math.PI) / 180;
  mat.customProgramCacheKey = () => 'cc-ground-v2';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms['uFarmRot'] = { value: new THREE.Vector2(Math.cos(ang), Math.sin(ang)) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aFarm; varying float vFarm; varying vec2 vGW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFarm = aFarm; vGW = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uFarmRot; varying float vFarm; varying vec2 vGW;' + GROUND_FARM_GLSL)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (vFarm > 0.01) {
          vec2 q = vec2(vGW.x * uFarmRot.x - vGW.y * uFarmRot.y, vGW.x * uFarmRot.y + vGW.y * uFarmRot.x);
          vec2 sz = vec2(38.0, 24.0);
          vec2 cell = floor(q / sz);
          float h = ccFh(cell);
          vec3 c = h < 0.24 ? vec3(0.86, 0.74, 0.36) : h < 0.46 ? vec3(0.62, 0.80, 0.34) : h < 0.64 ? vec3(0.40, 0.66, 0.30) : h < 0.80 ? vec3(0.80, 0.62, 0.36) : vec3(0.72, 0.84, 0.42);
          c = pow(c, vec3(2.2));
          vec2 f = fract(q / sz);
          float border = smoothstep(0.0, 0.035, f.x) * smoothstep(1.0, 0.965, f.x) * smoothstep(0.0, 0.055, f.y) * smoothstep(1.0, 0.945, f.y);
          float rows = 0.9 + 0.1 * sin((h > 0.5 ? q.x : q.y) * 2.1 + h * 6.0);
          c *= rows;
          c = mix(pow(vec3(0.30, 0.52, 0.24), vec3(2.2)), c, border);
          diffuseColor.rgb = mix(diffuseColor.rgb, c, clamp(vFarm, 0.0, 1.0));
        }`,
      );
  };
  return mat;
}

export interface TerrainResult {
  readonly group: THREE.Group;
  readonly waterUniforms: Record<string, THREE.IUniform>;
  /** Resampled road polylines (arc-length ordered) for traffic. */
  readonly roads: readonly (readonly Vec2[])[];
  dispose(): void;
}

export function buildGround(city: CityGraph, field: TerrainField, segments: number, built?: (x: number, z: number) => boolean): THREE.Mesh {
  const size = city.extent * 6.4;
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes['position'] as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const farm = new Float32Array(pos.count);
  const parks = city.terrain.parks;
  const seed = city.seed;
  const fseed = deriveSeed(city.seed, 'forest');
  const E = city.extent;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = field.heightAt(x, z);
    pos.setY(i, h);
    const n = fbm(x * 0.014, z * 0.014, seed + 3, 3) * 0.7 + fbm(x * 0.13, z * 0.13, seed + 9, 2) * 0.3;
    TMP.copy(GRASS_A).lerp(GRASS_B, n);
    const r = Math.hypot(x, z);
    TMP.lerp(DRY, (1 - smoothstep(0, city.extent * 1.1, r)) * 0.35 * (0.4 + n));
    // meadow patches: light sunlit meadows and deeper green hollows
    const m = fbm(x * 0.006 + 7.3, z * 0.006 - 2.1, seed + 41, 3);
    TMP.lerp(MEADOW_LIGHT, smoothstep(0.55, 0.72, m) * 0.55);
    TMP.lerp(MEADOW_DEEP, smoothstep(0.42, 0.28, m) * 0.45);
    for (const p of parks) {
      const d = Math.hypot(x - p.center.x, z - p.center.z);
      const k = 1 - smoothstep(p.radius * 0.8, p.radius * 1.05, d);
      if (k > 0) TMP.lerp(PARK, k * 0.9);
    }
    const hill = smoothstep(2, 40, h);
    TMP.lerp(HILL, hill * 0.6);
    TMP.lerp(HILL_TOP, smoothstep(26, 48, h) * 0.5);
    let riverD = 1e9;
    if (field.riverPoly.length) {
      const d = (riverD = field.riverDist(x, z));
      const lush = (1 - smoothstep(field.waterHalf + 5, field.waterHalf + 26, d)) * smoothstep(field.waterHalf + 2, field.waterHalf + 7, d);
      TMP.lerp(BANK_LUSH, lush * 0.7);
      const shore = 1 - smoothstep(field.waterHalf - 1, field.waterHalf + 6, d);
      TMP.lerp(SHORE, shore);
    }
    // farmland patchwork outside the city, away from forest, river, steep hills and the depot area
    {
      const ring = smoothstep(E * 1.12, E * 1.4, r) * (1 - smoothstep(E * 2.7, E * 3.1, r));
      const open = 1 - smoothstep(0.38, 0.48, fbm(x * 0.012, z * 0.012, fseed, 2));
      const flat = 1 - smoothstep(22, 34, h);
      const awayRiver = smoothstep(field.waterHalf + 14, field.waterHalf + 30, riverD);
      const patch = smoothstep(0.4, 0.52, fbm(x * 0.008 + 3.1, z * 0.008, seed + 77, 2));
      farm[i] = ring * open * flat * awayRiver * patch;
    }
    // under the town: warm paved earth instead of meadow (any gap between lots reads as yard / lane, not field)
    if (built && built(x, z)) TMP.lerp(TOWN_EARTH, 0.78);
    // mountains: bare rock above the tree line, snow caps on the highest peaks
    TMP.lerp(ROCK, smoothstep(44, 70, h) * 0.85);
    TMP.lerp(SNOW, smoothstep(78, 96, h));
    colors[i * 3] = TMP.r;
    colors[i * 3 + 1] = TMP.g;
    colors[i * 3 + 2] = TMP.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aFarm', new THREE.BufferAttribute(farm, 1));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, groundMaterial(seed));
  mesh.receiveShadow = true;
  mesh.name = 'ground';
  return mesh;
}

/** Ribbon along a polyline: uv.x = arc length (world units), uv.y = 0..1 across. */
export function ribbon(poly: readonly Vec2[], halfWidth: number, y: number, uvScale = 1): THREE.BufferGeometry {
  const n = poly.length;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const p = poly[i]!;
    const a = poly[Math.max(0, i - 1)]!, b = poly[Math.min(n - 1, i + 1)]!;
    let dx = b.x - a.x, dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    if (i > 0) acc += Math.hypot(p.x - poly[i - 1]!.x, p.z - poly[i - 1]!.z);
    const nx = -dz, nz = dx;
    pos.push(p.x + nx * halfWidth, y, p.z + nz * halfWidth, p.x - nx * halfWidth, y, p.z - nz * halfWidth);
    uv.push(acc * uvScale, 1, acc * uvScale, 0);
    if (i < n - 1) {
      const k = i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Resample polyline at ~constant spacing. */
export function resample(poly: readonly Vec2[], step: number): Vec2[] {
  const out: Vec2[] = [];
  if (poly.length === 0) return out;
  let carry = 0;
  out.push({ x: poly[0]!.x, z: poly[0]!.z });
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i]!, b = poly[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    let d = step - carry;
    while (d <= len) {
      const t = d / len;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      d += step;
    }
    carry = len - (d - step);
  }
  return out;
}

const WATER_VERT = /* glsl */ `
varying vec3 vW; varying vec2 vUv;
#include <fog_pars_vertex>
void main(){
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const WATER_FRAG = /* glsl */ `
varying vec3 vW; varying vec2 vUv;
uniform float uTime, uEdge; uniform vec3 uSunDir, uSunCol, uDeep, uShallow, uSkyTop, uSkyHor;
#include <fog_pars_fragment>
vec2 wave(vec2 p, vec2 d, float f, float s, float a){ float ph = dot(d, p) * f + uTime * s; return d * cos(ph) * a * f; }
void main(){
  vec2 p = vW.xz;
  p += vec2(sin(p.y * 0.07 + uTime * 0.25), cos(p.x * 0.09 + uTime * 0.2)) * 4.0;
  vec2 g = vec2(0.0);
  g += wave(p, normalize(vec2(1.0, 0.35)), 0.5, 0.9, 0.16);
  g += wave(p, normalize(vec2(-0.4, 1.0)), 0.9, 1.3, 0.12);
  g += wave(p, normalize(vec2(0.7, -0.8)), 1.7, 1.9, 0.09);
  g += wave(p, normalize(vec2(-1.0, -0.2)), 3.1, 2.7, 0.06);
  float dcam = length(cameraPosition - vW);
  float flt = 1.0 / (1.0 + dcam * dcam / 14000.0);
  vec3 N = normalize(vec3(-g.x * 0.9 * flt, 1.0, -g.y * 0.9 * flt));
  vec3 V = normalize(cameraPosition - vW);
  float fres = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(uSkyHor, uSkyTop, clamp(pow(max(R.y, 0.0), 0.55), 0.0, 1.0));
  float sunSpec = pow(max(dot(R, normalize(uSunDir)), 0.0), 220.0);
  float edge = abs(vUv.y - 0.5) * 2.0;
  float depth = smoothstep(uEdge - 0.25, 0.0, edge);
  vec3 body = mix(uShallow, uDeep, depth);
  vec3 col = mix(body, sky, clamp(fres * 1.15, 0.0, 1.0));
  col += uSunCol * sunSpec * 2.2;
  float sheen = pow(max(dot(R, normalize(uSunDir)), 0.0), 12.0) * 0.18;
  col += uSunCol * sheen;
  float foamLine = smoothstep(uEdge - 0.09, uEdge - 0.01, edge);
  float n = 0.5 + 0.5 * sin(p.x * 1.7 + uTime * 0.8) * sin(p.y * 1.3 - uTime * 0.6);
  col = mix(col, vec3(1.0, 0.98, 0.93), foamLine * (0.35 + 0.4 * n));
  float alpha = mix(0.93, 1.0, depth);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export function buildTerrain(city: CityGraph, field: TerrainField, segments: number, built?: (x: number, z: number) => boolean): TerrainResult {
  const group = new THREE.Group();
  group.name = 'terrain';
  group.add(buildGround(city, field, segments, built));
  const waterUniforms: Record<string, THREE.IUniform> = {};
  const disposables: { dispose(): void }[] = [];

  if (field.riverPoly.length > 1) {
    const half = field.waterHalf * 1.18;
    const geo = ribbon(field.riverPoly, half, WATER_LEVEL, 1);
    const uni = THREE.UniformsUtils.merge([
      THREE.UniformsLib['fog']!,
      {
        uTime: { value: 0 }, uEdge: { value: field.waterHalf / half },
        uSunDir: { value: new THREE.Vector3(0.4, 0.3, 0.6) }, uSunCol: { value: new THREE.Color(0xffd39a) },
        uDeep: { value: new THREE.Color(0x0d93ad) }, uShallow: { value: new THREE.Color(0x4fd9d2) },
        uSkyTop: { value: new THREE.Color(0x6fc9f2) }, uSkyHor: { value: new THREE.Color(0xffd9a8) },
      },
    ]);
    Object.assign(waterUniforms, uni);
    const mat = new THREE.ShaderMaterial({ uniforms: uni, vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, transparent: true, fog: true, depthWrite: true });
    const water = new THREE.Mesh(geo, mat);
    water.name = 'water';
    water.renderOrder = 1;
    group.add(water);
    disposables.push(geo, mat);
  }

  // road ribbons
  const roadMat = makeRoadMaterial();
  disposables.push(roadMat);
  const roads: Vec2[][] = [];
  for (const poly of field.roadPolys) {
    const geo = ribbon(poly, ROAD_HALF_WIDTH, 0.16, 1);
    const m = new THREE.Mesh(geo, roadMat);
    m.receiveShadow = true;
    m.name = 'road';
    group.add(m);
    disposables.push(geo);
    roads.push(resample(poly, 3));
  }
  return {
    group,
    waterUniforms,
    roads,
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.name === 'ground') {
          m.geometry.dispose();
          (m.material as THREE.Material).dispose();
        }
      });
      for (const d of disposables) d.dispose();
    },
  };
}
