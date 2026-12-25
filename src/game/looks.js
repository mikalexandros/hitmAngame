// WARDROBE. Every outfit in the crowd: plain data for buildMan / buildWoman in people.js, plus the words a witness would use.
// All looks of one person share that person's bones and clips (the same objects), so the animation is baked once for all of them.
import { PAL } from '../style.js';
import { mix } from '../kit.js';
import { PEOPLE } from '../people.js';

const CAP = 48, CAP_BASE = 64; // most of one look on screen at once; two instanced meshes (near, far) per look

// Skin and hair tones, all mixed from the city palette.
const fair = mix(PAL.skinB, PAL.cream, .22), olive = mix(PAL.skinA, PAL.ochre, .16), tan = mix(PAL.skinA, PAL.umber, .18), brown = mix(PAL.skinA, PAL.umber, .46), deep = mix(PAL.skinA, PAL.umber, .68);
const black = mix(PAL.hairA, PAL.ink, .60), grey = mix(PAL.steel, PAL.bone, .30), silver = mix(PAL.bone, PAL.steel, .28), blond = mix(PAL.ochre, PAL.cream, .40), chestnut = mix(PAL.hairB, PAL.umber, .45), ginger = mix(PAL.rust, PAL.ochre, .35);
// Cloth.
const jeans = mix(PAL.denim, PAL.navy, .45), paleJeans = mix(PAL.denim, PAL.steel, .28), charcoal = mix(PAL.slate, PAL.soot, .55), leather = mix(PAL.ink, PAL.umber, .18), orange = mix(PAL.rust, PAL.cab, .38), teal = mix(PAL.copper, PAL.glassTeal, .55), moss = mix(PAL.bottle, PAL.ochre, .28), wine = mix(PAL.oxblood, PAL.red, .22), scarlet = mix(PAL.red, PAL.oxblood, .30), mustard = mix(PAL.cab, PAL.ochre, .45), heather = mix(PAL.steel, PAL.bone, .22);

