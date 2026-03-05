# Smart IoT-Based Ginger Cultivation Using AI and Environmental Monitoring

![License](https://img.shields.io/badge/License-MIT-blue.svg)
![Version](https://img.shields.io/badge/version-1.0.0-green.svg)

> **A Final Year AI/ML Academic Project**  
> 100% hardware-driven. Zero simulated data.

## 🌿 Project Overview

This project is a complete, production-grade IoT and Artificial Intelligence solution designed specifically for ginger cultivation. It utilizes physical sensors (DHT22, Soil Moisture) connected to an **ESP8266** microcontroller. Data is pushed in real-time to **Firebase Cloud**, which acts as the central hub.

The web-based dashboard fetches this live data and processes it through a custom **AI Analytics Engine** to provide predictive insights, anomaly detection, and automated irrigation control. The entire system is built to operate strictly on live, noisy time-series data without relying on hardcoded simulations.

---

## 🚀 Key Features

### 1. Hardware & Cloud Integration (10/10 Ultra-Robust)
*   **ESP8266 Microcontroller:** The brain of the field unit, running 100% non-blocking embedded C++ logic.
*   **Optimized Sensor Readings:** DHT22 for ambient temperature/humidity is hardware-limited to a 0.5Hz sample rate via non-blocking `millis()` intervals to prevent thermal self-heating, alongside an analog soil moisture sensor.
*   **Fault-Tolerant Actuator Control:** 5V relay module triggers a physical water pump with hardware-level safety thresholds that function independently of cloud connectivity.
*   **Zero-Hang Wi-Fi & Firebase:** Implements Wi-Fi auto-reconnect protocols (`WiFi.setAutoReconnect`) ensuring the system recovers automatically from local network drops.
*   **Firebase Realtime Database:** Remote, bi-directional cloud control. Monitor and irrigate from anywhere in the world.

### 2. Real-Time AI / ML Analytics Engine (`ai_engine.js`)
*   **Exponential Moving Average (EMA):** Time-series signal processing (α = 0.3) to smooth raw hardware noise (especially useful for the analog moisture sensor).
*   **Linear Regression Predictor:** Uses the Least Squares method to analyze the time-series slope of moisture drop and predict exactly how many minutes remain until critical irrigation thresholds (55%) are breached.
*   **Z-Score Anomaly Detection:** An unsupervised statistical algorithm that computes rolling standard deviations of temperature to immediately flag environmental spikes or sensor faults (|Z| > 2.5).
*   **Multi-Feature Health Scoring:** A heuristic classifier that weights Moisture (50%), Temperature (30%), and Humidity (20%) into a unified 0-100% crop health index based on ginger domain research.

### 3. Rule-Based Decision Tree (`ml_model.js`)
A custom JavaScript-based **deterministic rule-based decision tree** (not a statistically trained ML model) built on published ginger cultivation thresholds to output real-time actionable advice for:
*   Irrigation Strategy
*   Disease Risk Assessment
*   Growth Stage Optimization

### 4. Interactive Dashboard UI
*   **Real-time synchronization:** UI components wait for the first Firebase packet before activating.
*   **Historical Charts:** Chart.js integration plots the rolling history of the last 20 real data points.
*   **Manual/Auto Override:** Cloud buttons to force pump ON/OFF, overriding local ESP8266 auto-irrigation logic.

---

## 🛠️ Tech Stack

*   **Hardware:** NodeMCU ESP8266, DHT22, Analog Soil Moisture Sensor, 5V Relay, 5V DC Mini Submersible Pump.
*   **Firmware:** C++ (Arduino IDE) with `DHT.h` and `FirebaseESP8266.h`.
*   **Frontend:** HTML5, CSS3 (Vanilla), JavaScript (ES6+).
*   **Data Vis:** Chart.js (CDN).
*   **Cloud Backend:** Firebase Realtime Database (v9 compat module).

---

## ⚙️ Setup & Installation

### 1. Firmware (ESP8266)
1. Open `esp8266_code/esp8266_code.ino` in the Arduino IDE.
2. Install the required libraries via the Library Manager: `Firebase ESP8266 Client` (by Mobizt) and `DHT sensor library` (by Adafruit).
3. Update `WIFI_SSID` and `WIFI_PASSWORD` to a **2.4GHz network**.
4. Upload to the NodeMCU.

### 2. Dashboard
1. **Configure Firebase**: Copy `firebase_config.example.js` to `firebase_config.js` and fill in your project credentials. (`firebase_config.js` is in `.gitignore` and will never be committed.)
2. Simply open `index.html` in any modern web browser.
3. The dashboard will automatically connect to the Firebase backend via the configurations defined in `firebase_config.js`.
4. Wait for the ESP8266 to push its first data packet. The dashboard UI will switch from `--` placeholders to real live data, and the AI Engine will begin processing.

---

## 👨‍💻 Copyright & Attribution

**© 2026 Lohith S**

*Created as a final year academic project for Artificial Intelligence and Machine Learning (AIML).*

This project is open for educational use and academic reference. If you adapt this architecture or the AI heuristics for your own research, please attribute the original author.
