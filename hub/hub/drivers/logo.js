// Siemens LOGO! 8 via Modbus TCP.
// Een LOGO kan niet zelf vertellen wat hij kan. Daarom staan zijn functies in de Hub:
// elke functie heeft een naam, een soort en een adres zoals I1, Q2 of M3.
'use strict';
const { ModbusClient } = require('../modbus');

const fout = tekst => Object.assign(new Error(tekst), { code: 400 });

// Modbus adressen, geteld vanaf 0. In de Siemens tabel: Q1 = 8193, M1 = 8257, I1 = 1.
// Klopt het bij jouw LOGO niet, pas ze dan aan bij de instellingen van de module.
const STANDAARD = { qStart: 8192, mStart: 8256, iStart: 0 };

const SJABLONEN = {
  quizmaster: {
    naam: 'Quizmaster',
    functies: [
      { id: 'q1', naam: 'Lamp 1', soort: 'lamp', adres: 'Q1' },
      { id: 'q2', naam: 'Lamp 2', soort: 'lamp', adres: 'Q2' },
      { id: 'q3', naam: 'Lamp 3', soort: 'lamp', adres: 'Q3' },
      { id: 'q4', naam: 'Lamp 4', soort: 'lamp', adres: 'Q4' },
      { id: 'm1', naam: 'Kandidaat 1', soort: 'knop', adres: 'M1' },
      { id: 'm2', naam: 'Kandidaat 2', soort: 'knop', adres: 'M2' },
      { id: 'm3', naam: 'Kandidaat 3', soort: 'knop', adres: 'M3' },
      { id: 'm4', naam: 'Kandidaat 4', soort: 'knop', adres: 'M4' },
      { id: 'm5', naam: 'Quizmaster: alles uit', soort: 'knop', adres: 'M5', kleur: 'rood' },
    ],
  },
  leeg: { naam: 'LOGO', functies: [] },
};

const verbindingen = new Map();
function client(m) {
  const sleutel = `${m.adres.host}:${m.adres.port || 502}`;
  let c = verbindingen.get(sleutel);
  if (!c) { c = new ModbusClient(m.adres.host, m.adres.port || 502); verbindingen.set(sleutel, c); }
  return c;
}
function vergeet(m) {
  const sleutel = `${m.adres.host}:${m.adres.port || 502}`;
  const c = verbindingen.get(sleutel);
  if (c) { c.sluit(); verbindingen.delete(sleutel); }
}

// "M3" -> { letter: 'M', nummer: 3 }
function leesAdres(tekst) {
  const r = /^\s*([IQM])\s*(\d{1,3})\s*$/i.exec(String(tekst || ''));
  if (!r) return null;
  const nummer = Number(r[2]);
  if (nummer < 1) return null;
  return { letter: r[1].toUpperCase(), nummer };
}

function modbusAdres(m, a) {
  const s = { ...STANDAARD, ...(m.instellingen || {}) };
  const uit = a.letter === 'Q' ? { tabel: 'coil', adres: s.qStart + a.nummer - 1 }
    : a.letter === 'M' ? { tabel: 'coil', adres: s.mStart + a.nummer - 1 }
      : { tabel: 'ingang', adres: s.iStart + a.nummer - 1 };
  if (uit.adres > 65535) throw fout(`${a.letter}${a.nummer} komt boven Modbus adres 65535 uit: verlaag de start bij de instellingen`);
  return uit;
}

// Elke functie moet op een geldig Modbus adres uitkomen (nooit boven 65535)
function controleerAdressen(m) {
  for (const f of m.functies || []) { const a = leesAdres(f.adres); if (a) modbusAdres(m, a); }
}

function controleerFuncties(lijst) {
  if (!Array.isArray(lijst)) throw fout('Functies moeten een lijst zijn');
  const ids = new Set();
  return lijst.map((f, i) => {
    const a = leesAdres(f.adres);
    if (!a) throw fout(`Regel ${i + 1}: adres "${f.adres}" klopt niet (gebruik bv. I1, Q2 of M3)`);
    const soort = ['lamp', 'knop', 'schakelaar'].includes(f.soort) ? f.soort : 'lamp';
    if (soort !== 'lamp' && a.letter !== 'M') throw fout(`Regel ${i + 1}: een ${soort} moet op een M adres (bv. M1)`);
    let id = String(f.id || (a.letter + a.nummer)).toLowerCase().replace(/[^a-z0-9_-]/g, '');
    while (ids.has(id)) id += '_';
    ids.add(id);
    const uit = { id, naam: String(f.naam || a.letter + a.nummer).slice(0, 40), soort, adres: a.letter + a.nummer };
    if (f.kleur === 'rood') uit.kleur = 'rood';
    return uit;
  });
}

function functies(m) {
  return (m.functies || []).map(f => ({
    id: f.id,
    naam: f.naam,
    type: f.soort,             // lamp, knop of schakelaar: zelfde types als het hub protocol
    adres: f.adres,
    kleur: f.kleur,
  }));
}

// Leest alle functies in zo weinig mogelijk Modbus vragen.
async function kijk(m) {
  const c = client(m);
  const waarden = {};
  const groepen = { coil: [], ingang: [] };
  for (const f of m.functies || []) {
    const a = leesAdres(f.adres);
    if (!a) continue;
    const mb = modbusAdres(m, a);
    groepen[mb.tabel].push({ f, adres: mb.adres });
  }
  for (const [tabel, lijst] of Object.entries(groepen)) {
    lijst.sort((x, y) => x.adres - y.adres);
    let i = 0;
    while (i < lijst.length) {
      // aaneengesloten stukken van maximaal 64 adressen samen lezen
      let j = i;
      while (j + 1 < lijst.length && lijst[j + 1].adres - lijst[i].adres < 64) j++;
      const start = lijst[i].adres, aantal = lijst[j].adres - start + 1;
      const bits = tabel === 'coil' ? await c.leesCoils(start, aantal) : await c.leesIngangen(start, aantal);
      for (let k = i; k <= j; k++) waarden[lijst[k].f.id] = bits[lijst[k].adres - start];
      i = j + 1;
    }
  }
  if (!(m.functies || []).length) await c.leesCoils(modbusAdres(m, { letter: 'Q', nummer: 1 }).adres, 1);
  return waarden;
}

const wacht = ms => new Promise(r => setTimeout(r, ms));

async function doe(m, functie, waarde) {
  const f = (m.functies || []).find(x => x.id === functie);
  if (!f) throw fout('Onbekende functie');
  const a = leesAdres(f.adres);
  if (!a || a.letter !== 'M') throw fout('Deze functie kun je alleen bekijken');
  const mb = modbusAdres(m, a);
  const c = client(m);
  if (f.soort === 'knop') {
    // Net als een drukknop: even aan, dan weer uit. Loslaten gebeurt altijd, ook als er iets misgaat.
    try {
      await c.schrijfCoil(mb.adres, true);
      await wacht(300);
    } finally {
      try { await client(m).schrijfCoil(mb.adres, false); } catch {
        vergeet(m);
        await wacht(300);
        await client(m).schrijfCoil(mb.adres, false);   // nog één keer, met een nieuwe verbinding
      }
    }
  } else if (f.soort === 'schakelaar') {
    const aan = waarde === true || waarde === 1 || waarde === '1' || waarde === 'true';
    await c.schrijfCoil(mb.adres, aan);
  } else {
    throw fout('Deze functie kun je alleen bekijken');
  }
  return { ok: true };
}

module.exports = { STANDAARD, SJABLONEN, kijk, doe, functies, controleerFuncties, controleerAdressen, leesAdres, vergeet };
