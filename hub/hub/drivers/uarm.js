// uArm Swift / Swift Pro (UFACTORY): een robotarm die alleen via de USB kabel werkt.
// De arm hangt aan de computer van de Hub; de Hub praat met hem in G-code (115200 baud):
//   "#<n> <opdracht>\n"  ->  "$<n> ok ..."  of  "$<n> E<code>"
// Gebruikt: G0 (bewegen), P2220 (waar ben je), M2231 (zuignap), M2232 (grijper), M2233 (laser),
//           M2400 (gereedschap: 0 zuignap/grijper, 1 laser, 2 3D printer, 3 pen), G2202 N3 (pols, 4e as),
//           M17 / M2019 (motoren vast / los), P2201/P2203/P2205 (naam, versie, id), M2210 (piep).
// Zo staat het in de Swift Pro Developer Guide; reageert jouw arm anders, dan zie je de fout van de arm.
'use strict';
const { EventEmitter } = require('node:events');

let SerialPort = null;
try { ({ SerialPort } = require('serialport')); } catch { SerialPort = null; }

// Veilige grenzen (mm) en snelheid; per module aan te passen
const GRENZEN = { x: [100, 320], y: [-250, 250], z: [-60, 160], snelheid: [500, 10000] };
const BEGIN = { x: 200, y: 0, z: 150 };

const wacht = ms => new Promise(r => setTimeout(r, ms));
const knip = (w, [min, max]) => Math.min(max, Math.max(min, w));

// ---------- Een nep arm (HUB_USB=nep), voor tests en een demo zonder echte arm ----------
class NepArm extends EventEmitter {
  constructor() {
    super();
    this.p = { ...BEGIN };
    this.pomp = false; this.grijper = false; this.motoren = true; this.laser = false; this.modus = 0; this.pols = 90;
    this.opdrachten = [];
    setTimeout(() => this.emit('data', Buffer.from('@1 \r\nready\r\n')), 50);
  }
  write(tekst) {
    for (const regel of tekst.split('\n').filter(Boolean)) {
      this.opdrachten.push(regel);
      const m = /^#(\d+)\s+(.*)$/.exec(regel.trim());
      if (!m) continue;
      const [n, cmd] = [m[1], m[2]];
      let ant = 'ok';
      if (/^G0\b/.test(cmd)) {
        for (const as of ['X', 'Y', 'Z']) { const r = new RegExp(as + '(-?[\\d.]+)').exec(cmd); if (r) this.p[as.toLowerCase()] = Number(r[1]); }
      } else if (cmd === 'P2220') ant = `ok X${this.p.x.toFixed(2)} Y${this.p.y.toFixed(2)} Z${this.p.z.toFixed(2)}`;
      else if (cmd === 'P2201') ant = 'ok V uArm Swift Pro';
      else if (cmd === 'P2203') ant = 'ok V4.9.0';
      else if (cmd === 'P2205') ant = 'ok V NEPARM0001';
      else if (/^M2231 V(\d)/.test(cmd)) this.pomp = cmd.endsWith('1');
      else if (/^M2232 V(\d)/.test(cmd)) this.grijper = cmd.endsWith('1');
      else if (/^M2233 V(\d)/.test(cmd)) this.laser = cmd.endsWith('1');
      else if (/^M2400 S(\d)/.test(cmd)) this.modus = Number(cmd.slice(-1));
      else if (/^G2202 N3 V(-?[\d.]+)/.test(cmd)) this.pols = Number(/V(-?[\d.]+)/.exec(cmd)[1]);
      else if (cmd === 'M17') this.motoren = true;
      else if (cmd === 'M2019') this.motoren = false;
      setTimeout(() => this.emit('data', Buffer.from(`$${n} ${ant}\n`)), 5);
    }
  }
  close(cb) { if (cb) cb(); }
}
const nepArmen = new Map();   // pad -> NepArm

