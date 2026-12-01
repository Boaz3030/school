// De pagina van de Hub: home (cards), module toevoegen, en het scherm van één module.
'use strict';

const app = document.getElementById('app');
let klok = null;          // de herhaling van het huidige scherm
let schermNummer = 0;     // om oude antwoorden te negeren na een wissel

// ================= Hulpjes =================

function h(tag, attrs, ...kinderen) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;      // alleen voor vaste iconen
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kind of kinderen.flat()) {
    if (kind === null || kind === undefined || kind === false) continue;
    el.append(kind instanceof Node ? kind : document.createTextNode(String(kind)));
  }
  return el;
}

async function vraag(pad, opties = {}) {
  const r = await fetch(pad, opties);
  let data = null;
  try { data = await r.json(); } catch { data = null; }
  if (!r.ok) throw new Error((data && data.fout) || 'Er ging iets mis (' + r.status + ')');
  return data;
}
const stuurJson = (pad, methode, body) =>
  vraag(pad, { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });

let meldKlok = null;
function meld(tekst, fout = false) {
  const m = document.getElementById('melding');
  m.textContent = tekst;
  m.className = 'melding toon' + (fout ? ' fout' : '');
  clearTimeout(meldKlok);
  meldKlok = setTimeout(() => { m.className = 'melding' + (fout ? ' fout' : ''); }, fout ? 5000 : 2600);
}

function tijd(iso) {
  if (!iso) return 'nog nooit';
  const d = new Date(iso);
  const nu = new Date();
  const uur = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === nu.toDateString()) return 'vandaag om ' + uur;
  return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) + ' om ' + uur;
}

const ICONEN = {
  esp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>',
  logo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h4M7 12h2M15 8v8M18 8v8"/></svg>',
  pi: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="14" r="6"/><path d="M8 4c1.5 0 3 1 4 3 1-2 2.5-3 4-3"/><circle cx="12" cy="14" r="1.5" fill="currentColor"/></svg>',
  arm: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21h8M8 21v-4l6-6 4 2"/><circle cx="14" cy="11" r="1.6"/><path d="M18 13l2-3M18 13l1 3"/></svg>',
  linux: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="M7 9l3 2-3 2M12 13h4M9 21h6"/></svg>',
  module: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="4" width="16" height="16" rx="4"/><circle cx="12" cy="12" r="3"/></svg>',
};
function iconSoort(soort) {
  if (!soort) return 'module';
  if (/esp|arduino|serieel|onbekend/i.test(soort)) return 'esp';
  if (/logo/i.test(soort)) return 'logo';
  if (/pi|raspberry/i.test(soort)) return 'pi';
  if (/jetson|linux/i.test(soort)) return 'linux';
  if (/uarm|arm/i.test(soort)) return 'arm';
  return 'module';
}
const icoon = soort => h('div', { class: 'icoon', html: ICONEN[iconSoort(soort)] });

const SOORTNAAM = { uarm: 'Robotarm (uArm, kabel)', esp8266: 'ESP8266', esp32: 'ESP32', logo: 'Siemens LOGO!', 'raspberry-pi': 'Raspberry Pi',
  jetson: 'NVIDIA Jetson', linux: 'Linux computer' };

// Een plaatje bij een functie, op naam en soort (lamp, ventilator, sensor...)
function emoji(f) {
  const n = (f.naam || '').toLowerCase();
  if (/lamp|licht|led/.test(n)) return f.type === 'sensor' ? '☀️' : '💡';
  if (/ventilator|fan|koel/.test(n)) return '🌀';
  if (/temp|graden/.test(n) || f.eenheid === '°C') return '🌡️';
  if (/vocht|humid/.test(n)) return '💧';
  if (/laser/.test(n)) return '🔴';
  if (/gereedschap/.test(n)) return '🧰';
  if (/pols/.test(n)) return '🔄';
  if (/programma/.test(n)) return '🤖';
  if (/^stop$/.test(n)) return '⛔';
  if (/zuig/.test(n)) return '🧲';
  if (/grijp/.test(n)) return '🤏';
  if (/pomp|water/.test(n)) return '🚰';
  if (/deur|raam/.test(n)) return '🚪';
  if (/beweg|pir/.test(n)) return '🏃';
  if (/zoemer|buzzer|alarm/.test(n)) return '🔔';
  if (/motor|servo/.test(n)) return '⚙️';
  if (/knop|kandidaat|quiz/.test(n) || f.type === 'knop') return '🔘';
  if (/relais|schakel|stopcontact/.test(n) || f.type === 'schakelaar') return '🔌';
  if (f.type === 'sensor') return '📈';
  if (f.type === 'schuif') return '🎚️';
  if (f.type === 'keuze') return '🔽';
  if (f.type === 'lamp') return '🟡';
  return '📝';
}
const soortNaam = s => SOORTNAAM[s] || s || 'module';

// ================= Home =================

