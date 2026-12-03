/** Shared PBR materials + patched shaders (windows, roads, district plates). Node-safe (no DOM). */
import * as THREE from 'three';
import { HEX } from './palette';

export interface LitUniform {
  value: number;
}

function std(color: number, rough = 0.7, metal = 0.0, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
}

export type MatKey =
  | 'concrete' | 'concreteWarm' | 'paleStone' | 'steel' | 'steelDark' | 'whiteShell' | 'terracotta' | 'glass' | 'red'
  | 'coral' | 'stripeRed' | 'stripeWhite' | 'pipeTeal' | 'pipeOrange' | 'water' | 'gold' | 'asphalt' | 'grass'
  | 'copper' | 'lampPost' | 'windowDark' | 'yellow' | 'truckOrange' | 'truckWhite' | 'tire' | 'fence' | 'sand' | 'steam' | 'pad';

export function createSharedMaterials(): Record<MatKey, THREE.MeshStandardMaterial> {
  return {
    concrete: std(0xe3d8c4, 0.88),
    concreteWarm: std(0xefd9b6, 0.85),
    paleStone: std(0xf3ead8, 0.8),
    steel: std(0xc3d0d3, 0.4, 0.65),
    steelDark: std(0x8296a0, 0.45, 0.6),
    whiteShell: std(0xfaf4ea, 0.55),
    terracotta: std(0xcf7650, 0.8),
    glass: std(0x56b9c6, 0.12, 0.35),
    red: std(0xe0483f, 0.55),
    coral: std(0xff5e62, 0.5, 0, { emissive: 0xff5e62, emissiveIntensity: 0.12 }),
    stripeRed: std(0xe5473d, 0.6),
    stripeWhite: std(0xfdf7ee, 0.6),
    pipeTeal: std(0x2fb3c2, 0.35, 0.3),
    pipeOrange: std(0xff9a4a, 0.4, 0.25),
    water: std(0x35cfe0, 0.08, 0.1),
    gold: std(0xffc94a, 0.35, 0.5),
    asphalt: std(0x6a6662, 0.95),
    grass: std(0x93c95a, 0.95),
    copper: std(0x59c9b5, 0.45, 0.4),
    lampPost: std(0xd8e0e2, 0.5, 0.5),
    windowDark: std(0x2f8f9c, 0.15, 0.3),
    yellow: std(0xffd447, 0.5),
    truckOrange: std(0xff8a3d, 0.45, 0.1),
    truckWhite: std(0xfff8ec, 0.5),
    tire: std(0x4b4b4b, 0.9),
    fence: std(0xd5dcdc, 0.5, 0.5),
    sand: std(0xefd9a6, 0.95),
    steam: std(0xffffff, 1, 0, { transparent: true, opacity: 0.55, depthWrite: false }),
    pad: std(0xdcd2bd, 0.95),
  };
}

const HASH_GLSL = /* glsl */ `
float ccHash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
`;

export interface BuildingMat {
  readonly material: THREE.MeshStandardMaterial;
  /** 0..1 fraction of windows lit (per material -> per district / hospital). */
  readonly lit: LitUniform;
  readonly warm: { value: THREE.Color };
}

/**
 * Standard material whose walls get a procedural window grid in WORLD space (axis-aligned buildings)
 * with warm emissive panes controlled by `lit`. Works instanced or not. Roofs/ground floor stay plain.
 */
