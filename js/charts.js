// This object will hold our chart instances so we can update them later
const charts = {};

// Define the sensor ranges for visual indicators
const CHART_RANGES = {
    phChart: {
        good: [{ min: 7.5, max: 8.0 }, { min: 8.5, max: 9.0 }],
        danger: { min: 8.0, max: 8.5 },
        yMin: 7.0,
        yMax: 9.5
    },
    temperatureChart: {
        good: [{ min: 25, max: 29 }, { min: 32, max: 35 }],
        danger: { min: 29, max: 32 },
        yMin: 24,
        yMax: 36
    },
    turbidityChart: {
        good: { min: 0, max: 15 },
        warning: [{ min: 15, max: 20 }, { min: 80, max: 100 }],
        danger: { min: 15, max: 80 },
        yMin: 0,
        yMax: 100
    }
};

// Helper function to create a single chart
function createChart(canvasId, label) {
    const canvasElement = document.getElementById(canvasId);
    
    // ⬇️ FIX: Check if element exists before trying to use it
    if (!canvasElement) {
        console.warn(`Canvas with ID '${canvasId}' not found. Skipping chart creation.`);
        return; 
    }

    const ctx = canvasElement.getContext('2d');
    const ranges = CHART_RANGES[canvasId];
    
    // Build annotations for colored background zones
    const annotations = {};
    
    if (ranges) {
        // Add danger zones (red)
        if (ranges.danger) {
            if (Array.isArray(ranges.danger)) {
                ranges.danger.forEach((range, idx) => {
                    annotations[`danger${idx}`] = {
                        type: 'box',
                        yMin: range.min,
                        yMax: range.max,
                        backgroundColor: 'rgba(244, 67, 54, 0.15)',
                        borderWidth: 0
                    };
                });
            } else {
                annotations.danger = {
                    type: 'box',
                    yMin: ranges.danger.min,
                    yMax: ranges.danger.max,
                    backgroundColor: 'rgba(244, 67, 54, 0.15)',
                    borderWidth: 0
                };
            }
        }
        
        // Add warning zones (yellow/orange)
        if (ranges.warning) {
            if (Array.isArray(ranges.warning)) {
                ranges.warning.forEach((range, idx) => {
                    annotations[`warning${idx}`] = {
                        type: 'box',
                        yMin: range.min,
                        yMax: range.max,
                        backgroundColor: 'rgba(255, 152, 0, 0.12)',
                        borderWidth: 0
                    };
                });
            } else {
                annotations.warning = {
                    type: 'box',
                    yMin: ranges.warning.min,
                    yMax: ranges.warning.max,
                    backgroundColor: 'rgba(255, 152, 0, 0.12)',
                    borderWidth: 0
                };
            }
        }
        
        // Add good zones (green)
        if (ranges.good) {
            if (Array.isArray(ranges.good)) {
                ranges.good.forEach((range, idx) => {
                    annotations[`good${idx}`] = {
                        type: 'box',
                        yMin: range.min,
                        yMax: range.max,
                        backgroundColor: 'rgba(76, 175, 80, 0.12)',
                        borderWidth: 0
                    };
                });
            } else {
                annotations.good = {
                    type: 'box',
                    yMin: ranges.good.min,
                    yMax: ranges.good.max,
                    backgroundColor: 'rgba(76, 175, 80, 0.12)',
                    borderWidth: 0
                };
            }
        }
    }
    
    charts[canvasId] = new Chart(ctx, {
        type: 'line',
        data: {
            labels: [], // Timestamps will go here
            datasets: [{
                label: label,
                data: [], // Sensor readings will go here
                borderColor: '#03A9F4',
                backgroundColor: 'rgba(3, 169, 244, 0.1)',
                borderWidth: 2,
                fill: true,
                tension: 0.4,
                pointRadius: 3,
                pointHoverRadius: 5
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                x: { 
                    ticks: { display: false },
                    grid: { display: false }
                },
                y: { 
                    beginAtZero: false,
                    min: ranges ? ranges.yMin : undefined,
                    max: ranges ? ranges.yMax : undefined,
                    ticks: {
                        font: { size: 11 }
                    }
                }
            },
            plugins: { 
                legend: { display: false },
                annotation: {
                    annotations: annotations
                },
                tooltip: {
                    callbacks: {
                        afterLabel: function(context) {
                            // Add contextual info in tooltips
                            const value = context.parsed.y;
                            const ranges = CHART_RANGES[canvasId];
                            
                            if (!ranges) return '';
                            
                            // Check if in danger zone
                            if (ranges.danger) {
                                const inDanger = Array.isArray(ranges.danger) 
                                    ? ranges.danger.some(r => value >= r.min && value <= r.max)
                                    : (value >= ranges.danger.min && value <= ranges.danger.max);
                                if (inDanger) return '⚠️ Red Tide Risk';
                            }
                            
                            // Check if in warning zone
                            if (ranges.warning) {
                                const inWarning = Array.isArray(ranges.warning)
                                    ? ranges.warning.some(r => value >= r.min && value <= r.max)
                                    : (value >= ranges.warning.min && value <= ranges.warning.max);
                                if (inWarning) return '⚠ Caution';
                            }
                            
                            // Check if in good zone
                            if (ranges.good) {
                                const inGood = Array.isArray(ranges.good)
                                    ? ranges.good.some(r => value >= r.min && value <= r.max)
                                    : (value >= ranges.good.min && value <= ranges.good.max);
                                if (inGood) return '✓ Normal';
                            }
                            
                            return '';
                        }
                    }
                }
            }
        }
    });
}

// Function to initialize all charts on the dashboard
export function createAllCharts() {
    createChart('phChart', 'pH Level');
    // ⬇️ FIX: Removed Salinity Chart creation
    // createChart('salinityChart', 'Salinity (ppt)'); 
    createChart('turbidityChart', 'Turbidity (NTU)');
    createChart('temperatureChart', 'Temperature (°C)');
}

// Function to update a chart with a new data point
export function updateChart(canvasId, newDataPoint) {
    const chart = charts[canvasId];
    // If the chart doesn't exist (e.g. Salinity), this line safely stops the function
    if (!chart) return;

    const MAX_DATA_POINTS = 15; // Show the last 15 readings

    // Ensure the timestamp is converted properly
    let timestamp;

    if (newDataPoint.timestamp instanceof Date) {
        timestamp = newDataPoint.timestamp;
    } else if (newDataPoint.timestamp && typeof newDataPoint.timestamp.toDate === 'function') {
        // Firestore Timestamp object
        timestamp = newDataPoint.timestamp.toDate();
    } else if (typeof newDataPoint.timestamp === 'string' || typeof newDataPoint.timestamp === 'number') {
        timestamp = new Date(newDataPoint.timestamp);
    } else {
        timestamp = new Date(); // fallback to now if missing or unknown format
    }

    // Format the label for x-axis
    const newLabel = timestamp.toLocaleTimeString();

    // Ensure the value is a number
    const value = Number(newDataPoint.value);
    if (isNaN(value)) return; // Ignore invalid data points

    // Add new data
    chart.data.labels.push(newLabel);
    chart.data.datasets[0].data.push(value);

    // Remove old data if the buffer is full
    if (chart.data.labels.length > MAX_DATA_POINTS) {
        chart.data.labels.shift();
        chart.data.datasets[0].data.shift();
    }

    // Redraw the chart
    chart.update();
}


// ⬇️ --- NEW FUNCTIONS REQUIRED BY main.js --- ⬇️

/**
 * Clears all data from all charts.
 * Used when switching from live to historical or vice-versa.
 */
export function clearAllCharts() {
    for (const canvasId in charts) {
        const chart = charts[canvasId];
        if (chart) {
            chart.data.labels = [];
            chart.data.datasets[0].data = [];
            chart.update();
        }
    }
    console.log("All charts cleared.");
}

/**
 * Replaces a chart's entire dataset with a new array of historical data.
 * @param {string} canvasId - The ID of the chart to update (e.g., 'phChart')
 * @param {Array<object>} dataArray - An array of { value, timestamp } objects.
 */
export function updateChartWithDataSet(canvasId, dataArray) {
    const chart = charts[canvasId];
    if (!chart) return;

    // Transform the data array into separate labels and data points
    // We assume dataArray is already sorted chronologically
    const newLabels = dataArray.map(item => {
        const ts = item.timestamp instanceof Date ? item.timestamp : new Date(item.timestamp);
        return ts.toLocaleTimeString();
    });
    const newData = dataArray.map(item => Number(item.value));

    chart.data.labels = newLabels;
    chart.data.datasets[0].data = newData;
    chart.update();
}