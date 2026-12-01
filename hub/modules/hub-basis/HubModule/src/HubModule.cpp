// HubModule: zie HubModule.h voor uitleg. Protocol: docs/protocol.md in de Hub.
#include "HubModule.h"

#include <vector>
#include <cmath>
#include <Wire.h>
#include <LittleFS.h>

#if defined(ESP8266)
  #include <ESP8266WiFi.h>
  #include <ESP8266WebServer.h>
  #include <ESP8266mDNS.h>
  #include <ESP8266HTTPUpdateServer.h>
  typedef ESP8266WebServer HubWebServer;
  typedef ESP8266HTTPUpdateServer HubUpdater;
  static const int ANALOOG_MAX = 1023;
#elif defined(ESP32)
  #include <WiFi.h>
  #include <WebServer.h>
  #include <ESPmDNS.h>
  #include <HTTPUpdateServer.h>
  typedef WebServer HubWebServer;
  typedef HTTPUpdateServer HubUpdater;
  static const int ANALOOG_MAX = 4095;
#else
  #error "HubModule werkt op een ESP8266 of ESP32"
#endif

namespace {

struct Functie {
  String id, naam, type, eenheid;
  int decimalen = 1;
  std::function<void(bool)> zet;
  std::function<bool()> leesAan;
  std::function<float()> leesGetal;
  std::function<String()> leesTekst;
  std::function<void()> druk;
};

// Een aansluiting die in de Hub is ingesteld: soort "uitgang", "ingang" of "analoog"
struct Aansluiting {
  String soort, naam;
  int pin = -1;
  bool aan = false;
};

HubWebServer server(80);
HubUpdater updater;
std::vector<Functie> functies;
std::vector<Aansluiting> aansluitingen;
String moduleNaam = "ESP";
String moduleVersie = "1.0";
String moduleId;
String i2cGevonden;
String serieelBuffer;
bool apAan = false;
bool i2cAan = false;              // sensoren zoeken: alleen als het script dat wil (zoekSensoren)
unsigned long volgendePoging = 0;  // eigen wifi aan: wanneer we het netwerk weer even proberen
unsigned long pogingTot = 0;
bool fsOk = false;
unsigned long wegSinds = 0;
const char* AP_WACHTWOORD = "hub12345";
const char* BESTAND = "/aansluitingen.txt";

// ---------- Chip en pinnen ----------

const char* chipNaam() {
#if defined(ESP8266)
  return "ESP8266";
#elif defined(CONFIG_IDF_TARGET_ESP32S2)
  return "ESP32-S2";
#elif defined(CONFIG_IDF_TARGET_ESP32S3)
  return "ESP32-S3";
#elif defined(CONFIG_IDF_TARGET_ESP32C3)
  return "ESP32-C3";
#elif defined(CONFIG_IDF_TARGET_ESP32C6)
  return "ESP32-C6";
#else
  return "ESP32";
#endif
}

struct Pin { int nummer; const char* label; bool analoog; };

#if defined(ESP8266)
const Pin PINNEN[] = { {16, "D0", false}, {5, "D1", false}, {4, "D2", false}, {14, "D5", false},
                       {12, "D6", false}, {13, "D7", false}, {15, "D8", false}, {17, "A0", true} };
#elif defined(CONFIG_IDF_TARGET_ESP32)
const Pin PINNEN[] = { {2, "GPIO2", false}, {4, "GPIO4", false}, {5, "GPIO5", false}, {13, "GPIO13", false},
                       {14, "GPIO14", false}, {16, "GPIO16", false}, {17, "GPIO17", false}, {18, "GPIO18", false},
                       {19, "GPIO19", false}, {21, "GPIO21", false}, {22, "GPIO22", false}, {23, "GPIO23", false},
                       {25, "GPIO25", false}, {26, "GPIO26", false}, {27, "GPIO27", false}, {32, "GPIO32", true},
                       {33, "GPIO33", true}, {34, "GPIO34 (alleen ingang)", true}, {35, "GPIO35 (alleen ingang)", true},
                       {36, "GPIO36 (alleen ingang)", true}, {39, "GPIO39 (alleen ingang)", true} };
#elif defined(CONFIG_IDF_TARGET_ESP32C3)
const Pin PINNEN[] = { {0, "GPIO0", true}, {1, "GPIO1", true}, {2, "GPIO2", true}, {3, "GPIO3", true},
                       {4, "GPIO4", true}, {5, "GPIO5", false}, {6, "GPIO6", false}, {7, "GPIO7", false},
                       {8, "GPIO8", false}, {10, "GPIO10", false} };
#elif defined(CONFIG_IDF_TARGET_ESP32C6)
// GPIO12/13 zijn de USB lijnen, GPIO8/9 zijn opstartpinnen: niet in de lijst
const Pin PINNEN[] = { {0, "GPIO0", true}, {1, "GPIO1", true}, {2, "GPIO2", true}, {3, "GPIO3", true},
                       {4, "GPIO4", true}, {5, "GPIO5", true}, {6, "GPIO6", true}, {7, "GPIO7", false},
                       {10, "GPIO10", false}, {11, "GPIO11", false}, {15, "GPIO15", false}, {18, "GPIO18", false},
                       {19, "GPIO19", false}, {20, "GPIO20", false}, {21, "GPIO21", false}, {22, "GPIO22", false},
                       {23, "GPIO23", false} };
#else
const Pin PINNEN[] = { {1, "GPIO1", true}, {2, "GPIO2", true}, {3, "GPIO3", true}, {4, "GPIO4", true},
                       {5, "GPIO5", true}, {6, "GPIO6", true}, {7, "GPIO7", true}, {8, "GPIO8", true},
                       {9, "GPIO9", true}, {10, "GPIO10", true}, {11, "GPIO11", false}, {12, "GPIO12", false},
                       {13, "GPIO13", false}, {14, "GPIO14", false}, {15, "GPIO15", false}, {16, "GPIO16", false},
                       {17, "GPIO17", false}, {18, "GPIO18", false}, {21, "GPIO21", false} };
#endif
const int AANTAL_PINNEN = sizeof(PINNEN) / sizeof(PINNEN[0]);

const Pin* zoekPin(int nummer) {
  for (int i = 0; i < AANTAL_PINNEN; i++) if (PINNEN[i].nummer == nummer) return &PINNEN[i];
  return nullptr;
}

int analoogPin(int nummer) {
#if defined(ESP8266)
  (void)nummer;
  return A0;
#else
  return nummer;
#endif
}

// ---------- Tekst en JSON ----------

String json(const String& s) {
  String r = "\"";
  for (unsigned int i = 0; i < s.length(); i++) {
    char c = s[i];
    if (c == '"' || c == '\\') { r += '\\'; r += c; }
    else if ((uint8_t)c >= 0x20) r += c;
  }
  return r + "\"";
}

// Haalt een tekstveld uit een klein JSON object, bv. {"naam":"Thuis","ww":"geheim"}
String jsonVeld(const String& s, const char* sleutel) {
  String zoek = String("\"") + sleutel + "\"";
  int i = s.indexOf(zoek);
  if (i < 0) return "";
  i = s.indexOf(':', i + zoek.length());
  if (i < 0) return "";
  i = s.indexOf('"', i);
  if (i < 0) return "";
  String uit;
  for (unsigned int j = i + 1; j < s.length(); j++) {
    char c = s[j];
    if (c == '\\' && j + 1 < s.length()) { uit += s[++j]; continue; }
    if (c == '"') break;
    uit += c;
  }
  return uit;
}

String htmlTekst(const String& s) {
  String r;
  for (unsigned int i = 0; i < s.length(); i++) {
    char c = s[i];
    if (c == '<') r += "&lt;"; else if (c == '>') r += "&gt;"; else if (c == '&') r += "&amp;"; else if (c == '"') r += "&quot;"; else r += c;
  }
  return r;
}

String getal(float w, int decimalen) {
  if (std::isnan(w) || std::isinf(w)) return "null";
  return String(w, decimalen);
}

// ---------- I2C sensoren zoeken ----------

const char* i2cNaam(uint8_t a) {
  switch (a) {
    case 0x76: case 0x77: return "BME280/BMP280 (temperatuur, luchtdruk)";
    case 0x44: case 0x45: return "SHT3x (temperatuur, vocht)";
    case 0x38: return "AHT10/AHT20 (temperatuur, vocht)";
    case 0x23: case 0x5C: return "BH1750 (licht)";
    case 0x3C: case 0x3D: return "OLED scherm";
    case 0x27: case 0x3F: return "LCD scherm (I2C)";
    case 0x68: case 0x69: return "MPU6050 (beweging) of klokmodule";
    case 0x48: case 0x49: return "ADS1115 of temperatuursensor";
    case 0x40: return "INA219 (stroom) of HTU21 (vocht)";
    case 0x29: return "VL53L0X (afstand)";
    case 0x5A: return "MLX90614 (temperatuur op afstand)";
    case 0x57: return "MAX30102 (hartslag)";
    default: return nullptr;
  }
}

bool pinInGebruik(int pin) {
  for (auto& a : aansluitingen) if (a.pin == pin) return true;
  return false;
}

void zoekI2c() {
  i2cGevonden = "";
  if (!i2cAan) return;               // anders neemt Wire de pinnen van je eigen script over (SDA/SCL)
  if (pinInGebruik(SDA) || pinInGebruik(SCL)) return;   // niet storen wat daar is aangesloten
  Wire.begin();
  for (uint8_t a = 0x08; a < 0x78; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) {
      const char* n = i2cNaam(a);
      if (i2cGevonden.length()) i2cGevonden += ", ";
      i2cGevonden += n ? String(n) : String("onbekend apparaat");
      i2cGevonden += " op 0x" + String(a, HEX);
    }
  }
  if (i2cGevonden.length()) {
    Serial.print("I2C gevonden: ");
    Serial.println(i2cGevonden);
  }
}

