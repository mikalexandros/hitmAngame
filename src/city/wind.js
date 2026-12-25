// THE WIND. One wind for the whole street: a light breeze with gusts that travel down the avenue (toward +z) at 9 m/s.
// It is a pure function of the shared clock, the same in JS and in the shaders, so cloth, leaves, steam and paper answer
// the same gust, each with its own weight and a moment later than the thing before it.
import * as THREE from 'three';
import { paint } from '../style.js';
import { Builder } from '../kit.js';

const TAU = Math.PI * 2, SPEED = 9, PA = 23, PB = 37, PC = 11;
const kz = (P) => TAU / (SPEED * P);
const turn = (t, P) => ((((t / P) % 1) + 1) % 1) * TAU;

/** uWind: the three slow phases, and a quick one (period 2 s) for fluttering. */
export const WIND = { uWind: { value: new THREE.Vector4() } };

/** How hard it blows at (x, z): about .16 in the lulls, 1 at the height of a gust. */
export function gust(x, z, t) {
  const s = .5 * Math.sin(turn(t, PA) - z * kz(PA)) + .35 * Math.sin(turn(t, PB) - z * kz(PB) + 1.3 + x * .02) + .25 * Math.sin(turn(t, PC) - z * kz(PC) + 2.1);
  const k = Math.max(0, Math.min(1, (s - .2) / .7)); return .16 + .84 * k * k * (3 - 2 * k);
}
export const WIND_GLSL = /* glsl */`
uniform vec4 uWind;
float windAt(vec2 p){
  float s=.5*sin(uWind.x-p.y*${kz(PA).toFixed(6)})+.35*sin(uWind.y-p.y*${kz(PB).toFixed(6)}+1.3+p.x*.02)+.25*sin(uWind.z-p.y*${kz(PC).toFixed(6)}+2.1);
  return .16+.84*smoothstep(.2,.9,s); }
`;

const running = new WeakSet();
/** Keeps the shaders' clock. Every module that uses the wind calls it; it starts once per street. */
export function startWind(ctx) {
  if (running.has(ctx)) return; running.add(ctx);
  ctx.tick((t) => { WIND.uWind.value.set(turn(t, PA), turn(t, PB), turn(t, PC), turn(t, 2)); });
}

function moving(key, head, body) {
  const m = paint(), first = m.onBeforeCompile;
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (s) => {
    first(s); Object.assign(s.uniforms, WIND);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${head}\n${WIND_GLSL}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${body}`);
  };
  return m;
}
let cloth = null, green = null;
/** For things drawn in street coordinates. Attribute sw = [metres it leans in a full gust, metres it flutters, phase, heading of its open face]. */
export const clothMat = () => cloth || (cloth = moving('paintCloth', 'attribute vec4 sw;', `
{ float g=windAt(transformed.xz), a=sw.x*g*(.80+.20*sin(uWind.w+sw.z)), f=sw.y*(.30+.70*g)*sin(uWind.w*3.+sw.z);
  transformed+=vec3(.22,-.12,.96)*a+vec3(sin(sw.w)*.95,.25,cos(sw.w)*.95)*f; }`));
/** For instanced plants: everything above the pot leans, the more the higher, and the leaf tips tremble. */
export const plantMat = () => green || (green = moving('paintPlant', '', `
#ifdef USE_INSTANCING
{ mat3 im=mat3(instanceMatrix); vec3 o=instanceMatrix[3].xyz; float up=max(0.,transformed.y-.60), g=windAt(o.xz), ph=o.x*1.7+o.z*2.3, r=length(transformed.xz);
  float a=.15*up*sqrt(up)*g*(.75+.25*sin(uWind.w+ph)), f=min(.013,up*.05)*(.25+.75*g)*sin(uWind.w*3.+ph+transformed.x*7.+transformed.z*9.)*min(1.,r*4.);
  vec3 d=vec3(.22*a+f*.6,-.25*a*a-abs(f)*.3,a+f); transformed+=(d*im)/dot(im[0],im[0]); }
#endif`));

/** Collects soft things and hands them over as a few meshes that lean and flutter in the shader. */
export class Soft {
  constructor(ctx, name) { this.ctx = ctx; this.name = name; this.groups = new Map(); startWind(ctx); }
  /** Draws fn(b) in the frame M (a Matrix4, e.g. b.M). weight(x, y, z), in that same frame, gives [lean, flutter, phase]. */
  draw(M, fn, weight) {
    const e = M.elements, k = `${Math.floor((e[14] + 280) / 160)}${e[12] < 0 ? 'w' : 'e'}`; let g = this.groups.get(k); if (!g) this.groups.set(k, g = { b: new Builder(), w: [] });
    const b = g.b, from = b.count, back = new THREE.Matrix4().copy(M).invert(), v = new THREE.Vector3(), ph = e[12] * 1.7 + e[14] * 2.3, face = Math.atan2(e[8], e[10]);
    b.pushM(M); fn(b); b.pop();
    for (let i = from; i < b.count; i++) { v.set(b.P.a[i * 3], b.P.a[i * 3 + 1], b.P.a[i * 3 + 2]).applyMatrix4(back); const [a, f, p = 0] = weight(v.x, v.y, v.z); g.w.push(a, f, (ph + p) % TAU, face); }
  }
  done({ cast = true } = {}) {
    for (const [k, { b, w }] of this.groups) {
      if (!b.count) continue; const g = b.geometry(); g.setAttribute('sw', new THREE.Float32BufferAttribute(w, 4));
      const m = new THREE.Mesh(g, clothMat()); m.name = `${this.name}-${k}`; m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false; this.ctx.scene.add(m);
    }
    this.groups.clear();
  }
}