function cardVoor(m) {
  const verbinding = m.online
    ? h('div', { class: 'regel' }, h('span', { class: 'stip ok' }), 'Verbonden met de Hub')
    : h('div', { class: 'regel' }, h('span', { class: 'stip weg' }), 'Niet verbonden');
  let wifi;
  if (m.online) {
    wifi = h('div', { class: 'regel' }, h('span', { class: 'stip ok' }),
      m.netwerk === 'netwerkkabel' ? 'Op het netwerk (kabel)' : m.netwerk === 'usb' ? '🔌 Via de USB kabel (' + m.adres.pad + '), geen wifi' : (m.netwerk ? 'Wifi: ' + m.netwerk : 'Op het netwerk'));
  } else {
    wifi = h('div', { class: 'regel' }, h('span', { class: 'stip' }), 'Laatst gezien: ' + tijd(m.laatstGezien));
  }
  const kort = (m.functies || []).filter(f => f.id !== 'i2c' && f.id !== 'aan' && f.id !== 'script').slice(0, 5).map(f => {
    const w = (m.waarden || {})[f.id];
    let waarde = '';
    if (m.online && f.type === 'sensor' && w !== undefined && w !== null) waarde = ' ' + w + (f.eenheid ? ' ' + f.eenheid : '');
    else if (m.online && (f.type === 'schakelaar' || f.type === 'lamp')) waarde = w ? ' aan' : ' uit';
    return h('span', { class: 'chip' + ((f.type === 'schakelaar' || f.type === 'lamp') && w && m.online ? ' aan' : '') }, emoji(f) + ' ' + f.naam + waarde);
  });
  return h('a', { class: 'glas card' + (m.online ? '' : ' offline'), href: '#/module/' + encodeURIComponent(m.id) },
    h('div', { class: 'kop' }, icoon(m.soort),
      h('div', {}, h('div', { class: 'naam' }, m.naam), h('div', { class: 'type' }, soortNaam(m.soort) + (m.chip && m.chip.toLowerCase() !== m.soort ? ' · ' + m.chip : '')))),
    verbinding, wifi,
    kort.length ? h('div', { class: 'chips' }, kort) : null);
}

async function home(nr) {
  app.replaceChildren(h('h1', {}, 'Mijn modules'), h('div', { class: 'zacht' }, h('span', { class: 'draai' }), ' Laden...'));
  const regel = h('div', {}, zoektOpRegel());   // "De Hub zoekt op: ..." (wordt niet elke 3 s opnieuw gevraagd)
  async function teken() {
    let lijst;
    try { lijst = await vraag('/api/modules'); } catch (e) { if (nr === schermNummer) meld(e.message, true); return; }
    if (nr !== schermNummer) return;
    if (!lijst.length) {
      app.replaceChildren(h('h1', {}, 'Mijn modules'), regel,
        h('div', { class: 'glas vak leeg' },
          h('h2', {}, 'Nog geen modules'),
          h('p', { class: 'zacht' }, 'Zet een ESP of LOGO aan op hetzelfde netwerk als de Hub, of sluit een module aan met een USB kabel. Voeg hem dan toe.'),
          h('a', { class: 'pil hoofd', href: '#/toevoegen' }, '+ Module toevoegen')));
      return;
    }
    const online = lijst.filter(m => m.online).length;
    app.replaceChildren(
      h('h1', {}, 'Mijn modules'),
      regel,
      h('p', { class: 'zacht' }, `${online} van ${lijst.length} verbonden`),
      h('div', { class: 'raster' }, lijst.map(cardVoor)));
  }
  await teken();
  if (nr !== schermNummer) return;   // intussen naar een ander scherm: niet blijven verversen
  const eigenKlok = klok = setInterval(() => { if (nr !== schermNummer) { clearInterval(eigenKlok); return; } teken(); }, 3000);
}

// ================= Module toevoegen =================

