/**
 * LPA Logger Google Apps Script
 * Menggantikan fungsi Arduino ESP32 untuk mengirim data random ke ThingsBoard & KLH
 * 
 * FITUR:
 * - Kirim data ke ThingsBoard setiap 10 menit
 * - Kirim data ke KLH setiap 1 jam
 * - Generate data sensor random yang realistis
 * - Logging aktivitas ke Google Sheets (opsional)
 */

// ============= KONFIGURASI UTAMA =============

const CONFIG = {
  // Device Info
  DEVICE_ID: "LPA-M1529092025-P0003",
  DEVICE_NAME: "LPALogger",
  DEVICE_VERSION: "1.0.28-GAS",
  
  // ThingsBoard Config
  TB_HOST: "thingsboard.lpa-instrument.com",
  TB_PORT: 8080,
  TB_TOKEN: "VwEyPxl7fKdfpBiS2OSH",
  TB_ENABLED: true,
  
  // KLH Config
  KLH_HOST: "gambutindonesia.kemenlh.go.id",
  KLH_PORT: 443,
  KLH_ENDPOINT: "/backoffice-SPAgambut/api/v1/realtime_push",
  KLH_EMAIL: "superadmin@nsp.com",
  KLH_PASSWORD: "Nsp@1234567890",
  API_KEY: "KLHK-FDK-4222195475",
  
  // Location
  LATITUDE: -2.5489,
  LONGITUDE: 112.7234,
  
  // Logging (optional - set ke null jika tidak ingin log ke Sheets)
  SHEET_ID: null, // Ganti dengan ID Google Sheets jika ingin logging
  SHEET_NAME: "SendLog"
};

// ============= FUNGSI GENERATE DATA RANDOM =============

/**
 * Generate data sensor random yang realistis
 */
function generateRandomSensorData() {
  return {
    // RR - Rain (mm) - hujan: 0-5 mm per interval
    rain: parseFloat((Math.random() * 5).toFixed(2)),
    rainCumulative: parseFloat((Math.random() * 100).toFixed(2)),
    
    // SM - Soil Moisture (%) - kelembaban tanah: 20-80%
    soilMoisture: parseFloat((20 + Math.random() * 60).toFixed(2)),
    
    // WL - Water Level (cm) - level air: 0-200 cm
    waterLevel: parseFloat((Math.random() * 200).toFixed(2)),
    
    // TMAT - tinggi muka air tanah (cm) - 0-150 cm
    tmat: parseFloat((Math.random() * 150).toFixed(2)),
    
    // ST - Soil Temperature (°C) - suhu tanah: 20-35°C
    soilTemp: parseFloat((20 + Math.random() * 15).toFixed(2)),
    
    // TTi - DHT Temperature (°C) - suhu box: 25-40°C
    boxTemp: parseFloat((25 + Math.random() * 15).toFixed(2)),
    
    // SEC - Electrical Conductivity (µS/cm) - EC: 100-1500
    ec: parseFloat((100 + Math.random() * 1400).toFixed(2)),
    
    // BT - Battery (%) - baterai: 60-100%
    battery: parseFloat((60 + Math.random() * 40).toFixed(0)),
    
    // SG - Signal/RSSI (dBm) - sinyal WiFi: -90 to -40
    signal: parseFloat((-90 + Math.random() * 50).toFixed(2)),
    
    // Humidity - kelembaban box: 40-90%
    humidity: parseFloat((40 + Math.random() * 50).toFixed(2)),
    
    // Battery Voltage (V) - 3.0-4.2V
    batteryVolt: parseFloat((3.0 + Math.random() * 1.2).toFixed(2))
  };
}

// ============= FUNGSI KIRIM KE KLH =============

/**
 * Login ke KLH dan dapatkan access token
 */
function klhLogin() {
  const url = `https://${CONFIG.KLH_HOST}/backoffice-SPAgambut/api/v1/auth/login`;
  
  const payload = {
    email: CONFIG.KLH_EMAIL,
    password: CONFIG.KLH_PASSWORD
  };
  
  const options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };
  
  try {
    const response = UrlFetchApp.fetch(url, options);
    const responseCode = response.getResponseCode();
    const responseText = response.getContentText();
    
    Logger.log(`[KLH-LOGIN] Response Code: ${responseCode}`);
    Logger.log(`[KLH-LOGIN] Response: ${responseText}`);
    
    if (responseCode === 200 || responseCode === 201) {
      const data = JSON.parse(responseText);
      // Token biasanya di data.token atau data.access_token
      const token = data.token || data.access_token || data.data?.token;
      
      if (token) {
        // Simpan token ke PropertiesService (cache selama 6 jam)
        const scriptProperties = PropertiesService.getScriptProperties();
        scriptProperties.setProperty('KLH_TOKEN', token);
        scriptProperties.setProperty('KLH_TOKEN_TIME', new Date().getTime().toString());
        Logger.log('[KLH-LOGIN] Token berhasil disimpan');
        return token;
      }
    }
    
    Logger.log('[KLH-LOGIN] GAGAL: Token tidak ditemukan dalam response');
    return null;
    
  } catch (error) {
    Logger.log(`[KLH-LOGIN] ERROR: ${error.toString()}`);
    return null;
  }
}