// ---------- De verbinding met één arm ----------
class Arm {
  constructor(pad) {
    this.pad = pad;
    this.lijn = null;
    this.buf = '';
    this.nummer = 0;
    this.wachtend = new Map();
    this.rij = Promise.resolve();
  }

  async open() {
    if (this.lijn) return;
    if (process.env.HUB_USB === 'nep') {
      if (this.pad !== (process.env.HUB_NEP_ARM || 'COM9')) throw new Error('Geen arm op deze poort');
      if (!nepArmen.has(this.pad)) nepArmen.set(this.pad, new NepArm());
      this.lijn = nepArmen.get(this.pad);
    } else {
      if (!SerialPort) throw new Error('Het onderdeel voor USB ontbreekt. Draai "npm install" opnieuw.');
      const p = new SerialPort({ path: this.pad, baudRate: 115200, autoOpen: false });
      await new Promise((res, rej) => p.open(e => (e ? rej(new Error('De arm openen lukt niet: ' + e.message)) : res())));
      p.on('close', () => this._weg(new Error('De kabel is losgekoppeld')));
      p.on('error', e => this._weg(e));
      this.lijn = p;
      require('../usb').bezet(this.pad, true);   // anderen zien: deze poort is in gebruik door de arm
      await wacht(2500);   // de arm start opnieuw als de poort opengaat
    }
    this._opData = d => this._data(d);
    this.lijn.on('data', this._opData);
  }

  _weg(fout) {
    if (this.lijn && this._opData) this.lijn.removeListener('data', this._opData);
    if (this.lijn && process.env.HUB_USB !== 'nep') require('../usb').bezet(this.pad, false);
    this.lijn = null;
    this.modus = undefined;   // na opnieuw openen start de arm opnieuw: modus opnieuw sturen
    for (const w of this.wachtend.values()) { clearTimeout(w.klok); w.rej(fout); }
    this.wachtend.clear();
  }

  _data(d) {
    this.buf += d.toString('latin1');
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const regel = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      const m = /^\$(\d+)\s+(.*)$/.exec(regel);
      if (!m) continue;
      const w = this.wachtend.get(Number(m[1]));
      if (!w) continue;
      this.wachtend.delete(Number(m[1]));
      clearTimeout(w.klok);
      if (/^E\d+/.test(m[2])) w.rej(new Error('De arm zegt: fout ' + m[2] + (m[2].startsWith('E22') ? ' (die plek kan hij niet bereiken)' : '')));
      else w.res(m[2].replace(/^ok\s*/, ''));
    }
    if (this.buf.length > 4096) this.buf = this.buf.slice(-1024);
  }

  // Eén opdracht, en wachten op het antwoord
  vraag(cmd, ms = 8000) {
    const stap = this.rij.then(async () => {
      await this.open();
      return new Promise((res, rej) => {
        this.nummer = this.nummer >= 9999 ? 1 : this.nummer + 1;
        const n = this.nummer;
        const klok = setTimeout(() => { this.wachtend.delete(n); rej(Object.assign(new Error('De arm antwoordt niet'), { code: 'TRAAG' })); }, ms);
        this.wachtend.set(n, { res, rej, klok });
        this.lijn.write(`#${n} ${cmd}\n`);
      });
    });
    this.rij = stap.catch(() => {});
    return stap;
  }

  // Meteen sturen, zonder achter in de rij te wachten (voor STOP: laser uit)
  nood(cmd) {
    if (!this.lijn) return;
    this.nummer = this.nummer >= 9999 ? 1 : this.nummer + 1;
    this.lijn.write(`#${this.nummer} ${cmd}\n`);
  }

  sluit() {
    const l = this.lijn;
    this._weg(new Error('gesloten'));
    if (l && l.close && process.env.HUB_USB !== 'nep') l.close(() => {});
  }
}

