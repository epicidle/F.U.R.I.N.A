// --- F.U.R.I.N.A. ESP32-CAM (Live Stream + Live Analysis) ---
// --- FIXED VERSION ---

#include "esp_camera.h"
#include <WiFi.h>
#include <WebServer.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <NTPClient.h> // <-- ADDED
#include <WiFiUdp.h>   // <-- ADDED

// --- 1. SET YOUR CAMERA MODEL ---
#include "board_config.h"

// --- 2. WI-FI & FIREBASE CREDENTIALS ---
#define WIFI_SSID "Furina"
#define WIFI_PASSWORD "neverland"
#define FIREBASE_PROJECT_ID "project-furina-260c0"
#define API_KEY "AIzaSyAodgkYKueGj58ak-v8qHRIWoB0xODYAec"

WebServer server(80);

// --- 3. NTP Time Client for real timestamps ---
WiFiUDP ntpUDP;
NTPClient timeClient(ntpUDP, "pool.ntp.org", 28800); // UTC+8 for Philippines

// --- Color Analysis Settings ---
struct TargetColor {
  const char* name;
  uint8_t r;
  uint8_t g;
  uint8_t b;
};

// --- NOTE: You MUST re-calibrate these with the new "auto" settings! ---
TargetColor knownColors[] = {
  {"Reddish-brown", 150, 60,  40},
  {"Blue",          40,  70,  150},
  {"Green",         60,  180, 75},
  {"Clear",         120, 120, 120}
};
const int numKnownColors = sizeof(knownColors) / sizeof(knownColors[0]);

// --- Analysis Control ---
unsigned long lastAnalysis = 0;
const unsigned long ANALYSIS_INTERVAL = 10000; // Analyze every 10 seconds
bool cameraWarmedUp = false;


// --- 💡 4. FIXED CAMERA SETUP (Better Quality & Color) 💡 ---
void setupCamera() {
  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  
  // --- SETTING RESOLUTION (800x600) ---
  config.frame_size = FRAMESIZE_SVGA; // 800x600 - Good balance
  
  config.jpeg_quality = 10; // Good quality
  config.fb_count = 1;
  config.grab_mode = CAMERA_GRAB_LATEST;
  config.fb_location = CAMERA_FB_IN_PSRAM;

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("❌ Camera init failed: 0x%x\n", err);
    return;
  }
  
  // --- SETTING "AUTO" MODES (like CameraWebServer) ---
  sensor_t *s = esp_camera_sensor_get();
  if (s != NULL) {
    s->set_vflip(s, 1);       // Fix vertical flip
    s->set_hmirror(s, 0);     // Fix horizontal mirror
    s->set_whitebal(s, 1);      // 1 = enable Auto White Balance
    s->set_awb_gain(s, 1);      // 1 = enable AWB Gain
    s->set_wb_mode(s, 0);       // 0 = Auto
    s->set_exposure_ctrl(s, 1); // 1 = enable Auto Exposure
    s->set_gain_ctrl(s, 1);     // 1 = enable Auto Gain

    // --- 💡 HERE IS THE NEW LINE 💡 ---
    s->set_saturation(s, 2);  // -2 (grayscale) to 2 (max saturation)
  }
  
  Serial.println("✅ Camera initialized (800x600, Auto-Mode)");
}

// --- Camera Warm-up Function ---
void warmupCamera() {
  Serial.println("🔥 Warming up camera (this takes 10 seconds)...");
  int successfulFrames = 0;
  
  for (int i = 0; i < 10; i++) {
    camera_fb_t *fb = esp_camera_fb_get();
    if (fb) {
      successfulFrames++;
      esp_camera_fb_return(fb);
    }
    delay(1000); // 1 second between frames for AWB/AEC to stabilize
  }
  
  Serial.printf("✅ Camera warm-up complete: %d/10 frames\n", successfulFrames);
  cameraWarmedUp = true;
}

// --- Color Analysis Functions ---
void rgb565To888(uint16_t color, uint8_t &r, uint8_t &g, uint8_t &b) {
  r = (color >> 11) & 0x1F;
  g = (color >> 5) & 0x3F;
  b = color & 0x1F;
  r = (r * 527 + 23) >> 6;
  g = (g * 259 + 33) >> 6;
  b = (b * 527 + 23) >> 6;
}

long calculateColorDistance(uint8_t r1, uint8_t g1, uint8_t b1, uint8_t r2, uint8_t g2, uint8_t b2) {
  long dr = r1 - r2;
  long dg = g1 - g2;
  long db = b1 - b2;
  return dr * dr + dg * dg + db * db;
}

