from __future__ import annotations

import json
import math
import threading
import time
from datetime import datetime, timezone
from typing import Any, Callable, Dict, Optional

import serial
import serial.tools.list_ports

from app.config import Settings
from app.schemas import Esp32Telemetry, SystemStatusResponse


SHADE_OPEN_ANGLE = 65
SHADE_MID_ANGLE = 33


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _clamp_angle(val: Any, shade_str: str) -> int:
    try:
        num = int(round(float(val)))
        return max(0, min(SHADE_OPEN_ANGLE, num))
    except (TypeError, ValueError):
        return 0 if str(shade_str).upper() == "CLOSE" else SHADE_OPEN_ANGLE


class SerialManager:
    """Quản lý kết nối 2 chiều ESP32-S3 qua USB Serial (115200 baud) hoặc Simulator."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._lock = threading.RLock()
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._ser: Optional[serial.Serial] = None

        self._telemetry: Dict[str, Any] = Esp32Telemetry().model_dump()
        self._source: str = "simulator" if settings.serial_mode == "simulator" else "disconnected"
        self._connected: bool = settings.serial_mode == "simulator"
        self._serial_port: Optional[str] = None
        self._last_updated: Optional[datetime] = _utc_now() if self._connected else None
        self._last_rx_monotonic: float = 0.0
        self._port_opened_monotonic: float = 0.0
        self._no_json_warned: bool = False
        self._spray_off_at: Optional[float] = None
        self._on_update: Optional[Callable[[SystemStatusResponse], None]] = None

    def set_update_callback(self, cb: Optional[Callable[[SystemStatusResponse], None]]) -> None:
        self._on_update = cb

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        mode = (self.settings.serial_mode or "auto").lower()
        if mode in ("auto", "serial"):
            if not self._try_open_serial() and mode == "auto":
                with self._lock:
                    self._connected = True
                    self._source = "simulator"
                    self._last_updated = _utc_now()
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._worker_loop, name="esp32-serial-loop", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        self._close_serial()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)

    def get_telemetry(self) -> Esp32Telemetry:
        with self._lock:
            return Esp32Telemetry(**self._telemetry)

    def get_status(self) -> SystemStatusResponse:
        with self._lock:
            return SystemStatusResponse(
                connected=self._connected,
                source=self._source,  # type: ignore[arg-type]
                serial_port=self._serial_port,
                last_updated=self._last_updated,
                telemetry=Esp32Telemetry(**self._telemetry),
            )

    def _emit_update(self) -> None:
        cb = self._on_update
        if cb:
            try:
                cb(self.get_status())
            except Exception:
                pass

    def _list_candidate_ports(self) -> list[str]:
        candidates: list[str] = []
        configured = (self.settings.serial_port or "").strip()
        ports = list(serial.tools.list_ports.comports())
        available_names = {p.device for p in ports}

        # Nếu có cấu hình SERIAL_PORT trong .env thì ưu tiên thử trước (nếu còn tồn tại),
        # nhưng KHÔNG khóa chết — vẫn tiếp tục quét tất cả cổng USB Serial khác nếu lỗi!
        if configured and configured in available_names:
            candidates.append(configured)

        # Loại bỏ các cổng Bluetooth ảo (BTHENUM / BLUETOOTH)
        usb_ports = []
        for p in ports:
            meta = f"{p.description} {p.manufacturer or ''} {p.hwid or ''}".upper()
            if "BTHENUM" in meta or "BLUETOOTH" in meta:
                continue
            usb_ports.append((p, meta))

        priority_keywords = (
            "303A:",
            "ESP32",
            "CH343",
            "CH340",
            "CP210",
            "JTAG",
            "USB SERIAL",
            "USB-SERIAL",
            "UART",
            "SLAB",
        )
        for kw in priority_keywords:
            for p, meta in usb_ports:
                if kw in meta and p.device not in candidates:
                    candidates.append(p.device)
        for p, _meta in usb_ports:
            if p.device not in candidates:
                candidates.append(p.device)
        return candidates

    def _detect_com_port(self) -> Optional[str]:
        cands = self._list_candidate_ports()
        return cands[0] if cands else None

    def _close_serial(self) -> None:
        ser = self._ser
        self._ser = None
        if ser is not None:
            try:
                ser.close()
            except Exception:
                pass

    def _try_open_serial(self) -> bool:
        candidates = self._list_candidate_ports()
        if not candidates:
            return False
        for port in candidates:
            try:
                ser = serial.Serial()
                ser.port = port
                ser.baudrate = self.settings.serial_baudrate
                ser.timeout = 0.4
                ser.write_timeout = 0.5
                ser.dtr = False
                ser.rts = False
                ser.open()
                with self._lock:
                    self._ser = ser
                    self._serial_port = port
                    self._connected = True
                    self._source = "serial"
                    self._last_updated = _utc_now()
                    self._port_opened_monotonic = time.monotonic()
                    self._last_rx_monotonic = 0.0
                    self._no_json_warned = False
                print(f"[SERIAL] Da ket noi ESP32-S3 tai cong {port} ({self.settings.serial_baudrate} baud)")
                return True
            except Exception as err:
                print(f"[SERIAL] Khong mo duoc cong {port}: {err}")
        return False

    def _ingest_json_line(self, raw_line: str) -> None:
        line = raw_line.strip()
        if not line:
            return
        if not (line.startswith("{") and line.endswith("}")):
            print(f"[ESP32] {line[:180]}")
            return
        try:
            payload = json.loads(line)
        except json.JSONDecodeError:
            print(f"[ESP32] JSON loi: {line[:180]}")
            return
        if not isinstance(payload, dict):
            return

        with self._lock:
            self._last_rx_monotonic = time.monotonic()
            self._no_json_warned = False
            merged = dict(self._telemetry)
            for k in (
                "temp",
                "hum",
                "lux",
                "soil_adc",
                "soil_pct",
                "soil_pin",
                "pump",
                "pump_pwm",
                "spray",
                "fan",
                "fan_pwm",
                "shade",
                "cha_dir",
                "cha_pwm",
                "shade_angle",
                "shade_pct",
                "mode",
                "all_off",
                "oled",
                "aht",
                "bh",
                "aht_st",
                "i2c_devs",
                "sda_pin",
                "scl_pin",
            ):
                if k in payload and payload[k] is not None:
                    merged[k] = payload[k]

            shade = str(merged.get("shade", "OPEN")).upper()
            if shade not in ("OPEN", "CLOSE", "STOP"):
                shade = "OPEN"
            merged["shade"] = shade
            angle = _clamp_angle(merged.get("shade_angle"), shade)
            merged["shade_angle"] = angle
            merged["shade_pct"] = max(
                0, min(100, round(((SHADE_OPEN_ANGLE - angle) / float(SHADE_OPEN_ANGLE)) * 100))
            )

            self._telemetry = Esp32Telemetry(**merged).model_dump()
            self._connected = True
            self._source = "serial"
            self._last_updated = _utc_now()

        self._emit_update()

    def _step_simulator(self, tick: int) -> None:
        with self._lock:
            t = dict(self._telemetry)
            now = time.monotonic()

            if self._spray_off_at is not None and now >= self._spray_off_at:
                t["spray"] = 0
                self._spray_off_at = None

            wave = math.sin(tick * 0.25)
            temp = round(max(22.0, min(36.0, float(t["temp"]) + 0.08 * wave)), 1)
            if t.get("fan"):
                temp = round(max(22.0, temp - 0.12), 1)
            hum = round(max(45.0, min(90.0, float(t["hum"]) - 0.15 * wave)), 1)

            soil_pct = int(t["soil_pct"])
            if t.get("pump") and not t.get("all_off"):
                soil_pct = min(92, soil_pct + 2)
            elif tick % 6 == 0:
                soil_pct = max(35, soil_pct - 1)
            soil_adc = int(round(3400 - (soil_pct / 100.0) * (3400 - 1300)))
            lux = int(max(500, min(45000, 15000 + int(3200 * math.sin(tick * 0.12)))))

            if t.get("mode") == "AUTO" and not t.get("all_off"):
                if soil_pct < 55:
                    t["pump"] = 1
                    t["pump_pwm"] = 235
                elif soil_pct >= 70:
                    t["pump"] = 0
                    t["pump_pwm"] = 0
                if temp >= 31.0 or lux >= 35000:
                    t["shade"] = "CLOSE"
                    t["shade_angle"] = 0
                    t["shade_pct"] = 100
                elif temp < 29.0 and lux < 30000:
                    t["shade"] = "OPEN"
                    t["shade_angle"] = SHADE_OPEN_ANGLE
                    t["shade_pct"] = 0

            t["temp"] = temp
            t["hum"] = hum
            t["lux"] = lux
            t["soil_pct"] = soil_pct
            t["soil_adc"] = soil_adc

            self._telemetry = Esp32Telemetry(**t).model_dump()
            self._connected = True
            self._source = "simulator"
            self._serial_port = None
            self._last_updated = _utc_now()

        self._emit_update()

    def _worker_loop(self) -> None:
        tick = 0
        last_sim_at = 0.0
        last_port_probe = 0.0
        buf = ""

        while not self._stop_event.is_set():
            mode = (self.settings.serial_mode or "auto").lower()

            if mode == "simulator":
                if time.monotonic() - last_sim_at >= 1.0:
                    last_sim_at = time.monotonic()
                    tick += 1
                    self._step_simulator(tick)
                time.sleep(0.1)
                continue

            if self._ser is None:
                now = time.monotonic()
                if now - last_port_probe >= 2.0:
                    last_port_probe = now
                    opened = self._try_open_serial()
                    if not opened:
                        if mode == "auto":
                            if now - last_sim_at >= 1.0:
                                last_sim_at = now
                                tick += 1
                                self._step_simulator(tick)
                        else:
                            with self._lock:
                                self._connected = False
                                self._source = "disconnected"
                                self._serial_port = None
                elif mode == "auto" and time.monotonic() - last_sim_at >= 1.0:
                    last_sim_at = time.monotonic()
                    tick += 1
                    self._step_simulator(tick)
                time.sleep(0.1)
                continue

            try:
                waiting = self._ser.in_waiting
                raw = self._ser.read(waiting or 1)
                if raw:
                    buf += raw.decode("utf-8", errors="ignore")
                    while "\n" in buf:
                        line, buf = buf.split("\n", 1)
                        self._ingest_json_line(line)
                else:
                    now_m = time.monotonic()
                    if (
                        not self._no_json_warned
                        and self._last_rx_monotonic == 0.0
                        and self._port_opened_monotonic > 0.0
                        and (now_m - self._port_opened_monotonic) >= 5.0
                    ):
                        self._no_json_warned = True
                        print(
                            f"[SERIAL] CANH BAO: Da mo cong {self._serial_port} hon 5s nhung CHUA nhan duoc JSON tu ESP32-S3! "
                            "Thong so hien tai la gia tri mac dinh. Kiem tra: "
                            "(1) cam dung cong USB-UART/CH343 hay bat 'USB CDC On Boot: Enabled' trong Arduino IDE neu dung cong USB goc 303A:1001, "
                            "(2) dong Arduino Serial Monitor/Web Serial, (3) kiem tra ESP32 da nap esp32_garden_mh2.ino (115200 baud)."
                        )
                    time.sleep(0.05)
            except Exception:
                self._close_serial()
                with self._lock:
                    self._connected = mode == "auto"
                    self._source = "simulator" if mode == "auto" else "disconnected"
                    self._serial_port = None

    def send_command(self, cmd: str, *, local_patch: Optional[Dict[str, Any]] = None) -> tuple[bool, str]:
        cleaned = cmd.strip()
        if not cleaned:
            return False, "Empty command"

        sent_via_serial = False
        ser = self._ser
        if ser is not None and ser.is_open:
            try:
                ser.write((cleaned + "\n").encode("utf-8"))
                ser.flush()
                sent_via_serial = True
            except Exception:
                self._close_serial()

        with self._lock:
            t = dict(self._telemetry)
            if local_patch:
                t.update(local_patch)

            if cleaned == "ALL_OFF":
                t.update({"all_off": 1, "mode": "ALL_OFF", "pump": 0, "pump_pwm": 0, "spray": 0, "fan": 0, "fan_pwm": 0})
                self._spray_off_at = None
            elif cleaned == "RESET_OFF":
                t.update({"all_off": 0, "mode": "AUTO"})
            elif cleaned.startswith("MODE:"):
                t["mode"] = cleaned.split(":", 1)[1].strip().upper()
            elif cleaned.startswith("PUMP:"):
                parts = cleaned.split(":", 1)[1].split(",")
                on = int(parts[0].strip() or 0) == 1
                pwm_raw = parts[1].strip() if len(parts) > 1 else ""
                pwm = max(0, min(255, int(pwm_raw))) if (on and pwm_raw) else (200 if on else 0)
                t.update({"mode": "MANUAL", "pump": 1 if on else 0, "pump_pwm": pwm})
            elif cleaned.startswith("FAN:"):
                parts = cleaned.split(":", 1)[1].split(",")
                on = int(parts[0].strip() or 0) == 1
                pwm_raw = parts[1].strip() if len(parts) > 1 else ""
                pwm = max(0, min(255, int(pwm_raw))) if (on and pwm_raw) else (200 if on else 0)
                t.update({"mode": "MANUAL", "fan": 1 if on else 0, "fan_pwm": pwm})
            elif cleaned.startswith("SPRAY:"):
                parts = cleaned.split(":", 1)[1].split(",")
                on = int(parts[0].strip() or 0) == 1
                dur_raw = parts[1].strip() if len(parts) > 1 else ""
                dur = max(0, int(dur_raw)) if dur_raw else 0
                t["spray"] = 1 if on else 0
                self._spray_off_at = (time.monotonic() + dur) if (on and dur > 0) else None
            elif cleaned.startswith("SOIL_PIN:"):
                arg = cleaned.split(":", 1)[1].strip().upper()
                if arg in ("7", "18"):
                    t["soil_pin"] = int(arg)
            elif cleaned.startswith("SHADE:"):
                parts = cleaned.split(":", 1)[1].split(",")
                act = parts[0].strip().upper()
                pwm = int(parts[1]) if len(parts) > 1 else 180
                if act == "RAIN_CLOSE":
                    t.update({"shade": "CLOSE", "cha_dir": 1, "cha_pwm": pwm, "shade_angle": 0, "shade_pct": 100})
                elif act == "RAIN_OPEN":
                    hot_or_bright = float(t.get("temp", 0)) >= 31.0 or int(t.get("lux", 0)) >= 35000
                    if t.get("mode") != "AUTO" or not hot_or_bright:
                        t.update(
                            {
                                "shade": "OPEN",
                                "cha_dir": -1,
                                "cha_pwm": pwm,
                                "shade_angle": SHADE_OPEN_ANGLE,
                                "shade_pct": 0,
                            }
                        )
                elif act == "CLOSE":
                    t.update({"mode": "MANUAL", "shade": "CLOSE", "cha_dir": 1, "cha_pwm": pwm, "shade_angle": 0, "shade_pct": 100})
                elif act == "OPEN":
                    t.update(
                        {
                            "mode": "MANUAL",
                            "shade": "OPEN",
                            "cha_dir": -1,
                            "cha_pwm": pwm,
                            "shade_angle": SHADE_OPEN_ANGLE,
                            "shade_pct": 0,
                        }
                    )
                else:
                    t.update({"mode": "MANUAL", "shade": "STOP", "cha_dir": 0, "cha_pwm": 0})
            elif cleaned.startswith("ANGLE:"):
                deg = max(0, min(SHADE_OPEN_ANGLE, int(float(cleaned.split(":", 1)[1]))))
                shade = "CLOSE" if deg < SHADE_MID_ANGLE else "OPEN"
                t.update(
                    {
                        "mode": "MANUAL",
                        "shade": shade,
                        "shade_angle": deg,
                        "shade_pct": max(
                            0, min(100, round(((SHADE_OPEN_ANGLE - deg) / float(SHADE_OPEN_ANGLE)) * 100))
                        ),
                    }
                )

            self._telemetry = Esp32Telemetry(**t).model_dump()
            self._last_updated = _utc_now()

        self._emit_update()
        via = f"serial ({self._serial_port})" if sent_via_serial else self._source
        return True, f"Sent '{cleaned}' via {via}."
