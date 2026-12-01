// Het paneel: de bediening van een module als raster van onderdelen.
// De Hub maakt het paneel zelf uit de functies van de module.
// Gebruikt uit app.js: h, vraag, meld, emoji, doe, schuifBezig.
'use strict';

const geschiedenis = new Map();   // "module|functie" -> [{t, v}] voor grafieken

const SOORT_UITLEG = {
  knop: ['🔘', 'Knop', 'Doet iets als je erop drukt (ook eigen acties, bv. "Naar stand Pak").'],
  schakelaar: ['🔌', 'Schakelaar', 'Aan of uit, bv. een lamp, ventilator of zuignap.'],
  lamp: ['💡', 'Lampje', 'Laat zien of iets aan is.'],
  meter: ['⏱️', 'Meter', 'Een wijzer van min tot max, bv. temperatuur.'],
  getal: ['🔢', 'Getal', 'Een groot getal met eenheid.'],
  grafiek: ['📈', 'Grafiek', 'Hoe een waarde verandert.'],
  schuif: ['🎚️', 'Schuif', 'Een waarde instellen, bv. de hoogte van de arm.'],
  tekst: ['📝', 'Tekst', 'Een waarde als tekst.'],
  keuze: ['🔽', 'Keuze', 'Kies uit een lijst, bv. het gereedschap van de arm.'],
  kop: ['🏷️', 'Titel', 'Een kopje om je paneel in te delen.'],
};

