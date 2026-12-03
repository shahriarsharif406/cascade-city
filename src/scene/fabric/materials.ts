/**
 * Town fabric materials. Every fabric material shares ONE uniform set: `uDist[i]` = lit fraction (0..1) of district i
 * (driven from the district node views), `uCasc` = cascade-focus (desaturates the town a touch so infrastructure pops),
 * `uTime`. No per-building JS updates ever happen: the blackout wave is a 16-float uniform change.
 */
import * as THREE from 'three';
import { MAX_DIST } from './plan';

export interface FabricUniforms {
  uDist: { value: Float32Array };
  uCasc: { value: number };
  uTime: { value: number };
}
export function createFabricUniforms(): FabricUniforms {
  return { uDist: { value: new Float32Array(MAX_DIST).fill(1) }, uCasc: { value: 0 }, uTime: { value: 0 } };
}

const COMMON = /* glsl */ `
uniform float uDist[${MAX_DIST}]; uniform float uCasc; uniform float uTime;
float ccH(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 S(vec3 c){ return c * c; }
vec3 ccGrade(vec3 c, float lit){
  float lum = dot(c, vec3(0.3, 0.59, 0.11));
  c = mix(vec3(lum), c, 1.0 - 0.5 * (1.0 - lit) - 0.22 * uCasc);
  return c * (1.0 - 0.09 * uCasc) * mix(0.6, 1.0, smoothstep(0.0, 0.55, lit));
}
`;

