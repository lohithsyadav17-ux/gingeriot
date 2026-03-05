#include <ESP8266WiFi.h>
#include <ESP8266WebServer.h>
#include <DHT.h>
#include <FirebaseESP8266.h>
#include <time.h>

// ============================================================
// PROJECT: Smart IoT-Based Ginger Cultivation
// Using AI, Environmental Monitoring & Firebase Cloud
// ============================================================

// --- Wi-Fi Credentials ---
// ⚠️ NEVER commit real credentials to source control.
// Replace these placeholders before flashing.
#define WIFI_SSID     "YOUR_WIFI_SSID"
#define WIFI_PASSWORD "YOUR_WIFI_PASSWORD"

// --- Firebase Configuration ---
// ⚠️ Legacy token in use (Firebase Database Secret).
// DEPRECATION NOTE: Firebase Database Secrets are deprecated.
// For production, migrate to: Firebase App Check + Anonymous Auth
// with Realtime DB security rules (rules.json):
//   { "rules": { ".read": "auth != null", ".write": "auth != null" } }
// Rotate this key immediately if it has ever been exposed.
#define FIREBASE_HOST   "gingeriot-default-rtdb.asia-southeast1.firebasedatabase.app"
#define FIREBASE_SECRET "YOUR_FIREBASE_DATABASE_SECRET"

// Firebase objects
FirebaseData   fbdo;
FirebaseConfig config;
FirebaseAuth   auth;

// ============================================================
// PIN DEFINITIONS
//   D1 -> Relay (Water Pump)
//   A0 -> Soil Moisture Sensor (Analog)
//   D2 -> DHT22 (with 10kΩ pull-up resistor)
// ============================================================
const int pumpPin = D1;
const int soilPin = A0;
#define DHTPIN  D2
#define DHTTYPE DHT22   // ← Corrected: matches actual hardware (DHT22/AM2302)
DHT dht(DHTPIN, DHTTYPE);

// --- Relay Configuration ---
// Most 5V relays are "Active LOW" (LOW = ON, HIGH = OFF).
// If your relay behaves inverted, change this to false.
const bool RELAY_ACTIVE_LOW = true;

// ============================================================
// CALIBRATION — adjust per your physical sensor
// Measure raw analog values when sensor is completely dry
// and fully submerged in water, then set below.
// ============================================================
const int DRY_VALUE  = 1023;  // Raw ADC reading in open air (dry)
const int WET_VALUE  = 300;   // Raw ADC reading submerged in water

// ============================================================
// GINGER IRRIGATION THRESHOLDS (research-based)
// ============================================================
const int GINGER_MOISTURE_LOW  = 55;  // Below this → irrigate
const int GINGER_MOISTURE_HIGH = 80;  // Above this → stop pump

// ============================================================
// TIMING CONSTANTS
// ============================================================
const unsigned long PUSH_INTERVAL    = 5000;  // Firebase push every 5s
const unsigned long DHT_INTERVAL     = 2500;  // DHT22 max 0.5Hz (needs ≥2s)
const unsigned long CMD_CHECK_INTERVAL = 2000;  // Check pump command every 2s (not every 100ms)
const unsigned long WIFI_RETRY_INTERVAL = 30000; // Non-blocking WiFi retry every 30s

// ============================================================
// STATE VARIABLES
// ============================================================
bool isPumpOn       = false;
int  mappedMoisture = 50;  // Safe initial value (mid-range, no auto-trigger)
float lastTemp      = 26.0;
float lastHumidity  = 75.0;

unsigned long lastPushTime    = 0;
unsigned long lastDhtTime     = 0;
unsigned long lastCmdCheck    = 0;
unsigned long lastWifiCheck   = 0;

// ============================================================
// FUNCTION DECLARATIONS
// ============================================================
void connectWiFi();
void syncNTPTime();
void pushToFirebase(float temp, float humidity);
void checkFirebasePumpCommand();
void localAutoIrrigation();
void setPump(bool state);

