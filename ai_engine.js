/**
 * ============================================================
 * REAL-TIME AIML ANALYTICS ENGINE FOR GINGER CULTIVATION
 * Works exclusively on live time-series data from ESP8266.
 *
 * Algorithms:
 *   1. Exponential Moving Average (EMA) — noise filtering
 *   2. Multi-feature weighted health score
 *   3. Z-Score anomaly detection (moisture, temp, humidity)
 *   4. Linear regression — time-to-critical moisture prediction
 * ============================================================
 */

const AIEngine = {

    // Time-series history (capped at MAX_HISTORY)
    history: {
        moisture: [],
        temperature: [],
        humidity: [],
        times: []
    },

    // EMA state
    ema: {
        moisture: null,
        temperature: null,
        humidity: null
    },

    // Constants
    MAX_HISTORY: 20,
    MIN_READINGS: 5,   // Minimum readings before analytics activate
    CRITICAL_MOISTURE: 55,   // Threshold that triggers irrigation
    Z_SCORE_THRESHOLD: 2.5,  // Z-score at which a reading is flagged as anomaly

    /**
     * Call reset() on page load to clear stale in-memory history
     * from previous sessions (mitigates module singleton persistence).
     */
    reset() {
        this.history.moisture = [];
        this.history.temperature = [];
        this.history.humidity = [];
        this.history.times = [];
        this.ema.moisture = null;
        this.ema.temperature = null;
        this.ema.humidity = null;
    },

    /**
     * Main entry point — called on every new validated sensor reading.
     * @param {number} m - Soil moisture (%)
     * @param {number} t - Temperature (°C)
     * @param {number} h - Humidity (%)
     * @returns {Object} Analytics results
     */
    processNewReading(m, t, h) {
        // Guard: only process valid numeric data
        if (isNaN(m) || isNaN(t) || isNaN(h)) {
            return { healthScore: null, anomaly: null, prediction: null, isReady: false };
        }

        // 1. EMA noise filtering
        this.updateEMA(m, t, h);

        // 2. Push to history (ring buffer)
        const now = Date.now();
        this.history.moisture.push(m);
        this.history.temperature.push(t);
        this.history.humidity.push(h);
        this.history.times.push(now);

        if (this.history.times.length > this.MAX_HISTORY) {
            this.history.moisture.shift();
            this.history.temperature.shift();
            this.history.humidity.shift();
            this.history.times.shift();
        }

        const n = this.history.times.length;

        // Always compute health score (even with few readings)
        const healthScore = this.calculateHealthScore(m, t, h);

        // Need MIN_READINGS for statistically meaningful anomaly/prediction
        if (n < this.MIN_READINGS) {
            return { healthScore, anomaly: null, prediction: null, isReady: false };
        }

        // 3. Z-Score anomaly detection across all three features
        const anomaly = this.detectAnomalies(m, t, h);

        // 4. Linear regression prediction
        const prediction = this.predictCriticalTime();

        return { healthScore, anomaly, prediction, isReady: true, ema: this.ema };
    },

    /**
     * 1. Exponential Moving Average (alpha = 0.3)
     * Gives 30% weight to new reading, 70% to history.
     */
    updateEMA(m, t, h) {
        const alpha = 0.3;
        if (this.ema.moisture === null) {
            this.ema.moisture = m;
            this.ema.temperature = t;
            this.ema.humidity = h;
        } else {
            this.ema.moisture = (alpha * m) + ((1 - alpha) * this.ema.moisture);
            this.ema.temperature = (alpha * t) + ((1 - alpha) * this.ema.temperature);
            this.ema.humidity = (alpha * h) + ((1 - alpha) * this.ema.humidity);
        }
    },

    /**
     * 2. Multi-feature Weighted Health Score (0–100)
     * Weights derived from ginger cultivation domain knowledge:
     *   Moisture 50% — most critical factor
     *   Temperature 30% — major growth driver
     *   Humidity 20% — disease and stress indicator
     */
    calculateHealthScore(moisture, temp, humidity) {
        // Moisture score (0/30/50)
        let mScore = 0;
        if (moisture >= 60 && moisture <= 80) mScore = 50; // Optimal
        else if (moisture > 40 && moisture < 90) mScore = 30; // Sub-optimal
        else mScore = 10; // Stress

        // Temperature score (0/15/30)
        let tScore = 0;
        if (temp >= 22 && temp <= 30) tScore = 30; // Optimal
        else if (temp > 15 && temp < 35) tScore = 15; // Tolerable
        else tScore = 5;  // Stress

        // Humidity score (0/10/20)
        let hScore = 0;
        if (humidity >= 70 && humidity <= 90) hScore = 20; // Optimal
        else if (humidity > 50 && humidity < 95) hScore = 10; // Tolerable
        else hScore = 5;  // Stress

        return mScore + tScore + hScore;
    },

    /**
     * 3. Z-Score Anomaly Detection
     * Checks all three features — not just temperature.
     * Returns the most severe anomaly found, or null.
     */
    detectAnomalies(m, t, h) {
        const candidates = [
            { label: 'Moisture Spike', values: this.history.moisture, current: m, unit: '%' },
            { label: 'Temperature Spike', values: this.history.temperature, current: t, unit: '°C' },
            { label: 'Humidity Spike', values: this.history.humidity, current: h, unit: '%' }
        ];

        let worstAnomaly = null;

        for (const c of candidates) {
            const arr = c.values;
            const n = arr.length;
            const mean = arr.reduce((a, b) => a + b, 0) / n;
            const variance = arr.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / n;
            const stdDev = Math.sqrt(variance);

            if (stdDev === 0) continue; // No variance — no anomaly possible

            const zScore = Math.abs((c.current - mean) / stdDev);

            if (zScore > this.Z_SCORE_THRESHOLD) {
                // Track the single highest Z-score anomaly to avoid UI noise
                if (!worstAnomaly || zScore > worstAnomaly.zScore) {
                    worstAnomaly = {
                        type: c.label,
                        zScore: parseFloat(zScore.toFixed(2)),
                        msg: `${c.label.split(' ')[0]} deviated sharply from baseline (avg: ${mean.toFixed(1)}${c.unit}, current: ${c.current.toFixed(1)}${c.unit}, Z=${zScore.toFixed(1)}).`
                    };
                }
            }
        }

        return worstAnomaly;
    },

    /**
     * 4. Linear Regression (Least Squares)
     * Predicts when soil moisture will drop below CRITICAL_MOISTURE.
     * Only activates when there is a clear downward trend (negative slope).
     */
    predictCriticalTime() {
        const y = this.history.moisture;
        // Convert timestamps to minutes from first reading for numerical stability
        const x = this.history.times.map(t => (t - this.history.times[0]) / 60000);
        const n = x.length;

        if (n < this.MIN_READINGS || x[n - 1] === 0) return null;

        let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
        for (let i = 0; i < n; i++) {
            sumX += x[i];
            sumY += y[i];
            sumXY += x[i] * y[i];
            sumXX += x[i] * x[i];
        }

        const denom = (n * sumXX - sumX * sumX);
        if (denom === 0) return null; // Degenerate case

        const slope = (n * sumXY - sumX * sumY) / denom;
        const intercept = (sumY - slope * sumX) / n;

        // Only predict if moisture is actually declining
        if (slope >= -0.01) {
            return {
                status: "Stable",
                msg: "Moisture trend is stable or rising. No concern."
            };
        }

        // Solve for x when y = CRITICAL_MOISTURE: x = (y - b) / m
        const targetX_mins = (this.CRITICAL_MOISTURE - intercept) / slope;
        const currentMins = x[n - 1];
        const minutesLeft = Math.round(targetX_mins - currentMins);

        // Already at or below critical
        if (minutesLeft <= 0) {
            return {
                status: "Critical",
                msg: "Moisture is currently at or below critical threshold. Irrigate now."
            };
        }

        // Sanity cap: predictions > 24h away are not actionable
        if (minutesLeft > 1440) {
            return {
                status: "Stable",
                msg: "Predicted time to critical level exceeds 24 hours. Monitor normally."
            };
        }

        return {
            status: "Predicting",
            minsLeft: minutesLeft,
            msg: `At current rate, critical moisture (${this.CRITICAL_MOISTURE}%) will be reached in ~${minutesLeft} min.`
        };
    }
};