// ---------------------------------------------------------------- facades
export function makeFacadeMaterial(U: FabricUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.0 });
  m.customProgramCacheKey = () => 'cc-facade-v2';
  m.onBeforeCompile = (sh) => {
    sh.uniforms['uDist'] = U.uDist;
    sh.uniforms['uCasc'] = U.uCasc;
    sh.uniforms['uTime'] = U.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aInfo; flat varying vec4 vInfo; varying vec3 vLP; varying vec3 vLN; flat varying vec3 vSz;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 ccSz = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vLP = position * ccSz + vec3(0.0, ccSz.y * 0.5, 0.0);
        vLN = normal; vSz = ccSz; vInfo = aInfo;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nflat varying vec4 vInfo; varying vec3 vLP; varying vec3 vLN; flat varying vec3 vSz;\n${COMMON}`)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        vec3 ccEm = vec3(0.0);
        {
          vec3 n = normalize(vLN);
          float zf = step(0.5, abs(n.z));
          float vert = step(abs(n.y), 0.5);
          float front = step(0.5, n.z);
          float y = vLP.y;
          float H = vSz.y;
          float faceW = mix(vSz.z, vSz.x, zf);
          float u = mix(vLP.z, vLP.x, zf) + faceW * 0.5;
          float st = vInfo.y;
          float seed = vInfo.w;
          float lit = uDist[int(vInfo.x + 0.5)];
          float isBalc = step(0.5, st) * step(st, 1.5);
          float isShop = step(1.5, st) * step(st, 2.5);
          float isTimb = step(2.5, st) * step(st, 3.5);
          float isModern = step(4.5, st) * step(st, 5.5);
          float isChurch = step(5.5, st) * step(st, 6.5);
          float isStone = step(3.5, st) * step(st, 4.5) + step(6.5, st);
          float gh = mix(2.0, 3.4, isChurch);
          float bayW = mix(1.55, 2.7, isChurch);
          float bays = max(1.0, floor(faceW / bayW + 0.5));
          float bw = faceW / bays;
          float bu = u / bw; float bi = floor(bu); float fu = bu - bi;
          float fy = (y - gh) / mix(1.5, 1.5, isModern); float fl = floor(fy); float ffy = fy - fl;
          float upper = step(0.0, fy) * step(y, H - 0.5) * vert;
          float dx = abs(fu - 0.5) * bw;
          float dy = abs(ffy - 0.5) * 1.5;
          float winW = mix(0.30, 0.6, isModern);
          float winH = mix(0.47, 0.56, isModern);
          float inWin = step(dx, winW) * step(dy + 0.04, winH) * upper * (1.0 - isChurch);
          // ground floor: door in the middle bay, shop windows or plain windows elsewhere
          float gf = step(y, gh) * vert;
          float doorBay = step(abs(bi - floor(bays * 0.5)), 0.5);
          float gdx = dx;
          float gwin = gf * (1.0 - doorBay) * step(gdx, mix(0.34, 0.62, isShop)) * step(mix(0.62, 0.42, isShop), y) * step(y, mix(1.7, 1.86, isShop)) * (1.0 - isChurch);
          float door = gf * doorBay * step(gdx, 0.42) * step(y, 1.72) * (1.0 - isChurch) * front;
          gwin *= mix(0.65, 1.0, front);
          // church: tall arched windows
          float cw = isChurch * vert * step(gh - 0.2, y);
          float cdx = dx;
          float cy0 = gh + 0.4;
          float cH = max(2.0, H * 0.5);
          float arch = step(length(vec2(cdx, y - (cy0 + cH))), 0.34);
          float church = cw * step(cdx, 0.34) * (step(cy0, y) * step(y, cy0 + cH) + arch);
          church *= step(y, H - 1.2);
          float winAll = clamp(inWin + gwin + church, 0.0, 1.0);
          // frames, shutters, balconies
          float frm = (1.0 - winAll) * upper * step(dx, winW + 0.07) * step(dy, winH + 0.07) * (1.0 - isChurch);
          float shutOn = step(0.5, fract(seed * 0.37 + 0.11)) * (1.0 - isModern) * (1.0 - isTimb) * (1.0 - isStone * 0.6);
          float shut = (1.0 - winAll) * (1.0 - frm) * upper * step(winW, dx) * step(dx, winW + 0.19) * step(dy + 0.04, winH) * shutOn;
          float rail = isBalc * upper * step(0.8, fy) * step(dx, 0.52) * (step(abs(ffy * 1.5 - 0.31), 0.035) + step(ffy * 1.5, 0.3) * step(0.1, ffy * 1.5) * step(fract(u / 0.2), 0.28));
          // timber framing
          float beam = isTimb * upper * clamp(step(ffy, 0.07) + step(0.93, ffy) + step(fu, 0.05) + step(0.95, fu) + step(abs(fu - ffy), 0.04) * step(0.5, ccH(vec2(bi, fl) + seed)), 0.0, 1.0);
          // stone courses
          float crs = y / 0.34;
          float joint = isStone * vert * clamp(step(fract(crs), 0.07) + step(fract((u + step(0.5, fract(floor(crs) * 0.5)) * 0.3) / 0.62), 0.05), 0.0, 1.0);
          // cornice, plinth, quoins
          float cornice = step(H - 0.42, y) * vert;
          float coShade = step(H - 0.56, y) * step(y, H - 0.42) * vert;
          float plinth = step(y, 0.34) * vert;
          float quoin = vert * (1.0 - isModern) * clamp(step(u, 0.2) + step(faceW - 0.2, u), 0.0, 1.0) * step(0.5, fract(y / 0.9));
          // detail LOD: fade fine structure into its average colour at distance
          float fw = max(fwidth(u / bw), fwidth(fy));
          float det = 1.0 - smoothstep(0.32, 0.8, fw);
          float fine = 1.0 - smoothstep(0.035, 0.1, max(fwidth(u), fwidth(y)));
          vec3 wall = diffuseColor.rgb;
          vec3 col = wall;
          col = mix(col, col * 0.86, joint * fine);
          col = mix(col, mix(col, vec3(1.0, 0.97, 0.9), 0.5), quoin * 0.55 * fine);
          col = mix(col, vec3(1.0, 0.96, 0.88), cornice * 0.6);
          col = mix(col, col * 0.6, coShade * 0.5 * det);
          col = mix(col, S(vec3(0.55, 0.52, 0.5)), plinth * 0.55);
          col = mix(col, S(vec3(0.97, 0.94, 0.88)), frm * det);
          float hs = ccH(vec2(bi, seed));
          vec3 shCol = hs < 0.33 ? S(vec3(0.24, 0.62, 0.45)) : hs < 0.66 ? S(vec3(0.24, 0.52, 0.78)) : S(vec3(0.78, 0.33, 0.24));
          col = mix(col, shCol, shut * det);
          col = mix(col, S(vec3(0.40, 0.25, 0.15)), clamp(beam, 0.0, 1.0) * fine);
          col = mix(col, S(vec3(0.20, 0.22, 0.25)), clamp(rail, 0.0, 1.0) * fine);
          col = mix(col, S(vec3(0.46, 0.30, 0.20)), door * det);
          // glass
          float h1 = ccH(vec2(bi * 1.7 + seed, fl * 3.1 + seed * 0.7 + gf * 5.0));
          float on = step(h1, lit * 0.8) * step(0.07, ccH(vec2(bi + 3.3, fl + seed)));
          float shopOn = gf * isShop * front;
          on = max(on, step(h1, lit * 0.95) * shopOn);
          float cover = mix(0.24, clamp(winAll, 0.0, 1.0), det);
          float litAvg = mix(0.8 * lit * 0.85, on, det);
          vec3 glassOff = S(vec3(0.24, 0.5, 0.56));
          vec3 glassOn = S(vec3(0.95, 0.78, 0.48));
          col = mix(col, mix(glassOff, glassOn, on * 0.5 * det), cover);
          diffuseColor.rgb = ccGrade(col, lit);
          ccEm = vec3(1.0, 0.74, 0.34) * cover * litAvg * 1.5 + diffuseColor.rgb * 0.13;
        }`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += ccEm;');
  };
  return m;
}