// --- 💡 5. FIXED COLOR ANALYSIS (Switches modes) 💡 ---
String analyzeImageColor() {
  if (!cameraWarmedUp) {
    return "Camera not warmed up";
  }

  Serial.println("--- 🔬 Analyzing Color ---");
  sensor_t *s = esp_camera_sensor_get();
  String closestColor = "Unknown";
  camera_fb_t *fb = NULL;

  // --- 1. SWITCH TO RGB565 MODE ---
  // This WILL freeze the /stream for a moment
  if(s->set_pixformat(s, PIXFORMAT_RGB565) != 0){
    Serial.println("❌ Failed to set pixel format to RGB565");
    return "Format switch failed";
  }
  if(s->set_framesize(s, FRAMESIZE_QVGA) != 0){ // 320x240 is fast for analysis
    Serial.println("❌ Failed to set frame size to QVGA");
    return "Size switch failed";
  }
  
  delay(250); // Give sensor time to change

  fb = esp_camera_fb_get();
  if (!fb) {
    Serial.println("❌ RGB565 capture failed");
    closestColor = "Capture failed";
  } else {
    // --- 2. ANALYZE THE RGB565 DATA ---
    int width = fb->width, height = fb->height;
    int startX = width * 2 / 10, endX = width * 8 / 10;
    int startY = height * 2 / 10, endY = height * 8 / 10;
    
    uint16_t *pixels = (uint16_t *)fb->buf;
    int32_t totalR = 0, totalG = 0, totalB = 0, pixelCount = 0;

    for (int y = startY; y < endY; y += 2) {
      for (int x = startX; x < endX; x += 2) {
        uint16_t pixel = pixels[y * width + x];
        uint8_t r, g, b;
        rgb565To888(pixel, r, g, b);
        totalR += r; totalG += g; totalB += b;
        pixelCount++;
      }
    }
    esp_camera_fb_return(fb); // Return RGB frame

    uint8_t avgR = totalR / pixelCount;
    uint8_t avgG = totalG / pixelCount;
    uint8_t avgB = totalB / pixelCount;
    Serial.printf("🎨 Average Color - R:%d, G:%d, B:%d\n", avgR, avgG, avgB);

    // Find closest color
    long minDistance = 1000000;
    for (int i = 0; i < numKnownColors; i++) {
      long distance = calculateColorDistance(avgR, avgG, avgB, 
                                             knownColors[i].r, 
                                             knownColors[i].g, 
                                             knownColors[i].b);
      Serial.printf("   📊 %s: distance %ld\n", knownColors[i].name, distance);
      if (distance < minDistance) {
        minDistance = distance;
        closestColor = knownColors[i].name;
      }
    }
  }

  // --- 3. SWITCH BACK TO JPEG MODE FOR STREAMING ---
  if(s->set_pixformat(s, PIXFORMAT_JPEG) != 0){
    Serial.println("❌ Failed to set pixel format to JPEG");
  }
  if(s->set_framesize(s, FRAMESIZE_SVGA) != 0){
    Serial.println("❌ Failed to set frame size to SVGA");
  }
  
  Serial.printf("💧 Detected Color: %s\n", closestColor.c_str());
  Serial.println("--- ✅ Analysis Complete ---");
  return closestColor;
}


// --- Firestore Functions ---
// --- 💡 6. FIXED TIMESTAMP FUNCTION 💡 ---
String getCurrentTimestamp() {
  if(!timeClient.isTimeSet()){
    Serial.println("⚠️ NTP Time not set, forcing update...");
    timeClient.forceUpdate();
  }
  time_t rawTime = timeClient.getEpochTime();
  struct tm * timeInfo = gmtime(&rawTime);
  
  char buf[32];
  // Format for Firestore
  strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%SZ", timeInfo);
  return String(buf);
}

void uploadToFirestore(String colorName) {
  WiFiClientSecure client;
  client.setInsecure();
  client.setTimeout(10000);
  
  HTTPClient http;
  String url = "https://firestore.googleapis.com/v1/projects/" + 
               String(FIREBASE_PROJECT_ID) + 
               "/databases/(default)/documents/tblWaterColor?key=" + 
               String(API_KEY);
  
  if (http.begin(client, url)) {
    http.addHeader("Content-Type", "application/json");
    http.setTimeout(10000);
    
    String payload = "{ \"fields\": {";
    payload += "\"colorName\": {\"stringValue\": \"" + colorName + "\"},";
    payload += "\"date_time\": {\"timestampValue\": \"" + getCurrentTimestamp() + "\"}";
    payload += "} }";
    
    Serial.print("📤 Uploading color to Firestore... ");
    int httpCode = http.POST(payload);
    
    if (httpCode == 200) { 
      Serial.println("✅ Success"); 
    } else {
      Serial.println("❌ Failed - HTTP: " + String(httpCode));
      Serial.println(http.getString()); // Print error response
    }
    http.end();
  } else {
    Serial.println("❌ HTTP.begin() failed");
  }
}

