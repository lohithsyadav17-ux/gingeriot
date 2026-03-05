/**
 * ============================================================
 * FIREBASE CONFIGURATION — TEMPLATE (safe to commit)
 * ============================================================
 * 1. Copy this file to firebase_config.js
 * 2. Fill in your real Firebase project values below
 * 3. firebase_config.js is in .gitignore — it will NOT be committed
 * ============================================================
 */

const firebaseConfig = {
    apiKey: "YOUR_API_KEY",
    authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
    databaseURL: "https://YOUR_PROJECT_ID-default-rtdb.REGION.firebasedatabase.app",
    projectId: "YOUR_PROJECT_ID",
    storageBucket: "YOUR_PROJECT_ID.appspot.com",
    messagingSenderId: "YOUR_SENDER_ID",
    appId: "YOUR_APP_ID"
};

// Initialise Firebase services
firebase.initializeApp(firebaseConfig);
const db = firebase.database();
const firestore = firebase.firestore();