// ---------- Aansluitingen bewaren ----------

void pasAansluitingenToe() {
  for (auto& a : aansluitingen) {
    if (a.soort == "uitgang") { pinMode(a.pin, OUTPUT); digitalWrite(a.pin, a.aan ? HIGH : LOW); }
    else if (a.soort == "ingang") pinMode(a.pin, INPUT_PULLUP);
  }
}

// Regels: soort|pin|naam
bool leesAansluitingen(const String& tekst, std::vector<Aansluiting>& uit, String& fout) {
  uit.clear();
  int start = 0;
  while (start < (int)tekst.length()) {
    int eind = tekst.indexOf('\n', start);
    if (eind < 0) eind = tekst.length();
    String regel = tekst.substring(start, eind);
    regel.trim();
    start = eind + 1;
    if (!regel.length()) continue;
    int s1 = regel.indexOf('|'), s2 = regel.indexOf('|', s1 + 1);
    if (s1 < 0 || s2 < 0) { fout = "regel klopt niet: " + regel; return false; }
    Aansluiting a;
    a.soort = regel.substring(0, s1);
    a.pin = regel.substring(s1 + 1, s2).toInt();
    a.naam = regel.substring(s2 + 1);
    const Pin* p = zoekPin(a.pin);
    if (!p) { fout = "pin " + String(a.pin) + " kan niet op deze chip"; return false; }
    if (a.soort != "uitgang" && a.soort != "ingang" && a.soort != "analoog") { fout = "onbekende soort " + a.soort; return false; }
    if (a.soort == "analoog" && !p->analoog) { fout = String(p->label) + " kan niet analoog lezen"; return false; }
#if defined(ESP8266)
    if (a.soort == "ingang" && a.pin == 16) { fout = "D0 heeft geen pull-up: kies een andere pin voor een knop"; return false; }
#elif defined(CONFIG_IDF_TARGET_ESP32)
    if (a.soort == "ingang" && a.pin >= 34) { fout = String(p->label) + " heeft geen pull-up: kies een andere pin voor een knop"; return false; }
#endif
#if defined(ESP8266)
    if (a.soort != "analoog" && a.pin == 17) { fout = "A0 kan alleen analoog"; return false; }
#endif
    for (auto& b : uit) if (b.pin == a.pin) { fout = String(p->label) + " staat er twee keer in"; return false; }
    if (!a.naam.length()) a.naam = p->label;
    uit.push_back(a);
  }
  return true;
}

