// Modules die met een USB kabel aan de computer van de Hub hangen.
//  - lijst():      alle seriële USB poorten, met een gok wat erachter zit
//  - vraagHub():   vraagt over de kabel "HUB?"; een module met de Hub basis antwoordt met zijn info
//  - stuurWifi():  geeft een module met de Hub basis de wifi naam en het wachtwoord
//  - herkenChip(): vraagt de ESP bootloader welke chip het is (ESP8266, ESP32, ESP32-S3, ...)
'use strict';
const fs = require('node:fs');
const path = require('node:path');

let SerialPort = null;
try { ({ SerialPort } = require('serialport')); } catch { SerialPort = null; }

// ================= Wat zit erachter? (USB vendor en product nummers) =================

function gok(vid, pid) {
  vid = (vid || '').toLowerCase(); pid = (pid || '').toLowerCase();
  if (vid === '303a') return { soort: 'esp32', naam: 'ESP32 (USB van de chip zelf)', kan: 'esp' };
  if (vid === '10c4' && pid === 'ea60') return { soort: 'esp', naam: 'ESP8266 of ESP32 (CP210x)', kan: 'esp' };
  if (vid === '1a86') return { soort: 'esp', naam: 'ESP8266, ESP32 of Arduino kloon (CH340)', kan: 'esp' };
  if (vid === '0403') return { soort: 'serieel', naam: 'Serieel apparaat (FTDI), vaak een ESP of Arduino', kan: 'esp' };
  if (vid === '2341' && pid === '0042') return { soort: 'arduino', naam: 'Arduino Mega (bv. een uArm Swift Pro)', kan: 'kabel' };
  if (vid === '2341' || vid === '2a03' || vid === '1b4f') return { soort: 'arduino', naam: 'Arduino', kan: 'kabel' };
  if (vid === '2e8a') return { soort: 'pico', naam: 'Raspberry Pi Pico', kan: 'later' };
  if (vid === '0955') return { soort: 'jetson', naam: 'NVIDIA Jetson (via USB)', kan: 'netwerk' };
  if (vid === '1d50' || vid === '239a') return { soort: 'serieel', naam: 'Microcontroller (USB serieel)', kan: 'esp' };
  return { soort: 'onbekend', naam: 'Onbekend USB apparaat', kan: 'esp' };
}

// Op Linux lezen we de poorten zelf uit /sys (werkt ook zonder udevadm, bv. op een Jetson)
function linuxLijst() {
  const uit = [];
  let namen = [];
  try { namen = fs.readdirSync('/sys/class/tty'); } catch { return uit; }
  for (const n of namen) {
    if (!/^tty(USB|ACM)\d+$/.test(n)) continue;
    let map;
    try { map = fs.realpathSync(path.join('/sys/class/tty', n, 'device')); } catch { continue; }
    let vid = '', pid = '', fabrikant = '', product = '', serie = '';
    for (let d = map, i = 0; i < 6 && d !== '/'; i++, d = path.dirname(d)) {
      const lees = f => { try { return fs.readFileSync(path.join(d, f), 'utf8').trim(); } catch { return ''; } };
      vid = lees('idVendor');
      if (vid) { pid = lees('idProduct'); fabrikant = lees('manufacturer'); product = lees('product'); serie = lees('serial'); break; }
    }
    uit.push({ path: '/dev/' + n, vendorId: vid, productId: pid, manufacturer: fabrikant || product, serialNumber: serie });
  }
  return uit;
}

async function lijst() {
  let poorten = [];
  if (process.platform === 'linux') poorten = linuxLijst();
  else if (SerialPort) {
    try { poorten = await SerialPort.list(); } catch { poorten = []; }
  }
  return poorten
    .filter(p => p.vendorId || /USB|ACM|usbserial|usbmodem/i.test(p.path))
    .filter(p => !/Bluetooth/i.test(p.path + (p.manufacturer || '')))
    .map(p => ({ pad: p.path, vid: (p.vendorId || '').toLowerCase(), pid: (p.productId || '').toLowerCase(),
      fabrikant: p.manufacturer || '', serienummer: p.serialNumber || '', gok: gok(p.vendorId, p.productId),
      bezig: sloten.has(p.path) }));
}