/**
 * Dapatkan token KLH (dari cache atau login baru)
 */
function getKlhToken() {
  const scriptProperties = PropertiesService.getScriptProperties();
  const cachedToken = scriptProperties.getProperty('KLH_TOKEN');
  const tokenTime = scriptProperties.getProperty('KLH_TOKEN_TIME');
  
  // Cek apakah token masih valid (< 6 jam)
  if (cachedToken && tokenTime) {
    const elapsed = new Date().getTime() - parseInt(tokenTime);
    const sixHours = 6 * 60 * 60 * 1000;
    
    if (elapsed < sixHours) {
      Logger.log('[KLH-TOKEN] Menggunakan token cache');
      return cachedToken;
    }
  }
  
  // Token expired atau tidak ada, login ulang
  Logger.log('[KLH-TOKEN] Token expired/tidak ada, login ulang...');
  return klhLogin();
}

/**
 * Kirim data sensor ke server KLH
 */
function sendToKLH() {
  const timestamp = new Date();
  const isoDate = timestamp.toISOString();
  
  // Generate data random
  const data = generateRandomSensorData();
  
  // Format payload sesuai Arduino (line 4109-4136)
  const payload = {
    Date: isoDate,
    DeviceId: CONFIG.DEVICE_ID,
    SensorData: [
      { SensorId: "RR", FinalData: data.rain, RawData: data.rain },
      { SensorId: "SM", FinalData: data.soilMoisture, RawData: data.soilMoisture },
      { SensorId: "WL", FinalData: data.tmat, RawData: data.tmat },
      { SensorId: "ST", FinalData: data.soilTemp, RawData: data.soilTemp },
      { SensorId: "TTi", FinalData: data.boxTemp, RawData: data.boxTemp },
      { SensorId: "SEC", FinalData: data.ec, RawData: data.ec },
      { SensorId: "BT", FinalData: data.battery, RawData: data.battery },
      { SensorId: "SG", FinalData: data.signal, RawData: data.signal },
      { SensorId: "Lat", FinalData: CONFIG.LATITUDE, RawData: CONFIG.LATITUDE },
      { SensorId: "Lon", FinalData: CONFIG.LONGITUDE, RawData: CONFIG.LONGITUDE }
    ]
  };
  
  // Dapatkan token
  const token = getKlhToken();
  if (!token) {
    Logger.log('[KLH] GAGAL: Tidak bisa mendapatkan token');
    logToSheet('KLH', 'FAIL', 'No token', JSON.stringify(payload));
    return { success: false, message: 'No token' };
  }
  
  // Kirim data
  const url = `https://${CONFIG.KLH_HOST}${CONFIG.KLH_ENDPOINT}`;
  
  const options = {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'Authorization': `Bearer ${token}`,
      'x-api-key': CONFIG.API_KEY
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };
  
  try {
    const response = UrlFetchApp.fetch(url, options);
    const responseCode = response.getResponseCode();
    const responseText = response.getContentText();
    
    Logger.log(`[KLH] Response Code: ${responseCode}`);
    Logger.log(`[KLH] Response: ${responseText}`);
    
    const success = (responseCode === 200 || responseCode === 201);
    const status = success ? 'OK' : 'FAIL';
    
    logToSheet('KLH', status, `Code: ${responseCode}`, JSON.stringify(payload));
    
    return {
      success: success,
      statusCode: responseCode,
      message: responseText
    };
    
  } catch (error) {
    Logger.log(`[KLH] ERROR: ${error.toString()}`);
    logToSheet('KLH', 'ERROR', error.toString(), JSON.stringify(payload));
    return {
      success: false,
      message: error.toString()
    };
  }
}

// ============= FUNGSI KIRIM KE THINGSBOARD =============

/**
 * Kirim telemetri ke ThingsBoard
 */
