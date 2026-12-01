// De Hub: vindt modules op het netwerk, houdt bij of ze er zijn, en laat je ze bedienen.
// Starten: node hub/server.js   (poort 8810; HUB_PORT verandert dat, HUB_DATA de map voor gegevens)
'use strict';
require('./compat');   // ook voor oudere Node versies
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { Register } = require('./register');
const httpModule = require('./drivers/http-module');
const logo = require('./drivers/logo');
const zoeken = require('./zoeken');
const wifi = require('./wifi');
const usb = require('./usb');

const POORT = Number(process.env.HUB_PORT || 8810);
const DATA = path.resolve(process.env.HUB_DATA || path.join(__dirname, '..', 'data'));
const PUBLIEK = path.join(__dirname, '..', 'public');
const CONTROLE_MS = Number(process.env.HUB_CONTROLE_MS || 10000);

const register = new Register(DATA);
// Een fout die niemand opvangt mag de Hub niet laten stoppen
process.on('unhandledRejection', e => console.error('Fout (de Hub draait door):', e && e.message ? e.message : e));
const wacht = ms => new Promise(r => setTimeout(r, ms));
const uarm = require('./drivers/uarm');
const paneel = require('./paneel');
const driver = m => (m.soort === 'logo' ? logo : m.soort === 'uarm' ? uarm : httpModule);

// Een kabelmodule kan na het opnieuw insteken een andere poort krijgen (COM7 -> COM9): zoek hem terug
async function zoekKabel(m) {
  const poorten = await usb.lijst();
  if (poorten.some(p => p.pad === m.adres.pad)) return;
  const kandidaten = poorten.filter(p => (m.adres.serienummer && p.serienummer === m.adres.serienummer)
    || (!m.adres.serienummer && p.vid === m.adres.vid && p.pid === m.adres.pid));
  const zelfde = kandidaten.length === 1 ? kandidaten[0] : null;   // twee dezelfde borden zonder serienummer: niet gokken
  if (!zelfde) throw new Error('De kabel is niet aangesloten op deze computer');
  uarm.vergeet(m.adres.pad);
  m.adres = { ...m.adres, pad: zelfde.pad };
  register.bewaar();
}

// ================= Bijhouden of modules er zijn =================

// Een module wordt nooit twee keer tegelijk gecontroleerd
const lopend = new Map();
function controleer(m) {
  if (lopend.has(m.id)) return lopend.get(m.id);
  const p = controleerNu(m).finally(() => lopend.delete(m.id));
  lopend.set(m.id, p);
  return p;
}

const zoekPauze = new Map();   // id -> tijd van de laatste zoekpoging

async function controleerNu(m) {
  try {
    if (m.soort === 'uarm') await zoekKabel(m);
    const waarden = await driver(m).kijk(m);
    const wasWeg = !m.online;
    m.online = true;
    m.fout = null;
    m.waarden = waarden;
    m.laatstGezien = new Date().toISOString();
    if (m.info && m.info.naam && !m.naam) m.naam = m.info.naam;
    if (wasWeg) register.bewaar();
  } catch (e) {
    const wasEr = m.online;
    m.online = false;
    m.fout = e.message;
    if (m.soort === 'logo') logo.vergeet(m);
    if (m.soort === 'uarm' && e.code !== 'TRAAG') uarm.vergeet(m.adres.pad);
    // Misschien heeft hij een ander adres gekregen: zoek hem op zijn id
    // (hooguit eens per 30 s, want zoeken duurt even)
    if (m.soort === 'http' && Date.now() - (zoekPauze.get(m.id) || 0) > 30000) {
      zoekPauze.set(m.id, Date.now());
      const nieuw = await zoeken.zoekId(m.id).catch(() => null);
      if (nieuw && (nieuw.host !== m.adres.host || nieuw.port !== m.adres.port)) {
        m.adres = { host: nieuw.host, port: nieuw.port };
        register.bewaar();
        return controleerNu(m);
      }
    }
    if (wasEr) register.bewaar();
  }
}

let bezig = false;
async function controleerAlles() {
  if (bezig) return;
  bezig = true;
  try { await Promise.all(register.alle().map(controleer)); } finally { bezig = false; }
}