void laadAansluitingen() {
  if (!fsOk || !LittleFS.exists(BESTAND)) return;
  File f = LittleFS.open(BESTAND, "r");
  if (!f) return;
  String tekst = f.readString();
  f.close();
  String fout;
  if (!leesAansluitingen(tekst, aansluitingen, fout)) aansluitingen.clear();
}

bool bewaarAansluitingen(const String& tekst) {
  if (!fsOk) return false;
  File f = LittleFS.open(BESTAND, "w");
  if (!f) return false;
  f.print(tekst);
  f.close();
  return true;
}

// ---------- Wat de Hub te zien krijgt ----------

String functiesJson() {
  String j = "[";
  bool eerste = true;
  auto voeg = [&](const String& stuk) { if (!eerste) j += ","; eerste = false; j += stuk; };
  for (auto& f : functies) {
    String s = "{\"id\":" + json(f.id) + ",\"naam\":" + json(f.naam) + ",\"type\":" + json(f.type);
    if (f.eenheid.length()) s += ",\"eenheid\":" + json(f.eenheid);
    voeg(s + "}");
  }
  for (auto& a : aansluitingen) {
    String type = a.soort == "uitgang" ? "schakelaar" : a.soort == "ingang" ? "lamp" : "sensor";
    String s = "{\"id\":\"pin" + String(a.pin) + "\",\"naam\":" + json(a.naam) + ",\"type\":\"" + type + "\"";
    if (a.soort == "analoog") s += ",\"eenheid\":\"%\"";
    voeg(s + ",\"aansluiting\":true}");
  }
  if (i2cGevonden.length()) voeg("{\"id\":\"i2c\",\"naam\":\"Gevonden sensoren (I2C)\",\"type\":\"tekst\"}");
  return j + "]";
}