// ================= Een poort openen (één tegelijk per poort) =================

const sloten = new Set();

// Een poort vasthouden zonder hem zelf te openen (bv. tijdens uploaden met arduino-cli, of door de robotarm)
async function metSlot(pad, werk) {
  if (sloten.has(pad)) throw Object.assign(new Error('Deze kabel is al bezig'), { code: 409 });
  sloten.add(pad);
  try { return await werk(); } finally { sloten.delete(pad); }
}
function bezet(pad, ja) { if (ja) sloten.add(pad); else sloten.delete(pad); }

async function metPoort(pad, baud, werk) {
  if (!SerialPort) throw Object.assign(new Error('Het onderdeel voor USB ontbreekt. Draai "npm install" opnieuw.'), { code: 500 });
  if (sloten.has(pad)) throw Object.assign(new Error('Deze kabel is al bezig'), { code: 409 });
  sloten.add(pad);
  const poort = new SerialPort({ path: pad, baudRate: baud, autoOpen: false });
  try {
    await new Promise((res, rej) => poort.open(e => (e ? rej(e) : res())));
  } catch (e) {
    sloten.delete(pad);
    const tekst = /access|denied|busy|permission/i.test(e.message)
      ? 'De poort is bezet of je hebt geen toegang. Sluit Arduino IDE of de Seriële monitor en probeer opnieuw.'
        + (process.platform === 'linux' ? ' Op Linux: sudo usermod -a -G dialout $USER en daarna opnieuw inloggen.' : '')
      : 'De poort openen lukt niet: ' + e.message;
    throw Object.assign(new Error(tekst), { code: 409 });
  }
  try { return await werk(poort); } finally {
    await new Promise(r => poort.close(() => r()));
    sloten.delete(pad);
  }
}

const wacht = ms => new Promise(r => setTimeout(r, ms));
const zet = (poort, s) => new Promise(r => poort.set(s, () => r()));

// Leest regels tot zoek(regel) iets teruggeeft, of tot de tijd om is
function wachtOpRegel(poort, ms, zoek) {
  return new Promise(res => {
    let buf = '';
    const klaar = w => { clearTimeout(klok); poort.off('data', opData); res(w); };
    const opData = d => {
      buf += d.toString('latin1');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const regel = buf.slice(0, i).replace(/\r$/, '');
        buf = buf.slice(i + 1);
        const w = zoek(regel);
        if (w !== undefined) return klaar(w);
      }
      if (buf.length > 8192) buf = buf.slice(-4096);
    };
    const klok = setTimeout(() => klaar(undefined), ms);
    poort.on('data', opData);
  });
}

// ================= Hub basis vragen =================

async function vraagHub(pad) {
  return metPoort(pad, 115200, async poort => {
    await zet(poort, { dtr: false, rts: false });   // normaal draaien, niet in de bootloader
    const antwoord = wachtOpRegel(poort, 4500, regel => {
      const i = regel.indexOf('HUB:');
      if (i < 0) return undefined;
      try { return JSON.parse(regel.slice(i + 4)); } catch { return undefined; }
    });
    // Een module die net herstart (door het openen van de poort) heeft even nodig
    for (let i = 0; i < 8; i++) {
      poort.write('\nHUB?\n');
      const r = await Promise.race([antwoord, wacht(500).then(() => null)]);
      if (r !== null) return r || null;
    }
    return (await antwoord) || null;
  });
}

