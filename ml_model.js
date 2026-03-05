/**
 * ============================================================
 * Ginger Cultivation Advisory Model
 * Type: Rule-Based Decision Tree
 *
 * Based on agronomic research for Zingiber officinale (Ginger):
 *   - Soil Moisture: 0–100%
 *   - Temperature:  15–40°C
 *   - Humidity:     30–100%
 *
 * NOTE: This is a deterministic rule-based system, NOT a
 * statistically trained machine learning model. Labels are
 * derived from published ginger cultivation guidelines.
 * No confidence probability is claimed or implied.
 *
 * Outputs: { irrigation: {label}, disease: {label}, growth: {label} }
 * ============================================================
 */

const GingerMLModel = (() => {

    // -------------------------------------------------------
    // MODEL METADATA
    // -------------------------------------------------------
    const MODEL_INFO = {
        type: "Rule-Based Decision Tree",
        basis: "Agronomic thresholds for Zingiber officinale",
        version: "2.0.0"
    };

    // -------------------------------------------------------
    // DECISION TREE NODES
    // Structure: { feature, threshold, left, right } or Leaf { label, urgency }
    // Features: 0 = moisture, 1 = temperature, 2 = humidity
    // urgency: "ok" | "warning" | "alert"
    // -------------------------------------------------------

    // --- IRRIGATION TREE ---
    const irrigationTree = {
        feature: 0, threshold: 55,
        left: {  // moisture < 55
            feature: 1, threshold: 32,
            left: {  // temp < 32 (normal heat)
                feature: 2, threshold: 50,
                left: { label: "🚨 Critical: Irrigate Immediately!", urgency: "alert" }, // very dry + low humidity
                right: { label: "🚨 Irrigate Now — Soil too dry for ginger!", urgency: "alert" }
            },
            right: { // temp ≥ 32 (heat stress)
                label: "🔥 Urgent: Irrigate + Provide Shade. Heat stress detected!", urgency: "alert"
            }
        },
        right: {  // moisture ≥ 55
            feature: 0, threshold: 80,
            left: { // 55 ≤ moisture ≤ 80 (optimal)
                feature: 1, threshold: 30,
                left: { label: "✅ Optimal soil moisture. No irrigation needed.", urgency: "ok" },
                right: { label: "✅ Good moisture. Reduce irrigation frequency in heat.", urgency: "ok" }
            },
            right: { // moisture > 80 (overwatered)
                feature: 2, threshold: 85,
                left: { label: "🛑 Stop Irrigation! Overwatered — root rot risk.", urgency: "alert" },
                right: { label: "🛑 Critical Overwatering + High Humidity. Drain urgently!", urgency: "alert" }
            }
        }
    };

    // --- DISEASE RISK TREE ---
    const diseaseTree = {
        feature: 2, threshold: 90,  // humidity
        left: {  // humidity < 90
            feature: 2, threshold: 70,
            left: {  // humidity < 70
                feature: 1, threshold: 28,
                left: { label: "🟡 Spider Mite risk. Low humidity — monitor leaves.", urgency: "warning" },
                right: { label: "🟡 Dry stress. Increase humidity & mulching.", urgency: "warning" }
            },
            right: {  // 70 ≤ humidity < 90
                feature: 0, threshold: 80,
                left: { label: "🟢 Low disease risk. Conditions are favorable.", urgency: "ok" },
                right: { label: "🟡 Moist soil + moderate humidity. Watch for fungal spots.", urgency: "warning" }
            }
        },
        right: {  // humidity ≥ 90
            feature: 1, threshold: 28,
            left: {  // temp < 28
                label: "🔴 High Risk: Pythium soft rot. Improve drainage & air circulation.", urgency: "alert"
            },
            right: {  // temp ≥ 28
                feature: 0, threshold: 70,
                left: { label: "🔴 Bacterial wilt risk. High heat + humidity. Apply neem oil.", urgency: "alert" },
                right: { label: "🔴 Severe: Root rot + leaf blight highly likely. Act now!", urgency: "alert" }
            }
        }
    };

    // --- GROWTH STATUS TREE ---
    const growthTree = {
        feature: 1, threshold: 22,  // temperature
        left: {  // temp < 22
            feature: 1, threshold: 18,
            left: { label: "❄️ Too cold. Ginger dormant below 18°C. Use greenhouse cover.", urgency: "alert" },
            right: { label: "🌡️ Sub-optimal temp (18–22°C). Growth will be slow.", urgency: "warning" }
        },
        right: {  // temp ≥ 22
            feature: 1, threshold: 30,
            left: {  // 22 ≤ temp ≤ 30 (optimal)
                feature: 0, threshold: 55,
                left: {
                    label: "⚠️ Good temperature, but soil too dry. Irrigate for best growth.", urgency: "warning"
                },
                right: {
                    feature: 0, threshold: 80,
                    left: { label: "🌱 Ideal! Active vegetative growth. Apply organic mulch.", urgency: "ok" },
                    right: { label: "💧 Good temp but waterlogged. Drain to avoid stunted growth.", urgency: "warning" }
                }
            },
            right: {  // temp > 30
                feature: 1, threshold: 35,
                left: { label: "☀️ Mild heat stress (30–35°C). Provide afternoon shade.", urgency: "warning" },
                right: { label: "🌡️ Extreme heat (>35°C). Ginger rhizomes may shrivel. Shade urgently!", urgency: "alert" }
            }
        }
    };

    // -------------------------------------------------------
    // TREE TRAVERSAL
    // -------------------------------------------------------
    function traverse(node, features) {
        if (node.label !== undefined) return node; // Leaf node
        const val = features[node.feature];
        return val < node.threshold
            ? traverse(node.left, features)
            : traverse(node.right, features);
    }

    // -------------------------------------------------------
    // PUBLIC API
    // -------------------------------------------------------
    function predict(moisture, temperature, humidity) {
        // Validate inputs — refuse to advise on obviously invalid sensor data
        if (
            typeof moisture !== 'number' || isNaN(moisture) ||
            typeof temperature !== 'number' || isNaN(temperature) ||
            typeof humidity !== 'number' || isNaN(humidity)
        ) {
            return {
                irrigation: { label: "⚠️ Sensor data invalid — check connection.", urgency: "alert" },
                disease: { label: "⚠️ Sensor data invalid — check connection.", urgency: "alert" },
                growth: { label: "⚠️ Sensor data invalid — check connection.", urgency: "alert" },
                invalid: true
            };
        }

        const features = [moisture, temperature, humidity];
        const irrigation = traverse(irrigationTree, features);
        const disease = traverse(diseaseTree, features);
        const growth = traverse(growthTree, features);

        return {
            irrigation: { label: irrigation.label, urgency: irrigation.urgency },
            disease: { label: disease.label, urgency: disease.urgency },
            growth: { label: growth.label, urgency: growth.urgency }
        };
    }

    return { predict, MODEL_INFO };
})();
