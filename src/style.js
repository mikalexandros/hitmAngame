// THE LOOK, v3: New York at dusk, shot on a modern cinema camera. Soft light, deep blue shade, a last warm glow down the
// cross streets, and the billboards as the real light source: their colour falls on walls, people and damp asphalt.
// Shapes and colours stay stylised; there are no outlines, hatching or anything fixed to the screen.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BUILDINGS, STREETS } from './layout.js';

// The only colours allowed. Mix or shade these; never bring in a new hue.
export const PAL = {
  limestone: 0xd9ccb4, cream: 0xf0e3c6, bone: 0xe6dac2, sand: 0xb98f66, ochre: 0xc58a3a,
  brick: 0x8f4232, oxblood: 0x6b2a26, rust: 0xa5532f, umber: 0x4d3a30,
  concrete: 0xa8a39a, granite: 0x7f7d7a, slate: 0x59626b, steel: 0x8b949a, soot: 0x2a2c30, ink: 0x191b20,
  asphalt: 0x4a4b50, paver: 0x8d8a85, paverDark: 0x6e6c6a, paint: 0xe9e4d6,
  glass: 0x32464f, glassTeal: 0x2f5358, glassBlue: 0x3d566b, glassDark: 0x20292f, lamp: 0xffcf87,
  cab: 0xf0ad17, red: 0xcf2f1d, tkts: 0xd8241b, bottle: 0x1f4a3c, copper: 0x5e8f7d, denim: 0x3f5876,
  navy: 0x27324a, camel: 0xb98a58, skinA: 0xc98d68, skinB: 0xe0ac88, hairA: 0x2b211d, hairB: 0x7a4526, white: 0xf5efe2,
};

// Caricature: the whole city leans in over the avenue. Linear in height, so walls stay flat and everything still meets.
// main.js applies it to all static geometry except loose street furniture; ground level does not move.
export const LEAN = 0.0006;
export function lean(geometry) {
  const p = geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - LEAN * Math.max(0, p.getY(i))));
  p.needsUpdate = true; geometry.computeBoundingSphere(); geometry.computeBoundingBox();
}

export const SUN_DIR = new THREE.Vector3(-0.97, 0.245, 0.034).normalize(); // points toward the sun
const SHEAR = -SUN_DIR.z / SUN_DIR.x;

// Every big wall of signs is one coloured light: [position, colour]. Colours are kept to a few city neons.
const TUBES = [[1, .30, .52], [.28, .74, 1], [1, .62, .28], [.52, .42, 1], [1, .34, .22], [.30, .92, .86]];
const NEON = [];
for (const b of Object.values(BUILDINGS)) {
  const walls = new Map();
  for (const [w, u0, u1, y0, y1] of b.signs) {
    const a = (u1 - u0) * (y1 - y0), g = walls.get(w) || { a: 0, u: 0, y: 0 }; g.a += a; g.u += a * (u0 + u1) / 2; g.y += a * (y0 + y1) / 2; walls.set(w, g);
  }
  for (const [w, g] of walls) {
    if (g.a < 150) continue;
    const p = b.poly[w], q = b.poly[(w + 1) % b.poly.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), ux = (q[0] - p[0]) / l, uz = (q[1] - p[1]) / l, u = g.u / g.a;
    const c = TUBES[NEON.length % TUBES.length], k = .55 * Math.min(1.5, Math.sqrt(g.a / 700));
    NEON.push([new THREE.Vector3(p[0] + ux * u - uz * 6, Math.min(24, g.y / g.a), p[1] + uz * u + ux * 6), new THREE.Vector3(c[0] * k, c[1] * k, c[2] * k)]);
  }
}
const NL = NEON.length;

export const U = {
  uNeonP: { value: NEON.map((n) => n[0]) }, uNeonC: { value: NEON.map((n) => n[1]) },
  uTime: { value: 0 },
  uCam: { value: new THREE.Vector3() },
  uSunDir: { value: SUN_DIR },
  // Sunlit slots of air, one per cross street, as [min,max] along z (sheared to the sun's heading).
  uSlabs: { value: STREETS.map((s) => new THREE.Vector2(s.z - s.half - 0.5, s.z + s.half - 5.3)) },
};
const NS = STREETS.length;