const armen = new Map();   // pad -> Arm
function arm(pad) {
  if (!armen.has(pad)) armen.set(pad, new Arm(pad));
  return armen.get(pad);
}
function vergeet(pad) { const a = armen.get(pad); if (a) { a.sluit(); armen.delete(pad); } }

// Is dit een uArm? Geeft { naam, versie, uid } of null
async function probeer(pad) {
  const bestaand = armen.get(pad);
  const a = bestaand && bestaand.lijn ? bestaand : new Arm(pad);   // al open: die gebruiken, niet een tweede keer openen
  try {
    const naam = (await a.vraag('P2201', 2500)).replace(/^V\s*/, '').trim();
    if (!/uarm|swift/i.test(naam)) return null;
    const versie = (await a.vraag('P2203', 2000).catch(() => '')).replace(/^V\s*/, '').trim();
    const uid = (await a.vraag('P2205', 2000).catch(() => '')).replace(/^V\s*/, '').trim();
    return { naam, versie, uid };
  } catch { return null; } finally { if (a !== bestaand) a.sluit(); }
}

function leesPositie(tekst) {
  const p = {};
  for (const as of ['X', 'Y', 'Z']) {
    const r = new RegExp(as + '(-?[\\d.]+)').exec(tekst);
    if (r) p[as.toLowerCase()] = Math.round(Number(r[1]) * 10) / 10;
  }
  return p;
}

// ---------- Wat de Hub ermee doet (zelfde vorm als de andere drivers) ----------

// Gereedschap: welke modus de arm krijgt (dan rekent hij met de juiste punt) en wat erbij hoort
const GEREEDSCHAP = {
  zuignap: { naam: 'Zuignap (4e as)', modus: 0 },
  grijper: { naam: 'Grijper', modus: 0 },
  pen: { naam: 'Pen (universele houder)', modus: 3 },
  laser: { naam: 'Laser', modus: 1 },
  printer: { naam: '3D printer (printen via uArm Studio)', modus: 2 },
};

function staat(m) {
  if (!m.staat) m.staat = { pomp: false, grijper: false, motoren: true, laser: false, pols: 90 };
  return m.staat;
}
function grenzen(m) { return { ...GRENZEN, ...(m.grenzen || {}) }; }
const gereedschap = m => (GEREEDSCHAP[m.gereedschap] ? m.gereedschap : 'zuignap');

// De arm in de juiste modus voor het gereedschap (opnieuw na het insteken: de arm start dan opnieuw)
async function zorgVoorModus(m, a) {
  const modus = GEREEDSCHAP[gereedschap(m)].modus;
  if (a.modus !== modus) { await a.vraag(`M2400 S${modus}`); a.modus = modus; }
}

function functies(m) {
  const g = grenzen(m);
  const gs = gereedschap(m);
  const f = [
    { id: 'stop', naam: 'STOP', type: 'knop', kleur: 'rood' },
    { id: 'gereedschap', naam: 'Gereedschap', type: 'keuze',
      opties: Object.entries(GEREEDSCHAP).map(([waarde, x]) => ({ waarde, naam: x.naam })) },
    { id: 'x', naam: 'Vooruit (X)', type: 'schuif', min: g.x[0], max: g.x[1], stap: 1, eenheid: 'mm' },
    { id: 'y', naam: 'Opzij (Y)', type: 'schuif', min: g.y[0], max: g.y[1], stap: 1, eenheid: 'mm' },
    { id: 'z', naam: 'Hoogte (Z)', type: 'schuif', min: g.z[0], max: g.z[1], stap: 1, eenheid: 'mm' },
  ];
  if (gs === 'zuignap' || gs === 'grijper') f.push({ id: 'pols', naam: 'Pols draaien', type: 'schuif', min: 0, max: 180, stap: 1, eenheid: '°' });
  if (gs === 'zuignap') f.push({ id: 'pomp', naam: 'Zuignap', type: 'schakelaar' });
  if (gs === 'grijper') f.push({ id: 'grijper', naam: 'Grijper dicht', type: 'schakelaar' });
  if (gs === 'laser') {
    f.push({ id: 'laser', naam: 'Laser', type: 'schakelaar', kleur: 'rood',
      bevestig: 'Laser aanzetten? Zet eerst de laserbril op, en richt hem nooit op ogen, huid of iets dat kan branden.' });
  }
  f.push(
    { id: 'motoren', naam: 'Motoren vast', type: 'schakelaar' },
    { id: 'begin', naam: 'Naar beginstand', type: 'knop' },
    { id: 'positie', naam: 'Positie (mm)', type: 'tekst' });
  return f;
}

