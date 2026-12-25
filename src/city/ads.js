// THE PAINTED ADVERTS: finished pictures from /ads. They are all in before the signs and storefronts are built.
// A picture that is missing, broken or too slow is simply not there; whoever wanted it hangs something else.
const NAMES = ['bakker-pano', 'bakker-tall', 'bakker-bill', 'allowed-pano', 'allowed-tall', 'allowed-bill', 'stay-wide', 'stay-square', 'stay-tall',
  'flipper-hero', 'flipper-tall', 'flipper-small', 'mosterd-strip', 'mosterd-square', 'mosterd-small', 'stroop-wide', 'stroop-hero', 'stroop-bill',
  'ding-pano', 'ding-tall', 'mart-wide', 'mart-small', 'beau-tall', 'beau-hero', 'put-square', 'put-strip', 'slavink-tall', 'steko-square', 'steko-hero', 'steko-bill',
  // version 4: a second look for every brand
  'allowed-square', 'bakker-hero', 'beau-square', 'ding-hero', 'flipper-wide', 'mart-tall', 'mosterd-tall', 'stroop-tall', 'put-tall', 'slavink-hero', 'steko-tall',
  'stay-dust', 'stay-hello', 'stay-twee', 'stay-line', 'laxi-wide', 'laxi-tall', 'laxi-square', 'laxi-bill', 'laxi-strip'];
const PATIENCE = 12000; // ms, for all of them together

const pictures = new Map(), late = new Promise((r) => setTimeout(r, PATIENCE));
await Promise.all(NAMES.map((name) => {
  const img = new Image(); img.src = new URL(`../../ads/${name}.webp`, import.meta.url).href;
  return Promise.race([img.decode().then(() => { pictures.set(name, img); }).catch(() => { console.warn('Advert left out:', name); }), late]);
}));

/** The picture, or null. It is handed out once and then forgotten, so its pixels do not stay in memory. */
export function take(name) { const img = pictures.get(name) || null; pictures.delete(name); return img; }
