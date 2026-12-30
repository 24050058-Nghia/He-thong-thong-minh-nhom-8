/*
 * ============================================================================
 * CODE ARDUINO IDE CHO ESP32-S3 - VƯỜN RAU SÂN THƯỢNG (MÔ HÌNH 2)
 * ============================================================================
 * Sơ đồ chân theo đúng hình:
 *   - Bus I2C (chung 4 dây: 3V3, GND, SDA=GPIO8, SCL=GPIO9):
 *       + AHT20 / DHT20 (0x38) : Nhiệt độ & Độ ẩm không khí
 *       + BH1750        (0x23) : Ánh sáng (Lux)
 *       + OLED SSD1306  (0x3C) : Màn hình 128x64 hiển thị thông số
 *   - Cảm biến độ ẩm đất (Analog ADC):
 *       + Tự động nhận diện GPIO18 (Mô hình 2) hoặc GPIO7 (Mô hình 1)
 *       + Lưu ý: Đất càng ướt giá trị ADC càng nhỏ
 *   - Mái che 1 Servo MG90S / MG995 đóng/mở nắp 65°:
 *       + Chân tín hiệu Servo duy nhất: GPIO14
 *       + Góc ĐÓNG MÁI (CLOSE): 0° (úp ngang đậy kín) | Góc MỞ MÁI (OPEN): 65° (mở nắp thoáng)
 *       + Quét góc mượt từng bước để không giật gãy nan gỗ hay rách bạt
 *   - Driver L298N (nhớ THÁO cả 2 jumper ENA & ENB):
 *       + Kênh B (Bơm tưới cây - OUT3/OUT4 bên trái): ENB=GPIO4,  IN3=GPIO6,  IN4=GPIO5
 *       + Kênh A (Bơm phun thuốc - OUT1/OUT2 bên phải, thay quạt cũ):
 *         ENA=GPIO17, IN1=GPIO16, IN2=GPIO15 (1 kHz, 8 bit)
 *   - Nút BOOT (GPIO0): Nhấn = ALL OFF (tắt hết động cơ khẩn cấp)
 *   - USB-UART (CH343): 115200 baud
 *
 * Thư viện cần cài trong Arduino IDE (Library Manager):
 *   1. Adafruit GFX Library
 *   2. Adafruit SSD1306
 * ============================================================================
 */

#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Wire.h>

// ===================== CẤU HÌNH CHÂN (MÔ HÌNH 2 & MÔ HÌNH 1) =====================
#define I2C_SDA_PIN 8
#define I2C_SCL_PIN 9
#define SOIL_ADC_PIN 18    // Chân mặc định Mô hình 2 (GPIO18)
#define SOIL_ADC_ALT_PIN 7 // Chân dự phòng Mô hình 1 (GPIO7) - tự động nhận diện

// Mái che 1 Servo MG90S 180° đóng/mở nắp (Đóng 0° / Mở 65°)
#define SERVO_SHADE_PIN                                                        \
  14 // Chân tín hiệu Servo duy nhất điều khiển mái (GPIO14)
#define SHADE_ANGLE_CLOSE 0 // Góc ĐÓNG mái (úp ngang che kín vườn): 0°
#define SHADE_ANGLE_OPEN 65 // Góc MỞ mái (mở nắp lên 65° thông thoáng): 65°
// Lưu ý lắp đặt: nếu chiều quay ngược lại do cách gắn cần gạt, chỉ cần đảo 2 số trên thành 65 / 0.
#define SHADE_STEP_DELAY_MS                                                    \
  15 // Độ trễ mỗi bước 1° (ms) giúp đóng/mở mái êm, không giật rách vải bạt

// L298N - Kênh B (OUT3/OUT4 bên trái: Máy bơm tưới DC 5V)
#define ENB_PIN 4
#define IN3_PIN 6
#define IN4_PIN 5

// L298N - Kênh A (OUT1/OUT2 bên phải: Máy bơm phun thuốc DC 5V - thay vào vị trí quạt cũ)
// Điều khiển PWM độc lập trên ENA (GPIO17) để phun thuốc NHẸ DỊU (~59% công suất, PWM 150/255),
// không làm dập lá xà lách; hoàn toàn độc lập kênh với Kênh B (GPIO4) và Servo (GPIO14).
#define ENA_PIN 17 // Enable Kênh A - nhớ tháo jumper ENA khi cắm dây vào GPIO17
#define IN1_PIN 16 // Hướng bơm thuốc
#define IN2_PIN 15 // Hướng bơm thuốc
#define PWM_CH_A 0
#define SPRAY_PWM 150 // Phun nhẹ (chỉnh 120–255; mặc định 150/255 ≈ 59%)

// Nút BOOT trên board
#define BOOT_BTN_PIN 0

// ===================== ĐỊA CHỈ I2C & MÀN HÌNH =====================
#define AHT20_ADDR 0x38
#define BH1750_ADDR 0x23
#define BH1750_ALT_ADDR 0x5C
#define OLED_ADDR_1 0x3C
#define OLED_ADDR_2 0x3D
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_IS_SH1106 0 // Đổi thành 1 nếu dùng màn OLED 1.3 inch (chip SH1106)

// ===================== PWM & HIỆU CHUẨN CẢM BIẾN ĐẤT =====================
#define PWM_FREQ 1000
#define PWM_RES 8
#define PWM_CH_B 1

// Timer riêng cho 1 Servo MG90S 180° mái che (50Hz, 12-bit) trên kênh 2 để không
// xung đột với bơm (kênh 1). Nguồn 5V (ưu tiên nguồn ngoài 5V >= 1A, nối chung GND ESP32-S3).
// Dải xung chuẩn an toàn cho MG90S 180°: 500–2400us (0° = 500us, 90° = 1450us, 180° = 2400us).
#define SERVO_PWM_FREQ 50
#define SERVO_PWM_RES 12
#define PWM_CH_SERVO 2
#define SERVO_MIN_US 500
#define SERVO_MAX_US 2400

// Chọn loại Servo:
//   0 = MG90S 180° (loại giữ đúng góc - bước 2° mượt, tới góc tự ngắt PWM tránh rè/nóng)
//   1 = Servo 360° (loại quay liên tục theo thời gian)
#define SERVO_IS_360 0
#define SERVO_STEP_DEG 2         // Nhích 2° mỗi nhịp cho MG90S đóng/mở êm (~0.6s cho 65°)
#define SERVO_STEP_MS 18         // Thời gian giữa mỗi nhịp 2° (ms)
#define SERVO_SETTLE_MS 550      // Giữ xung ổn định 550ms rồi ngắt PWM để MG90S nghỉ hẳn
#define SERVO_360_STOP_US 1500   // Xung phanh 60ms (3 chu kỳ 50Hz) trước khi cắt PWM về 0
#define SERVO_360_CLOSE_US 1050  // Xung lực MẠNH chiều ĐÓNG (xa 1500us để đủ mô-men kéo nắp)
#define SERVO_360_OPEN_US 1950   // Xung lực MẠNH chiều MỞ (xa 1500us để đủ mô-men nâng nắp)
// Tách riêng thời gian Đóng & Mở (~65°): mở cần nhỉnh hơn một chút để bù trọng lực nâng nắp.
// Nếu thực tế quay bị ngược chiều: đổi 2 số 1050 và 1950 cho nhau.
// Nếu quay thiếu/dư góc: tăng/giảm 2 số ms bên dưới (hoặc thử nhanh qua Serial: OPEN_MS:290 / CLOSE_MS:245).
#define SHADE_360_CLOSE_MS 240
#define SHADE_360_OPEN_MS 285
#define SERVO_360_BRAKE_MS 60    // 60ms = 3 khung xung 50Hz phanh dứt khoát, giảm trôi quán tính

