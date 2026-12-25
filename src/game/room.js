// LIGHT AND ACTORS FOR INTERIORS. Everything below the street is lit here: soft lamps with shaped cones, soft shadows from
// tables and people, board-marked concrete, polish, damp floors that really mirror the room, and visible light in the air.
//
//   interior({ lamps:[{pos,color,power,range,dir,cone,size}], origin, ambient, ambientPower, skin, ... }) -> ShaderMaterial
//     pos      [x,y,z] or Vector3. Counted from `origin` (the interior's own position). Leave origin out to give world positions.
//     color    hex. power = brightness at about one metre. range = metres where it has faded to nothing.
//     dir,cone where a shaded lamp points, and its half angle in radians. cone 0 = shines all round.
//     size     how big the bulb is in metres; bigger = softer shadows.
//     material.uniforms.lamps.value[i] stays live: .pos (Vector3) .color (Color) .power .range .dir (Vector3) .cone. Always 6 entries.
//     like     another interior() material: shares every light and shadow with it (one change moves both).
//     slabs    [{x,y,z,w,d}] up to 8 flat things that throw a soft shadow (table tops). figures = how many people can (uniforms.figures.value[i] = Vector4(x, feet y, z, height), height 0 = nobody).
//     map      texture on `uv`, multiplied with the vertex colour. uniforms.pic.value = Vector4(blur, greyness, lift, -).
//     floor    true for one flat floor at local y 0; hand its mesh to mirrorFloor().
//   Works on normal Builder geometry. Extra meanings of Builder glow: CONCRETE = poured concrete, WOOD = worn wood, RUSTY = worn painted steel.
import * as THREE from 'three';
import * as CROWD from '../crowd.js';
import { U, PAL } from '../style.js';
import { pushBox, pushCap, rigOf } from '../body.js';

export const CONCRETE = -1, WOOD = -2, RUSTY = -3;
const MAX = 6;
const v3 = (a) => (a.isVector3 ? a.clone() : new THREE.Vector3(a[0], a[1], a[2]));
const lampOf = ({ pos = [0, 0, 0], color = PAL.lamp, power = 0, range = 8, dir = [0, -1, 0], cone = 0, size = .10 } = {}) =>
  ({ pos: v3(pos), color: new THREE.Color(color), power, range, dir: v3(dir || [0, -1, 0]).normalize(), cone: cone || 0, size });

/** Noise shared by every shader in here. */
export const NOISE = /* glsl */`
float rHash(vec2 p){ p=fract(p*vec2(123.34,345.45)); p+=dot(p,p+34.345); return fract(p.x*p.y); }
float rNoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(rHash(i),rHash(i+vec2(1,0)),f.x),mix(rHash(i+vec2(0,1)),rHash(i+vec2(1,1)),f.x),f.y); }
`;
/** Baked-animation skinning, same attributes as crowd.js. Use: mat4 m = rSkin();
 *  aR = where the pose that is fading out stands, seen from the new one: x, z, sine and cosine of the turn. */
export const SKIN = /* glsl */`
uniform highp sampler2D uBones; attribute vec4 aSkin; attribute vec4 aSkin2; attribute vec4 aA; attribute vec4 aB; attribute vec4 aR;
mat4 rRoot(vec4 r){ return mat4(r.w,0.,-r.z,0., 0.,1.,0.,0., r.z,0.,r.w,0., r.x,0.,r.y,1.); }
mat4 rBone(float b,float row){ int r=int(row+.5), x=int(b+.5)*3+(r%4)*(textureSize(uBones,0).x/4), y=r/4;
  return transpose(mat4(texelFetch(uBones,ivec2(x,y),0),texelFetch(uBones,ivec2(x+1,y),0),texelFetch(uBones,ivec2(x+2,y),0),vec4(0.,0.,0.,1.))); }
mat4 rPose(float b,vec4 a){ return rBone(b,a.x)*(1.-a.z)+rBone(b,a.y)*a.z; }
mat4 rClip(vec4 a){ mat4 m=rPose(aSkin.x,a)*aSkin.z; if(aSkin.w>.001) m+=rPose(aSkin.y,a)*aSkin.w; if(aSkin2.x>.001) m+=rPose(aSkin2.z,a)*aSkin2.x; if(aSkin2.y>.001) m+=rPose(aSkin2.w,a)*aSkin2.y; return m; }
mat4 rSkin(){ mat4 m=rClip(aA); if(aA.w>.001) m=m*(1.-aA.w)+rRoot(aR)*rClip(aB)*aA.w; return m; }
`;

const VERT = /* glsl */`
attribute vec2 fx; varying vec2 vFx; varying vec3 vW; varying vec3 vN; varying vec3 vC; varying vec2 vUv2;
#ifdef FLOOR
uniform mat4 uMirrorM; varying vec4 vMir;
#endif
#ifdef SKINNED
${SKIN}
#endif
void main(){
  vec4 p=vec4(position,1.); vec3 n=normal;
#ifdef SKINNED
  mat4 m=rSkin(); p=vec4((m*p).xyz,1.); n=mat3(m)*n;
#endif
#ifdef USE_INSTANCING
  p=instanceMatrix*p; n=mat3(instanceMatrix)*n;
#endif
  p=modelMatrix*p; vW=p.xyz; vN=mat3(modelMatrix)*n; vC=color.rgb; vFx=fx;
#ifdef PIC
  vUv2=uv;
#else
  vUv2=vec2(0.);
#endif
#ifdef FLOOR
  vMir=uMirrorM*p;
#endif
  gl_Position=projectionMatrix*viewMatrix*p;
}`;