// ============================================================
// SETUP
// ============================================================
void setup() {
  Serial.begin(115200);
  Serial.println("\n🌿 Smart IoT Ginger Cultivation + Firebase Starting...");

  // Initialize hardware
  dht.begin();
  pinMode(pumpPin, OUTPUT);

  // Safe initial pump state: OFF
  digitalWrite(pumpPin, RELAY_ACTIVE_LOW ? HIGH : LOW);
  Serial.println("Pump initialized to OFF.");

  // Allow DHT22 to stabilize (datasheet: 2s after power-on)
  Serial.println("Waiting 2.5s for DHT22 to stabilize...");
  delay(2500);

  // Initial DHT22 read
  float initTemp     = dht.readTemperature();
  float initHumidity = dht.readHumidity();
  if (!isnan(initTemp)     && initTemp >= -40     && initTemp <= 80)       lastTemp     = initTemp;
  if (!isnan(initHumidity) && initHumidity >= 0   && initHumidity <= 100)  lastHumidity = initHumidity;
  Serial.printf("Initial DHT22: T=%.1f°C H=%.1f%%\n", lastTemp, lastHumidity);

  // Connect to Wi-Fi
  connectWiFi();

  // Sync real-world time via NTP (so lastUpdate is real epoch, not millis)
  syncNTPTime();

  // Connect to Firebase
  config.host = FIREBASE_HOST;
  config.signer.tokens.legacy_token = FIREBASE_SECRET;
  Firebase.begin(&config, &auth);
  Firebase.reconnectWiFi(true);
  Serial.println("Firebase initialized.");

  // Enable hardware watchdog (8-second timeout)
  // If loop() stalls for >8s the device resets, preventing pump lockout
  ESP.wdtEnable(8000);
  Serial.println("Hardware watchdog enabled (8s).");
}

// ============================================================
// MAIN LOOP
// ============================================================
void loop() {
  // Feed the hardware watchdog at the top of every loop
  ESP.wdtFeed();

  // --- Non-blocking Wi-Fi reconnect ---
  if (WiFi.status() != WL_CONNECTED) {
    unsigned long now = millis();
    if (now - lastWifiCheck >= WIFI_RETRY_INTERVAL) {
      lastWifiCheck = now;
      Serial.println("⚠️  Wi-Fi lost. Attempting reconnect...");
      WiFi.reconnect();
    }
    // While offline, still run local auto-irrigation so the crop is safe
    localAutoIrrigation();
    return;
  }

  // --- Read Soil Moisture ---
  int rawMoisture = analogRead(soilPin);
  mappedMoisture  = constrain(map(rawMoisture, DRY_VALUE, WET_VALUE, 0, 100), 0, 100);

  // --- Read DHT22 (non-blocking interval) ---
  unsigned long now = millis();
  if (now - lastDhtTime >= DHT_INTERVAL) {
    lastDhtTime = now;
    float currentTemp     = dht.readTemperature();
    float currentHumidity = dht.readHumidity();
    // Only update if reading is valid AND within physical sensor limits
    if (!isnan(currentTemp)     && currentTemp >= -40     && currentTemp <= 80)      lastTemp     = currentTemp;
    if (!isnan(currentHumidity) && currentHumidity >= 0   && currentHumidity <= 100) lastHumidity = currentHumidity;
  }

  // --- Check Firebase pump command (rate-limited to every 2s) ---
  if (now - lastCmdCheck >= CMD_CHECK_INTERVAL) {
    lastCmdCheck = now;
    checkFirebasePumpCommand();
  }

  // --- Local autonomous irrigation safety override ---
  // This runs when Firebase is unreachable so the crop is never unprotected
  if (!Firebase.ready()) {
    localAutoIrrigation();
  }

  // --- Push sensor data to Firebase every 5 seconds ---
  if (now - lastPushTime >= PUSH_INTERVAL) {
    lastPushTime = now;
    pushToFirebase(lastTemp, lastHumidity);
  }

  // yield() cooperatively hands control to the ESP8266 OS scheduler
  // (handles Wi-Fi stack, watchdog, etc.) without blocking for a fixed time.
  yield();
}

// ============================================================
// NON-BLOCKING WI-FI CONNECTION (called once from setup)
// ============================================================
void connectWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.persistent(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  Serial.print("Connecting to Wi-Fi");
  unsigned long start = millis();
  // Block in setup() only (acceptable — device is not yet operational)
  while (WiFi.status() != WL_CONNECTED && millis() - start < 20000) {
    delay(500);
    Serial.print(".");
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\nWi-Fi connected! IP: " + WiFi.localIP().toString());
  } else {
    Serial.println("\n⚠️  Wi-Fi connection timed out. Will retry in loop.");
  }
}

