// HubModule: maakt van een ESP8266 of ESP32 een module voor de Hub.
//
// Gebruik in je eigen script:
//
//   #include <HubModule.h>
//   HubModule hub("Mijn ESP");
//   bool lampAan = false;
//
//   void setup() {
//     pinMode(5, OUTPUT);
//     hub.schakelaar("lamp", "Lamp", [](bool aan) { lampAan = aan; digitalWrite(5, aan); }, []() { return lampAan; });
//     hub.sensor("temp", "Temperatuur", "°C", []() { return 21.5; });
//     hub.begin();
//   }
//   void loop() { hub.loop(); }
//
// Wat HubModule voor je doet:
//  - wifi: de Hub geeft naam en wachtwoord via de USB kabel; lukt dat niet, dan maakt de module
//    een eigen wifi "Hub-xxxxxx" (wachtwoord hub12345) met een pagina op http://192.168.4.1
//  - de Hub vindt de module (mDNS) en ziet wat hij kan (/hub/info)
//  - updates via wifi (/hub/update)
//  - aansluitingen die je in de Hub instelt (lamp, ventilator, knop, sensor op een pin), zonder nieuwe code
//  - zoekt I2C sensoren en meldt wat hij vindt (als je hub.zoekSensoren(true) zet)
//
// Gebruik de Seriële monitor op 115200 baud.
#pragma once
#include <Arduino.h>
#include <functional>

class HubModule {
 public:
  explicit HubModule(const char* naam);

  void versie(const char* v);   // zie je in de Hub; verhoog hem bij elke update

  // Functies die de Hub laat zien
  void schakelaar(const char* id, const char* naam, std::function<void(bool)> zet, std::function<bool()> lees);
  void knop(const char* id, const char* naam, std::function<void()> druk);
  void lamp(const char* id, const char* naam, std::function<bool()> lees);
  void sensor(const char* id, const char* naam, const char* eenheid, std::function<float()> lees, int decimalen = 1);
  void tekst(const char* id, const char* naam, std::function<String()> lees);

  // I2C sensoren zoeken (op SDA/SCL). Standaard uit, zodat je eigen script die pinnen kan gebruiken.
  void zoekSensoren(bool aan);

  void begin();
  void loop();

  bool wifiVerbonden();
  String id();
};
