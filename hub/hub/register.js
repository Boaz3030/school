// Het register: de lijst van toegevoegde modules, bewaard in data/modules.json.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Schrijven via een tijdelijk bestand. Op Windows kan een virusscanner het bestand even vasthouden
// (EPERM/EBUSY): dan een paar keer opnieuw proberen.
function schrijfVeilig(bestand, tekst, opties) {
  const tmp = bestand + '.tmp';
  fs.writeFileSync(tmp, tekst, opties);
  for (let poging = 0; ; poging++) {
    try { fs.renameSync(tmp, bestand); return; } catch (e) {
      if (poging >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100 * (poging + 1));
    }
  }
}

class Register {
  constructor(map) {
    this.map = map;
    this.bestand = path.join(map, 'modules.json');
    fs.mkdirSync(map, { recursive: true });
    this.modules = [];
    try { this.modules = JSON.parse(fs.readFileSync(this.bestand, 'utf8')); } catch { this.modules = []; }
    // Wat alleen tijdens het draaien geldt, begint altijd leeg
    for (const m of this.modules) { m.online = false; }
  }

  bewaar() {
    const schoon = this.modules.map(({ online, fout, staat, positie, doel, waarden, ...rest }) => rest);
    schrijfVeilig(this.bestand, JSON.stringify(schoon, null, 2));
  }

  alle() { return this.modules; }
  zoek(id) { return this.modules.find(m => m.id === id) || null; }

  voegToe(m) {
    if (this.zoek(m.id)) throw Object.assign(new Error('Deze module is al toegevoegd'), { code: 409 });
    m.toegevoegd = new Date().toISOString();
    this.modules.push(m);
    this.bewaar();
    return m;
  }

  verwijder(id) {
    const voor = this.modules.length;
    this.modules = this.modules.filter(m => m.id !== id);
    if (this.modules.length !== voor) this.bewaar();
    return this.modules.length !== voor;
  }

  bestandenMap(id) {
    const veilig = String(id).replace(/[^a-zA-Z0-9_-]/g, '_') || '_';
    const p = path.join(this.map, 'bestanden', veilig);
    fs.mkdirSync(p, { recursive: true });
    return p;
  }
}

module.exports = { Register, schrijfVeilig };