// Soft shadows shared with the projected picture in bunker.js. p and L are counted from the interior's origin.
export const SHADE = /* glsl */`
#if SLABS > 0
uniform vec4 slabs[SLABS]; uniform float slabY[SLABS];
#endif
#if FIGS > 0
uniform vec4 figures[FIGS];
#endif
float shade(vec3 p, vec3 D, float size){
  float o=1.;
#if SLABS > 0
  float dy=abs(D.y)<1e-3?1e-3:D.y;
  for(int i=0;i<SLABS;i++){
    float k=(slabY[i]-p.y)/dy; if(k<=.001||k>=1.) continue;
    vec2 e=abs(p.xz+D.xz*k-slabs[i].xy)-slabs[i].zw; float sd=length(max(e,0.))+min(max(e.x,e.y),0.), w=.012+size*k*1.6;
    o*=smoothstep(-w,w,sd);
  }
#endif
#if FIGS > 0
  for(int i=0;i<FIGS;i++){
    vec4 f=figures[i]; if(f.w<.1) continue;
    vec2 c=f.xz-p.xz; float s=clamp(dot(c,D.xz)/max(dot(D.xz,D.xz),1e-4),0.,1.), y=p.y+D.y*s;
    float ex=max(y-(f.y+f.w-.12),0.), r=mix(.23,.105,smoothstep(.77,.86,(y-f.y)/f.w)), q=length(vec2(length(c-D.xz*s),ex));
    o*=smoothstep(r*.62,r*1.18+size*s*1.8,q);
  }
#endif
  return o;
}
`;

