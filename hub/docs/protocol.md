# Hub protocol (versie 1)

Zo vertelt een module aan de Hub wie hij is en wat hij kan. Elke module die dit spreekt,
verschijnt vanzelf in de Hub: een ESP, een Raspberry Pi, of later iets anders.

De School Hub gebruikt hiervan `/hub/info`, `/hub/waarden` en `/hub/doe`; de rest is voor modules die meer kunnen.

Alles gaat over gewone HTTP. Een LOGO! spreekt dit niet; die bedient de Hub via Modbus
(zie `hub/drivers/logo.js`).

## Gevonden worden

De module meldt zich via mDNS als dienst **`_hubmodule._tcp`**, met in de TXT gegevens
`id=<zijn id>`. Zo vindt de Hub hem ook als hij een ander IP adres krijgt.

Lukt mDNS niet (op schoolnetwerken is het vaak geblokkeerd), dan loopt de Hub het netwerk af:
hij vraagt op elk adres `/hub/info`, op poort 80 en 8080.

## `GET /hub/info`

```json
{
  "protocol": 1,
  "id": "esp-3c71bf",
  "naam": "Lamp ESP",
  "soort": "esp8266",
  "versie": "1.0",
  "netwerk": "Thuiswifi",
  "kan": { "update": "esp-ota", "bestanden": false },
  "functies": [
    { "id": "lamp", "naam": "Lamp", "type": "schakelaar" },
    { "id": "temp", "naam": "Temperatuur", "type": "sensor", "eenheid": "°C" }
  ]
}
```

- **id**: verandert nooit (bv. uit de chip). Daaraan herkent de Hub de module.
- **soort**: `esp8266`, `esp32`, `raspberry-pi`, of iets anders. Bepaalt het icoon.
- **netwerk**: de naam van de wifi waar hij op zit (leeg als hij alleen zijn eigen wifi heeft).
- **kan.update**: `"esp-ota"` als de Hub een `.bin` naar `/hub/update` mag sturen, anders `null`.
- **kan.bestanden**: `true` als de module bestanden aanneemt op `/hub/bestand`.
- **kan.scripts**: `"python"` als de module `.py` scripts draait (`/hub/script`). Een ESP met `kan.update = "esp-ota"`
  krijgt `.ino` scripts: de Hub compileert ze en stuurt de `.bin` naar `/hub/update`.
- **kan.aansluitingen**: `true` als je in de Hub kunt instellen wat er op de pinnen zit (`/hub/aansluitingen`).
  Dan staan in de info ook `aansluitingen` (`[{soort, pin, naam}]`) en `pinnen` (`[{pin, label, analoog}]`).
- **chip** (ESP): `ESP8266`, `ESP32`, `ESP32-S3`, ... De Hub kiest daarmee het bord om te compileren.

### Soorten functies (`type`)

| type | wat de Hub toont | waarde |
|---|---|---|
| `schakelaar` | AAN en UIT knop | `true` / `false` |
| `knop` | een knop om op te drukken | (geen) |
| `lamp` | een lampje, alleen bekijken | `true` / `false` |
| `sensor` | een groot getal met `eenheid` | getal |
| `tekst` | een stukje tekst | tekst |
| `schuif` | een schuif om een waarde in te stellen (`min`, `max`, `stap`, `eenheid`) | getal |

### Een eigen paneel voorstellen (mag)

Een module mag in `/hub/info` een veld `paneel` meesturen: `{ "onderdelen": [ ... ] }`. De Hub gebruikt dat
als startpaneel (anders maakt hij er zelf een). Elk onderdeel: `soort` (knop, schakelaar, lamp, meter, getal,
grafiek, schuif, tekst, kop), plaats `x`, `y` en maat `w`, `h` in een raster van 12 kolommen, `titel`,
`functie` (id), en naar keuze `waarde` (wat een knop meestuurt), `min`, `max`, `stap`, `eenheid`,
`kleur` (blauw, groen, rood, geel, paars, grijs) en `icoon` (een emoji). Je past het daarna aan in de Hub.
De Hub API: `GET/PUT/DELETE /api/modules/<id>/paneel` en `POST /api/modules/<id>/paneel/genereer`.

## `GET /hub/waarden`

De huidige waarde van elke functie, op id:

```json
{ "lamp": true, "temp": 21.5 }
```

## `POST /hub/doe?functie=<id>&waarde=<waarde>`

Zet een schakelaar (`waarde` is `1` of `0`) of drukt op een knop (geen waarde).
Antwoord: de nieuwe waarden, of 404 bij een onbekende functie.

## `POST /hub/update` (alleen als `kan.update` = `"esp-ota"`)

Een firmware bestand (`.bin`) als `multipart/form-data`, veld `firmware`.
Op een ESP8266 doet `ESP8266HTTPUpdateServer` dit; de ESP herstart daarna vanzelf.

## `POST /hub/bestand?naam=<bestandsnaam>` (alleen als `kan.bestanden` = `true`)

De inhoud van het bestand als body. De module bewaart het.

## `POST /hub/aansluitingen` (alleen als `kan.aansluitingen`)

Formulierveld `data` met één regel per aansluiting: `soort|pin|naam`, met soort `uitgang` (lamp, ventilator,
relais), `ingang` (knop naar GND) of `analoog` (0 tot 100 %). Antwoord: de nieuwe info.

## `POST /hub/script?naam=<x.py>` en `GET /hub/script` (alleen als `kan.scripts` = `"python"`)

Bewaart en start het script. Een regel `HUB naam=waarde` in de uitvoer wordt een functie in de Hub.
`GET` geeft `{naam, draait, log}`.

## Over de USB kabel (Hub basis)

115200 baud, regels met `\n`:

| De Hub stuurt | De module antwoordt |
|---|---|
| `HUB?` | `HUB:{...}` (dezelfde info als `/hub/info`, plus `ip`) |
| `HUBWIFI:{"naam":"...","ww":"..."}` | `HUBWIFI:BEZIG`, dan `HUBWIFI:OK <ip>` of `HUBWIFI:FOUT <reden>` |

Zonder Hub basis herkent de Hub een ESP via de bootloader (zoals esptool): SYNC en het chip register.

## Controle

De Hub vraagt elke 10 seconden `/hub/info` en `/hub/waarden`. Geen antwoord: de card wordt rood
met "Niet verbonden" en "Laatst gezien". De module blijft in de lijst. Komt hij terug, ook op een
ander adres, dan wordt hij weer groen.
