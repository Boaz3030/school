// Hub basis: de kleinste code voor een ESP8266 of ESP32 in de Hub.
// Hij heeft zelf geen functies; I2C sensoren zoekt hij zelf.
// Wil je een lamp of sensor bedienen? Gebruik dan voorbeelden/lamp of voorbeelden/temperatuur.
#include <HubModule.h>

HubModule hub("Hub module");

void setup() {
  hub.versie("1.1");
  hub.zoekSensoren(true);   // de Hub basis heeft geen eigen pinnen: sensoren op I2C mogen gezocht worden
  hub.begin();
}

void loop() {
  hub.loop();
}