const FRAG = /* glsl */`
struct Lamp { vec3 pos; vec3 color; float power; float range; vec3 dir; float cone; float size; };
uniform Lamp lamps[${MAX}]; uniform vec3 uOrigin; uniform vec3 ambient; uniform float ambientPower; uniform float glow; uniform float haze;
varying vec2 vFx; varying vec3 vW; varying vec3 vN; varying vec3 vC; varying vec2 vUv2;
#ifdef PIC
uniform sampler2D map; uniform vec4 pic;
#endif
#ifdef FLOOR
uniform sampler2D uMirror; varying vec4 vMir;
#endif
${NOISE}
${SHADE}
void main(){
  vec3 n=normalize(vN);
#ifdef DOUBLE_SIDED
  n*=gl_FrontFacing?1.:-1.;
#endif
  vec3 p=vW-uOrigin, V=cameraPosition-vW; float dist=length(V); V/=dist;
  vec3 alb=vC; float g=vFx.y, kind=vFx.x, fine=1.-smoothstep(3.,11.,dist);
#ifdef PIC
  vec3 px=texture2D(map,vUv2,pic.x).rgb;
  if(pic.x>.5){ vec2 b=vec2(.0035,.006)*pic.x; px=(px*2.+texture2D(map,vUv2+b,pic.x).rgb+texture2D(map,vUv2-b,pic.x).rgb+texture2D(map,vUv2+vec2(b.x,-b.y),pic.x).rgb+texture2D(map,vUv2-vec2(b.x,-b.y),pic.x).rgb)/6.; }
  px=mix(px,vec3(dot(px,vec3(.3,.6,.1))),pic.y); alb*=pow(px,vec3(.85))*(1.-pic.z)+pic.z;
#endif
  if(kind<-.5&&kind>-1.5){
    // Poured concrete: grain left by the boards, a few pores, slow stains that run down.
    bool end=abs(n.z)>.7; vec2 q=end?vec2(p.y*1.4,p.x*21.):vec2(p.z*1.4,(p.x*.7+p.y)*21.);
    float grain=rNoise(q)*.6+rNoise(q*vec2(2.7,3.1)+5.)*.4;
    vec2 s=end?p.xy:(abs(n.x)>abs(n.y)?p.zy:p.zx);
    float cloud=rNoise(s*.7+3.)*.6+rNoise(s*vec2(2.3,.8)+11.)*.4, run=rNoise(vec2((end?p.x:p.z)*2.6,p.y*.35));
    alb*=1.+(grain-.5)*.30*fine+(cloud-.5)*.36-smoothstep(.62,.95,run)*.22;
    alb*=1.-.5*fine*smoothstep(.80,.86,rNoise(s*31.))*smoothstep(.5,.8,rNoise(s*4.1));
    n=normalize(n+(grain-.5)*.07*fine*(end?vec3(1.,0.,0.):vec3(0.,1.,0.)));
  } else if(kind<-1.5&&kind>-2.5){
    // Old wood: grain along x, polished by sleeves where people sit.
    float a=rNoise(vec2(p.x*1.1+p.z*.3,p.z*46.)), b=rNoise(vec2(p.x*3.7,p.z*120.)), wear=rNoise(p.xz*2.3+4.);
    alb*=1.+(a-.5)*.42+(b-.5)*.20*fine+(wear-.5)*.35; g*=.55+.65*wear;
  } else if(kind<-2.5){
    // Painted steel: slightly uneven coat, thin at the edges of time.
    float a=rNoise(p.xy*3.1+p.z*2.7), b=rNoise(vec2(p.x+p.z,p.y)*17.); alb*=1.+(a-.5)*.20+(b-.5)*.08*fine; g*=.75+.5*a;
  }
  float nv=max(dot(n,V),0.), ao=1.;
#ifdef FLOOR
  float wet=smoothstep(.44,.66,rNoise(p.xz*.62+vec2(3.7,1.2))*.68+rNoise(p.xz*2.3)*.32);
  float tone=rNoise(p.xz*1.1+8.)*.5+rNoise(p.xz*vec2(5.,4.)+2.)*.3+rNoise(p.xz*23.)*.2*fine+.1*(1.-fine);
  vec2 jp=(p.xz+vec2(0.,1.05))/vec2(2.15,2.1), jw=fwidth(jp), jf=abs(fract(jp)-.5); float joint=max(smoothstep(.496-jw.x,.498,jf.x),smoothstep(.496-jw.y,.498,jf.y));
  alb*=(.76+.5*tone)*(1.-.34*wet)*(1.-.45*joint); g=.10+.34*wet;
#endif
#if SLABS > 0
  for(int i=0;i<SLABS;i++){ if(p.y<slabY[i]-.03){ vec2 e=abs(p.xz-slabs[i].xy)-slabs[i].zw; float sd=length(max(e,0.))+min(max(e.x,e.y),0.); ao*=mix(.40,1.,smoothstep(-.40,.30,sd)); } }
#endif
#if FIGS > 0
  for(int i=0;i<FIGS;i++){ vec4 f=figures[i]; if(f.w>.1){ vec2 c=p.xz-f.xz; ao*=1.-.60*exp(-dot(c,c)*11.)*(1.-smoothstep(0.,.5,p.y-f.y)); } }
#endif
  float up=n.y*.5+.5;
  vec3 amb=ambient*ambientPower; vec3 col=alb*amb*mix(.55,1.15,up)*ao;
  float fr=pow(1.-nv,4.), ex=exp2(2.5+clamp(g,0.,1.)*7.5);
#ifdef SKINNED
  const float wrap=.34;
#else
  const float wrap=.14;
#endif
  vec3 spec=vec3(0.);
  for(int i=0;i<${MAX};i++){
    if(lamps[i].power<=.0005) continue;
    vec3 D=lamps[i].pos-p; float d2=dot(D,D), d=sqrt(d2); vec3 L=D/max(d,.001);
    float w=clamp(1.-pow(d/lamps[i].range,4.),0.,1.), a=lamps[i].power*w*w/(.35+d2);
    if(lamps[i].cone>.001){ float c=dot(-L,lamps[i].dir), e=cos(lamps[i].cone); a*=mix(.035,1.,smoothstep(e,mix(e,1.,.45),c)); }
    if(a<.0004) continue;
    float nl=dot(n,L), s=shade(p+n*.012,D,lamps[i].size);
    vec3 e=lamps[i].color*a*s;
    col+=alb*e*max((nl+wrap)/(1.+wrap),0.);
    if(g>.004&&nl>0.){ vec3 H=normalize(L+V); spec+=e*pow(max(dot(n,H),0.),ex)*(ex+8.)*.030*g*(.22+.78*pow(1.-max(dot(H,V),0.),4.))*min(nl*4.,1.); }
#ifdef SKINNED
    col+=(alb*.75+.03)*e*pow(1.-nv,3.)*max(.45-dot(L,V)*.75,0.)*max(nl+.55,0.)*1.5; // a lamp behind someone draws their edge
#endif
  }
  if(g>.004){ vec3 R=reflect(-V,n); col=mix(col,amb*mix(.25,1.5,smoothstep(-.3,.7,R.y)),clamp(g*(.10+.75*fr),0.,1.)*.7); }
  col+=spec;
#ifdef FLOOR
  // The room itself in the damp: sharp in puddles, long and soft on the drier concrete.
  vec2 mu=vMir.xy/vMir.w+(vec2(rNoise(p.xz*7.+uTime*.05),rNoise(p.xz*7.+31.-uTime*.04))-.5)*mix(.030,.005,wet); float bl=mix(4.6,.8,wet);
  vec3 mir=texture2D(uMirror,mu,bl).rgb*.4+texture2D(uMirror,mu+vec2(0.,.012+.05*(1.-wet)),bl).rgb*.3+texture2D(uMirror,mu-vec2(0.,.012+.05*(1.-wet)),bl).rgb*.3;
  float F=mix(.05,.55,fr)*mix(.35,1.6,wet)*(1.-joint*.7); col=col*(1.-min(F,.8)*.7)+min(mir,vec3(4.))*min(F,.85);
#endif
  if(kind>0.) col+=vC*kind*glow;
  col=mix(col,amb*.55,1.-exp(-dist*haze));
  gl_FragColor=vec4(col,1.);
}`;