// Shared GLSL. Any custom ShaderMaterial must include this, spread U into its uniforms, and finish
// with: gl_FragColor = vec4(aerial(color, worldPos), 1.0);  (linear HDR out, no tone mapping)
export const GLSL_COMMON = /* glsl */`
uniform float uTime; uniform vec3 uCam; uniform vec3 uSunDir; uniform vec2 uSlabs[${NS}];
float pHash(vec2 p){ p=fract(p*vec2(123.34,345.45)); p+=dot(p,p+34.345); return fract(p.x*p.y); }
float pNoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(pHash(i),pHash(i+vec2(1,0)),f.x),mix(pHash(i+vec2(0,1)),pHash(i+vec2(1,1)),f.x),f.y); }
float brush(vec3 p, vec3 n){ vec3 a=abs(n);
  vec2 q = a.y>max(a.x,a.z) ? p.xz : (a.x>a.z ? p.zy : p.xy);
  q = mat2(.82,.57,-.57,.82)*q;
  return pNoise(q*vec2(.9,4.2))*.62 + pNoise(q*vec2(3.3,12.)+7.)*.38 - .5; }
vec3 skyColor(vec3 d){
  float h=clamp(d.y,0.,1.); float mu=max(dot(d,uSunDir),0.);
  float w=max(d.x*-.5+.5,0.); // 1 toward the sunset
  vec3 c=mix(mix(vec3(.25,.25,.40),vec3(.78,.42,.34),w*w),mix(vec3(.10,.17,.33),vec3(.24,.27,.46),w),smoothstep(0.,.30,h));
  c=mix(c,vec3(.035,.075,.18),smoothstep(.22,.95,h));
  return c + vec3(1.,.42,.20)*(pow(mu,5.)*.30+pow(mu,40.)*.45); }
float shafts(vec3 rd, float d, float mu){
  float D=min(d,280.), uo=uCam.z+uCam.x*${SHEAR.toFixed(5)}, ud=rd.z+rd.x*${SHEAR.toFixed(5)}, s=0.;
  ud = abs(ud)<1e-4 ? 1e-4 : ud;
  for(int i=0;i<${NS};i++){ float a=(uSlabs[i].x-uo)/ud, b=(uSlabs[i].y-uo)/ud;
    float t0=max(min(a,b),0.), t1=min(max(a,b),D); s+=max(t1-t0,0.)*exp(-t0*.005); }
  return 1.-exp(-s*.010*(.55+2.2*pow(mu,4.))); }
vec3 aerial(vec3 c, vec3 wp){
  vec3 rd=wp-uCam; float d=max(length(rd),.001); rd/=d; float mu=max(dot(rd,uSunDir),0.);
  float low=exp(-max(min(wp.y,uCam.y+60.),0.)*.006);
  float f=1.-exp(-(d*.0011+d*d*.0000042)*low);
  c=mix(c,mix(vec3(.17,.20,.33),vec3(.80,.42,.30),pow(mu,3.)*.85+.06),f);
  return c+vec3(1.,.50,.30)*.20*shafts(rd,d,mu); }
`;

const SKIN_GLSL = /* glsl */`
#ifdef PAINT_SKIN
uniform highp sampler2D uBones; attribute vec4 aSkin; attribute vec4 aSkin2; attribute vec4 aA; attribute vec4 aB; // aSkin2: weights and numbers of two more bones; a model without it reads as weightless there
// Four rows of the animation lie side by side in one row of the texture, so a rig can have four times as many as a texture is high.
mat4 pBone(float b,float row){ int r=int(row+.5), x=int(b+.5)*3+(r%4)*(textureSize(uBones,0).x/4), y=r/4;
  return transpose(mat4(texelFetch(uBones,ivec2(x,y),0),texelFetch(uBones,ivec2(x+1,y),0),texelFetch(uBones,ivec2(x+2,y),0),vec4(0.,0.,0.,1.))); }
mat4 pPose(float b,vec4 a){ return pBone(b,a.x)*(1.-a.z)+pBone(b,a.y)*a.z; }
mat4 pClip(vec4 a){ mat4 m=pPose(aSkin.x,a)*aSkin.z; if(aSkin.w>.001) m+=pPose(aSkin.y,a)*aSkin.w; if(aSkin2.x>.001) m+=pPose(aSkin2.z,a)*aSkin2.x; if(aSkin2.y>.001) m+=pPose(aSkin2.w,a)*aSkin2.y; return m; }
mat4 pSkin(){ mat4 m=pClip(aA); if(aA.w>.001) m=m*(1.-aA.w)+pClip(aB)*aA.w; return m; }
#endif
`;

