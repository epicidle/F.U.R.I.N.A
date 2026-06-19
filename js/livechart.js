import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {
  getFirestore,
  collection,
  query,
  orderBy,
  limit,
  getDocs,
  addDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

// --- Firebase Config ---
const firebaseConfig = {
  apiKey: "AIzaSyAodgkYKueGj58ak-v8qHRIWoB0xODYAec",
  authDomain: "project-furina-260c0.firebaseapp.com",
  projectId: "project-furina-260c0",
  storageBucket: "project-furina-260c0.firebasestorage.app",
  messagingSenderId: "549142242792",
  appId: "1:549142242792:web:0d140fdc3b7959e5ce305d",
  measurementId: "G-QPK31JH20V"
};

// --- Init Firebase ---
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

let weatherChartInstance = null;

// --- Fetch fresh weather data from API ---
async function fetchWeatherData() {
  const params = new URLSearchParams({
    latitude: '11.7625',
    longitude: '124.9519',
    current: 'temperature_2m,is_day,rain,relative_humidity_2m',
    timezone: 'Asia/Singapore'
  });

  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
  const data = await response.json();

  return {
    temperature: data.current.temperature_2m,
    humidity: data.current.relative_humidity_2m,
    rain: data.current.rain,
    isDay: data.current.is_day
  };
}

// --- Check if we need to fetch new weather (only if last entry is > 1 hour old) ---
async function shouldFetchNewWeather() {
  const q = query(
    collection(db, "weather_logs"),
    orderBy("timestamp", "desc"),
    limit(1)
  );

  const snapshot = await getDocs(q);
  
  if (snapshot.empty) {
    return true; // No data yet, fetch
  }

  const lastEntry = snapshot.docs[0].data();
  const lastTimestamp = lastEntry.timestamp.toDate();
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

  return lastTimestamp < oneHourAgo; // Fetch if older than 1 hour
}

// --- Save weather data to Firestore ---
async function saveWeatherData(weatherData) {
  await addDoc(collection(db, "weather_logs"), {
    timestamp: serverTimestamp(),
    temperature: weatherData.temperature,
    humidity: weatherData.humidity,
    rain: weatherData.rain,
    isDay: weatherData.isDay
  });
  console.log("✅ New weather data saved to Firestore");
}

// --- Load & Render Chart ---
async function loadChartData() {
  const statusMsg = document.getElementById("statusMsg");
  const canvas = document.getElementById("weatherChart");

  if (!canvas) return;

  try {
    statusMsg.innerText = "Checking for updates...";

    // Check if we need to fetch new weather data
    if (await shouldFetchNewWeather()) {
      statusMsg.innerText = "Fetching latest weather data...";
      const weatherData = await fetchWeatherData();
      await saveWeatherData(weatherData);
    }

    statusMsg.innerText = "Loading weather data...";

    const q = query(
      collection(db, "weather_logs"),
      orderBy("timestamp", "desc"),
      limit(24)
    );

    const snapshot = await getDocs(q);

    if (snapshot.empty) {
      statusMsg.innerText = "No weather data found.";
      return;
    }

    const data = snapshot.docs.map(d => d.data()).reverse();

    const labels = data.map(d =>
      d.timestamp
        ? d.timestamp.toDate().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit"
          })
        : "--"
    );

    const temps = data.map(d => d.temperature);
    const humidities = data.map(d => d.humidity);
    const rainfall = data.map(d => d.rain || 0);

    // Check if there was rain in this period
    const totalRain = rainfall.reduce((sum, val) => sum + val, 0);
    const rainStatus = totalRain > 0 ? ` | ⚠️ Rain detected: ${totalRain.toFixed(1)}mm total` : " | ✓ No rain";
    
    statusMsg.innerText = `Displaying last ${data.length} data points${rainStatus}`;

    renderChart(labels, temps, humidities, rainfall);
    
    // Load and analyze correlation with turbidity
    await analyzeRainImpact(data);

  } catch (err) {
    console.error(err);
    statusMsg.innerText = "Failed to load weather data.";
  }
}