export function interior({ lamps = [], origin = [0, 0, 0], ambient = PAL.slate, ambientPower = .30, skin = null, like = null, slabs = null, figures = 0, map = null, floor = false, haze = .012, side = THREE.FrontSide } = {}) {
  let un;
  if (like) un = { ...like.uniforms };
  else {
    const list = []; for (let i = 0; i < MAX; i++) list.push(lampOf(lamps[i]));
    const sl = (slabs || []).slice(0, 8);
    un = {
      lamps: { value: list }, uOrigin: { value: v3(origin) }, ambient: { value: new THREE.Color(ambient) }, ambientPower: { value: ambientPower }, glow: { value: 1 }, haze: { value: haze }, uTime: U.uTime,
      slabs: { value: sl.map((s) => new THREE.Vector4(s.x, s.z, s.w / 2, s.d / 2)) }, slabY: { value: sl.map((s) => s.y) },
      figures: { value: Array.from({ length: figures }, () => new THREE.Vector4()) },
    };
  }
  delete un.uBones; delete un.map; delete un.pic; delete un.uMirror; delete un.uMirrorM;
  const defines = { SLABS: un.slabs.value.length, FIGS: skin ? 0 : un.figures.value.length };
  if (skin) { un.uBones = { value: skin }; defines.SKINNED = ''; }
  if (map) { un.map = { value: map }; un.pic = { value: new THREE.Vector4(0, 0, 0, 0) }; defines.PIC = ''; }
  if (floor) { un.uMirror = { value: null }; un.uMirrorM = { value: new THREE.Matrix4() }; defines.FLOOR = ''; }
  return new THREE.ShaderMaterial({ uniforms: un, defines, vertexShader: VERT, fragmentShader: 'uniform float uTime;\n' + FRAG, vertexColors: true, side, defaultAttributeValues: { color: [1, 1, 1], uv: [0, 0], aSkin2: [0, 0, 0, 0] } });
}

/** Render `root` through `cam` into a target from inside another render (object.onBeforeRender). Leaves the renderer as it found it. */
export function renderInto(renderer, rt, root, cam) {
  const keep = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
  renderer.setRenderTarget(rt); renderer.state.buffers.depth.setMask(true); renderer.clear(); renderer.render(root, cam);
  renderer.setRenderTarget(keep); renderer.shadowMap.autoUpdate = auto;
}

/** Makes a floor mesh (material from interior({floor:true}), flat at its local y 0) mirror everything in `root`. */
export function mirrorFloor(mesh, root, { low = false } = {}) {
  const S = low ? 384 : 768, rt = new THREE.WebGLRenderTarget(S, Math.round(S * .5625), { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const cam = new THREE.PerspectiveCamera(), flip = new THREE.Matrix4(), turn = new THREE.Matrix4().makeScale(1, -1, 1), bias = new THREE.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1);
  cam.matrixAutoUpdate = false; cam.matrixWorldAutoUpdate = false;
  const u = mesh.material.uniforms; u.uMirror.value = rt.texture; let busy = false;
  mesh.onBeforeRender = (renderer, scene, camera) => {
    if (busy) return; busy = true;
    const h = mesh.matrixWorld.elements[13];
    flip.set(1, 0, 0, 0, 0, -1, 0, 2 * h, 0, 0, 1, 0, 0, 0, 0, 1);
    cam.matrixWorld.multiplyMatrices(flip, camera.matrixWorld).multiply(turn); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    cam.projectionMatrix.copy(camera.projectionMatrix); cam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    u.uMirrorM.value.copy(bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    mesh.visible = false; renderInto(renderer, rt, root, cam); mesh.visible = true; busy = false;
  };
  return rt;
}

// ───────────────────────── light you can see in the air ─────────────────────────
/**
 * A soft shaft from a to b (both in the parent's space). r0, r1 = half sizes [across, up] at either end; square for a projector.
 * feed: the picture being thrown, so the air takes its colours. uniforms.power dims it.
 */
export function beam({ a, b, r0 = [.1, .1], r1 = [1, 1], color = PAL.lamp, power = .3, square = false, feed = null }) {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, defines: { ...(square ? { SQUARE: '' } : {}), ...(feed ? { FEED: '' } : {}) },
    uniforms: { uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3() }, uX: { value: new THREE.Vector3() }, uY: { value: new THREE.Vector3() }, uR: { value: new THREE.Vector4() }, color: { value: new THREE.Color(color) }, power: { value: power }, uFeed: { value: feed }, uTime: U.uTime },
    vertexShader: `varying vec3 vL; varying vec3 vCam; void main(){ vL=position; vCam=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform vec3 uA,uB,uX,uY,color; uniform vec4 uR; uniform float power,uTime; uniform sampler2D uFeed; varying vec3 vL; varying vec3 vCam; ${NOISE}
void main(){
  vec3 d=vL-vCam; float near=length(d); d/=near; vec3 ax=uB-uA; float len=length(ax); ax/=len;
  vec3 w=vCam-uA; float b=dot(d,ax), s=(b*dot(ax,w)-dot(d,w))/max(1.-b*b,.03); s=max(s,near);
  vec3 q=w+d*s; float h=clamp(dot(q,ax)/len,0.,1.); vec2 k=vec2(dot(q,uX),dot(q,uY))/mix(uR.xy,uR.zw,h);
#ifdef SQUARE
  float o=(1.-smoothstep(.55,1.,abs(k.x)))*(1.-smoothstep(.55,1.,abs(k.y)))*smoothstep(0.,.02,h)*mix(1.,.30,sqrt(h))*(1.-smoothstep(.86,1.,h)*.6);
#else
  float o=max(exp(-2.2*dot(k,k))-.1108,0.)*1.125*smoothstep(0.,.05,h)*mix(1.,.30,sqrt(h))*(1.-smoothstep(.45,1.,h));
#endif
  vec3 c=color;
#ifdef FEED
  c*=texture2D(uFeed,clamp(k*.5+.5,0.,1.),5.).rgb*1.5+.10;
#endif
  o*=.78+.44*rNoise(q.xz*1.7+vec2(q.y*1.3+uTime*.045,uTime*.03));
  gl_FragColor=vec4(c*o*power*smoothstep(.2,1.2,near),1.); }`,
  });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m); mesh.renderOrder = 2;
  mesh.userData.aim = (A, B, R0 = r0, R1 = r1, up = [0, 1, 0]) => {
    const p = v3(A), q = v3(B), z = q.clone().sub(p).normalize(), y0 = v3(up); if (Math.abs(z.dot(y0)) > .95) y0.set(0, 0, 1);
    const x = new THREE.Vector3().crossVectors(y0, z).normalize(), y = new THREE.Vector3().crossVectors(z, x), n = square ? 16 : 26, P = [], I = [];
    for (const [c, r] of [[p, R0], [q, R1]]) for (let i = 0; i < n; i++) {
      const t = i / n * Math.PI * 2; let u = Math.cos(t), v = Math.sin(t); if (square) { const g = Math.max(Math.abs(u), Math.abs(v)); u /= g; v /= g; }
      P.push(c.x + x.x * u * r[0] + y.x * v * r[1], c.y + x.y * u * r[0] + y.y * v * r[1], c.z + x.z * u * r[0] + y.z * v * r[1]);
    }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; I.push(i, j, n + j, i, n + j, n + i); }
    mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); mesh.geometry.setIndex(I); mesh.geometry.computeBoundingSphere();
    const u = m.uniforms; u.uA.value.copy(p); u.uB.value.copy(q); u.uX.value.copy(x); u.uY.value.copy(y); u.uR.value.set(R0[0], R0[1], R1[0], R1[1]);
  };
  mesh.userData.aim(a, b); return mesh;
}