/** kind -> { tags, look, rare }. tags = what you would call out on the street; no two people share a set. rare = never dealt to passers-by. */
export const LOOKS = {
  // ── men ──
  'man': { tags: ['navy overcoat', 'red tie', 'side-parted dark hair'], look: {} },
  'man#1': { tags: ['grey suit', 'yellow tie', 'bald', 'glasses', 'short beard'], look: {
    cloth: charcoal, lapel: mix(charcoal, PAL.steel, .14), lining: PAL.navy, tie: mustard, hem: .80, trousers: charcoal, shoes: PAL.ink,
    skin: brown, hair: black, hairStyle: 'bald', beard: .0065, glasses: 'clear', face: { jaw: .03, F: { chin: 1.1, noseW: 1.14, lip: 1.05 }, stubble: .1 } } },
  'man#2': { tags: ['orange puffer jacket', 'green beanie', 'blue jeans'], look: {
    cut: 'zip', cloth: orange, trim: mix(orange, PAL.ink, .30), lining: PAL.soot, hem: .865, bulk: .020, cinch: .014, quilt: .011, collar: 'stand', pockets: 'slant', hat: 'beanie', hatCol: PAL.bottle, hatTrim: mix(PAL.bottle, PAL.cream, .10),
    trousers: jeans, jeans: true, trainers: PAL.bone, skin: tan, hair: black, face: { stubble: .24 } } },
  'man#3': { tags: ['black leather jacket', 'grey hoodie', 'sunglasses'], look: {
    cut: 'zip', cloth: leather, trim: mix(leather, PAL.steel, .12), lining: PAL.soot, hem: .872, collar: 'hood', hoodCol: heather, under: heather, pockets: 'slant', glasses: 'dark',
    trousers: mix(PAL.soot, PAL.navy, .3), jeans: true, shoes: PAL.ink, skin: olive, hair: black, hairStyle: 'crop', face: { jaw: .04, F: { chin: 1.35, cheek: 1.15 }, stubble: .34 } } },
  'man#4': { tags: ['camel coat', 'flat cap', 'green scarf', 'grey moustache', 'stout'], look: {
    cloth: PAL.camel, lapel: mix(PAL.camel, PAL.umber, .14), lining: PAL.umber, neckwear: 'scarf', scarf: PAL.bottle, bulk: .010, belly: .050, trousers: mix(PAL.umber, PAL.soot, .55), hat: 'flat', hatCol: mix(PAL.umber, PAL.slate, .35),
    skin: mix(PAL.skinB, PAL.skinA, .5), hair: grey, hairStyle: 'crop', moustache: true, beardCol: grey, face: { jaw: .09, F: { hollow: .3, cheek: 1.2, nose: 1.14, noseW: 1.16 }, stubble: .08 } } },
  'man#5': { tags: ['green parka', 'red backpack', 'curly black hair'], look: {
    cut: 'zip', cloth: moss, trim: mix(moss, PAL.umber, .30), lining: PAL.ochre, hem: .725, bulk: .010, box: .014, collar: 'stand', collarCol: mix(moss, PAL.umber, .30), pockets: 'cargo', pack: scarlet,
    trousers: jeans, jeans: true, shoes: mix(PAL.camel, PAL.umber, .35), skin: deep, hair: black, hairStyle: 'curls', face: { F: { lip: 1.12, noseW: 1.18, hollow: .8 }, stubble: .05 } } },
  'man#6': { tags: ['teal windbreaker', 'red cap', 'camera', 'backpack', 'tourist'], look: {
    cut: 'zip', cloth: teal, trim: PAL.cream, zip: PAL.cream, lining: PAL.slate, hem: .860, bulk: .006, belly: .022, cinch: .008, collar: 'stand', pockets: 'slant', hat: 'cap', hatCol: PAL.red, pack: PAL.slate, camera: true,
    trousers: mix(PAL.sand, PAL.bone, .25), jeans: true, trainers: PAL.white, skin: fair, hair: ginger, face: { jaw: .05, F: { chin: .95, hollow: .5 }, stubble: .06 } } },
  'man#7': { tags: ['denim jacket', 'headphones', 'white trainers', 'brown hair'], look: {
    cut: 'zip', cloth: PAL.denim, trim: mix(PAL.denim, PAL.navy, .30), zip: PAL.copper, lining: PAL.bone, hem: .868, collar: 'shirt', under: PAL.white, pockets: 'chest', phones: PAL.bone,
    trousers: PAL.soot, jeans: true, trainers: PAL.white, skin: mix(PAL.skinB, PAL.skinA, .35), hair: chestnut, hairAlt: PAL.hairB, face: { jaw: -.03, F: { chin: .9, brow: .95 }, eye: { bag: false }, stubble: .08 } } },
  'man#8': { tags: ['worn brown coat', 'grey beanie', 'full grey beard'], look: {
    cut: 'zip', cloth: mix(PAL.umber, PAL.sand, .24), trim: mix(PAL.umber, PAL.ink, .18), zip: PAL.umber, lining: PAL.umber, hem: .600, bulk: .012, box: .020, collar: 'shirt', collarCol: mix(PAL.umber, PAL.sand, .40), under: PAL.rust, pockets: 'cargo', hat: 'beanie', hatCol: mix(PAL.slate, PAL.umber, .25),
    trousers: mix(PAL.slate, PAL.umber, .45), jeans: true, shoes: PAL.umber, gloves: mix(PAL.soot, PAL.umber, .3), skin: tan, hair: grey, beard: .0135, moustache: true, beardCol: grey, face: { F: { hollow: 1.3, cheek: 1.15, brow: 1.3 } } } },
  'man#9': { tags: ['red bomber jacket', 'shaved head', 'messenger bag'], look: {
    cut: 'zip', cloth: scarlet, trim: mix(scarlet, PAL.ink, .30), lining: PAL.ink, band: mix(PAL.ink, PAL.oxblood, .25), hem: .868, bulk: .010, cinch: .016, collar: 'rib', pockets: 'slant', satchel: PAL.slate,
    trousers: PAL.soot, jeans: true, trainers: PAL.ink, sole: PAL.bone, skin: deep, hair: black, hairStyle: 'crop', face: { jaw: .02, F: { chin: 1.3, lip: 1.1, noseW: 1.12 }, stubble: .12 } } },
  'man#10': { tags: ['light grey coat', 'black roll-neck', 'blond hair', 'glasses'], look: {
    cloth: heather, lapel: mix(heather, PAL.slate, .16), lining: PAL.slate, neckwear: 'roll', shirt: PAL.ink, hem: .640, trousers: mix(PAL.ink, PAL.slate, .15), shoes: PAL.ink, skin: fair, hair: blond, hairAlt: PAL.sand, glasses: 'clear', frames: PAL.umber, face: { jaw: -.02, F: { chin: 1.05, nose: 1.08 }, stubble: .05, iris: PAL.glassBlue } } },
  'man#11': { rare: true, tags: ['police officer', 'uniform', 'peaked hat'], look: {
    cut: 'zip', cloth: mix(PAL.navy, PAL.ink, .38), trim: mix(PAL.navy, PAL.ink, .58), lining: PAL.ink, hem: .862, bulk: .010, collar: 'shirt', under: PAL.ink, pockets: 'none', badge: true, hat: 'police', hatCol: mix(PAL.navy, PAL.ink, .38),
    trousers: mix(PAL.navy, PAL.ink, .50), shoes: PAL.ink, skin: PAL.skinA, hair: PAL.hairA, face: { jaw: .05, F: { chin: 1.3 }, stubble: .10 } } },

  // ── women ──
  'woman': { tags: ['camel belted coat', 'auburn bob', 'brown boots'], look: {} },
  'woman#1': { tags: ['long black puffer coat', 'yellow scarf', 'dark bun'], look: {
    cut: 'zip', cloth: mix(PAL.ink, PAL.slate, .16), trim: PAL.ink, lining: PAL.soot, hem: .560, bulk: .016, box: .024, quilt: .010, collar: 'stand', pockets: 'slant', scarf: mustard, trousers: PAL.soot, boots: PAL.ink,
    skin: olive, hair: black, hairStyle: 'bun', ears: true, face: { F: { cheek: 1.2, nose: .92 } } } },
  'woman#2': { tags: ['red belted coat', 'black bob', 'sunglasses'], look: {
    cloth: scarlet, facing: mix(scarlet, PAL.ink, .12), belt: PAL.ink, lining: PAL.ink, roll: PAL.ink, hem: .520, trousers: PAL.ink, boots: PAL.ink, skin: fair, hair: black, glasses: 'dark', gloves: PAL.ink } },
  'woman#3': { tags: ['black leather jacket', 'brown ponytail', 'headphones', 'blue jeans'], look: {
    cut: 'zip', cloth: leather, trim: mix(leather, PAL.steel, .12), lining: PAL.oxblood, hem: .826, box: .016, collar: 'shirt', under: PAL.white, pockets: 'slant', phones: PAL.copper, trousers: paleJeans, trainers: PAL.white,
    skin: mix(PAL.skinB, PAL.skinA, .3), hair: chestnut, hairAlt: PAL.hairB, hairStyle: 'pony', ears: true, face: { F: { chin: 1 } } } },
  'woman#4': { tags: ['olive parka', 'red beanie', 'blond hair'], look: {
    cut: 'zip', cloth: mix(moss, PAL.sand, .22), trim: mix(moss, PAL.umber, .28), lining: PAL.cream, hem: .690, bulk: .010, box: .022, collar: 'hood', hoodCol: mix(moss, PAL.sand, .22), under: PAL.cream, pockets: 'cargo', hat: 'beanie', hatCol: scarlet, trousers: jeans, boots: PAL.umber,
    skin: fair, hair: blond, hairStyle: 'bob', face: { iris: PAL.glassBlue } } },
  'woman#5': { tags: ['navy belted coat', 'cream beret', 'glasses'], look: {
    cloth: mix(PAL.navy, PAL.glassBlue, .20), lining: PAL.steel, roll: PAL.cream, hem: .500, trousers: PAL.soot, boots: PAL.ink, hat: 'beret', hatCol: PAL.cream, skin: brown, hair: black, hairStyle: 'bob', glasses: 'clear', frames: PAL.oxblood, face: { F: { lip: 1.35, noseW: .98, nose: .88 } } } },
  'woman#6': { tags: ['grey coat', 'blue headscarf', 'brown shoulder bag'], look: {
    cloth: mix(PAL.granite, PAL.slate, .30), lining: PAL.slate, roll: mix(PAL.denim, PAL.glassBlue, .4), headscarf: mix(PAL.denim, PAL.steel, .22), handbag: mix(PAL.rust, PAL.umber, .45), trousers: PAL.soot, boots: PAL.umber, skin: tan, hair: black, face: { F: { brow: .55, nose: .95 } } } },
  'woman#7': { tags: ['denim jacket', 'big curly hair', 'white hood', 'red trainers'], look: {
    cut: 'zip', cloth: paleJeans, trim: PAL.denim, zip: PAL.copper, lining: PAL.bone, hem: .826, box: .020, collar: 'hood', hoodCol: PAL.bone, under: PAL.bone, pockets: 'chest', trousers: PAL.soot, trainers: scarlet,
    skin: deep, hair: mix(PAL.hairA, PAL.umber, .3), hairStyle: 'cloud', face: { F: { lip: 1.4, noseW: 1.02, nose: .86, cheek: 1.2 } } } },
  'woman#8': { tags: ['dark red coat', 'short silver hair', 'glasses', 'umbrella'], look: {
    cloth: wine, facing: mix(wine, PAL.ink, .18), belt: mix(wine, PAL.ink, .40), lining: PAL.sand, roll: PAL.bone, handbag: PAL.soot, umbrella: PAL.bottle, trousers: charcoal, boots: PAL.ink, skin: PAL.skinB, hair: silver, hairAlt: PAL.steel, hairStyle: 'part', ears: true, glasses: 'clear', frames: PAL.soot,
    face: { F: { hollow: 1.15, cheek: 1.1, lip: .9 }, eye: { bag: true, wing: 1.04 } } } },
  'woman#9': { tags: ['yellow puffer jacket', 'black ponytail', 'blue backpack'], look: {
    cut: 'zip', cloth: mustard, trim: mix(mustard, PAL.ink, .30), lining: PAL.soot, hem: .818, bulk: .016, box: .022, cinch: .010, quilt: .010, collar: 'stand', pockets: 'slant', pack: mix(PAL.denim, PAL.navy, .3), trousers: PAL.ink, trainers: PAL.bone,
    skin: mix(PAL.skinB, PAL.ochre, .10), hair: black, hairStyle: 'pony', ears: true, face: { F: { nose: .74, socket: .6 } } } },
};

/** Adds every look to PEOPLE as a kind of its own. Safe to call again. */
export function registerLooks(people = PEOPLE) {
  for (const [kind, { look, rare }] of Object.entries(LOOKS)) {
    const base = people[kind.split('#')[0]]; if (!base) continue;
    if (!kind.includes('#')) { base.cap ??= CAP_BASE; continue; }
    people[kind] ??= { bones: base.bones, clips: base.clips, stride: base.stride, build: (lod) => base.build(lod, look), cap: CAP, rare: !!rare };
  }
  return people;
}
registerLooks(PEOPLE); // whoever imports this file, or paths.js, finds the wardrobe filled