#define SOIL_ADC_DRY 3400 // ADC khi đất khô hẳn (0%)
#define SOIL_ADC_WET 1300 // ADC khi đất ướt bão hòa (100%)

// Ngưỡng tự động tưới đất & đóng/mở mái che (chế độ AUTO) có trễ chống giật (Hysteresis)
#define SOIL_PUMP_ON_PCT 55      // Đất khô < 55% -> tự động BẬT bơm tưới
#define SOIL_PUMP_OFF_PCT 70     // Đất đủ ẩm >= 70% -> tự động NGẮT bơm tưới
#define SHADE_CLOSE_TEMP_C 31.0f // Nhiệt độ >= 31.0°C -> tự động ĐÓNG mái (0°)
#define SHADE_OPEN_TEMP_C 29.0f  // Nhiệt độ < 29.0°C (và ánh sáng dịu) -> tự động MỞ mái (65°)
#define SHADE_CLOSE_LUX 35000.0f // Ánh sáng >= 35.000 lx -> tự động ĐÓNG mái (0°)
#define SHADE_OPEN_LUX 30000.0f  // Ánh sáng < 30.000 lx (và nhiệt dịu) -> tự động MỞ mái (65°)

// Giới hạn xung I2C chuẩn 100kHz (khớp 100% bản chạy ổn định trên ESP32-S3)
#define I2C_BUS_CLOCK 100000UL
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1, I2C_BUS_CLOCK,
                         I2C_BUS_CLOCK);

// ===================== BIẾN TRẠNG THÁI =====================

bool oledReady = false, ahtReady = false, bhReady = false;
bool ahtHasData = false, bhHasData = false;
bool ahtNeedReset = false;
uint8_t lastAhtStatus = 0;
String i2cScanSummary = "";
uint8_t oledAddr = OLED_ADDR_1;
uint8_t bhAddr = BH1750_ADDR;
uint8_t activeSdaPin = I2C_SDA_PIN;
uint8_t activeSclPin = I2C_SCL_PIN;
uint8_t activeSoilPin = SOIL_ADC_PIN; // Mặc định cố định GPIO18 (Mô hình 2)
bool soilPinLocked = true;
uint8_t ahtFailStreak = 0;
uint8_t bhFailStreak = 0;
uint8_t bhZeroStreak = 0;
unsigned long lastI2cRecoverMs = 0;
unsigned long lastI2cSummaryMs = 0;

float tempC = 0.0;
float airHum = 0.0;
float luxVal = 0.0;
int soilAdc = 0;
int soilPct = 0;

String sysMode = "AUTO"; // AUTO | MANUAL | ALL_OFF
bool allOff = false;
bool rainHoldClose = false; // Giữ đóng mái 0° khi Camera báo mưa mà không mất AUTO bơm tưới

bool pumpOn = false;
int pumpPwm = 0;

bool sprayOn = false;
int sprayPwm = 0;
unsigned long sprayStopAtMs = 0;

String shadeState = "OPEN"; // OPEN | CLOSE | STOP
int chaDir = 0;             // 1: Đóng/Che, -1: Mở, 0: Dừng
int chaPwm = 220;           // Dùng làm tốc độ quét servo khi điều khiển từ web
int currentShadeAngle = SHADE_ANGLE_OPEN;
int targetShadeAngle = SHADE_ANGLE_OPEN;
bool shadeAngleKnown = false;
unsigned long lastServoStepMs = 0;
bool servoPulseActive = false;
unsigned long servoReleaseAtMs = 0;
bool servoIs360 = (SERVO_IS_360 != 0);
unsigned long shade360CloseMs = SHADE_360_CLOSE_MS;
unsigned long shade360OpenMs = SHADE_360_OPEN_MS;
uint32_t servo360CloseUs = SERVO_360_CLOSE_US;
uint32_t servo360OpenUs = SERVO_360_OPEN_US;

unsigned long lastSensorMs = 0;
unsigned long lastOledMs = 0;
unsigned long lastOledRetryMs = 0;
unsigned long btnLowSinceMs = 0;
bool btnHandled = false;
bool bootBtnReleasedOnce = false;
bool pumpRev = false;
bool sprayRev = false;
String rxBuf = "";

// ===================== KHAI BÁO HÀM (PROTOTYPES) =====================
void setupPwm(uint8_t pin, uint8_t ch, uint32_t freq = PWM_FREQ,
              uint8_t res = PWM_RES);
void writePwm(uint8_t pin, uint8_t ch, uint32_t duty);
void writeShadeServoUs(uint32_t pulseUs);
void stopShadeServoPwm();
void writeShadeServoAngle(int angleDeg);
int getShadeMinAngle();
int getShadeMaxAngle();
int getShadeCoverPct();
void updateShadeServoStep(unsigned long now);
void waitAndStepServo(unsigned long ms);
void recoverI2CBus(uint8_t sdaPin, uint8_t sclPin);
int countKnownI2CDevices();
void ensureBestI2CPins();
String buildI2CScanSummary();
void scanI2C();
bool i2cDevicePresent(uint8_t addr);
bool initOLED();
void flushOLED();
uint8_t readAhtStatusByte();
bool initAHT20();
bool readAHT20(float &t, float &h);
bool initBH1750();
bool readBH1750(float &lux);
bool isSoilPinConnected(uint8_t pin);
void detectSoilPin();
void readSoil();
void setPump(bool on, int pwm);
void setSpray(bool on, unsigned long durationSec = 0);
void setChannelA(int dir, int pwm, const String &label);
void doAllOff();
void drawOLED();
String buildJsonString();
void sendJson();
void handleCommand(String cmd);

// ===================== HỖ TRỢ PWM (TƯƠNG THÍCH ESP32 CORE 2.x & 3.x)
// =====================
void setupPwm(uint8_t pin, uint8_t ch, uint32_t freq, uint8_t res) {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  bool ok = ledcAttach(pin, freq, res);
  Serial.print("[PWM] Core3 ledcAttach GPIO");
  Serial.print(pin);
  Serial.println(ok ? " -> OK" : " -> FAIL");
#else
  ledcSetup(ch, freq, res);
  ledcAttachPin(pin, ch);
  Serial.print("[PWM] Core2 ledcAttachPin GPIO");
  Serial.print(pin);
  Serial.print(" ch=");
  Serial.println(ch);
#endif
}

void writePwm(uint8_t pin, uint8_t ch, uint32_t duty) {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(pin, duty);
#else
  ledcWrite(ch, duty);
#endif
}

void writeShadeServoUs(uint32_t pulseUs) {
  uint32_t clampedUs = constrain(pulseUs, 400UL, 2600UL);
  uint32_t maxDuty = (1UL << SERVO_PWM_RES) - 1;
  uint32_t duty = (clampedUs * maxDuty) / 20000UL;
  writePwm(SERVO_SHADE_PIN, PWM_CH_SERVO, duty);
  servoPulseActive = true;
}

void stopShadeServoPwm() {
  writePwm(SERVO_SHADE_PIN, PWM_CH_SERVO, 0);
  servoPulseActive = false;
  servoReleaseAtMs = 0;
}

void writeShadeServoAngle(int angleDeg) {
  int clamped = constrain(angleDeg, 0, 180);
  uint32_t pulseUs = map(clamped, 0, 180, SERVO_MIN_US, SERVO_MAX_US);
  writeShadeServoUs(pulseUs);
}

int getShadeMinAngle() { return min(SHADE_ANGLE_OPEN, SHADE_ANGLE_CLOSE); }

