// Test van de School Hub met nep modules (geen echte apparaten nodig).
// Draaien: npm test
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { nepEsp, nepLogo, luister, sluit } = require('./nep-modules');

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-test-'));
process.env.HUB_DATA = data;
process.env.HUB_CONTROLE_MS = '60000';
process.env.HUB_WIFI = 'nep';
process.env.HUB_USB = 'nep';
const hub = require('../hub/server');

const wacht = ms => new Promise(r => setTimeout(r, ms));
let basis;
async function api(pad, opties = {}) {
  const r = await fetch(basis + pad, opties);
  const d = await r.json().catch(() => null);
  return { status: r.status, d };
}
const json = (methode, body) => ({ method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('de School Hub', async t => {
  const server = await hub.start(0);
  basis = `http://127.0.0.1:${server.address().port}`;
  const esp = nepEsp();
  let espPoort = await luister(esp.server);
  const logoNep = nepLogo();
  const logoPoort = await luister(logoNep.server);
  const kabelEsp = nepEsp({ id: 'esp-nep32', naam: 'Kabel ESP' });   // de ESP aan de USB kabel, eens hij op de wifi zit
  const kabelPoort = await luister(kabelEsp.server);

  let opgeruimd = false;
  const opruimen = async () => {
    if (opgeruimd) return;
    opgeruimd = true;
    await sluit(logoNep.server).catch(() => {});
    await sluit(esp.server).catch(() => {});
    await sluit(kabelEsp.server).catch(() => {});
    await sluit(server);
  };
  if (typeof t.after === 'function') t.after(opruimen);   // Node 18+; op Node 16 ruimen we onderaan op

  await t.test('zonder wachtwoord te gebruiken; weggehaalde delen bestaan niet', async () => {
    assert.strictEqual((await api('/api/modules')).status, 200);
    for (const pad of ['/api/toegang', '/api/taken/1', '/api/hub']) assert.strictEqual((await api(pad)).status, 404, pad);
    assert.strictEqual((await api('/api/usb/installeer', json('POST', { pad: 'COM7' }))).status, 404);
  });

  await t.test('lege lijst bij de start', async () => {
    const r = await api('/api/modules');
    assert.deepStrictEqual(r.d, []);
  });

  await t.test('ESP toevoegen en de lamp bedienen', async () => {
    const r = await api('/api/modules', json('POST', { soort: 'http', host: '127.0.0.1', port: espPoort }));
    assert.strictEqual(r.status, 201, JSON.stringify(r.d));
    assert.strictEqual(r.d.id, 'esp-test01');
    assert.strictEqual(r.d.online, true);
    assert.strictEqual(r.d.netwerk, 'Thuis');
    assert.deepStrictEqual(r.d.functies.map(f => f.type), ['schakelaar', 'sensor']);
    const aan = await api('/api/modules/esp-test01/doe', json('POST', { functie: 'lamp', waarde: 1 }));
    assert.strictEqual(aan.d.waarden.lamp, true);
    assert.strictEqual(esp.staat.lamp, true);
    const dubbel = await api('/api/modules', json('POST', { soort: 'http', host: '127.0.0.1', port: espPoort }));
    assert.strictEqual(dubbel.status, 409);
  });

  await t.test('module weg: niet verbonden, laatst gezien blijft', async () => {
    await sluit(esp.server);
    const r = await api('/api/modules/esp-test01/waarden');
    assert.strictEqual(r.d.online, false);
    const m = (await api('/api/modules')).d.find(x => x.id === 'esp-test01');
    assert.strictEqual(m.online, false);
    assert.ok(m.laatstGezien, 'laatst gezien moet bewaard zijn');
    // weer aan op hetzelfde adres
    const nieuw = nepEsp();
    await luister(nieuw.server, espPoort);
    esp.server = nieuw.server;
    const terug = await api('/api/modules/esp-test01/waarden');
    assert.strictEqual(terug.d.online, true);
  });

  await t.test('LOGO quizmaster: maar één lamp tegelijk, reset zet alles uit', async () => {
    const r = await api('/api/modules', json('POST', { soort: 'logo', host: '127.0.0.1', port: logoPoort, naam: 'Quiz', sjabloon: 'quizmaster' }));
    assert.strictEqual(r.status, 201, JSON.stringify(r.d));
    assert.strictEqual(r.d.online, true);
    assert.strictEqual(r.d.functies.length, 9);
    const id = encodeURIComponent(r.d.id);
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'm2' }));
    let w = (await api(`/api/modules/${id}/waarden`)).d.waarden;
    assert.deepStrictEqual([w.q1, w.q2, w.q3, w.q4], [false, true, false, false]);
    assert.strictEqual(logoNep.coils[logoNep.mStart + 1], 0, 'knop moet weer losgelaten zijn');
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'm1' }));
    w = (await api(`/api/modules/${id}/waarden`)).d.waarden;
    assert.deepStrictEqual([w.q1, w.q2, w.q3, w.q4], [false, true, false, false]);
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'm5' }));
    w = (await api(`/api/modules/${id}/waarden`)).d.waarden;
    assert.deepStrictEqual([w.q1, w.q2, w.q3, w.q4], [false, false, false, false]);
    const lamp = await api(`/api/modules/${id}/doe`, json('POST', { functie: 'q1' }));
    assert.strictEqual(lamp.status, 400);
  });

  await t.test('LOGO functies aanpassen en fouten weigeren', async () => {
    const id = encodeURIComponent('logo-127-0-0-1');
    const goed = await api(`/api/modules/${id}`, json('PATCH', { functies: [{ naam: 'Pomp', soort: 'schakelaar', adres: 'm7' }, { naam: 'Lamp', soort: 'lamp', adres: 'Q1' }] }));
    assert.strictEqual(goed.status, 200, JSON.stringify(goed.d));
    assert.deepStrictEqual(goed.d.logoFuncties.map(f => f.adres), ['M7', 'Q1']);
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'm7', waarde: 1 }));
    assert.strictEqual(logoNep.coils[logoNep.mStart + 6], 1);
    const fout = await api(`/api/modules/${id}`, json('PATCH', { functies: [{ naam: 'X', soort: 'knop', adres: 'Q1' }] }));
    assert.strictEqual(fout.status, 400);
    assert.match(fout.d.fout, /M adres/);
  });

  await t.test('ESP met een USB kabel: wifi doorgeven en toevoegen', async () => {
    const usb = require('../hub/usb');
    // zonder Hub basis: de Hub zegt welke chip het is
    let b = await api('/api/usb/bekijk', json('POST', { pad: 'COM7' }));
    assert.strictEqual(b.d.hub, false);
    assert.strictEqual(b.d.chip.chip, 'ESP32');
    // met Hub basis: eerst nog niet op de wifi
    usb._test.nepStaat.basis = true;
    usb._test.nepStaat.poort = kabelPoort;
    b = await api('/api/usb/bekijk', json('POST', { pad: 'COM7' }));
    assert.strictEqual(b.d.hub, true);
    assert.strictEqual(b.d.info.ip, '');
    assert.strictEqual((await api('/api/usb/toevoegen', json('POST', { pad: 'COM7' }))).status, 409);
    // verkeerd wachtwoord, daarna het goede
    const fout = await api('/api/usb/wifi', json('POST', { pad: 'COM7', naam: 'Thuiswifi', wachtwoord: 'fout-fout' }));
    assert.strictEqual(fout.status, 400);
    const r = await api('/api/usb/wifi', json('POST', { pad: 'COM7', naam: 'Thuiswifi', wachtwoord: 'goed1234', moduleNaam: 'Ventilator' }));
    assert.strictEqual(r.status, 200, JSON.stringify(r.d));
    assert.strictEqual(r.d.id, 'esp-nep32');
    assert.strictEqual(r.d.naam, 'Ventilator');
    assert.strictEqual(r.d.online, true);
    // bedienen werkt via de wifi
    const aan = await api('/api/modules/esp-nep32/doe', json('POST', { functie: 'lamp', waarde: 1 }));
    assert.strictEqual(aan.d.waarden.lamp, true);
    assert.strictEqual(kabelEsp.staat.lamp, true);
    // nog eens bekijken: al toegevoegd
    b = await api('/api/usb/bekijk', json('POST', { pad: 'COM7' }));
    assert.strictEqual(b.d.bekend, true);
  });

  await t.test('robotarm met kabel: herkennen, toevoegen, bewegen, terugvinden', async () => {
    const usb = require('../hub/usb');
    const { nepArmen } = require('../hub/drivers/uarm')._test;
    const b = await api('/api/usb/bekijk', json('POST', { pad: 'COM9' }));
    assert.strictEqual(b.status, 200, JSON.stringify(b.d));
    assert.strictEqual(b.d.kabel, 'uarm');
    assert.match(b.d.info.naam, /uArm/);
    const r = await api('/api/usb/kabel', json('POST', { pad: 'COM9', naam: 'Mijn arm' }));
    assert.strictEqual(r.status, 201, JSON.stringify(r.d));
    assert.strictEqual(r.d.soort, 'uarm');
    assert.strictEqual(r.d.netwerk, 'usb');
    assert.strictEqual(r.d.kan.arm, true);
    assert.strictEqual(r.d.online, true);
    const id = encodeURIComponent(r.d.id);
    // bewegen binnen de grenzen
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'ga', waarde: { x: 250, y: 50, z: 100 } }));
    let w = (await api(`/api/modules/${id}/waarden`)).d.waarden;
    assert.deepStrictEqual([w.x, w.y, w.z], [250, 50, 100]);
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'z', waarde: 9999 }));
    w = (await api(`/api/modules/${id}/waarden`)).d.waarden;
    assert.strictEqual(w.z, 160, 'Z wordt begrensd');
    assert.strictEqual(w.x, 250, 'alleen Z verandert');
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'pomp', waarde: 1 }));
    assert.strictEqual(nepArmen.get('COM9').pomp, true);
    // motoren los: de volgende beweging zet ze eerst weer vast
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'motoren', waarde: 0 }));
    assert.strictEqual(nepArmen.get('COM9').motoren, false);
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'begin' }));
    assert.strictEqual(nepArmen.get('COM9').motoren, true);
    // kabel eruit: niet verbonden; in een andere poort: teruggevonden
    usb._test.nepStaat.armWeg = true;
    assert.strictEqual((await api(`/api/modules/${id}/waarden`)).d.online, false);
    usb._test.nepStaat.armWeg = false;
    usb._test.nepStaat.armPad = 'COM11';
    process.env.HUB_NEP_ARM = 'COM11';
    const terug = (await api(`/api/modules/${id}/waarden`)).d;
    assert.strictEqual(terug.online, true, JSON.stringify(terug));
    assert.strictEqual((await api(`/api/modules/${id}`)).d.adres.pad, 'COM11');
    usb._test.nepStaat.armPad = 'COM9';
    process.env.HUB_NEP_ARM = 'COM9';
  });

  await t.test('paneel: automatisch gemaakt, alleen bekijken', async () => {
    const esp = (await api('/api/modules/esp-test01/paneel')).d;
    const soorten = esp.paneel.onderdelen.map(o => o.soort);
    assert.ok(soorten.includes('meter') && soorten.includes('grafiek') && soorten.includes('schakelaar'), soorten.join());
    for (const a of esp.paneel.onderdelen) for (const b of esp.paneel.onderdelen) {
      assert.ok(a === b || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, 'niets overlapt');
    }
    const arm = (await api('/api/modules')).d.find(m => m.soort === 'uarm');
    const ap = (await api(`/api/modules/${encodeURIComponent(arm.id)}/paneel`)).d;
    assert.deepStrictEqual(ap.paneel.onderdelen.filter(o => o.soort === 'schuif').map(o => o.functie), ['x', 'y', 'z', 'pols']);
    assert.strictEqual(ap.paneel.onderdelen[0].functie, 'stop');
    assert.strictEqual((await api(`/api/modules/${encodeURIComponent(arm.id)}/paneel`, json('PUT', { paneel: ap.paneel }))).status, 404, 'aanpassen kan hier niet');
  });

  await t.test('arm: gereedschap, pols, laser met veiligheid en STOP', async () => {
    const { nepArmen } = require('../hub/drivers/uarm')._test;
    const arm = (await api('/api/modules')).d.find(m => m.soort === 'uarm');
    const id = encodeURIComponent(arm.id);
    await api(`/api/modules/${id}/waarden`);
    const nep = () => nepArmen.get('COM9');
    let f = (await api(`/api/modules/${id}`)).d.functies.map(x => x.id);
    assert.ok(f.includes('pomp') && f.includes('pols') && !f.includes('laser') && f[0] === 'stop', f.join());
    assert.ok(!f.includes('programma'));
    assert.strictEqual((await api(`/api/modules/${id}/doe`, json('POST', { functie: 'laser', waarde: 1 }))).status, 400, 'laser alleen met laser gereedschap');
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'pols', waarde: 45 }));
    assert.strictEqual(nep().pols, 45);
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'gereedschap', waarde: 'laser' }));
    assert.strictEqual(nep().modus, 1);
    const laser = (await api(`/api/modules/${id}`)).d.functies.find(x => x.id === 'laser');
    assert.ok(laser && /bril/.test(laser.bevestig));
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'laser', waarde: 1 }));
    assert.strictEqual(nep().laser, true);
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'stop' }));
    assert.strictEqual(nep().laser, false, 'STOP zet de laser uit');
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'gereedschap', waarde: 'zuignap' }));
    assert.strictEqual(nep().modus, 0);
    // na "beginstand" meteen één richting bewegen gebruikt het nieuwe doel
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'ga', waarde: { x: 300, y: -100, z: 50 } }));
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'begin' }));
    await api(`/api/modules/${id}/doe`, json('POST', { functie: 'y', waarde: 30 }));
    const w = (await api(`/api/modules/${id}/waarden`)).d.waarden;
    assert.deepStrictEqual([w.x, w.y, w.z], [200, 30, 150]);
    const b = (await api('/api/usb/bekijk', json('POST', { pad: 'COM9' }))).d;
    assert.strictEqual(b.bekend, true);
  });

  await t.test('foute vragen', async () => {
    assert.strictEqual((await api('/api/modules/%E0%A4%A')).status, 400);
    const groot = await api('/api/modules/esp-test01', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(70 * 1024) });
    assert.strictEqual(groot.status, 413);
    const logoId = encodeURIComponent('logo-127-0-0-1');
    const hoog = await api(`/api/modules/${logoId}`, json('PATCH', { instellingen: { qStart: 8192, mStart: 65000, iStart: 0 },
      functies: [{ naam: 'X', soort: 'knop', adres: 'M999' }] }));
    assert.strictEqual(hoog.status, 400);
    assert.match(hoog.d.fout, /65535/);
    const naam = await api('/api/modules/esp-test01', json('PATCH', { naam: 'Lamp in de klas' }));
    assert.strictEqual(naam.d.naam, 'Lamp in de klas');
  });

  await t.test('USB: lijst en onbekende poort', async () => {
    const r = await api('/api/usb');
    assert.ok(Array.isArray(r.d.poorten));
    const b = await api('/api/usb/bekijk', json('POST', { pad: '/dev/bestaat-niet' }));
    assert.strictEqual(b.status, 404);
    const usb = require('../hub/usb');
    assert.strictEqual(usb.gok('10c4', 'ea60').kan, 'esp');
    assert.strictEqual(usb.gok('2341', '0043').soort, 'arduino');
    assert.deepStrictEqual([...usb._test.slip(Buffer.from([1, 0xc0, 0xdb, 2]))], [0xc0, 1, 0xdb, 0xdc, 0xdb, 0xdd, 2, 0xc0]);
    const c = usb._test.commando(0x08, Buffer.from([7, 7]));
    assert.deepStrictEqual([...c], [0xc0, 0, 8, 2, 0, 0, 0, 0, 0, 7, 7, 0xc0]);
  });

  await t.test('het register wordt bewaard', async () => {
    const opgeslagen = JSON.parse(fs.readFileSync(path.join(data, 'modules.json'), 'utf8'));
    assert.strictEqual(opgeslagen.length, 4);
    assert.ok(opgeslagen.every(m => !('online' in m)));
  });

  await t.test('wifi van de Hub: lijst, verkeerd wachtwoord, wisselen, eigen wifi', async () => {
    const w = await api('/api/wifi');
    assert.strictEqual(w.d.status.netwerk, 'Thuiswifi');
    assert.deepStrictEqual(w.d.kan, { lijst: true, verbinden: true, hotspot: true });
    const lijst = await api('/api/wifi/lijst');
    assert.strictEqual(lijst.d[0].naam, 'Thuiswifi');
    const wachtTot = async () => { for (let i = 0; i < 50; i++) { const r = await api('/api/wifi/toestand'); if (r.d.t !== 'zoeken') return r.d; await wacht(100); } };
    let r = await api('/api/wifi/verbind', json('POST', { naam: 'Buren 5G', wachtwoord: 'fout1234' }));
    assert.strictEqual(r.status, 202);
    let t2 = await wachtTot();
    assert.strictEqual(t2.t, 'mislukt');
    r = await api('/api/wifi/verbind', json('POST', { naam: 'Buren 5G', wachtwoord: 'goed123' }));
    assert.strictEqual(r.status, 400, 'te kort wachtwoord moet geweigerd worden');
    r = await api('/api/wifi/verbind', json('POST', { naam: 'Gast' }));
    t2 = await wachtTot();
    assert.strictEqual(t2.t, 'verbonden');
    assert.strictEqual(t2.status.netwerk, 'Gast');
    r = await api('/api/wifi/hotspot', json('POST', { aan: true, naam: 'Hub-wifi', wachtwoord: 'kort' }));
    assert.strictEqual(r.status, 400);
    r = await api('/api/wifi/hotspot', json('POST', { aan: true, naam: 'Hub-wifi', wachtwoord: 'geheim123' }));
    t2 = await wachtTot();
    assert.strictEqual(t2.t, 'verbonden');
    assert.strictEqual(t2.status.hotspot, true);
    r = await api('/api/wifi/hotspot', json('POST', { aan: false }));
    t2 = await wachtTot();
    assert.strictEqual(t2.status.hotspot, false);
  });

  await t.test('wifi hulpjes: nmcli regels en Windows profiel', () => {
    const { nmVelden, windowsProfiel } = require('../hub/wifi')._test;
    assert.deepStrictEqual(nmVelden('Mijn\\:wifi:80:WPA2'), ['Mijn:wifi', '80', 'WPA2']);
    assert.deepStrictEqual(nmVelden('Cafe\\: gratis:55:'), ['Cafe: gratis', '55', '']);
    const x = windowsProfiel('A&B <wifi>', 'p"w<>&\'x');
    assert.ok(x.includes('<name>A&amp;B &lt;wifi&gt;</name>'));
    assert.ok(x.includes('<keyMaterial>p&quot;w&lt;&gt;&amp;&apos;x</keyMaterial>'));
    assert.ok(windowsProfiel('Open', '').includes('<authentication>open</authentication>'));
  });

  await t.test('verwijderen', async () => {
    const r = await api('/api/modules/esp-test01', { method: 'DELETE' });
    assert.strictEqual(r.d.ok, true);
    assert.strictEqual((await api('/api/modules')).d.length, 3);
  });

  await opruimen();
});
