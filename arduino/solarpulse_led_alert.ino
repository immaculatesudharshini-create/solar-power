/*
 * SolarPulse AI — Arduino Uno R3 LED Warning Indicator
 *
 * Hardware setup:
 *   - LED long leg (Anode, +)  -> 220Ω (or 330Ω) resistor -> Digital Pin 13 (or Pin 9)
 *   - LED short leg (Cathode, -) -> GND pin on Arduino Uno R3
 *   - USB cable connected from Arduino Uno R3 to laptop
 *
 * Note:
 *   Pin 13 also mirrors the built-in "L" LED on the Uno R3, which makes testing easy.
 *   Uses non-blocking millis() timing — never uses delay().
 *
 * Serial protocol (9600 baud, newline-terminated):
 *   Receives:
 *     WARN_1H  -> Turns LED ON for 60 seconds (ignores duplicate triggers while already ON)
 *     LED_OFF  -> Turns LED OFF immediately
 *     PING     -> Replies ACK:PONG
 *   Sends:
 *     ACK:READY
 *     ACK:LED_ON
 *     ACK:LED_OFF
 *     ACK:PONG
 */

const int LED_PIN = 13;                      // Change to 9 if using Digital Pin 9
const unsigned long LED_ON_DURATION_MS = 60000UL; // 60 seconds

bool ledActive = false;
unsigned long ledStartMillis = 0;
String inputBuffer = "";

void setLedState(bool on) {
  ledActive = on;
  digitalWrite(LED_PIN, on ? HIGH : LOW);
  if (on) {
    ledStartMillis = millis();
    Serial.println("ACK:LED_ON");
  } else {
    Serial.println("ACK:LED_OFF");
  }
}

void handleCommand(const String& cmd) {
  if (cmd == "WARN_1H") {
    // Do not repeatedly retrigger while the same warning LED cycle is active
    if (!ledActive) {
      setLedState(true);
    } else {
      Serial.println("ACK:LED_ALREADY_ON");
    }
  } else if (cmd == "LED_OFF") {
    if (ledActive) {
      setLedState(false);
    } else {
      digitalWrite(LED_PIN, LOW);
      Serial.println("ACK:LED_OFF");
    }
  } else if (cmd == "PING") {
    Serial.println("ACK:PONG");
  }
}

void setup() {
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);
  Serial.begin(9600);
  Serial.println("ACK:READY");
}

void loop() {
  // 1. Read incoming serial commands without blocking
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      inputBuffer.trim();
      if (inputBuffer.length() > 0) {
        handleCommand(inputBuffer);
        inputBuffer = "";
      }
    } else if (inputBuffer.length() < 64) {
      inputBuffer += c;
    }
  }

  // 2. Non-blocking auto-off after 60 seconds
  if (ledActive && (millis() - ledStartMillis >= LED_ON_DURATION_MS)) {
    setLedState(false);
  }
}