export function makeBuildingMaterial(base = 0xffffff, glass = 0x2f93a3, cellW = 0.78, cellH = 0.66): BuildingMat {
  const lit: LitUniform = { value: 1 };
  const warm = { value: new THREE.Color(0xffc45e) };
  const material = new THREE.MeshStandardMaterial({ color: base, roughness: 0.55, metalness: 0.06 });
  material.customProgramCacheKey = () => 'cc-building-v1';
  material.onBeforeCompile = (sh) => {
    sh.uniforms['uLit'] = lit;
    sh.uniforms['uWarm'] = warm;
    sh.uniforms['uGlass'] = { value: new THREE.Color(glass) };
    sh.uniforms['uCell'] = { value: new THREE.Vector2(cellW, cellH) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; varying float vSeed;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 ccP = vec4(transformed, 1.0);
        vec3 ccN = objectNormal;
        #ifdef USE_INSTANCING
          ccP = instanceMatrix * ccP; ccN = mat3(instanceMatrix) * ccN;
          vSeed = instanceMatrix[3].x * 0.173 + instanceMatrix[3].z * 0.311;
        #else
          vSeed = 0.0;
        #endif
        vWP = (modelMatrix * ccP).xyz; vWN = normalize(mat3(modelMatrix) * ccN);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWP; varying vec3 vWN; varying float vSeed;
        uniform float uLit; uniform vec3 uWarm; uniform vec3 uGlass; uniform vec2 uCell;
        ${HASH_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 ccWinEm = vec3(0.0);
        {
          vec3 n = normalize(vWN);
          float side = step(abs(n.y), 0.5) * step(0.7, vWP.y);
          float useX = step(abs(n.z), abs(n.x));
          float u = mix(vWP.x, vWP.z, useX);
          vec2 cell = vec2(u / uCell.x, vWP.y / uCell.y);
          vec2 f = fract(cell);
          vec2 id = floor(cell) + vSeed;
          float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.22, f.y) * step(f.y, 0.78);
          float fw = max(fwidth(cell.x), fwidth(cell.y));
          win = mix(win, 0.5, smoothstep(0.3, 0.7, fw));
          win *= side;
          float h = ccHash(id);
          float litOn = step(h, uLit) * step(0.1, ccHash(id + 7.7));
          diffuseColor.rgb *= mix(0.58, 1.0, clamp(uLit * 1.15, 0.0, 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, uGlass, win * 0.88);
          ccWinEm = uWarm * win * litOn * 1.25 * (1.0 - smoothstep(0.3, 0.7, fw) * 0.3);
        }`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += ccWinEm;');
  };
  return { material, lit, warm };
}

/** Road ribbon material: asphalt + dashed centre line + edge lines (uv.x = metres along, uv.y = 0..1 across). */
export function makeRoadMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0x9a9084, roughness: 0.92, metalness: 0 });
  m.polygonOffset = true;
  m.polygonOffsetFactor = -2;
  m.polygonOffsetUnits = -2;
  m.customProgramCacheKey = () => 'cc-road-v1';
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRu;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vRu = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRu;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float v = vRu.y;
          float edge = step(v, 0.045) + step(0.955, v);
          float dash = step(abs(v - 0.5), 0.014) * step(fract(vRu.x / 5.0), 0.55);
          float lane = (step(abs(v - 0.27), 0.006) + step(abs(v - 0.73), 0.006)) * step(fract(vRu.x / 3.0), 0.5) * 0.55;
          float curb = step(v, 0.012) + step(0.988, v);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.99, 0.97, 0.9), clamp(edge * 0.85 + lane, 0.0, 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.82, 0.28), dash);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.82, 0.74), curb);
        }`,
      );
  };
  return m;
}

/** District ground plate: pavement with an asphalt street grid matching the building lot grid. */
export function makePlateMaterial(cell: number, streetFrac: number, ox: number, oz: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xeedcb6, roughness: 0.9 });
  m.customProgramCacheKey = () => 'cc-plate-v1';
  m.onBeforeCompile = (sh) => {
    sh.uniforms['uGrid'] = { value: new THREE.Vector4(cell, streetFrac, ox, oz) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp; uniform vec4 uGrid;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 q = (vWp.xz - uGrid.zw) / uGrid.x;
          vec2 f = fract(q + 0.5);
          float sx = step(0.5 - uGrid.y * 0.5, abs(f.x - 0.5));
          float sz = step(0.5 - uGrid.y * 0.5, abs(f.y - 0.5));
          float street = max(sx, sz);
          float dash = sx * (1.0 - sz) * step(0.485, abs(f.x - 0.5)) * step(fract(q.y * 1.5), 0.5)
                     + sz * (1.0 - sx) * step(0.485, abs(f.y - 0.5)) * step(fract(q.x * 1.5), 0.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.47, 0.42, 0.37), street);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.85, 0.35), dash * 0.8);
        }`,
      );
  };
  return m;
}

/** Glow-style ShaderMaterial helper: no lighting, premultiplied-ish alpha, sRGB output, no fog, no tonemap. */
export function glowMaterial(vert: string, frag: string, uniforms: Record<string, THREE.IUniform>, opts: { additive?: boolean; side?: THREE.Side } = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vert,
    fragmentShader: frag.replace(/\}\s*$/, '#include <colorspace_fragment>\n}'),
    transparent: true,
    depthWrite: false,
    blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: opts.side ?? THREE.FrontSide,
    toneMapped: false,
    fog: false,
  });
}

export { HEX };