async function kijk(m) {
  const a = arm(m.adres.pad);
  await zorgVoorModus(m, a);
  const p = leesPositie(await a.vraag('P2220', 3000));
  const s = staat(m);
  m.positie = p;
  const lopend = programmas.get(m.id);
  return { positie: `X ${p.x}  Y ${p.y}  Z ${p.z}`, x: p.x, y: p.y, z: p.z,
    pomp: s.pomp, grijper: s.grijper, motoren: s.motoren, laser: s.laser, pols: s.pols, gereedschap: gereedschap(m),
    programma: lopend ? `${lopend.naam}: stap ${lopend.stap}/${lopend.totaal}, ronde ${lopend.ronde}/${lopend.rondes}` : 'geen' };
}

async function ga(m, doel) {
  const g = grenzen(m);
  const x = knip(Number(doel.x), g.x), y = knip(Number(doel.y), g.y), z = knip(Number(doel.z), g.z);
  if ([x, y, z].some(Number.isNaN)) throw Object.assign(new Error('Geef X, Y en Z als getal'), { code: 400 });
  const f = knip(Number(doel.snelheid) || 3000, g.snelheid);
  const a = arm(m.adres.pad);
  await zorgVoorModus(m, a);
  if (!staat(m).motoren) { await a.vraag('M17'); staat(m).motoren = true; }
  await a.vraag(`G0 X${x} Y${y} Z${z} F${f}`, 20000);
  m.doel = { x, y, z };   // waar hij naartoe gaat; P2220 kan nog een tussenstand geven
  return { x, y, z };
}

const fout = (tekst, code = 400) => Object.assign(new Error(tekst), { code });

async function doe(m, functie, waarde) {
  const a = arm(m.adres.pad);
  const aan = waarde === true || waarde === 1 || waarde === '1' || waarde === 'true';
  const s = staat(m);
  if (functie === 'stop') return stop(m);
  if (functie === 'programma') { start(m, String(waarde || '')); return { ok: true }; }
  if (functie !== 'gereedschap') await zorgVoorModus(m, a);
  if (functie === 'gereedschap') {
    if (!GEREEDSCHAP[waarde]) throw fout('Onbekend gereedschap');
    if (s.laser) await doe(m, 'laser', 0);
    m.gereedschap = waarde;
    await zorgVoorModus(m, a);
    return { ok: true, bewaar: true };
  }
  if (functie === 'pomp') { await a.vraag(`M2231 V${aan ? 1 : 0}`); s.pomp = aan; return { ok: true }; }
  if (functie === 'grijper') { await a.vraag(`M2232 V${aan ? 1 : 0}`); s.grijper = aan; return { ok: true }; }
  if (functie === 'laser') {
    if (aan && gereedschap(m) !== 'laser') throw fout('Kies eerst het gereedschap "Laser"');
    await a.vraag(`M2233 V${aan ? 1 : 0}`);
    s.laser = aan;
    return { ok: true };
  }
  if (functie === 'pols') {
    const hoek = knip(Number(waarde), [0, 180]);
    if (Number.isNaN(hoek)) throw fout('Geef de hoek als getal (0 tot 180)');
    await a.vraag(`G2202 N3 V${hoek}`);
    s.pols = hoek;
    return { ok: true };
  }
  if (functie === 'motoren') {
    await a.vraag(aan ? 'M17' : 'M2019');
    s.motoren = aan;
    if (!aan) delete m.doel;   // je beweegt hem nu met de hand: het oude doel klopt niet meer
    return { ok: true };
  }
  if (functie === 'begin') return ga(m, { ...BEGIN, snelheid: 3000 });
  if (functie === 'x' || functie === 'y' || functie === 'z') {
    const nu = m.doel || m.positie || (await kijk(m), m.positie);
    return ga(m, { ...nu, [functie]: Number(waarde) });
  }
  if (functie === 'ga') return ga(m, waarde || {});
  if (functie === 'piep') { await a.vraag('M2210 F1000 T200'); return { ok: true }; }
  if (functie === 'stand') {
    const st = (m.standen || []).find(x => x.naam === waarde);
    if (!st) throw fout('Stand niet gevonden', 404);
    await ga(m, st);
    if (typeof st.pomp === 'boolean' && gereedschap(m) === 'zuignap') await doe(m, 'pomp', st.pomp);
    if (typeof st.grijper === 'boolean' && gereedschap(m) === 'grijper') await doe(m, 'grijper', st.grijper);
    return { ok: true };
  }
  throw fout('Onbekende functie');
}