// --- Analyze Rain vs Turbidity Correlation ---
async function analyzeRainImpact(weatherData) {
  try {
    // Get the time range from weather data
    const startTime = weatherData[0].timestamp.toDate();
    const endTime = weatherData[weatherData.length - 1].timestamp.toDate();
    
    // Fetch turbidity data from the same period
    const waterQualityQuery = query(
      collection(db, "tblWaterQuality"),
      orderBy("date_time", "desc"),
      limit(100)
    );
    
    const waterSnapshot = await getDocs(waterQualityQuery);
    const waterData = waterSnapshot.docs.map(d => ({
      timestamp: d.data().date_time.toDate(),
      turbidity: d.data().turbidity || 0
    }));
    
    // Find correlations
    let highTurbidityWithRain = 0;
    let highTurbidityWithoutRain = 0;
    let normalTurbidity = 0;
    
    const correlations = [];
    
    waterData.forEach(waterReading => {
      // Find closest weather reading
      const closestWeather = weatherData.reduce((prev, curr) => {
        const prevDiff = Math.abs(prev.timestamp.toDate() - waterReading.timestamp);
        const currDiff = Math.abs(curr.timestamp.toDate() - waterReading.timestamp);
        return currDiff < prevDiff ? curr : prev;
      });
      
      const timeDiff = Math.abs(closestWeather.timestamp.toDate() - waterReading.timestamp);
      
      // Only correlate if within 2 hours
      if (timeDiff < 2 * 60 * 60 * 1000) {
        const isHighTurbidity = waterReading.turbidity > 20;
        const hasRain = closestWeather.rain > 0;
        
        if (isHighTurbidity && hasRain) {
          highTurbidityWithRain++;
          correlations.push({
            time: waterReading.timestamp,
            turbidity: waterReading.turbidity,
            rain: closestWeather.rain,
            type: 'rain-caused'
          });
        } else if (isHighTurbidity && !hasRain) {
          highTurbidityWithoutRain++;
          correlations.push({
            time: waterReading.timestamp,
            turbidity: waterReading.turbidity,
            rain: 0,
            type: 'red-tide-suspect'
          });
        } else {
          normalTurbidity++;
        }
      }
    });
    
    displayRainImpact(highTurbidityWithRain, highTurbidityWithoutRain, normalTurbidity, correlations);
    
  } catch (error) {
    console.error("Error analyzing rain impact:", error);
  }
}

// --- Display Rain Impact Analysis ---
function displayRainImpact(rainCaused, suspectRedTide, normal, correlations) {
  const container = document.getElementById("correlation-display");
  
  const total = rainCaused + suspectRedTide + normal;
  
  if (total === 0) {
    container.innerHTML = '<p style="text-align: center; color: #888;">Not enough data to analyze correlation yet.</p>';
    return;
  }
  
  // Create visual summary
  let html = `
    <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 15px; margin-bottom: 20px;">
      <div style="background: #4CAF50; color: white; padding: 20px; border-radius: 12px; text-align: center;">
        <div style="font-size: 2rem; font-weight: bold;">${rainCaused}</div>
        <div style="font-size: 0.9rem; margin-top: 5px;">🌧️ Rain-Caused Turbidity</div>
        <div style="font-size: 0.8rem; opacity: 0.9; margin-top: 5px;">(Normal, Safe)</div>
      </div>
      
      <div style="background: #FF9800; color: white; padding: 20px; border-radius: 12px; text-align: center;">
        <div style="font-size: 2rem; font-weight: bold;">${suspectRedTide}</div>
        <div style="font-size: 0.9rem; margin-top: 5px;">⚠️ Red Tide Suspects</div>
        <div style="font-size: 0.8rem; opacity: 0.9; margin-top: 5px;">(No Rain Present)</div>
      </div>
      
      <div style="background: #2196F3; color: white; padding: 20px; border-radius: 12px; text-align: center;">
        <div style="font-size: 2rem; font-weight: bold;">${normal}</div>
        <div style="font-size: 0.9rem; margin-top: 5px;">✓ Normal Readings</div>
        <div style="font-size: 0.8rem; opacity: 0.9; margin-top: 5px;">(Clear Water)</div>
      </div>
    </div>
  `;
  
  // Show recent events
  if (correlations.length > 0) {
    html += '<h3 style="margin: 20px 0 10px 0; color: #333; font-size: 1.1rem;">Recent Events:</h3>';
    html += '<div style="max-height: 300px; overflow-y: auto;">';
    
    correlations.slice(0, 10).forEach(event => {
      const isRedTideSuspect = event.type === 'red-tide-suspect';
      const bgColor = isRedTideSuspect ? '#fff3e0' : '#e8f5e9';
      const borderColor = isRedTideSuspect ? '#FF9800' : '#4CAF50';
      const icon = isRedTideSuspect ? '⚠️' : '🌧️';
      const label = isRedTideSuspect ? 'POSSIBLE RED TIDE' : 'Rain-Caused (Normal)';
      
      html += `
        <div style="background: ${bgColor}; border-left: 4px solid ${borderColor}; padding: 12px; margin-bottom: 10px; border-radius: 6px;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <div>
              <strong style="color: #333;">${icon} ${label}</strong>
              <div style="color: #666; font-size: 0.9rem; margin-top: 3px;">
                ${event.time.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>
            <div style="text-align: right;">
              <div style="font-size: 1.2rem; font-weight: bold; color: ${borderColor};">
                ${event.turbidity.toFixed(1)} NTU
              </div>
              <div style="font-size: 0.85rem; color: #666;">
                ${event.rain > 0 ? `Rain: ${event.rain.toFixed(1)}mm` : 'No Rain'}
              </div>
            </div>
          </div>
        </div>
      `;
    });
    
    html += '</div>';
  }
  
  container.innerHTML = html;
}

