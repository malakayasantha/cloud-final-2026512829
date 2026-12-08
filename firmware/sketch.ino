// SenseCloud final project - Scenario S18 (Kimchi Refrigerator)
// ESP32-S3 + DHT22 -> Azure IoT Hub over MQTT (TLS, port 8883)
// Student: Malaka Yasantha (2026512829)

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include "DHT.h"            // Adafruit DHT sensor library
#include "secrets.h"   // IOTHUB_HOST and SAS_TOKEN - never committed (see secrets.example.h)

// ---- Scenario settings (from card S18) ----
const char* DEVICE_ID   = "s18-2026512829";
const char* SCENARIO    = "S18";
const unsigned long SEND_INTERVAL_MS = 45000;   // 45 seconds

// ---- Hardware ----
const int DHT_PIN = 15;
DHT dht(DHT_PIN, DHT22);

// ---- Network ----
const char* WIFI_SSID = "Wokwi-GUEST";
const char* WIFI_PASS = "";
WiFiClientSecure tlsClient;
PubSubClient mqtt(tlsClient);

char mqttUser[160];
char telemetryTopic[160];
unsigned long lastSend = 0;
unsigned long msgCount = 0;

void connectWiFi() {
  Serial.print("Connecting to WiFi");
  WiFi.begin(WIFI_SSID, WIFI_PASS, 6);
  while (WiFi.status() != WL_CONNECTED) {
    delay(250);
    Serial.print(".");
  }
  Serial.println(" connected");
}

// Called only when the connection is down (not before every message)
void connectMqtt() {
  while (!mqtt.connected()) {
    Serial.print("Connecting to IoT Hub... ");
    if (mqtt.connect(DEVICE_ID, mqttUser, SAS_TOKEN)) {
      Serial.println("connected");
    } else {
      Serial.printf("failed, rc=%d. Retrying in 5 s\n", mqtt.state());
      delay(5000);
    }
  }
}

void setup() {
  Serial.begin(115200);
  dht.begin();
  delay(2000);   // DHT22 needs ~2 s after power-up
  connectWiFi();

  // IoT Hub MQTT username and telemetry topic.
  // $.ct and $.ce set content type = application/json and encoding = utf-8,
  // which IoT Hub routing and the Event Grid filter on data.body need.
  snprintf(mqttUser, sizeof(mqttUser), "%s/%s/?api-version=2021-04-12", IOTHUB_HOST, DEVICE_ID);
  snprintf(telemetryTopic, sizeof(telemetryTopic),
           "devices/%s/messages/events/$.ct=application%%2Fjson&$.ce=utf-8", DEVICE_ID);

  tlsClient.setInsecure();          // lab setting: TLS encryption without certificate pinning
  mqtt.setServer(IOTHUB_HOST, 8883);
  mqtt.setBufferSize(1024);         // SAS token is long; default 256-byte buffer is too small
  mqtt.setKeepAlive(60);
  connectMqtt();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) connectWiFi();
  if (!mqtt.connected()) connectMqtt();   // reconnect only if dropped
  mqtt.loop();                            // keeps the single connection alive

  unsigned long now = millis();
  if (lastSend == 0 || now - lastSend >= SEND_INTERVAL_MS) {
    lastSend = now;
    float temperature = dht.readTemperature();
    float humidity = dht.readHumidity();
    if (isnan(temperature) || isnan(humidity)) {
      Serial.println("DHT22 read failed, retrying in 2 s");
      lastSend = now - SEND_INTERVAL_MS + 2000;   // retry soon instead of waiting 45 s
      return;
    }

    char payload[200];
    snprintf(payload, sizeof(payload),
             "{\"deviceId\":\"%s\",\"scenario\":\"%s\",\"temperature\":%.1f,\"humidity\":%.1f,\"msgCount\":%lu}",
             DEVICE_ID, SCENARIO, temperature, humidity, ++msgCount);

    bool ok = mqtt.publish(telemetryTopic, payload);
    Serial.printf("[%s] %s\n", ok ? "SENT" : "FAIL", payload);
  }
}
