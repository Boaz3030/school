// Wifi van de computer waar de Hub op draait: kijken, wisselen en een eigen wifi (hotspot) maken.
//   Windows:             netsh (wisselen) en PowerShell (Mobiele hotspot)
//   Linux / Raspberry Pi: nmcli (NetworkManager)
//   Mac:                 networksetup (alleen wisselen; geen lijst en geen hotspot)
// HUB_WIFI=nep gebruikt een nep wifi, voor tests.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

function voerUit(cmd, args, timeout = 20000) {
  return new Promise(res => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (fout, stdout, stderr) =>
      res({ ok: !fout, uit: String(stdout || ''), fout: String(stderr || (fout && fout.message) || '') }));
  });
}

const wacht = ms => new Promise(r => setTimeout(r, ms));

// ================= Linux / Raspberry Pi (nmcli) =================

// nmcli -t scheidt met ":" en zet "\:" voor een dubbele punt in een naam
function nmVelden(regel) {
  const uit = [];
  let huidig = '';
  for (let i = 0; i < regel.length; i++) {
    if (regel[i] === '\\' && i + 1 < regel.length) { huidig += regel[++i]; continue; }
    if (regel[i] === ':') { uit.push(huidig); huidig = ''; continue; }
    huidig += regel[i];
  }
  uit.push(huidig);
  return uit;
}

const linux = {
  kan: { lijst: true, verbinden: true, hotspot: true },
  async status() {
    const r = await voerUit('nmcli', ['-t', '-f', 'ACTIVE,SSID', 'dev', 'wifi']);
    if (!r.ok) return { beschikbaar: false, netwerk: null };
    const actief = r.uit.split('\n').map(nmVelden).find(v => v[0] === 'yes');
    const hs = await voerUit('nmcli', ['-t', '-f', 'NAME,TYPE', 'connection', 'show', '--active']);
    const hotspot = hs.ok && hs.uit.split('\n').map(nmVelden).some(v => /^Hotspot/i.test(v[0]));
    return { beschikbaar: true, netwerk: actief ? actief[1] : null, hotspot };
  },
  async lijst() {
    const r = await voerUit('nmcli', ['-t', '-f', 'SSID,SIGNAL,SECURITY', 'dev', 'wifi', 'list', '--rescan', 'yes']);
    if (!r.ok) throw new Error('Wifi zoeken lukt niet: ' + r.fout.trim());
    return r.uit.split('\n').filter(Boolean).map(nmVelden)
      .map(v => ({ naam: v[0], sterkte: Number(v[1]) || 0, slot: !!v[2] && v[2] !== '--' }));
  },
  async verbind(naam, wachtwoord) {
    const args = ['dev', 'wifi', 'connect', naam];
    if (wachtwoord) args.push('password', wachtwoord);
    const r = await voerUit('nmcli', args, 45000);
    if (!r.ok) throw new Error('Verbinden lukt niet. Controleer naam en wachtwoord.');
  },
  async hotspot(aan, naam, wachtwoord) {
    if (!aan) { await voerUit('nmcli', ['connection', 'down', 'Hotspot']); return; }
    const r = await voerUit('nmcli', ['dev', 'wifi', 'hotspot', 'ssid', naam, 'password', wachtwoord], 30000);
    if (!r.ok) throw new Error('Eigen wifi maken lukt niet: ' + r.fout.trim());
  },
};

// ================= Windows (netsh en PowerShell) =================

function xml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function windowsProfiel(naam, wachtwoord) {
  const beveiliging = wachtwoord
    ? `<authEncryption><authentication>WPA2PSK</authentication><encryption>AES</encryption><useOneX>false</useOneX></authEncryption>
      <sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>${xml(wachtwoord)}</keyMaterial></sharedKey>`
    : '<authEncryption><authentication>open</authentication><encryption>none</encryption><useOneX>false</useOneX></authEncryption>';
  return `<?xml version="1.0"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">
  <name>${xml(naam)}</name>
  <SSIDConfig><SSID><name>${xml(naam)}</name></SSID></SSIDConfig>
  <connectionType>ESS</connectionType>
  <connectionMode>auto</connectionMode>
  <MSM><security>${beveiliging}</security></MSM>
</WLANProfile>`;
}