function sendToThingsBoard() {
  if (!CONFIG.TB_ENABLED) {
    Logger.log('[TB] ThingsBoard disabled');
    return { success: false, message: 'Disabled' };
  }
  
  const timestamp = new Date();
  const epochMs = timestamp.getTime();
  const isoDate = timestamp.toISOString();
  
  // Generate data random
  const data = generateRandomSensorData();
  
  // Format payload sesuai buildTbTelemetry() (line 4194-4218)
  const telemetry = {
    ts: epochMs,
    values: {
      // Device Info
      DeviceId: CONFIG.DEVICE_ID,
      DeviceVer: CONFIG.DEVICE_VERSION,
      
      // Sensor Data
      RR: data.rain,              // Rain delta
      RRcum: data.rainCumulative, // Rain cumulative
      SM: data.soilMoisture,      // Soil moisture
      WL: data.waterLevel,        // Water level
      TMAT: data.tmat,            // Tinggi muka air tanah
      ST: data.soilTemp,          // Soil temperature
      EC: data.ec,                // Electrical conductivity
      BT: data.battery,           // Battery percentage
      SG: data.signal,            // Signal strength
      Lat: CONFIG.LATITUDE,
      Lon: CONFIG.LONGITUDE,
      
      // Additional Info
      BattVolt: data.batteryVolt,
      TTi: data.boxTemp,          // Box temperature
      Humidity: data.humidity,    // Box humidity
      Timestamp: isoDate,
      
      // Status flags
      ApiCode: 200,
      ApiStatus: true,
      ApiMsg: "Simulated data from Google Apps Script",
      KlhLog: "GAS-Simulated",
      OtaLog: "-"
    }
  };
  
  // Kirim ke ThingsBoard
  const url = `http://${CONFIG.TB_HOST}:${CONFIG.TB_PORT}/api/v1/${CONFIG.TB_TOKEN}/telemetry`;
  
  const options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(telemetry),
    muteHttpExceptions: true
  };
  
  try {
    const response = UrlFetchApp.fetch(url, options);
    const responseCode = response.getResponseCode();
    const responseText = response.getContentText();
    
    Logger.log(`[TB] Response Code: ${responseCode}`);
    Logger.log(`[TB] Response: ${responseText}`);
    
    const success = (responseCode === 200);
    const status = success ? 'OK' : 'FAIL';
    
    logToSheet('ThingsBoard', status, `Code: ${responseCode}`, JSON.stringify(telemetry));
    
    return {
      success: success,
      statusCode: responseCode,
      message: responseText
    };
    
  } catch (error) {
    Logger.log(`[TB] ERROR: ${error.toString()}`);
    logToSheet('ThingsBoard', 'ERROR', error.toString(), JSON.stringify(telemetry));
    return {
      success: false,
      message: error.toString()
    };
  }
}

// ============= FUNGSI LOGGING (OPSIONAL) =============

/**
 * Log hasil pengiriman ke Google Sheets (opsional)
 */
function logToSheet(destination, status, message, payload) {
  if (!CONFIG.SHEET_ID) {
    return; // Logging disabled
  }
  
  try {
    const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
    const sheet = ss.getSheetByName(CONFIG.SHEET_NAME) || ss.insertSheet(CONFIG.SHEET_NAME);
    
    // Tambahkan header jika sheet kosong
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(['Timestamp', 'Destination', 'Status', 'Message', 'Payload']);
    }
    
    // Tambahkan log entry
    const timestamp = new Date();
    sheet.appendRow([
      timestamp,
      destination,
      status,
      message,
      payload.substring(0, 1000) // Batasi panjang payload
    ]);
    
    // Auto-resize columns (opsional)
    if (sheet.getLastRow() === 2) {
      sheet.autoResizeColumns(1, 4);
    }
    
  } catch (error) {
    Logger.log(`[LOG-SHEET] ERROR: ${error.toString()}`);
  }
}

// ============= TRIGGER FUNCTIONS =============

/**
 * Fungsi yang dipanggil setiap 10 menit (untuk ThingsBoard)
 * Setup: Triggers -> Time-driven -> Minutes timer -> Every 10 minutes
 */
function triggerThingsBoard10Min() {
  Logger.log('========== TRIGGER: ThingsBoard (10 min) ==========');
  const result = sendToThingsBoard();
  Logger.log(`[TB] Result: ${JSON.stringify(result)}`);
}

/**
 * Fungsi yang dipanggil setiap 1 jam (untuk KLH)
 * Setup: Triggers -> Time-driven -> Hour timer -> Every hour
 */
function triggerKLH1Hour() {
  Logger.log('========== TRIGGER: KLH (1 hour) ==========');
  const result = sendToKLH();
  Logger.log(`[KLH] Result: ${JSON.stringify(result)}`);
}

/**
 * Fungsi gabungan untuk testing (kirim ke semua server)
 * Bisa dipanggil manual untuk test
 */
function testSendAll() {
  Logger.log('========== TEST: Send to All Servers ==========');
  
  // Test ThingsBoard
  const tbResult = sendToThingsBoard();
  Logger.log(`[TB] Result: ${JSON.stringify(tbResult)}`);
  
  // Test KLH
  const klhResult = sendToKLH();
  Logger.log(`[KLH] Result: ${JSON.stringify(klhResult)}`);
  
  Logger.log('========== TEST SELESAI ==========');
}

/**
 * Test login KLH
 */
function testKLHLogin() {
  Logger.log('========== TEST: KLH Login ==========');
  const token = klhLogin();
  Logger.log(`Token: ${token}`);
}

/**
 * Test generate random data
 */
function testGenerateData() {
  Logger.log('========== TEST: Generate Random Data ==========');
  const data = generateRandomSensorData();
  Logger.log(JSON.stringify(data, null, 2));
}
