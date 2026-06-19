#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <NTPClient.h>
#include <WiFiUdp.h>
#include <TinyGPS++.h> 
#include <ESP32Servo.h> 

// ==========================================
// 1. CONFIGURATION
// ==========================================

// --- Wi-Fi Credentials ---
#define WIFI_SSID "Furina"
#define WIFI_PASSWORD "neverland"

// --- Firebase Project Info ---
#define FIREBASE_PROJECT_ID "project-furina-260c0"
#define API_KEY "AIzaSyAodgkYKueGj58ak-v8qHRIWoB0xODYAec"

// --- Pins ---
#define ONE_WIRE_BUS_PIN 2
#define PH_PIN 35
#define TURBIDITY_PIN 34
#define RXD2 16 
#define TXD2 17 
#define SERVO_PIN 13       
#define RELAY_PIN 18       

// --- Calibrations ---
const float PH_SLOPE = -5.59;
const float PH_INTERCEPT = 27.21;

// UPDATED: Adjusted based on your 3.65V reading
const float CLEAR_WATER_VOLTAGE = 3.60;  // >3.60V = 0 NTU (Clear)
const float TURBID_WATER_VOLTAGE = 2.50; // <2.50V = 100 NTU (Max Turbidity)

// ==========================================
// 2. OBJECTS & GLOBALS
// ==========================================

WebServer server(80); 
OneWire oneWire(ONE_WIRE_BUS_PIN);
DallasTemperature tempSensor(&oneWire);
TinyGPSPlus gps;
HardwareSerial gpsSerial(2); 
Servo steeringServo;         

WiFiUDP ntpUDP;
NTPClient timeClient(ntpUDP, "pool.ntp.org", 28800);

unsigned long lastSensorTime = 0;
unsigned long lastGPSDebug = 0;

// ==========================================
// 3. HELPER FUNCTION DECLARATIONS
// ==========================================
void handleRoot();
void handleForward();
void handleLeft();
void handleRight();
void handleStop();
void handleCenter();
void handleOptions(); 
void addCorsHeaders(); 

void turnMotorON(); 
void stopMotors();
void readAndUploadSensors();
void uploadAllData(float ph, float temp, float turb, double lat, double lng);
void uploadBoatIP();
String getIsoTimestamp();
float mapFloat(float x, float in_min, float in_max, float out_min, float out_max);

// ==========================================
// 4. SETUP
// ==========================================
void setup() {
  Serial.begin(115200);
  
  // GPS
  gpsSerial.begin(9600, SERIAL_8N1, RXD2, TXD2);
  Serial.println("✅ GPS initialized at 9600 baud");

  // --- SAFETY STOP ---
  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, LOW); 
  
  steeringServo.attach(SERVO_PIN, 500, 2400); 
  steeringServo.write(60); // Center

  delay(500);
  Serial.println("\n🚀 F.U.R.I.N.A. Final System Starting...");

  // --- WI-FI CONNECT ---
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print("🔌 Connecting to Wi-Fi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(300);
    Serial.print(".");
  }
  Serial.println("\n✅ Wi-Fi connected.");
  
  // --- PRINT IP ---
  Serial.println("\n==============================================");
  Serial.print("📡 BOAT IP ADDRESS: http://");
  Serial.println(WiFi.localIP());
  Serial.println("==============================================\n");
  
  uploadBoatIP();

  // --- WEB SERVER ROUTES ---
  server.on("/", handleRoot);
  server.on("/w", handleForward);
  server.on("/a", handleLeft);
  server.on("/d", handleRight);
  server.on("/s", handleStop);
  server.on("/center", handleCenter);
  
  server.onNotFound([]() {
    if (server.method() == HTTP_OPTIONS) {
      handleOptions();
    } else {
      server.send(404, "text/plain", "Not Found");
    }
  });

  server.begin();
  Serial.println("🌐 HTTP Server Started");

  // --- SENSORS START ---
  timeClient.begin();
  timeClient.update();
  tempSensor.begin();
  analogSetPinAttenuation(PH_PIN, ADC_11db);
  analogSetPinAttenuation(TURBIDITY_PIN, ADC_11db);

  Serial.println("⚡ performing initial sensor check...");
  readAndUploadSensors();
}

// ==========================================
// 5. MAIN LOOP
// ==========================================
void loop() {
  server.handleClient(); 

  while (gpsSerial.available() > 0) {
    gps.encode(gpsSerial.read());
  }

  unsigned long currentMillis = millis();
  
  // GPS Debug (10s)
  if (currentMillis - lastGPSDebug >= 10000) {
    lastGPSDebug = currentMillis;
    // (Optional: You can uncomment this if you need to debug GPS again)
    // Serial.print("Satellites: "); Serial.println(gps.satellites.value());
  }

  // Sensor Upload (2 Minutes)
  if (currentMillis - lastSensorTime >= 120000) {
    lastSensorTime = currentMillis;
    readAndUploadSensors();
  }
}

// ==========================================
// 6. MOTOR & SERVER LOGIC
// ==========================================

void turnMotorON() { pinMode(RELAY_PIN, INPUT); }
void stopMotors() { 
  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, LOW);
  steeringServo.write(60); 
}

void addCorsHeaders() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type");
}
void handleOptions() { addCorsHeaders(); server.send(200); }
void handleRoot() { addCorsHeaders(); server.send(200, "text/plain", "F.U.R.I.N.A. Online"); }
void handleForward() { turnMotorON(); addCorsHeaders(); server.send(200, "text/plain", "Forward"); Serial.println("CMD: Forward"); }
void handleLeft() { steeringServo.write(1); addCorsHeaders(); server.send(200, "text/plain", "Left"); Serial.println("CMD: Left"); }
void handleRight() { steeringServo.write(105); addCorsHeaders(); server.send(200, "text/plain", "Right"); Serial.println("CMD: Right"); }
void handleCenter() { steeringServo.write(60); addCorsHeaders(); server.send(200, "text/plain", "Center"); Serial.println("CMD: Center"); }
void handleStop() { stopMotors(); addCorsHeaders(); server.send(200, "text/plain", "Stop"); Serial.println("CMD: Stop"); }