String infoJson() {
  String pinnen = "[";
  for (int i = 0; i < AANTAL_PINNEN; i++) {
    if (i) pinnen += ",";
    pinnen += "{\"pin\":" + String(PINNEN[i].nummer) + ",\"label\":" + json(PINNEN[i].label) +
              ",\"analoog\":" + String(PINNEN[i].analoog ? "true" : "false") + "}";
  }
  pinnen += "]";
  String aans = "[";
  for (unsigned int i = 0; i < aansluitingen.size(); i++) {
    if (i) aans += ",";
    aans += "{\"soort\":" + json(aansluitingen[i].soort) + ",\"pin\":" + String(aansluitingen[i].pin) +
            ",\"naam\":" + json(aansluitingen[i].naam) + "}";
  }
  aans += "]";
  bool verbonden = WiFi.status() == WL_CONNECTED;
  return "{\"protocol\":1,\"id\":" + json(moduleId) + ",\"naam\":" + json(moduleNaam) +
         ",\"soort\":\"" + String(strncmp(chipNaam(), "ESP32", 5) == 0 ? "esp32" : "esp8266") + "\"" +
         ",\"chip\":" + json(chipNaam()) + ",\"versie\":" + json(moduleVersie) +
         ",\"netwerk\":" + json(verbonden ? WiFi.SSID() : String("")) +
         ",\"ip\":" + json(verbonden ? WiFi.localIP().toString() : String("")) +
         ",\"kan\":{\"update\":\"esp-ota\",\"bestanden\":false,\"aansluitingen\":true}" +
         ",\"functies\":" + functiesJson() + ",\"aansluitingen\":" + aans + ",\"pinnen\":" + pinnen + "}";
}