/** Dust that only shows where a lamp catches it. box = [x0,y0,z0,x1,y1,z1]; mat = the interior() material whose lamps light it. */
export function dust(mat, box, n = 160) {
  const g = new THREE.BufferGeometry(), P = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) P[i] = (Math.sin(i * 127.1 + 11.7) * 43758.5453) % 1 * .5 + .5;
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { lamps: mat.uniforms.lamps, uTime: U.uTime, b0: { value: new THREE.Vector3(box[0], box[1], box[2]) }, b1: { value: new THREE.Vector3(box[3], box[4], box[5]) } },
    vertexShader: `struct Lamp { vec3 pos; vec3 color; float power; float range; vec3 dir; float cone; float size; }; uniform Lamp lamps[${MAX}]; uniform vec3 b0,b1; uniform float uTime; varying vec3 vC;
void main(){
  vec3 k=position; float a=k.x*40., t=mod(uTime,3600.);
  k=fract(k+vec3(t*.0026,-t*.0034*(.5+k.z),t*.0019)); vec3 q=mix(b0,b1,k)+vec3(sin(t*.23+a),sin(t*.17+a*2.),cos(t*.19+a))*.05;
  vC=vec3(0.); for(int i=0;i<${MAX};i++){ if(lamps[i].power<=.001||lamps[i].cone<.001) continue; vec3 D=q-lamps[i].pos; float d2=dot(D,D), e=cos(lamps[i].cone); vC+=lamps[i].color*lamps[i].power*smoothstep(e,mix(e,1.,.5),dot(D/sqrt(d2),lamps[i].dir))/(.5+d2); }
  vec3 f=smoothstep(vec3(0.),vec3(.08),k)*(1.-smoothstep(vec3(.92),vec3(1.),k)); vC*=f.x*f.y*f.z*.42;
  vec4 mv=modelViewMatrix*vec4(q,1.); gl_Position=projectionMatrix*mv; gl_PointSize=clamp(6.5*(.5+position.y)/max(-mv.z,.3),1.,7.); vC*=smoothstep(.3,.9,-mv.z);
}`,
    fragmentShader: `varying vec3 vC; void main(){ float r=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(vC*pow(max(1.-r,0.),1.6),1.); }`,
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 3; return p;
}

// ───────────────────────── actors ─────────────────────────
const SHAPES = new WeakMap();
const shape = (person, lod) => { let s = SHAPES.get(person); if (!s) SHAPES.set(person, s = {}); return s[lod] || (s[lod] = person.build(lod).geometry()); };
const now = (a, i, c, ph, mix) => {
  const once = c.once, f = once ? Math.max(0, Math.min(1, ph)) * (c.frames - 1) : (ph - Math.floor(ph)) * c.frames, k = once ? Math.max(0, Math.min(c.frames - 2, Math.floor(f))) : Math.floor(f) % c.frames;
  a[i] = c.start + k; a[i + 1] = c.start + (once ? Math.min(k + 1, c.frames - 1) : (k + 1) % c.frames); a[i + 2] = f - Math.floor(f); if (once) a[i + 2] = f - k; a[i + 3] = mix;
};