// ---------------------------------------------------------------- roofs (and gable ends / dormers / chimneys)
export function makeRoofMaterial(U: FabricUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.0 });
  m.customProgramCacheKey = () => 'cc-roof-v2';
  m.onBeforeCompile = (sh) => {
    sh.uniforms['uDist'] = U.uDist;
    sh.uniforms['uCasc'] = U.uCasc;
    sh.uniforms['uTime'] = U.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aInfo; attribute vec3 aWall; attribute float aMix; flat varying vec4 vInfo; flat varying vec3 vWallC; flat varying float vMix; varying vec3 vWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInfo = aInfo; vWallC = aWall; vMix = aMix; vWp = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nflat varying vec4 vInfo; flat varying vec3 vWallC; flat varying float vMix; varying vec3 vWp;\n${COMMON}`)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        vec3 ccEm = vec3(0.0);
        {
          float lit = uDist[int(vInfo.x + 0.5)];
          vec3 col = diffuseColor.rgb;
          float course = fract(vWp.y * 2.4);
          float fwv = fwidth(vWp.y * 2.4);
          float tile = mix(0.84 + 0.16 * smoothstep(0.0, 0.14, course), 0.92, smoothstep(0.35, 0.9, fwv));
          col *= tile;
          if (vMix > 3.5) col = S(vec3(0.74, 0.72, 0.68));
          else if (vMix > 2.5) {
            col = S(vec3(0.26, 0.5, 0.56));
            float on = step(ccH(vWp.xz * 3.1), lit * 0.8);
            col = mix(col, S(vec3(0.95, 0.78, 0.48)), on * 0.5);
            ccEm = vec3(1.0, 0.74, 0.34) * on * 1.1;
          }
          else if (vMix > 1.5) col = S(vec3(0.70, 0.36, 0.26)) * (0.85 + 0.3 * ccH(floor(vWp.xz * 2.0)));
          else if (vMix > 0.5) col = vWallC;
          diffuseColor.rgb = ccGrade(col, mix(lit, 1.0, 0.5));
          ccEm += diffuseColor.rgb * 0.16;
        }`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += ccEm;');
  };
  return m;
}