int getShadeMaxAngle() { return max(SHADE_ANGLE_OPEN, SHADE_ANGLE_CLOSE); }

int getShadeCoverPct() {
  int pct = map(currentShadeAngle, SHADE_ANGLE_OPEN, SHADE_ANGLE_CLOSE, 0, 100);
  return constrain(pct, 0, 100);
}

void updateShadeServoStep(unsigned long now) {
  if (allOff) {
    if (servoPulseActive) {
      stopShadeServoPwm();
    }
    return;
  }

  // Bản MG995 360° (quay liên tục): quay đúng khoảng thời gian -> phanh 60ms (3 khung 50Hz) -> cắt PWM dừng hẳn
  if (servoIs360) {
    if (servoPulseActive && servoReleaseAtMs > 0 &&
        (long)(now - servoReleaseAtMs) >= 0) {
      writeShadeServoUs(SERVO_360_STOP_US);
      delay(SERVO_360_BRAKE_MS);
      stopShadeServoPwm();
      chaDir = 0;
    }
    return;
  }

  // Bản MG90S 180°: quét mượt theo bước 2° (tránh giật cục) rồi tự ngắt PWM khi ổn định
  if (currentShadeAngle != targetShadeAngle) {
    if (now - lastServoStepMs >= SERVO_STEP_MS) {
      lastServoStepMs = now;
      if (currentShadeAngle < targetShadeAngle) {
        currentShadeAngle = min(currentShadeAngle + SERVO_STEP_DEG, targetShadeAngle);
      } else if (currentShadeAngle > targetShadeAngle) {
        currentShadeAngle = max(currentShadeAngle - SERVO_STEP_DEG, targetShadeAngle);
      }
      writeShadeServoAngle(currentShadeAngle);

      if (currentShadeAngle == targetShadeAngle) {
        chaDir = 0;
        servoReleaseAtMs = now + SERVO_SETTLE_MS;
      }
    }
    return;
  }

  // Đã tới góc đích -> chờ ổn định xong thì ngắt xung PWM để servo nghỉ hẳn (không rè / không quay tiếp)
  if (servoPulseActive && servoReleaseAtMs > 0 &&
      (long)(now - servoReleaseAtMs) >= 0) {
    stopShadeServoPwm();
    chaDir = 0;
  }
}

// Giữ servo quét mượt ngay cả trong lúc chờ cảm biến I2C (AHT20 80ms / BH1750 120ms)
void waitAndStepServo(unsigned long ms) {
  unsigned long start = millis();
  while ((millis() - start) < ms) {
    updateShadeServoStep(millis());
    delay(2);
  }
}

// ===================== ĐỌC AHT20 / DHT20 / AHT10 (0x38) =====================
uint8_t readAhtStatusByte() {
  Wire.beginTransmission(AHT20_ADDR);
  Wire.write(0x71);
  if (Wire.endTransmission() == 0) {
    if (Wire.requestFrom((uint8_t)AHT20_ADDR, (uint8_t)1) >= 1 &&
        Wire.available() >= 1) {
      lastAhtStatus = Wire.read();
      return lastAhtStatus;
    }
  }
  // Fallback cho AHT10 (không dùng lệnh 0x71)
  if (Wire.requestFrom((uint8_t)AHT20_ADDR, (uint8_t)1) >= 1 &&
      Wire.available() >= 1) {
    lastAhtStatus = Wire.read();
    return lastAhtStatus;
  }
  return 0xFF;
}

bool initAHT20() {
  if (!i2cDevicePresent(AHT20_ADDR))
    return false;

  if (ahtNeedReset) {
    Wire.beginTransmission(AHT20_ADDR);
    Wire.write(0xBA); // Soft reset
    Wire.endTransmission();
    waitAndStepServo(20);
    ahtNeedReset = false;
  }

  uint8_t st = readAhtStatusByte();
  // Nếu bit hiệu chuẩn (bit 3 = 0x08) chưa bật -> khởi tạo chuẩn AHT20 (0xBE) rồi fallback AHT10 (0xE1)
  if (st == 0xFF || (st & 0x08) == 0) {
    Wire.beginTransmission(AHT20_ADDR);
    Wire.write(0xBE);
    Wire.write(0x08);
    Wire.write(0x00);
    Wire.endTransmission();
    waitAndStepServo(15);
    st = readAhtStatusByte();

    if (st == 0xFF || (st & 0x08) == 0) {
      Wire.beginTransmission(AHT20_ADDR);
      Wire.write(0xE1);
      Wire.write(0x08);
      Wire.write(0x00);
      Wire.endTransmission();
      waitAndStepServo(20);
      readAhtStatusByte();
    }
  }

  return true;
}

bool readAHT20(float &t, float &h) {
  Wire.beginTransmission(AHT20_ADDR);
  Wire.write(0xAC);
  Wire.write(0x33);
  Wire.write(0x00);
  if (Wire.endTransmission() != 0) {
    ahtNeedReset = true;
    return false;
  }

  waitAndStepServo(80);
  uint8_t d[6] = {0};
  for (int attempt = 0; attempt < 4; attempt++) {
    if (Wire.requestFrom((uint8_t)AHT20_ADDR, (uint8_t)6) >= 6 &&
        Wire.available() >= 6) {
      for (int i = 0; i < 6; i++)
        d[i] = Wire.read();
      lastAhtStatus = d[0];
      if ((d[0] & 0x80) == 0) {
        uint32_t rawH =
            ((uint32_t)d[1] << 12) | ((uint32_t)d[2] << 4) | (d[3] >> 4);
        uint32_t rawT =
            (((uint32_t)(d[3] & 0x0F)) << 16) | ((uint32_t)d[4] << 8) | d[5];
        if ((rawH == 0 && rawT == 0) || (rawH == 0xFFFFF && rawT == 0xFFFFF)) {
          ahtNeedReset = true;
          return false;
        }
        float nextH = constrain((rawH * 100.0f) / 1048576.0f, 0.0f, 100.0f);
        float nextT = (rawT * 200.0f) / 1048576.0f - 50.0f;
        if (nextT >= -10.0f && nextT <= 70.0f) {
          h = nextH;
          t = nextT;
          ahtHasData = true;
          ahtNeedReset = false;
          return true;
        }
      }
    }
    waitAndStepServo(15);
  }
  ahtNeedReset = true;
  return false;
}

// ===================== ĐỌC BH1750 (0x23 HOẶC 0x5C) =====================
bool initBH1750() {
  uint8_t addrs[2] = {BH1750_ADDR, BH1750_ALT_ADDR};
  for (int i = 0; i < 2; i++) {
    uint8_t cand = addrs[i];
    if (!i2cDevicePresent(cand))
      continue;
    Wire.beginTransmission(cand);
    Wire.write(0x01); // Power On
    if (Wire.endTransmission() != 0)
      continue;
    waitAndStepServo(15);
    Wire.beginTransmission(cand);
    Wire.write(0x07); // Reset Data Register
    Wire.endTransmission();
    waitAndStepServo(10);
    Wire.beginTransmission(cand);
    Wire.write(0x10); // Continuous High-Res Mode (max 180ms)
    if (Wire.endTransmission() != 0)
      continue;
    bhAddr = cand;
    bhFailStreak = 0;
    bhZeroStreak = 0;
    waitAndStepServo(160);
    return true;
  }
  return false;
}