const _g = new THREE.Matrix4(), _p = new THREE.Matrix4(), _r = new Float32Array(12), _l = new THREE.Vector3(), _w = [0, 0, 0], _c0 = [0, 0, 0], _c1 = [0, 0, 0], _f = [0, 0], _t3 = [0, 0, 0], _n3 = [0, 0, 0];
/**
 * One person on an interior stage. opts: { like: interior() material to be lit by, lod = 0, scale = 1, make: (boneTexture) => own material } or any interior() option.
 * Live, on top of whatever clip plays (points are counted from the interior's origin; pass a Vector3 and move it as you like, null lets go):
 *   look(p, weight, speed)      eyes, head, neck and a little of the chest follow p
 *   point(side, p, weight)      arm, wrist and index finger in one line with p; side 'l' | 'r', or actor.side(p) for the arm that can
 *   reach(side, p, weight, palm) that palm on p; palm = Vector3 the palm faces, or null
 *   solids = [{ box: [x0, y0, z0, x1, y1, z1] } | { cap: [ax, ay, az, bx, by, bz, r] }]   things the arms stay out of. The own body always is one.
 * All of it eases in and out by itself, and bone() and grip() report the skeleton as it is really drawn.
 * done = a `once` clip has reached its end (loops: at least one full round played). figure: a Vector4 from uniforms.figures to keep their shadow up to date.
 */