void saveStreamUrlToFirestore() {
  WiFiClientSecure client;
  client.setInsecure();
  client.setTimeout(10000);
  
  HTTPClient http;
  String url = "https://firestore.googleapis.com/v1/projects/" + 
               String(FIREBASE_PROJECT_ID) + 
               "/databases/(default)/documents/tblSystemInfo/latest_video?key=" + 
               String(API_KEY);
  
  if (http.begin(client, url)) {
    http.addHeader("Content-Type", "application/json");
    http.setTimeout(10000);
    
    String deviceIP = WiFi.localIP().toString();
    String videoStreamUrl = "http://" + deviceIP + "/stream";
    
    String payload = "{ \"fields\": {";
    payload += "\"videoStreamUrl\": {\"stringValue\": \"" + videoStreamUrl + "\"},";
    payload += "\"deviceIP\": {\"stringValue\": \"" + deviceIP + "\"},";
    payload += "\"lastUpdate\": {\"timestampValue\": \"" + getCurrentTimestamp() + "\"}";
    payload += "} }";
    
    Serial.print("📤 Saving stream URL... ");
    int httpCode = http.PATCH(payload);
    
    if (httpCode == 200) { 
      Serial.println("✅ Success"); 
    } else {
      Serial.println("❌ Failed");
      Serial.println(http.getString()); // Print error response
    }
    http.end();
  } else {
    Serial.println("❌ HTTP.begin() failed");
  }
}

// --- Streaming Handler ---
// --- 💡 7. FIXED FOR 20 FPS 💡 ---
void handleStream() {
  WiFiClient client = server.client();
  
  client.println("HTTP/1.1 200 OK");
  client.println("Content-Type: multipart/x-mixed-replace; boundary=frame");
  client.println("Access-Control-Allow-Origin: *");
  client.println();
  
  while (client.connected()) {
    camera_fb_t *fb = esp_camera_fb_get();
    if (!fb) {
      Serial.println("Stream capture failed!");
      continue;
    }

    client.println("--frame");
    client.println("Content-Type: image/jpeg");
    client.printf("Content-Length: %d\r\n", fb->len);
    client.println();
    client.write(fb->buf, fb->len);
    client.println();
    
    esp_camera_fb_return(fb);
    
    delay(50); // 1000ms / 50ms = 20 FPS
  }
  Serial.println("Stream client disconnected.");
}

void setup() {
  Serial.begin(115200);
  Serial.println("\n--- F.U.R.I.N.A. Color Analysis Starting ---");
  
  // Connect to WiFi
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print("🔌 Connecting to WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\n✅ WiFi Connected");
  Serial.println("📡 IP: " + WiFi.localIP().toString());

  // --- 💡 ADDED: Start NTP Client ---
  timeClient.begin();
  timeClient.forceUpdate(); // Get time immediately
  Serial.println("⏱️ NTP time synced.");
  
  // Setup camera
  setupCamera();
  
  // Warm up camera (important for stable colors)
  warmupCamera();

  // Setup server
  server.on("/stream", HTTP_GET, handleStream); // Use HTTP_GET
  server.begin();
  
  Serial.println("🌐 Stream: http://" + WiFi.localIP().toString() + "/stream");
  
  // Save URLs to Firestore
  saveStreamUrlToFirestore();
  
  // Initial color analysis
  String initialColor = analyzeImageColor();
  uploadToFirestore(initialColor);
  
  Serial.println("🚀 System ready - Streaming & Color Analysis Active");
  Serial.println("⏰ Color analysis every 10 seconds");
}

void loop() {
  server.handleClient();
  
  // Periodic color analysis
  if (millis() - lastAnalysis > ANALYSIS_INTERVAL && cameraWarmedUp) {
    String color = analyzeImageColor();
    // Only upload if the analysis was successful
    if (color.indexOf("failed") == -1 && color.indexOf("warmed") == -1) {
      uploadToFirestore(color);
    }
    lastAnalysis = millis();
  }
  
  delay(1); // Prevent watchdog timeout
}