bool readBH1750(float &lux) {
  if (Wire.requestFrom(bhAddr, (uint8_t)2) < 2 || Wire.available() < 2)
    return false;
  uint16_t raw = ((uint16_t)Wire.read() << 8) | Wire.read();
  if (raw == 0) {
    // Nếu BH1750 vừa sụt áp về Power-Down (0x0000), cấp lại lệnh Power-On + Continuous H-Res
    bhZeroStreak++;
    if (bhZeroStreak >= 2) {
      Wire.beginTransmission(bhAddr);
      Wire.write(0x01);
      Wire.endTransmission();
      Wire.beginTransmission(bhAddr);
      Wire.write(0x10);
      Wire.endTransmission();
      bhZeroStreak = 0;
    }
  } else {
    bhZeroStreak = 0;
  }
  lux = raw / 1.2f;
  bhHasData = true;
  return true;
}

// ===================== ĐỌC CẢM BIẾN ĐẤT (TỰ NHẬN GPIO18 / GPIO7) =====================
bool isSoilPinConnected(uint8_t pin) {
  pinMode(pin, INPUT_PULLUP);
  delayMicroseconds(400);
  long upSum = 0;
  for (int i = 0; i < 4; i++)
    upSum += analogRead(pin);
  int vUp = upSum / 4;

  pinMode(pin, INPUT_PULLDOWN);
  delayMicroseconds(400);
  long dnSum = 0;
  for (int i = 0; i < 4; i++)
    dnSum += analogRead(pin);
  int vDn = dnSum / 4;

  // Trả ngay về chế độ Analog trở kháng cao thuần túy để không làm sai lệch ADC
  pinMode(pin, INPUT);
  analogSetPinAttenuation(pin, ADC_11db);

  // Chân để trống (floating) bị kéo sát 4095 khi PULLUP và sát 0 khi PULLDOWN (hiệu > 3450)
  return (vUp - vDn) <= 3450;
}

void detectSoilPin() {
  if (soilPinLocked)
    return;
  bool p18Conn = isSoilPinConnected(SOIL_ADC_PIN);
  bool p7Conn = isSoilPinConnected(SOIL_ADC_ALT_PIN);

  if (p18Conn && !p7Conn) {
    activeSoilPin = SOIL_ADC_PIN;
  } else if (p7Conn && !p18Conn) {
    activeSoilPin = SOIL_ADC_ALT_PIN;
  } else if (p18Conn && p7Conn) {
    int a18 = analogRead(SOIL_ADC_PIN);
    int a7 = analogRead(SOIL_ADC_ALT_PIN);
    if ((a18 <= 30 || a18 >= 4085) && (a7 > 30 && a7 < 4085))
      activeSoilPin = SOIL_ADC_ALT_PIN;
    else
      activeSoilPin = SOIL_ADC_PIN;
  }
  pinMode(activeSoilPin, INPUT);
  analogSetPinAttenuation(activeSoilPin, ADC_11db);
  Serial.print("[SOIL] Chon chan ADC do am dat: GPIO");
  Serial.print(activeSoilPin);
  Serial.print(" (GPIO18=");
  Serial.print(p18Conn ? "CONNECTED" : "FLOAT");
  Serial.print(", GPIO7=");
  Serial.print(p7Conn ? "CONNECTED" : "FLOAT");
  Serial.println(")");
}

void readSoil() {
  long sum = 0;
  int minV = 4095, maxV = 0;
  for (int i = 0; i < 12; i++) {
    int v = analogRead(activeSoilPin);
    sum += v;
    if (v < minV)
      minV = v;
    if (v > maxV)
      maxV = v;
    waitAndStepServo(2);
  }
  // Bỏ giá trị lớn nhất và nhỏ nhất để lọc nhiễu ADC ESP32-S3
  soilAdc = (sum - minV - maxV) / 10;
  soilPct = constrain(map(soilAdc, SOIL_ADC_DRY, SOIL_ADC_WET, 0, 100), 0, 100);
}

// ===================== ĐIỀU KHIỂN L298N (ĐỘC LẬP 2 BƠM) =====================
// Kênh B (OUT3/OUT4 bên trái): Máy bơm tưới cây
void setPump(bool on, int pwm) {
  bool prevOn = pumpOn;
  int prevPwm = pumpPwm;
  if (allOff || !on || pwm <= 0) {
    pumpOn = false;
    pumpPwm = 0;
    digitalWrite(IN3_PIN, LOW);
    digitalWrite(IN4_PIN, LOW);
    writePwm(ENB_PIN, PWM_CH_B, 0);
  } else {
    pumpOn = true;
    pumpPwm = constrain(pwm, 0, 255);
    digitalWrite(IN3_PIN, pumpRev ? LOW : HIGH);
    digitalWrite(IN4_PIN, pumpRev ? HIGH : LOW);
    writePwm(ENB_PIN, PWM_CH_B, pumpPwm);
  }
  if (pumpOn != prevOn || pumpPwm != prevPwm) {
    Serial.print("[L298N-B] PUMP=");
    Serial.print(pumpOn ? "ON" : "OFF");
    Serial.print(" ENB(GPIO4)=");
    Serial.print(pumpPwm);
    Serial.print(" IN3(GPIO6)=");
    Serial.print(pumpOn ? (pumpRev ? "LOW" : "HIGH") : "LOW");
    Serial.print(" IN4(GPIO5)=");
    Serial.println(pumpOn ? (pumpRev ? "HIGH" : "LOW") : "LOW");
  }
}

// Hàm điều khiển Servo mái che (GPIO14) - giữ tên setChannelA để tương thích code cũ

void setChannelA(int dir, int pwm, const String &label) {
  if (allOff) {
    chaDir = 0;
    chaPwm = 0;
    targetShadeAngle = currentShadeAngle;
    stopShadeServoPwm(); // Ngắt xung Servo khi DỪNG KHẨN CẤP
    if (label.length() > 0)
      shadeState = label;
    return;
  }

  if (dir == 0) {
    chaDir = 0;
    chaPwm = 0;
    targetShadeAngle = currentShadeAngle;
    stopShadeServoPwm(); // Ngắt xung Servo ngay lập tức khi bấm STOP
    if (currentShadeAngle == SHADE_ANGLE_CLOSE)
      shadeState = "CLOSE";
    else if (currentShadeAngle == SHADE_ANGLE_OPEN)
      shadeState = "OPEN";
    else if (label.length() > 0)
      shadeState = label;
    else
      shadeState = "STOP";
    return;
  }

  chaDir = dir;
  chaPwm = constrain(pwm > 0 ? pwm : 180, 100, 255);

  if (servoIs360) {
    // Bản MG995 360°: CHỐNG bấm trùng cùng chiều làm quay lố gãy nắp
    if (dir > 0 && shadeState == "CLOSE") {
      chaDir = 0;
      stopShadeServoPwm();
      return;
    }
    if (dir < 0 && shadeState == "OPEN") {
      chaDir = 0;
      stopShadeServoPwm();
      return;
    }
    if (dir > 0) {
      currentShadeAngle = SHADE_ANGLE_CLOSE;
      targetShadeAngle = SHADE_ANGLE_CLOSE;
      shadeState = "CLOSE";
      writeShadeServoUs(servo360CloseUs);
      servoReleaseAtMs = millis() + shade360CloseMs;
    } else {
      currentShadeAngle = SHADE_ANGLE_OPEN;
      targetShadeAngle = SHADE_ANGLE_OPEN;
      shadeState = "OPEN";
      writeShadeServoUs(servo360OpenUs);
      servoReleaseAtMs = millis() + shade360OpenMs;
    }
    return;
  }

  if (dir > 0) {
    targetShadeAngle = SHADE_ANGLE_CLOSE; // ĐÓNG mái (0°)
    shadeState = "CLOSE";
  } else {
    targetShadeAngle = SHADE_ANGLE_OPEN; // MỞ mái (65°)
    shadeState = "OPEN";
  }

  // Lần đầu tiên sau khi cấp điện chưa biết góc vật lý hiện tại -> đi thẳng tới góc đích (không giật ngược)
  if (!shadeAngleKnown) {
    shadeAngleKnown = true;
    currentShadeAngle = targetShadeAngle;
    chaDir = 0;
    writeShadeServoAngle(currentShadeAngle);
    servoReleaseAtMs = millis() + 850;
    return;
  }

  servoReleaseAtMs =
      (currentShadeAngle == targetShadeAngle) ? (millis() + SERVO_SETTLE_MS) : 0;
  lastServoStepMs = millis();
  writeShadeServoAngle(currentShadeAngle);
}