async function toevoegen(nr) {
  const resultaat = h('div', {});
  const zoekKnop = h('button', { class: 'pil hoofd', onclick: () => zoek() }, 'Opnieuw zoeken');

  async function voegToe(body, knop) {
    knop.disabled = true;
    knop.textContent = 'Toevoegen...';
    try {
      const m = await stuurJson('/api/modules', 'POST', body);
      meld(m.naam + ' is toegevoegd');
      location.hash = '#/module/' + encodeURIComponent(m.id);
    } catch (e) {
      meld(e.message, true);
      knop.disabled = false;
      knop.textContent = 'Toevoegen';
    }
  }

  function logoFormulier(host, sjablonen) {
    const naam = h('input', { value: 'Quizmaster', placeholder: 'Naam' });
    const sjabloon = h('select', {}, sjablonen.map(s => h('option', { value: s.sleutel },
      s.naam + (s.aantal ? ` (${s.aantal} functies)` : ' (zelf invullen)'))));
    sjabloon.onchange = () => { naam.value = sjabloon.selectedOptions[0].textContent.replace(/ \(.*$/, ''); };
    const knop = h('button', { class: 'pil hoofd' }, 'Toevoegen');
    knop.onclick = () => voegToe({ soort: 'logo', host: host.value !== undefined ? host.value.trim() : host, naam: naam.value, sjabloon: sjabloon.value }, knop);
    return { naam, sjabloon, knop };
  }

  let sjablonen = [];
  try { sjablonen = await vraag('/api/sjablonen'); } catch { sjablonen = [{ sleutel: 'leeg', naam: 'LOGO', aantal: 0 }]; }
  if (nr !== schermNummer) return;

  async function zoek() {
    zoekKnop.disabled = true;
    resultaat.replaceChildren(h('div', { class: 'glas vak' }, h('span', { class: 'draai' }),
      ' Het netwerk wordt doorzocht. Dit duurt ongeveer 10 seconden...'));
    let r;
    try { r = await vraag('/api/zoek'); } catch (e) { meld(e.message, true); zoekKnop.disabled = false; return; }
    if (nr !== schermNummer) return;
    zoekKnop.disabled = false;

    const items = r.kandidaten.map(k => {
      const knop = h('button', { class: 'pil hoofd klein' }, k.bekend ? 'Al toegevoegd' : 'Toevoegen');
      if (k.bekend) knop.disabled = true;
      const blok = h('div', { class: 'lijst-item' },
        h('div', { class: 'links' }, icoon(k.type),
          h('div', {},
            h('div', { class: 'naam' }, k.naam || k.id),
            h('div', { class: 'klein zacht' },
              soortNaam(k.type) + ' · ' + k.host + (k.port && k.port !== 80 && k.port !== 502 ? ':' + k.port : ''),
              k.functies && k.functies.length ? ' · kan: ' + k.functies.join(', ') : '',
              k.soort === 'logo' && !k.zeker ? ' · Modbus poort open, misschien geen LOGO' : ''))),
        knop);
      if (k.soort === 'http') {
        knop.onclick = () => voegToe({ soort: 'http', host: k.host, port: k.port }, knop);
        return blok;
      }
      // LOGO: eerst naam en sjabloon kiezen
      knop.onclick = () => {
        const f = logoFormulier(k.host, sjablonen);
        blok.replaceWith(h('div', { class: 'lijst-item', style: 'flex-direction:column;align-items:stretch' },
          h('div', { class: 'naam' }, 'LOGO op ' + k.host),
          h('p', { class: 'uitleg' }, 'Een LOGO kan niet zelf vertellen wat hij kan. Kies een sjabloon; je kunt de functies later aanpassen.'),
          h('div', { class: 'rij' }, h('div', {}, h('label', {}, 'Naam'), f.naam), h('div', {}, h('label', {}, 'Sjabloon'), f.sjabloon)),
          h('div', { class: 'knoppenrij' }, f.knop)));
      };
      return blok;
    });

    const blokken = [h('div', { class: 'glas vak' },
      h('h2', {}, 'Gevonden op het netwerk'),
      h('p', { class: 'uitleg' }, 'Doorzocht: ' + (r.netwerken.map(n => n.basis + '.x').join(', ') || 'geen netwerk gevonden')),
      items.length ? items : h('p', { class: 'zacht' }, 'Geen modules gevonden. Staat de module aan en op hetzelfde netwerk als de Hub?'))];

    if (r.wifi.length) {
      blokken.push(h('div', { class: 'glas vak' },
        h('h2', {}, 'Modules met hun eigen wifi'),
        h('p', { class: 'uitleg' },
          'Deze modules zijn nog niet met jouw netwerk verbonden. Verbind je gsm of laptop met hun wifi, open ',
          h('code', {}, 'http://192.168.4.1'),
          ', tik op het wifi icoon en kies het netwerk van de Hub. Daarna verschijnen ze hierboven.'),
        r.wifi.map(w => h('div', { class: 'lijst-item' }, h('div', { class: 'links' }, icoon('esp'), h('div', { class: 'naam' }, w.naam))))));
    }
    resultaat.replaceChildren(...blokken);
  }

  // handmatig toevoegen
  const hSoort = h('select', {}, h('option', { value: 'http' }, 'ESP of andere module'), h('option', { value: 'logo' }, 'Siemens LOGO!'));
  const hHost = h('input', { placeholder: 'bv. 192.168.0.42 of esp-lamp.local', autocapitalize: 'off' });
  const hPoort = h('input', { value: '80', inputmode: 'numeric' });
  const poortVak = h('div', {}, h('label', {}, 'Poort'), hPoort);
  const logoVak = h('div', { style: 'display:none' });
  const f = logoFormulier(hHost, sjablonen);
  logoVak.append(h('div', { class: 'rij' }, h('div', {}, h('label', {}, 'Naam'), f.naam), h('div', {}, h('label', {}, 'Sjabloon'), f.sjabloon)));
  const hKnop = h('button', { class: 'pil hoofd' }, 'Toevoegen');
  hKnop.onclick = () => {
    if (hSoort.value === 'logo') f.knop.onclick();
    else voegToe({ soort: 'http', host: hHost.value.trim(), port: Number(hPoort.value) || 80 }, hKnop);
  };
  hSoort.onchange = () => {
    const isLogo = hSoort.value === 'logo';
    logoVak.style.display = isLogo ? '' : 'none';
    poortVak.style.display = isLogo ? 'none' : '';
  };

  app.replaceChildren(
    h('a', { class: 'terug', href: '#/' }, '← Terug'),
    h('h1', {}, 'Module toevoegen'),
    kabelVak(nr),
    resultaat,
    h('div', { class: 'knoppenrij', style: 'margin:0 0 16px' }, zoekKnop),
    h('div', { class: 'glas vak' },
      h('h2', {}, 'Zelf een adres invullen'),
      h('p', { class: 'uitleg' }, 'Werkt het zoeken niet (op schoolnetwerken is dat soms geblokkeerd)? Vul dan het IP adres in.'),
      h('div', { class: 'rij' }, h('div', {}, h('label', {}, 'Soort'), hSoort), h('div', {}, h('label', {}, 'Adres'), hHost), poortVak),
      logoVak,
      h('div', { class: 'knoppenrij' }, hKnop)));
  zoek();
}


// ================= Modules met een USB kabel =================

function kabelVak(nr) {
  const lijst = h('div', {}, h('div', { class: 'zacht' }, h('span', { class: 'draai' }), ' USB poorten bekijken...'));
  const vak = h('div', { class: 'glas vak' },
    h('div', { class: 'kopregel' }, h('h2', { style: 'margin:0' }, 'Met een kabel aan deze computer'),
      h('button', { class: 'linkknop', onclick: () => laad() }, 'Opnieuw kijken')),
    lijst);

  function hulpBijGeenPoort() {
    return h('div', { class: 'uitleg' },
      h('p', {}, 'Geen module met een kabel gevonden. Zo los je dat op:'),
      h('ol', { class: 'stappen' },
        h('li', {}, 'Gebruik een USB kabel die ', h('b', {}, 'data'), ' kan versturen. Sommige kabels laden alleen op.'),
        h('li', {}, 'Windows: installeer het stuurprogramma voor je bord. Op het chipje naast de USB poort staat meestal ',
          h('b', {}, 'CH340'), ' (', h('a', { href: 'https://www.wch-ic.com/downloads/CH341SER_EXE.html', target: '_blank' }, 'download'), ') of ',
          h('b', {}, 'CP2102'), ' (', h('a', { href: 'https://www.silabs.com/developers/usb-to-uart-bridge-vcp-drivers', target: '_blank' }, 'download'), ').'),
        h('li', {}, 'Klik daarna op "Opnieuw kijken".')));
  }

  async function laad() {
    let r;
    try { r = await vraag('/api/usb'); } catch (e) { lijst.replaceChildren(h('p', { class: 'zacht' }, e.message)); return; }
    if (nr !== schermNummer) return;
    if (!r.poorten.length) { lijst.replaceChildren(hulpBijGeenPoort()); return; }
    lijst.replaceChildren(...r.poorten.map(p => {
      const knop = h('button', { class: 'pil hoofd klein' }, 'Bekijken');
      const item = h('div', { class: 'lijst-item' },
        h('div', { class: 'links' }, icoon(p.gok.soort),
          h('div', {}, h('div', { class: 'naam' }, p.gok.naam),
            h('div', { class: 'klein zacht' }, p.pad + (p.fabrikant ? ' · ' + p.fabrikant : '')))),
        knop);
      const plek = h('div', {}, item);
      knop.onclick = () => bekijk(p, plek);
      return plek;
    }));
  }

  async function bekijk(p, plek) {
    const paneel = h('div', { class: 'lijst-item kolom' });
    plek.replaceChildren(paneel);
    paneel.replaceChildren(h('div', { class: 'naam' }, p.gok.naam + ' · ' + p.pad),
      h('div', { class: 'regel' }, h('span', { class: 'draai' }), ' De Hub vraagt de module wat hij is. Dit duurt ongeveer 5 seconden...'));
    let r;
    try { r = await stuurJson('/api/usb/bekijk', 'POST', { pad: p.pad }); } catch (e) {
      paneel.replaceChildren(h('div', { class: 'naam' }, p.pad), h('p', { class: 'fout' }, e.message),
        h('button', { class: 'pil klein', onclick: () => bekijk(p, plek) }, 'Opnieuw proberen'));
      return;
    }
    if (nr !== schermNummer) return;
    if (r.hub) return toonHubModule(p, plek, paneel, r);
    if (r.kabel === 'uarm') return toonArm(p, plek, paneel, r);
    toonZonderHub(p, plek, paneel, r.chip);
  }

  // Een robotarm: alleen via de kabel
  function toonArm(p, plek, paneel, r) {
    const naam = h('input', { value: 'Robotarm', placeholder: 'Naam' });
    const knop = h('button', { class: 'pil hoofd' }, r.bekend ? 'Al toegevoegd: openen' : 'Toevoegen');
    knop.onclick = async () => {
      if (r.bekend) { location.hash = '#/module/' + encodeURIComponent(r.id); return; }
      knop.disabled = true;
      try { const m = await stuurJson('/api/usb/kabel', 'POST', { pad: p.pad, naam: naam.value }); meld(m.naam + ' is toegevoegd'); location.hash = '#/module/' + encodeURIComponent(m.id); }
      catch (e) { meld(e.message, true); knop.disabled = false; }
    };
    paneel.replaceChildren(
      h('div', { class: 'links' }, h('div', { class: 'icoon', html: ICONEN.arm }), h('div', {}, h('div', { class: 'naam' }, r.info.naam),
        h('div', { class: 'klein zacht' }, 'versie ' + (r.info.versie || '?') + ' · ' + p.pad))),
      h('p', { class: 'uitleg' }, '🔌 Alleen via de kabel: deze arm heeft geen wifi. Laat hem aan deze computer hangen; de Hub bestuurt hem via de kabel. ' +
        'Steek je hem later in een andere USB poort, dan vindt de Hub hem vanzelf terug.'),
      r.bekend ? null : h('div', {}, h('label', {}, 'Naam'), naam),
      h('div', { class: 'knoppenrij' }, knop));
  }

  // De module heeft de Hub basis al
  function toonHubModule(p, plek, paneel, r) {
    const i = r.info;
    const functies = (i.functies || []).filter(f => f.id !== 'i2c');
    const onderdelen = [
      h('div', { class: 'links' }, icoon(i.soort), h('div', {}, h('div', { class: 'naam' }, i.naam),
        h('div', { class: 'klein zacht' }, (i.chip || soortNaam(i.soort)) + ' · versie ' + i.versie + ' · ' + p.pad))),
      h('p', { class: 'uitleg' }, functies.length ? 'Kan: ' + functies.map(f => emoji(f) + ' ' + f.naam).join(', ')
        : 'Er is nog niets ingesteld op deze module.'),
    ];
    const i2c = (i.functies || []).find(f => f.id === 'i2c');
    if (i2c) onderdelen.push(h('p', { class: 'uitleg' }, '🔎 Hij heeft sensoren gevonden (I2C). Je ziet ze na het toevoegen.'));
    if (r.bekend) {
      onderdelen.push(h('div', { class: 'knoppenrij' }, h('a', { class: 'pil hoofd', href: '#/module/' + encodeURIComponent(i.id) }, 'Al toegevoegd: openen')));
    } else if (i.ip) {
      const knop = h('button', { class: 'pil hoofd' }, 'Toevoegen');
      knop.onclick = async () => {
        knop.disabled = true;
        try { const m = await stuurJson('/api/usb/toevoegen', 'POST', { pad: p.pad }); meld(m.naam + ' is toegevoegd'); location.hash = '#/module/' + encodeURIComponent(m.id); }
        catch (e) { meld(e.message, true); knop.disabled = false; }
      };
      onderdelen.push(h('p', { class: 'uitleg' }, 'Hij zit al op de wifi ' + (i.netwerk || '') + '.'), h('div', { class: 'knoppenrij' }, knop));
    } else {
      onderdelen.push(wifiFormulier(p, i.naam));
    }
    paneel.replaceChildren(...onderdelen);
  }

  // Wifi doorgeven via de kabel
  function wifiFormulier(p, standaardNaam) {
    const netwerk = h('input', { value: (wifiInfo && wifiInfo.status && wifiInfo.status.netwerk) || '', placeholder: 'Netwerknaam', autocapitalize: 'off' });
    const ww = h('input', { type: 'password', placeholder: 'Wachtwoord van de wifi' });
    const naam = h('input', { value: standaardNaam || 'Hub module', placeholder: 'Naam in de Hub' });
    const knop = h('button', { class: 'pil hoofd' }, 'Op de wifi zetten en toevoegen');
    const status = h('div', { class: 'status' });
    knop.onclick = async () => {
      if (!netwerk.value.trim()) { statusRegel(status, 'fout', 'Vul de naam van de wifi in.'); return; }
      knop.disabled = true;
      statusRegel(status, 'zoeken', 'De module verbindt met ' + netwerk.value.trim() + '. Dit duurt tot 30 seconden...');
      try {
        const m = await stuurJson('/api/usb/wifi', 'POST', { pad: p.pad, naam: netwerk.value.trim(), wachtwoord: ww.value, moduleNaam: naam.value });
        meld(m.naam + ' is toegevoegd');
        location.hash = '#/module/' + encodeURIComponent(m.id);
      } catch (e) { statusRegel(status, 'fout', e.message); knop.disabled = false; }
    };
    haalWifi().then(w => { if (!netwerk.value && w && w.status && w.status.netwerk) netwerk.value = w.status.netwerk; });
    return h('div', {},
      h('p', { class: 'uitleg' }, '📶 Kan via kabel én wifi. Hij zit nog niet op de wifi: de Hub geeft het wachtwoord door via de kabel. ' +
        'Daarna mag de kabel eruit. Kies het netwerk waar de Hub ook op zit.'),
      h('label', {}, 'Wifi'), netwerk, h('label', {}, 'Wachtwoord'), ww, h('label', {}, 'Naam van de module'), naam,
      h('div', { class: 'knoppenrij' }, knop), status);
  }

  // Er staat nog geen Hub basis op: uitleggen hoe je hem erop zet (met de Arduino IDE)
  function toonZonderHub(p, plek, paneel, chip) {
    let uitleg;
    if (p.gok.kan === 'kabel') uitleg = '🔌 Dit is een ' + p.gok.naam + ': die werkt alleen via de kabel. De Hub herkende er geen robotarm in.';
    else if (p.gok.kan === 'later' || p.gok.kan === 'netwerk') uitleg = 'Dit apparaat wordt in deze Hub niet ondersteund.';
    else uitleg = (chip ? 'Dit is een ' + chip.chip + '. ' : '') + 'Er staat nog geen Hub basis op. Zet die er eerst op met de Arduino IDE: ' +
      'bijvoorbeeld modules/hub-basis/voorbeelden/lamp (zie de README van de Hub). Klik daarna op "Opnieuw kijken".';
    paneel.replaceChildren(
      h('div', { class: 'links' }, icoon(p.gok.soort), h('div', {}, h('div', { class: 'naam' }, chip ? chip.chip : p.gok.naam), h('div', { class: 'klein zacht' }, p.pad))),
      h('p', { class: 'uitleg' }, uitleg),
      h('div', { class: 'knoppenrij' }, h('button', { class: 'pil', onclick: () => bekijk(p, plek) }, 'Opnieuw kijken')));
  }

  laad();
  return vak;
}

// ================= Eén module =================

let huidig = null;   // de module die nu open staat
let schuifBezig = 0;   // niet opnieuw tekenen terwijl je een schuif vasthoudt
let tekenOpnieuw = () => {};

async function doe(m, functie, waarde) {
  try {
    const r = await stuurJson('/api/modules/' + encodeURIComponent(m.id) + '/doe', 'POST', { functie, waarde });
    if (huidig && huidig.id === m.id) { huidig.waarden = r.waarden; huidig.online = r.online; tekenOpnieuw(); }
  } catch (e) { meld(e.message, true); }
}

function logoInstellingen(m, opnieuwLaden) {
  const host = h('input', { value: m.adres.host });
  const q = h('input', { value: m.instellingen.qStart, inputmode: 'numeric' });
  const mm = h('input', { value: m.instellingen.mStart, inputmode: 'numeric' });
  const i = h('input', { value: m.instellingen.iStart, inputmode: 'numeric' });
  const tbody = h('tbody', {});
  function rij(f) {
    const naam = h('input', { value: f.naam || '' });
    const soort = h('select', {}, ['lamp', 'knop', 'schakelaar'].map(s => h('option', { value: s, selected: s === f.soort }, s)));
    const adres = h('input', { value: f.adres || '', placeholder: 'Q1', style: 'width:80px' });
    const weg = h('button', { class: 'pil klein', onclick: () => tr.remove() }, '✕');
    const tr = h('tr', {}, h('td', {}, naam), h('td', {}, soort), h('td', {}, adres), h('td', {}, weg));
    tr.lees = () => ({ id: f.id, naam: naam.value, soort: soort.value, adres: adres.value, kleur: f.kleur });
    tbody.append(tr);
  }
  (m.logoFuncties || []).forEach(rij);
  const bewaar = h('button', { class: 'pil hoofd' }, 'Bewaren');
  bewaar.onclick = async () => {
    try {
      await stuurJson('/api/modules/' + encodeURIComponent(m.id), 'PATCH', {
        host: host.value.trim(),
        instellingen: { qStart: Number(q.value), mStart: Number(mm.value), iStart: Number(i.value) },
        functies: [...tbody.children].map(tr => tr.lees()),
      });
      meld('Bewaard');
      opnieuwLaden();
    } catch (e) { meld(e.message, true); }
  };
  return h('div', { class: 'glas vak' },
    h('h2', {}, 'LOGO instellingen'),
    h('p', { class: 'uitleg' }, 'Lamp = bekijken (I, Q of M). Knop = even aan en weer uit, zoals een drukknop (M). Schakelaar = aan of uit (M).'),
    h('label', {}, 'IP adres van de LOGO'), host,
    h('table', { class: 'tabel', style: 'margin-top:12px' },
      h('thead', {}, h('tr', {}, h('td', { class: 'klein zacht' }, 'Naam'), h('td', { class: 'klein zacht' }, 'Soort'), h('td', { class: 'klein zacht' }, 'Adres'), h('td', {}))),
      tbody),
    h('div', { class: 'knoppenrij' }, h('button', { class: 'pil klein', onclick: () => rij({ soort: 'lamp', adres: '' }) }, '+ Functie')),
    h('p', { class: 'uitleg', style: 'margin-top:16px' }, 'Modbus adressen (geteld vanaf 0). Siemens noemt Q1 8193 en M1 8257; hier is dat 8192 en 8256. Reageert de verkeerde lamp, tel er dan 1 bij op.'),
    h('div', { class: 'rij' }, h('div', {}, h('label', {}, 'Q1'), q), h('div', {}, h('label', {}, 'M1'), mm), h('div', {}, h('label', {}, 'I1'), i)),
    h('div', { class: 'knoppenrij' }, bewaar));
}

async function moduleScherm(nr, id) {
  app.replaceChildren(h('div', { class: 'zacht' }, h('span', { class: 'draai' }), ' Laden...'));
  let m;
  try { m = await vraag('/api/modules/' + encodeURIComponent(id)); } catch (e) {
    app.replaceChildren(h('a', { class: 'terug', href: '#/' }, '← Terug'), h('div', { class: 'glas vak' }, e.message));
    return;
  }
  if (nr !== schermNummer) return;
  huidig = m;

  const status = h('div', {});
  const bediening = paneelVak(m);   // het paneel (public/paneel.js)
  tekenOpnieuw = () => {
    status.replaceChildren(
      h('div', { class: 'regel' }, h('span', { class: 'stip ' + (m.online ? 'ok' : 'weg') }),
        m.online ? 'Verbonden met de Hub' : 'Niet verbonden' + (m.fout ? ' (' + m.fout + ')' : '')),
      h('div', { class: 'regel' }, h('span', { class: 'stip' + (m.online ? ' ok' : '') }),
        m.online ? (m.netwerk === 'netwerkkabel' ? 'Op het netwerk (kabel)' : m.netwerk === 'usb' ? '🔌 Via de USB kabel (' + m.adres.pad + '), geen wifi' : m.netwerk ? 'Wifi: ' + m.netwerk : 'Op het netwerk')
          : 'Laatst gezien: ' + tijd(m.laatstGezien)),
      h('div', { class: 'regel' }, (m.chip && m.chip !== soortNaam(m.soort) ? m.chip + ' · ' : '') + (m.adres.pad ? 'Kabel: ' + m.adres.pad : 'Adres: ' + m.adres.host + (m.adres.port && m.adres.port !== 80 && m.adres.port !== 502 ? ':' + m.adres.port : ''))
        + (m.versie ? ' · versie ' + m.versie : '')));
    bediening.ververs(m);
  };
  tekenOpnieuw();

  const naamVeld = h('input', { value: m.naam });
  const naamKnop = h('button', { class: 'pil' }, 'Naam bewaren');
  naamKnop.onclick = async () => {
    try { await stuurJson('/api/modules/' + encodeURIComponent(m.id), 'PATCH', { naam: naamVeld.value }); meld('Naam bewaard'); laadOpnieuw(); }
    catch (e) { meld(e.message, true); }
  };
  const verwijder = h('button', { class: 'pil rood' }, 'Module verwijderen');
  verwijder.onclick = async () => {
    if (!confirm(m.naam + ' uit de Hub verwijderen? De module zelf blijft werken.')) return;
    try { await vraag('/api/modules/' + encodeURIComponent(m.id), { method: 'DELETE' }); meld('Verwijderd'); location.hash = '#/'; }
    catch (e) { meld(e.message, true); }
  };
  const laadOpnieuw = () => { if (nr === schermNummer) toon(); };

  app.replaceChildren(...[
    h('a', { class: 'terug', href: '#/' }, '← Terug'),
    h('div', { class: 'glas vak' },
      h('div', { class: 'kop', style: 'display:flex;align-items:center;gap:14px;margin-bottom:8px' }, icoon(m.soort),
        h('div', {}, h('h1', { style: 'margin:0' }, m.naam), h('div', { class: 'type zacht klein' }, soortNaam(m.soort)))),
      status),
    bediening,
    m.soort === 'logo' ? logoInstellingen(m, laadOpnieuw) : null,
    h('div', { class: 'glas vak' }, h('h2', {}, 'Module'),
      h('label', {}, 'Naam in de Hub'), naamVeld,
      h('div', { class: 'knoppenrij' }, naamKnop, verwijder)),
  ].filter(Boolean));

  const eigenKlok = klok = setInterval(async () => {
    if (nr !== schermNummer) { clearInterval(eigenKlok); return; }   // nooit blijven doorlopen na een wissel
    try {
      const r = await vraag('/api/modules/' + encodeURIComponent(id) + '/waarden');
      if (nr !== schermNummer) return;
      m.online = r.online; m.fout = r.fout; m.waarden = r.waarden;
      if (r.online) m.laatstGezien = new Date().toISOString();
      if (Date.now() - schuifBezig > 3000) tekenOpnieuw();
    } catch { /* volgende keer weer */ }
  }, 1500);
}

// ================= Wifi van de Hub =================

let wifiInfo = null;   // laatst bekende wifi van de Hub

function wifiTekst(w) {
  if (!w) return 'onbekend';
  const s = w.status || {};
  const netten = (w.netwerken || []).map(n => n.basis + '.x').join(', ');
  if (s.hotspot) return 'eigen wifi' + (w.toestand && w.toestand.soort === 'hotspot' && w.toestand.naam ? ' "' + w.toestand.naam + '"' : '') + (netten ? ' (' + netten + ')' : '');
  if (s.netwerk) return s.netwerk + (netten ? ' (' + netten + ')' : '');
  return netten ? 'netwerk ' + netten : 'geen netwerk';
}

async function haalWifi() {
  try { wifiInfo = await vraag('/api/wifi'); } catch { /* laat de oude staan */ }
  return wifiInfo;
}

function zoektOpRegel() {
  const el = h('div', { class: 'zoekt-op' }, h('span', { class: 'draai' }), 'Wifi van de Hub bekijken...');
  const teken = w => el.replaceChildren(
    h('span', { class: 'stip ' + (w && ((w.status || {}).netwerk || (w.status || {}).hotspot || (w.netwerken || []).length) ? 'ok' : 'weg') }),
    'De Hub zoekt op: ' + wifiTekst(w),
    h('button', { class: 'linkknop', onclick: openWifi }, 'Wifi kiezen'));
  if (wifiInfo) teken(wifiInfo);
  haalWifi().then(teken);
  return el;
}

function statusRegel(el, soort, tekst) {
  el.replaceChildren();
  if (!soort) return;
  const a = soort === 'zoeken' ? h('span', { class: 'draai' }) : h('span', { class: 'statusicoon ' + soort }, soort === 'ok' ? '✓' : '✗');
  el.append(a, h('div', { class: soort === 'zoeken' ? '' : soort }, tekst));
}

let wifiPaneel = null;
function openWifi() {
  if (!wifiPaneel) wifiPaneel = maakWifiPaneel();
  wifiPaneel.open();
}

function maakWifiPaneel() {
  const huidig = h('div', { class: 'huidig' }, 'Wifi: onbekend');
  const netten = h('div', { class: 'netten' });
  const naam = h('input', { placeholder: 'Netwerknaam', autocomplete: 'off', autocapitalize: 'off' });
  const ww = h('input', { type: 'password', placeholder: 'Wachtwoord' });
  const verbind = h('button', { class: 'pil hoofd' }, 'Verbinden');
  const hsNaam = h('input', { value: 'Hub-wifi', autocomplete: 'off', autocapitalize: 'off' });
  const hsWw = h('input', { type: 'password', placeholder: 'Wachtwoord (minstens 8 tekens)' });
  const hsKnop = h('button', { class: 'pil' }, 'Eigen wifi aanzetten');
  const status = h('div', { class: 'status' });
  const lijstDeel = h('div', {});
  const hotspotDeel = h('div', {});
  let volgen = null;
  let hotspotAan = false;

  function toonHuidig(w) {
    if (!w) return;
    const s = w.status || {};
    const adressen = (w.netwerken || []).map(n => 'http://' + n.eigen + ':' + location.port).join(' of ');
    huidig.replaceChildren(...[
      h('div', {}, s.hotspot ? 'De Hub maakt zijn eigen wifi' : s.netwerk ? 'De Hub zit op: ' + s.netwerk : 'De Hub zit niet op een wifi'),
      adressen ? h('div', { class: 'zacht klein' }, 'Op je gsm: ' + adressen) : null,
      s.beschikbaar === false ? h('div', { class: 'zacht klein' }, 'Deze computer heeft geen wifi die de Hub kan bedienen.') : null,
    ].filter(Boolean));
    hotspotAan = !!s.hotspot;
    hsKnop.textContent = hotspotAan ? 'Eigen wifi uitzetten' : 'Eigen wifi aanzetten';
    hsKnop.className = 'pil' + (hotspotAan ? ' rood' : '');
    const kan = w.kan || {};
    lijstDeel.style.display = kan.lijst ? '' : 'none';
    verbind.disabled = !kan.verbinden;
    hotspotDeel.style.display = kan.hotspot ? '' : 'none';
  }

  async function zoekNetten() {
    netten.replaceChildren();
    statusRegel(status, 'zoeken', 'Netwerken zoeken...');
    try {
      const lijst = await vraag('/api/wifi/lijst');
      statusRegel(status);
      if (!lijst.length) netten.append(h('p', { class: 'zacht klein' }, 'Geen netwerken gevonden.'));
      for (const n of lijst) {
        const knop = h('button', { class: 'net' }, h('span', {}, n.naam),
          h('span', {}, (n.sterkte > 66 ? 'sterk' : n.sterkte > 33 ? 'goed' : 'zwak') + (n.slot ? ' 🔒' : '')));
        knop.onclick = () => {
          netten.querySelectorAll('.net').forEach(x => x.classList.remove('gekozen'));
          knop.classList.add('gekozen');
          naam.value = n.naam;
          ww.value = '';
          if (n.slot) ww.focus();
        };
        netten.append(knop);
      }
    } catch (e) { statusRegel(status, 'fout', e.message); }
  }

  function volg() {
    clearInterval(volgen);
    volgen = setInterval(async () => {
      let t;
      try { t = await vraag('/api/wifi/toestand'); } catch {
        clearInterval(volgen);
        verbind.disabled = false; hsKnop.disabled = false;
        statusRegel(status, 'fout', 'Contact met de Hub even kwijt. Dat is normaal als de Hub van wifi wisselt. ' +
          'Zet je gsm op hetzelfde netwerk als de Hub en open het adres dat in het venster van de Hub staat.');
        return;
      }
      if (t.t === 'zoeken') return;
      clearInterval(volgen);
      verbind.disabled = false; hsKnop.disabled = false;
      wifiInfo = { ...(wifiInfo || {}), status: t.status, toestand: t, netwerken: t.netwerken };
      toonHuidig(wifiInfo);
      if (t.t === 'mislukt') { statusRegel(status, 'fout', t.fout || 'Het lukte niet.'); return; }
      const adres = (t.netwerken || []).map(n => 'http://' + n.eigen + ':' + location.port).join(' of ');
      if (t.soort === 'verbinden') statusRegel(status, 'ok', 'De Hub zit nu op ' + t.naam + '. Zet je gsm ook op ' + t.naam + (adres ? ' en open ' + adres : '') + '.');
      else if (t.soort === 'hotspot') statusRegel(status, 'ok', 'Eigen wifi "' + t.naam + '" staat aan. Zet je modules en je gsm op die wifi' + (adres ? ' en open ' + adres : '') + '.');
      else statusRegel(status, 'ok', 'Eigen wifi staat uit.');
      if (location.hash === '' || location.hash === '#/') toon();
    }, 1000);
  }

  verbind.onclick = async () => {
    if (!naam.value.trim()) { statusRegel(status, 'fout', 'Kies eerst een netwerk.'); return; }
    verbind.disabled = true;
    statusRegel(status, 'zoeken', 'Verbinden met ' + naam.value.trim() + '...');
    try {
      await stuurJson('/api/wifi/verbind', 'POST', { naam: naam.value.trim(), wachtwoord: ww.value });
      ww.value = '';
      volg();
    } catch (e) { verbind.disabled = false; statusRegel(status, 'fout', e.message); }
  };

  hsKnop.onclick = async () => {
    const aan = !hotspotAan;
    if (aan && hsWw.value.length < 8) { statusRegel(status, 'fout', 'Kies een wachtwoord van minstens 8 tekens.'); return; }
    if (!aan && !confirm('Eigen wifi uitzetten? Modules en gsm\'s op die wifi verliezen dan de verbinding.')) return;
    hsKnop.disabled = true;
    statusRegel(status, 'zoeken', aan ? 'Eigen wifi "' + hsNaam.value.trim() + '" aanzetten...' : 'Eigen wifi uitzetten...');
    try {
      await stuurJson('/api/wifi/hotspot', 'POST', { aan, naam: hsNaam.value.trim(), wachtwoord: hsWw.value });
      volg();
    } catch (e) { hsKnop.disabled = false; statusRegel(status, 'fout', e.message); }
  };

  lijstDeel.append(
    h('div', { class: 'kopregel' }, h('span', {}, 'Kies een netwerk voor de Hub'), h('button', { class: 'linkknop', onclick: zoekNetten }, 'Opnieuw zoeken')),
    netten);
  hotspotDeel.append(
    h('div', { class: 'scheiding' }),
    h('h2', {}, 'Eigen wifi maken'),
    h('p', { class: 'uitleg' }, 'De computer van de Hub maakt dan zelf een wifi. Zet je modules en je gsm op die wifi, dan vindt de Hub ze daar.'),
    h('label', {}, 'Naam'), hsNaam,
    h('label', {}, 'Wachtwoord'), hsWw,
    hsKnop);

  const achter = h('div', { class: 'achter' },
    h('div', { class: 'paneel' },
      h('div', { class: 'kop' }, h('h2', {}, 'Wifi van de Hub'), h('button', { class: 'sluit', 'aria-label': 'Sluiten', onclick: () => achter.classList.remove('open') }, '✕')),
      huidig,
      lijstDeel,
      naam, ww, verbind,
      h('p', { class: 'uitleg klein', style: 'margin-top:10px' }, 'Let op: wisselt de Hub van wifi, dan verliest je gsm even de verbinding. Zet je gsm daarna op hetzelfde netwerk.'),
      hotspotDeel,
      status));
  achter.addEventListener('click', e => { if (e.target === achter) achter.classList.remove('open'); });
  document.body.append(achter);

  return {
    async open() {
      achter.classList.add('open');
      statusRegel(status);
      toonHuidig(wifiInfo);
      const w = await haalWifi();
      toonHuidig(w);
      if (w && w.kan && w.kan.lijst) zoekNetten();
    },
  };
}

document.getElementById('wifiKnop').addEventListener('click', openWifi);


// ================= Wisselen tussen schermen =================

function toon() {
  clearInterval(klok);
  huidig = null;
  const nr = ++schermNummer;
  const pad = location.hash.replace(/^#/, '') || '/';
  document.getElementById('toevoegenKnop').style.visibility = pad === '/toevoegen' ? 'hidden' : 'visible';
  window.scrollTo(0, 0);
  if (pad === '/toevoegen') return toevoegen(nr);
  const r = /^\/module\/(.+)$/.exec(pad);
  if (r) return moduleScherm(nr, decodeURIComponent(r[1]));
  return home(nr);
}
window.addEventListener('hashchange', toon);
toon();
