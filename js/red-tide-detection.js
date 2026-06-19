import { db } from './firebase-init.js';
import { doc, updateDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// --- Configuration: Define the thresholds for a red tide warning ---
const RANGES = {
    ph: { min: 8.0, max: 8.5 },          // Optimal alkaline range for Pyrodinium blooms
    temperature: { min: 29, max: 32 },   // Optimal thermal window for Pyrodinium growth
    turbidity: { min: 15, max: 80 }      // Favorable nutrient enrichment range (NTU)
};

// --- State Management: Store the latest readings ---
let currentReadings = {
    ph: null,
    salinity: null,
    temperature: null,
    turbidity: null
};

// --- DOM Elements ---
let warningBanner;
let confirmButton;

/**
 * Updates the system status document in Firestore.
 */
async function updateSystemStatus(isPossible) {
    const systemInfoRef = doc(db, 'tblSystemInfo', 'system_status');
    console.log(`Updating Firestore: isRedTidePossible to ${isPossible}`);

    try {
        if (isPossible) {
            await updateDoc(systemInfoRef, {
                isRedTidePossible: true
            });
        } else {
            await updateDoc(systemInfoRef, {
                isRedTidePossible: false,
                redTideConfirmed: false 
            });
            
            if (confirmButton) {
                confirmButton.disabled = false;
                confirmButton.textContent = 'Confirm Red Tide';
            }
        }
        console.log("Firestore status updated successfully.");
    } catch (error) {
        console.error("Error updating Firestore system status:", error);
    }
}

/**
 * Checks if the current sensor readings fall within any of the warning ranges.
 */
function checkConditions() {
    if (!warningBanner) return; 

    let dangerousConditions = 0;

    for (const key in currentReadings) {
        // 💡 FIX: Check if this sensor actually exists in RANGES before checking min/max
        // This prevents the error when the loop hits 'salinity'
        if (!RANGES[key]) continue; 
        
        // Also check if we actually have a reading (not null)
        if (currentReadings[key] === null) continue;

        const value = parseFloat(currentReadings[key]);
        
        if (value >= RANGES[key].min && value <= RANGES[key].max) {
            dangerousConditions++;
        }
    }

    if (dangerousConditions >= 2) {
        // --- POSITIVE STATUS ---
        warningBanner.classList.remove('is-hidden');
        updateSystemStatus(true);
    } else {
        // --- NEGATIVE STATUS ---
        warningBanner.classList.add('is-hidden');
        updateSystemStatus(false);
    }
}

/**
 * Receives a new sensor reading and triggers a condition check.
 */
export function updateSensorReading(sensorType, value) {
    if (currentReadings.hasOwnProperty(sensorType)) {
        currentReadings[sensorType] = value;
        checkConditions();
    }
}

/**
 * Initializes the module by grabbing the necessary DOM elements.
 */
export function initializeRedTideDetection() {
    warningBanner = document.getElementById('red-tide-warning');
    confirmButton = document.getElementById('confirm-red-tide');
    const dismissButton = document.getElementById('dismiss-warning');

    if (dismissButton) {
        dismissButton.addEventListener('click', () => {
            warningBanner.classList.add('is-hidden');
        });
    }

    // Initial check
    checkConditions();
    console.log("Red Tide Detection Initialized.");
}