function paneelVak(m) {
  const st = { paneel: null, functies: [], acties: [] };
  const raster = h('div', { class: 'paneel-raster' });
  const vak = h('div', { class: 'glas vak' }, h('h2', {}, 'Bediening'), raster);
  const tegels = new Map();   // onderdeel id -> { el, ververs }

  const functie = id => st.functies.find(f => f.id === id) || st.acties.find(a => a.id === id) || null;

  async function laad() {
    try {
      const r = await vraag('/api/modules/' + encodeURIComponent(m.id) + '/paneel');
      Object.assign(st, { paneel: r.paneel, functies: r.functies, acties: r.acties || [] });
      teken();
    } catch (e) { raster.replaceChildren(h('p', { class: 'zacht' }, e.message)); }
  }

  // ---------- Tekenen ----------
  function teken() {
    const p = st.paneel;
    tegels.clear();
    raster.replaceChildren(...p.onderdelen.map(o => tegel(o)));
    if (!p.onderdelen.length) raster.replaceChildren(h('p', { class: 'zacht' }, 'Deze module heeft nog niets om te bedienen.'));
    ververs(m);
  }

  function plek(el, o) {
    el.style.gridColumn = `${o.x + 1} / span ${o.w}`;
    el.style.gridRow = `${o.y + 1} / span ${o.h}`;
    el.style.setProperty('--h', o.h);
  }

  function tegel(o) {
    const f = o.functie ? functie(o.functie) : null;
    const el = h('div', { class: 'tegel soort-' + o.soort + (o.kleur ? ' kleur-' + o.kleur : '') });
    plek(el, o);
    const titel = (o.icoon || (f ? emoji(f) : SOORT_UITLEG[o.soort][0])) + ' ' + (o.titel || (f && f.naam) || SOORT_UITLEG[o.soort][1]);
    const inhoud = h('div', { class: 'tegel-inhoud' });
    let ververs = () => {};
    const waarde = w => (o.functie && w ? w[o.functie] : undefined);
    const bedien = () => m.online;

    if (o.functie && !f && o.soort !== 'kop') {
      inhoud.append(h('div', { class: 'klein fout' }, '⚠ Functie "' + o.functie + '" bestaat niet (meer)'));
    } else if (o.soort === 'knop') {
      const k = h('button', { class: 'pil groot' }, titel);
      k.onclick = () => { if (bedien()) doe(m, o.functie, o.waarde); };
      inhoud.append(k);
      ververs = () => { k.disabled = !bedien(); };
    } else if (o.soort === 'schakelaar') {
      const k = h('button', { class: 'wissel' }, h('span', { class: 'bolletje' }));
      const t = h('span', { class: 'tegel-titel' }, titel);
      k.onclick = () => {
        if (!bedien()) return;
        const aanzetten = !k.classList.contains('aan');
        if (aanzetten && f && f.bevestig && !confirm(f.bevestig)) return;   // bv. de laser: eerst de bril op
        doe(m, o.functie, aanzetten ? 1 : 0);
      };
      inhoud.append(t, k);
      ververs = w => { const aan = !!waarde(w); k.classList.toggle('aan', aan); k.disabled = !bedien(); };
    } else if (o.soort === 'lamp') {
      const bol = h('div', { class: 'bol' });
      inhoud.append(bol, h('div', { class: 'tegel-titel klein' }, titel));
      ververs = w => bol.classList.toggle('aan', !!waarde(w));
    } else if (o.soort === 'meter') {
      const min = o.min ?? (f && f.min) ?? 0, max = o.max ?? (f && f.max) ?? 100;
      const boog = h('div', { class: 'meter', html: '<svg viewBox="0 0 120 70"><path d="M10 64 A50 50 0 0 1 110 64" class="spoor"/><path d="M10 64 A50 50 0 0 1 110 64" class="vul" pathLength="100"/></svg>' });
      const getal = h('div', { class: 'meter-getal' }, '–');
      inhoud.append(h('div', { class: 'tegel-titel' }, titel), boog, getal);
      ververs = w => {
        const v = waarde(w);
        const deel = typeof v === 'number' ? Math.max(0, Math.min(1, (v - min) / ((max - min) || 1))) : 0;
        boog.querySelector('.vul').style.strokeDasharray = `${deel * 100} 100`;
        getal.textContent = typeof v === 'number' ? v + (o.eenheid ? ' ' + o.eenheid : '') : '–';
      };
    } else if (o.soort === 'getal') {
      const g = h('div', { class: 'groot-getal' }, '–');
      inhoud.append(h('div', { class: 'tegel-titel' }, titel), g);
      ververs = w => { const v = waarde(w); g.textContent = v === undefined || v === null ? '–' : v + (o.eenheid ? ' ' + o.eenheid : ''); };
    } else if (o.soort === 'grafiek') {
      const svg = h('div', { class: 'grafiek' });
      const laatste = h('span', { class: 'zacht klein' });
      inhoud.append(h('div', { class: 'tegel-titel' }, titel, ' ', laatste), svg);
      ververs = () => {
        const reeks = geschiedenis.get(m.id + '|' + o.functie) || [];
        if (reeks.length < 2) { svg.innerHTML = '<p class="zacht klein">Waarden verzamelen...</p>'; return; }
        const vs = reeks.map(r => r.v), lo = Math.min(...vs), hi = Math.max(...vs), d = hi - lo || 1;
        const punten = reeks.map((r, i) => `${(i / (reeks.length - 1)) * 100},${38 - ((r.v - lo) / d) * 34}`).join(' ');
        svg.innerHTML = `<svg viewBox="0 0 100 40" preserveAspectRatio="none"><polyline points="${punten}"/></svg>`;
        laatste.textContent = vs[vs.length - 1] + (o.eenheid ? ' ' + o.eenheid : '') + ` (${lo}–${hi})`;
      };
    } else if (o.soort === 'schuif') {
      const min = o.min ?? (f && f.min) ?? 0, max = o.max ?? (f && f.max) ?? 100, stap = o.stap ?? (f && f.stap) ?? 1;
      const s = h('input', { type: 'range', min, max, step: stap });
      const g = h('span', { class: 'schuif-getal' }, '–');
      s.oninput = () => { g.textContent = s.value + (o.eenheid ? ' ' + o.eenheid : ''); schuifBezig = Date.now(); };
      s.onchange = () => { if (bedien()) doe(m, o.functie, Number(s.value)); };
      inhoud.append(h('div', { class: 'schuif-kop' }, h('span', { class: 'tegel-titel' }, titel), g), s);
      ververs = w => {
        s.disabled = !bedien();
        if (Date.now() - schuifBezig < 3000) return;
        const v = waarde(w);
        if (typeof v === 'number') { s.value = v; g.textContent = v + (o.eenheid ? ' ' + o.eenheid : ''); }
      };
    } else if (o.soort === 'tekst') {
      const t = h('span', {}, '–');
      inhoud.append(h('span', { class: 'tegel-titel' }, titel), t);
      ververs = w => { const v = waarde(w); t.textContent = v === undefined || v === null ? '–' : typeof v === 'boolean' ? (v ? 'aan' : 'uit') : String(v); };
    } else if (o.soort === 'keuze') {
      const opties = (f && f.opties) || [];
      const sel = h('select', {}, opties.map(x => h('option', { value: x.waarde }, x.naam)));
      sel.onchange = async () => {
        if (!bedien()) return;
        await doe(m, o.functie, sel.value);
        laad();   // ander gereedschap = andere functies: het paneel opnieuw opbouwen
      };
      inhoud.classList.add('keuze-inhoud');
      inhoud.append(h('span', { class: 'tegel-titel' }, titel), sel);
      ververs = w => {
        sel.disabled = !bedien();
        const v = waarde(w);
        if (v !== undefined && document.activeElement !== sel) sel.value = v;
      };
    } else if (o.soort === 'kop') {
      inhoud.append(h('div', { class: 'tegel-kop' }, (o.icoon ? o.icoon + ' ' : '') + (o.titel || 'Titel')));
    }
    el.append(inhoud);

    tegels.set(o.id, { el, ververs });
    return el;
  }

  // Nieuwe waarden (elke 1,5 s): alleen de getallen bijwerken, niet alles opnieuw tekenen
  function ververs(mod) {
    if (mod) m = mod;
    for (const f of st.functies) {
      const v = (m.waarden || {})[f.id];
      if (typeof v !== 'number') continue;
      const sleutel = m.id + '|' + f.id;
      const reeks = geschiedenis.get(sleutel) || [];
      if (!reeks.length || Date.now() - reeks[reeks.length - 1].t > 1000) reeks.push({ t: Date.now(), v });
      if (reeks.length > 120) reeks.shift();
      geschiedenis.set(sleutel, reeks);
    }
    for (const t of tegels.values()) t.ververs(m.waarden || {});
  }

  vak.ververs = ververs;
  laad();
  return vak;
}
