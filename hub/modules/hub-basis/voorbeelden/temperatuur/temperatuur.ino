// Voorbeeld voor de Hub: temperatuur en vocht met een DHT22 (of DHT11), plus een ventilator.
//
// Aansluiten (ESP8266, bv. NodeMCU of Wemos D1 mini):
//   DHT22:      + naar 3V3, - naar GND, data naar D5 (GPIO14)
//   Ventilator: via een relais of transistor op D1 (GPIO5). Nooit een motor direct op een pin!
// Op een ESP32: kies andere pinnen, bv. DHT op 4 en ventilator op 5.
//
// Uploaden met de Arduino IDE. Installeer eerst de bibliotheken HubModule (zie de README van de Hub)
// en "DHT sensor library" (Bibliotheekbeheer).

#include <HubModule.h>
#include <DHT.h>

const int DHT_PIN = 14;        // D5
const int VENTILATOR_PIN = 5;  // D1

DHT dht(DHT_PIN, DHT22);       // DHT11? Verander DHT22 in DHT11
HubModule hub("Kas");
bool ventilatorAan = false;

void zetVentilator(bool aan) {
  ventilatorAan = aan;
  digitalWrite(VENTILATOR_PIN, aan ? HIGH : LOW);
}

void setup() {
  pinMode(VENTILATOR_PIN, OUTPUT);
  dht.begin();

  hub.versie("1.0");
  hub.sensor("temp", "Temperatuur", "°C", []() { return dht.readTemperature(); });
  hub.sensor("vocht", "Luchtvochtigheid", "%", []() { return dht.readHumidity(); }, 0);
  hub.schakelaar("ventilator", "Ventilator", zetVentilator, []() { return ventilatorAan; });
  hub.begin();
}

void loop() {
  hub.loop();

  // Zelf regelen: boven 28 °C de ventilator aan, onder 25 °C weer uit
  static unsigned long laatste = 0;
  if (millis() - laatste > 5000) {
    laatste = millis();
    float t = dht.readTemperature();
    if (!isnan(t)) {
      if (t > 28 && !ventilatorAan) zetVentilator(true);
      if (t < 25 && ventilatorAan) zetVentilator(false);
    }
  }
}