async function stuurWifi(pad, naam, wachtwoord) {
  return metPoort(pad, 115200, async poort => {
    await zet(poort, { dtr: false, rts: false });
    await wacht(300);
    const antwoord = wachtOpRegel(poort, 25000, regel => {
      const i = regel.indexOf('HUBWIFI:');
      if (i < 0) return undefined;
      const rest = regel.slice(i + 8).trim();
      if (rest.startsWith('OK')) return { ok: true, ip: rest.slice(2).trim() };
      if (rest.startsWith('FOUT')) return { ok: false, fout: rest.slice(4).trim() || 'Verbinden lukt niet' };
      return undefined;   // "BEZIG" e.d.
    });
    poort.write('\nHUBWIFI:' + JSON.stringify({ naam, ww: wachtwoord }) + '\n');
    const r = await antwoord;
    if (!r) throw new Error('De module antwoordt niet. Heeft hij de Hub basis?');
    if (!r.ok) throw Object.assign(new Error('De module kan niet op de wifi: ' + r.fout + '. Klopt het wachtwoord?'), { code: 400 });
    return r;
  });
}

// ================= ESP chip herkennen (bootloader protocol, zoals esptool) =================

function slip(pakket) {
  const uit = [0xc0];
  for (const b of pakket) {
    if (b === 0xc0) uit.push(0xdb, 0xdc);
    else if (b === 0xdb) uit.push(0xdb, 0xdd);
    else uit.push(b);
  }
  uit.push(0xc0);
  return Buffer.from(uit);
}

function commando(cmd, data) {
  const kop = Buffer.alloc(8);
  kop[0] = 0x00; kop[1] = cmd; kop.writeUInt16LE(data.length, 2); kop.writeUInt32LE(0, 4);
  return slip(Buffer.concat([kop, data]));
}

const MAGIE = {
  0xfff0c101: 'ESP8266',
  0x00f01d83: 'ESP32',
  0x000007c6: 'ESP32-S2',
  0x00000009: 'ESP32-S3',
  0x6921506f: 'ESP32-C3', 0x1b31506f: 'ESP32-C3', 0x4881606f: 'ESP32-C3', 0x4361606f: 'ESP32-C3',
  0x2ce0806f: 'ESP32-C6',
};

// Voor elke chip: welk bord de Hub kiest om te compileren
const BORD = {
  ESP8266: 'esp8266:esp8266:nodemcuv2',
  ESP32: 'esp32:esp32:esp32',
  'ESP32-S2': 'esp32:esp32:esp32s2',
  'ESP32-S3': 'esp32:esp32:esp32s3',
  'ESP32-C3': 'esp32:esp32:esp32c3',
  'ESP32-C6': 'esp32:esp32:esp32c6',
};