// Kênh A (OUT1/OUT2 bên phải): Máy bơm phun thuốc (PWM nhẹ độc lập 100% với Kênh B)
void setSpray(bool on, unsigned long durationSec) {
  bool prevOn = sprayOn;
  if (allOff || !on) {
    sprayOn = false;
    sprayPwm = 0;
    sprayStopAtMs = 0;
    writePwm(ENA_PIN, PWM_CH_A, 0);
    digitalWrite(IN1_PIN, LOW);
    digitalWrite(IN2_PIN, LOW);
  } else {
    sprayOn = true;
    sprayPwm = SPRAY_PWM;
    digitalWrite(IN1_PIN, sprayRev ? LOW : HIGH);
    digitalWrite(IN2_PIN, sprayRev ? HIGH : LOW);
    writePwm(ENA_PIN, PWM_CH_A, sprayPwm);
    sprayStopAtMs = (durationSec > 0) ? (millis() + durationSec * 1000UL) : 0;
  }
  if (sprayOn != prevOn || sprayOn) {
    Serial.print("[L298N-A] SPRAY=");
    Serial.print(sprayOn ? "ON" : "OFF");
    Serial.print(" ENA(GPIO17)=");
    Serial.print(sprayPwm);
    Serial.print(" IN1(GPIO16)=");
    Serial.print(sprayOn ? (sprayRev ? "LOW" : "HIGH") : "LOW");
    Serial.print(" IN2(GPIO15)=");
    Serial.println(sprayOn ? (sprayRev ? "HIGH" : "LOW") : "LOW");
  }
}

void doAllOff() {
  allOff = true;
  rainHoldClose = false;
  sysMode = "ALL_OFF";
  setPump(false, 0);
  setSpray(false, 0);
  setChannelA(0, 0, shadeState);
}

// ===================== HỖ TRỢ PHỤC HỒI BUS I2C & KHỞI TẠO OLED =====================
void recoverI2CBus(uint8_t sdaPin, uint8_t sclPin) {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 2
  Wire.end();
#endif
  pinMode(sdaPin, INPUT_PULLUP);
  pinMode(sclPin, OUTPUT);
  digitalWrite(sclPin, HIGH);
  delayMicroseconds(10);

  // Phát tối đa 12 xung clock SCL để giải phóng slave I2C bị kẹt giữ SDA=LOW
  for (int i = 0; i < 12 && digitalRead(sdaPin) == LOW; i++) {
    digitalWrite(sclPin, LOW);
    delayMicroseconds(8);
    digitalWrite(sclPin, HIGH);
    delayMicroseconds(8);
  }

  // Tạo điều kiện STOP chuẩn I2C
  digitalWrite(sclPin, LOW);
  delayMicroseconds(6);
  pinMode(sdaPin, OUTPUT);
  digitalWrite(sdaPin, LOW);
  delayMicroseconds(6);
  digitalWrite(sclPin, HIGH);
  delayMicroseconds(6);
  digitalWrite(sdaPin, HIGH);
  delayMicroseconds(6);
  pinMode(sdaPin, INPUT_PULLUP);

  Wire.begin(sdaPin, sclPin);
  Wire.setClock(I2C_BUS_CLOCK);
  Wire.setTimeOut(60);
}

bool i2cDevicePresent(uint8_t addr) {
  Wire.beginTransmission(addr);
  return (Wire.endTransmission() == 0);
}

int countKnownI2CDevices() {
  static const uint8_t known[] = {AHT20_ADDR, BH1750_ADDR, BH1750_ALT_ADDR,
                                  OLED_ADDR_1, OLED_ADDR_2};
  int cnt = 0;
  for (uint8_t i = 0; i < sizeof(known); i++) {
    if (i2cDevicePresent(known[i]))
      cnt++;
  }
  return cnt;
}

bool tryI2CPair(uint8_t sdaPin, uint8_t sclPin) {
  recoverI2CBus(sdaPin, sclPin);
  if (countKnownI2CDevices() > 0) {
    activeSdaPin = sdaPin;
    activeSclPin = sclPin;
    return true;
  }
  return false;
}

void ensureBestI2CPins() {
  // 1. Ưu tiên cặp chân chuẩn theo sơ đồ (SDA=GPIO8, SCL=GPIO9)
  if (tryI2CPair(I2C_SDA_PIN, I2C_SCL_PIN))
    return;

  // 2. Thử chiều đảo dây (SDA=GPIO9, SCL=GPIO8) nếu người dùng lỡ cắm chéo
  if (tryI2CPair(I2C_SCL_PIN, I2C_SDA_PIN)) {
    Serial.println("[I2C] Phat hien dao day -> SDA=GPIO9, SCL=GPIO8");
    return;
  }

  // 3. Chưa thấy thiết bị -> giữ đúng chân chuẩn SDA=8, SCL=9 (không quét làm chậm loop)
  activeSdaPin = I2C_SDA_PIN;
  activeSclPin = I2C_SCL_PIN;
  recoverI2CBus(activeSdaPin, activeSclPin);
}

String buildI2CScanSummary() {
  String out = "";
  for (uint8_t addr = 0x08; addr <= 0x77; addr++) {
    if (i2cDevicePresent(addr)) {
      if (out.length() > 0)
        out += ",";
      out += "0x";
      if (addr < 16)
        out += "0";
      String hexStr = String(addr, HEX);
      hexStr.toUpperCase();
      out += hexStr;
    }
  }
  if (out.length() == 0)
    out = "NONE";
  return out;
}

void scanI2C() {
  i2cScanSummary = buildI2CScanSummary();
  Serial.print("[I2C] Quet bus SDA=");
  Serial.print(activeSdaPin);
  Serial.print(" SCL=");
  Serial.print(activeSclPin);
  Serial.print(" -> ");
  if (i2cScanSummary == "NONE") {
    Serial.println("KHONG THAY THIET BI NAO (kiem tra day 3V3, GND, SDA, SCL)");
  } else {
    Serial.println(i2cScanSummary);
  }
}

void sh1106SendCmd(uint8_t cmd) {
  Wire.beginTransmission(oledAddr);
  Wire.write(0x00);
  Wire.write(cmd);
  Wire.endTransmission();
}

void sh1106Init() {
  static const uint8_t initSeq[] = {
      0xAE, 0xD5, 0x80, 0xA8, 0x3F, 0xD3, 0x00, 0x40, 0xAD, 0x8B, 0xA1, 0xC8,
      0xDA, 0x12, 0x81, 0x80, 0xD9, 0x1F, 0xDB, 0x40, 0x33, 0xA6, 0xAF};
  for (uint8_t i = 0; i < sizeof(initSeq); i++) {
    sh1106SendCmd(initSeq[i]);
  }
}