// ---------------------------------------------------------------- paving (streets, sidewalks, squares, lawns, promenades, water)
export function makePavingMaterial(U: FabricUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0 });
  m.customProgramCacheKey = () => 'cc-paving-v2';
  m.polygonOffset = true;
  m.polygonOffsetFactor = -1;
  m.polygonOffsetUnits = -1;
  m.onBeforeCompile = (sh) => {
    sh.uniforms['uDist'] = U.uDist;
    sh.uniforms['uCasc'] = U.uCasc;
    sh.uniforms['uTime'] = U.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aKind; attribute float aTint; flat varying float vKind; flat varying float vTint; varying vec3 vWp; varying vec2 vUv2;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = aKind; vTint = aTint; vWp = (modelMatrix * vec4(position, 1.0)).xyz; vUv2 = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nflat varying float vKind; flat varying float vTint; varying vec3 vWp; varying vec2 vUv2;\n${COMMON}`)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        {
          int k = int(vKind + 0.5);
          vec2 p = vWp.xz;
          float fw = max(fwidth(p.x), fwidth(p.y));
          vec3 c = S(vec3(0.60, 0.55, 0.49));
          if (k == 0) {
            c = S(vec3(0.84, 0.74, 0.62)) * (0.92 + 0.16 * ccH(floor(p * 2.6)));
            c *= 1.0 + 0.12 * (vTint - 0.5);
          } else if (k == 1 || k == 10) {
            float row = floor(p.y / 0.46);
            vec2 cell = vec2(p.x / 0.58 + mod(row, 2.0) * 0.5, p.y / 0.46);
            vec2 id = floor(cell); vec2 f = fract(cell);
            float h = ccH(id + vTint * 3.0);
            vec3 stone = mix(S(vec3(0.70, 0.64, 0.57)), S(vec3(0.86, 0.78, 0.64)), h);
            float g = smoothstep(0.0, 0.12, f.x) * smoothstep(1.0, 0.88, f.x) * smoothstep(0.0, 0.16, f.y) * smoothstep(1.0, 0.84, f.y);
            vec3 cc = mix(S(vec3(0.44, 0.40, 0.36)), stone, g);
            c = mix(cc, S(vec3(0.70, 0.64, 0.56)), smoothstep(0.16, 0.45, fw));
          } else if (k == 2) {
            vec2 f = fract(p / 1.1);
            float g = smoothstep(0.0, 0.03, f.x) * smoothstep(0.0, 0.03, f.y);
            c = mix(S(vec3(0.72, 0.66, 0.56)), S(vec3(0.92, 0.85, 0.72)) * (0.95 + 0.08 * ccH(floor(p / 1.1))), mix(g, 0.8, smoothstep(0.15, 0.4, fw)));
          } else if (k == 3) {
            vec2 q = vec2(p.x + p.y, p.x - p.y) / 1.35;
            vec2 id = floor(q); vec2 f = fract(q);
            float h = ccH(id);
            vec3 t = h < 0.34 ? S(vec3(0.88, 0.80, 0.64)) : h < 0.68 ? S(vec3(0.82, 0.66, 0.50)) : S(vec3(0.92, 0.88, 0.76));
            float g = smoothstep(0.0, 0.05, f.x) * smoothstep(1.0, 0.95, f.x) * smoothstep(0.0, 0.05, f.y) * smoothstep(1.0, 0.95, f.y);
            c = mix(S(vec3(0.5, 0.45, 0.4)), t, mix(g, 0.85, smoothstep(0.15, 0.45, fw)));
          } else if (k == 4) {
            float nz = ccH(floor(p * 1.7)) * 0.5 + ccH(floor(p * 0.45)) * 0.5;
            c = mix(S(vec3(0.38, 0.70, 0.24)), S(vec3(0.60, 0.82, 0.34)), nz);
            float fl = step(0.955, ccH(floor(p * 2.3))) * (1.0 - smoothstep(0.2, 0.5, fw));
            vec3 fc = ccH(floor(p * 2.3) + 4.0) < 0.5 ? S(vec3(1.0, 0.85, 0.3)) : S(vec3(1.0, 0.95, 0.95));
            c = mix(c, fc, fl);
          } else if (k == 5) {
            vec2 f = fract(p / vec2(2.0, 1.1));
            float g = smoothstep(0.0, 0.03, f.x) * smoothstep(0.0, 0.05, f.y);
            c = mix(S(vec3(0.7, 0.64, 0.55)), S(vec3(0.92, 0.85, 0.72)) * (0.94 + 0.1 * ccH(floor(p / vec2(2.0, 1.1)))), mix(g, 0.85, smoothstep(0.15, 0.4, fw)));
          } else if (k == 6) {
            float s = step(0.5, fract(vUv2.y * 5.0 + 0.0));
            c = mix(S(vec3(0.46, 0.44, 0.43)), S(vec3(0.98, 0.97, 0.93)), s);
          } else if (k == 7) {
            c = S(vec3(0.97, 0.96, 0.92));
          } else if (k == 8) {
            c = S(vec3(1.0, 0.82, 0.28));
          } else if (k == 9) {
            c = S(vec3(0.86, 0.80, 0.70));
          } else if (k == 11) {
            float w = 0.5 + 0.5 * sin(p.x * 3.1 + uTime * 2.2) * sin(p.y * 2.7 - uTime * 1.9);
            c = mix(S(vec3(0.18, 0.7, 0.8)), S(vec3(0.72, 0.95, 0.98)), w * 0.55);
          }
          diffuseColor.rgb = ccGrade(c, 1.0);
        }`,
      );
  };
  return m;
}