export class Actor {
  constructor(parent, person, opts = {}) {
    const B = this.baked = CROWD.bakePerson(person), { tex, clips } = B, src = shape(person, opts.lod || 0), g = new THREE.BufferGeometry();
    for (const k in src.attributes) g.setAttribute(k, src.attributes[k]);
    g.setIndex(src.index);
    this.A = new THREE.InstancedBufferAttribute(new Float32Array(4), 4).setUsage(THREE.DynamicDrawUsage); this.B = new THREE.InstancedBufferAttribute(new Float32Array(4), 4).setUsage(THREE.DynamicDrawUsage);
    this.R = new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 0, 1]), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aA', this.A); g.setAttribute('aB', this.B); g.setAttribute('aR', this.R);
    this.person = person; this.tex = tex; this.clips = clips; this.scale = opts.scale || 1; this.pos = new THREE.Vector3(); this.yaw = 0; this.figure = opts.figure || null; this.height = 1.78;
    this.mesh = new THREE.InstancedMesh(g, opts.make ? opts.make(tex) : interior({ ...opts, skin: tex }), 1); this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); parent.add(this.mesh);
    this.cur = { clip: null, name: '', ph: 0, speed: 1, rounds: 0, off: [0, 0, 0] }; this.old = { clip: null, name: '', ph: 0, speed: 1, rounds: 0, off: [0, 0, 0] }; this.w = 0; this.fade = .3;
    if (src.boundingBox) this.height = Math.min(2.2, src.boundingBox.max.y);
    this.rig = B.rig?.ok ? rigOf(person, src) : B.rig; this.slot = B.rig?.ok && B.spare.length ? B.spare.pop() : -1; this.pose = new Float32Array(person.bones.length * 12); this.solids = null; this.A0 = new Float32Array(4); this.B0 = new Float32Array(4);
    this.eye = { to: null, k: 0, want: 0, turn: 0, up: 0, speed: 6 }; const hand = () => ({ to: null, at: new THREE.Vector3(), palm: null, mode: '', k: 0, want: 0, was: { at: new THREE.Vector3(), palm: null, mode: '', k: 0 } }); this.hands = { l: hand(), r: hand() };
    this.push = (p, rad) => this.out(p, rad);
    this.play(clips.stand ? 'stand' : Object.keys(clips)[0], { fade: 0 }); this.update(0);
  }
  look(p, weight = 1, speed = 6) { this.eye.to = p || null; this.eye.want = p ? weight : 0; this.eye.speed = speed; return this; }
  point(side, p, weight = 1) { return this.arm(side, 'point', p, weight, null); }
  reach(side, p, weight = 1, palm = null) { return this.arm(side, 'reach', p, weight, palm); }
  arm(side, mode, p, weight, palm) { const h = this.hands[side]; if (!p) { if (h.mode === mode || !mode) h.want = 0; return this; } if (h.mode !== mode && h.k > .02 && h.to) { const o = h.was; o.at.copy(h.at); o.palm = h.palm; o.mode = h.mode; o.k = h.k; h.k = 0; } if (h.k < .004) h.at.copy(p); h.mode = mode; h.to = p; h.want = weight; h.palm = palm; return this; }
  /** 'l' or 'r': the arm that reaches p without crossing the body. */
  side(p) { return this.local(p, _l).x >= 0 ? 'l' : 'r'; }
  local(p, out) { const dx = (p.x - this.pos.x) / this.scale, dz = (p.z - this.pos.z) / this.scale, s = Math.sin(this.yaw), c = Math.cos(this.yaw); return out.set(dx * c - dz * s, (p.y - this.pos.y) / this.scale, dx * s + dz * c); }
  out(p, rad) {
    let m = 0; const s = Math.sin(this.yaw), c = Math.cos(this.yaw), k = this.scale, x = p[0], y = p[1], z = p[2]; _w[0] = this.pos.x + (x * c + z * s) * k; _w[1] = this.pos.y + y * k; _w[2] = this.pos.z + (-x * s + z * c) * k; const X = _w[0], Y = _w[1], Z = _w[2]; // solids are given in the room's own space
    for (const o of this.solids) {
      if (o.box) m += pushBox(_w, o.box, rad * k);
      else { const q = o.cap; _c0[0] = q[0]; _c0[1] = q[1]; _c0[2] = q[2]; _c1[0] = q[3]; _c1[1] = q[4]; _c1[2] = q[5]; m += pushCap(_c0, _c1, q[6] + rad * k, _w); }
    }
    if (!m) return 0; const dx = (_w[0] - X) / k, dz = (_w[2] - Z) / k; p[0] += dx * c - dz * s; p[1] += (_w[1] - Y) / k; p[2] += dx * s + dz * c; return m / k;
  }
  /** Bends the pose that is about to be shown. */
  live(dt) {
    const g = this.rig, P = this.pose, A = this.A.array, B = this.B.array; for (let i = 0; i < 4; i++) { this.A0[i] = A[i]; this.B0[i] = B[i]; }
    g.pose(P, this.baked.data, this.A0, 0, this.old.clip ? this.B0 : null, 0, this.R.array);
    const E = this.eye, ease = (h, v, up, down) => h.k + Math.sign(v - h.k) * Math.min(Math.abs(v - h.k), dt * (v > h.k ? up : down)); E.k = ease(E, E.want, 3.2, 2.4);
    if (E.k > .004) {
      if (E.to) { g.facing(P, _f); this.local(E.to, _l); this.eyeAt(P, _w); const ty = Math.atan2(_l.x - _w[0], _l.z - _w[2]), tp = Math.atan2(_l.y - _w[1], Math.max(.05, Math.hypot(_l.x - _w[0], _l.z - _w[2]))); if (!E.on) { E.on = true; E.turn = _f[0]; E.up = _f[1]; } const e = 1 - Math.exp(-dt * E.speed); E.turn += Math.atan2(Math.sin(ty - E.turn), Math.cos(ty - E.turn)) * e; E.up += (tp - E.up) * e; }
      g.look(P, E.turn, E.up, E.k * E.k * (3 - 2 * E.k), .12);
    } else { E.on = false; }
    for (const s of ['l', 'r']) {
      const h = this.hands[s], o = h.was; if (o.k > 0) { o.k = Math.max(0, o.k - dt * 2.4); this.aim(s, o); } // what the arm did before leaves gradually, underneath the new thing
      h.k = ease(h, h.want, 2.6, 2.2); if (h.k < .004) { if (!h.want) h.to = null; else if (h.to) h.at.copy(h.to); continue; } if (h.to) h.at.lerp(h.to, 1 - Math.exp(-dt * 11)); this.aim(s, h);
    }
    // Out of the own coat, the furniture and the other arm. A hand that is reaching for something on purpose arrives there.
    for (const s of ['l', 'r']) if (!(this.hands[s].k > .3 && this.hands[s].mode === 'reach')) g.arm1(P, s, 1, this.solids && this.solids.length ? this.push : null);
    const row = this.baked.write(this.slot, P); A[0] = A[1] = row; A[2] = A[3] = 0;
  }
  aim(s, h) {
    const g = this.rig, k = h.k * h.k * (3 - 2 * h.k); this.local(h.at, _l); _t3[0] = _l.x; _t3[1] = _l.y; _t3[2] = _l.z; if (h.mode === 'point') { g.point(this.pose, s, _t3, k); return; }
    let m = null; if (h.palm) { const S = Math.sin(this.yaw), C = Math.cos(this.yaw), q = h.palm; _n3[0] = q.x * C - q.z * S; _n3[1] = q.y; _n3[2] = q.x * S + q.z * C; m = _n3; } g.reach(this.pose, s, _t3, k, m);
  }
  eyeAt(P, o) { const i = this.rig.index.head, k = i * 12, p = this.person.bones[i].pos, y = p[1] + .085, z = p[2] + .075; for (let r = 0; r < 3; r++) o[r] = P[k + r * 4] * p[0] + P[k + r * 4 + 1] * y + P[k + r * 4 + 2] * z + P[k + r * 4 + 3]; return o; }
  /** Same body, second material (the hologram needs two passes). */
  twin(material, renderOrder = 0) { const m = new THREE.InstancedMesh(this.mesh.geometry, material, 1); m.instanceMatrix = this.mesh.instanceMatrix; m.frustumCulled = false; m.renderOrder = renderOrder; this.mesh.add(m); return m; }
  has(clip) { return clip in this.clips; }
  /** root = { x, z, yaw }: the new clip counts from that spot, while the pose that is leaving stays where it was seen. For clips that take steps or turn on their own feet. */
  play(clip, { fade = .3, speed = 1, at = 0, root = null } = {}) {
    const c = this.clips[clip]; if (!c) return false; if (root) this.anchor(root.x, root.z, root.yaw);
    // Leave from whichever of the two poses is the more visible, so a quick change of mind does not jump.
    if (fade > 0 && this.cur.clip) { if (this.w < .5) { const o = this.old; this.old = this.cur; this.cur = o; } this.w = 1; } else this.w = 0;
    const s = this.cur; s.clip = c; s.name = clip; s.ph = at; s.speed = speed; s.rounds = 0; s.off[0] = s.off[1] = s.off[2] = 0; this.fade = fade; return true;
  }
  /** Moves the spot the body counts from. Only play() calls it: until a new clip begins there is nothing to hold the old pose in place. */
  anchor(x, z, yaw) {
    const d = this.yaw - yaw, S = Math.sin(d), C = Math.cos(d), s = Math.sin(yaw), c = Math.cos(yaw), dx = (this.pos.x - x) / this.scale, dz = (this.pos.z - z) / this.scale;
    for (const q of [this.cur, this.old]) { const a = q.off[0], b = q.off[1]; q.off[0] = dx * c - dz * s + a * C + b * S; q.off[1] = dx * s + dz * c - a * S + b * C; q.off[2] += d; }
    this.pos.x = x; this.pos.z = z; this.yaw = yaw;
  }
  get clip() { return this.cur.name; }
  get done() { const c = this.cur; return c.clip.once ? c.ph >= 1 : c.rounds > 0; }
  update(dt) {
    for (const s of [this.cur, this.old]) { if (!s.clip) continue; s.ph += dt * s.speed / s.clip.dur; if (s.clip.once) s.ph = Math.min(1, s.ph); else if (s.ph >= 1) { s.ph -= Math.floor(s.ph); s.rounds++; } }
    if (this.w > 0) this.w = this.fade > 0 ? Math.max(0, this.w - dt / this.fade) : 0;
    const k = this.w * this.w * (3 - 2 * this.w); now(this.A.array, 0, this.cur.clip, this.cur.ph, this.old.clip ? k : 0); if (this.old.clip) now(this.B.array, 0, this.old.clip, this.old.ph, 0);
    const f = this.old.off, R = this.R.array; if (R[0] !== f[0] || R[1] !== f[1] || R[2] !== Math.sin(f[2])) { R[0] = f[0]; R[1] = f[1]; R[2] = Math.sin(f[2]); R[3] = Math.cos(f[2]); this.R.needsUpdate = true; }
    if (this.slot >= 0 && this.mesh.visible) this.live(dt);
    const m = this.mesh.instanceMatrix.array, s = Math.sin(this.yaw) * this.scale, c = Math.cos(this.yaw) * this.scale, p = this.pos;
    m[0] = c; m[1] = 0; m[2] = -s; m[3] = 0; m[4] = 0; m[5] = this.scale; m[6] = 0; m[7] = 0; m[8] = s; m[9] = 0; m[10] = c; m[11] = 0; m[12] = p.x; m[13] = p.y; m[14] = p.z; m[15] = 1;
    this.A.needsUpdate = this.B.needsUpdate = this.mesh.instanceMatrix.needsUpdate = true;
    if (this.figure) this.figure.set(p.x, p.y, p.z, this.mesh.visible ? this.height * this.scale : 0);
  }
  /** Where a bone is right now, counted from the interior's origin. names: tried in order. Falls back to `level` of their height. */
  bone(names, out, level = .9) {
    const B = this.person.bones, D = this.tex.image.data, n = B.length; let i = -1;
    for (const k of names) { i = B.findIndex((b) => b.name === k); if (i >= 0) break; }
    let x = 0, y = this.height * level, z = .06;
    if (i >= 0) {
      const a = this.A.array, q = B[i].pos, at = (row) => (row * n + i) * 12, r0 = at(a[0]), r1 = at(a[1]), f = a[2], v = (r) => { const k = (o) => D[o + r * 4] * q[0] + D[o + r * 4 + 1] * q[1] + D[o + r * 4 + 2] * q[2] + D[o + r * 4 + 3]; return k(r0) * (1 - f) + k(r1) * f; };
      x = v(0); y = v(1); z = v(2);
    }
    const s = Math.sin(this.yaw) * this.scale, c = Math.cos(this.yaw) * this.scale;
    return out.set(this.pos.x + x * c + z * s, this.pos.y + y * this.scale, this.pos.z - x * s + z * c);
  }
  /** The whole frame of a bone, for things held in a hand: origin on the joint, axes as in the modelled pose (arms hanging, y up). Counted from the interior's origin. False when there is no such bone. */
  grip(names, out) {
    const B = this.person.bones, D = this.tex.image.data, n = B.length; let i = -1; for (const k of names) { i = B.findIndex((b) => b.name === k); if (i >= 0) break; } if (i < 0) return false;
    const a = this.A.array, b = this.B.array, r = this.R.array, k = this.old.clip ? a[3] : 0, at = (q, o) => D[(q[0] * n + i) * 12 + o] * (1 - q[2]) + D[(q[1] * n + i) * 12 + o] * q[2];
    for (let o = 0; o < 12; o++) _r[o] = at(a, o);
    if (k > .001) for (let c = 0; c < 4; c++) { const x = at(b, c), y = at(b, 4 + c), z = at(b, 8 + c), e = c === 3 ? 1 : 0, X = r[3] * x + r[2] * z + r[0] * e, Z = -r[2] * x + r[3] * z + r[1] * e; _r[c] += (X - _r[c]) * k; _r[4 + c] += (y - _r[4 + c]) * k; _r[8 + c] += (Z - _r[8 + c]) * k; }
    const p = B[i].pos; out.fromArray(this.mesh.instanceMatrix.array).multiply(_g.set(_r[0], _r[1], _r[2], _r[3], _r[4], _r[5], _r[6], _r[7], _r[8], _r[9], _r[10], _r[11], 0, 0, 0, 1)).multiply(_p.makeTranslation(p[0], p[1], p[2])); return true;
  }
  show(on) { this.mesh.visible = on; if (this.figure && !on) this.figure.w = 0; }
  remove() { if (this.slot >= 0) { this.baked.spare.push(this.slot); this.slot = -1; } this.mesh.removeFromParent(); if (this.figure) this.figure.w = 0; }
}