function renderChart(labels, temps, humidities, rainfall) {
  const ctx = document.getElementById("weatherChart").getContext("2d");

  // 🔥 Destroy previous chart if exists
  if (weatherChartInstance) {
    weatherChartInstance.destroy();
  }

  weatherChartInstance = new Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "🌡️ Temperature (°C)",
          data: temps,
          borderColor: "#ff9f43",
          backgroundColor: "rgba(255,159,67,0.2)",
          tension: 0.4,
          yAxisID: "y",
          type: "line"
        },
        {
          label: "💧 Humidity (%)",
          data: humidities,
          borderColor: "#54a0ff",
          backgroundColor: "rgba(84,160,255,0.2)",
          tension: 0.4,
          yAxisID: "y1",
          type: "line"
        },
        {
          label: "🌧️ Rainfall (mm)",
          data: rainfall,
          backgroundColor: "rgba(52, 152, 219, 0.6)",
          borderColor: "rgba(41, 128, 185, 1)",
          borderWidth: 2,
          yAxisID: "y2",
          type: "bar",
          order: 1
        }
      ]
    },
    options: {
      responsive: true,
      interaction: { mode: "index", intersect: false },
      scales: {
        y: {
          position: "left",
          title: { display: true, text: "Temperature (°C)", color: "#333" },
          ticks: { color: "#333" }
        },
        y1: {
          position: "right",
          title: { display: true, text: "Humidity (%)", color: "#333" },
          grid: { drawOnChartArea: false },
          ticks: { color: "#333" }
        },
        y2: {
          position: "right",
          title: { display: true, text: "Rain (mm)", color: "#2980b9" },
          grid: { drawOnChartArea: false },
          ticks: { color: "#2980b9" },
          offset: true
        }
      },
      plugins: {
        legend: { 
          labels: { color: "#333", font: { size: 12 } },
          position: "top"
        },
        tooltip: {
          callbacks: {
            label: function(context) {
              let label = context.dataset.label || '';
              if (label) {
                label += ': ';
              }
              if (context.parsed.y !== null) {
                if (context.dataset.label.includes('Rain')) {
                  label += context.parsed.y.toFixed(2) + ' mm';
                } else if (context.dataset.label.includes('Temp')) {
                  label += context.parsed.y.toFixed(1) + ' °C';
                } else {
                  label += context.parsed.y.toFixed(1) + ' %';
                }
              }
              return label;
            }
          }
        }
      }
    }
  });
}

// --- Load chart when Weather tab is clicked ---
document.querySelector('[data-section="weather"]')
  ?.addEventListener("click", () => {
    setTimeout(loadChartData, 200); // wait for section to become visible
  });