// ==========================================
// 7. UPDATED SENSOR LOGIC (0-100 SCALE)
// ==========================================

void readAndUploadSensors() {
    Serial.println("\n--- 📊 Reading Sensors (Samar Calibration) ---");
    double latitude = gps.location.isValid() ? gps.location.lat() : 0.0;
    double longitude = gps.location.isValid() ? gps.location.lng() : 0.0;

    // --- pH ---
    float voltage_ph_raw = analogRead(PH_PIN) * (3.3 / 4095.0);
    float phValue = (PH_SLOPE * (voltage_ph_raw * 2.0)) + PH_INTERCEPT;

    // --- Turbidity (0-100 Scale) ---
    int raw_turb = analogRead(TURBIDITY_PIN);
    float voltage_turb = raw_turb * (3.3 / 4095.0) * 2.0;
    float turbidityNTU = 0.0;
    
    // Logic: High Voltage (3.60V) = 0 (Clear)
    //        Low Voltage  (2.50V) = 100 (Turbid)
    if (voltage_turb < CLEAR_WATER_VOLTAGE) {
      turbidityNTU = mapFloat(voltage_turb, TURBID_WATER_VOLTAGE, CLEAR_WATER_VOLTAGE, 100, 0);
      turbidityNTU = constrain(turbidityNTU, 0.0f, 100.0f);
    } else {
      turbidityNTU = 0.0; // Voltage higher than 3.60V is perfectly clear
    }
    
    // --- SAMAR CONTEXT DEBUGGING ---
    Serial.print("🔍 Turbidity Voltage: "); Serial.print(voltage_turb, 2); Serial.println(" V");
    Serial.print("🔍 Turbidity Value:   "); Serial.print(turbidityNTU, 1); Serial.println(" / 100");
    
    Serial.print("💡 Status: ");
    if (turbidityNTU < 15.0) {
        Serial.println("🔵 CLEAR (<15) - Low Risk (Too Clean)");
    } 
    else if (turbidityNTU >= 15.0 && turbidityNTU <= 80.0) {
        Serial.println("⚠️ FAVORABLE RANGE (15-80) - HIGH RISK for Bloom");
    } 
    else {
        Serial.println("🟤 VERY TURBID (>80) - Moderate Risk (Washout/Mud)");
    }

    // --- Temperature ---
    tempSensor.requestTemperatures();
    float tempC = tempSensor.getTempCByIndex(0);
    if (tempC == DEVICE_DISCONNECTED_C) tempC = 0.0;

    uploadAllData(phValue, tempC, turbidityNTU, latitude, longitude);
}

void uploadAllData(float ph, float temp, float turb, double lat, double lng) {
  if (WiFi.status() != WL_CONNECTED) return;
  
  WiFiClientSecure client;
  client.setInsecure(); 
  HTTPClient http;
  
  timeClient.update(); 

  String url = "https://firestore.googleapis.com/v1/projects/" + String(FIREBASE_PROJECT_ID) + "/databases/(default)/documents/tblWaterQuality?key=" + String(API_KEY);
  
  http.begin(client, url);
  http.addHeader("Content-Type", "application/json");
  
  String payload = "{ \"fields\": {";
  payload += "\"ph\": {\"doubleValue\": " + String(ph, 2) + "},";
  payload += "\"temperature\": {\"doubleValue\": " + String(temp, 2) + "},";
  payload += "\"turbidity\": {\"doubleValue\": " + String(turb, 2) + "},";
  payload += "\"latitude\": {\"doubleValue\": " + String(lat, 6) + "},";
  payload += "\"longitude\": {\"doubleValue\": " + String(lng, 6) + "},";
  payload += "\"date_time\": {\"timestampValue\": \"" + getIsoTimestamp() + "\"}";
  payload += "} }";

  Serial.print("📤 Uploading Data... ");
  int httpCode = http.POST(payload);
  
  if (httpCode == 200) Serial.println("✅ Success");
  else Serial.printf("❌ Error %d\n", httpCode);
  
  http.end();
}

void uploadBoatIP() {
  if (WiFi.status() != WL_CONNECTED) return;
  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;
  String url = "https://firestore.googleapis.com/v1/projects/" + String(FIREBASE_PROJECT_ID) + "/databases/(default)/documents/tblSystemInfo/boatInfo?key=" + String(API_KEY);
  http.begin(client, url);
  http.addHeader("Content-Type", "application/json");
  String ipAddress = WiFi.localIP().toString();
  String payload = "{ \"fields\": {";
  payload += "\"boatIP\": {\"stringValue\": \"http://" + ipAddress + "\"},";
  payload += "\"lastUpdate\": {\"timestampValue\": \"" + getIsoTimestamp() + "\"}";
  payload += "} }";
  int httpCode = http.PATCH(payload);
  if (httpCode == 200) Serial.println("✅ IP Stored");
  http.end();
}

String getIsoTimestamp() {
  time_t rawTime = timeClient.getEpochTime();
  struct tm *timeInfo = gmtime(&rawTime);
  char buf[32];
  strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%SZ", timeInfo);
  return String(buf);
}

float mapFloat(float x, float in_min, float in_max, float out_min, float out_max) {
  return (x - in_min) * (out_max - out_min) / (in_max - in_min) + out_min;
}