/**
 * ============================================================
 * Smart IoT-Based Ginger Cultivation Dashboard
 * script.js — Main Application Logic
 *
 * Data Source: ESP8266 + Firebase Realtime Database (primary)
 *              Local ESP8266 direct HTTP (backup/sync)
 * No simulation. No dummy values.
 * ============================================================
 */

document.addEventListener('DOMContentLoaded', () => {

    // ============================================================
    // DOM REFERENCES
    // ============================================================
    const valMoisture = document.getElementById('val-moisture');
    const moistureState = document.getElementById('moisture-state');
    const valTemp = document.getElementById('val-temp');
    const tempState = document.getElementById('temp-state');
    const valHumidity = document.getElementById('val-humidity');
    const humidityState = document.getElementById('humidity-state');
    const valPump = document.getElementById('val-pump');
    const pumpDot = document.getElementById('pump-dot');
    const pumpIndicatorText = document.getElementById('pump-indicator-text');
    const pumpCard = document.getElementById('pump-card');
    const moistureBar = document.getElementById('moisture-bar');
    const btnOn = document.getElementById('btn-on');
    const btnOff = document.getElementById('btn-off');
    const logsContainer = document.getElementById('logs-container');

    // Firebase status UI
    const firebaseBadge = document.getElementById('firebase-badge');
    const firebaseStatusText = document.getElementById('firebase-status-text');
    const globalStatusDot = document.getElementById('global-status-dot');
    const globalStatusText = document.getElementById('global-status-text');

    // AI Advisory panel
    const aiWaiting = document.getElementById('ai-waiting');
    const aiGrid = document.getElementById('ai-grid');
    const aiIrrigationAdvice = document.getElementById('ai-irrigation-advice');
    const aiDiseaseAdvice = document.getElementById('ai-disease-advice');
    const aiGrowthAdvice = document.getElementById('ai-growth-advice');
    const aiIrrigationConf = document.getElementById('ai-irrigation-conf');
    const aiDiseaseConf = document.getElementById('ai-disease-conf');
    const aiGrowthConf = document.getElementById('ai-growth-conf');
    const aiIrrigationCard = document.getElementById('ai-irrigation-card');
    const aiDiseaseCard = document.getElementById('ai-disease-card');
    const aiGrowthCard = document.getElementById('ai-growth-card');

    // Real-time AIML Analytics panel
    const aiHealthVal = document.getElementById('ai-health-val');
    const aiHealthDesc = document.getElementById('ai-health-desc');
    const aiPredictionVal = document.getElementById('ai-prediction-val');
    const aiPredictionDesc = document.getElementById('ai-prediction-desc');
    const aiAnomalyVal = document.getElementById('ai-anomaly-val');
    const aiAnomalyDesc = document.getElementById('ai-anomaly-desc');
    const anomalyCard = document.querySelector('.anomaly-card');

    // Local IP connection
    const espIpInput = document.getElementById('esp-ip');
    const btnConnect = document.getElementById('btn-connect');
    const connectionStatus = document.getElementById('connection-status');

    // ============================================================
    // GINGER CULTIVATION THRESHOLDS (research-based)
    // ============================================================
    const GINGER = {
        MOISTURE_LOW: 55,   // Below this → ESP8266 will irrigate (firmware authority)
        MOISTURE_HIGH: 80,   // Above this → pump stops (root rot risk)
        TEMP_MIN: 22,   // Below → too cold for active growth
        TEMP_MAX: 30,   // Above → heat stress
        HUMIDITY_MIN: 70,   // Below → dry stress
        HUMIDITY_MAX: 90,   // Above → disease risk
    };

    // ============================================================
    // STATE
    // ============================================================
    let isPumpOn = false;
    let hasRealData = false;
    let isConnected = false;
    let espIp = '';
    let pollingInterval = null;

    // Pump button cooldown — prevents Firebase write spam from rapid clicks.
    // Both buttons are disabled for PUMP_COOLDOWN_MS after any pump command.
    const PUMP_COOLDOWN_MS = 3000;
    let pumpCooldownTimer = null;

    function startPumpCooldown() {
        btnOn.disabled = true;
        btnOff.disabled = true;
        let remaining = PUMP_COOLDOWN_MS / 1000;

        // Show live countdown on whichever button is relevant
        const tick = () => {
            btnOn.textContent = `⏳ Wait ${remaining}s…`;
            btnOff.textContent = `⏳ Wait ${remaining}s…`;
            remaining--;
        };
        tick();
        const interval = setInterval(tick, 1000);

        clearTimeout(pumpCooldownTimer);
        pumpCooldownTimer = setTimeout(() => {
            clearInterval(interval);
            btnOn.innerHTML = '<i class="fa-solid fa-play"></i> Turn Pump ON';
            btnOff.innerHTML = '<i class="fa-solid fa-stop"></i> Turn Pump OFF';
            btnOn.disabled = false;
            btnOff.disabled = false;
        }, PUMP_COOLDOWN_MS);
    }

    // Firestore log throttle
    let lastFirestoreLogTime = 0;
    let lastFirestoreWriteOk = true; // Track write success for accurate throttle

    // Staleness detection
    let lastDataTimestamp = 0;
    let stalenessTimer = null;
    const STALE_THRESHOLD_MS = 60000; // 60 seconds without update = stale

    // Weather state
    let weatherData = null;
    let lastWeatherFetch = 0;

    // Chart deduplication
    let lastChartMoisture = null;
    let lastChartTemp = null;
    let lastChartHumidity = null;

    // Logs cap
    const MAX_LOGS = 100;

    // ============================================================
    // CHART.JS — Historical Data (last 20 real readings only)
    // ============================================================
    const MAX_HISTORY = 20;
    const labels = [], mData = [], tData = [], hData = [];

    const chartOpts = (unit, yMin, yMax) => ({
        responsive: true,
        animation: { duration: 400 },
        plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: ctx => `${ctx.parsed.y}${unit}` } }
        },
        scales: {
            x: { grid: { color: 'rgba(0,0,0,0.04)' }, ticks: { maxTicksLimit: 6, font: { size: 11 } } },
            y: { min: yMin, max: yMax, grid: { color: 'rgba(0,0,0,0.04)' }, ticks: { callback: v => `${v}${unit}`, font: { size: 11 } } }
        }
    });

    const chartBase = { fill: true, tension: 0.4, pointRadius: 4, pointHoverRadius: 6, borderWidth: 2 };

    const moistureChart = new Chart(document.getElementById('moisture-chart'), {
        type: 'line',
        data: { labels, datasets: [{ ...chartBase, label: 'Soil Moisture (%)', data: mData, borderColor: '#2ecc71', backgroundColor: 'rgba(46,204,113,0.1)', pointBackgroundColor: '#27ae60' }] },
        options: chartOpts('%', 0, 100)
    });
    const tempChart = new Chart(document.getElementById('temp-chart'), {
        type: 'line',
        data: { labels, datasets: [{ ...chartBase, label: 'Temperature (°C)', data: tData, borderColor: '#f39c12', backgroundColor: 'rgba(243,156,18,0.1)', pointBackgroundColor: '#e67e22' }] },
        options: chartOpts('°C', 15, 45)
    });
    const humidityChart = new Chart(document.getElementById('humidity-chart'), {
        type: 'line',
        data: { labels, datasets: [{ ...chartBase, label: 'Humidity (%)', data: hData, borderColor: '#3498db', backgroundColor: 'rgba(52,152,219,0.1)', pointBackgroundColor: '#2980b9' }] },
        options: chartOpts('%', 20, 100)
    });

    /**
     * Push a data point to charts only if values have meaningfully changed.
     * Prevents chart growing with identical readings every 5 seconds.
     */
    function pushHistory(m, t, h) {
        if (m === lastChartMoisture && t === lastChartTemp && h === lastChartHumidity) return;
        lastChartMoisture = m;
        lastChartTemp = t;
        lastChartHumidity = h;

        const ts = new Date().toLocaleTimeString([], { hour12: true, hour: '2-digit', minute: '2-digit', second: '2-digit' });
        labels.push(ts); mData.push(m); tData.push(parseFloat(t.toFixed(1))); hData.push(parseFloat(h.toFixed(1)));
        if (labels.length > MAX_HISTORY) { labels.shift(); mData.shift(); tData.shift(); hData.shift(); }
        moistureChart.update(); tempChart.update(); humidityChart.update();
    }

    // ============================================================
    // STALENESS DETECTION
    // Display a visible warning if no data update for >60s
    // ============================================================
    function resetStalenessTimer() {
        lastDataTimestamp = Date.now();
        clearStalenessWarning();

        clearTimeout(stalenessTimer);
        stalenessTimer = setTimeout(() => {
            showStalenessWarning();
        }, STALE_THRESHOLD_MS);
    }

    function showStalenessWarning() {
        const banners = document.querySelectorAll('.sensor-card .subtitle');
        banners.forEach(el => {
            if (!el.dataset.originalText) el.dataset.originalText = el.textContent;
            el.textContent = '⚠️ Data stale — no update from device';
            el.style.color = '#e74c3c';
        });
        setFirebaseStatus('Data Stale', false);
        addLog('⚠️ No sensor data received for 60s. Check device power and Wi-Fi.', 'off');
    }

    function clearStalenessWarning() {
        const banners = document.querySelectorAll('.sensor-card .subtitle');
        banners.forEach(el => {
            if (el.dataset.originalText) {
                el.textContent = el.dataset.originalText;
                delete el.dataset.originalText;
                el.style.color = '';
            }
        });
    }

    // ============================================================
    // FIREBASE REALTIME LISTENER (primary data source)
    // ============================================================
    function startFirebaseListener() {
        if (typeof db === 'undefined') {
            setFirebaseStatus('Firebase Error', false);
            addLog('❌ Firebase not initialized. Check firebase_config.js.', 'off');
            return;
        }

        setFirebaseStatus('Connecting...', null);
        addLog('☁️ Connecting to Firebase Realtime Database...', 'sim');

        // Start Firestore history listener
        startFirestoreListener();

        // ── Connectivity presence listener (registered ONCE here, never inside the data callback)
        db.ref('.info/connected').on('value', (connectedSnap) => {
            if (connectedSnap.val() === true) {
                setFirebaseStatus('Live ☁️', true);
                addLog('☁️ Firebase connection established.', 'sim');
            } else {
                setFirebaseStatus('Offline Server', false);
                addLog('⚠️ Lost connection to Firebase server.', 'off');
            }
        });

        // ── Live sensor data listener
        db.ref('/ginger').on('value', (snapshot) => {
            const data = snapshot.val();

            if (!data) {
                setFirebaseStatus('No Device Data', false);
                addLog('⚠️ Firebase connected but no ESP8266 data yet. Power on the device.', 'sim');
                return;
            }

            hasRealData = true;
            resetStalenessTimer(); // Reset the 60-second stale-data timer

            const moisture = data.moisture;
            const temp = data.temperature;
            const humidity = data.humidity;
            const pump = data.pumpStatus || 'OFF';

            // ── Update sensor UI
            if (moisture !== undefined && moisture !== null) {
                updateMoistureUI(moisture);
                // NOTE: Auto-irrigation is the ESP8266 firmware's sole responsibility.
                // The dashboard only issues manual override commands via the buttons below.
            }
            if (temp !== undefined && temp !== null) {
                const tempF = parseFloat(temp);
                valTemp.textContent = `${tempF.toFixed(1)}°C`;
                updateTempState(tempF);
            }
            if (humidity !== undefined && humidity !== null) {
                const humF = parseFloat(humidity);
                valHumidity.textContent = `${humF.toFixed(1)}%`;
                updateHumidityState(humF);
            }

            // ── Sync pump state from device
            const devicePumpOn = (pump === 'ON');
            if (isPumpOn !== devicePumpOn) {
                setPumpState(devicePumpOn);
                addLog(`☁️ Device: Pump is ${pump}`, devicePumpOn ? 'on' : 'off');
            }

            // ── Run ML and AI analytics if all values are valid
            if (
                moisture !== undefined && moisture !== null &&
                temp !== undefined && temp !== null &&
                humidity !== undefined && humidity !== null
            ) {
                const m = moisture;
                const t = parseFloat(temp);
                const h = parseFloat(humidity);

                runMLAdvisory(m, t, h);
                pushHistory(m, t, h);
                updateAIAnalytics(m, t, h);

                // ── Firestore permanent log (throttled, only after confirmed success)
                const nowTime = Date.now();
                if (nowTime - lastFirestoreLogTime >= 10000) {
                    logToFirestore(m, t, h, pump);
                }
            }

        }, (error) => {
            setFirebaseStatus('Connection Error', false);
            addLog(`❌ Firebase listener error: ${error.message}`, 'off');
        });
    }

    // ============================================================
    // FIRESTORE PERMANENT LOGGING
    // ============================================================
    function logToFirestore(m, t, h, pumpStatus) {
        if (typeof firestore === 'undefined') return;

        firestore.collection('sensor_readings').add({
            timestamp: firebase.firestore.FieldValue.serverTimestamp(),
            moisture: m,
            temperature: t,
            humidity: h,
            pumpStatus: pumpStatus
        }).then(() => {
            lastFirestoreLogTime = Date.now(); // Only update on confirmed success
        }).catch(err => {
            addLog(`❌ Firestore write failed: ${err.message}`, 'off');
            console.error("Firestore Write Error:", err);
        });
    }

    function startFirestoreListener() {
        if (typeof firestore === 'undefined') return;
        const tbody = document.getElementById('history-table-body');
        if (!tbody) return;

        firestore.collection('sensor_readings')
            .orderBy('timestamp', 'desc')
            .limit(10)
            .onSnapshot(snapshot => {
                if (snapshot.empty) {
                    tbody.innerHTML = '';
                    const tr = tbody.insertRow();
                    const td = tr.insertCell();
                    td.colSpan = 5;
                    td.className = 'table-loading';
                    td.textContent = 'No historical data found in Firestore.';
                    return;
                }

                // ── Safe DOM building — NO innerHTML from Firestore data
                tbody.innerHTML = '';
                snapshot.forEach(doc => {
                    const d = doc.data();
                    const date = d.timestamp ? d.timestamp.toDate() : new Date();
                    const timeStr = date.toLocaleString([], {
                        year: 'numeric', month: '2-digit', day: '2-digit',
                        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
                    });

                    const row = tbody.insertRow();

                    // Build each cell with textContent only — never innerHTML with server data
                    const tsCell = row.insertCell(); tsCell.textContent = timeStr;
                    const mCell = row.insertCell(); mCell.textContent = `${d.moisture ?? '--'}%`;
                    const tCell = row.insertCell(); tCell.textContent = `${d.temperature != null ? Number(d.temperature).toFixed(1) : '--'}°C`;
                    const hCell = row.insertCell(); hCell.textContent = `${d.humidity != null ? Number(d.humidity).toFixed(1) : '--'}%`;
                    const pumpCell = row.insertCell();
                    const pumpOn = d.pumpStatus === 'ON';
                    pumpCell.textContent = d.pumpStatus ?? '--';
                    pumpCell.style.color = pumpOn ? 'var(--primary-green)' : 'var(--text-light)';
                    pumpCell.style.fontWeight = pumpOn ? '600' : '400';
                });
            }, err => {
                console.error("Firestore Read Error:", err);
                tbody.innerHTML = '';
                const tr = tbody.insertRow();
                const td = tr.insertCell();
                td.colSpan = 5;
                td.className = 'table-loading';
                td.style.color = 'var(--danger-red)';
                td.textContent = 'Firestore permission error — check database rules.';
            });
    }

    // ============================================================
    // SENSOR UI UPDATERS
    // ============================================================
    function updateMoistureUI(value) {
        valMoisture.textContent = `${value}%`;
        moistureBar.style.width = `${Math.min(value, 100)}%`;
        if (value < GINGER.MOISTURE_LOW) {
            moistureBar.style.background = '#e74c3c';
            moistureState.textContent = '⚠️ Dry — Ginger needs irrigation!';
        } else if (value <= GINGER.MOISTURE_HIGH) {
            moistureBar.style.background = '#2ecc71';
            moistureState.textContent = '✅ Optimal moisture for Ginger';
        } else {
            moistureBar.style.background = '#3498db';
            moistureState.textContent = '⚠️ Overwatered — Root rot risk!';
        }
    }

    function updateTempState(temp) {
        if (temp < GINGER.TEMP_MIN) tempState.textContent = '❄️ Too cold — Growth will slow';
        else if (temp > GINGER.TEMP_MAX) tempState.textContent = '🌡️ Heat stress — Needs shade';
        else tempState.textContent = '✅ Optimal for Ginger';
    }

    function updateHumidityState(hum) {
        if (hum < GINGER.HUMIDITY_MIN) humidityState.textContent = '⚠️ Too dry — Increase humidity';
        else if (hum > GINGER.HUMIDITY_MAX) humidityState.textContent = '⚠️ Too humid — Disease risk';
        else humidityState.textContent = '✅ Optimal humidity';
    }

    // ============================================================
    // WEATHER API (Open-Meteo)
    // Farm coordinates stored in localStorage for multi-farm support.
    // ============================================================
    function getFarmCoords() {
        const lat = parseFloat(localStorage.getItem('farmLat')) || 12.9716; // Default: Bangalore
        const lon = parseFloat(localStorage.getItem('farmLon')) || 77.5946;
        return { lat, lon };
    }

    function fetchWeather() {
        const now = Date.now();
        if (now - lastWeatherFetch < 5 * 60 * 1000) return; // Max once per 5 min
        lastWeatherFetch = now;

        const { lat, lon } = getFarmCoords();
        const weatherVal = document.getElementById('weather-val');
        const weatherDesc = document.getElementById('weather-desc');

        fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=precipitation,rain,showers&hourly=precipitation_probability,time&timezone=auto`)
            .then(res => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.json();
            })
            .then(data => {
                if (!data.hourly || !data.hourly.precipitation_probability || !data.hourly.time) {
                    throw new Error('Unexpected API response format');
                }

                // Find the hourly slot closest to the current local hour.
                // The API returns one slot per hour (e.g. "2026-03-05T14:00").
                // Always reading index [0] gives the midnight slot — wrong after 01:00.
                const nowIso = new Date().toISOString().slice(0, 13); // "2026-03-05T19"
                let bestIdx = 0;
                const times = data.hourly.time; // array of "YYYY-MM-DDTHH:00"
                for (let i = 0; i < times.length; i++) {
                    if (times[i].startsWith(nowIso)) { bestIdx = i; break; }
                    // Fallback: keep advancing until we overshoot, then use previous
                    if (times[i] > nowIso) { bestIdx = Math.max(0, i - 1); break; }
                }
                const precipProb = data.hourly.precipitation_probability[bestIdx] ?? 0;
                weatherData = { rainProb: precipProb };

                if (weatherVal && weatherDesc) {
                    weatherVal.textContent = `${precipProb}% Rain Chance`;
                    if (precipProb > 50) {
                        weatherVal.style.color = '#3498db';
                        weatherDesc.textContent = 'High chance of rain. Consider delaying irrigation.';
                    } else {
                        weatherVal.style.color = 'var(--text-dark)';
                        weatherDesc.textContent = 'Clear skies expected. Normal irrigation schedule.';
                    }
                }
            })
            .catch(err => {
                weatherData = null;
                addLog(`⚠️ Weather fetch failed: ${err.message}. Irrigation will use sensor data only.`, 'off');
                if (weatherVal) weatherVal.textContent = 'Weather unavailable';
                if (weatherDesc) weatherDesc.textContent = 'Could not reach Open-Meteo. Check connectivity.';
                if (weatherVal) weatherVal.style.color = 'var(--text-light)';
            });
    }

    function setPumpState(state) {
        isPumpOn = state;
        valPump.textContent = state ? 'ON' : 'OFF';
        valPump.style.color = state ? 'var(--primary-green)' : 'var(--text-dark)';
        pumpDot.className = `status-dot ${state ? 'dot-on' : 'dot-off'}`;
        pumpIndicatorText.textContent = state ? 'Irrigating...' : 'Currently OFF';
        state ? pumpCard.classList.add('pump-active') : pumpCard.classList.remove('pump-active');
    }

    // ============================================================
    // ML ADVISORY — runs only on valid sensor data
    // ============================================================
    function runMLAdvisory(moisture, temp, humidity) {
        const result = GingerMLModel.predict(moisture, temp, humidity);

        aiWaiting.style.display = 'none';
        aiGrid.style.display = 'grid';

        aiIrrigationAdvice.textContent = result.irrigation.label;
        aiDiseaseAdvice.textContent = result.disease.label;
        aiGrowthAdvice.textContent = result.growth.label;

        // Advisory source — no fake confidence percentages
        const SOURCE_LABEL = 'Source: Agronomic Rule-Based Advisory';
        aiIrrigationConf.textContent = SOURCE_LABEL;
        aiDiseaseConf.textContent = SOURCE_LABEL;
        aiGrowthConf.textContent = SOURCE_LABEL;

        aiIrrigationCard.className = `card ai-card ${urgencyToClass(result.irrigation.urgency)}`;
        aiDiseaseCard.className = `card ai-card ${urgencyToClass(result.disease.urgency)}`;
        aiGrowthCard.className = `card ai-card ${urgencyToClass(result.growth.urgency)}`;
    }

    function urgencyToClass(urgency) {
        if (urgency === 'alert') return 'ai-alert';
        if (urgency === 'warning') return 'ai-warning';
        return 'ai-good';
    }

    // ============================================================
    // REAL-TIME AIML ANALYTICS
    // ============================================================
    function updateAIAnalytics(m, t, h) {
        if (typeof AIEngine === 'undefined') return;

        const results = AIEngine.processNewReading(m, t, h);

        if (!results.isReady) {
            const n = AIEngine.history.times.length;
            const needed = AIEngine.MIN_READINGS;
            aiHealthVal.textContent = results.healthScore !== null ? results.healthScore : '--';
            aiHealthDesc.textContent = `Gathering baseline (${n}/${needed} readings)...`;
            return;
        }

        // 1. Health Score
        aiHealthVal.textContent = results.healthScore;
        if (results.healthScore >= 80) aiHealthDesc.textContent = "Excellent ginger growing conditions.";
        else if (results.healthScore >= 50) aiHealthDesc.textContent = "Sub-optimal conditions. Check moisture/temperature.";
        else aiHealthDesc.textContent = "High stress environment! Immediate action needed.";

        // 2. Anomaly Alert
        if (results.anomaly) {
            anomalyCard.classList.add('anomaly-active');
            aiAnomalyVal.textContent = results.anomaly.type;
            aiAnomalyDesc.textContent = results.anomaly.msg;
            addLog(`🚨 Anomaly: ${results.anomaly.type} — ${results.anomaly.msg}`, 'off');
        } else {
            anomalyCard.classList.remove('anomaly-active');
            aiAnomalyVal.textContent = "System Normal";
            aiAnomalyDesc.textContent = "No environmental spikes detected.";
        }

        // 3. Regression Prediction
        if (results.prediction) {
            if (results.prediction.status === "Predicting") {
                aiPredictionVal.textContent = `Critical in ~${results.prediction.minsLeft} mins`;
                aiPredictionVal.style.color = '#e74c3c';
            } else if (results.prediction.status === "Critical") {
                aiPredictionVal.textContent = "Irrigation needed now!";
                aiPredictionVal.style.color = '#e74c3c';
            } else {
                aiPredictionVal.textContent = "Stable Trend";
                aiPredictionVal.style.color = 'var(--text-dark)';
            }
            aiPredictionDesc.textContent = results.prediction.msg;
        }
    }

    // ============================================================
    // REMOTE PUMP CONTROL (manual override via Firebase)
    // Auto-irrigation is the firmware's responsibility.
    // These buttons are for manual human override only.
    // ============================================================
    function sendFirebasePumpCommand(state) {
        if (typeof db === 'undefined') return;
        db.ref('/ginger/pumpCommand').set(state)
            .then(() => addLog(`✅ Manual override: Pump ${state.toUpperCase()} command sent.`, 'on'))
            .catch(err => addLog(`❌ Firebase command error: ${err.message}`, 'off'));
    }

    btnOn.addEventListener('click', () => {
        if (!hasRealData) { addLog('⚠️ No real data yet. Connect ESP8266 first.', 'off'); return; }
        if (btnOn.disabled) return; // Cooldown active — ignore
        addLog('👆 Manual: Sending Pump ON override to Firebase...', 'sim');
        sendFirebasePumpCommand('on');
        startPumpCooldown();
    });

    btnOff.addEventListener('click', () => {
        if (!hasRealData) { addLog('⚠️ No real data yet. Connect ESP8266 first.', 'off'); return; }
        if (btnOff.disabled) return; // Cooldown active — ignore
        addLog('👆 Manual: Sending Pump OFF override to Firebase...', 'sim');
        sendFirebasePumpCommand('off');
        startPumpCooldown();
    });

    // ============================================================
    // LOCAL ESP8266 DIRECT CONNECTION (backup sync)
    // ============================================================
    btnConnect.addEventListener('click', () => {
        const ip = espIpInput.value.trim();

        // Basic IP address validation to prevent SSRF/misuse.
        // Accepts all standard private ranges: 10.x.x.x, 172.x.x.x, 192.168.x.x
        const ipPattern = /^(10|172|192\.168)\.\d{1,3}\.\d{1,3}(\.\d{1,3})?$/;
        if (!ip || !ipPattern.test(ip)) {
            connectionStatus.textContent = 'Invalid IP. Must be a private network address (e.g., 192.168.1.100 or 172.16.0.5).';
            return;
        }

        // Prevent starting a second poll interval if already connected
        if (pollingInterval) {
            clearInterval(pollingInterval);
            pollingInterval = null;
        }

        espIp = ip;
        connectLocalESP();
    });

    function connectLocalESP() {
        connectionStatus.textContent = `Connecting to ${espIp}...`;
        btnConnect.disabled = true;

        fetch(`http://${espIp}/api/data`)
            .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
            .then(data => {
                isConnected = true;
                connectionStatus.textContent = `✅ Connected to ${espIp}`;
                btnConnect.innerHTML = '<i class="fa-solid fa-check"></i> Connected';
                btnConnect.style.backgroundColor = 'var(--primary-green)';
                addLog(`✅ Direct connection to ESP8266 at ${espIp}`, 'sim');
                syncLocalToFirebase(data);
                pollingInterval = setInterval(pollLocalESP, 2000);
            })
            .catch(err => {
                isConnected = false;
                connectionStatus.textContent = `❌ Failed — ${err.message}. Firebase cloud is still active.`;
                btnConnect.disabled = false;
                btnConnect.innerHTML = '<i class="fa-solid fa-link"></i> Connect Direct';
                btnConnect.style.backgroundColor = '';
            });
    }

    function pollLocalESP() {
        fetch(`http://${espIp}/api/data`)
            .then(r => r.json())
            .then(data => syncLocalToFirebase(data))
            .catch(() => addLog('⚠️ Local poll failed — Firebase cloud still active.', 'off'));
    }

    function syncLocalToFirebase(data) {
        // Validate data from local ESP before pushing upstream
        if (
            typeof data.moisture !== 'number' || isNaN(data.moisture) ||
            typeof data.temperature !== 'number' || isNaN(data.temperature) ||
            typeof data.humidity !== 'number' || isNaN(data.humidity)
        ) {
            addLog('⚠️ Local ESP returned invalid sensor data. Sync skipped.', 'off');
            return;
        }

        if (
            data.moisture < 0 || data.moisture > 100 ||
            data.temperature < -40 || data.temperature > 80 ||
            data.humidity < 0 || data.humidity > 100
        ) {
            addLog(`⚠️ Local ESP data out of range (M:${data.moisture} T:${data.temperature} H:${data.humidity}). Sync skipped.`, 'off');
            return;
        }

        if (typeof db !== 'undefined') {
            db.ref('/ginger').update({
                moisture: data.moisture,
                temperature: data.temperature,
                humidity: data.humidity,
                pumpStatus: data.pumpStatus
            });
        }
    }

    // ============================================================
    // FIREBASE STATUS BADGE
    // ============================================================
    function setFirebaseStatus(text, connected) {
        firebaseStatusText.textContent = text;
        if (connected === true) {
            firebaseBadge.className = 'firebase-badge firebase-connected';
            globalStatusDot.className = 'status-dot dot-on';
            globalStatusText.textContent = 'Firebase Live';
        } else if (connected === false) {
            firebaseBadge.className = 'firebase-badge firebase-error';
            globalStatusDot.className = 'status-dot dot-off';
            globalStatusText.textContent = 'No Device Signal';
        } else {
            firebaseBadge.className = 'firebase-badge firebase-connecting';
            globalStatusDot.className = 'status-dot dot-off';
            globalStatusText.textContent = 'Connecting...';
        }
    }

    // ============================================================
    // LOGS (capped at MAX_LOGS entries to prevent DOM bloat)
    // ============================================================
    function addLog(message, type) {
        const ts = new Date().toLocaleTimeString([], { hour12: true, hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const entry = document.createElement('div');
        entry.className = `log-entry log-${type}`;

        const timeSpan = document.createElement('span');
        timeSpan.className = 'log-time';
        timeSpan.textContent = `[${ts}]`;

        // Use textContent for the message to prevent XSS from log strings
        const msgSpan = document.createElement('span');
        msgSpan.textContent = ` ${message}`;

        entry.appendChild(timeSpan);
        entry.appendChild(msgSpan);
        logsContainer.appendChild(entry);

        // Trim oldest entries if over cap
        while (logsContainer.children.length > MAX_LOGS) {
            logsContainer.removeChild(logsContainer.firstChild);
        }

        logsContainer.scrollTop = logsContainer.scrollHeight;
    }

    // Reset the AI engine singleton so stale history from previous page
    // loads doesn't corrupt new session analytics
    if (typeof AIEngine !== 'undefined') AIEngine.reset();

    addLog('🌿 Smart Ginger Cultivation Dashboard started. Awaiting real ESP8266 data via Firebase...', 'sim');

    startFirebaseListener();
    fetchWeather();
    setInterval(fetchWeather, 5 * 60 * 1000); // Refresh weather every 5 minutes

});