async function herkenChip(pad, vid = '') {
  const usbInChip = String(vid).toLowerCase() === '303a';   // ESP32-C3/S3/C6 met de USB van de chip zelf
  return metPoort(pad, 115200, async poort => {
    const frames = [];
    let huidig = null, ontsnap = false;
    poort.on('data', d => {
      for (const b of d) {
        if (b === 0xc0) {
          if (huidig && huidig.length) frames.push(Buffer.from(huidig));
          huidig = [];
          continue;
        }
        if (huidig === null) continue;
        if (ontsnap) { huidig.push(b === 0xdc ? 0xc0 : b === 0xdd ? 0xdb : b); ontsnap = false; }
        else if (b === 0xdb) ontsnap = true;
        else huidig.push(b);
      }
    });
    async function vraag(cmd, data, ms = 150) {
      frames.length = 0;
      poort.write(commando(cmd, data));
      const tot = Date.now() + ms;
      while (Date.now() < tot) {
        const f = frames.find(x => x[0] === 0x01 && x[1] === cmd);
        if (f) return f;
        await wacht(10);
      }
      return null;
    }
    const sync = Buffer.concat([Buffer.from([0x07, 0x07, 0x12, 0x20]), Buffer.alloc(32, 0x55)]);
    let gelukt = false;
    for (let poging = 0; poging < 4 && !gelukt; poging++) {
      if (usbInChip) {
        // Reset via USB-Serial/JTAG (zoals de "USBJTAGSerialReset" van esptool)
        await zet(poort, { rts: false, dtr: false }); await wacht(100);
        await zet(poort, { dtr: true, rts: false }); await wacht(100);
        await zet(poort, { rts: true, dtr: false }); await wacht(100);
        await zet(poort, { dtr: false, rts: false });
      } else {
        // Reset naar de bootloader (zoals de "Classic reset" van esptool)
        await zet(poort, { dtr: false, rts: true }); await wacht(100);
        await zet(poort, { dtr: true, rts: false }); await wacht(poging % 2 ? 400 : 50);
        await zet(poort, { dtr: false, rts: false });
      }
      for (let i = 0; i < 6 && !gelukt; i++) gelukt = !!(await vraag(0x08, sync, 120));
    }
    let chip = null;
    if (gelukt) {
      await wacht(50);
      const adres = Buffer.alloc(4); adres.writeUInt32LE(0x40001000, 0);
      const r = await vraag(0x0a, adres, 400);
      if (r && r.length >= 8) {
        const magie = r.readUInt32LE(4) >>> 0;
        chip = MAGIE[magie] || 'ESP (onbekend type 0x' + magie.toString(16) + ')';
      } else chip = 'ESP (type onbekend)';
    }
    // Weer normaal laten starten
    await zet(poort, { dtr: false, rts: true }); await wacht(120);
    await zet(poort, { dtr: false, rts: false });
    return chip ? { chip, bord: BORD[chip] || null } : null;
  });
}

// Voor tests en een demo zonder echte kabel (HUB_USB=nep): een ESP32 (met Hub basis als HUB_NEP_BASIS=1) en een robotarm
const nepStaat = { basis: process.env.HUB_NEP_BASIS === '1', ip: '', poort: 0, armPad: 'COM9', armWeg: false };
const nep = {
  async lijst() {
    return [
      { pad: 'COM7', vid: '10c4', pid: 'ea60', fabrikant: 'Silicon Labs', serienummer: '', gok: gok('10c4', 'ea60'), bezig: false },
      ...(nepStaat.armWeg ? [] : [{ pad: nepStaat.armPad, vid: '2341', pid: '0042', fabrikant: 'Arduino', serienummer: 'NEP0042', gok: gok('2341', '0042'), bezig: false }]),
    ];
  },
  async vraagHub(pad) {
    await wacht(300);
    if (pad !== 'COM7' || !nepStaat.basis) return null;
    return { protocol: 1, id: 'esp-nep32', naam: 'Hub module', soort: 'esp32', chip: 'ESP32', versie: '1.0',
      netwerk: nepStaat.ip ? 'Thuiswifi' : '', ip: nepStaat.ip, poort: nepStaat.poort || undefined, kan: {}, functies: [] };
  },
  async herkenChip(pad) { await wacht(300); return pad === 'COM7' ? { chip: 'ESP32', bord: BORD.ESP32 } : null; },
  async stuurWifi(pad, naam, ww) {
    await wacht(800);
    if (ww !== 'goed1234') throw Object.assign(new Error('De module kan niet op de wifi: verbinden lukt niet. Klopt het wachtwoord?'), { code: 400 });
    nepStaat.ip = '127.0.0.1';
    return { ok: true, ip: nepStaat.ip, poort: nepStaat.poort || undefined };
  },
};

module.exports = process.env.HUB_USB === 'nep'
  ? { lijst: nep.lijst, vraagHub: nep.vraagHub, stuurWifi: nep.stuurWifi, herkenChip: nep.herkenChip, gok, BORD, metSlot, bezet,
    beschikbaar: () => true, _test: { slip, commando, linuxLijst, nepStaat } }
  : { lijst, vraagHub, stuurWifi, herkenChip, gok, BORD, metSlot, bezet, beschikbaar: () => !!SerialPort || process.platform === 'linux',
    _test: { slip, commando, linuxLijst } };
