// Beginner's Guide - Interactive Help System
// This module provides beginner-friendly visual indicators and help tooltips

// --- Sensor Value Ranges ---
const SENSOR_RANGES = {
    ph: {
        good: [{ min: 7.5, max: 8.0 }, { min: 8.5, max: 9.0 }],
        danger: { min: 8.0, max: 8.5 }
    },
    temperature: {
        good: [{ min: 25, max: 29 }, { min: 32, max: 35 }],
        danger: { min: 29, max: 32 }
    },
    turbidity: {
        good: { min: 0, max: 15 },
        warning: [{ min: 15, max: 20 }, { min: 80, max: 100 }],
        danger: { min: 15, max: 80 }
    }
};

/**
 * Determines the status of a sensor reading (good, warning, or danger)
 */
function evaluateSensorStatus(sensorType, value) {
    const ranges = SENSOR_RANGES[sensorType];
    if (!ranges || value === null || value === undefined) return 'unknown';
    
    const numValue = parseFloat(value);
    if (isNaN(numValue)) return 'unknown';
    
    // Check danger range first
    if (ranges.danger) {
        if (Array.isArray(ranges.danger)) {
            for (const range of ranges.danger) {
                if (numValue >= range.min && numValue <= range.max) {
                    return 'danger';
                }
            }
        } else {
            if (numValue >= ranges.danger.min && numValue <= ranges.danger.max) {
                return 'danger';
            }
        }
    }
    
    // Check warning range
    if (ranges.warning) {
        if (Array.isArray(ranges.warning)) {
            for (const range of ranges.warning) {
                if (numValue >= range.min && numValue <= range.max) {
                    return 'warning';
                }
            }
        } else {
            if (numValue >= ranges.warning.min && numValue <= ranges.warning.max) {
                return 'warning';
            }
        }
    }
    
    // Check good range
    if (ranges.good) {
        if (Array.isArray(ranges.good)) {
            for (const range of ranges.good) {
                if (numValue >= range.min && numValue <= range.max) {
                    return 'good';
                }
            }
            // If not in any good range, might be out of bounds
            return 'warning';
        } else {
            if (numValue >= ranges.good.min && numValue <= ranges.good.max) {
                return 'good';
            }
        }
    }
    
    return 'warning'; // Default to warning if not in any defined range
}

/**
 * Updates the visual status indicator for a sensor
 */
export function updateSensorStatusIndicator(sensorType, value) {
    const statusElement = document.getElementById(`${sensorType}Status`);
    if (!statusElement) return;
    
    const status = evaluateSensorStatus(sensorType, value);
    
    // Remove all status classes
    statusElement.classList.remove('status-good', 'status-warning', 'status-danger');
    
    // Add the appropriate class
    if (status === 'good') {
        statusElement.classList.add('status-good');
    } else if (status === 'warning') {
        statusElement.classList.add('status-warning');
    } else if (status === 'danger') {
        statusElement.classList.add('status-danger');
    }
}

/**
 * Initialize the beginner's guide functionality
 */
export function initializeBeginnerGuide() {
    // Toggle guide panel
    const toggleGuideBtn = document.getElementById('toggle-guide');
    const guidePanel = document.getElementById('beginners-guide');
    const closeGuideBtn = document.getElementById('close-guide');
    
    // Show guide automatically for first-time users
    const hasSeenGuide = localStorage.getItem('furina-guide-seen');
    if (!hasSeenGuide && guidePanel) {
        guidePanel.classList.remove('is-hidden');
        if (toggleGuideBtn) {
            toggleGuideBtn.textContent = '✅ Help';
        }
        // Mark as seen
        localStorage.setItem('furina-guide-seen', 'true');
    }
    
    if (toggleGuideBtn && guidePanel) {
        toggleGuideBtn.addEventListener('click', () => {
            guidePanel.classList.toggle('is-hidden');
            toggleGuideBtn.textContent = guidePanel.classList.contains('is-hidden') 
                ? '❓ Help' 
                : '✅ Help';
        });
    }
    
    if (closeGuideBtn && guidePanel) {
        closeGuideBtn.addEventListener('click', () => {
            guidePanel.classList.add('is-hidden');
            if (toggleGuideBtn) {
                toggleGuideBtn.textContent = '❓ Help';
            }
        });
    }
    
    // Info button tooltips
    const infoButtons = document.querySelectorAll('.info-btn');
    infoButtons.forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const sensorType = btn.getAttribute('data-info');
            const tooltip = document.getElementById(`${sensorType}-tooltip`);
            
            if (tooltip) {
                // Hide all other tooltips first
                document.querySelectorAll('.value-tooltip').forEach(t => {
                    if (t !== tooltip) t.classList.add('is-hidden');
                });
                
                // Toggle this tooltip
                tooltip.classList.toggle('is-hidden');
            }
        });
    });
    
    // Close tooltips when clicking outside
    document.addEventListener('click', (e) => {
        if (!e.target.classList.contains('info-btn')) {
            document.querySelectorAll('.value-tooltip').forEach(tooltip => {
                tooltip.classList.add('is-hidden');
            });
        }
    });
    
    console.log('✅ Beginner Guide initialized');
}

/**
 * Updates all sensor displays with current values and status
 * This should be called whenever sensor data is updated
 */
export function updateAllSensorDisplays(sensorData) {
    for (const sensorType in sensorData) {
        const value = sensorData[sensorType];
        
        // Update the value display
        const valueElement = document.getElementById(`${sensorType}Value`);
        if (valueElement && value !== null && value !== undefined) {
            valueElement.textContent = Number(value).toFixed(2);
            
            // Update the status indicator
            updateSensorStatusIndicator(sensorType, value);
        }
    }
}
