// ==========================================
// 🎮 F.U.R.I.N.A. INSTANT WI-FI CONTROL
// ==========================================

import { db } from './firebase-init.js';
import { doc, getDoc } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

let BOAT_IP = null; // Will be fetched from Firestore
let lastCommand = 's'; // Tracks state to prevent spamming
let isKeyPressed = false;
let controlsEnabled = false; // Disable until IP is loaded 

// Map Keys to DOM Elements for Visual Feedback
const keyMap = {
    'w': document.querySelector('[data-command="accelerate"]'),
    'a': document.querySelector('[data-command="left"]'),
    'd': document.querySelector('[data-command="right"]')
};

// ==========================================
// 0. FETCH BOAT IP FROM FIRESTORE
// ==========================================

async function loadBoatIP() {
    try {
        console.log('🔍 Fetching Boat IP from Firestore...');
        const docRef = doc(db, 'tblSystemInfo', 'boatInfo');
        const docSnap = await getDoc(docRef);
        
        if (docSnap.exists()) {
            BOAT_IP = docSnap.data().boatIP;
            console.log(`✅ Boat IP Loaded: ${BOAT_IP}`);
            controlsEnabled = true;
            showStatus('🟢 Connected to Boat', 'success');
        } else {
            console.error('❌ Boat IP not found in Firestore');
            showStatus('❌ Boat Offline - IP Not Found', 'error');
        }
    } catch (error) {
        console.error('❌ Failed to fetch Boat IP:', error);
        showStatus('❌ Cannot Connect to Database', 'error');
    }
}

function showStatus(message, type) {
    // Display status in console and optionally update UI
    console.log(message);
    // You can add a visual status indicator on your dashboard here
}

// Load IP immediately when script loads
loadBoatIP();

// ==========================================
// 1. KEYBOARD CONTROLS (W, A, D)
// ==========================================

document.addEventListener('keydown', (e) => {
    if (!controlsEnabled) return; // Ignore if IP not loaded
    const key = e.key.toLowerCase();
    
    // Only act if it's W, A, or D and we aren't already holding it
    if (['w', 'a', 'd'].includes(key) && !isKeyPressed) {
        isKeyPressed = true;
        highlightButton(key, true); 
        sendCommand(key); 
    }
});

document.addEventListener('keyup', (e) => {
    if (!controlsEnabled) return; // Ignore if IP not loaded
    const key = e.key.toLowerCase();

    if (key === 'w') {
        isKeyPressed = false;
        highlightButton(key, false); 
        sendCommand('s'); // STOP motor when W released
    } else if (['a', 'd'].includes(key)) {
        isKeyPressed = false;
        highlightButton(key, false); 
        sendCommand('center'); // Return servo to center when released
    }
});

// ==========================================
// 2. MOUSE & TOUCH CONTROLS (Clicking the UI)
// ==========================================

// Add listeners to the on-screen buttons
setupButton('w', keyMap['w']);
setupButton('a', keyMap['a']);
setupButton('d', keyMap['d']);

function setupButton(commandKey, element) {
    if (!element) return;

    // Mouse Down (Start)
    element.addEventListener('mousedown', (e) => {
        if (!controlsEnabled) return; // Ignore if IP not loaded
        e.preventDefault(); // Prevent text selection
        highlightButton(commandKey, true);
        sendCommand(commandKey);
    });

    // Mouse Up (Stop)
    element.addEventListener('mouseup', (e) => {
        if (!controlsEnabled) return; // Ignore if IP not loaded
        e.preventDefault();
        highlightButton(commandKey, false);
        sendCommand('s');
    });

    // Mouse Leave (Safety Stop if you drag mouse off button)
    element.addEventListener('mouseleave', () => {
        highlightButton(commandKey, false);
        sendCommand('s');
    });

    // --- Touch Support (Mobile/Tablet) ---
    element.addEventListener('touchstart', (e) => {
        if (!controlsEnabled) return; // Ignore if IP not loaded
        e.preventDefault(); 
        highlightButton(commandKey, true);
        sendCommand(commandKey);
    });

    element.addEventListener('touchend', (e) => {
        if (!controlsEnabled) return; // Ignore if IP not loaded
        e.preventDefault();
        highlightButton(commandKey, false);
        sendCommand('s');
    });
}

// ==========================================
// 3. NETWORK LOGIC (DIRECT FETCH)
// ==========================================

function sendCommand(cmd) {
    if (!BOAT_IP || !controlsEnabled) {
        console.warn('⚠️ Cannot send command - Boat IP not loaded');
        return;
    }
    
    // Optimization: Don't spam the same command (unless it's 's' to be safe)
    if (cmd === lastCommand && cmd !== 's') return;
    lastCommand = cmd;

    console.log(`📡 Sending: ${cmd.toUpperCase()} to ${BOAT_IP}`);

    // The Magic: Direct HTTP Request to ESP32
    // We use mode: 'cors' because the boat is on a different IP than the web app
    fetch(`${BOAT_IP}/${cmd}`, { 
        method: 'GET',
        mode: 'cors', 
    })
    .then(response => {
        if (!response.ok) console.warn("Boat might be busy...");
    })
    .catch(error => {
        console.error("❌ Boat Offline or IP Changed!", error);
        showStatus('❌ Lost Connection to Boat', 'error');
    });
}

// ==========================================
// 4. VISUAL EFFECTS
// ==========================================

function highlightButton(key, isActive) {
    const element = keyMap[key];
    if (element) {
        if (isActive) {
            element.style.transform = "scale(0.95)";
            element.style.backgroundColor = "rgba(0, 212, 255, 0.2)"; // Cyan glow
            element.style.borderColor = "#00d4ff";
            element.style.boxShadow = "0 0 15px rgba(0, 212, 255, 0.4)";
        } else {
            element.style.transform = "scale(1)";
            element.style.backgroundColor = ""; 
            element.style.borderColor = "";
            element.style.boxShadow = "";
        }
    }
}

console.log('🎮 F.U.R.I.N.A. RC Mode Loaded. Fetching boat IP...');