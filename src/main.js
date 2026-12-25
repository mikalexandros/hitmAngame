// Builds the city behind the loading bar, then hands every frame to game/play.js.
import * as THREE from 'three';
import { lean, paint, makeSky, makeSun, makePost } from './style.js';
import { Builder, Decals } from './kit.js';
import { BUILDINGS, Collide } from './layout.js';
import { Crowd } from './crowd.js';
import { Player } from './player.js';
import { join, cleanCode } from './net.js';
import { PEOPLE } from './people.js';
import { buildWalkers } from './paths.js';
import { Pause, lost } from './game/pause.js';
import { Play } from './game/play.js'; // brings the wardrobe and the clips of the happenings with it, before anybody is baked

const $ = (id) => document.getElementById(id), bar = $('bar'), note = $('note');
const low = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency || 8) <= 4;
// Everything fixed to a building leans with the city; loose things in the street stay upright.
const LOOSE = new Set(['props', 'traffic', 'streetlife', 'trash', 'deliveries']);
const idle = () => new Promise((r) => setTimeout(r, 0)), progress = (k) => { bar.style.transform = `scaleX(${k})`; };

/** Characters that may be left out: when their file is missing or broken, the rest of the game goes on without them. */
async function guests(path, register) {
  const had = new Set(Object.keys(PEOPLE));
  try { const m = await import(path); m[register](PEOPLE); return m; }
  catch (e) { console.error(`Left out: ${path}.`, e); for (const k of Object.keys(PEOPLE)) if (!had.has(k)) delete PEOPLE[k]; return null; }
}