// ---------- Programma's: een rij stappen, eventueel herhaald ----------
//   { naam, herhaal: 1..100, stappen: [ {soort, ...} ] }
// Soorten: stand {naam}, ga {x,y,z,snelheid}, zuignap {aan}, grijper {aan}, laser {aan}, pols {hoek},
//          wacht {sec}, piep, begin

const STAP_SOORTEN = ['stand', 'ga', 'zuignap', 'grijper', 'laser', 'pols', 'wacht', 'piep', 'begin'];
const programmas = new Map();   // module id -> wat er nu loopt

function controleerProgrammas(lijst) {
  if (!Array.isArray(lijst) || lijst.length > 50) throw fout('Programma\'s moeten een lijst zijn (max 50)');
  const namen = new Set();
  return lijst.map((p, i) => {
    const naam = String((p && p.naam) || '').trim().slice(0, 40);
    if (!naam) throw fout(`Programma ${i + 1} heeft geen naam`);
    if (namen.has(naam)) throw fout(`De naam "${naam}" staat er twee keer in`);
    namen.add(naam);
    const herhaal = Math.round(Number(p.herhaal) || 1);
    if (herhaal < 1 || herhaal > 100) throw fout(`${naam}: herhalen kan 1 tot 100 keer`);
    if (!Array.isArray(p.stappen) || !p.stappen.length || p.stappen.length > 200) throw fout(`${naam}: 1 tot 200 stappen`);
    const stappen = p.stappen.map((st, j) => {
      const waar = `${naam}, stap ${j + 1}`;
      if (!st || !STAP_SOORTEN.includes(st.soort)) throw fout(`${waar}: onbekende stap`);
      const uit = { soort: st.soort };
      if (st.soort === 'stand') { uit.naam = String(st.naam || '').slice(0, 30); if (!uit.naam) throw fout(`${waar}: kies een stand`); }
      if (st.soort === 'ga') {
        for (const k of ['x', 'y', 'z']) { uit[k] = Number(st[k]); if (!Number.isFinite(uit[k])) throw fout(`${waar}: ${k.toUpperCase()} moet een getal zijn`); }
        if (st.snelheid !== undefined && st.snelheid !== '') uit.snelheid = Number(st.snelheid) || 3000;
      }
      if (['zuignap', 'grijper', 'laser'].includes(st.soort)) uit.aan = st.aan === true || st.aan === 1 || st.aan === '1' || st.aan === 'true';
      if (st.soort === 'pols') { uit.hoek = Number(st.hoek); if (!(uit.hoek >= 0 && uit.hoek <= 180)) throw fout(`${waar}: hoek 0 tot 180`); }
      if (st.soort === 'wacht') { uit.sec = Number(st.sec); if (!(uit.sec >= 0 && uit.sec <= 600)) throw fout(`${waar}: wachten 0 tot 600 s`); }
      return uit;
    });
    return { naam, herhaal, stappen };
  });
}