// ============================================================
// NTP TIME SYNC — provides real epoch time for Firebase logs
// ============================================================
void syncNTPTime() {
  configTime(19800, 0, "pool.ntp.org", "time.nist.gov"); // UTC+5:30 (IST)
  Serial.print("Syncing NTP time");
  time_t t = time(nullptr);
  unsigned long start = millis();
  while (t < 1000000000UL && millis() - start < 10000) {
    delay(500);
    Serial.print(".");
    t = time(nullptr);
  }
  if (t > 1000000000UL) {
    Serial.printf("\nNTP synced: %s", ctime(&t));
  } else {
    Serial.println("\n⚠️  NTP sync failed. Timestamps will show millis fallback.");
  }
}

// ============================================================
// PUSH SENSOR DATA TO FIREBASE
// ============================================================
void pushToFirebase(float temp, float humidity) {
  if (!Firebase.ready()) {
    Serial.println("⚠️  Firebase not ready. Skipping push.");
    return;
  }

  // Use real epoch time; fall back to millis if NTP failed
  time_t epoch = time(nullptr);
  long timestamp = (epoch > 1000000000UL) ? (long)epoch : (long)(millis() / 1000);

  Firebase.setInt(fbdo,    "/ginger/moisture",    mappedMoisture);
  Firebase.setFloat(fbdo,  "/ginger/temperature", temp);
  Firebase.setFloat(fbdo,  "/ginger/humidity",    humidity);
  Firebase.setString(fbdo, "/ginger/pumpStatus",  isPumpOn ? "ON" : "OFF");
  Firebase.setLong(fbdo,   "/ginger/lastUpdate",  timestamp); // Real epoch seconds

  Serial.printf("✅ Firebase push: M=%d%% T=%.1f°C H=%.1f%% Pump=%s ts=%ld\n",
                mappedMoisture, temp, humidity, isPumpOn ? "ON" : "OFF", timestamp);
}

// ============================================================
// CHECK FIREBASE FOR REMOTE PUMP COMMAND (rate-limited)
// ============================================================
void checkFirebasePumpCommand() {
  if (!Firebase.ready()) return;

  if (Firebase.getString(fbdo, "/ginger/pumpCommand")) {
    String cmd = fbdo.stringData();
    cmd.toLowerCase();

    if (cmd == "on" && !isPumpOn) {
      setPump(true);
      Serial.println("REMOTE: Pump turned ON from dashboard.");
    } else if (cmd == "off" && isPumpOn) {
      setPump(false);
      Serial.println("REMOTE: Pump turned OFF from dashboard.");
    }
    // "none" or unknown → no action
  }
}

// ============================================================
// LOCAL AUTO-IRRIGATION (runs when Firebase is unreachable)
// This ensures the crop is never left without protection
// even during internet outages.
// ============================================================
void localAutoIrrigation() {
  if (mappedMoisture < GINGER_MOISTURE_LOW && !isPumpOn) {
    setPump(true);
    Serial.printf("LOCAL AUTO ON : Soil dry (%d%%) — Irrigation started (offline mode).\n", mappedMoisture);
  } else if (mappedMoisture > GINGER_MOISTURE_HIGH && isPumpOn) {
    setPump(false);
    Serial.printf("LOCAL AUTO OFF: Soil moist (%d%%) — Pump stopped (offline mode).\n", mappedMoisture);
  }
}

// ============================================================
// SET PUMP STATE + UPDATE FIREBASE
// ============================================================
void setPump(bool state) {
  isPumpOn = state;

  // Drive relay according to its active-high or active-low wiring
  if (RELAY_ACTIVE_LOW) {
    digitalWrite(pumpPin, state ? LOW : HIGH);
  } else {
    digitalWrite(pumpPin, state ? HIGH : LOW);
  }

  // Report state to Firebase immediately (best-effort)
  if (Firebase.ready()) {
    Firebase.setString(fbdo, "/ginger/pumpStatus", state ? "ON" : "OFF");
    Firebase.setString(fbdo, "/ginger/pumpCommand", "none"); // Clear command
  }
}