const NO_MORE = { aSkin2: [0, 0, 0, 0] };
// The one material. Reads vertex colour + `fx` (x = glow, y = gloss). Options: map, skin (bone texture), side, alphaTest.
export function paint({ map = null, skin = null, side = THREE.FrontSide, alphaTest = 0 } = {}) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, map, side, alphaTest });
  if (skin) { m.defines = { PAINT_SKIN: '' }; m.defaultAttributeValues = NO_MORE; }
  m.customProgramCacheKey = () => 'paint' + (skin ? 's' : '');
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    if (skin) s.uniforms.uBones = { value: skin };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 fx; varying vec2 vFx; varying vec3 vWp; varying vec3 vPp; varying vec3 vWn; varying vec3 vPn; varying float vStill;
${SKIN_GLSL}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
#ifdef PAINT_SKIN
mat4 skinM = pSkin(); objectNormal = mat3(skinM)*objectNormal;
#endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef PAINT_SKIN
transformed = (skinM*vec4(transformed,1.)).xyz;
#endif`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vec4 pW = vec4(transformed,1.); vec3 pN = objectNormal;
#ifdef USE_INSTANCING
pW = instanceMatrix*pW; pN = mat3(instanceMatrix)*pN;
#endif
pW = modelMatrix*pW; vWp = pW.xyz; vWn = mat3(modelMatrix)*pN; vFx = fx;
#if defined(USE_INSTANCING) || defined(PAINT_SKIN)
vPp = position*3.; vPn = normal; vStill = 0.;
#else
vPp = vWp; vPn = vWn; vStill = 1.;
#endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vFx; varying vec3 vWp; varying vec3 vPp; varying vec3 vWn; varying vec3 vPn; varying float vStill;
uniform vec3 uNeonP[${NL}]; uniform vec3 uNeonC[${NL}];
${GLSL_COMMON}
// Light from the signs on a surface, and the long streaks they leave on damp ground.
void neon(vec3 p, vec3 n, vec3 R, float shiny, out vec3 fall, out vec3 back, out vec3 streak){
  fall=vec3(0.); back=vec3(0.); streak=vec3(0.); vec2 rh=R.xz/max(length(R.xz),.05);
  for(int i=0;i<${NL};i++){
    vec3 L=uNeonP[i]-p; float d2=max(dot(L,L),1.); L*=inversesqrt(d2); vec3 c=uNeonC[i]/(1.+d2/320.); float nl=dot(n,L);
    fall+=c*max(nl*.7+.3,0.); back+=c*max(.5-nl*.5,0.);
    if(shiny<.004) continue;
    float side=max(dot(rh,L.xz/max(length(L.xz),.05)),0.), dy=(R.y-L.y)*2.4;
    streak+=c*pow(side,70.)*exp(-dy*dy);
  }
}`)
      .replace('#include <lights_lambert_pars_fragment>', `
