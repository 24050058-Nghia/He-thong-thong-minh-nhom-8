from __future__ import annotations

from datetime import datetime
from typing import List, Literal, Optional

from pydantic import BaseModel, Field


class Esp32Telemetry(BaseModel):
    temp: float = 27.4
    hum: float = 68.5
    lux: int = 16500
    soil_adc: int = 1950
    soil_pct: int = 69
    soil_pin: int = 18
    pump: int = 0
    pump_pwm: int = 0
    spray: int = 0
    fan: int = 0
    fan_pwm: int = 0
    shade: Literal["OPEN", "CLOSE", "STOP"] = "OPEN"
    cha_dir: int = 0
    cha_pwm: int = 0
    shade_angle: int = 65
    shade_pct: int = 0
    mode: Literal["AUTO", "MANUAL", "AI", "ALL_OFF"] = "AUTO"
    all_off: int = 0
    oled: int = 1
    aht: int = 1
    bh: int = 1
    aht_st: int = 0
    i2c_devs: str = ""
    sda_pin: int = 8
    scl_pin: int = 9


class SystemStatusResponse(BaseModel):
    connected: bool
    source: Literal["serial", "simulator", "disconnected"]
    serial_port: Optional[str] = None
    last_updated: Optional[datetime] = None
    telemetry: Esp32Telemetry


class CommandResponse(BaseModel):
    ok: bool = True
    command: str
    message: str
    telemetry: Esp32Telemetry


class SensorReadingOut(BaseModel):
    id: int
    recorded_at: datetime
    temp: float
    hum: float
    lux: int
    soil_adc: int
    soil_pct: int
    pump: bool
    pump_pwm: int
    fan: bool = False
    fan_pwm: int = 0
    shade: str
    cha_dir: int
    cha_pwm: int
    mode: str
    all_off: bool
    oled_ok: bool
    aht_ok: bool
    bh_ok: bool
    source: str


class ActuatorLogOut(BaseModel):
    id: int
    created_at: datetime
    sensor_reading_id: Optional[int] = None
    device: str
    action: str
    pwm: int
    mode: str
    triggered_by: str
    reason: str


class ModeRequest(BaseModel):
    mode: Literal["AUTO", "AI", "MANUAL"]
    reason: Optional[str] = Field(default=None, max_length=255)


class PumpRequest(BaseModel):
    on: bool
    pwm: int = Field(default=200, ge=0, le=255)
    reason: Optional[str] = Field(default=None, max_length=255)


class FanRequest(BaseModel):
    on: bool
    pwm: int = Field(default=200, ge=0, le=255)
    reason: Optional[str] = Field(default=None, max_length=255)


class ShadeRequest(BaseModel):
    action: Literal["OPEN", "CLOSE", "STOP"]
    pwm: int = Field(default=180, ge=0, le=255)
    angle: Optional[int] = Field(default=None, ge=0, le=90)
    auto_stop_sec: Optional[float] = Field(default=None, ge=0, le=30)
    reason: Optional[str] = Field(default=None, max_length=255)


class SprayRequest(BaseModel):
    on: bool
    duration_sec: int = Field(default=0, ge=0, le=300)
    reason: Optional[str] = Field(default=None, max_length=255)


class CameraSelectRequest(BaseModel):
    index: int = Field(default=0, ge=0, le=10)


class AiConfigRequest(BaseModel):
    auto_scan: Optional[bool] = None
    overlay: Optional[bool] = None
    auto_spray: Optional[bool] = None
    interval_sec: Optional[float] = Field(default=None, ge=1.5, le=30.0)
    conf: Optional[float] = Field(default=None, ge=0.1, le=0.9)


class AiAnalyzeBase64Request(BaseModel):
    image_base64: str
    conf: Optional[float] = Field(default=None, ge=0.1, le=0.9)
    save_annotated: bool = True


class AuthRegisterRequest(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=6, max_length=128)
    full_name: str = Field(default="", max_length=120)
    email: str = Field(default="", max_length=120)


class AuthLoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class UserPublicOut(BaseModel):
    id: int
    username: str
    full_name: str
    email: str
    role: str
    created_at: datetime
    last_login_at: Optional[datetime] = None


class AuthResponse(BaseModel):
    ok: bool = True
    token: str
    user: UserPublicOut
    database: str
    message: str = "OK"


class GmailConfigRequest(BaseModel):
    enabled: Optional[bool] = None
    sender_email: Optional[str] = Field(default=None, max_length=160)
    app_password: Optional[str] = Field(default=None, max_length=128)
    recipient_email: Optional[str] = Field(default=None, max_length=500)
    recipient_emails: Optional[List[str]] = None
    notify_ai_disease: Optional[bool] = None
    notify_sensor_warn: Optional[bool] = None
    notify_actions: Optional[bool] = None
    cooldown_minutes: Optional[int] = Field(default=None, ge=1, le=180)


class GmailRecipientRequest(BaseModel):
    email: str = Field(min_length=3, max_length=160)


class GmailSendRequest(BaseModel):
    recipient_email: Optional[str] = Field(default=None, max_length=500)


class RainConfigRequest(BaseModel):
    enabled: Optional[bool] = None
    auto_shade: Optional[bool] = None
    min_soil_to_close: Optional[int] = Field(default=None, ge=0, le=95)
    overlay: Optional[bool] = None
    sensitivity: Optional[Literal["high", "normal", "strict"]] = None
    rain_threshold: Optional[float] = Field(default=None, ge=0.25, le=0.90)
    clear_threshold: Optional[float] = Field(default=None, ge=0.10, le=0.85)
    confirm_frames: Optional[int] = Field(default=None, ge=1, le=12)
    clear_frames: Optional[int] = Field(default=None, ge=1, le=15)
    interval_sec: Optional[float] = Field(default=None, ge=0.25, le=5.0)


class RainAnalyzeBase64Request(BaseModel):
    image_base64: str
    apply_state: bool = False
    save_annotated: bool = True
    source: str = Field(default="upload", max_length=32)
