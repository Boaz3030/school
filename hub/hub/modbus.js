// Kleine Modbus TCP client: genoeg om een LOGO! te lezen en te schakelen.
// Eén verbinding per apparaat, vragen gaan een voor een.
'use strict';
const net = require('node:net');

class ModbusClient {
  constructor(host, port = 502, { unit = 1, timeout = 1500 } = {}) {
    this.host = host;
    this.port = port;
    this.unit = unit;
    this.timeout = timeout;
    this.sock = null;
    this.buf = Buffer.alloc(0);
    this.wacht = null;          // de vraag die op antwoord wacht
    this.nummer = 0;
    this.rij = Promise.resolve();
    this.verbinden = null;
  }

  _verbind() {
    if (this.sock) return Promise.resolve();
    if (this.verbinden) return this.verbinden;
    this.verbinden = new Promise((res, rej) => {
      const s = net.createConnection({ host: this.host, port: this.port });
      const klok = setTimeout(() => { s.destroy(); rej(new Error('LOGO antwoordt niet')); }, this.timeout);
      s.once('connect', () => { clearTimeout(klok); this.sock = s; res(); });
      s.on('data', d => this._data(d));
      s.on('error', e => { clearTimeout(klok); rej(e); this._weg(e); });
      s.on('close', () => this._weg(new Error('verbinding gesloten')));
    }).finally(() => { this.verbinden = null; });
    return this.verbinden;
  }

  _weg(fout) {
    if (this.sock) { this.sock.destroy(); this.sock = null; }
    this.buf = Buffer.alloc(0);
    if (this.wacht) { clearTimeout(this.wacht.klok); this.wacht.rej(fout); this.wacht = null; }
  }

  _data(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 7) {
      const lengte = this.buf.readUInt16BE(4);
      if (this.buf.length < 6 + lengte) return;
      const frame = this.buf.subarray(0, 6 + lengte);
      this.buf = this.buf.subarray(6 + lengte);
      const w = this.wacht;
      if (!w || frame.readUInt16BE(0) !== w.nummer) continue;
      this.wacht = null;
      clearTimeout(w.klok);
      const pdu = frame.subarray(7);
      if (pdu[0] & 0x80) w.rej(new Error('Modbus foutcode ' + pdu[1]));
      else w.res(pdu);
    }
  }

  _vraag(pdu) {
    return new Promise((res, rej) => {
      this.nummer = (this.nummer + 1) & 0xffff;
      const kop = Buffer.alloc(7);
      kop.writeUInt16BE(this.nummer, 0);
      kop.writeUInt16BE(0, 2);
      kop.writeUInt16BE(pdu.length + 1, 4);
      kop[6] = this.unit;
      const klok = setTimeout(() => {
        this.wacht = null;
        rej(new Error('LOGO antwoordt niet'));
        this._weg(new Error('time-out'));
      }, this.timeout);
      this.wacht = { nummer: this.nummer, res, rej, klok };
      this.sock.write(Buffer.concat([kop, pdu]));
    });
  }

  // Zet vragen in een rij zodat er nooit twee tegelijk lopen.
  vraag(pdu) {
    const stap = this.rij.then(async () => { await this._verbind(); return this._vraag(pdu); });
    this.rij = stap.catch(() => {});
    return stap;
  }

  async _leesBits(fc, adres, aantal) {
    if (!(adres >= 0 && adres + aantal - 1 <= 65535)) throw new Error('Modbus adres buiten 0..65535');
    const pdu = Buffer.from([fc, adres >> 8, adres & 0xff, 0, aantal]);
    const a = await this.vraag(pdu);
    const uit = [];
    for (let i = 0; i < aantal; i++) uit.push(((a[2 + (i >> 3)] >> (i & 7)) & 1) === 1);
    return uit;
  }

  leesCoils(adres, aantal) { return this._leesBits(0x01, adres, aantal); }
  leesIngangen(adres, aantal) { return this._leesBits(0x02, adres, aantal); }

  async schrijfCoil(adres, aan) {
    if (!(adres >= 0 && adres <= 65535)) throw new Error('Modbus adres buiten 0..65535');
    await this.vraag(Buffer.from([0x05, adres >> 8, adres & 0xff, aan ? 0xff : 0x00, 0x00]));
  }

  sluit() { this._weg(new Error('gesloten')); }
}

// Kijkt of er op host:poort iets luistert (voor het zoeken naar LOGO's).
function poortOpen(host, port = 502, timeout = 600) {
  return new Promise(res => {
    const s = net.createConnection({ host, port });
    const klaar = ok => { clearTimeout(klok); s.destroy(); res(ok); };
    const klok = setTimeout(() => klaar(false), timeout);
    s.once('connect', () => klaar(true));
    s.once('error', () => klaar(false));
  });
}

module.exports = { ModbusClient, poortOpen };