async function doeStap(m, st, lopend) {
  if (st.soort === 'stand') return doe(m, 'stand', st.naam);
  if (st.soort === 'ga') return ga(m, st);
  if (st.soort === 'zuignap') return doe(m, 'pomp', st.aan);
  if (st.soort === 'grijper') return doe(m, 'grijper', st.aan);
  if (st.soort === 'laser') return doe(m, 'laser', st.aan);
  if (st.soort === 'pols') return doe(m, 'pols', st.hoek);
  if (st.soort === 'piep') return doe(m, 'piep');
  if (st.soort === 'begin') return doe(m, 'begin');
  if (st.soort === 'wacht') {
    const tot = Date.now() + st.sec * 1000;
    while (Date.now() < tot && !lopend.stoppen) await wacht(Math.min(100, tot - Date.now()));
  }
}

// Start een programma op de achtergrond. Er loopt er maar één tegelijk per arm.
function start(m, naam, bijStap) {
  const p = (m.programmas || []).find(x => x.naam === naam);
  if (!p) throw fout('Programma niet gevonden', 404);
  if (programmas.has(m.id)) throw fout('Er loopt al een programma: druk eerst op STOP', 409);
  if (p.stappen.some(st => st.soort === 'laser' && st.aan) && gereedschap(m) !== 'laser') {
    throw fout('Dit programma gebruikt de laser: kies eerst het gereedschap "Laser"');
  }
  const lopend = { naam, stap: 0, totaal: p.stappen.length, ronde: 1, rondes: p.herhaal, stoppen: false };
  programmas.set(m.id, lopend);
  lopend.klaar = (async () => {
    try {
      for (let r = 1; r <= p.herhaal && !lopend.stoppen; r++) {
        lopend.ronde = r;
        for (let i = 0; i < p.stappen.length && !lopend.stoppen; i++) {
          lopend.stap = i + 1;
          if (bijStap) bijStap(lopend, p.stappen[i]);
          await doeStap(m, p.stappen[i], lopend);
        }
      }
      return { gestopt: lopend.stoppen, rondes: lopend.ronde };
    } finally {
      // de laser gaat altijd uit als een programma stopt (klaar, STOP of een fout)
      if (staat(m).laser) { try { await doe(m, 'laser', 0); } catch { arm(m.adres.pad).nood('M2233 V0'); } }
      programmas.delete(m.id);
    }
  })();
  lopend.klaar.catch(() => {});
  return lopend;
}

// STOP: het programma stopt na de stap waar het mee bezig is; de laser gaat meteen uit.
// (Een beweging die al loopt, maakt de arm af: de uArm kan een beweging niet halverwege afbreken.)
async function stop(m) {
  const lopend = programmas.get(m.id);
  if (lopend) lopend.stoppen = true;
  const a = arm(m.adres.pad);
  a.nood('M2233 V0');
  staat(m).laser = false;
  return { ok: true, gestopt: !!lopend };
}

// Extra acties voor eigen knoppen in het paneel (met een waarde)
function acties(m) {
  return [
    { id: 'stand', naam: 'Naar een opgeslagen stand', waarden: (m.standen || []).map(x => x.naam) },
    { id: 'programma', naam: 'Een programma starten', waarden: (m.programmas || []).map(x => x.naam) },
    { id: 'stop', naam: 'STOP' },
    { id: 'piep', naam: 'Piepen' },
    { id: 'begin', naam: 'Naar beginstand' },
  ];
}

module.exports = { probeer, kijk, doe, ga, functies, acties, vergeet, start, stop, controleerProgrammas,
  GRENZEN, BEGIN, GEREEDSCHAP, STAP_SOORTEN, _test: { nepArmen, leesPositie, programmas } };
