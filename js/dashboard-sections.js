import { db } from './firebase-init.js';
import { collection, addDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// --- Section Switching Logic ---
const sections = {
    graphs: document.getElementById('graphs-section'),
    camera: document.getElementById('camera-section'),
    controls: document.getElementById('controls-section'),
    weather: document.getElementById('weather-section'),
    analytics: document.getElementById('analytics-section')
};


function showSection(sectionToShow) {
    for (const sectionName in sections) {
        sections[sectionName]?.classList.add('is-hidden');
    }
    sections[sectionToShow]?.classList.remove('is-hidden');
}


function setActiveSidebar(activeLink) {
    document.querySelectorAll('.sidebar-nav a').forEach(a => {
        a.classList.remove('active');
    });
    activeLink.classList.add('active');
}

// --- Controls Logic ---
async function sendCommand(command) {
    try {
        await addDoc(collection(db, "tblCommands"), { command, timestamp: serverTimestamp() });
        console.log(`Command sent: ${command}`);
    } catch (e) {
        console.error("Error sending command: ", e);
    }
}

function handleKeyPress(event) {
    const key = event.key.toLowerCase();
    let command = null;
    if (sections.controls.classList.contains('is-hidden')) {
        return; // Only handle keys if controls section is visible
    }

    switch(key) {
        case 'a': command = 'left'; break;
        case 'd': command = 'right'; break;
        case 'w': command = 'accelerate'; break;
    }
    
    if (command) {
        const controlItem = document.querySelector(`.control-item[data-command="${command}"]`);
        controlItem?.classList.add('active');
        setTimeout(() => controlItem?.classList.remove('active'), 200);
        sendCommand(command);
    }
}

// --- Initialization ---
export function initializeDashboard() {
    const sidebarLinks = document.querySelectorAll('.sidebar-nav a');
  
    sidebarLinks.forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const sectionName = link.getAttribute('data-section');
            showSection(sectionName);
            setActiveSidebar(link);
            
            // Notify section change (for color detection optimization)
            window.dispatchEvent(new CustomEvent('sectionChanged', { detail: { section: sectionName } }));
        });
    });

    // Listen for keyboard controls globally
    document.addEventListener('keydown', handleKeyPress);
}