String waardenJson() {
  String j = "{";
  bool eerste = true;
  auto voeg = [&](const String& sleutel, const String& waarde) {
    if (!eerste) j += ",";
    eerste = false;
    j += json(sleutel) + ":" + waarde;
  };
  for (auto& f : functies) {
    if (f.type == "schakelaar" || f.type == "lamp") voeg(f.id, f.leesAan && f.leesAan() ? "true" : "false");
    else if (f.type == "sensor") voeg(f.id, f.leesGetal ? getal(f.leesGetal(), f.decimalen) : "null");
    else if (f.type == "tekst") voeg(f.id, json(f.leesTekst ? f.leesTekst() : String("")));
  }
  for (auto& a : aansluitingen) {
    String sleutel = "pin" + String(a.pin);
    if (a.soort == "uitgang") voeg(sleutel, a.aan ? "true" : "false");
    else if (a.soort == "ingang") voeg(sleutel, digitalRead(a.pin) == LOW ? "true" : "false");   // knop naar GND
    else voeg(sleutel, String((int)std::lround(analogRead(analoogPin(a.pin)) * 100.0 / ANALOOG_MAX)));
  }
  if (i2cGevonden.length()) voeg("i2c", json(i2cGevonden));
  return j + "}";
}

bool doe(const String& id, const String& waarde) {
  bool aan = waarde == "1" || waarde == "true";
  for (auto& f : functies) {
    if (f.id != id) continue;
    if (f.type == "schakelaar" && f.zet) { f.zet(aan); return true; }
    if (f.type == "knop" && f.druk) { f.druk(); return true; }
    return false;
  }
  for (auto& a : aansluitingen) {
    if ("pin" + String(a.pin) != id || a.soort != "uitgang") continue;
    a.aan = aan;
    digitalWrite(a.pin, aan ? HIGH : LOW);
    return true;
  }
  return false;
}

// ---------- Wifi ----------

void startEigenWifi() {
  if (apAan) return;
  String naam = "Hub-" + moduleId.substring(4);
  WiFi.mode(WIFI_AP);               // niet tegelijk zoeken: dan springt het kanaal en valt je gsm eraf
  WiFi.softAP(naam.c_str(), AP_WACHTWOORD);
  apAan = true;
  volgendePoging = millis() + 120000;
  Serial.println("Eigen wifi '" + naam + "' (wachtwoord " + AP_WACHTWOORD + "), pagina op http://192.168.4.1");
}

void stopEigenWifi() {
  if (!apAan) return;
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  apAan = false;
  Serial.println("Eigen wifi uit, want de module zit op het netwerk");
}

bool verbindWifi(const String& naam, const String& ww, unsigned long maxMs) {
  WiFi.begin(naam.c_str(), ww.c_str());   // wordt ook onthouden
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < maxMs) {
    delay(250);
    if (WiFi.status() == WL_CONNECT_FAILED) break;
  }
  bool gelukt = WiFi.status() == WL_CONNECTED;
  if (!gelukt && apAan) { WiFi.mode(WIFI_AP); volgendePoging = millis() + 120000; }   // terug naar alleen de eigen wifi
  return gelukt;
}

void beheerWifi() {
  if (WiFi.status() == WL_CONNECTED) {
    wegSinds = 0;
    pogingTot = 0;
    // na de eerste minuut alleen nog het netwerk (maar niemand eraf gooien die op de eigen wifi zit)
    if (apAan && millis() > 60000 && WiFi.softAPgetStationNum() == 0) stopEigenWifi();
    return;
  }
  if (wegSinds == 0) wegSinds = millis();
  if (!apAan) {
    if (millis() - wegSinds > 20000) startEigenWifi();   // 20 s geen netwerk: eigen wifi aan
    return;
  }
  // Eigen wifi staat aan: elke 2 minuten 20 s het onthouden netwerk proberen, als niemand op de eigen wifi zit
  if (pogingTot && (long)(millis() - pogingTot) > 0) {
    pogingTot = 0;
    WiFi.mode(WIFI_AP);
    volgendePoging = millis() + 120000;
  } else if (!pogingTot && (long)(millis() - volgendePoging) > 0 && WiFi.softAPgetStationNum() == 0) {
    WiFi.mode(WIFI_AP_STA);
    WiFi.begin();
    pogingTot = millis() + 20000;
  }
}