// ================= Wat de pagina te zien krijgt =================

function weergave(m, metFuncties = false) {
  const info = m.info || {};
  const v = {
    id: m.id,
    naam: m.naam || info.naam || m.id,
    soort: m.soort === 'logo' || m.soort === 'uarm' ? m.soort : (info.soort || 'module'),
    adres: m.adres,
    online: !!m.online,
    fout: m.online ? null : (m.fout || null),
    laatstGezien: m.laatstGezien || null,
    netwerk: m.soort === 'logo' ? 'netwerkkabel' : m.soort === 'uarm' ? 'usb' : (info.netwerk || null),
    versie: info.versie || null,
    toegevoegd: m.toegevoegd,
    kan: { arm: m.soort === 'uarm', functiesBewerken: m.soort === 'logo' },
    chip: info.chip || null,
    usb: m.usb || null,
  };
  if (metFuncties) {
    v.functies = driver(m).functies(m);
    v.waarden = m.waarden || {};
    if (m.soort === 'logo') {
      v.instellingen = { ...logo.STANDAARD, ...(m.instellingen || {}) };
      v.logoFuncties = m.functies || [];
    }
  }
  return v;
}

// ================= Hulpjes =================

function stuur(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function lees(req, max = 64 * 1024) {
  return new Promise((res, rej) => {
    const stukken = [];
    let lengte = 0;
    req.on('data', d => {
      lengte += d.length;
      if (lengte > max) {
        req.removeAllListeners('data');
        req.resume();   // de rest weggooien, zodat het antwoord nog aankomt
        rej(Object.assign(new Error('Bestand te groot'), { code: 413 }));
        return;
      }
      stukken.push(d);
    });
    req.on('end', () => res(Buffer.concat(stukken)));
    req.on('error', rej);
  });
}

async function leesJson(req) {
  const b = await lees(req);
  if (!b.length) return {};
  try { return JSON.parse(b.toString('utf8')); } catch { throw Object.assign(new Error('Ongeldige gegevens'), { code: 400 }); }
}


function ontsleutel(tekst) {
  try { return decodeURIComponent(tekst); } catch { throw Object.assign(new Error('Ongeldig adres'), { code: 400 }); }
}

function geldigHost(h) { return typeof h === 'string' && /^[a-zA-Z0-9.-]{1,253}$/.test(h); }

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json' };

function statisch(req, res, pad) {
  let p = pad === '/' ? '/index.html' : pad;
  const vol = path.join(PUBLIEK, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
  if (!vol.startsWith(PUBLIEK)) { res.writeHead(403); return res.end(); }
  fs.readFile(vol, (fout, inhoud) => {
    if (fout) {
      // onbekende pagina: toon de app
      return fs.readFile(path.join(PUBLIEK, 'index.html'), (f2, i2) => {
        if (f2) { res.writeHead(404); return res.end('Niet gevonden'); }
        res.writeHead(200, { 'Content-Type': TYPES['.html'] });
        res.end(i2);
      });
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(vol)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(inhoud);
  });
}

// ================= Modules met een kabel =================


async function bestaandePoort(pad) {
  const poorten = await usb.lijst();
  if (typeof pad !== 'string' || !poorten.some(p => p.pad === pad)) {
    throw Object.assign(new Error('Deze kabel is niet (meer) aangesloten'), { code: 404 });
  }
  return pad;
}

// Een module die op de wifi zit en via de kabel bekend is, toevoegen of bijwerken
async function voegToeVanafKabel(ip, pad, moduleNaam, port = 80) {
  if (!geldigHost(ip)) throw Object.assign(new Error('De module gaf een ongeldig adres'), { code: 502 });
  let info = null;
  for (let i = 0; i < 12 && !info; i++) {
    info = await httpModule.probeer(ip, port, 1500);
    if (!info) await wacht(1000);
  }
  if (!info) {
    throw Object.assign(new Error(`De module zit op de wifi (${ip}), maar de Hub kan hem niet bereiken. ` +
      'Zit de computer van de Hub op hetzelfde netwerk?'), { code: 504 });
  }
  let m = register.zoek(info.id);
  if (!m) {
    m = { id: info.id, soort: 'http', naam: (moduleNaam || '').trim().slice(0, 40) || info.naam || info.id,
      adres: { host: ip, port }, info, usb: pad };
    register.voegToe(m);
  } else {
    m.adres = { host: ip, port };
    m.usb = pad;
    register.bewaar();
  }
  await controleer(m);
  return m;
}

const armId = (arm, poort) => 'uarm-' + String(arm.uid || poort.serienummer || poort.pad || 'arm').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);

// ================= API =================

async function nieuweModule(body) {
  if (body.soort === 'logo') {
    if (!geldigHost(body.host)) throw Object.assign(new Error('Vul het IP adres van de LOGO in'), { code: 400 });
    const sjabloon = logo.SJABLONEN[body.sjabloon] || logo.SJABLONEN.leeg;
    const id = 'logo-' + body.host.replace(/[^a-zA-Z0-9]/g, '-');
    const m = {
      id,
      soort: 'logo',
      naam: String(body.naam || sjabloon.naam).slice(0, 40),
      adres: { host: body.host, port: Number(body.port) > 0 && Number(body.port) < 65536 ? Number(body.port) : 502 },
      instellingen: { ...logo.STANDAARD },
      functies: logo.controleerFuncties(sjabloon.functies),
    };
    register.voegToe(m);
    await controleer(m);
    return m;
  }
  const port = Number(body.port || 80);
  if (!geldigHost(body.host) || !(port > 0 && port < 65536)) throw Object.assign(new Error('Ongeldig adres'), { code: 400 });
  const info = await httpModule.probeer(body.host, port, 2500);
  if (!info) throw Object.assign(new Error('Op dit adres is geen module gevonden'), { code: 404 });
  const m = { id: info.id, soort: 'http', naam: info.naam || info.id, adres: { host: body.host, port }, info };
  register.voegToe(m);
  await controleer(m);
  return m;
}

async function api(req, res, delen) {
  const [, , wat, id, sub, naam] = delen;   // /api/<wat>/<id>/<sub>/<naam>
  const methode = req.method;

  if (wat === 'modules' && !id) {
    if (methode === 'GET') return stuur(res, 200, register.alle().map(m => weergave(m, true)));
    if (methode === 'POST') return stuur(res, 201, weergave(await nieuweModule(await leesJson(req)), true));
  }

  if (wat === 'zoek' && methode === 'GET') {
    const r = await zoeken.zoekAlles();
    const bekend = new Set(register.alle().map(m => m.id));
    const kandidaten = r.kandidaten.map(k => {
      if (k.soort === 'http') {
        return { soort: 'http', host: k.host, port: k.port, id: k.info.id, naam: k.info.naam, type: k.info.soort,
          functies: k.info.functies.map(f => f.naam), bekend: bekend.has(k.info.id) };
      }
      const lid = 'logo-' + k.host.replace(/[^a-zA-Z0-9]/g, '-');
      return { soort: 'logo', host: k.host, port: 502, id: lid, naam: k.zeker ? 'LOGO!' : 'Modbus apparaat',
        type: 'logo', zeker: k.zeker, bekend: bekend.has(lid) };
    });
    return stuur(res, 200, { kandidaten, wifi: r.wifi, netwerken: r.netwerken });
  }

  // De wifi van de computer waar de Hub op draait
  if (wat === 'wifi') {
    if (!id && methode === 'GET') {
      return stuur(res, 200, { kan: wifi.kan(), status: await wifi.status(), toestand: wifi.toestand(), netwerken: zoeken.eigenNetwerken() });
    }
    if (id === 'lijst' && methode === 'GET') return stuur(res, 200, await wifi.lijst());
    if (id === 'toestand' && methode === 'GET') {
      return stuur(res, 200, { ...wifi.toestand(), status: await wifi.status(), netwerken: zoeken.eigenNetwerken() });
    }
    if (id === 'verbind' && methode === 'POST') {
      const b = await leesJson(req);
      wifi.verbind(b.naam, b.wachtwoord || '');
      return stuur(res, 202, { ok: true });
    }
    if (id === 'hotspot' && methode === 'POST') {
      const b = await leesJson(req);
      wifi.hotspot(!!b.aan, b.naam, b.wachtwoord);
      return stuur(res, 202, { ok: true });
    }
    return stuur(res, 404, { fout: 'Onbekende vraag' });
  }

  if (wat === 'sjablonen' && methode === 'GET') {
    return stuur(res, 200, Object.entries(logo.SJABLONEN).map(([sleutel, s]) => ({ sleutel, naam: s.naam, aantal: s.functies.length })));
  }

  // Modules met een USB kabel aan deze computer
  if (wat === 'usb') {
    if (!id && methode === 'GET') return stuur(res, 200, { beschikbaar: usb.beschikbaar(), poorten: await usb.lijst() });
    const b = methode === 'POST' ? await leesJson(req) : {};
    if (id === 'bekijk' && methode === 'POST') {
      const pad = await bestaandePoort(b.pad);
      const inGebruik = register.alle().find(x => x.soort === 'uarm' && x.adres.pad === pad);
      if (inGebruik) {
        return stuur(res, 200, { kabel: 'uarm', info: { naam: (inGebruik.info && inGebruik.info.naam) || 'uArm', versie: inGebruik.info && inGebruik.info.versie },
          id: inGebruik.id, bekend: true });
      }
      const info = await usb.vraagHub(pad);
      if (info && httpModule.geldigeInfo(info)) return stuur(res, 200, { hub: true, info, bekend: !!register.zoek(info.id) });
      const arm = await uarm.probeer(pad);
      if (arm) {
        const poort = (await usb.lijst()).find(p => p.pad === pad) || {};
        return stuur(res, 200, { kabel: 'uarm', info: arm, id: armId(arm, poort), bekend: !!register.zoek(armId(arm, poort)) });
      }
      const poort = (await usb.lijst()).find(p => p.pad === pad) || {};
      const chip = await usb.herkenChip(pad, poort.vid);
      return stuur(res, 200, { hub: false, chip });
    }
    if (id === 'wifi' && methode === 'POST') {
      const pad = await bestaandePoort(b.pad);
      const r = await usb.stuurWifi(pad, String(b.naam || ''), String(b.wachtwoord || ''));
      return stuur(res, 200, weergave(await voegToeVanafKabel(r.ip, pad, b.moduleNaam, Number(r.poort) || 80), true));
    }
    if (id === 'kabel' && methode === 'POST') {
      const pad = await bestaandePoort(b.pad);
      const arm = await uarm.probeer(pad);
      if (!arm) throw Object.assign(new Error('De Hub herkent dit apparaat niet als robotarm'), { code: 404 });
      const poort = (await usb.lijst()).find(p => p.pad === pad) || {};
      const m = { id: armId(arm, poort), soort: 'uarm', naam: String(b.naam || arm.naam || 'Robotarm').slice(0, 40),
        adres: { pad, serienummer: poort.serienummer || '', vid: poort.vid || '', pid: poort.pid || '' },
        info: { naam: arm.naam, versie: arm.versie }, standen: [] };
      register.voegToe(m);
      await controleer(m);
      return stuur(res, 201, weergave(m, true));
    }
    if (id === 'toevoegen' && methode === 'POST') {
      const pad = await bestaandePoort(b.pad);
      const info = await usb.vraagHub(pad);
      if (!info) throw Object.assign(new Error('De module antwoordt niet'), { code: 404 });
      if (!info.ip) throw Object.assign(new Error('De module zit nog niet op de wifi'), { code: 409 });
      return stuur(res, 200, weergave(await voegToeVanafKabel(info.ip, pad, b.moduleNaam, Number(info.poort) || 80), true));
    }
    return stuur(res, 404, { fout: 'Onbekende vraag' });
  }


  if (wat !== 'modules' || !id) return stuur(res, 404, { fout: 'Onbekende vraag' });
  const m = register.zoek(ontsleutel(id));
  if (!m) return stuur(res, 404, { fout: 'Module niet gevonden' });

  if (!sub) {
    if (methode === 'GET') return stuur(res, 200, weergave(m, true));
    if (methode === 'DELETE') {
      if (m.soort === 'logo') logo.vergeet(m);
      if (m.soort === 'uarm') uarm.vergeet(m.adres.pad);
      register.verwijder(m.id);
      return stuur(res, 200, { ok: true });
    }
    if (methode === 'PATCH') {
      const b = await leesJson(req);
      if (typeof b.naam === 'string' && b.naam.trim()) m.naam = b.naam.trim().slice(0, 40);
      if (m.soort === 'logo') {
        if (b.host !== undefined && b.host !== m.adres.host) {
          if (!geldigHost(b.host)) throw Object.assign(new Error('Ongeldig IP adres'), { code: 400 });
          logo.vergeet(m);
          m.adres = { host: b.host, port: m.adres.port || 502 };
        }
        const instellingen = m.instellingen;
        if (b.instellingen) {
          const s = {};
          for (const k of ['qStart', 'mStart', 'iStart']) {
            const n = Number(b.instellingen[k]);
            if (!Number.isInteger(n) || n < 0 || n > 65535) throw Object.assign(new Error('Ongeldig Modbus adres'), { code: 400 });
            s[k] = n;
          }
          m.instellingen = s;
        }
        try {
          if (b.functies) m.functies = logo.controleerFuncties(b.functies);
          logo.controleerAdressen(m);   // geen adres boven 65535
        } catch (e) { m.instellingen = instellingen; throw e; }
      }
      register.bewaar();
      await controleer(m);
      return stuur(res, 200, weergave(m, true));
    }
  }


  // Het paneel van de module: bewaard (jouw ontwerp), of automatisch gemaakt
  if (sub === 'paneel') {
    const functies = driver(m).functies(m);
    const auto = () => {
      const voorstel = m.info && m.info.paneel;   // een module mag zelf een paneel voorstellen
      if (voorstel) { try { return paneel.controleer(voorstel); } catch { /* dan zelf maken */ } }
      return paneel.genereer(functies, { soort: m.soort });
    };
    if (!naam && methode === 'GET') {
      return stuur(res, 200, { paneel: m.paneel || auto(), eigen: !!m.paneel, functies,
        acties: driver(m).acties ? driver(m).acties(m) : [], soorten: paneel.SOORTEN, kleuren: paneel.KLEUREN });
    }
  }


  if (sub === 'waarden' && methode === 'GET') {
    await controleer(m);
    return stuur(res, 200, { online: !!m.online, fout: m.online ? null : m.fout, waarden: m.waarden || {} });
  }

  if (sub === 'doe' && methode === 'POST') {
    const b = await leesJson(req);
    const r = await driver(m).doe(m, b.functie, b.waarde);
    if (r && r.bewaar) register.bewaar();   // bv. ander gereedschap op de arm
    await controleer(m);
    return stuur(res, 200, { ok: true, waarden: m.waarden || {}, online: !!m.online });
  }

  return stuur(res, 404, { fout: 'Onbekende vraag' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://hub');
  const delen = url.pathname.split('/');
  try {
    if (delen[1] === 'api') return await api(req, res, delen);
    if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
    return statisch(req, res, url.pathname);
  } catch (e) {
    if (!res.headersSent) stuur(res, e.code && e.code >= 400 && e.code < 600 ? e.code : 500, { fout: e.message });
    else res.end();
  }
});

function start(poort = POORT) {
  return new Promise(res => {
    server.listen(poort, '0.0.0.0', () => {
      const p = server.address().port;
      console.log(`Hub draait. Open op deze computer: http://localhost:${p}`);
      for (const n of zoeken.eigenNetwerken()) console.log(`Op je gsm (zelfde wifi):    http://${n.eigen}:${p}`);
      console.log(`Gegevens in: ${DATA}`);
      controleerAlles().catch(e => console.error('Controle:', e.message));
      setInterval(() => controleerAlles().catch(e => console.error('Controle:', e.message)), CONTROLE_MS).unref();
      res(server);
    });
  });
}

if (require.main === module) start();

module.exports = { start, server, register, controleerAlles };
