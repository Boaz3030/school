// Nep modules om de Hub te testen zonder echte apparaten.
'use strict';
const http = require('node:http');
const net = require('node:net');

// Een nep ESP: spreekt het hub protocol en neemt updates aan.
function nepEsp({ id = 'esp-test01', naam = 'Nep ESP' } = {}) {
  const staat = { lamp: false, updates: [], aansluitingen: [] };
  const info = () => ({ protocol: 1, id, naam, soort: 'esp8266', chip: 'ESP8266', versie: '1.0', netwerk: 'Thuis',
    kan: { update: 'esp-ota', bestanden: false, aansluitingen: true },
    functies: [{ id: 'lamp', naam: 'Lamp', type: 'schakelaar' }, { id: 'temp', naam: 'Temperatuur', type: 'sensor', eenheid: '°C' },
      ...staat.aansluitingen.map(a => ({ id: 'pin' + a.pin, naam: a.naam, type: a.soort === 'uitgang' ? 'schakelaar' : a.soort === 'ingang' ? 'lamp' : 'sensor' }))],
    aansluitingen: staat.aansluitingen,
    pinnen: [{ pin: 5, label: 'D1', analoog: false }, { pin: 4, label: 'D2', analoog: false }, { pin: 17, label: 'A0', analoog: true }] });
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const json = (c, d) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (url.pathname === '/hub/info') return json(200, info());
    if (url.pathname === '/hub/aansluitingen' && req.method === 'POST') {
      let body = '';
      req.on('data', d => { body += d; });
      req.on('end', () => {
        const tekst = new URLSearchParams(body).get('data') || '';
        const regels = tekst.split('\n').filter(Boolean).map(r => { const [soort, pin, ...n] = r.split('|'); return { soort, pin: Number(pin), naam: n.join('|') }; });
        if (regels.some(r => ![5, 4, 17].includes(r.pin))) return json(400, { fout: 'pin kan niet op deze chip' });
        staat.aansluitingen = regels;
        json(200, info());
      });
      return;
    }
    if (url.pathname === '/hub/waarden') return json(200, { lamp: staat.lamp, temp: 21.5 });
    if (url.pathname === '/hub/doe' && req.method === 'POST') {
      if (url.searchParams.get('functie') !== 'lamp') return json(404, { fout: 'onbekend' });
      staat.lamp = url.searchParams.get('waarde') === '1';
      return json(200, { lamp: staat.lamp });
    }
    if (url.pathname === '/hub/update' && req.method === 'POST') {
      const stukken = [];
      req.on('data', d => stukken.push(d));
      req.on('end', () => {
        staat.updates.push({ type: req.headers['content-type'], body: Buffer.concat(stukken) });
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('Update Success! Rebooting...');
      });
      return;
    }
    json(404, { fout: 'onbekend' });
  });
  return { server, staat };
}

// Een nep LOGO: Modbus TCP server met het quizmasterprogramma erin.
function nepLogo({ qStart = 8192, mStart = 8256 } = {}) {
  const coils = new Uint8Array(65536);
  const ingangen = new Uint8Array(1024);
  function cyclus() {
    const q = [0, 1, 2, 3].map(i => coils[qStart + i]);
    const m = [0, 1, 2, 3, 4].map(i => coils[mStart + i]);
    if (m[4]) { for (let i = 0; i < 4; i++) coils[qStart + i] = 0; return; }
    const iets = q.some(Boolean);
    for (let i = 0; i < 4; i++) if (!iets && m[i]) { coils[qStart + i] = 1; break; }
  }
  const server = net.createServer(sock => {
    let buf = Buffer.alloc(0);
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 7 && buf.length >= 6 + buf.readUInt16BE(4)) {
        const len = buf.readUInt16BE(4);
        const frame = buf.subarray(0, 6 + len);
        buf = buf.subarray(6 + len);
        const pdu = frame.subarray(7);
        const fc = pdu[0], adres = pdu.readUInt16BE(1);
        let ant;
        if (fc === 1 || fc === 2) {
          const n = pdu.readUInt16BE(3);
          const bron = fc === 1 ? coils : ingangen;
          const bytes = Buffer.alloc(Math.ceil(n / 8));
          for (let i = 0; i < n; i++) if (bron[adres + i]) bytes[i >> 3] |= 1 << (i & 7);
          ant = Buffer.concat([Buffer.from([fc, bytes.length]), bytes]);
        } else if (fc === 5) {
          coils[adres] = pdu[3] === 0xff ? 1 : 0;
          cyclus();
          ant = Buffer.from(pdu.subarray(0, 5));
        } else {
          ant = Buffer.from([fc | 0x80, 1]);
        }
        const kop = Buffer.alloc(7);
        frame.copy(kop, 0, 0, 4);
        kop.writeUInt16BE(ant.length + 1, 4);
        kop[6] = frame[6];
        sock.write(Buffer.concat([kop, ant]));
      }
    });
    sock.on('error', () => {});
  });
  return { server, coils, qStart, mStart };
}

function luister(server, poort = 0) {
  server.verbindingen = server.verbindingen || new Set();
  server.on('connection', s => { server.verbindingen.add(s); s.on('close', () => server.verbindingen.delete(s)); });
  return new Promise(r => server.listen(poort, '127.0.0.1', () => r(server.address().port)));
}
function sluit(server) {
  return new Promise(r => {
    for (const s of server.verbindingen || []) s.destroy();
    server.close(() => r());
  });
}

module.exports = { nepEsp, nepLogo, luister, sluit };