// ---------------------------------------------------------------- street lamps (district-dimmed)
export function makeLampMaterial(U: FabricUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.3 });
  m.customProgramCacheKey = () => 'cc-lamp-v2';
  m.onBeforeCompile = (sh) => {
    sh.uniforms['uDist'] = U.uDist;
    sh.uniforms['uCasc'] = U.uCasc;
    sh.uniforms['uTime'] = U.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aInfo; attribute float aLamp; flat varying float vLit; varying float vLampMask;\nuniform float uDist[' + MAX_DIST + '];')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit = uDist[int(aInfo.x + 0.5)]; vLampMask = aLamp;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nflat varying float vLit; varying float vLampMask;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(1.0, 0.72, 0.3) * vLampMask * (0.05 + 1.5 * vLit);')
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.85, 0.5) * (0.12 + 0.88 * vLit), vLampMask);');
  };
  return m;
}

// ---------------------------------------------------------------- masonry (bridges, quays, fountains, stadium, station): vertex colours + stone courses
export function makeMasonryMaterial(U: FabricUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.86, metalness: 0.0 });
  m.customProgramCacheKey = () => 'cc-masonry-v2';
  m.onBeforeCompile = (sh) => {
    sh.uniforms['uDist'] = U.uDist;
    sh.uniforms['uCasc'] = U.uCasc;
    sh.uniforms['uTime'] = U.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(position, 1.0)).xyz; vWn = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWp; varying vec3 vWn;\n${COMMON}`)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        {
          float vert = step(abs(vWn.y), 0.6);
          float crs = vWp.y / 0.5;
          float along = vWp.x * 0.83 + vWp.z * 0.56;
          float j = clamp(step(fract(crs), 0.06) + step(fract((along + step(0.5, fract(floor(crs) * 0.5)) * 0.5) / 1.0), 0.04), 0.0, 1.0);
          float fw = max(fwidth(crs), 0.0);
          j *= vert * (1.0 - smoothstep(0.3, 0.8, fw));
          float v = 0.93 + 0.14 * ccH(vec2(floor(crs), floor((along) / 1.0)));
          diffuseColor.rgb *= mix(1.0, 0.8, j) * mix(1.0, v, vert * (1.0 - smoothstep(0.3, 0.8, fw)));
          diffuseColor.rgb = ccGrade(diffuseColor.rgb, 1.0);
        }`,
      );
  };
  return m;
}