void flushOLED() {
  if (!oledReady)
    return;
#if OLED_IS_SH1106
  uint8_t *buf = display.getBuffer();
  if (!buf)
    return;
  for (uint8_t page = 0; page < 8; page++) {
    sh1106SendCmd(0xB0 + page);
    sh1106SendCmd(0x02);
    sh1106SendCmd(0x10);
    for (uint8_t col = 0; col < 128; col += 16) {
      Wire.beginTransmission(oledAddr);
      Wire.write(0x40);
      Wire.write(&buf[page * 128 + col], 16);
      Wire.endTransmission();
    }
  }
#else
  display.display();
#endif
}

bool initOLED() {
  uint8_t candidates[2] = {OLED_ADDR_1, OLED_ADDR_2};
  for (int i = 0; i < 2; i++) {
    uint8_t addr = candidates[i];
    if (!i2cDevicePresent(addr))
      continue;

    // periphBegin = false de khong goi lai Wire.begin() lam mat cau hinh chan
    // 8/9 tren ESP32-S3
    if (display.begin(SSD1306_SWITCHCAPVCC, addr, true, false)) {
      oledAddr = addr;
#if OLED_IS_SH1106
      sh1106Init();
#endif
      Serial.print("[OLED] Khoi tao thanh cong tai dia chi 0x");
      Serial.println(oledAddr, HEX);
      return true;
    }
  }
  Serial.println("[OLED] Khong tim thay OLED tai 0x3C hoac 0x3D!");
  return false;
}

// ===================== HIỂN THỊ OLED SSD1306 / SH1106 =====================
void drawOLED() {
  if (!oledReady)
    return;
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(1);

  display.setCursor(0, 0);
  if (allOff) {
    display.print("!! ALL OFF (BOOT) !!");
  } else {
    display.print("NHOM8 ");
    display.print(sysMode);
    display.setCursor(98, 0);
    display.print("USB");
  }
  display.drawLine(0, 10, 127, 10, SSD1306_WHITE);

  display.setCursor(0, 13);
  display.print("Nhiet do: ");
  if (ahtReady && ahtHasData) {
    display.print(tempC, 1);
    display.print(" C");
  } else {
    display.print("-- (LOI)");
  }

  display.setCursor(0, 23);
  display.print("Am KK   : ");
  if (ahtReady && ahtHasData) {
    display.print(airHum, 1);
    display.print(" %");
  } else {
    display.print("-- (LOI)");
  }

  display.setCursor(0, 33);
  display.print("Am dat  : ");
  display.print(soilPct);
  display.print("% (");
  display.print(soilAdc);
  display.print(")");

  display.setCursor(0, 43);
  display.print("Anh sang: ");
  if (bhReady && bhHasData) {
    display.print((int)luxVal);
    display.print(" lx");
  } else {
    display.print("-- (LOI)");
  }

  display.setCursor(0, 54);
  display.print("B:");
  if (pumpOn)
    display.print(pumpPwm);
  else
    display.print("TAT");
  display.print(" P:");
  display.print(sprayOn ? "BAT" : "TAT");
  display.print(" M:");
  display.print(shadeState);

  flushOLED();
}

// ===================== TẠO & GỬI JSON LÊN HTML/PC (USB SERIAL)
// =====================
String buildJsonString() {
  String s = "{";
  s += "\"temp\":" + String(tempC, 1);
  s += ",\"hum\":" + String(airHum, 1);
  s += ",\"lux\":" + String((int)luxVal);
  s += ",\"soil_adc\":" + String(soilAdc);
  s += ",\"soil_pct\":" + String(soilPct);
  s += ",\"soil_pin\":" + String(activeSoilPin);
  s += ",\"pump\":" + String(pumpOn ? 1 : 0);
  s += ",\"pump_pwm\":" + String(pumpPwm);
  s += ",\"spray\":" + String(sprayOn ? 1 : 0);
  s += ",\"shade\":\"" + shadeState + "\"";
  s += ",\"cha_dir\":" + String(chaDir);
  s += ",\"cha_pwm\":" + String(chaPwm);
  s += ",\"shade_angle\":" + String(currentShadeAngle);
  s += ",\"shade_pct\":" + String(getShadeCoverPct());
  s += ",\"mode\":\"" + sysMode + "\"";
  s += ",\"all_off\":" + String(allOff ? 1 : 0);
  s += ",\"oled\":" + String(oledReady ? 1 : 0);
  s += ",\"aht\":" + String((ahtReady && ahtHasData) ? 1 : 0);
  s += ",\"bh\":" + String((bhReady && bhHasData) ? 1 : 0);
  s += ",\"aht_st\":" + String(lastAhtStatus);
  s += ",\"i2c_devs\":\"" + (i2cScanSummary.length() > 0 ? i2cScanSummary : String("NONE")) + "\"";
  s += ",\"sda_pin\":" + String(activeSdaPin);
  s += ",\"scl_pin\":" + String(activeSclPin);
  s += ",\"wifi\":0";
  s += ",\"ip\":\"0.0.0.0\"";
  s += "}";
  return s;
}

void sendJson() { Serial.println(buildJsonString()); }