// ---------- Opdrachten over de USB kabel ----------

void verwerkRegel(String regel) {
  regel.trim();
  if (regel == "HUB?") {
    Serial.println("HUB:" + infoJson());
  } else if (regel.startsWith("HUBWIFI:")) {
    String data = regel.substring(8);
    String naam = jsonVeld(data, "naam"), ww = jsonVeld(data, "ww");
    if (!naam.length()) { Serial.println("HUBWIFI:FOUT geen naam"); return; }
    Serial.println("HUBWIFI:BEZIG");
    if (verbindWifi(naam, ww, 20000)) Serial.println("HUBWIFI:OK " + WiFi.localIP().toString());
    else Serial.println("HUBWIFI:FOUT verbinden lukt niet");
  }
}

void leesSerieel() {
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n') { verwerkRegel(serieelBuffer); serieelBuffer = ""; }
    else if (serieelBuffer.length() < 400) serieelBuffer += c;
  }
}

// ---------- Webserver ----------

const char WIFI_PAGINA[] PROGMEM = R"rawliteral(<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Hub module</title><style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,sans-serif;color:#eef2ff;background:radial-gradient(circle at 30% 20%,#2b3a67,#0b1020 70%)}
.k{width:min(360px,100%);padding:26px 22px;border-radius:26px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18);box-shadow:0 0 30px rgba(120,160,255,.25)}
h1{margin:0 0 8px;font-size:21px}p{opacity:.75;font-size:14px;line-height:1.5}input,button{width:100%;padding:13px;margin-top:10px;border-radius:14px;font-size:16px;box-sizing:border-box}
input{border:1px solid rgba(255,255,255,.25);background:rgba(0,0,0,.25);color:#fff}button{border:0;border-radius:999px;background:#2f80ed;color:#fff;font-weight:700;box-shadow:0 0 18px #2f80ed}
</style></head><body><form class="k" method="POST" action="/wifi"><h1>Hub module</h1>
<p>Kies het wifinetwerk waar de Hub op zit. Daarna vindt de Hub deze module vanzelf.</p>
<input name="naam" placeholder="Netwerknaam" autocapitalize="off" required><input name="ww" type="password" placeholder="Wachtwoord">
<button>Verbinden</button></form></body></html>)rawliteral";

void richtServerIn() {
  server.on("/", HTTP_GET, []() { server.send_P(200, "text/html", WIFI_PAGINA); });
  server.on("/wifi", HTTP_POST, []() {
    String naam = server.arg("naam"), ww = server.arg("ww");
    server.send(200, "text/html", "<meta name=viewport content='width=device-width'><p style='font-family:sans-serif'>"
                "Verbinden met " + htmlTekst(naam) + "... Zet je gsm terug op dat netwerk en kijk in de Hub.</p>");
    delay(200);
    verbindWifi(naam, ww, 15000);
  });
  server.on("/hub/info", HTTP_GET, []() { server.send(200, "application/json", infoJson()); });
  server.on("/hub/waarden", HTTP_GET, []() { server.send(200, "application/json", waardenJson()); });
  server.on("/hub/doe", HTTP_POST, []() {
    bool ok = doe(server.arg("functie"), server.arg("waarde"));
    server.send(ok ? 200 : 404, "application/json", ok ? waardenJson() : String("{\"fout\":\"onbekende functie\"}"));
  });
  server.on("/hub/aansluitingen", HTTP_POST, []() {
    String tekst = server.arg("data");
    std::vector<Aansluiting> nieuw;
    String fout;
    if (!leesAansluitingen(tekst, nieuw, fout)) {
      server.send(400, "application/json", "{\"fout\":" + json(fout) + "}");
      return;
    }
    for (auto& a : aansluitingen) if (a.soort == "uitgang") digitalWrite(a.pin, LOW);
    aansluitingen = nieuw;
    pasAansluitingenToe();
    if (!bewaarAansluitingen(tekst)) {
      server.send(500, "application/json", "{\"fout\":\"bewaren lukt niet (geen bestandssysteem)\"}");
      return;
    }
    zoekI2c();
    server.send(200, "application/json", infoJson());
  });
  updater.setup(&server, "/hub/update");
  server.onNotFound([]() { server.send(404, "application/json", "{\"fout\":\"onbekend\"}"); });
}

}  // namespace

