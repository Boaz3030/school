// Modules die zelf vertellen wat ze zijn (ESP, Raspberry Pi, ...): het hub protocol over HTTP.
// Zie docs/protocol.md.
'use strict';

function url(adres, pad) { return `http://${adres.host}:${adres.port}${pad}`; }

async function haal(adres, pad, { methode = 'GET', body, headers, timeout = 2500 } = {}) {
  const r = await fetch(url(adres, pad), { method: methode, body, headers, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error('Module gaf fout ' + r.status);
  const tekst = await r.text();
  try { return JSON.parse(tekst); } catch { return { tekst }; }
}

function geldigeInfo(info) {
  return info && info.protocol === 1 && typeof info.id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(info.id)
    && Array.isArray(info.functies);
}

// Vraagt /hub/info op een adres. Geeft de info terug, of null als daar geen hub module zit.
async function probeer(host, port = 80, timeout = 1200) {
  try {
    const info = await haal({ host, port }, '/hub/info', { timeout });
    return geldigeInfo(info) ? info : null;
  } catch { return null; }
}

async function kijk(m) {
  const info = await haal(m.adres, '/hub/info');
  if (!geldigeInfo(info)) throw new Error('Geen geldige module op dit adres');
  if (info.id !== m.id) throw new Error('Op dit adres zit nu een ander apparaat');
  m.info = info;
  const waarden = await haal(m.adres, '/hub/waarden');
  return waarden;
}

function functies(m) { return (m.info && m.info.functies) || []; }

async function doe(m, functie, waarde) {
  const q = new URLSearchParams({ functie: String(functie), waarde: waarde === undefined ? '' : String(waarde) });
  return haal(m.adres, '/hub/doe?' + q, { methode: 'POST' });
}

// Firmware (.bin) naar een ESP sturen. De ESP herstart daarna vanzelf.
async function update(m, inhoud, naam) {
  const grens = '----hub' + Date.now().toString(16);
  const kop = Buffer.from(
    `--${grens}\r\nContent-Disposition: form-data; name="firmware"; filename="${naam.replace(/"/g, '')}"\r\n` +
    'Content-Type: application/octet-stream\r\n\r\n');
  const staart = Buffer.from(`\r\n--${grens}--\r\n`);
  const body = Buffer.concat([kop, inhoud, staart]);
  const r = await fetch(url(m.adres, '/hub/update'), {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'multipart/form-data; boundary=' + grens, 'Content-Length': String(body.length) },
    signal: AbortSignal.timeout(90000),
  });
  const tekst = await r.text();
  if (!r.ok || /fail|error/i.test(tekst)) throw new Error('Update mislukt: ' + tekst.slice(0, 200));
  return { ok: true, tekst: tekst.slice(0, 200) };
}

// Een bestand op de module zelf zetten (bv. de Raspberry Pi).
async function stuurBestand(m, naam, inhoud) {
  return haal(m.adres, '/hub/bestand?naam=' + encodeURIComponent(naam), {
    methode: 'POST', body: inhoud, headers: { 'Content-Type': 'application/octet-stream' }, timeout: 60000,
  });
}

// Aansluitingen (regels "soort|pin|naam") naar een module met de Hub basis sturen
async function stuurAansluitingen(m, tekst) {
  const r = await fetch(url(m.adres, '/hub/aansluitingen'), {
    method: 'POST', body: new URLSearchParams({ data: tekst }), signal: AbortSignal.timeout(8000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('De module weigert: ' + (d.fout || r.status)), { code: 400 });
  return d;
}

// Een script (bv. .py) naar een module sturen die scripts kan draaien
async function stuurScript(m, naam, inhoud) {
  return haal(m.adres, '/hub/script?naam=' + encodeURIComponent(naam), {
    methode: 'POST', body: inhoud, headers: { 'Content-Type': 'application/octet-stream' }, timeout: 30000,
  });
}

async function scriptLog(m) { return haal(m.adres, '/hub/script', { timeout: 4000 }); }

module.exports = { probeer, kijk, functies, doe, update, stuurBestand, stuurAansluitingen, stuurScript, scriptLog, geldigeInfo };
