import { db, auth } from './firebase-init.js';
import { collection, query, orderBy, limit, onSnapshot, doc, updateDoc, getDocs, where, Timestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { createAllCharts, updateChart, clearAllCharts, updateChartWithDataSet } from './charts.js';
import { initializeDashboard } from './dashboard-sections.js';
import { updateSensorReading, initializeRedTideDetection } from './red-tide-detection.js';
import { initializeAnalytics } from './analytics.js';
import { LiveColorDetection } from './color-detection.js';
import { initializeBeginnerGuide, updateSensorStatusIndicator } from './beginner-guide.js';

let activeListeners = [];
let currentHistoricalData = {};
let colorDetector = null; // Live color detection instance

// Variables for Location Logic
let lastFetchedLat = 0;
let lastFetchedLng = 0;
let hasFoundLocation = false; // Flag to prevent spamming the history search

// --- 1. UNIFIED SENSOR LISTENER ---
function createUnifiedListener() {
    // Listen to the latest 1 reading
    const sensorQuery = query(collection(db, "tblWaterQuality"), orderBy("date_time", "desc"), limit(1));

    return onSnapshot(sensorQuery, (snapshot) => {
        if (snapshot.empty) return;

        snapshot.forEach(doc => {
            const data = doc.data();
            const timestamp = data.date_time.toDate();

            // 1. Update pH
            const phVal = data.ph || 0;
            document.getElementById('phValue').textContent = phVal.toFixed(2);
            updateChart('phChart', { value: phVal, timestamp: timestamp });
            updateSensorReading('ph', phVal);
            updateSensorStatusIndicator('ph', phVal);

            // 2. Update Turbidity
            const turbVal = data.turbidity || 0;
            document.getElementById('turbidityValue').textContent = turbVal.toFixed(2);
            updateChart('turbidityChart', { value: turbVal, timestamp: timestamp });
            updateSensorReading('turbidity', turbVal);
            updateSensorStatusIndicator('turbidity', turbVal);

            // 3. Update Temperature
            const tempVal = data.temperature || 0;
            document.getElementById('temperatureValue').textContent = tempVal.toFixed(2);
            updateChart('temperatureChart', { value: tempVal, timestamp: timestamp });
            updateSensorReading('temperature', tempVal);
            updateSensorStatusIndicator('temperature', tempVal);

            // 4. Update Location (Address)
            // Case A: The LIVE reading is valid (not 0.0) -> Use it immediately.
            if (data.latitude && data.longitude && (data.latitude !== 0 || data.longitude !== 0)) {
                updateLocationUI(data.latitude, data.longitude);
                hasFoundLocation = true; // We are good, no need to search history.
            }
            // Case B: The LIVE reading is 0.0 (Searching...) AND we haven't found a location yet.
            else if (!hasFoundLocation) {
                fetchLastKnownLocation(); // 💡 Trigger the smart fallback
            }

            // 5. Update Signal (Simulated)
            const signalEl = document.getElementById('signalValue');
            if (signalEl) signalEl.textContent = "-45 dBm";
        });
    });
}

// --- 💡 SMART FALLBACK: Fetch Last Known Location (FOR THE DAY) ---
async function fetchLastKnownLocation() {
    if (hasFoundLocation) return;
    hasFoundLocation = true; 

    const gpsEl = document.getElementById('gpsValue');
    if (gpsEl) gpsEl.textContent = "Locating...";

    try {
        // 1. Get the Timestamp for "Start of Today" (Midnight)
        const today = new Date();
        today.setHours(0, 0, 0, 0); // Set time to 00:00:00
        const startOfDay = Timestamp.fromDate(today);

        // 2. Query ALL records from the start of today, ordered by latest first
        // We REMOVED 'limit(100)' and replaced it with the Date Filter
        const q = query(
            collection(db, "tblWaterQuality"), 
            where("date_time", ">=", startOfDay), 
            orderBy("date_time", "desc")
        );
        
        const snapshot = await getDocs(q);
        
        let foundValid = false;

        // 3. Loop through today's data to find the first non-zero coordinate
        for (const doc of snapshot.docs) {
            const d = doc.data();
            
            // Check if valid
            if (d.latitude && d.longitude && (d.latitude !== 0 || d.longitude !== 0)) {
                console.log("Found last known location from today:", d.latitude, d.longitude);
                
                // Update UI immediately
                updateLocationUI(d.latitude, d.longitude); 
                
                foundValid = true;
                return; // Stop the loop, we found the latest one!
            }
        }

        // 4. If we checked ALL of today's records and found nothing:
        if (!foundValid && gpsEl) gpsEl.textContent = "No Signal Today";

    } catch (e) {
        console.error("Error finding last location:", e);
        if (gpsEl) gpsEl.textContent = "Error";
    }
}

// --- REVERSE GEOCODING (Coords -> Address) ---
async function updateLocationUI(lat, lng) {
    const gpsEl = document.getElementById('gpsValue');
    if (!gpsEl) return;

    // Optimization: Only fetch address if location changed by ~11 meters
    if (Math.abs(lat - lastFetchedLat) < 0.0001 && Math.abs(lng - lastFetchedLng) < 0.0001) {
        return;
    }

    lastFetchedLat = lat;
    lastFetchedLng = lng;

    try {
        // Use OpenStreetMap Nominatim API (Free)
        const response = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`);
        const data = await response.json();

        if (data && data.display_name) {
            // Clean up the address (take first 3 parts)
            const parts = data.display_name.split(',').slice(0, 3).join(',');
            gpsEl.textContent = parts;
        } else {
            gpsEl.textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        }
    } catch (error) {
        console.error("Geocoding error:", error);
        gpsEl.textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    }
}

// --- 2. WATER COLOR LISTENER ---
function createWaterColorListener() {
    const recordsQuery = query(collection(db, "tblWaterColor"), orderBy("date_time", "desc"), limit(1));
    return onSnapshot(recordsQuery, (snapshot) => {
        if (snapshot.empty) return;
        snapshot.forEach(doc => {
            updateWaterColorUI(doc.data().colorName);
        });
    });
}

// --- 2B. LIVE COLOR DETECTION ---
function initializeLiveColorDetection() {
    if (colorDetector) {
        colorDetector.stop();
    }

    colorDetector = new LiveColorDetection('liveVideo', (colorResult) => {
        // Update UI with detected color
        const colorText = `${colorResult.name} (${colorResult.confidence.toFixed(0)}% confidence)`;
        updateWaterColorUI(colorResult.name, colorText, colorResult.rgb);
    });

    // Don't start automatically - wait for camera section to be active
    console.log('Color detector initialized (not started yet)');
}

// --- 2C. START/STOP COLOR DETECTION BASED ON ACTIVE SECTION ---
function setupColorDetectionToggle() {
    window.addEventListener('sectionChanged', (event) => {
        const section = event.detail.section;
        
        if (section === 'camera') {
            // Start color detection when camera tab is active
            if (colorDetector && !colorDetector.isRunning) {
                console.log('Starting color detection (camera tab active)');
                colorDetector.start(2000);
            }
        } else {
            // Stop color detection when leaving camera tab
            if (colorDetector && colorDetector.isRunning) {
                console.log('Stopping color detection (left camera tab)');
                colorDetector.stop();
                // Reset UI to default
                updateWaterColorUI('Clear', 'Not monitoring');
            }
        }
    });
}

// --- 3. VIDEO STREAM LISTENER ---
function createVideoStreamListener() {
    const videoDocRef = doc(db, "tblSystemInfo", "latest_video");
    return onSnapshot(videoDocRef, (doc) => {
        if (!doc.exists()) return;
        const videoStreamUrl = doc.data().videoStreamUrl;
        const videoEl = document.getElementById('liveVideo');
        if (videoEl && videoStreamUrl && videoEl.src !== videoStreamUrl) {
            videoEl.src = videoStreamUrl;
        }
    });
}

function updateWaterColorUI(waterColorString, displayText = null, rgb = null) {
    const waterColor = waterColorString ? waterColorString.toLowerCase() : 'default';
    const colorEl = document.getElementById('waterColorValue');

    if (colorEl) {
        colorEl.textContent = displayText || waterColorString || 'Unknown';
        colorEl.className = '';
        if (waterColor.includes('red')) colorEl.classList.add('color-red');
        else if (waterColor.includes('green')) colorEl.classList.add('color-green');
        else colorEl.classList.add('color-clear');

        // Optionally show RGB values in the title tooltip
        if (rgb) {
            colorEl.title = `RGB: (${rgb.r}, ${rgb.g}, ${rgb.b})`;
        }
    }
}

function detachAllListeners() {
    activeListeners.forEach(unsubscribe => unsubscribe());
    activeListeners = [];
    
    // Stop live color detection
    if (colorDetector) {
        colorDetector.stop();
    }
}

// --- 4. INITIALIZE LIVE MODE ---
function initializeLiveListeners() {
    detachAllListeners();
    clearAllCharts();
    console.log("Initializing live data...");

    // Reset flags
    hasFoundLocation = false;
    lastFetchedLat = 0;
    lastFetchedLng = 0;

    activeListeners.push(createUnifiedListener());
    updateBatteryUI();
    // Initialize color detection (but don't start it yet)
    initializeLiveColorDetection();
    // Set up toggle for color detection based on active section
    setupColorDetectionToggle();
    activeListeners.push(createVideoStreamListener());
}

function updateBatteryUI() {
    const batteryVal = document.getElementById('batteryValue');
    const batteryBar = document.getElementById('batteryBar');
    if (batteryVal && batteryBar) {
        batteryVal.textContent = "98%";
        batteryBar.style.width = "98%";
    }
}

// --- 5. RED TIDE CONFIRMATION ---
async function confirmRedTideStatus() {
    const confirmBtn = document.getElementById('confirm-red-tide');
    const systemInfoRef = doc(db, 'tblSystemInfo', 'system_status');
    try {
        await updateDoc(systemInfoRef, { redTideConfirmed: true });
        confirmBtn.textContent = 'Confirmed';
        confirmBtn.disabled = true;
    } catch (error) { console.error(error); }
}

// --- 6. INITIALIZATION ---
document.addEventListener('DOMContentLoaded', () => {
    initializeDashboard();
    initializeRedTideDetection();
    initializeAnalytics();
    createAllCharts();
    initializeBeginnerGuide(); // Initialize help tooltips and color indicators

    const logoutBtn = document.querySelector('.logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
            try {
                await signOut(auth);
                sessionStorage.clear();
                console.log('User signed out successfully');
                window.location.href = "index.html";
            } catch (error) {
                console.error('Error signing out:', error);
                // Still redirect even if there's an error
                sessionStorage.clear();
                window.location.href = "index.html";
            }
        });
    }

    const confirmBtn = document.getElementById('confirm-red-tide');
    if (confirmBtn) confirmBtn.addEventListener('click', confirmRedTideStatus);

    initializeLiveListeners();
    console.log("F.U.R.I.N.A. Dashboard Initialized.");
});