// ================= Publieke kant =================

HubModule::HubModule(const char* naam) { moduleNaam = naam; }
void HubModule::versie(const char* v) { moduleVersie = v; }

void HubModule::schakelaar(const char* id, const char* naam, std::function<void(bool)> zet, std::function<bool()> lees) {
  Functie f; f.id = id; f.naam = naam; f.type = "schakelaar"; f.zet = zet; f.leesAan = lees; functies.push_back(f);
}
void HubModule::knop(const char* id, const char* naam, std::function<void()> druk) {
  Functie f; f.id = id; f.naam = naam; f.type = "knop"; f.druk = druk; functies.push_back(f);
}
void HubModule::lamp(const char* id, const char* naam, std::function<bool()> lees) {
  Functie f; f.id = id; f.naam = naam; f.type = "lamp"; f.leesAan = lees; functies.push_back(f);
}
void HubModule::sensor(const char* id, const char* naam, const char* eenheid, std::function<float()> lees, int decimalen) {
  Functie f; f.id = id; f.naam = naam; f.type = "sensor"; f.eenheid = eenheid; f.leesGetal = lees; f.decimalen = decimalen;
  functies.push_back(f);
}
void HubModule::tekst(const char* id, const char* naam, std::function<String()> lees) {
  Functie f; f.id = id; f.naam = naam; f.type = "tekst"; f.leesTekst = lees; functies.push_back(f);
}

bool HubModule::wifiVerbonden() { return WiFi.status() == WL_CONNECTED; }
void HubModule::zoekSensoren(bool aan) { i2cAan = aan; }
String HubModule::id() { return moduleId; }

void HubModule::begin() {
  Serial.begin(115200);
  delay(50);
  WiFi.mode(WIFI_STA);
  String mac = WiFi.macAddress();
  mac.replace(":", "");
  mac.toLowerCase();
  moduleId = "esp-" + mac.substring(6);

#if defined(ESP32)
  fsOk = LittleFS.begin(true);
#else
  fsOk = LittleFS.begin();
#endif
  laadAansluitingen();
  pasAansluitingenToe();
  zoekI2c();

  richtServerIn();
  server.begin();

  String host = "hub-" + moduleId.substring(4);
  if (MDNS.begin(host.c_str())) {
    MDNS.addService("http", "tcp", 80);
    MDNS.addService("hubmodule", "tcp", 80);
    MDNS.addServiceTxt("hubmodule", "tcp", "id", moduleId.c_str());
  }

  Serial.println();
  Serial.println("Hub module '" + moduleNaam + "' (" + moduleId + ", " + chipNaam() + ") versie " + moduleVersie);
  WiFi.begin();   // het onthouden netwerk, als dat er is
  wegSinds = millis();
}

void HubModule::loop() {
  server.handleClient();
#if defined(ESP8266)
  MDNS.update();
#endif
  leesSerieel();
  beheerWifi();

  static bool was = false;
  bool nu = WiFi.status() == WL_CONNECTED;
  if (nu && !was) {
    Serial.println("Wifi verbonden met '" + WiFi.SSID() + "', adres http://" + WiFi.localIP().toString());
#if defined(ESP32)
    MDNS.end();   // opnieuw aanmelden op het nieuwe netwerk
    String host = "hub-" + moduleId.substring(4);
    if (MDNS.begin(host.c_str())) {
      MDNS.addService("hubmodule", "tcp", 80);
      MDNS.addServiceTxt("hubmodule", "tcp", "id", moduleId.c_str());
    }
#endif
  }
  was = nu;
}
