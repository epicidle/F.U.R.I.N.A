import { db } from './firebase-init.js';
import { collection, query, where, orderBy, getDocs, Timestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Red tide detection thresholds (same as red-tide-detection.js)
const RED_TIDE_RANGES = {
    ph: { min: 8.5, max: 11 },
    temperature: { min: 28, max: 32 },
    turbidity: { min: 25, max: 50 }
};

let currentAnalyticsData = [];

/**
 * Check if a reading meets red tide alert criteria
 */
function isRedTideAlert(reading) {
    let dangerousConditions = 0;
    
    if (reading.ph >= RED_TIDE_RANGES.ph.min && reading.ph <= RED_TIDE_RANGES.ph.max) {
        dangerousConditions++;
    }
    if (reading.temperature >= RED_TIDE_RANGES.temperature.min && reading.temperature <= RED_TIDE_RANGES.temperature.max) {
        dangerousConditions++;
    }
    if (reading.turbidity >= RED_TIDE_RANGES.turbidity.min && reading.turbidity <= RED_TIDE_RANGES.turbidity.max) {
        dangerousConditions++;
    }
    
    return dangerousConditions >= 2;
}

/**
 * Fetch all water quality data within a month range
 */
async function fetchMonthRangeData(startMonth, endMonth) {
    try {
        // Parse month strings (YYYY-MM format)
        const [startYear, startMonthNum] = startMonth.split('-').map(Number);
        const [endYear, endMonthNum] = endMonth.split('-').map(Number);
        
        // Create date range
        const startDate = new Date(startYear, startMonthNum - 1, 1, 0, 0, 0);
        const endDate = new Date(endYear, endMonthNum, 0, 23, 59, 59); // Last day of end month
        
        const startTimestamp = Timestamp.fromDate(startDate);
        const endTimestamp = Timestamp.fromDate(endDate);
        
        console.log(`Fetching data from ${startDate.toLocaleDateString()} to ${endDate.toLocaleDateString()}`);
        
        const q = query(
            collection(db, "tblWaterQuality"),
            where("date_time", ">=", startTimestamp),
            where("date_time", "<=", endTimestamp),
            orderBy("date_time", "desc")
        );
        
        const snapshot = await getDocs(q);
        
        if (snapshot.empty) {
            return [];
        }
        
        const data = snapshot.docs.map(doc => {
            const d = doc.data();
            return {
                timestamp: d.date_time.toDate(),
                ph: d.ph || 0,
                temperature: d.temperature || 0,
                turbidity: d.turbidity || 0,
                latitude: d.latitude || 0,
                longitude: d.longitude || 0
            };
        });
        
        return data;
        
    } catch (error) {
        console.error("Error fetching month range data:", error);
        throw error;
    }
}

/**
 * Calculate statistics from the data
 */
function calculateStatistics(data) {
    if (data.length === 0) {
        return null;
    }
    
    const stats = {
        totalRecords: data.length,
        redTideAlerts: 0,
        ph: { sum: 0, min: Infinity, max: -Infinity, values: [] },
        temperature: { sum: 0, min: Infinity, max: -Infinity, values: [] },
        turbidity: { sum: 0, min: Infinity, max: -Infinity, values: [] },
        daysMonitored: new Set(),
        redTideIncidents: []
    };
    
    let currentIncident = null;
    
    data.forEach(reading => {
        // Track days
        const dateKey = reading.timestamp.toISOString().split('T')[0];
        stats.daysMonitored.add(dateKey);
        
        // Check for red tide
        const isAlert = isRedTideAlert(reading);
        if (isAlert) {
            stats.redTideAlerts++;
            
            // Group consecutive alerts into incidents
            if (!currentIncident) {
                currentIncident = {
                    startTime: reading.timestamp,
                    endTime: reading.timestamp,
                    peakPh: reading.ph,
                    peakTemp: reading.temperature,
                    peakTurb: reading.turbidity,
                    count: 1
                };
            } else {
                currentIncident.endTime = reading.timestamp;
                currentIncident.peakPh = Math.max(currentIncident.peakPh, reading.ph);
                currentIncident.peakTemp = Math.max(currentIncident.peakTemp, reading.temperature);
                currentIncident.peakTurb = Math.max(currentIncident.peakTurb, reading.turbidity);
                currentIncident.count++;
            }
        } else {
            // End of incident
            if (currentIncident) {
                stats.redTideIncidents.push(currentIncident);
                currentIncident = null;
            }
        }
        
        // Accumulate stats
        stats.ph.sum += reading.ph;
        stats.ph.min = Math.min(stats.ph.min, reading.ph);
        stats.ph.max = Math.max(stats.ph.max, reading.ph);
        stats.ph.values.push(reading.ph);
        
        stats.temperature.sum += reading.temperature;
        stats.temperature.min = Math.min(stats.temperature.min, reading.temperature);
        stats.temperature.max = Math.max(stats.temperature.max, reading.temperature);
        stats.temperature.values.push(reading.temperature);
        
        stats.turbidity.sum += reading.turbidity;
        stats.turbidity.min = Math.min(stats.turbidity.min, reading.turbidity);
        stats.turbidity.max = Math.max(stats.turbidity.max, reading.turbidity);
        stats.turbidity.values.push(reading.turbidity);
    });
    
    // Add last incident if still ongoing
    if (currentIncident) {
        stats.redTideIncidents.push(currentIncident);
    }
    
    // Calculate averages
    stats.ph.avg = stats.ph.sum / data.length;
    stats.temperature.avg = stats.temperature.sum / data.length;
    stats.turbidity.avg = stats.turbidity.sum / data.length;
    stats.daysMonitored = stats.daysMonitored.size;
    
    return stats;
}

/**
 * Display statistics in the UI
 */
function displayStatistics(stats) {
    document.getElementById('stat-total-records').textContent = stats.totalRecords.toLocaleString();
    document.getElementById('stat-red-tide-alerts').textContent = stats.redTideAlerts.toLocaleString();
    document.getElementById('stat-days-monitored').textContent = stats.daysMonitored;
    document.getElementById('stat-avg-per-day').textContent = (stats.totalRecords / stats.daysMonitored).toFixed(1);
    
    // pH stats
    document.getElementById('avg-ph').textContent = stats.ph.avg.toFixed(2);
    document.getElementById('min-ph').textContent = stats.ph.min.toFixed(2);
    document.getElementById('max-ph').textContent = stats.ph.max.toFixed(2);
    
    // Temperature stats
    document.getElementById('avg-temp').textContent = stats.temperature.avg.toFixed(2);
    document.getElementById('min-temp').textContent = stats.temperature.min.toFixed(2);
    document.getElementById('max-temp').textContent = stats.temperature.max.toFixed(2);
    
    // Turbidity stats
    document.getElementById('avg-turb').textContent = stats.turbidity.avg.toFixed(2);
    document.getElementById('min-turb').textContent = stats.turbidity.min.toFixed(2);
    document.getElementById('max-turb').textContent = stats.turbidity.max.toFixed(2);
}

/**
 * Display red tide incidents
 */
function displayRedTideIncidents(incidents) {
    const container = document.getElementById('red-tide-incidents-list');
    
    if (incidents.length === 0) {
        container.innerHTML = '<div style="text-align: center; color: #4CAF50; padding: 20px;">✓ No red tide alerts detected in this period</div>';
        return;
    }
    
    let html = '';
    incidents.forEach((incident, index) => {
        const duration = Math.round((incident.endTime - incident.startTime) / (1000 * 60)); // minutes
        const startStr = incident.startTime.toLocaleString('en-US', { 
            month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' 
        });
        const endStr = incident.endTime.toLocaleString('en-US', { 
            month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' 
        });
        
        html += `
            <div class="incident-card">
                <div class="incident-header">
                    <span class="incident-number">Incident #${incidents.length - index}</span>
                    <span class="incident-duration">${duration} minutes (${incident.count} readings)</span>
                </div>
                <div class="incident-details">
                    <div><strong>Start:</strong> ${startStr}</div>
                    <div><strong>End:</strong> ${endStr}</div>
                    <div class="incident-peaks">
                        <span>Peak pH: <strong>${incident.peakPh.toFixed(2)}</strong></span>
                        <span>Peak Temp: <strong>${incident.peakTemp.toFixed(2)}°C</strong></span>
                        <span>Peak Turbidity: <strong>${incident.peakTurb.toFixed(2)} NTU</strong></span>
                    </div>
                </div>
            </div>
        `;
    });
    
    container.innerHTML = html;
}

/**
 * Sort and display data table
 */
function displayDataTable(data) {
    const tbody = document.getElementById('data-table-body');
    
    if (data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; padding: 20px; color: #888;">No data available</td></tr>';
        return;
    }
    
    let html = '';
    data.forEach(reading => {
        const isAlert = isRedTideAlert(reading);
        const alertClass = isAlert ? 'alert-row' : '';
        const alertIcon = isAlert ? '⚠️' : '✓';
        
        const dateStr = reading.timestamp.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        const timeStr = reading.timestamp.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
        
        let locStr = 'No GPS';
        if (reading.latitude !== 0 && reading.longitude !== 0) {
            locStr = `${reading.latitude.toFixed(5)}, ${reading.longitude.toFixed(5)}`;
        }
        
        html += `
            <tr class="${alertClass}">
                <td>${dateStr}</td>
                <td>${timeStr}</td>
                <td>${reading.ph.toFixed(2)}</td>
                <td>${reading.temperature.toFixed(2)}</td>
                <td>${reading.turbidity.toFixed(2)}</td>
                <td>${locStr}</td>
                <td style="text-align: center;">${alertIcon}</td>
            </tr>
        `;
    });
    
    tbody.innerHTML = html;
}

/**
 * Sort the data based on selected column and order
 */
function sortData(data, column, order) {
    const sorted = [...data];
    
    sorted.sort((a, b) => {
        let aVal, bVal;
        
        if (column === 'timestamp') {
            aVal = a.timestamp.getTime();
            bVal = b.timestamp.getTime();
        } else {
            aVal = a[column];
            bVal = b[column];
        }
        
        if (order === 'asc') {
            return aVal - bVal;
        } else {
            return bVal - aVal;
        }
    });
    
    return sorted;
}

/**
 * Export data to Excel (.xlsx)
 */
function exportToExcel(data, stats) {
    try {
        const startMonth = document.getElementById('start-month').value;
        const endMonth = document.getElementById('end-month').value;
        
        // Create workbook
        const wb = XLSX.utils.book_new();
        
        // Sheet 1: Summary Statistics
        const summaryData = [
            ['F.U.R.I.N.A. Water Quality Analytics Report'],
            ['Date Range:', `${startMonth} to ${endMonth}`],
            [''],
            ['SUMMARY STATISTICS'],
            ['Total Records:', stats.totalRecords],
            ['Red Tide Alerts:', stats.redTideAlerts],
            ['Days Monitored:', stats.daysMonitored],
            ['Avg Readings/Day:', (stats.totalRecords / stats.daysMonitored).toFixed(1)],
            [''],
            ['AVERAGE READINGS'],
            ['pH - Average:', stats.ph.avg.toFixed(2), 'Min:', stats.ph.min.toFixed(2), 'Max:', stats.ph.max.toFixed(2)],
            ['Temperature - Average:', stats.temperature.avg.toFixed(2), 'Min:', stats.temperature.min.toFixed(2), 'Max:', stats.temperature.max.toFixed(2)],
            ['Turbidity - Average:', stats.turbidity.avg.toFixed(2), 'Min:', stats.turbidity.min.toFixed(2), 'Max:', stats.turbidity.max.toFixed(2)]
        ];
        const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
        XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');
        
        // Sheet 2: Red Tide Incidents
        if (stats.redTideIncidents.length > 0) {
            const incidentData = [
                ['RED TIDE INCIDENT HISTORY'],
                ['Incident #', 'Start Time', 'End Time', 'Duration (min)', 'Peak pH', 'Peak Temp (°C)', 'Peak Turbidity (NTU)', 'Readings']
            ];
            
            stats.redTideIncidents.forEach((incident, index) => {
                const duration = Math.round((incident.endTime - incident.startTime) / (1000 * 60));
                incidentData.push([
                    stats.redTideIncidents.length - index,
                    incident.startTime.toLocaleString(),
                    incident.endTime.toLocaleString(),
                    duration,
                    incident.peakPh.toFixed(2),
                    incident.peakTemp.toFixed(2),
                    incident.peakTurb.toFixed(2),
                    incident.count
                ]);
            });
            
            const wsIncidents = XLSX.utils.aoa_to_sheet(incidentData);
            XLSX.utils.book_append_sheet(wb, wsIncidents, 'Red Tide Incidents');
        }
        
        // Sheet 3: Detailed Data
        const detailedData = [
            ['Date', 'Time', 'pH', 'Temperature (°C)', 'Turbidity (NTU)', 'Latitude', 'Longitude', 'Red Tide Alert']
        ];
        
        data.forEach(reading => {
            const isAlert = isRedTideAlert(reading);
            detailedData.push([
                reading.timestamp.toLocaleDateString('en-US'),
                reading.timestamp.toLocaleTimeString('en-US'),
                reading.ph.toFixed(2),
                reading.temperature.toFixed(2),
                reading.turbidity.toFixed(2),
                reading.latitude.toFixed(6),
                reading.longitude.toFixed(6),
                isAlert ? 'YES' : 'NO'
            ]);
        });
        
        const wsDetailed = XLSX.utils.aoa_to_sheet(detailedData);
        XLSX.utils.book_append_sheet(wb, wsDetailed, 'Detailed Records');
        
        // Download the Excel file
        const filename = `furina_analytics_${startMonth}_to_${endMonth}.xlsx`;
        XLSX.writeFile(wb, filename);
        
        console.log('Excel file exported successfully');
    } catch (error) {
        console.error('Error exporting Excel:', error);
        alert('Error exporting to Excel: ' + error.message);
    }
}

/**
 * Export data to PDF
 */
function exportToPDF(data, stats) {
    try {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        
        const startMonth = document.getElementById('start-month').value;
        const endMonth = document.getElementById('end-month').value;
        
        let yPosition = 20;
        
        // Title
        doc.setFontSize(18);
        doc.setTextColor(33, 37, 41);
        doc.text('F.U.R.I.N.A. Water Quality Analytics', 14, yPosition);
        
        yPosition += 10;
        doc.setFontSize(11);
        doc.setTextColor(100, 100, 100);
        doc.text(`Date Range: ${startMonth} to ${endMonth}`, 14, yPosition);
        
        yPosition += 15;
        
        // Summary Statistics
        doc.setFontSize(14);
        doc.setTextColor(33, 37, 41);
        doc.text('Summary Statistics', 14, yPosition);
        
        yPosition += 8;
        doc.setFontSize(10);
        doc.setTextColor(60, 60, 60);
        doc.text(`Total Records: ${stats.totalRecords.toLocaleString()}`, 14, yPosition);
        yPosition += 6;
        doc.text(`Red Tide Alerts: ${stats.redTideAlerts.toLocaleString()}`, 14, yPosition);
        yPosition += 6;
        doc.text(`Days Monitored: ${stats.daysMonitored}`, 14, yPosition);
        yPosition += 6;
        doc.text(`Avg Readings/Day: ${(stats.totalRecords / stats.daysMonitored).toFixed(1)}`, 14, yPosition);
        
        yPosition += 12;
        
        // Average Readings
        doc.setFontSize(14);
        doc.setTextColor(33, 37, 41);
        doc.text('Average Readings', 14, yPosition);
        
        yPosition += 8;
        doc.setFontSize(10);
        doc.setTextColor(60, 60, 60);
        doc.text(`pH: Avg ${stats.ph.avg.toFixed(2)} | Min ${stats.ph.min.toFixed(2)} | Max ${stats.ph.max.toFixed(2)}`, 14, yPosition);
        yPosition += 6;
        doc.text(`Temperature: Avg ${stats.temperature.avg.toFixed(2)}°C | Min ${stats.temperature.min.toFixed(2)}°C | Max ${stats.temperature.max.toFixed(2)}°C`, 14, yPosition);
        yPosition += 6;
        doc.text(`Turbidity: Avg ${stats.turbidity.avg.toFixed(2)} NTU | Min ${stats.turbidity.min.toFixed(2)} NTU | Max ${stats.turbidity.max.toFixed(2)} NTU`, 14, yPosition);
        
        yPosition += 12;
        
        // Red Tide Incidents
        if (stats.redTideIncidents.length > 0) {
            doc.setFontSize(14);
            doc.setTextColor(33, 37, 41);
            doc.text('Red Tide Incident History', 14, yPosition);
            
            yPosition += 8;
            
            const incidentTableData = stats.redTideIncidents.map((incident, index) => {
                const duration = Math.round((incident.endTime - incident.startTime) / (1000 * 60));
                return [
                    `#${stats.redTideIncidents.length - index}`,
                    incident.startTime.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
                    `${duration} min`,
                    `pH: ${incident.peakPh.toFixed(2)}`,
                    `${incident.peakTemp.toFixed(1)}°C`,
                    `${incident.peakTurb.toFixed(1)} NTU`
                ];
            });
            
            doc.autoTable({
                startY: yPosition,
                head: [['#', 'Start Time', 'Duration', 'Peak pH', 'Peak Temp', 'Peak Turb']],
                body: incidentTableData,
                theme: 'striped',
                headStyles: { fillColor: [220, 53, 69] },
                styles: { fontSize: 9 }
            });
            
            yPosition = doc.lastAutoTable.finalY + 12;
        }
        
        // Add new page for detailed data if needed
        if (yPosition > 250) {
            doc.addPage();
            yPosition = 20;
        }
        
        // Detailed Records Table (first 100 records)
        doc.setFontSize(14);
        doc.setTextColor(33, 37, 41);
        doc.text('Detailed Records (First 100)', 14, yPosition);
        
        yPosition += 8;
        
        const tableData = data.slice(0, 100).map(reading => {
            const isAlert = isRedTideAlert(reading);
            return [
                reading.timestamp.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
                reading.timestamp.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
                reading.ph.toFixed(2),
                reading.temperature.toFixed(1),
                reading.turbidity.toFixed(1),
                isAlert ? '⚠' : '✓'
            ];
        });
        
        doc.autoTable({
            startY: yPosition,
            head: [['Date', 'Time', 'pH', 'Temp', 'Turb', 'Alert']],
            body: tableData,
            theme: 'grid',
            headStyles: { fillColor: [102, 126, 234] },
            styles: { fontSize: 8, cellPadding: 2 },
            columnStyles: {
                0: { cellWidth: 25 },
                1: { cellWidth: 20 },
                2: { cellWidth: 18 },
                3: { cellWidth: 18 },
                4: { cellWidth: 18 },
                5: { cellWidth: 15, halign: 'center' }
            }
        });
        
        // Footer
        const pageCount = doc.internal.getNumberOfPages();
        for (let i = 1; i <= pageCount; i++) {
            doc.setPage(i);
            doc.setFontSize(8);
            doc.setTextColor(150, 150, 150);
            doc.text(`Page ${i} of ${pageCount}`, doc.internal.pageSize.width / 2, doc.internal.pageSize.height - 10, { align: 'center' });
        }
        
        // Download
        const filename = `furina_analytics_${startMonth}_to_${endMonth}.pdf`;
        doc.save(filename);
        
        console.log('PDF file exported successfully');
    } catch (error) {
        console.error('Error exporting PDF:', error);
        alert('Error exporting to PDF: ' + error.message);
    }
}

/**
 * Main analyze function
 */
export async function analyzeMonthRange() {
    const startMonth = document.getElementById('start-month').value;
    const endMonth = document.getElementById('end-month').value;
    
    if (!startMonth || !endMonth) {
        alert('Please select both start and end months');
        return;
    }
    
    if (startMonth > endMonth) {
        alert('Start month must be before or equal to end month');
        return;
    }
    
    // Show loading state
    const analyzeBtn = document.getElementById('analyze-range-btn');
    analyzeBtn.textContent = 'Analyzing...';
    analyzeBtn.disabled = true;
    
    try {
        // Fetch data
        currentAnalyticsData = await fetchMonthRangeData(startMonth, endMonth);
        
        if (currentAnalyticsData.length === 0) {
            alert('No data found for the selected date range');
            analyzeBtn.textContent = 'Analyze Range';
            analyzeBtn.disabled = false;
            return;
        }
        
        // Calculate statistics
        const stats = calculateStatistics(currentAnalyticsData);
        
        // Display results
        document.getElementById('analytics-results').classList.remove('is-hidden');
        document.getElementById('export-buttons').classList.remove('is-hidden');
        
        displayStatistics(stats);
        displayRedTideIncidents(stats.redTideIncidents);
        
        // Display initial sorted table
        const sortedData = sortData(currentAnalyticsData, 'timestamp', 'desc');
        displayDataTable(sortedData);
        
        // Store stats for export functions
        window.currentStats = stats;
        
        console.log(`Analysis complete: ${stats.totalRecords} records, ${stats.redTideAlerts} alerts`);
        
    } catch (error) {
        console.error('Error during analysis:', error);
        alert('Error analyzing data. Please try again.');
    } finally {
        analyzeBtn.textContent = 'Analyze Range';
        analyzeBtn.disabled = false;
    }
}

/**
 * Handle sort change
 */
function handleSortChange() {
    const column = document.getElementById('sort-column').value;
    const order = document.getElementById('sort-order').value;
    
    const sortedData = sortData(currentAnalyticsData, column, order);
    displayDataTable(sortedData);
}

/**
 * Initialize analytics module
 */
export function initializeAnalytics() {
    // Set default month values (current month and 3 months prior)
    const now = new Date();
    const endMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const startDate = new Date(now.getFullYear(), now.getMonth() - 3, 1);
    const startMonth = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}`;
    
    document.getElementById('start-month').value = startMonth;
    document.getElementById('end-month').value = endMonth;
    
    // Event listeners
    document.getElementById('analyze-range-btn').addEventListener('click', analyzeMonthRange);
    
    document.getElementById('export-excel-btn').addEventListener('click', () => {
        if (currentAnalyticsData.length === 0 || !window.currentStats) {
            alert('Please analyze data first');
            return;
        }
        exportToExcel(currentAnalyticsData, window.currentStats);
    });
    
    document.getElementById('export-pdf-btn-analytics').addEventListener('click', () => {
        if (currentAnalyticsData.length === 0 || !window.currentStats) {
            alert('Please analyze data first');
            return;
        }
        exportToPDF(currentAnalyticsData, window.currentStats);
    });
    
    document.getElementById('sort-column').addEventListener('change', handleSortChange);
    document.getElementById('sort-order').addEventListener('change', handleSortChange);
    
    console.log('Analytics module initialized');
}
