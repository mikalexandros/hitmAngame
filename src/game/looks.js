// WARDROBE. Everybody in the crowd: plain data for buildMan / buildWoman in people.js, plus the words a witness would use.
// Each of them is somebody: a face of their own (base = one of the FACES in anatomy.js, seed = everything small about it, age 0..1), skin, hair, ears,
// hands, limbs and height. All looks of one person share that person's bones and clips (the same objects), so the animation is baked once for all of them.
import { PAL } from '../style.js';
import { mix } from '../kit.js';
import { PEOPLE } from '../people.js';

const CAP = 48, CAP_BASE = 64; // most of one look on screen at once; two instanced meshes (near, far) per look

// Skin and hair tones, all mixed from the city palette.
const fair = mix(PAL.skinB, PAL.cream, .22), rosy = mix(mix(PAL.skinB, PAL.cream, .12), PAL.rust, .08), light = mix(PAL.skinB, PAL.skinA, .35), golden = mix(PAL.skinB, PAL.ochre, .12), olive = mix(PAL.skinA, PAL.ochre, .16), tan = mix(PAL.skinA, PAL.umber, .18), brown = mix(PAL.skinA, PAL.umber, .46), warmBrown = mix(mix(PAL.skinA, PAL.umber, .36), PAL.rust, .12), deep = mix(PAL.skinA, PAL.umber, .68);
const black = mix(PAL.hairA, PAL.ink, .60), grey = mix(PAL.steel, PAL.bone, .30), silver = mix(PAL.bone, PAL.steel, .28), blond = mix(PAL.ochre, PAL.cream, .40), chestnut = mix(PAL.hairB, PAL.umber, .45), ginger = mix(PAL.rust, PAL.ochre, .35);
// Cloth.
const jeans = mix(PAL.denim, PAL.navy, .45), paleJeans = mix(PAL.denim, PAL.steel, .28), charcoal = mix(PAL.slate, PAL.soot, .55), leather = mix(PAL.ink, PAL.umber, .18), orange = mix(PAL.rust, PAL.cab, .38), teal = mix(PAL.copper, PAL.glassTeal, .55), moss = mix(PAL.bottle, PAL.ochre, .28), wine = mix(PAL.oxblood, PAL.red, .22), scarlet = mix(PAL.red, PAL.oxblood, .30), mustard = mix(PAL.cab, PAL.ochre, .45), heather = mix(PAL.steel, PAL.bone, .22), tweed = mix(PAL.umber, PAL.sand, .42), royal = mix(PAL.denim, PAL.glassBlue, .45);