// ===================== NHẬN LỆNH TỪ HTML DASHBOARD (USB SERIAL)
// ===================== Các lệnh đơn giản qua Serial / Wi-Fi /cmd:
//   ALL_OFF | RESET_OFF | MODE:AUTO | MODE:MANUAL
//   PUMP:1,200 | PUMP:0,0
//   SPRAY:1 | SPRAY:1,5 (phun 5s tự tắt) | SPRAY:0
//   SHADE:CLOSE,180 (Đóng mái 0°) | SHADE:OPEN,180 (Mở mái 65°) |
//   SHADE:RAIN_CLOSE | SHADE:RAIN_OPEN |
//   SHADE:TOGGLE | SHADE:STOP,0 | ANGLE:0 (Đóng 0°) | ANGLE:65 (Mở 65°)
//   SOIL_PIN:18 | SOIL_PIN:7 | SOIL_PIN:AUTO
void handleCommand(String cmd) {
  cmd.trim();
  if (cmd.length() == 0)
    return;
  Serial.print("[CMD] ");
  Serial.println(cmd);

  if (cmd == "PING") {
    sendJson();
    return;
  }
  if (cmd == "I2C_SCAN") {
    ensureBestI2CPins();
    scanI2C();
    if (!oledReady)
      oledReady = initOLED();
    ahtNeedReset = true;
    ahtReady = initAHT20();
    if (ahtReady && !readAHT20(tempC, airHum))
      ahtReady = false;
    bhReady = initBH1750();
    if (bhReady && !readBH1750(luxVal))
      bhReady = false;
    sendJson();
    drawOLED();
    return;
  }
  if (cmd == "ALL_OFF") {
    doAllOff();
    sendJson();
    drawOLED();
    return;
  }
  if (cmd == "RESET_OFF") {
    allOff = false;
    rainHoldClose = false;
    sysMode = "AUTO";
    stopShadeServoPwm();
    sendJson();
    drawOLED();
    return;
  }
  if (cmd == "STOP") {
    rainHoldClose = false;
    sysMode = "MANUAL";
    setChannelA(0, 0, "STOP");
    sendJson();
    drawOLED();
    return;
  }
  if (cmd.startsWith("SOIL_PIN:")) {
    String arg = cmd.substring(9);
    arg.trim();
    arg.toUpperCase();
    if (arg == "AUTO") {
      soilPinLocked = false;
      detectSoilPin();
    } else {
      int p = arg.toInt();
      if (p == SOIL_ADC_PIN || p == SOIL_ADC_ALT_PIN) {
        activeSoilPin = (uint8_t)p;
        soilPinLocked = true;
        pinMode(activeSoilPin, INPUT);
        analogSetPinAttenuation(activeSoilPin, ADC_11db);
        Serial.print("[SOIL] Khoa chan ADC co dinh: GPIO");
        Serial.println(activeSoilPin);
      }
    }
    readSoil();
    sendJson();
    drawOLED();
    return;
  }
  if (cmd.startsWith("SERVO360:")) {
    servoIs360 = (cmd.substring(9).toInt() != 0);
    stopShadeServoPwm();
    Serial.print("[SERVO] Che do: ");
    Serial.println(servoIs360 ? "360 (quay lien tuc theo thoi gian)" : "180 (goc)");
    sendJson();
    return;
  }
  if (cmd.startsWith("TIME:")) {
    long ms = cmd.substring(5).toInt();
    unsigned long clamped = (unsigned long)constrain(ms, 80L, 4000L);
    shade360CloseMs = clamped;
    shade360OpenMs = clamped;
    Serial.print("[SERVO] Thoi gian Dong/Mo 360: ");
    Serial.print(clamped);
    Serial.println(" ms");
    return;
  }
  if (cmd.startsWith("CLOSE_MS:")) {
    shade360CloseMs = (unsigned long)constrain(cmd.substring(9).toInt(), 80L, 4000L);
    Serial.print("[SERVO] CLOSE_MS=");
    Serial.println(shade360CloseMs);
    return;
  }
  if (cmd.startsWith("OPEN_MS:")) {
    shade360OpenMs = (unsigned long)constrain(cmd.substring(8).toInt(), 80L, 4000L);
    Serial.print("[SERVO] OPEN_MS=");
    Serial.println(shade360OpenMs);
    return;
  }
  if (cmd.startsWith("CLOSE_US:")) {
    servo360CloseUs = (uint32_t)constrain(cmd.substring(9).toInt(), SERVO_MIN_US, SERVO_MAX_US);
    Serial.print("[SERVO] CLOSE_US=");
    Serial.println(servo360CloseUs);
    return;
  }
  if (cmd.startsWith("OPEN_US:")) {
    servo360OpenUs = (uint32_t)constrain(cmd.substring(8).toInt(), SERVO_MIN_US, SERVO_MAX_US);
    Serial.print("[SERVO] OPEN_US=");
    Serial.println(servo360OpenUs);
    return;
  }
  if (cmd == "NUDGE_CLOSE" && servoIs360) {
    sysMode = "MANUAL";
    writeShadeServoUs(servo360CloseUs);
    servoReleaseAtMs = millis() + 70;
    return;
  }
  if (cmd == "NUDGE_OPEN" && servoIs360) {
    sysMode = "MANUAL";
    writeShadeServoUs(servo360OpenUs);
    servoReleaseAtMs = millis() + 70;
    return;
  }
  if (allOff) {
    sendJson();
    return;
  }
  if (cmd == "MODE:AUTO") {
    sysMode = "AUTO";
    sendJson();
    drawOLED();
    return;
  }
  if (cmd == "MODE:MANUAL") {
    rainHoldClose = false;
    sysMode = "MANUAL";
    sendJson();
    drawOLED();
    return;
  }
  if (cmd == "PUMP_REV") {
    pumpRev = !pumpRev;
    if (pumpOn)
      setPump(true, pumpPwm);
    Serial.print("[L298N-B] Dao chieu PUMP pumpRev=");
    Serial.println(pumpRev ? 1 : 0);
    return;
  }
  if (cmd == "SPRAY_REV") {
    sprayRev = !sprayRev;
    if (sprayOn)
      setSpray(true, 0);
    Serial.print("[L298N-A] Dao chieu SPRAY sprayRev=");
    Serial.println(sprayRev ? 1 : 0);
    return;
  }
  if (cmd.startsWith("PUMP:")) {
    sysMode = "MANUAL";
    int comma = cmd.indexOf(',');
    int on = cmd.substring(5, comma > 0 ? comma : cmd.length()).toInt();
    String pwmStr = comma > 0 ? cmd.substring(comma + 1) : "";
    pwmStr.trim();
    int pwm = pwmStr.length() > 0 ? pwmStr.toInt() : (on == 1 ? 200 : 0);
    setPump(on == 1, pwm);
    sendJson();
    drawOLED();
    return;
  }
  if (cmd.startsWith("SPRAY:")) {
    int comma = cmd.indexOf(',');
    int on = cmd.substring(6, comma > 0 ? comma : cmd.length()).toInt();
    unsigned long sec =
        comma > 0 ? (unsigned long)max(0L, cmd.substring(comma + 1).toInt())
                  : 0;
    setSpray(on == 1, sec);
    sendJson();
    drawOLED();
    return;
  }
  if (cmd.startsWith("SHADE:")) {
    int comma = cmd.indexOf(',');
    String act = cmd.substring(6, comma > 0 ? comma : cmd.length());
    act.trim();
    act.toUpperCase();
    int pwm = comma > 0 ? cmd.substring(comma + 1).toInt() : 180;
    if (act == "RAIN_CLOSE") {
      rainHoldClose = true;
      setChannelA(1, pwm, "CLOSE");
      sendJson();
      drawOLED();
      return;
    }
    if (act == "RAIN_OPEN") {
      rainHoldClose = false;
      bool hotOrBright = (ahtReady && tempC >= SHADE_CLOSE_TEMP_C) ||
                         (bhReady && luxVal >= SHADE_CLOSE_LUX);
      if (sysMode != "AUTO" || !hotOrBright) {
        setChannelA(-1, pwm, "OPEN");
      }
      sendJson();
      drawOLED();
      return;
    }
    rainHoldClose = false;
    sysMode = "MANUAL";
    if (act == "TOGGLE") {
      act = (shadeState == "CLOSE") ? "OPEN" : "CLOSE";
    }
    if (act == "CLOSE")
      setChannelA(1, pwm, "CLOSE");
    else if (act == "OPEN")
      setChannelA(-1, pwm, "OPEN");
    else
      setChannelA(0, 0, "STOP");
    sendJson();
    drawOLED();
    return;
  }
  if (cmd.startsWith("ANGLE:")) {
    rainHoldClose = false;
    sysMode = "MANUAL";
    if (servoIs360) {
      stopShadeServoPwm();
      sendJson();
      drawOLED();
      return;
    }
    int rawDeg = cmd.substring(6).toInt();
    int deg = constrain(rawDeg, getShadeMinAngle(), getShadeMaxAngle());
    targetShadeAngle = deg;
    if (chaPwm <= 0)
      chaPwm = 180;
    chaDir =
        (deg < currentShadeAngle) ? 1 : ((deg > currentShadeAngle) ? -1 : 0);
    servoReleaseAtMs =
        (currentShadeAngle == targetShadeAngle) ? (millis() + SERVO_SETTLE_MS) : 0;
    writeShadeServoAngle(currentShadeAngle);
    if (abs(deg - SHADE_ANGLE_CLOSE) <= 8)
      shadeState = "CLOSE";
    else if (abs(deg - SHADE_ANGLE_OPEN) <= 8)
      shadeState = "OPEN";
    else
      shadeState = "STOP";
    sendJson();
    drawOLED();
  }
}

