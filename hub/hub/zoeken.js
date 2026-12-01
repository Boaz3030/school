// Modules zoeken op het netwerk waar de Hub op staat.
//  1. mDNS: modules die roepen "ik ben een hub module" (_hubmodule._tcp)
//  2. Het eigen netwerk aflopen: elk adres vragen naar /hub/info (poort 80 en 8080)
//     en kijken of er een Modbus poort (502) open staat, zoals bij een LOGO
//  3. Wifinetwerken in de buurt: ESP's die nog hun eigen wifi maken (zoals ESP-Lamp)
'use strict';
const os = require('node:os');
const { execFile } = require('node:child_process');
const httpModule = require('./drivers/http-module');
const { ModbusClient, poortOpen } = require('./modbus');

const DIENST = '_hubmodule._tcp.local';

function mdnsZoek(duur = 2500) {
  return new Promise(res => {
    let mdns;
    try { mdns = require('multicast-dns')(); } catch { return res([]); }
    const records = [];
    mdns.on('response', r => records.push(...(r.answers || []), ...(r.additionals || [])));
    mdns.on('error', () => {});
    try {
      mdns.query({ questions: [{ name: DIENST, type: 'PTR' }] });
      setTimeout(() => mdns.query({ questions: [{ name: DIENST, type: 'PTR' }] }), 800);
    } catch { /* geen netwerk */ }
    setTimeout(() => {
      try { mdns.destroy(); } catch { /* al dicht */ }
      const namen = records.filter(x => x.type === 'PTR' && x.name === DIENST).map(x => x.data);
      const uit = [];
      for (const naam of new Set(namen)) {
        const srv = records.find(x => x.type === 'SRV' && x.name === naam);
        if (!srv) continue;
        const a = records.find(x => x.type === 'A' && x.name === srv.data.target);
        const txt = records.find(x => x.type === 'TXT' && x.name === naam);
        let id = null;
        if (txt && Array.isArray(txt.data)) {
          for (const b of txt.data) {
            const s = b.toString();
            if (s.startsWith('id=')) id = s.slice(3);
          }
        }
        uit.push({ host: a ? a.data : srv.data.target, port: srv.data.port, id });
      }
      res(uit);
    }, duur);
  });
}

function privaat(ip) {
  return /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
}

// De eigen netwerken (alleen het eigen /24 stuk, zodat het snel blijft)
function eigenNetwerken() {
  const uit = [];
  for (const lijst of Object.values(os.networkInterfaces())) {
    for (const a of lijst || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || !privaat(a.address)) continue;
      const basis = a.address.split('.').slice(0, 3).join('.');
      if (!uit.some(x => x.basis === basis)) uit.push({ basis, eigen: a.address });
    }
  }
  return uit.slice(0, 3);
}

async function inRij(taken, tegelijk) {
  const uit = [];
  let i = 0;
  async function werker() { while (i < taken.length) { const t = taken[i++]; uit.push(await t()); } }
  await Promise.all(Array.from({ length: Math.min(tegelijk, taken.length) }, werker));
  return uit;
}

async function isLogo(host) {
  const c = new ModbusClient(host, 502, { timeout: 900 });
  try { await c.leesCoils(8192, 1); return true; } catch { return false; } finally { c.sluit(); }
}

async function netwerkAflopen() {
  const gevonden = [];
  const taken = [];
  for (const net of eigenNetwerken()) {
    for (let n = 1; n <= 254; n++) {
      const host = `${net.basis}.${n}`;
      for (const port of [80, 8080]) {
        taken.push(async () => {
          const info = await httpModule.probeer(host, port, 900);
          if (info) gevonden.push({ soort: 'http', host, port, info });
        });
      }
      taken.push(async () => {
        if (await poortOpen(host, 502, 500)) {
          gevonden.push({ soort: 'logo', host, port: 502, zeker: await isLogo(host) });
        }
      });
    }
  }
  await inRij(taken, 96);
  return gevonden;
}

function voerUit(cmd, args) {
  return new Promise(res => {
    execFile(cmd, args, { timeout: 8000, windowsHide: true }, (fout, stdout) => res(fout ? null : String(stdout)));
  });
}

// Wifinetwerken in de buurt. Werkt op Windows en Linux; op een Mac geeft het een lege lijst.
async function wifiInDeBuurt() {
  let namen = [];
  if (process.platform === 'win32') {
    const t = await voerUit('netsh', ['wlan', 'show', 'networks']);
    if (t) namen = [...t.matchAll(/^\s*SSID\s+\d+\s*:\s*(.+?)\s*$/gm)].map(r => r[1]);
  } else if (process.platform === 'linux') {
    const t = await voerUit('nmcli', ['-t', '-f', 'SSID', 'dev', 'wifi', 'list']);
    if (t) namen = t.split('\n').map(s => s.trim());
  }
  namen = [...new Set(namen.filter(Boolean))];
  return namen.map(naam => ({ naam, module: /^esp[-_ ]?/i.test(naam) || /hub[-_ ]?module/i.test(naam) }));
}

// Alles samen: geeft een lijst met kandidaten, zonder dubbele.
async function zoekAlles() {
  const [mdns, net, wifi] = await Promise.all([mdnsZoek(), netwerkAflopen(), wifiInDeBuurt()]);
  const kandidaten = [...net];
  for (const k of mdns) {
    if (kandidaten.some(x => x.host === k.host && x.port === k.port)) continue;
    const info = await httpModule.probeer(k.host, k.port, 1500);
    if (info) kandidaten.push({ soort: 'http', host: k.host, port: k.port, info });
  }
  // dezelfde module op twee adressen (bv. eigen wifi en thuisnetwerk): één keer tonen
  const gezien = new Set();
  const uniek = kandidaten.filter(k => {
    const sleutel = k.soort === 'http' ? k.info.id : `logo@${k.host}`;
    if (gezien.has(sleutel)) return false;
    gezien.add(sleutel);
    return true;
  });
  return { kandidaten: uniek, wifi: wifi.filter(w => w.module), netwerken: eigenNetwerken() };
}

// Snel zoeken naar één bepaalde module (als hij van adres is veranderd).
async function zoekId(id) {
  for (const k of await mdnsZoek(2000)) {
    if (k.id && k.id !== id) continue;
    const info = await httpModule.probeer(k.host, k.port, 1500);
    if (info && info.id === id) return { host: k.host, port: k.port, info };
  }
  return null;
}

module.exports = { zoekAlles, zoekId, eigenNetwerken, mdnsZoek };