varying vec3 vViewPosition; float gSun = 1.;
struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
void RE_Direct_Paint( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) { gSun *= directLight.color.g; }
#define RE_Direct RE_Direct_Paint`)
      .replace('vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;', `
vec3 wn = normalize(vWn);
#ifdef DOUBLE_SIDED
wn *= faceDirection;
#endif
vec3 V = normalize(uCam-vWp); float dist = length(uCam-vWp);
float br = brush(vPp,vPn)*(1.-smoothstep(20.,90.,dist));
float lit = smoothstep(-.05,.65,dot(wn,uSunDir))*gSun;
vec3 alb = material.diffuseColor*(1.+br*.07);
float wallish = 1.-step(.7,abs(wn.y));
// Fine brick courses on warm masonry, close enough to read as brick.
float warm = vStill*wallish*smoothstep(.05,.13,alb.r-alb.b)*(1.-smoothstep(.42,.60,alb.b))*step(vFx.x+vFx.y,.01)*smoothstep(5.5,7.,vWp.y)*(1.-smoothstep(22.,60.,dist));
if(warm>.01){
  vec2 bq=vec2(abs(wn.x)>abs(wn.z)?vWp.z:vWp.x,vWp.y)/vec2(.46,.16); bq.x+=mod(floor(bq.y),2.)*.5;
  vec2 bw=fwidth(bq), bf=abs(fract(bq)-.5); float bk=pHash(mod(floor(bq),512.)+3.1), fine=1.-smoothstep(.25,.6,max(bw.x,bw.y));
  float joint=max(smoothstep(.46-bw.x,.48+bw.x,bf.x),smoothstep(.40-bw.y,.44+bw.y,bf.y));
  alb*=1.+warm*fine*((bk-.5)*.16-joint*.20);
}
float up = wn.y*.5+.5;
vec3 amb = mix(vec3(.17,.13,.17),vec3(.25,.35,.54),up);
amb += vec3(.17,.08,.06)*max(-wn.x,0.);
float canyon = mix(.80,1.10,smoothstep(0.,80.,vWp.y));
float contact = mix(1.,mix(.62,1.,smoothstep(0.,1.6,vWp.y)),step(abs(wn.y),.7));
float ground = vStill*smoothstep(.92,.99,wn.y)*(1.-smoothstep(.30,.60,vWp.y))*step(vFx.x,.01);
vec3 R = reflect(-V,wn), nFall, nBack, nStreak; neon(vWp,wn,R,max(vFx.y,ground),nFall,nBack,nStreak);
vec3 outgoingLight = alb*(amb*canyon+nFall)*contact + alb*vec3(1.10,.56,.32)*lit*.75;
#ifdef PAINT_SKIN
// The signs behind someone catch the edge of their coat.
outgoingLight += (alb*.7+.03)*nBack*smoothstep(.45,.95,1.-max(dot(V,wn),0.))*1.5;
#endif
if(ground>.01){
  float damp=smoothstep(.34,.72,pNoise(vWp.xz*.16)*.7+pNoise(vWp.xz*.63+9.)*.3), fg=.10+.90*pow(1.-max(dot(V,wn),0.),4.);
  outgoingLight*=1.-ground*damp*.16;
  outgoingLight+=ground*mix(.16,1.,damp)*fg*(nStreak*1.15+skyColor(vec3(R.x,max(R.y,.02),R.z))*.16);
}
if(vFx.y>.004){
  float fr=mix(.30,1.,pow(1.-max(dot(V,wn),0.),3.));
  vec3 env=mix(vec3(.05,.06,.09),skyColor(vec3(R.x,max(R.y,0.),R.z)),smoothstep(-.06,.34,R.y))+nStreak*.8+nFall*.10;
  outgoingLight=mix(outgoingLight,env,clamp(vFx.y*fr,0.,1.));
  outgoingLight+=vec3(1.1,.55,.30)*pow(max(dot(R,uSunDir),0.),70.)*gSun*vFx.y;
}
outgoingLight += material.diffuseColor*vFx.x;
outgoingLight = aerial(outgoingLight,vWp);`);
  };
  return m;
}