void setup() {
  Serial.begin(115200);
  delay(250); // Cho nguon 3V3 & mach reset OLED on dinh
  Serial.println("\n[BOOT] ESP32-S3 da vao setup()!");

  pinMode(ENA_PIN, OUTPUT);
  pinMode(IN1_PIN, OUTPUT);
  pinMode(IN2_PIN, OUTPUT);
  pinMode(IN3_PIN, OUTPUT);
  pinMode(IN4_PIN, OUTPUT);
  digitalWrite(ENA_PIN, LOW);
  digitalWrite(IN1_PIN, LOW);
  digitalWrite(IN2_PIN, LOW);
  digitalWrite(IN3_PIN, LOW);
  digitalWrite(IN4_PIN, LOW);
  setupPwm(ENA_PIN, PWM_CH_A, PWM_FREQ, PWM_RES);
  setupPwm(ENB_PIN, PWM_CH_B, PWM_FREQ, PWM_RES);
  setupPwm(SERVO_SHADE_PIN, PWM_CH_SERVO, SERVO_PWM_FREQ, SERVO_PWM_RES);
  setPump(false, 0);
  setSpray(false, 0);
  currentShadeAngle = SHADE_ANGLE_OPEN;
  targetShadeAngle = SHADE_ANGLE_OPEN;
  // KHÔNG phát xung servo ngay khi mới bật nguồn -> tránh servo tự xoay loạn hoặc sụt áp lúc boot
  stopShadeServoPwm();
  shadeState = "OPEN";
  Serial.println("[BOOT] PWM & Servo GPIO14 OK (Idle PWM=0)");

  pinMode(BOOT_BTN_PIN, INPUT_PULLUP);
  analogReadResolution(12);
  activeSoilPin = SOIL_ADC_PIN; // Cố định chân cảm biến đất GPIO18 (Mô hình 2)
  soilPinLocked = true;
  pinMode(activeSoilPin, INPUT);
  analogSetPinAttenuation(activeSoilPin, ADC_11db);

  Serial.println("[BOOT] Khoi tao & quet I2C (50kHz)...");
  ensureBestI2CPins();
  scanI2C();
  oledReady = initOLED();
  if (oledReady) {
    display.clearDisplay();
    display.setTextSize(1);
    display.setTextColor(SSD1306_WHITE);
    display.setCursor(10, 24);
    display.println("NHOM 8 - ESP32-S3");
    display.setCursor(18, 38);
    display.println("San sang ket noi");
    flushOLED();
  }

  ahtReady = initAHT20();
  if (ahtReady && !readAHT20(tempC, airHum)) {
    ahtReady = false;
  }
  bhReady = initBH1750();
  if (bhReady && !readBH1750(luxVal)) {
    bhReady = false;
  }
  readSoil();

  delay(250);
  lastOledMs = millis();
}

void loop() {
  unsigned long now = millis();

  // 1. Nút BOOT (GPIO0): Phải thấy nút nhả HIGH ít nhất 1 lần sau 2s đầu mới nhận nhấn LOW,
  //    chống mạch nạp CH343 (DTR=1, RTS=0) kéo giữ GPIO0=LOW làm khóa nhầm ALL_OFF khi mở cổng COM!
  bool btn = digitalRead(BOOT_BTN_PIN);
  if (now > 2000) {
    if (btn == HIGH) {
      bootBtnReleasedOnce = true;
      btnLowSinceMs = 0;
      btnHandled = false;
    } else if (bootBtnReleasedOnce) {
      if (btnLowSinceMs == 0)
        btnLowSinceMs = now;
      if (!btnHandled && (now - btnLowSinceMs >= 350)) {
        btnHandled = true;
        if (!allOff)
          doAllOff();
        else {
          allOff = false;
          sysMode = "AUTO";
          stopShadeServoPwm();
        }
        sendJson();
        drawOLED();
      }
    }
  }

  // 2. Đọc lệnh từ Dashboard / Backend qua USB Serial (hỗ trợ cả LF và CR)
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (rxBuf.length() > 0) {
        handleCommand(rxBuf);
        rxBuf = "";
      }
    } else {
      rxBuf += c;
      if (rxBuf.length() > 128)
        rxBuf = "";
    }
  }

  // 2b. Tự động tắt bơm phun thuốc nếu có hẹn giờ (SPRAY:1,giây)
  if (sprayOn && sprayStopAtMs > 0 && (long)(now - sprayStopAtMs) >= 0) {
    setSpray(false, 0);
    sendJson();
    drawOLED();
  }

  // 2c. Quét góc servo mái che mượt (không chặn loop)
  updateShadeServoStep(now);

  // 3. Đọc cảm biến & chạy logic AUTO cơ bản mỗi 1 giây
  if (now - lastSensorMs >= 1000) {
    lastSensorMs = now;

    // Nếu cả AHT và BH1750 đều chưa có dữ liệu thực -> tự giải phóng & quét lại bus I2C mỗi 4s
    if (!ahtHasData && !bhHasData && (now - lastI2cRecoverMs >= 4000)) {
      lastI2cRecoverMs = now;
      ensureBestI2CPins();
      scanI2C();
      if (!oledReady)
        oledReady = initOLED();
    } else if ((!ahtReady || !bhReady) && (now - lastI2cSummaryMs >= 3000)) {
      // Nếu thiếu 1 trong 2 cảm biến -> cập nhật danh sách địa chỉ I2C đang nhận mỗi 3s
      lastI2cSummaryMs = now;
      i2cScanSummary = buildI2CScanSummary();
    }

    if (!ahtReady)
      ahtReady = initAHT20();
    if (ahtReady) {
      if (readAHT20(tempC, airHum)) {
        ahtFailStreak = 0;
      } else {
        ahtFailStreak++;
        if (!ahtHasData || ahtFailStreak >= 3) {
          ahtReady = false;
        }
      }
    }

    if (!bhReady)
      bhReady = initBH1750();
    if (bhReady) {
      if (readBH1750(luxVal)) {
        bhFailStreak = 0;
      } else {
        bhFailStreak++;
        if (!bhHasData || bhFailStreak >= 3) {
          bhReady = false;
        }
      }
    }

    readSoil();

    bool ahtOkNow = ahtReady && ahtHasData;
    bool bhOkNow = bhReady && bhHasData;
    if (!allOff && sysMode == "AUTO") {
      // Tự động tưới khi đất khô (<55%), ngắt khi đủ ẩm (>=70%)
      if (soilPct < SOIL_PUMP_ON_PCT)
        setPump(true, 235);
      else if (soilPct >= SOIL_PUMP_OFF_PCT)
        setPump(false, 0);

      // Tự động đóng nắp mái che (0°) khi quá nắng / quá nóng (>=31°C hoặc >=35000 lx) hoặc đang mưa,
      // tự mở mái che (65°) khi dịu mát (<29°C và <30000 lx)
      bool tooHotOrBright = (ahtOkNow && tempC >= SHADE_CLOSE_TEMP_C) ||
                            (bhOkNow && luxVal >= SHADE_CLOSE_LUX);
      bool coolAndMild = (ahtOkNow || bhOkNow) &&
                         (!ahtOkNow || tempC < SHADE_OPEN_TEMP_C) &&
                         (!bhOkNow || luxVal < SHADE_OPEN_LUX);
      if (tooHotOrBright || rainHoldClose) {
        if (shadeState != "CLOSE")
          setChannelA(1, 200, "CLOSE");
      } else if (coolAndMild) {
        if (shadeState != "OPEN")
          setChannelA(-1, 200, "OPEN");
      }
    }

    sendJson();
  }

  // 4. Cập nhật OLED mỗi 500ms (tự thử kết nối lại OLED mỗi 3s nếu chưa nhận)
  if (!oledReady && (now - lastOledRetryMs >= 3000)) {
    lastOledRetryMs = now;
    oledReady = initOLED();
    if (oledReady)
      drawOLED();
  }
  if (oledReady && (now - lastOledMs >= 500)) {
    lastOledMs = now;
    drawOLED();
  }
}
