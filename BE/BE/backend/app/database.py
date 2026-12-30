from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import List, Optional, Tuple
from urllib.parse import quote_plus

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, create_engine, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, relationship, sessionmaker

from app.auth_utils import hash_password
from app.config import BACKEND_DIR, Settings


class Base(DeclarativeBase):
    pass


class User(Base):
    """Bảng 1: Tài khoản người dùng (Quản trị viên / Chủ vườn)."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    email: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    role: Mapped[str] = mapped_column(String(24), nullable=False, default="farmer")
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
    last_login_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    gardens: Mapped[List["Garden"]] = relationship(back_populates="owner")
    actuator_logs: Mapped[List["ActuatorLog"]] = relationship(back_populates="user")
    email_logs: Mapped[List["EmailLog"]] = relationship(back_populates="user")


class Garden(Base):
    """Bảng 2: Danh mục Vườn rau / Trạm ESP32-S3 (Quan hệ 1-N từ users)."""

    __tablename__ = "gardens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    owner_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    code: Mapped[str] = mapped_column(String(32), nullable=False, unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    crop_type: Mapped[str] = mapped_column(String(64), nullable=False, default="Xà lách")
    device_mcu: Mapped[str] = mapped_column(String(64), nullable=False, default="ESP32-S3")
    location: Mapped[str] = mapped_column(String(160), nullable=False, default="Sân thượng")
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)

    owner: Mapped[Optional["User"]] = relationship(back_populates="gardens")
    sensor_readings: Mapped[List["SensorReading"]] = relationship(back_populates="garden")
    ai_diagnoses: Mapped[List["AiDiagnosis"]] = relationship(back_populates="garden")
    actuator_logs: Mapped[List["ActuatorLog"]] = relationship(back_populates="garden")
    email_logs: Mapped[List["EmailLog"]] = relationship(back_populates="garden")


class SensorReading(Base):
    """Bảng 3: Dữ liệu chuỗi thời gian cảm biến ESP32-S3 (Thuộc về 1 Garden)."""

    __tablename__ = "sensor_readings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    garden_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("gardens.id", ondelete="CASCADE"), nullable=True, index=True, default=1
    )
    recorded_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, index=True, default=datetime.utcnow)
    temp: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    hum: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    lux: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    soil_adc: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    soil_pct: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    pump: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    pump_pwm: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    shade: Mapped[str] = mapped_column(String(16), nullable=False, default="OPEN")
    cha_dir: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    cha_pwm: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    mode: Mapped[str] = mapped_column(String(16), nullable=False, default="AUTO")
    all_off: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    oled_ok: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    aht_ok: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    bh_ok: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    source: Mapped[str] = mapped_column(String(16), nullable=False, default="simulator")

    garden: Mapped[Optional["Garden"]] = relationship(back_populates="sensor_readings")
    ai_diagnoses: Mapped[List["AiDiagnosis"]] = relationship(back_populates="sensor_reading")
    actuator_logs: Mapped[List["ActuatorLog"]] = relationship(back_populates="sensor_reading")


class AiDiagnosis(Base):
    """Bảng 4: Lịch sử chẩn đoán AI Brain YOLOv8 (Liên kết Garden & SensorReading tại thời điểm quét)."""

    __tablename__ = "ai_diagnoses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    garden_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("gardens.id", ondelete="CASCADE"), nullable=True, index=True, default=1
    )
    sensor_reading_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("sensor_readings.id", ondelete="SET NULL"), nullable=True, index=True
    )
    analyzed_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, index=True, default=datetime.utcnow)
    source: Mapped[str] = mapped_column(String(32), nullable=False, default="camera")
    inference_ms: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    vegetative_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    harvest_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    damaged_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    disease_label: Mapped[str] = mapped_column(String(32), nullable=False, default="unknown")
    disease_confidence: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    led_status: Mapped[str] = mapped_column(String(16), nullable=False, default="YELLOW")
    summary_vi: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    advice_vi: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    annotated_url: Mapped[str] = mapped_column(String(255), nullable=False, default="")

    garden: Mapped[Optional["Garden"]] = relationship(back_populates="ai_diagnoses")
    sensor_reading: Mapped[Optional["SensorReading"]] = relationship(back_populates="ai_diagnoses")
    actuator_logs: Mapped[List["ActuatorLog"]] = relationship(back_populates="ai_diagnosis")
    email_logs: Mapped[List["EmailLog"]] = relationship(back_populates="ai_diagnosis")


class ActuatorLog(Base):
    """Bảng 5: Nhật ký điều khiển thiết bị (Liên kết Garden, User, SensorReading và AiDiagnosis)."""

    __tablename__ = "actuator_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    garden_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("gardens.id", ondelete="CASCADE"), nullable=True, index=True, default=1
    )
    user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    sensor_reading_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("sensor_readings.id", ondelete="SET NULL"), nullable=True, index=True
    )
    ai_diagnosis_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("ai_diagnoses.id", ondelete="SET NULL"), nullable=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, index=True, default=datetime.utcnow)
    device: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    action: Mapped[str] = mapped_column(String(32), nullable=False)
    pwm: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    mode: Mapped[str] = mapped_column(String(16), nullable=False, default="MANUAL")
    triggered_by: Mapped[str] = mapped_column(String(16), nullable=False, default="USER")
    reason: Mapped[str] = mapped_column(String(255), nullable=False, default="")

    garden: Mapped[Optional["Garden"]] = relationship(back_populates="actuator_logs")
    user: Mapped[Optional["User"]] = relationship(back_populates="actuator_logs")
    sensor_reading: Mapped[Optional["SensorReading"]] = relationship(back_populates="actuator_logs")
    ai_diagnosis: Mapped[Optional["AiDiagnosis"]] = relationship(back_populates="actuator_logs")
    email_logs: Mapped[List["EmailLog"]] = relationship(back_populates="actuator_log")


class EmailLog(Base):
    """Bảng 6: Lịch sử gửi thông báo Gmail SMTP (Liên kết Garden, User, AiDiagnosis và ActuatorLog)."""

    __tablename__ = "email_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True, autoincrement=True)
    garden_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("gardens.id", ondelete="CASCADE"), nullable=True, index=True, default=1
    )
    user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    ai_diagnosis_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("ai_diagnoses.id", ondelete="SET NULL"), nullable=True, index=True
    )
    actuator_log_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("actuator_logs.id", ondelete="SET NULL"), nullable=True, index=True
    )
    sent_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, index=True, default=datetime.utcnow)
    recipient: Mapped[str] = mapped_column(String(160), nullable=False)
    event_type: Mapped[str] = mapped_column(String(32), nullable=False)
    subject: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="SENT")
    error_msg: Mapped[str] = mapped_column(String(255), nullable=False, default="")

    garden: Mapped[Optional["Garden"]] = relationship(back_populates="email_logs")
    user: Mapped[Optional["User"]] = relationship(back_populates="email_logs")
    ai_diagnosis: Mapped[Optional["AiDiagnosis"]] = relationship(back_populates="email_logs")
    actuator_log: Mapped[Optional["ActuatorLog"]] = relationship(back_populates="email_logs")


class DatabaseRuntime:
    def __init__(self, settings: Settings) -> None:
        self.engine: Engine
        self.session_factory: sessionmaker[Session]
        self.db_kind: str
        self.engine, self.db_kind = self._create_best_engine(settings)
        Base.metadata.create_all(bind=self.engine)
        self._ensure_fk_columns_migrated()
        self.session_factory = sessionmaker(bind=self.engine, autoflush=False, autocommit=False)
        self.default_garden_id: int = 1
        self.default_admin_id: int = 1
        self._seed_defaults()

    def _ensure_fk_columns_migrated(self) -> None:
        """Tự bổ sung các cột khóa ngoại nếu DB cũ (SQLite/MySQL) đã tồn tại trước đó để không mất dữ liệu."""
        migrations = [
            ("sensor_readings", "garden_id", "INTEGER DEFAULT 1"),
            ("actuator_logs", "garden_id", "INTEGER DEFAULT 1"),
            ("actuator_logs", "user_id", "INTEGER NULL"),
            ("actuator_logs", "sensor_reading_id", "INTEGER NULL"),
            ("actuator_logs", "ai_diagnosis_id", "INTEGER NULL"),
            ("email_logs", "garden_id", "INTEGER DEFAULT 1"),
            ("email_logs", "user_id", "INTEGER NULL"),
            ("email_logs", "ai_diagnosis_id", "INTEGER NULL"),
            ("email_logs", "actuator_log_id", "INTEGER NULL"),
        ]
        try:
            insp = inspect(self.engine)
            with self.engine.begin() as conn:
                for tbl, col, col_def in migrations:
                    if not insp.has_table(tbl):
                        continue
                    existing_cols = {c["name"] for c in insp.get_columns(tbl)}
                    if col not in existing_cols:
                        conn.execute(text(f"ALTER TABLE {tbl} ADD COLUMN {col} {col_def}"))
        except Exception as exc:
            print(f"[DB] Cảnh báo migration cột FK: {exc}")

    def _seed_defaults(self) -> None:
        with self.session_factory() as sess:
            admin = sess.query(User).filter(User.username == "admin").first()
            if admin is None:
                admin = User(
                    username="admin",
                    full_name="Quản trị viên Nhóm 8",
                    email="admin@agrisense.local",
                    role="admin",
                    password_hash=hash_password("123456"),
                    created_at=datetime.utcnow(),
                )
                sess.add(admin)
                sess.commit()
                sess.refresh(admin)
            self.default_admin_id = admin.id

            garden = sess.query(Garden).filter(Garden.code == "VUON-NHOM8-01").first()
            if garden is None:
                garden = Garden(
                    owner_id=admin.id,
                    code="VUON-NHOM8-01",
                    name="Vườn Xà Lách Sân Thượng — Nhóm 8",
                    crop_type="Xà lách",
                    device_mcu="ESP32-S3",
                    location="Sân thượng",
                    created_at=datetime.utcnow(),
                )
                sess.add(garden)
                sess.commit()
                sess.refresh(garden)
            self.default_garden_id = garden.id

    def _create_best_engine(self, settings: Settings) -> Tuple[Engine, str]:
        sqlite_path = Path(BACKEND_DIR) / "garden.db"

        if settings.database_url:
            try:
                eng = create_engine(settings.database_url, pool_pre_ping=True)
                with eng.connect() as conn:
                    conn.execute(text("SELECT 1"))
                kind = "mysql" if "mysql" in settings.database_url.lower() else "sqlite"
                return eng, kind
            except Exception:
                pass

        if settings.mysql_host:
            pwd = quote_plus(settings.mysql_password or "")
            mysql_url = (
                f"mysql+pymysql://{settings.mysql_user}:{pwd}@"
                f"{settings.mysql_host}:{settings.mysql_port}/{settings.mysql_database}?charset=utf8mb4"
            )
            try:
                eng = create_engine(
                    mysql_url,
                    pool_pre_ping=True,
                    connect_args={"connect_timeout": 2},
                )
                with eng.connect() as conn:
                    conn.execute(text("SELECT 1"))
                return eng, "mysql"
            except Exception:
                pass

        sqlite_url = f"sqlite:///{sqlite_path.as_posix()}"
        eng = create_engine(sqlite_url, connect_args={"check_same_thread": False})
        return eng, "sqlite"