/** kind -> { tags, size, look, rare }. tags = what you would call out on the street; no two people share a set. size = height against the plain figure (his 1.78, hers 1.67). rare = never dealt to passers-by. */
export const LOOKS = {
  // ── men ──
  'man': { tags: ['navy overcoat', 'red tie', 'side-parted dark hair'], size: 1, look: {} },
  'man#1': { tags: ['grey suit', 'yellow tie', 'bald', 'glasses', 'short beard'], size: 1.02, look: {
    cloth: charcoal, lapel: mix(charcoal, PAL.steel, .14), lining: PAL.navy, tie: mustard, hem: .80, trousers: charcoal, shoes: PAL.ink,
    skin: brown, hair: black, hairStyle: 'bald', beard: .0065, glasses: 'clear', headK: .985, hand: { bone: .4, long: 1.04 }, face: { base: 'broad', seed: 11, age: .28, stubble: .1 } } },
  'man#2': { tags: ['orange puffer jacket', 'green beanie', 'blue jeans'], size: .985, look: {
    cut: 'zip', cloth: orange, trim: mix(orange, PAL.ink, .30), lining: PAL.soot, hem: .865, bulk: .020, cinch: .014, quilt: .011, collar: 'stand', pockets: 'slant', hat: 'beanie', hatCol: PAL.bottle, hatTrim: mix(PAL.bottle, PAL.cream, .10),
    trousers: jeans, jeans: true, trainers: PAL.bone, skin: tan, hair: black, hand: { fat: 1.04 }, face: { base: 'snub', seed: 23, stubble: .24 } } },
  'man#3': { tags: ['black leather jacket', 'grey hoodie', 'sunglasses'], size: 1.01, look: {
    cut: 'zip', cloth: leather, trim: mix(leather, PAL.steel, .12), lining: PAL.soot, hem: .872, collar: 'hood', hoodCol: heather, under: heather, pockets: 'slant', glasses: 'dark',
    trousers: mix(PAL.soot, PAL.navy, .3), jeans: true, shoes: PAL.ink, skin: olive, hair: black, hairStyle: 'crop', limb: 1.04, neck: 1.07, hand: { width: 1.05, bone: .5 }, face: { base: 'strong', seed: 34, age: .10, stubble: .34 } } },
  'man#4': { tags: ['camel coat', 'flat cap', 'green scarf', 'grey moustache', 'stout'], size: .965, look: {
    cloth: PAL.camel, lapel: mix(PAL.camel, PAL.umber, .14), lining: PAL.umber, neckwear: 'scarf', scarf: PAL.bottle, bulk: .010, belly: .050, trousers: mix(PAL.umber, PAL.soot, .55), hat: 'flat', hatCol: mix(PAL.umber, PAL.slate, .35),
    skin: mix(PAL.skinB, PAL.skinA, .5), hair: grey, hairStyle: 'crop', moustache: true, beardCol: grey, limb: 1.06, neck: 1.12, headK: 1.015, hand: { fat: 1.12, width: 1.06, long: .95 }, face: { base: 'heavy', seed: 45, age: .62, stubble: .08 } } },
  'man#5': { tags: ['green parka', 'red backpack', 'curly black hair'], size: 1.025, look: {
    cut: 'zip', cloth: moss, trim: mix(moss, PAL.umber, .30), lining: PAL.ochre, hem: .725, bulk: .010, box: .014, collar: 'stand', collarCol: mix(moss, PAL.umber, .30), pockets: 'cargo', pack: scarlet,
    trousers: jeans, jeans: true, shoes: mix(PAL.camel, PAL.umber, .35), skin: deep, hair: black, hairStyle: 'curls', limb: .97, neck: .97, hand: { long: 1.07, width: .97 }, face: { base: 'oval', seed: 56, stubble: .05, F: { lip: 1.25, noseW: 1.20 } } } },
  'man#6': { tags: ['teal windbreaker', 'red cap', 'camera', 'backpack', 'tourist'], size: 1.04, look: {
    cut: 'zip', cloth: teal, trim: PAL.cream, zip: PAL.cream, lining: PAL.slate, hem: .860, bulk: .006, belly: .022, cinch: .008, collar: 'stand', pockets: 'slant', hat: 'cap', hatCol: PAL.red, pack: PAL.slate, camera: true,
    trousers: mix(PAL.sand, PAL.bone, .25), jeans: true, trainers: PAL.white, skin: rosy, hair: ginger, neck: 1.05, hand: { fat: 1.08 }, face: { base: 'round', seed: 67, age: .30, stubble: .06, browCol: mix(ginger, PAL.umber, .25) } } },
  'man#7': { tags: ['denim jacket', 'headphones', 'white trainers', 'brown hair'], size: .975, look: {
    cut: 'zip', cloth: PAL.denim, trim: mix(PAL.denim, PAL.navy, .30), zip: PAL.copper, lining: PAL.bone, hem: .868, collar: 'shirt', under: PAL.white, pockets: 'chest', phones: PAL.bone,
    trousers: PAL.soot, jeans: true, trainers: PAL.white, skin: light, hair: chestnut, hairAlt: PAL.hairB, hairStyle: 'fringe', limb: .94, neck: .93, hand: { fat: .94, long: 1.03 }, face: { base: 'narrow', seed: 78, stubble: .04 } } },
  'man#8': { tags: ['worn brown coat', 'grey beanie', 'full grey beard'], size: .98, look: {
    cut: 'zip', cloth: mix(PAL.umber, PAL.sand, .24), trim: mix(PAL.umber, PAL.ink, .18), zip: PAL.umber, lining: PAL.umber, hem: .600, bulk: .012, box: .020, collar: 'shirt', collarCol: mix(PAL.umber, PAL.sand, .40), under: PAL.rust, pockets: 'cargo', hat: 'beanie', hatCol: mix(PAL.slate, PAL.umber, .25),
    trousers: mix(PAL.slate, PAL.umber, .45), jeans: true, shoes: PAL.umber, gloves: mix(PAL.soot, PAL.umber, .3), hand: { cut: true, bone: .8 }, skin: mix(tan, PAL.rust, .06), hair: grey, beard: .0135, moustache: true, beardCol: grey, face: { base: 'lean', seed: 89, age: .80 } } },
  'man#9': { tags: ['red bomber jacket', 'shaved head', 'messenger bag'], size: 1.03, look: {
    cut: 'zip', cloth: scarlet, trim: mix(scarlet, PAL.ink, .30), lining: PAL.ink, band: mix(PAL.ink, PAL.oxblood, .25), hem: .868, bulk: .010, cinch: .016, collar: 'rib', pockets: 'slant', satchel: PAL.slate,
    trousers: PAL.soot, jeans: true, trainers: PAL.ink, sole: PAL.bone, skin: deep, hair: black, hairStyle: 'crop', limb: 1.05, neck: 1.10, headK: .985, hand: { width: 1.06, fat: 1.04, bone: .3 }, face: { base: 'square', seed: 91, stubble: .12, F: { lip: 1.2, noseW: 1.22 } } } },
  'man#10': { tags: ['light grey coat', 'black roll-neck', 'blond hair', 'glasses'], size: 1.05, look: {
    cloth: heather, lapel: mix(heather, PAL.slate, .16), lining: PAL.slate, neckwear: 'roll', shirt: PAL.ink, hem: .640, trousers: mix(PAL.ink, PAL.slate, .15), shoes: PAL.ink, skin: fair, hair: blond, hairAlt: PAL.sand, hairStyle: 'quiff', glasses: 'clear', frames: PAL.umber,
    limb: .96, neck: .95, headK: .97, hand: { long: 1.08, fat: .95, bone: .4 }, face: { base: 'long', seed: 102, age: .12, stubble: .04, iris: mix(PAL.glassBlue, PAL.steel, .25), browCol: mix(blond, PAL.umber, .40) } } },
  'man#11': { rare: true, tags: ['police officer', 'uniform', 'peaked hat'], size: 1.02, look: {
    cut: 'zip', cloth: mix(PAL.navy, PAL.ink, .38), trim: mix(PAL.navy, PAL.ink, .58), lining: PAL.ink, hem: .862, bulk: .010, collar: 'shirt', under: PAL.ink, pockets: 'none', badge: true, hat: 'police', hatCol: mix(PAL.navy, PAL.ink, .38),
    trousers: mix(PAL.navy, PAL.ink, .50), shoes: PAL.ink, skin: PAL.skinA, hair: PAL.hairA, neck: 1.06, hand: { width: 1.04 }, face: { base: 'gentle', seed: 113, age: .32, stubble: .10 } } },
  'man#12': { tags: ['brown tweed jacket', 'thinning white hair', 'blue scarf', 'glasses'], size: .955, look: { // a retired teacher, small and slight
    cloth: tweed, lapel: mix(tweed, PAL.umber, .22), lining: PAL.oxblood, neckwear: 'scarf', scarf: royal, hem: .790, trousers: mix(PAL.slate, PAL.umber, .40), shoes: mix(PAL.umber, PAL.rust, .30), skin: rosy, hair: silver, hairAlt: PAL.steel, hairStyle: 'thin', glasses: 'clear', frames: PAL.ochre,
    limb: .93, neck: .94, hand: { bone: 1, fat: .90 }, face: { base: 'gentle', seed: 124, age: .95, ears: { s: 1.16 }, iris: PAL.steel, browCol: mix(silver, PAL.steel, .4) } } },
  'man#13': { tags: ['green bomber jacket', 'black quiff', 'white trainers'], size: .99, look: {
    cut: 'zip', cloth: mix(PAL.bottle, PAL.copper, .18), trim: mix(PAL.bottle, PAL.ink, .35), zip: PAL.ochre, lining: orange, band: mix(PAL.bottle, PAL.ink, .45), hem: .866, bulk: .010, cinch: .015, collar: 'rib', pockets: 'slant',
    trousers: mix(PAL.ink, PAL.slate, .22), jeans: true, trainers: PAL.white, skin: golden, hair: black, hairAlt: PAL.slate, hairStyle: 'quiff', limb: .95, neck: .95, hand: { long: 1.05, fat: .93 }, face: { base: 'wide', seed: 135 } } },
  'man#14': { tags: ['blue suit', 'open collar', 'black moustache'], size: .97, look: {
    cloth: mix(PAL.denim, PAL.navy, .35), lapel: mix(PAL.denim, PAL.navy, .20), lining: PAL.copper, neckwear: 'open', shirt: PAL.white, hem: .800, belly: .020, trousers: mix(PAL.denim, PAL.navy, .35), shoes: mix(PAL.umber, PAL.ink, .30), skin: warmBrown, hair: black, hairAlt: PAL.umber, hairStyle: 'part', moustache: true,
    neck: 1.03, hand: { fat: 1.05 }, face: { base: 'aquiline', seed: 146, age: .38, stubble: .16 } } },
  'man#15': { tags: ['dark red parka', 'black cap', 'ginger beard', 'stout'], size: 1.045, look: { // a big, soft man
    cut: 'zip', cloth: mix(wine, PAL.umber, .18), trim: mix(wine, PAL.ink, .40), lining: PAL.camel, hem: .740, bulk: .016, belly: .046, box: .022, collar: 'hood', hoodCol: mix(wine, PAL.umber, .18), under: PAL.steel, pockets: 'cargo', hat: 'cap', hatCol: PAL.ink, hatTrim: mix(PAL.ink, PAL.slate, .2),
    trousers: jeans, jeans: true, shoes: mix(PAL.camel, PAL.umber, .50), skin: fair, hair: ginger, beard: .0100, moustache: true, limb: 1.12, neck: 1.16, headK: 1.02, hand: { fat: 1.16, width: 1.08 }, face: { base: 'heavy', seed: 157, age: .15, browCol: mix(ginger, PAL.umber, .2) } } },

  // ── women ──
  'woman': { tags: ['camel belted coat', 'auburn bob', 'brown boots'], size: 1, look: {} },
  'woman#1': { tags: ['long black puffer coat', 'yellow scarf', 'dark bun'], size: .97, look: {
    cut: 'zip', cloth: mix(PAL.ink, PAL.slate, .16), trim: PAL.ink, lining: PAL.soot, hem: .560, bulk: .016, box: .024, quilt: .010, collar: 'stand', pockets: 'slant', scarf: mustard, trousers: PAL.soot, boots: PAL.ink,
    skin: olive, hair: black, hairStyle: 'bun', ears: true, hand: { long: .97 }, face: { base: 'oval', seed: 211, age: .10 } } },
  'woman#2': { tags: ['red belted coat', 'black bob', 'sunglasses'], size: 1.04, look: {
    cloth: scarlet, facing: mix(scarlet, PAL.ink, .12), belt: PAL.ink, lining: PAL.ink, roll: PAL.ink, hem: .520, trousers: PAL.ink, boots: PAL.ink, skin: fair, hair: black, glasses: 'dark', gloves: PAL.ink, limb: .95, neck: .95, headK: .98, face: { base: 'hawk', seed: 222, age: .22, lip: mix(PAL.red, PAL.oxblood, .45) } } },
  'woman#3': { tags: ['black leather jacket', 'brown ponytail', 'headphones', 'blue jeans'], size: 1.01, look: {
    cut: 'zip', cloth: leather, trim: mix(leather, PAL.steel, .12), lining: PAL.oxblood, hem: .826, box: .016, collar: 'shirt', under: PAL.white, pockets: 'slant', phones: PAL.copper, trousers: paleJeans, trainers: PAL.white,
    skin: light, hair: chestnut, hairAlt: PAL.hairB, hairStyle: 'pony', ears: true, hand: { nails: mix(PAL.ink, PAL.oxblood, .4) }, face: { base: 'square', seed: 233 } } },
  'woman#4': { tags: ['olive parka', 'red beanie', 'blond hair'], size: .985, look: {
    cut: 'zip', cloth: mix(moss, PAL.sand, .22), trim: mix(moss, PAL.umber, .28), lining: PAL.cream, hem: .690, bulk: .010, box: .022, collar: 'hood', hoodCol: mix(moss, PAL.sand, .22), under: PAL.cream, pockets: 'cargo', hat: 'beanie', hatCol: scarlet, trousers: jeans, boots: PAL.umber,
    skin: rosy, hair: blond, hairStyle: 'bob', limb: 1.03, face: { base: 'snub', seed: 244, iris: mix(PAL.glassBlue, PAL.steel, .2), browCol: mix(blond, PAL.umber, .45) } } },
  'woman#5': { tags: ['navy belted coat', 'cream beret', 'glasses'], size: .99, look: {
    cloth: mix(PAL.navy, PAL.glassBlue, .20), lining: PAL.steel, roll: PAL.cream, hem: .500, trousers: PAL.soot, boots: PAL.ink, hat: 'beret', hatCol: PAL.cream, skin: brown, hair: black, hairStyle: 'bob', glasses: 'clear', frames: PAL.oxblood, hand: { nails: PAL.oxblood }, face: { base: 'broad', seed: 255, age: .12 } } },
  'woman#6': { tags: ['grey coat', 'blue headscarf', 'brown shoulder bag'], size: .975, look: {
    cloth: mix(PAL.granite, PAL.slate, .30), lining: PAL.slate, roll: mix(PAL.denim, PAL.glassBlue, .4), headscarf: mix(PAL.denim, PAL.steel, .22), handbag: mix(PAL.rust, PAL.umber, .45), trousers: PAL.soot, boots: PAL.umber, skin: tan, hair: black, limb: 1.03, hand: { fat: 1.05 }, face: { base: 'aquiline', seed: 266, age: .30 } } },
  'woman#7': { tags: ['denim jacket', 'big curly hair', 'white hood', 'red trainers'], size: 1.025, look: {
    cut: 'zip', cloth: paleJeans, trim: PAL.denim, zip: PAL.copper, lining: PAL.bone, hem: .826, box: .020, collar: 'hood', hoodCol: PAL.bone, under: PAL.bone, pockets: 'chest', trousers: PAL.soot, trainers: scarlet,
    skin: deep, hair: mix(PAL.hairA, PAL.umber, .3), hairStyle: 'cloud', limb: .97, hand: { long: 1.05, nails: mustard }, face: { base: 'heart', seed: 277, F: { lip: 1.45, noseW: 1.05 } } } },
  'woman#8': { tags: ['dark red coat', 'short silver hair', 'glasses', 'umbrella'], size: .96, look: {
    cloth: wine, facing: mix(wine, PAL.ink, .18), belt: mix(wine, PAL.ink, .40), lining: PAL.sand, roll: PAL.bone, handbag: PAL.soot, umbrella: PAL.bottle, trousers: charcoal, boots: PAL.ink, skin: PAL.skinB, hair: silver, hairAlt: PAL.steel, hairStyle: 'part', ears: true, glasses: 'clear', frames: PAL.soot,
    limb: .96, neck: .96, hand: { bone: .8, fat: .92 }, face: { base: 'lean', seed: 288, age: .82, browCol: mix(silver, PAL.steel, .5) } } },
  'woman#9': { tags: ['yellow puffer jacket', 'black ponytail', 'blue backpack'], size: .965, look: {
    cut: 'zip', cloth: mustard, trim: mix(mustard, PAL.ink, .30), lining: PAL.soot, hem: .818, bulk: .016, box: .022, cinch: .010, quilt: .010, collar: 'stand', pockets: 'slant', pack: mix(PAL.denim, PAL.navy, .3), trousers: PAL.ink, trainers: PAL.bone,
    skin: golden, hair: black, hairStyle: 'pony', ears: true, hand: { size: .96 }, face: { base: 'wide', seed: 299 } } },
  'woman#10': { tags: ['green belted coat', 'grey curly hair', 'brown shoulder bag'], size: .98, look: { // a grandmother, broad and upright
    cloth: mix(PAL.bottle, PAL.copper, .22), facing: mix(PAL.bottle, PAL.ink, .20), belt: PAL.umber, lining: PAL.ochre, roll: mustard, hem: .490, bulk: .012, belly: .022, box: .020, handbag: mix(PAL.umber, PAL.rust, .35), trousers: PAL.soot, boots: PAL.umber, skin: warmBrown, hair: grey, hairStyle: 'cloud', limb: 1.08, neck: 1.08, hand: { fat: 1.10, width: 1.04 },
    face: { base: 'gentle', seed: 310, age: .66, F: { lip: 1.25, noseW: 1.12 }, browCol: mix(grey, PAL.umber, .35) } } },
  'woman#11': { tags: ['cream jacket', 'black topknot', 'green scarf', 'white trainers'], size: 1.03, look: {
    cut: 'zip', cloth: mix(PAL.cream, PAL.bone, .4), trim: PAL.sand, zip: PAL.ochre, lining: PAL.camel, hem: .812, box: .018, bulk: .008, collar: 'stand', pockets: 'slant', scarf: PAL.bottle, trousers: jeans, trainers: PAL.white,
    skin: mix(golden, PAL.cream, .15), hair: black, hairAlt: PAL.umber, hairStyle: 'topknot', ears: true, limb: .94, neck: .94, headK: .985, hand: { long: 1.06, fat: .92 }, face: { base: 'soft', seed: 321 } } },
  'woman#12': { tags: ['long blue raincoat', 'ginger ponytail', 'yellow boots'], size: 1.05, look: {
    cut: 'zip', cloth: royal, trim: mix(royal, PAL.ink, .28), zip: PAL.cream, lining: PAL.cream, hem: .580, box: .018, collar: 'hood', hoodCol: royal, under: PAL.cream, pockets: 'cargo', trousers: PAL.soot, boots: mustard,
    skin: fair, hair: ginger, hairAlt: PAL.ochre, hairStyle: 'pony', ears: true, neck: .97, hand: { long: 1.05 }, face: { base: 'long', seed: 332, age: .06, iris: mix(PAL.bottle, PAL.steel, .35), browCol: mix(ginger, PAL.umber, .30) } } },
  'woman#13': { tags: ['orange parka', 'short brown hair', 'grey scarf', 'stout'], size: .955, look: {
    cut: 'zip', cloth: mix(orange, PAL.umber, .12), trim: mix(orange, PAL.umber, .40), lining: PAL.soot, hem: .700, bulk: .016, belly: .034, box: .032, collar: 'stand', pockets: 'cargo', scarf: heather, trousers: charcoal, trainers: PAL.slate, sole: PAL.bone,
    skin: light, hair: chestnut, hairAlt: PAL.hairB, hairStyle: 'part', ears: true, limb: 1.12, neck: 1.12, headK: 1.01, hand: { fat: 1.14, long: .95 }, face: { base: 'round', seed: 343, age: .34 } } },
};

/** Adds every look to PEOPLE as a kind of its own. Safe to call again. size is there for whoever deals out heights (out.s = PEOPLE[kind].size, give or take two hundredths). */
export function registerLooks(people = PEOPLE) {
  for (const [kind, { look, rare, size = 1 }] of Object.entries(LOOKS)) {
    const base = people[kind.split('#')[0]]; if (!base) continue;
    if (!kind.includes('#')) { base.cap ??= CAP_BASE; base.size ??= size; continue; }
    people[kind] ??= { bones: base.bones, clips: base.clips, stride: base.stride, build: (lod) => base.build(lod, look), cap: CAP, rare: !!rare, size };
  }
  return people;
}
registerLooks(PEOPLE); // whoever imports this file, or paths.js, finds the wardrobe filled