async function boot() {
  await Promise.race([Promise.all([document.fonts.load('800 40px Overpass'), document.fonts.load('600 40px Overpass')]), new Promise((r) => setTimeout(r, 2500))]).catch(() => {});
  const canvas = $('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.info.autoReset = false;
  // The whole street hangs in one group, so it can be hidden at once while you are in a room below it. Lights stay outside.
  const scene = new THREE.Scene(), world = new THREE.Group(), camera = new THREE.PerspectiveCamera(62, 1, 0.17, 1600); world.name = 'street'; scene.add(world);
  world.add(makeSky()); const sun = makeSun(scene, low), post = makePost(renderer, scene, camera, low);

  const mat = paint(), collide = new Collide(), decals = new Decals(4096), wallDecals = new Decals(4096), leaning = [], casters = new Builder(), ticks = [], movers = [];
  const ctx = {
    scene: world, canvas, low, collide, decals, wallDecals, casters, movers, paintMat: mat, hazards: [], traffic: null, player: null,
    /** Add finished static geometry. cast: true for street-level things whose own shape should throw the shadow. */
    add(name, builder, { cast = false } = {}) { if (!builder.count) return null; const m = new THREE.Mesh(builder.geometry(), mat); m.name = name; m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false; world.add(m); return m; },
    tick(fn) { ticks.push(fn); },
  };
  for (const b of Object.values(BUILDINGS)) collide.poly(b.poly);

  const parts = ['ground', 'landmarks', 'west', 'east', 'backdrop', 'signs', 'storefronts', 'props', 'hideout', 'traffic', 'streetlife', 'trash', 'deliveries', 'fame'];
  let solids = [];
  for (let i = 0; i < parts.length; i++) {
    progress((i + .5) / parts.length * .6); await idle();
    if (parts[i] === 'fame') solids = world.children.filter((m) => m.isMesh && !m.isInstancedMesh && m.geometry.attributes.position && m.material.depthWrite && !m.material.transparent); // the last part moves every round
    const had = new Set(world.children); (await import(`./city/${parts[i]}.js`)).build(ctx);
    if (!LOOSE.has(parts[i])) for (const m of world.children) if (!had.has(m) && m.isMesh && !m.isInstancedMesh && m.geometry.attributes.position) leaning.push(m.geometry);
  }
  ctx.fame.place(1 + Math.floor(Math.random() * 1e9)); // every round deals them again
  // Buildings throw shadows from simple hidden volumes, not from their thousands of windows.
  const hidden = paint(); hidden.colorWrite = false; hidden.depthWrite = false;
  const cast = new THREE.Mesh(casters.geometry(), hidden); leaning.push(cast.geometry); cast.castShadow = true; cast.frustumCulled = false; world.add(cast);
  const plates = new THREE.Mesh(decals.b.geometry(), paint({ map: decals.texture(), alphaTest: .5 })); plates.receiveShadow = true; world.add(plates);
  if (wallDecals.b.count) { const w = new THREE.Mesh(wallDecals.b.geometry(), paint({ map: wallDecals.texture(), alphaTest: .5 })); w.receiveShadow = true; leaning.push(w.geometry); world.add(w); }
  for (const g of new Set(leaning)) lean(g);

  progress(.62); await idle(); try { (await import('./city/edges.js')).edges(solids, collide); solids = null; } catch (e) { console.error('Edges:', e); }
  const walkers = ctx.walkers = buildWalkers({ low }); let strays = await guests('./game/strays.js', 'registerStrays'), visitors = await guests('./game/visitors.js', 'registerVisitors'), crowd;
  progress(.66); await idle();
  { const before = new Set(world.children), cap = walkers.length + 90;
    try { crowd = new Crowd(world, PEOPLE, cap, ctx); }
    catch (e) { // one of the guests cannot be built: the street without them
      if (!strays && !visitors) throw e; console.error('Left out: strays and visitors.', e); strays = visitors = null; for (const k of Object.keys(PEOPLE)) if (k.includes(':')) delete PEOPLE[k];
      for (const m of [...world.children]) if (!before.has(m)) world.remove(m); crowd = new Crowd(world, PEOPLE, cap, ctx);
    } }
  ctx.crowd = crowd; const player = ctx.player = new Player(camera, canvas, collide, movers); player.fend = (p, y) => crowd.fend(p, y);

  const lens = () => { const w = innerWidth, h = innerHeight; camera.aspect = w / h; camera.fov = w > h ? 62 : 74; camera.updateProjectionMatrix(); };
  const fit = () => { const w = innerWidth, h = innerHeight, pr = Math.min(devicePixelRatio || 1, low ? 1.25 : 1.6); renderer.setPixelRatio(pr); renderer.setSize(w, h, false); post.size(w, h, pr); lens(); };
  addEventListener('resize', fit); fit();

  const play = new Play({ renderer, scene, world, camera, sun, post, ctx, ticks, walkers, crowd, player, strays, visitors, fit: lens });
  await play.load((k) => progress(.72 + k * .28));

  // Shared world clock: everyone in a party sees the same cars and the same crowd.
  const clock = () => (Date.now() / 1000 - lost.world) % 172800, pause = new Pause(play, player);
  let last = performance.now(), seen = 0, broken = false;
  function frame(now) {
    requestAnimationFrame(frame);
    const real = Math.max(0, (now - last) / 1000), rate = pause.step(real), dt = Math.max(1e-4, Math.min(.05, real) * rate); last = now;
    if (rate === 0) { if (pause.redraw) { pause.redraw = false; renderer.info.reset(); post.render(clock(), dt); } return; } // time stands still: the last picture stays
    pause.redraw = false;
    try { play.frame(clock(), dt); } catch (e) { if (!broken) { broken = true; console.error(e); } }
    if (seen < 5 && ++seen === 5) document.body.classList.add('ready'); // the street has thrown its shadows; now it may be hidden
  }

  $('solo').onclick = () => { if (!player.on) play.begin(); };
  $('coop').onsubmit = async (e) => {
    e.preventDefault(); if (player.on) return; const code = cleanCode($('code').value); if (!code) { note.textContent = 'Type a party code. Friends type the same one.'; return; }
    note.textContent = 'Joining…'; $('go').disabled = $('solo').disabled = true;
    try { let gone = false, left = false; const party = await join(code, (m, ids) => { if (!left) play.onPlayers(m, ids); }, () => { if (left) return; gone = true; play.onLost(); }); play.left = () => { left = true; play.left = null; }; note.textContent = ''; $('code').blur(); play.begin(gone ? null : party); }
    catch (err) { note.textContent = err.message; }
    $('go').disabled = $('solo').disabled = false;
  };
  requestAnimationFrame(frame);
}
boot().catch((e) => { console.error(e); note.textContent = 'The game could not start: ' + e.message; document.body.classList.add('failed'); });
