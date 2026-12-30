from functools import lru_cache
from pathlib import Path
from typing import Optional

from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parent.parent


def _detect_project_root(backend_dir: Path) -> Path:
    for cand in (backend_dir.parent.parent, backend_dir.parent.parent.parent):
        if (cand / "AI brain").exists() or (cand / "MobileApp").exists():
            return cand
    return backend_dir.parent.parent


PROJECT_ROOT = _detect_project_root(BACKEND_DIR)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Smart Terrace Garden Backend (Nhom 8)"
    host: str = "0.0.0.0"
    port: int = 8000

    database_url: Optional[str] = None
    mysql_host: str = "127.0.0.1"
    mysql_port: int = 3306
    mysql_user: str = "root"
    mysql_password: str = ""
    mysql_database: str = "garden_db"

    serial_mode: str = "auto"
    serial_port: str = ""
    serial_baudrate: int = 115200

    sensor_save_interval_sec: float = 3.0
    shade_auto_stop_sec: float = 0.0

    camera_index: int = 0
    camera_backend: str = "dshow"
    camera_simulate_if_missing: bool = False

    mqtt_enabled: bool = True
    mqtt_broker: str = "broker.emqx.io"
    mqtt_port: int = 1883
    mqtt_ws_url: str = "wss://broker.emqx.io:8084/mqtt"
    mqtt_topic_prefix: str = "agrisense/nhom8/vuon01"

    gmail_enabled: bool = False
    gmail_sender: str = ""
    gmail_app_password: str = ""
    gmail_recipient: str = ""
    gmail_cooldown_minutes: int = 15


@lru_cache
def get_settings() -> Settings:
    return Settings()
