// Voorbeeld voor de Hub: een lamp (LED) die je aan en uit zet vanuit de Hub.
//
// Aansluiten: pin D1 (GPIO5) -> weerstand 220 ohm -> lange poot LED, korte poot -> GND.
// Op een ESP32: kies een andere pin, bv. 5.
//
// Uploaden met de Arduino IDE. Installeer eerst de bibliotheek HubModule (zie de README van de Hub).
// Daarna: sluit de ESP met de USB kabel aan op de computer van de Hub en kies in de Hub
// "+ Module toevoegen". De Hub geeft hem dan het wifi wachtwoord door.

#include <HubModule.h>

const int LAMP_PIN = 5;   // D1
HubModule hub("Lamp");
bool lampAan = false;

void setup() {
  pinMode(LAMP_PIN, OUTPUT);
  hub.versie("1.0");
  hub.schakelaar("lamp", "Lamp", [](bool aan) { lampAan = aan; digitalWrite(LAMP_PIN, aan ? HIGH : LOW); },
                 []() { return lampAan; });
  hub.begin();
}

void loop() {
  hub.loop();
}
