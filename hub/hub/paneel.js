// Panelen: hoe de bediening van een module eruitziet.
// Een paneel is een raster van 12 kolommen met onderdelen (knop, schakelaar, meter, ...), elk gekoppeld
// aan een functie van de module. De Hub maakt er zelf een uit de functies (genereer); een module mag
// er zelf een voorstellen (info.paneel).
'use strict';
const crypto = require('node:crypto');

const KOLOMMEN = 12;

// Soorten onderdelen: standaardmaat (b x h) en welke functietypes ze kunnen gebruiken
const SOORTEN = {
  knop:       { w: 3, h: 1, types: ['knop', 'schakelaar'] },
  schakelaar: { w: 4, h: 1, types: ['schakelaar'] },
  lamp:       { w: 2, h: 2, types: ['lamp', 'schakelaar'] },
  meter:      { w: 4, h: 3, types: ['sensor', 'schuif'] },
  getal:      { w: 3, h: 2, types: ['sensor', 'schuif', 'tekst'] },
  grafiek:    { w: 6, h: 3, types: ['sensor', 'schuif'] },
  schuif:     { w: 6, h: 1, types: ['schuif'] },
  tekst:      { w: 4, h: 1, types: ['tekst', 'sensor', 'lamp', 'schakelaar', 'keuze'] },
  keuze:      { w: 6, h: 1, types: ['keuze'] },
  kop:        { w: 12, h: 1, types: [] },   // een titel, zonder functie
};
const KLEUREN = ['blauw', 'groen', 'rood', 'geel', 'paars', 'grijs'];

const nieuwId = () => crypto.randomBytes(4).toString('hex');

// Zet onderdelen op de eerste vrije plek, van links naar rechts en van boven naar onder
function plaats(onderdelen) {
  const bezet = [];
  const vrij = (x, y, w, h) => bezet.every(b => x + w <= b.x || b.x + b.w <= x || y + h <= b.y || b.y + b.h <= y);
  for (const o of onderdelen) {
    o.w = Math.min(o.w, KOLOMMEN);
    let gevonden = false;
    for (let y = 0; !gevonden && y < 500; y++) {
      for (let x = 0; x + o.w <= KOLOMMEN; x++) {
        if (vrij(x, y, o.w, o.h)) { o.x = x; o.y = y; gevonden = true; break; }
      }
    }
    bezet.push(o);
  }
  return onderdelen;
}

function onderdeel(soort, f, extra = {}) {
  const s = SOORTEN[soort];
  return { id: nieuwId(), soort, w: s.w, h: s.h, titel: f ? f.naam : '', functie: f ? f.id : null, ...extra };
}

function bereik(f) {
  if (typeof f.min === 'number' && typeof f.max === 'number') return { min: f.min, max: f.max };
  if (f.eenheid === '°C') return { min: 0, max: 50 };
  if (f.eenheid === '%') return { min: 0, max: 100 };
  return {};
}

// Een paneel maken uit de functies van een module
function genereer(functies, { soort } = {}) {
  const f = (functies || []).filter(x => x && x.id);
  const uit = [];
  const per = t => f.filter(x => x.type === t);

  if (soort === 'uarm') {
    // Robotarm: STOP bovenaan, gereedschap, schuiven voor de richtingen, dan grijpen en de knoppen
    for (const x of per('knop').filter(k => k.id === 'stop')) uit.push(onderdeel('knop', x, { w: 12, kleur: 'rood', icoon: '⛔' }));
    for (const x of per('keuze')) uit.push(onderdeel('keuze', x, { w: 12 }));
    for (const x of per('schuif')) uit.push(onderdeel('schuif', x, { w: 12, eenheid: x.eenheid, ...bereik(x) }));
    for (const x of per('schakelaar')) uit.push(onderdeel('schakelaar', x, { kleur: x.kleur || (/pomp|zuig/i.test(x.id) ? 'blauw' : 'groen') }));
    for (const x of per('knop').filter(k => k.id !== 'stop')) uit.push(onderdeel('knop', x, { w: 4 }));
    for (const x of per('tekst')) uit.push(onderdeel('tekst', x, { w: 12 }));
    return { versie: 1, kolommen: KOLOMMEN, onderdelen: plaats(uit) };
  }
  for (const x of per('keuze')) uit.push(onderdeel('keuze', x));

  for (const x of per('lamp')) uit.push(onderdeel('lamp', x));
  const sensoren = per('sensor');
  sensoren.forEach((x, i) => {
    const b = bereik(x);
    uit.push(onderdeel(b.min !== undefined ? 'meter' : 'getal', x, { eenheid: x.eenheid, ...b }));
    if (i === 0) uit.push(onderdeel('grafiek', x, { eenheid: x.eenheid }));   // de eerste sensor ook als grafiek
  });
  for (const x of per('schuif')) uit.push(onderdeel('schuif', x, { eenheid: x.eenheid, ...bereik(x) }));
  for (const x of per('schakelaar')) uit.push(onderdeel('schakelaar', x));
  for (const x of per('knop')) uit.push(onderdeel('knop', x, x.kleur ? { kleur: x.kleur } : {}));
  for (const x of per('tekst')) uit.push(onderdeel('tekst', x, { w: 6 }));
  return { versie: 1, kolommen: KOLOMMEN, onderdelen: plaats(uit) };
}

const fout = t => Object.assign(new Error(t), { code: 400 });
const tekst = (v, max = 40) => (typeof v === 'string' ? v.slice(0, max) : '');
const getal = v => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

// Een paneel nakijken (bv. een voorstel van een module)
function controleer(p) {
  if (!p || !Array.isArray(p.onderdelen)) throw fout('Een paneel heeft een lijst "onderdelen"');
  if (p.onderdelen.length > 80) throw fout('Te veel onderdelen (max 80)');
  const ids = new Set();
  const onderdelen = p.onderdelen.map((o, i) => {
    if (!o || !SOORTEN[o.soort]) throw fout(`Onderdeel ${i + 1}: onbekende soort "${o && o.soort}"`);
    const w = Math.round(Number(o.w)), h = Math.round(Number(o.h)), x = Math.round(Number(o.x)), y = Math.round(Number(o.y));
    if (![w, h, x, y].every(Number.isFinite) || w < 1 || h < 1 || h > 12 || x < 0 || y < 0 || y > 500 || x + w > KOLOMMEN) {
      throw fout(`Onderdeel ${i + 1}: plaats of maat klopt niet`);
    }
    let id = tekst(o.id, 20).replace(/[^a-z0-9_-]/gi, '') || nieuwId();
    while (ids.has(id)) id = nieuwId();
    ids.add(id);
    const schoon = { id, soort: o.soort, x, y, w, h, titel: tekst(o.titel), functie: o.functie ? tekst(o.functie, 40) : null };
    if (o.waarde !== undefined && ['string', 'number', 'boolean'].includes(typeof o.waarde)) schoon.waarde = typeof o.waarde === 'string' ? o.waarde.slice(0, 60) : o.waarde;
    for (const k of ['min', 'max', 'stap']) if (getal(o[k]) !== undefined) schoon[k] = o[k];
    if (o.eenheid) schoon.eenheid = tekst(o.eenheid, 8);
    if (KLEUREN.includes(o.kleur)) schoon.kleur = o.kleur;
    if (o.icoon) schoon.icoon = tekst(o.icoon, 4);
    return schoon;
  });
  return { versie: 1, kolommen: KOLOMMEN, onderdelen };
}

module.exports = { genereer, controleer, SOORTEN, KLEUREN, KOLOMMEN };