// Matching depth material so baked-animation people cast correct shadows.
export function skinDepth(skin) {
  const m = new THREE.MeshDepthMaterial();
  m.defines = { ...(m.defines || {}), PAINT_SKIN: '' }; m.defaultAttributeValues = NO_MORE;
  m.customProgramCacheKey = () => 'paintDepth';
  m.onBeforeCompile = (s) => {
    s.uniforms.uBones = { value: skin };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${SKIN_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed = (pSkin()*vec4(transformed,1.)).xyz;`);
  };
  return m;
}

export function makeSky() {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { ...U },
    vertexShader: `varying vec3 vP; void main(){ vP=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
    fragmentShader: `varying vec3 vP; ${GLSL_COMMON}
void main(){ vec3 d=normalize(vP-uCam); vec3 c=skyColor(d);
  vec2 q=d.xz/max(d.y+.16,.05); q=mat2(.95,.31,-.31,.95)*q;
  float n=pNoise(q*vec2(.7,2.6)+uTime*.002)*.6+pNoise(q*vec2(1.9,7.)+3.)*.4;
  float cl=smoothstep(.46,.78,n)*smoothstep(.03,.22,d.y);
  float mu=max(dot(d,uSunDir),0.);
  c=mix(c,mix(vec3(.15,.17,.30),vec3(.92,.42,.32),mu*mu),cl*.50);
  c+=vec3(1.,.50,.30)*.10*shafts(d,280.,mu);
  gl_FragColor=vec4(c,1.); }`,
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(1300, 32, 20), m);
  s.frustumCulled = false; s.renderOrder = -10;
  return s;
}

// Two shadow layers: the city is rendered once and kept; a tight one follows the player for people and cars.
export function makeSun(scene, low) {
  const mk = (size) => {
    const l = new THREE.DirectionalLight(0xffffff, 1);
    l.castShadow = true; l.shadow.mapSize.set(size, size); l.shadow.radius = 1.6;
    scene.add(l, l.target); return l;
  };
  const city = mk(low ? 2048 : 4096), near = mk(low ? 1024 : 2048);
  const aim = (l, x, y, z, w, up, down, back, far, nb) => {
    l.target.position.set(x, y, z); l.position.set(x, y, z).addScaledVector(SUN_DIR, back);
    const c = l.shadow.camera; c.left = -w; c.right = w; c.top = up; c.bottom = -down; c.near = 1; c.far = far;
    l.shadow.bias = -0.0006; l.shadow.normalBias = nb; c.updateProjectionMatrix();
    l.updateMatrixWorld(); l.target.updateMatrixWorld();
  };
  aim(city, 0, 60, 20, 330, 200, 130, 420, 900, 0.35);
  city.shadow.autoUpdate = false; city.shadow.needsUpdate = true;
  const W = low ? 38 : 52, step = (W * 2) / (low ? 1024 : 2048);
  return {
    follow(x, z) {
      const sx = Math.round(x / 2) * 2, sz = Math.round(z / step / 16) * step * 16;
      aim(near, sx, 0, sz, W, 34, 20, 130, 260, 0.05);
    },
  };
}

// Camera finish: soft contact shadows, a clean bloom round the neon, cool blacks, warm whites, fine moving grain.
export function makePost(renderer, scene, camera, low) {
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: low ? 2 : 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  // Contact shade. 1/depth is linear across any flat surface, so wherever the average of two opposite neighbours is nearer
  // than the point between them, the point sits in a corner. No noise, so nothing can stick to the screen.
  const shade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uProj: { value: new THREE.Vector2(1, 1) }, uNF: { value: new THREE.Vector2(camera.near, camera.far) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform sampler2D tDiffuse; uniform highp sampler2D tDepth; uniform vec2 uProj; uniform vec2 uNF; varying vec2 vUv;
float iz(vec2 u){ return max((uNF.y/(uNF.y-uNF.x)-texture2D(tDepth,u).r)*(uNF.y-uNF.x)/(uNF.y*uNF.x),1e-5); }
void main(){
  vec4 c=texture2D(tDiffuse,vUv); float a=iz(vUv), z=1./a, far=1.-smoothstep(25.,60.,z);
  if(far>.001){
    float o=0.;
    for(int r=0;r<${low ? 1 : 2};r++){
      float W=r==0?.16:.45; vec2 s=min(uProj*W*a,vec2(.07));
      for(int i=0;i<${low ? 4 : 6};i++){
        float t=(float(i)+float(r)*.5)*${(Math.PI / (low ? 4 : 6)).toFixed(5)}; vec2 k=vec2(cos(t),sin(t))*s;
        float dz=z*((iz(vUv+k)+iz(vUv-k))*.5/a-1.);
        o+=clamp(dz/W*2.2-.05,0.,1.)*(1.-smoothstep(W*.35,W*.75,dz)); // nearer than that is an object in front, not a corner
      }
    }
    c.rgb*=mix(vec3(1.),vec3(.20,.20,.28),min(o*${low ? '.25' : '.0834'}*1.1,1.)*far*.5);
  }
  gl_FragColor=c; }`,
  });
  const shadeRender = shade.render.bind(shade);
  shade.render = (r, write, read, dt, mask) => { const e = camera.projectionMatrix.elements; shade.uniforms.uProj.value.set(e[0] * .5, e[5] * .5); shade.uniforms.tDepth.value = read.depthTexture; shadeRender(r, write, read, dt, mask); };
  composer.addPass(shade);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.36, 0.62, 0.92);
  [[1, .97, .95], [1, .93, .92], [1, .87, .90], [.96, .80, .92], [.90, .74, .95]].forEach((c, i) => bloom.bloomTintColors[i].set(...c));
  composer.addPass(bloom);
  const grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uT; uniform vec2 uRes; varying vec2 vUv;
float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){
  vec3 c=max(texture2D(tDiffuse,vUv).rgb,0.);
  vec2 q=(vUv-.5)*vec2(1.,.82); c*=1.-dot(q,q)*.45;
  c*=1.05; c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);
  float l=dot(c,vec3(.2126,.7152,.0722));
  c=mix(vec3(l),c,1.10);
  c+=vec3(-.004,.002,.012)*(1.-smoothstep(0.,.35,l))+vec3(.012,.004,-.010)*smoothstep(.35,.9,l);
  c=clamp(c,0.,1.);
  c=mix(c*12.92,1.055*pow(max(c,vec3(.0001)),vec3(1./2.4))-.055,step(vec3(.0031308),c));
  // Grain: new every frame, just enough to keep dark gradients smooth.
  c+=(h(floor(vUv*uRes)+uT)-.5)*.014;
  gl_FragColor=vec4(c,1.); }`,
  });
  composer.addPass(grade);
  return {
    composer,
    size(w, h, pr) { composer.setPixelRatio(pr); composer.setSize(w, h); grade.uniforms.uRes.value.set(w * pr, h * pr); },
    render(t, dt) { grade.uniforms.uT.value = Math.floor(Math.random() * 977); composer.render(dt); },
  };
}
