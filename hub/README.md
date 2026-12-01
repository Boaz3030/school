# School Hub

Eén pagina om je modules te vinden en te bedienen: een ESP, een Siemens LOGO! of een robotarm.
De Hub draait op je computer. Je opent hem in een eigen venster, of op je gsm.

## Wat kan hij?

- **Home:** al je modules als kaarten. Je ziet of ze verbonden zijn en wanneer ze laatst gezien zijn.
- **Wifi:** rechtsboven, het wifi icoon. Kies op welke wifi de computer van de Hub zit.
- **Module toevoegen:** zoeken op het netwerk, een IP adres invullen, of een module met een USB kabel.
- **Bedienen:** klik op een kaart. Je krijgt knoppen, schakelaars, schuiven en meters.

## 1. Installeren (één keer)

1. Installeer **Node.js**: ga naar https://nodejs.org en kies **LTS**.
2. Download deze map (de groene knop **Code**, dan **Download ZIP**) en pak hem uit.
3. Open de map `hub`.

## 2. Starten

- **Windows:** dubbelklik op **Hub.bat**. De eerste keer duurt het even.
  De Hub opent in een eigen venster.
- Wil je een icoon op je bureaublad? Dubbelklik één keer op **Snelkoppeling maken.bat**.
- **Stoppen:** dubbelklik op **Hub stoppen.bat**.
- **Mac of Linux:** `bash hub-app.sh`

De Hub staat op **http://localhost:8810**.
Op je gsm (op dezelfde wifi) gebruik je het adres dat de Hub toont, bijvoorbeeld `http://192.168.0.20:8810`.

## 3. Wifi kiezen

1. Klik rechtsboven op het **wifi icoon**.
2. Kies een netwerk en typ het wachtwoord.
3. Klik op **Verbinden**. Je ziet een groen ✓ als het gelukt is.

Zet je modules op **dezelfde wifi** als de Hub. Anders vindt de Hub ze niet.

## 4. Een module toevoegen

Klik op **+ Module toevoegen**. Er zijn drie manieren.

**Met een USB kabel (ESP of robotarm)**
1. Steek de module in de computer van de Hub.
2. Klik bij de module op **Bekijken**.
3. Een ESP: typ de wifi en het wachtwoord en klik op **Op de wifi zetten en toevoegen**.
   Daarna mag de kabel eruit.
4. Een robotarm (uArm Swift Pro): klik op **Toevoegen**. De arm blijft aan de kabel.

**Zoeken op het netwerk**
- De Hub zoekt vanzelf. Klik bij je module op **Toevoegen**.
- Een **LOGO!**: kies een sjabloon, bijvoorbeeld **Quizmaster**.

**Zelf een adres invullen**
- Werkt zoeken niet (op een schoolnetwerk kan dat)? Vul dan het IP adres in.

## Een ESP klaarmaken

Een ESP heeft eerst code nodig die met de Hub praat. Dat doe je met de **Arduino IDE**.

1. Installeer in de Arduino IDE het bordpakket **esp8266** (of **esp32**).
2. Kopieer de map `modules/hub-basis/HubModule` naar je map `Documenten/Arduino/libraries`.
3. Open `modules/hub-basis/voorbeelden/lamp/lamp.ino` en upload het.
4. Voeg de ESP toe met de USB kabel (zie hierboven).

Ook als voorbeeld: `voorbeelden/temperatuur` (temperatuur meten en een ventilator).

## De LOGO!

- In LOGO!Soft Comfort: **Extra → Ethernetverbindingen**, vink **Modbus toegang toestaan** aan en laad het programma opnieuw in de LOGO.
- Vul in de Hub het IP adres van de LOGO in en kies een sjabloon.
- Reageert de verkeerde lamp? Pas de adressen aan onder **LOGO instellingen**.

## Goed om te weten

- Iedereen op dezelfde wifi kan de Hub openen. Gebruik hem op een netwerk dat je vertrouwt.
- Je modules staan in de map `data`. Gooi die weg om opnieuw te beginnen.
- De robotarm: druk op **STOP** om alles meteen te laten stoppen. Gebruik de laser alleen met een laserbril.

## Voor wie verder wil

- `npm test` test alles met nep modules (geen echte apparaten nodig).
- Hoe een module met de Hub praat: `docs/protocol.md`.