// Mobiele hotspot van Windows 10/11 aan of uit (via de Windows Runtime)
function hotspotScript(aan, naam, wachtwoord) {
  // PowerShell ziet ook ‘ ’ ‚ ‛ als aanhalingsteken: die allemaal verdubbelen
  const s = v => "'" + String(v).replace(/['\u2018\u2019\u201A\u201B]/g, t => t + t) + "'";
  return `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$m = [System.WindowsRuntimeSystemExtensions].GetMethods()
$taakOp = ($m | ? { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
$taakAc = ($m | ? { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
function WachtOp($op, $type) { $t = $taakOp.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }
function WachtAc($ac) { $t = $taakAc.Invoke($null, @($ac)); $t.Wait(-1) | Out-Null }
$profiel = [Windows.Networking.Connectivity.NetworkInformation,Windows.Networking.Connectivity,ContentType=WindowsRuntime]::GetInternetConnectionProfile()
if ($profiel -eq $null) { throw 'Geen internetverbinding om te delen. Windows maakt alleen een hotspot als de computer internet heeft (bv. via een kabel).' }
$tm = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager,Windows.Networking.NetworkOperators,ContentType=WindowsRuntime]::CreateFromConnectionProfile($profiel)
$type = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult]
if (${aan ? '$true' : '$false'}) {
  $cfg = $tm.GetCurrentAccessPointConfiguration()
  $cfg.Ssid = ${s(naam)}
  $cfg.Passphrase = ${s(wachtwoord)}
  WachtAc ($tm.ConfigureAccessPointAsync($cfg))
  $r = WachtOp ($tm.StartTetheringAsync()) $type
} else {
  $r = WachtOp ($tm.StopTetheringAsync()) $type
}
if ($r.Status -ne 'Success') { throw ('Windows zegt: ' + $r.Status + ' ' + $r.AdditionalErrorMessage) }
'ok'`;
}

const windows = {
  kan: { lijst: true, verbinden: true, hotspot: true },
  async status() {
    const r = await voerUit('netsh', ['wlan', 'show', 'interfaces']);
    if (!r.ok) return { beschikbaar: false, netwerk: null };
    const m = /^\s*SSID\s*:\s*(.+?)\s*$/m.exec(r.uit);          // "BSSID" past hier niet op
    const verbonden = /:\s*(connected|verbonden)\s*$/im.test(r.uit);
    const hs = await voerUit('powershell', ['-NoProfile', '-Command',
      "$p=[Windows.Networking.Connectivity.NetworkInformation,Windows.Networking.Connectivity,ContentType=WindowsRuntime]::GetInternetConnectionProfile(); if($p){[Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager,Windows.Networking.NetworkOperators,ContentType=WindowsRuntime]::CreateFromConnectionProfile($p).TetheringOperationalState}"], 10000);
    return { beschikbaar: true, netwerk: m && verbonden ? m[1] : null, hotspot: hs.ok && /^On\b/m.test(hs.uit.trim()) };
  },
  async lijst() {
    const r = await voerUit('netsh', ['wlan', 'show', 'networks', 'mode=bssid']);
    if (!r.ok) throw new Error('Wifi zoeken lukt niet. Staat de wifi van de computer aan?');
    const uit = [];
    let huidig = null;
    for (const regel of r.uit.split(/\r?\n/)) {
      const ssid = /^SSID\s+\d+\s*:\s*(.*)$/.exec(regel.trim());
      if (ssid) { huidig = { naam: ssid[1].trim(), sterkte: 0, slot: true }; if (huidig.naam) uit.push(huidig); continue; }
      if (!huidig) continue;
      const pct = /:\s*(\d+)%/.exec(regel);
      if (pct) huidig.sterkte = Math.max(huidig.sterkte, Number(pct[1]));
      if (/:\s*open\s*$/i.test(regel)) huidig.slot = false;
    }
    return uit;
  },
  async verbind(naam, wachtwoord) {
    const bestand = path.join(os.tmpdir(), `hub-wifi-${Date.now()}.xml`);
    fs.writeFileSync(bestand, windowsProfiel(naam, wachtwoord));
    try {
      const p = await voerUit('netsh', ['wlan', 'add', 'profile', `filename=${bestand}`, 'user=current']);
      if (!p.ok) throw new Error('Wifi profiel maken lukt niet: ' + (p.uit || p.fout).trim());
    } finally {
      fs.rmSync(bestand, { force: true });   // het wachtwoord niet laten slingeren
    }
    const r = await voerUit('netsh', ['wlan', 'connect', `name=${naam}`, `ssid=${naam}`]);
    if (!r.ok) throw new Error('Verbinden lukt niet: ' + (r.uit || r.fout).trim());
    // netsh wacht niet tot de verbinding er is: even kijken
    for (let i = 0; i < 20; i++) {
      await wacht(1000);
      const s = await windows.status();
      if (s.netwerk === naam) return;
    }
    throw new Error('Verbinden lukt niet. Controleer naam en wachtwoord.');
  },
  async hotspot(aan, naam, wachtwoord) {
    const r = await voerUit('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', hotspotScript(aan, naam, wachtwoord)], 40000);
    if (!r.ok) throw new Error('Eigen wifi ' + (aan ? 'maken' : 'stoppen') + ' lukt niet: ' + (r.fout || r.uit).trim().split('\n')[0]);
  },
};

// ================= Mac =================

async function macPoort() {
  const r = await voerUit('networksetup', ['-listallhardwareports']);
  const m = /Hardware Port: (?:Wi-Fi|AirPort)\s*\nDevice: (\S+)/.exec(r.uit);
  return m ? m[1] : 'en0';
}

const mac = {
  kan: { lijst: false, verbinden: true, hotspot: false },
  async status() {
    const r = await voerUit('networksetup', ['-getairportnetwork', await macPoort()]);
    const m = /:\s*(.+)$/.exec(r.uit.trim());
    return { beschikbaar: r.ok, netwerk: r.ok && m && !/not associated/i.test(r.uit) ? m[1] : null, hotspot: false };
  },
  async lijst() { throw new Error('Op een Mac kan de Hub geen lijst met netwerken maken. Typ de naam zelf.'); },
  async verbind(naam, wachtwoord) {
    const args = ['-setairportnetwork', await macPoort(), naam];
    if (wachtwoord) args.push(wachtwoord);
    const r = await voerUit('networksetup', args, 45000);
    if (!r.ok || /error|could not/i.test(r.uit)) throw new Error('Verbinden lukt niet. Controleer naam en wachtwoord.');
  },
  async hotspot() { throw new Error('Op een Mac kan de Hub geen eigen wifi maken. Gebruik Instellingen → Delen → Internetdeling.'); },
};

// ================= Nep (voor tests) =================

const nepStaat = { netwerk: 'Thuiswifi', hotspot: false, netten: [
  { naam: 'Thuiswifi', sterkte: 82, slot: true }, { naam: 'Buren 5G', sterkte: 40, slot: true },
  { naam: 'ESP-Lamp', sterkte: 70, slot: true }, { naam: 'Gast', sterkte: 55, slot: false }] };
const nep = {
  kan: { lijst: true, verbinden: true, hotspot: true },
  async status() { return { beschikbaar: true, netwerk: nepStaat.hotspot ? null : nepStaat.netwerk, hotspot: nepStaat.hotspot }; },
  async lijst() { await wacht(300); return nepStaat.netten; },
  async verbind(naam, wachtwoord) {
    await wacht(800);
    const n = nepStaat.netten.find(x => x.naam === naam);
    if (!n || (n.slot && wachtwoord !== 'goed123')) throw new Error('Verbinden lukt niet. Controleer naam en wachtwoord.');
    nepStaat.netwerk = naam; nepStaat.hotspot = false;
  },
  async hotspot(aan, naam) { await wacht(300); nepStaat.hotspot = aan; if (aan) nepStaat.hotspotNaam = naam; },
};

function kies() {
  if (process.env.HUB_WIFI === 'nep') return nep;
  if (process.platform === 'win32') return windows;
  if (process.platform === 'linux') return linux;
  if (process.platform === 'darwin') return mac;
  return { kan: { lijst: false, verbinden: false, hotspot: false },
    async status() { return { beschikbaar: false, netwerk: null }; },
    async lijst() { throw new Error('Niet mogelijk op dit systeem'); },
    async verbind() { throw new Error('Niet mogelijk op dit systeem'); },
    async hotspot() { throw new Error('Niet mogelijk op dit systeem'); } };
}

const wifi = kies();

// Wisselen duurt even; de pagina vraagt de toestand op, net als bij de ESP.
const toestand = { t: 'wacht', naam: '', fout: '' };

function begin(soort, werk, naam) {
  if (toestand.t === 'zoeken') throw Object.assign(new Error('De Hub is al bezig met de wifi'), { code: 409 });
  Object.assign(toestand, { t: 'zoeken', soort, naam, fout: '' });
  werk().then(() => { toestand.t = 'verbonden'; })
    .catch(e => { toestand.t = 'mislukt'; toestand.fout = e.message; });
}

function controleerNaam(naam) {
  if (typeof naam !== 'string' || !naam.trim() || naam.length > 32 || /[\x00-\x1f]/.test(naam)) {
    throw Object.assign(new Error('Ongeldige wifinaam (1 tot 32 tekens)'), { code: 400 });
  }
  return naam.trim();
}

module.exports = {
  kan: () => wifi.kan,
  status: () => wifi.status(),
  lijst: async () => {
    const netten = await wifi.lijst();
    const gezien = new Map();
    for (const n of netten) {
      if (!n.naam) continue;
      const oud = gezien.get(n.naam);
      if (!oud || n.sterkte > oud.sterkte) gezien.set(n.naam, n);
    }
    return [...gezien.values()].sort((a, b) => b.sterkte - a.sterkte);
  },
  verbind(naam, wachtwoord = '') {
    naam = controleerNaam(naam);
    if (wachtwoord && (wachtwoord.length < 8 || wachtwoord.length > 63)) {
      throw Object.assign(new Error('Een wifiwachtwoord heeft 8 tot 63 tekens'), { code: 400 });
    }
    begin('verbinden', () => wifi.verbind(naam, wachtwoord), naam);
  },
  hotspot(aan, naam, wachtwoord) {
    if (aan) {
      naam = controleerNaam(naam);
      if (typeof wachtwoord !== 'string' || wachtwoord.length < 8 || wachtwoord.length > 63) {
        throw Object.assign(new Error('Het wachtwoord van je eigen wifi heeft 8 tot 63 tekens'), { code: 400 });
      }
    }
    begin(aan ? 'hotspot' : 'hotspot-uit', () => wifi.hotspot(!!aan, naam, wachtwoord), aan ? naam : '');
  },
  toestand: () => ({ ...toestand }),
  _test: { nmVelden, windowsProfiel, nepStaat },
};
