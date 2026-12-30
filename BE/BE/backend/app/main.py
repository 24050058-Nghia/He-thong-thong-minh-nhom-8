from __future__ import annotations

import asyncio
import json
import time
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from fastapi import FastAPI, Header, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import desc

from app.ai_brain import AiBrainManager
from app.auth_utils import create_access_token, hash_password, verify_access_token, verify_password
from app.camera_manager import CameraManager
from app.config import BACKEND_DIR, get_settings
from app.database import ActuatorLog, AiDiagnosis, DatabaseRuntime, EmailLog, Garden, SensorReading, User
from app.gmail_notifier import GmailNotifier
from app.mqtt_bridge import MqttBridge, compress_jpeg_for_mqtt
from app.rain_detector import RainDetector
from app.schemas import (
    ActuatorLogOut,
    AiAnalyzeBase64Request,
    AiConfigRequest,
    AuthLoginRequest,
    AuthRegisterRequest,
    AuthResponse,
    CameraSelectRequest,
    CommandResponse,
    FanRequest,
    GmailConfigRequest,
    GmailRecipientRequest,
    GmailSendRequest,
    ModeRequest,
    PumpRequest,
    RainAnalyzeBase64Request,
    RainConfigRequest,
    SensorReadingOut,
    ShadeRequest,
    SprayRequest,
    SystemStatusResponse,
    UserPublicOut,
)
from app.serial_manager import SerialManager


settings = get_settings()
db_runtime = DatabaseRuntime(settings)
serial_manager = SerialManager(settings)
camera_manager = CameraManager(settings)

_subscribers: Set[asyncio.Queue[str]] = set()
_main_loop: Optional[asyncio.AbstractEventLoop] = None


def _utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _broadcast_status(status: SystemStatusResponse) -> None:
    if mqtt_bridge is not None:
        mqtt_bridge.publish_status(force=False)
    if _main_loop is None or not _subscribers:
        return
    packet = json.dumps(
        {"type": "telemetry", "data": json.loads(status.model_dump_json())},
        ensure_ascii=False,
    )

    def _enqueue() -> None:
        for q in list(_subscribers):
            try:
                if q.full():
                    q.get_nowait()
                q.put_nowait(packet)
            except Exception:
                pass

    try:
        _main_loop.call_soon_threadsafe(_enqueue)
    except Exception:
        pass


_last_sensor_reading_id: Optional[int] = None
_last_ai_diagnosis_id: Optional[int] = None
_last_actuator_log_id: Optional[int] = None


def _get_latest_sensor_reading_id() -> Optional[int]:
    global _last_sensor_reading_id
    if _last_sensor_reading_id is not None:
        return _last_sensor_reading_id
    try:
        with db_runtime.session_factory() as sess:
            row = sess.query(SensorReading.id).order_by(desc(SensorReading.id)).first()
            if row:
                _last_sensor_reading_id = int(row[0])
    except Exception:
        pass
    return _last_sensor_reading_id


def _save_sensor_snapshot(status: SystemStatusResponse) -> None:
    global _last_sensor_reading_id
    t = status.telemetry
    row = SensorReading(
        garden_id=db_runtime.default_garden_id,
        recorded_at=_utc_now(),
        temp=float(t.temp),
        hum=float(t.hum),
        lux=int(t.lux),
        soil_adc=int(t.soil_adc),
        soil_pct=int(t.soil_pct),
        pump=bool(t.pump),
        pump_pwm=int(t.pump_pwm),
        shade=str(t.shade),
        cha_dir=int(t.cha_dir),
        cha_pwm=int(t.cha_pwm),
        mode=str(t.mode),
        all_off=bool(t.all_off),
        oled_ok=bool(t.oled),
        aht_ok=bool(t.aht),
        bh_ok=bool(t.bh),
        source=str(status.source),
    )
    with db_runtime.session_factory() as sess:
        sess.add(row)
        sess.commit()
        sess.refresh(row)
        _last_sensor_reading_id = row.id


def _save_ai_diagnosis_record(ai_result: Dict[str, Any]) -> Optional[int]:
    global _last_ai_diagnosis_id
    try:
        counts = ai_result.get("counts") or {}
        dis = ai_result.get("disease") or {}
        row = AiDiagnosis(
            garden_id=db_runtime.default_garden_id,
            sensor_reading_id=_get_latest_sensor_reading_id(),
            analyzed_at=_utc_now(),
            source=str(ai_result.get("source") or "camera")[:32],
            inference_ms=float(ai_result.get("inference_ms") or 0.0),
            vegetative_count=int(counts.get("Vegetative", 0)),
            harvest_count=int(counts.get("Harvest", 0)),
            damaged_count=int(counts.get("Damaged", 0)),
            disease_label=str(dis.get("label") or "unknown")[:32],
            disease_confidence=float(dis.get("confidence") or 0.0),
            led_status=str(ai_result.get("led_status") or "YELLOW")[:16],
            summary_vi=str(ai_result.get("summary_vi") or "")[:255],
            advice_vi=str(ai_result.get("advice_vi") or "")[:255],
            annotated_url=str(ai_result.get("annotated_url") or "")[:255],
        )
        with db_runtime.session_factory() as sess:
            sess.add(row)
            sess.commit()
            sess.refresh(row)
            _last_ai_diagnosis_id = row.id
            return row.id
    except Exception:
        return None


def _get_recent_logs_dicts(limit: int = 10) -> List[Dict[str, Any]]:
    with db_runtime.session_factory() as sess:
        rows = sess.query(ActuatorLog).order_by(desc(ActuatorLog.id)).limit(limit).all()
    return [
        {
            "id": r.id,
            "created_at": r.created_at.isoformat() if r.created_at else "",
            "device": r.device,
            "action": r.action,
            "pwm": r.pwm,
            "mode": r.mode,
            "triggered_by": r.triggered_by,
            "reason": r.reason,
        }
        for r in rows
    ]


def _log_email_record(recipient: str, event_type: str, subject: str, status: str, error_msg: str) -> None:
    try:
        with db_runtime.session_factory() as sess:
            sess.add(
                EmailLog(
                    garden_id=db_runtime.default_garden_id,
                    user_id=db_runtime.default_admin_id,
                    ai_diagnosis_id=_last_ai_diagnosis_id if event_type == "AI_ALERT" else None,
                    actuator_log_id=_last_actuator_log_id if event_type == "SYSTEM_ACTION" else None,
                    sent_at=_utc_now(),
                    recipient=(recipient or "")[:160],
                    event_type=(event_type or "REPORT")[:32],
                    subject=(subject or "")[:255],
                    status=(status or "SENT")[:16],
                    error_msg=(error_msg or "")[:255],
                )
            )
            sess.commit()
    except Exception:
        pass


gmail_notifier = GmailNotifier(settings=settings, on_log_email=_log_email_record)


def _log_action(
    device: str,
    action: str,
    pwm: int,
    mode: str,
    triggered_by: str,
    reason: str,
    user_id: Optional[int] = None,
    ai_diagnosis_id: Optional[int] = None,
) -> None:
    global _last_actuator_log_id
    row = ActuatorLog(
        garden_id=db_runtime.default_garden_id,
        user_id=user_id if user_id is not None else (db_runtime.default_admin_id if triggered_by == "USER" else None),
        sensor_reading_id=_get_latest_sensor_reading_id(),
        ai_diagnosis_id=ai_diagnosis_id if ai_diagnosis_id is not None else (_last_ai_diagnosis_id if triggered_by == "AI" else None),
        created_at=_utc_now(),
        device=device,
        action=action,
        pwm=pwm,
        mode=mode,
        triggered_by=triggered_by,
        reason=(reason or "")[:255],
    )
    with db_runtime.session_factory() as sess:
        sess.add(row)
        sess.commit()
        sess.refresh(row)
        _last_actuator_log_id = row.id
    try:
        tele = json.loads(serial_manager.get_telemetry().model_dump_json())
        ai_latest = ai_brain.get_status().get("latest") if "ai_brain" in globals() else None
        gmail_notifier.maybe_notify_action(device, action, reason, tele, ai_latest, _get_recent_logs_dicts(8))
    except Exception:
        pass


async def _periodic_persist_task() -> None:
    interval = max(1.0, float(settings.sensor_save_interval_sec or 3.0))
    while True:
        await asyncio.sleep(interval)
        try:
            st = serial_manager.get_status()
            if st.connected:
                _save_sensor_snapshot(st)
                _check_rain_soil_followup()
                tele = json.loads(st.telemetry.model_dump_json())
                ai_latest = ai_brain.get_status().get("latest")
                gmail_notifier.maybe_notify_sensor_warn(tele, ai_latest, _get_recent_logs_dicts(8))
        except Exception:
            pass


def _build_mqtt_status_payload() -> Dict[str, Any]:
    st = serial_manager.get_status()
    ai_st = ai_brain.get_status()
    latest_ai = ai_st.get("latest")
    compact_ai = None
    if latest_ai:
        compact_ai = {
            "analyzed_at": latest_ai.get("analyzed_at"),
            "inference_ms": latest_ai.get("inference_ms"),
            "counts": latest_ai.get("counts"),
            "total_objects": latest_ai.get("total_objects"),
            "disease": latest_ai.get("disease"),
            "led_status": latest_ai.get("led_status"),
            "summary_vi": latest_ai.get("summary_vi"),
            "advice_vi": latest_ai.get("advice_vi"),
        }
    return {
        "health": {
            "status": "ok",
            "version": "0.1.0-sprint1",
            "database": db_runtime.db_kind,
            "serial_source": st.source,
            "mqtt_connected": mqtt_bridge.connected if mqtt_bridge else False,
        },
        "system": {
            "connected": st.connected,
            "source": st.source,
            "serial_port": st.serial_port,
            "last_updated": st.last_updated.isoformat() if st.last_updated else None,
        },
        "telemetry": json.loads(st.telemetry.model_dump_json()),
        "camera": camera_manager.get_status(),
        "ai": {
            "ready": ai_st.get("ready", False),
            "loading": ai_st.get("loading", False),
            "auto_scan": ai_st.get("config", {}).get("auto_scan", False),
            "overlay": ai_st.get("config", {}).get("overlay", True),
            "auto_spray": ai_st.get("config", {}).get("auto_spray", False),
            "total_scans": ai_st.get("total_scans", 0),
            "latest": compact_ai,
        },
        "rain": (lambda r_st: {
            "enabled": r_st.get("enabled", False),
            "is_raining": r_st.get("is_raining", False),
            "closed_by_rain": r_st.get("closed_by_rain", False),
            "skipped_dry_soil": r_st.get("skipped_dry_soil", False),
            "shade_action_note": r_st.get("shade_action_note", ""),
            "engine": r_st.get("engine", "opencv_cv"),
            "rain_streak_cnt": r_st.get("rain_streak_cnt", 0),
            "confirm_frames": r_st.get("config", {}).get("confirm_frames", 3),
            "auto_shade": r_st.get("config", {}).get("auto_shade", True),
            "min_soil_to_close": r_st.get("config", {}).get("min_soil_to_close", 50),
            "sensitivity": r_st.get("config", {}).get("sensitivity", "normal"),
            "avg_score": r_st.get("avg_score", 0.0),
            "total_scans": r_st.get("total_scans", 0),
            "latest": {
                "rain_pct": r_st["latest"].get("rain_pct", 0.0),
                "summary_vi": r_st["latest"].get("summary_vi", ""),
                "inference_ms": r_st["latest"].get("inference_ms", 0.0),
            } if r_st.get("latest") else None,
        })(rain_detector.get_status()),
        "gmail": gmail_notifier.get_public_config(),
        "ts": time.time(),
    }


def _build_mqtt_history_payload() -> Dict[str, Any]:
    with db_runtime.session_factory() as sess:
        sensor_rows = (
            sess.query(SensorReading)
            .order_by(desc(SensorReading.id))
            .limit(25)
            .all()
        )
        sensor_rows.reverse()
        log_rows = (
            sess.query(ActuatorLog)
            .order_by(desc(ActuatorLog.id))
            .limit(30)
            .all()
        )
    return {
        "history": [
            {
                "recorded_at": r.recorded_at.isoformat() if r.recorded_at else None,
                "temp": r.temp,
                "hum": r.hum,
                "lux": r.lux,
                "soil_pct": r.soil_pct,
            }
            for r in sensor_rows
        ],
        "logs": [
            {
                "id": l.id,
                "created_at": l.created_at.isoformat() if l.created_at else None,
                "device": l.device,
                "action": l.action,
                "pwm": l.pwm,
                "mode": l.mode,
                "triggered_by": l.triggered_by,
                "reason": l.reason,
            }
            for l in log_rows
        ],
        "ts": time.time(),
    }


def _build_mqtt_camera_frame() -> Optional[Dict[str, Any]]:
    jpeg = camera_manager.read_jpeg()
    if not jpeg:
        return None
    data_uri = compress_jpeg_for_mqtt(jpeg)
    if not data_uri:
        return None
    st = camera_manager.get_status()
    return {
        "image": data_uri,
        "camera_index": st.get("camera_index", 0),
        "source": st.get("source", "webcam"),
        "ts": time.time(),
    }


def _user_to_public(u: User) -> Dict[str, Any]:
    return {
        "id": u.id,
        "username": u.username,
        "full_name": u.full_name,
        "email": u.email,
        "role": u.role,
        "created_at": u.created_at.isoformat() if u.created_at else _utc_now().isoformat(),
        "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
    }


def _register_user_in_db(username: str, password: str, full_name: str = "", email: str = "") -> Dict[str, Any]:
    uname = (username or "").strip().lower()
    if len(uname) < 3 or " " in uname:
        raise ValueError("Tên đăng nhập phải từ 3 ký tự trở lên và không chứa khoảng trắng.")
    if len(password or "") < 6:
        raise ValueError("Mật khẩu phải từ 6 ký tự trở lên.")

    with db_runtime.session_factory() as sess:
        if sess.query(User).filter(User.username == uname).first() is not None:
            raise ValueError(f"Tên đăng nhập '{uname}' đã tồn tại trong hệ thống.")
        now = _utc_now()
        user = User(
            username=uname,
            full_name=(full_name or uname).strip(),
            email=(email or "").strip(),
            role="farmer",
            password_hash=hash_password(password),
            created_at=now,
            last_login_at=now,
        )
        sess.add(user)
        sess.commit()
        sess.refresh(user)
        token = create_access_token(user.id, user.username, user.role)
        return {
            "ok": True,
            "token": token,
            "user": _user_to_public(user),
            "database": db_runtime.db_kind,
            "message": f"Đăng ký thành công! Tài khoản '{uname}' đã lưu vào {db_runtime.db_kind.upper()}.",
        }


def _login_user_in_db(username: str, password: str) -> Dict[str, Any]:
    uname = (username or "").strip().lower()
    with db_runtime.session_factory() as sess:
        user = sess.query(User).filter(User.username == uname).first()
        if user is None or not verify_password(password or "", user.password_hash):
            raise ValueError("Sai tên đăng nhập hoặc mật khẩu.")
        user.last_login_at = _utc_now()
        sess.commit()
        sess.refresh(user)
        token = create_access_token(user.id, user.username, user.role)
        return {
            "ok": True,
            "token": token,
            "user": _user_to_public(user),
            "database": db_runtime.db_kind,
            "message": f"Xin chào {user.full_name or user.username}!",
        }


def _handle_mqtt_command(payload: Dict[str, Any]) -> Dict[str, Any]:
    cmd = str(payload.get("cmd", "")).strip()
    upper = cmd.upper()

    if upper == "AUTH_REGISTER":
        req_id = str(payload.get("req_id", ""))
        try:
            res = _register_user_in_db(
                username=str(payload.get("username", "")),
                password=str(payload.get("password", "")),
                full_name=str(payload.get("full_name", "")),
                email=str(payload.get("email", "")),
            )
            res["req_id"] = req_id
            res["cmd"] = "AUTH_REGISTER"
            return res
        except ValueError as exc:
            return {"ok": False, "req_id": req_id, "cmd": "AUTH_REGISTER", "message": str(exc)}

    if upper == "AUTH_LOGIN":
        req_id = str(payload.get("req_id", ""))
        try:
            res = _login_user_in_db(
                username=str(payload.get("username", "")),
                password=str(payload.get("password", "")),
            )
            res["req_id"] = req_id
            res["cmd"] = "AUTH_LOGIN"
            return res
        except ValueError as exc:
            return {"ok": False, "req_id": req_id, "cmd": "AUTH_LOGIN", "message": str(exc)}

    if upper == "CAMERA_SELECT":
        idx = int(payload.get("index", 0))
        cam_st = camera_manager.select_camera(idx)
        return {
            "ok": bool(cam_st.get("available")),
            "cmd": cmd,
            "camera": cam_st,
            "message": (
                f"Đã chuyển sang Camera #{cam_st.get('camera_index', idx)}"
                if cam_st.get("available")
                else f"Không mở được Camera #{idx}"
            ),
            "ts": time.time(),
        }

    if upper == "CAMERA_CAPTURE":
        res = camera_manager.capture_to_disk()
        if not res:
            return {"ok": False, "cmd": cmd, "message": "Camera chưa sẵn sàng trên Backend", "ts": time.time()}
        return {
            "ok": True,
            "cmd": cmd,
            "filename": res.get("filename"),
            "message": f"Đã lưu ảnh: {res.get('filename', 'OK')}",
            "ts": time.time(),
        }

    if upper == "AI_ANALYZE":
        frame = camera_manager.get_latest_bgr(max_age_sec=0.5)
        if frame is None:
            return {"ok": False, "cmd": cmd, "message": "Chưa có khung hình từ Camera Backend", "ts": time.time()}
        res = ai_brain.analyze_bgr(frame, save_annotated=False, source_label="mobile_mqtt")
        _save_ai_diagnosis_record(res)
        return {
            "ok": True,
            "cmd": cmd,
            "message": f"AI xong ({res['inference_ms']}ms): {res['led_status']}",
            "ts": time.time(),
        }

    if upper == "AI_CONFIG":
        ai_brain.update_config(
            auto_scan=payload.get("auto_scan"),
            overlay=payload.get("overlay"),
            auto_spray=payload.get("auto_spray"),
        )
        return {"ok": True, "cmd": cmd, "message": "Đã cập nhật cấu hình AI Brain", "ts": time.time()}

    if upper == "RAIN_ANALYZE":
        frame = camera_manager.get_latest_bgr(max_age_sec=0.6)
        if frame is None:
            return {"ok": False, "cmd": cmd, "message": "Chưa có khung hình từ Camera Backend", "ts": time.time()}
        res = rain_detector.analyze_bgr(
            frame,
            source_label="mobile_mqtt",
            apply_state=False,
            save_annotated=False,
        )
        return {
            "ok": True,
            "cmd": cmd,
            "rain_result": {
                "rain_pct": res.get("rain_pct", 0.0),
                "summary_vi": res.get("summary_vi", ""),
                "inference_ms": res.get("inference_ms", 0.0),
            },
            "message": f"Mưa ({res['inference_ms']}ms): {res['summary_vi']}",
            "ts": time.time(),
        }

    if upper == "RAIN_CONFIG":
        rain_detector.update_config(
            enabled=payload.get("enabled"),
            auto_shade=payload.get("auto_shade"),
            min_soil_to_close=payload.get("min_soil_to_close"),
            overlay=payload.get("overlay"),
            sensitivity=payload.get("sensitivity"),
        )
        return {"ok": True, "cmd": cmd, "message": "Đã cập nhật cấu hình nhận diện mưa", "ts": time.time()}

    if upper == "RAIN_SIMULATE":
        is_rain = bool(payload.get("is_raining", True))
        rain_detector.simulate_state(is_rain)
        note = rain_detector.get_status().get("shade_action_note") or (
            "Đã giả lập MƯA." if is_rain else "Đã giả lập TẠNH MƯA."
        )
        return {"ok": True, "cmd": cmd, "message": note, "ts": time.time()}

    if upper == "GMAIL_ADD_RECIPIENT":
        try:
            email = str(payload.get("email", "")).strip()
            cfg = gmail_notifier.add_recipient(email)
            return {
                "ok": True,
                "cmd": cmd,
                "gmail": cfg,
                "message": f"Đã thêm Gmail nhận thông báo: {email.lower()}",
                "ts": time.time(),
            }
        except Exception as exc:
            return {"ok": False, "cmd": cmd, "message": str(exc), "ts": time.time()}

    if upper == "GMAIL_REMOVE_RECIPIENT":
        try:
            email = str(payload.get("email", "")).strip()
            cfg = gmail_notifier.remove_recipient(email)
            return {
                "ok": True,
                "cmd": cmd,
                "gmail": cfg,
                "message": f"Đã xóa Gmail khỏi danh sách: {email.lower()}",
                "ts": time.time(),
            }
        except Exception as exc:
            return {"ok": False, "cmd": cmd, "message": str(exc), "ts": time.time()}

    if upper == "GMAIL_CONFIG":
        try:
            cfg = gmail_notifier.update_config(
                enabled=payload.get("enabled"),
                sender_email=payload.get("sender_email"),
                app_password=payload.get("app_password"),
                recipient_email=payload.get("recipient_email"),
                recipient_emails=payload.get("recipient_emails") if isinstance(payload.get("recipient_emails"), list) else None,
                notify_ai_disease=payload.get("notify_ai_disease"),
                notify_sensor_warn=payload.get("notify_sensor_warn"),
                notify_actions=payload.get("notify_actions"),
                cooldown_minutes=payload.get("cooldown_minutes"),
            )
            return {
                "ok": True,
                "cmd": cmd,
                "gmail": cfg,
                "message": "Đã lưu cấu hình thông báo Gmail!",
                "ts": time.time(),
            }
        except Exception as exc:
            return {"ok": False, "cmd": cmd, "message": str(exc), "ts": time.time()}

    if upper == "GMAIL_TEST":
        try:
            tele = json.loads(serial_manager.get_telemetry().model_dump_json())
            ai_latest = ai_brain.get_status().get("latest")
            html = gmail_notifier.build_report_html(
                title="Email kiểm tra kết nối thông báo Gmail",
                badge_text="KẾT NỐI THÀNH CÔNG",
                badge_color="#059669",
                telemetry=tele,
                ai_latest=ai_latest,
                recent_logs=_get_recent_logs_dicts(5),
                highlight_note="Chúc mừng! Gmail này đã được đăng ký nhận thông báo vườn rau thông minh AgriSense IoT.",
            )
            target_em = str(payload.get("recipient_email") or "").strip() or None
            res = gmail_notifier.send_email_sync(
                subject="[AgriSense] Kiểm tra thông báo Gmail thành công",
                html_body=html,
                event_type="MOBILE_TEST",
                recipient_override=target_em,
            )
            return {"ok": True, "cmd": cmd, "message": res["message"], "ts": time.time()}
        except Exception as exc:
            return {"ok": False, "cmd": cmd, "message": str(exc), "ts": time.time()}

    if upper == "GMAIL_REPORT":
        try:
            tele = json.loads(serial_manager.get_telemetry().model_dump_json())
            ai_latest = ai_brain.get_status().get("latest")
            html = gmail_notifier.build_report_html(
                title="Báo cáo tình trạng vườn rau (Yêu cầu từ MobileApp)",
                badge_text=f"CHẾ ĐỘ: {tele.get('mode', 'AUTO')}",
                badge_color="#059669",
                telemetry=tele,
                ai_latest=ai_latest,
                recent_logs=_get_recent_logs_dicts(10),
            )
            target_em = str(payload.get("recipient_email") or "").strip() or None
            res = gmail_notifier.send_email_sync(
                subject="[AgriSense] Báo cáo tình trạng cây & hoạt động hệ thống",
                html_body=html,
                event_type="MOBILE_REPORT",
                recipient_override=target_em,
            )
            return {"ok": True, "cmd": cmd, "message": res["message"], "ts": time.time()}
        except Exception as exc:
            return {"ok": False, "cmd": cmd, "message": str(exc), "ts": time.time()}

    if upper == "CLEAR_LOGS":
        log_id = payload.get("log_id")
        device = str(payload.get("device") or "ALL").upper()
        with db_runtime.session_factory() as sess:
            q = sess.query(ActuatorLog)
            if log_id is not None:
                deleted = q.filter(ActuatorLog.id == int(log_id)).delete()
            elif device and device != "ALL":
                deleted = q.filter(ActuatorLog.device == device).delete()
            else:
                deleted = q.delete()
            sess.commit()
        return {
            "ok": True,
            "cmd": cmd,
            "deleted": int(deleted),
            "message": f"Đã xóa {deleted} bản ghi nhật ký cũ!",
            "ts": time.time(),
        }

    st = serial_manager.get_status()
    if not st.connected:
        return {"ok": False, "cmd": cmd, "message": "Mạch ESP32-S3 chưa kết nối vào máy Backend", "ts": time.time()}

    if upper == "ALL_OFF":
        rain_detector.mark_shade_outcome(closed_by_rain=False, skipped_dry_soil=False, note="")
        _, msg = serial_manager.send_command("ALL_OFF")
        _log_action("SYSTEM", "ALL_OFF", 0, "ALL_OFF", "SAFETY", "Dừng khẩn cấp từ Mobile MQTT")
        return {"ok": True, "cmd": "ALL_OFF", "message": msg, "ts": time.time()}

    if upper == "RESET_OFF":
        _, msg = serial_manager.send_command("RESET_OFF")
        _log_action("SYSTEM", "RESET_OFF", 0, "AUTO", "USER", "Mở khóa hoạt động từ Mobile MQTT")
        return {"ok": True, "cmd": "RESET_OFF", "message": msg, "ts": time.time()}

    if (upper == "PING" or upper == "I2C_SCAN"):
        _, msg = serial_manager.send_command(upper)
        return {"ok": True, "cmd": upper, "message": msg, "ts": time.time()}

    if st.telemetry.all_off or st.telemetry.mode == "ALL_OFF":
        return {"ok": False, "cmd": cmd, "message": "Hệ thống đang bị khóa khẩn cấp ALL_OFF", "ts": time.time()}

    if upper.startswith("MODE:"):
        mode = upper.split(":", 1)[1]
        _, msg = serial_manager.send_command(f"MODE:{mode}")
        _log_action("SYSTEM", f"MODE_{mode}", 0, mode, "USER", f"Chuyển chế độ {mode} từ Mobile MQTT")
        return {"ok": True, "cmd": f"MODE:{mode}", "message": msg, "ts": time.time()}

    if upper.startswith("PUMP:"):
        parts = upper.split(":", 1)[1].split(",")
        on = int(parts[0] or 0) == 1
        pwm = int(parts[1]) if len(parts) > 1 and parts[1] else (220 if on else 0)
        pwm = pwm if on else 0
        out_cmd = f"PUMP:{1 if on else 0},{pwm}"
        _, msg = serial_manager.send_command(out_cmd)
        _log_action("PUMP", "ON" if on else "OFF", pwm, "MANUAL", "USER", "Điều khiển bơm từ Mobile MQTT")
        return {"ok": True, "cmd": out_cmd, "message": msg, "ts": time.time()}

    if upper.startswith("SPRAY:"):
        parts = upper.split(":", 1)[1].split(",")
        on = int(parts[0] or 0) == 1
        dur = int(parts[1]) if len(parts) > 1 and parts[1] else 0
        out_cmd = f"SPRAY:1,{dur}" if (on and dur > 0) else ("SPRAY:1" if on else "SPRAY:0")
        _, msg = serial_manager.send_command(out_cmd)
        _log_action("SYSTEM", "SPRAY_ON" if on else "SPRAY_OFF", 150 if on else 0, st.telemetry.mode, "USER", "Phun thuốc (L298N Kênh A) từ Mobile MQTT")
        return {"ok": True, "cmd": out_cmd, "message": msg, "ts": time.time()}

    if upper.startswith("FAN:"):
        parts = upper.split(":", 1)[1].split(",")
        on = int(parts[0] or 0) == 1
        pwm = int(parts[1]) if len(parts) > 1 and parts[1] else (200 if on else 0)
        pwm = pwm if on else 0
        out_cmd = f"FAN:{1 if on else 0},{pwm}"
        _, msg = serial_manager.send_command(out_cmd)
        _log_action("FAN", "ON" if on else "OFF", pwm, "MANUAL", "USER", "Điều khiển quạt từ Mobile MQTT")
        return {"ok": True, "cmd": out_cmd, "message": msg, "ts": time.time()}

    if upper.startswith("SHADE:"):
        parts = upper.split(":", 1)[1].split(",")
        action = parts[0] or "OPEN"
        pwm = int(parts[1]) if len(parts) > 1 and parts[1] else 180
        out_cmd = f"SHADE:{action},{pwm}"
        _, msg = serial_manager.send_command(out_cmd)
        _log_action("SHADE", action, pwm, "MANUAL", "USER", f"Điều khiển mái che {action} từ Mobile MQTT")
        return {"ok": True, "cmd": out_cmd, "message": msg, "ts": time.time()}

    return {"ok": False, "cmd": cmd, "message": f"Lệnh không hỗ trợ: {cmd}", "ts": time.time()}


mqtt_bridge = MqttBridge(
    settings=settings,
    on_command=_handle_mqtt_command,
    get_status_payload=_build_mqtt_status_payload,
    get_history_payload=_build_mqtt_history_payload,
    get_camera_frame=_build_mqtt_camera_frame,
)


def _handle_ai_danger_action(ai_result: Dict[str, Any]) -> None:
    """Gửi cảnh báo Gmail nếu bật và chỉ tự phun 5s khi đang ở chế độ AI + bật auto_spray."""
    try:
        tele = json.loads(serial_manager.get_telemetry().model_dump_json())
        gmail_notifier.maybe_notify_ai_alert(ai_result, tele, _get_recent_logs_dicts(8))
    except Exception:
        pass

    st = serial_manager.get_status()
    if not st.connected:
        return
    if st.telemetry.all_off or st.telemetry.mode != "AI":
        return
    serial_manager.send_command("SPRAY:1,5")
    _log_action(
        "SYSTEM",
        "SPRAY_ON",
        150,
        "AI",
        "AI",
        f"AI Brain tự kích phun 5s (L298N Kênh A): {ai_result.get('summary_vi', 'Phát hiện sâu bệnh')}",
    )


_rain_prev_mode: Optional[str] = None


def _close_shade_for_rain(pct: float, soil_pct: int, min_soil: int, reason: str) -> None:
    global _rain_prev_mode
    st = serial_manager.get_status()
    if not st.connected or st.telemetry.all_off or st.telemetry.mode == "ALL_OFF":
        rain_detector.mark_shade_outcome(
            closed_by_rain=False,
            note="Thiết bị chưa sẵn sàng hoặc đang ALL_OFF.",
        )
        return
    if _rain_prev_mode is None:
        _rain_prev_mode = st.telemetry.mode
    already_closed = str(st.telemetry.shade).upper() == "CLOSE"
    if not already_closed:
        serial_manager.send_command("SHADE:CLOSE,180")
        rain_detector.mark_shade_outcome(
            closed_by_rain=True,
            skipped_dry_soil=False,
            note=reason,
        )
        _log_action("SHADE", "CLOSE", 180, st.telemetry.mode, "AI_RAIN", reason)
    else:
        rain_detector.mark_shade_outcome(
            closed_by_rain=False,
            skipped_dry_soil=False,
            note=f"Phát hiện mưa ({rain_detector.get_status().get('latest', {}).get('rain_pct', 0):.0f}%), mái che đang ĐÓNG (0°) sẵn.",
        )


def _handle_rain_state_change(is_raining: bool, rain_result: Dict[str, Any]) -> None:
    global _rain_prev_mode
    policy = rain_detector.get_shade_policy()
    if not policy["auto_shade"]:
        return

    st = serial_manager.get_status()
    if not st.connected or st.telemetry.all_off or st.telemetry.mode == "ALL_OFF":
        rain_detector.mark_shade_outcome(
            note="Mạch ESP32 chưa kết nối hoặc đang khóa ALL_OFF."
        )
        return

    pct = float(rain_result.get("rain_pct", 0.0))
    is_simulated = str(rain_result.get("source", "")) == "simulate"
    soil_pct = int(st.telemetry.soil_pct)
    min_soil = int(policy["min_soil_to_close"])

    if is_raining:
        if not is_simulated and soil_pct < min_soil:
            note = (
                f"Phát hiện mưa ({pct:.0f}%) nhưng cây thiếu nước "
                f"(đất {soil_pct}% < {min_soil}%) — giữ mở mái che đón mưa."
            )
            rain_detector.mark_shade_outcome(
                closed_by_rain=False,
                skipped_dry_soil=True,
                note=note,
            )
            _log_action("SHADE", "SKIP_CLOSE", 0, st.telemetry.mode, "AI_RAIN", note)
            return

        close_reason = (
            f"Giả lập mưa ({pct:.0f}%) — tự đóng mái che 0°."
            if is_simulated
            else f"Camera phát hiện mưa ({pct:.0f}%, đất {soil_pct}% >= {min_soil}%) — tự đóng mái che 0°."
        )
        _close_shade_for_rain(pct, soil_pct, min_soil, close_reason)
    else:
        was_closed = bool(policy["closed_by_rain"]) or is_simulated
        prev_mode = _rain_prev_mode
        _rain_prev_mode = None
        rain_detector.mark_shade_outcome(
            closed_by_rain=False,
            skipped_dry_soil=False,
            note="Đã tạnh mưa — tự mở lại mái che 65°." if was_closed else "Đã tạnh mưa.",
        )
        if was_closed:
            serial_manager.send_command("SHADE:OPEN,180")
            if prev_mode in ("AUTO", "AI"):
                serial_manager.send_command("MODE:AUTO", local_patch={"mode": prev_mode})
            _log_action(
                "SHADE",
                "OPEN",
                180,
                prev_mode or st.telemetry.mode,
                "AI_RAIN",
                f"Camera xác nhận tạnh mưa ({pct:.0f}%) — tự mở lại mái che 65°.",
            )


def _check_rain_soil_followup() -> None:
    """Nếu đang mưa mà lúc trước bỏ qua do đất quá khô, nay hứng mưa đủ ẩm thì tự đóng mái."""
    policy = rain_detector.get_shade_policy()
    if not (policy["enabled"] and policy["auto_shade"] and policy["is_raining"]):
        return
    if policy["closed_by_rain"] or not policy["skipped_dry_soil"]:
        return

    st = serial_manager.get_status()
    if not st.connected or st.telemetry.all_off or st.telemetry.mode == "ALL_OFF":
        return

    soil_pct = int(st.telemetry.soil_pct)
    min_soil = int(policy["min_soil_to_close"])
    # Hysteresis +5% tránh đóng/mở giật quanh đúng ngưỡng min_soil
    if soil_pct >= min(100, min_soil + 5):
        latest = rain_detector.get_status().get("latest") or {}
        pct = float(latest.get("rain_pct", 0.0))
        _close_shade_for_rain(
            pct,
            soil_pct,
            min_soil,
            f"Đang mưa và đất đã đủ ẩm ({soil_pct}% >= {min_soil + 5}%) — tự đóng mái che 0°.",
        )


rain_detector = RainDetector(
    get_camera_frame=lambda: camera_manager.get_latest_bgr(max_age_sec=1.0),
    on_rain_state_change=_handle_rain_state_change,
)


ai_brain = AiBrainManager(
    settings=settings,
    get_camera_frame=lambda: camera_manager.get_latest_bgr(max_age_sec=1.2),
    on_ai_danger=_handle_ai_danger_action,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global _main_loop
    _main_loop = asyncio.get_running_loop()
    serial_manager.set_update_callback(_broadcast_status)
    serial_manager.start()
    ai_brain.start()
    rain_detector.start()
    mqtt_bridge.start()
    persist_task = asyncio.create_task(_periodic_persist_task())
    try:
        yield
    finally:
        persist_task.cancel()
        mqtt_bridge.stop()
        rain_detector.stop()
        ai_brain.stop()
        serial_manager.set_update_callback(None)
        serial_manager.stop()
        camera_manager.close()


app = FastAPI(
    title=settings.app_name,
    version="0.1.0-sprint1",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

captures_dir = Path(BACKEND_DIR) / "captures"
captures_dir.mkdir(parents=True, exist_ok=True)
app.mount("/captures", StaticFiles(directory=str(captures_dir)), name="captures")


def _ensure_ready_for_control(allow_when_locked: bool = False) -> SystemStatusResponse:
    st = serial_manager.get_status()
    if not st.connected:
        raise HTTPException(status_code=503, detail="ESP32-S3 chưa kết nối")
    if not allow_when_locked and (st.telemetry.all_off or st.telemetry.mode == "ALL_OFF"):
        raise HTTPException(status_code=409, detail="Hệ thống đang bị khóa khẩn cấp ALL_OFF")
    return st


@app.get("/")
def root_info() -> Dict[str, Any]:
    st = serial_manager.get_status()
    return {
        "app": settings.app_name,
        "docs": "/docs",
        "health": "/health",
        "status": "/api/status",
        "serial_source": st.source,
        "serial_port": st.serial_port,
    }


@app.get("/health")
def get_health() -> Dict[str, Any]:
    st = serial_manager.get_status()
    return {
        "status": "ok",
        "version": "0.1.0-sprint1",
        "database": db_runtime.db_kind,
        "serial_source": st.source,
        "mqtt_connected": mqtt_bridge.connected,
        "mqtt_broker": settings.mqtt_broker,
        "mqtt_topic_prefix": settings.mqtt_topic_prefix,
    }


@app.get("/api/status", response_model=SystemStatusResponse)
def get_status() -> SystemStatusResponse:
    return serial_manager.get_status()


@app.get("/api/realtime/stream")
async def realtime_sse():
    q: asyncio.Queue[str] = asyncio.Queue(maxsize=16)
    _subscribers.add(q)

    async def event_gen():
        try:
            initial = json.dumps(
                {"type": "telemetry", "data": json.loads(serial_manager.get_status().model_dump_json())},
                ensure_ascii=False,
            )
            yield f"data: {initial}\n\n"
            while True:
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=1.5)
                    yield f"data: {msg}\n\n"
                except asyncio.TimeoutError:
                    snap = json.dumps(
                        {"type": "telemetry", "data": json.loads(serial_manager.get_status().model_dump_json())},
                        ensure_ascii=False,
                    )
                    yield f"data: {snap}\n\n"
        finally:
            _subscribers.discard(q)

    return StreamingResponse(event_gen(), media_type="text/event-stream")


@app.websocket("/ws/realtime")
async def realtime_ws(ws: WebSocket):
    await ws.accept()
    q: asyncio.Queue[str] = asyncio.Queue(maxsize=16)
    _subscribers.add(q)
    try:
        initial = json.dumps(
            {"type": "telemetry", "data": json.loads(serial_manager.get_status().model_dump_json())},
            ensure_ascii=False,
        )
        await ws.send_text(initial)

        async def _recv_loop() -> None:
            while True:
                text_in = await ws.receive_text()
                if text_in.strip().upper() == "PING":
                    snap = json.dumps(
                        {"type": "telemetry", "data": json.loads(serial_manager.get_status().model_dump_json())},
                        ensure_ascii=False,
                    )
                    await ws.send_text(snap)

        recv_task = asyncio.create_task(_recv_loop())
        try:
            while True:
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=1.5)
                    await ws.send_text(msg)
                except asyncio.TimeoutError:
                    snap = json.dumps(
                        {"type": "telemetry", "data": json.loads(serial_manager.get_status().model_dump_json())},
                        ensure_ascii=False,
                    )
                    await ws.send_text(snap)
        finally:
            recv_task.cancel()
    except WebSocketDisconnect:
        pass
    finally:
        _subscribers.discard(q)


@app.get("/api/sensors/history", response_model=List[SensorReadingOut])
def get_sensors_history(
    limit: int = Query(default=100, ge=1, le=2000),
    minutes: Optional[int] = Query(default=None, ge=1, le=10080),
    order: str = Query(default="asc", pattern="^(asc|desc)$"),
) -> List[SensorReadingOut]:
    with db_runtime.session_factory() as sess:
        q = sess.query(SensorReading)
        if minutes is not None:
            since = _utc_now() - timedelta(minutes=minutes)
            q = q.filter(SensorReading.recorded_at >= since)
        rows = q.order_by(desc(SensorReading.recorded_at), desc(SensorReading.id)).limit(limit).all()
    if order == "asc":
        rows = list(reversed(rows))
    return [
        SensorReadingOut(
            id=r.id,
            recorded_at=r.recorded_at,
            temp=r.temp,
            hum=r.hum,
            lux=r.lux,
            soil_adc=r.soil_adc,
            soil_pct=r.soil_pct,
            pump=r.pump,
            pump_pwm=r.pump_pwm,
            fan=False,
            fan_pwm=0,
            shade=r.shade,
            cha_dir=r.cha_dir,
            cha_pwm=r.cha_pwm,
            mode=r.mode,
            all_off=r.all_off,
            oled_ok=r.oled_ok,
            aht_ok=r.aht_ok,
            bh_ok=r.bh_ok,
            source=r.source,
        )
        for r in rows
    ]


@app.get("/api/logs/actions", response_model=List[ActuatorLogOut])
def get_action_logs(
    device: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=1000),
) -> List[ActuatorLogOut]:
    with db_runtime.session_factory() as sess:
        q = sess.query(ActuatorLog)
        if device and device.upper() != "ALL":
            q = q.filter(ActuatorLog.device == device.upper())
        rows = q.order_by(desc(ActuatorLog.created_at), desc(ActuatorLog.id)).limit(limit).all()
    return [
        ActuatorLogOut(
            id=r.id,
            created_at=r.created_at,
            sensor_reading_id=r.sensor_reading_id,
            device=r.device,
            action=r.action,
            pwm=r.pwm,
            mode=r.mode,
            triggered_by=r.triggered_by,
            reason=r.reason,
        )
        for r in rows
    ]


@app.delete("/api/logs/actions")
def clear_action_logs(
    device: Optional[str] = Query(default=None),
    keep_latest: int = Query(default=0, ge=0, le=200),
) -> Dict[str, Any]:
    with db_runtime.session_factory() as sess:
        q = sess.query(ActuatorLog)
        if device and device.upper() != "ALL":
            q = q.filter(ActuatorLog.device == device.upper())
        if keep_latest > 0:
            keep_ids = [
                r[0]
                for r in q.with_entities(ActuatorLog.id)
                .order_by(desc(ActuatorLog.id))
                .limit(keep_latest)
                .all()
            ]
            deleted = (
                q.filter(ActuatorLog.id.notin_(keep_ids)).delete(synchronize_session=False)
                if keep_ids
                else 0
            )
        else:
            deleted = q.delete(synchronize_session=False)
        sess.commit()
    if mqtt_bridge is not None:
        mqtt_bridge.publish_history(force=True)
    return {"ok": True, "deleted": int(deleted), "message": f"Đã xóa {deleted} bản ghi nhật ký cũ."}


@app.delete("/api/logs/actions/{log_id}")
def delete_single_action_log(log_id: int) -> Dict[str, Any]:
    with db_runtime.session_factory() as sess:
        deleted = sess.query(ActuatorLog).filter(ActuatorLog.id == log_id).delete()
        sess.commit()
    if mqtt_bridge is not None:
        mqtt_bridge.publish_history(force=True)
    return {"ok": True, "deleted": int(deleted), "id": log_id}


@app.post("/api/mode", response_model=CommandResponse)
def set_mode(req: ModeRequest) -> CommandResponse:
    _ensure_ready_for_control()
    fw_mode = "AUTO" if req.mode == "AI" else req.mode
    cmd = f"MODE:{fw_mode}"
    _, msg = serial_manager.send_command(cmd, local_patch={"mode": req.mode})
    _log_action("SYSTEM", f"MODE_{req.mode}", 0, req.mode, "USER", req.reason or f"Chuyển chế độ {req.mode}")
    return CommandResponse(ok=True, command=cmd, message=msg, telemetry=serial_manager.get_telemetry())


@app.post("/api/control/pump", response_model=CommandResponse)
def control_pump(req: PumpRequest) -> CommandResponse:
    _ensure_ready_for_control()
    pwm = req.pwm if req.on else 0
    cmd = f"PUMP:{1 if req.on else 0},{pwm}"
    _, msg = serial_manager.send_command(cmd)
    _log_action(
        "PUMP",
        "ON" if req.on else "OFF",
        pwm,
        "MANUAL",
        "USER",
        req.reason or ("Bật máy bơm tưới" if req.on else "Tắt máy bơm tưới"),
    )
    return CommandResponse(ok=True, command=cmd, message=msg, telemetry=serial_manager.get_telemetry())


@app.post("/api/control/fan", response_model=CommandResponse)
def control_fan(req: FanRequest) -> CommandResponse:
    _ensure_ready_for_control()
    pwm = req.pwm if req.on else 0
    cmd = f"FAN:{1 if req.on else 0},{pwm}"
    _, msg = serial_manager.send_command(cmd)
    _log_action(
        "FAN",
        "ON" if req.on else "OFF",
        pwm,
        "MANUAL",
        "USER",
        req.reason or ("Bật quạt làm mát" if req.on else "Tắt quạt làm mát"),
    )
    return CommandResponse(ok=True, command=cmd, message=msg, telemetry=serial_manager.get_telemetry())


@app.post("/api/control/shade", response_model=CommandResponse)
def control_shade(req: ShadeRequest) -> CommandResponse:
    _ensure_ready_for_control()
    if req.angle is not None:
        cmd = f"ANGLE:{req.angle}"
        action_lbl = f"ANGLE_{req.angle}"
    else:
        cmd = f"SHADE:{req.action},{req.pwm}"
        action_lbl = req.action
    _, msg = serial_manager.send_command(cmd)
    _log_action(
        "SHADE",
        action_lbl,
        req.pwm,
        "MANUAL",
        "USER",
        req.reason or f"Điều khiển mái che {action_lbl}",
    )
    return CommandResponse(ok=True, command=cmd, message=msg, telemetry=serial_manager.get_telemetry())


@app.post("/api/control/spray", response_model=CommandResponse)
def control_spray(req: SprayRequest) -> CommandResponse:
    _ensure_ready_for_control()
    if req.on and req.duration_sec > 0:
        cmd = f"SPRAY:1,{req.duration_sec}"
    elif req.on:
        cmd = "SPRAY:1"
    else:
        cmd = "SPRAY:0"
    _, msg = serial_manager.send_command(cmd)
    _log_action(
        "SYSTEM",
        "SPRAY_ON" if req.on else "SPRAY_OFF",
        150 if req.on else 0,
        serial_manager.get_telemetry().mode,
        "USER",
        req.reason or ("Bật bơm phun thuốc (L298N Kênh A)" if req.on else "Tắt bơm phun thuốc"),
    )
    return CommandResponse(ok=True, command=cmd, message=msg, telemetry=serial_manager.get_telemetry())


@app.post("/api/emergency/all-off", response_model=CommandResponse)
def emergency_all_off() -> CommandResponse:
    _ensure_ready_for_control(allow_when_locked=True)
    rain_detector.mark_shade_outcome(closed_by_rain=False, skipped_dry_soil=False, note="")
    _, msg = serial_manager.send_command("ALL_OFF")
    _log_action("SYSTEM", "ALL_OFF", 0, "ALL_OFF", "SAFETY", "Dừng khẩn cấp toàn bộ thiết bị")
    return CommandResponse(ok=True, command="ALL_OFF", message=msg, telemetry=serial_manager.get_telemetry())


@app.post("/api/emergency/reset", response_model=CommandResponse)
def emergency_reset() -> CommandResponse:
    _ensure_ready_for_control(allow_when_locked=True)
    _, msg = serial_manager.send_command("RESET_OFF")
    _log_action("SYSTEM", "RESET_OFF", 0, "AUTO", "USER", "Mở khóa hoạt động trở lại")
    return CommandResponse(ok=True, command="RESET_OFF", message=msg, telemetry=serial_manager.get_telemetry())


@app.post("/api/ping", response_model=CommandResponse)
def ping_esp32() -> CommandResponse:
    _ensure_ready_for_control(allow_when_locked=True)
    _, msg = serial_manager.send_command("PING")
    return CommandResponse(ok=True, command="PING", message=msg, telemetry=serial_manager.get_telemetry())


@app.post("/api/i2c-scan", response_model=CommandResponse)
def rescan_esp32_i2c() -> CommandResponse:
    _ensure_ready_for_control(allow_when_locked=True)
    _, msg = serial_manager.send_command("I2C_SCAN")
    return CommandResponse(ok=True, command="I2C_SCAN", message=msg, telemetry=serial_manager.get_telemetry())


@app.get("/api/camera/devices")
def get_camera_devices() -> List[Dict[str, Any]]:
    return camera_manager.list_devices()


@app.get("/api/camera/status")
def get_camera_status() -> Dict[str, Any]:
    return camera_manager.get_status()


@app.post("/api/camera/select")
def select_camera(req: CameraSelectRequest) -> Dict[str, Any]:
    return camera_manager.select_camera(req.index)


@app.get("/api/camera/snapshot")
def get_camera_snapshot():
    jpeg = camera_manager.read_jpeg()
    if not jpeg:
        raise HTTPException(status_code=503, detail="Chưa kết nối USB Camera")
    return Response(content=jpeg, media_type="image/jpeg")


def _combined_camera_overlay(frame):
    out = ai_brain.draw_overlay_fast(frame)
    return rain_detector.draw_rain_overlay_fast(out)


@app.get("/api/camera/stream")
def get_camera_stream(fps: float = Query(default=10.0, ge=1.0, le=30.0)):
    st = camera_manager.get_status()
    if not st["available"]:
        raise HTTPException(status_code=503, detail="Chưa kết nối USB Camera")
    return StreamingResponse(
        camera_manager.mjpeg_stream(fps=fps, overlay_fn=_combined_camera_overlay),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )


@app.post("/api/camera/capture")
def capture_camera():
    res = camera_manager.capture_to_disk()
    if not res:
        raise HTTPException(status_code=503, detail="Chưa kết nối USB Camera")
    return res


# ==================== AI BRAIN (YOLOv8 DETECTION + DISEASE CLS) ====================

@app.get("/api/ai/status")
def get_ai_status() -> Dict[str, Any]:
    return ai_brain.get_status()


@app.post("/api/ai/warmup")
def warmup_ai_models() -> Dict[str, Any]:
    ai_brain.warmup_async()
    return ai_brain.get_status()


@app.post("/api/ai/config")
def update_ai_config(req: AiConfigRequest) -> Dict[str, Any]:
    return ai_brain.update_config(
        auto_scan=req.auto_scan,
        overlay=req.overlay,
        auto_spray=req.auto_spray,
        interval_sec=req.interval_sec,
        conf=req.conf,
    )


@app.post("/api/ai/analyze-camera")
async def analyze_camera_now(
    conf: Optional[float] = Query(default=None, ge=0.1, le=0.9),
    save_annotated: bool = Query(default=True),
) -> Dict[str, Any]:
    frame = await asyncio.to_thread(camera_manager.get_latest_bgr, 0.5)
    if frame is None:
        raise HTTPException(status_code=503, detail="Chưa có khung hình từ Camera Backend")
    try:
        res = await asyncio.to_thread(
            ai_brain.analyze_bgr,
            frame,
            conf,
            save_annotated,
            "camera",
        )
        _save_ai_diagnosis_record(res)
        if res.get("led_status") == "RED":
            tele = json.loads(serial_manager.get_telemetry().model_dump_json())
            gmail_notifier.maybe_notify_ai_alert(res, tele, _get_recent_logs_dicts(8))
        return res
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Lỗi phân tích AI: {exc}")


@app.post("/api/ai/analyze-base64")
async def analyze_uploaded_base64(req: AiAnalyzeBase64Request) -> Dict[str, Any]:
    try:
        res = await asyncio.to_thread(
            ai_brain.analyze_base64_image,
            req.image_base64,
            req.conf,
            req.save_annotated,
        )
        _save_ai_diagnosis_record(res)
        if res.get("led_status") == "RED":
            tele = json.loads(serial_manager.get_telemetry().model_dump_json())
            gmail_notifier.maybe_notify_ai_alert(res, tele, _get_recent_logs_dicts(8))
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Lỗi phân tích AI: {exc}")


@app.get("/api/ai/history")
def get_ai_history(limit: int = Query(default=30, ge=1, le=200)) -> List[Dict[str, Any]]:
    with db_runtime.session_factory() as sess:
        rows = sess.query(AiDiagnosis).order_by(desc(AiDiagnosis.id)).limit(limit).all()
    return [
        {
            "id": r.id,
            "garden_id": r.garden_id,
            "sensor_reading_id": r.sensor_reading_id,
            "analyzed_at": r.analyzed_at.isoformat() if r.analyzed_at else None,
            "source": r.source,
            "inference_ms": r.inference_ms,
            "vegetative_count": r.vegetative_count,
            "harvest_count": r.harvest_count,
            "damaged_count": r.damaged_count,
            "disease_label": r.disease_label,
            "disease_confidence": r.disease_confidence,
            "led_status": r.led_status,
            "summary_vi": r.summary_vi,
            "annotated_url": r.annotated_url,
        }
        for r in rows
    ]


# ==================== RAIN DETECTION (CAMERA ONLY + AUTO SHADE) ====================

@app.get("/api/rain/status")
def get_rain_status() -> Dict[str, Any]:
    return rain_detector.get_status()


@app.post("/api/rain/config")
def update_rain_config(req: RainConfigRequest) -> Dict[str, Any]:
    return rain_detector.update_config(
        enabled=req.enabled,
        auto_shade=req.auto_shade,
        min_soil_to_close=req.min_soil_to_close,
        overlay=req.overlay,
        sensitivity=req.sensitivity,
        rain_threshold=req.rain_threshold,
        clear_threshold=req.clear_threshold,
        confirm_frames=req.confirm_frames,
        clear_frames=req.clear_frames,
        interval_sec=req.interval_sec,
    )


@app.post("/api/rain/analyze-camera")
async def analyze_camera_rain(
    apply_state: bool = Query(default=False),
    save_annotated: bool = Query(default=True),
) -> Dict[str, Any]:
    frame = await asyncio.to_thread(camera_manager.get_latest_bgr, 0.5)
    if frame is None:
        raise HTTPException(status_code=503, detail="Chưa có khung hình từ Camera Backend")
    try:
        res = await asyncio.to_thread(
            rain_detector.analyze_bgr,
            frame,
            source_label="camera",
            apply_state=apply_state,
            save_annotated=save_annotated,
        )
        if apply_state:
            _check_rain_soil_followup()
        return {"result": res, "status": rain_detector.get_status()}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Lỗi nhận diện mưa: {exc}")


@app.post("/api/rain/analyze-base64")
async def analyze_rain_base64(req: RainAnalyzeBase64Request) -> Dict[str, Any]:
    try:
        res = await asyncio.to_thread(
            rain_detector.analyze_base64_image,
            req.image_base64,
            apply_state=req.apply_state,
            save_annotated=req.save_annotated,
            source_label=req.source or "upload",
        )
        if req.apply_state:
            _check_rain_soil_followup()
        return {"result": res, "status": rain_detector.get_status()}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Lỗi nhận diện mưa: {exc}")


@app.post("/api/rain/simulate")
def simulate_rain_state(is_raining: bool = Query(default=True)) -> Dict[str, Any]:
    res = rain_detector.simulate_state(is_raining)
    if mqtt_bridge is not None:
        mqtt_bridge.publish_status(force=True)
    return {
        "ok": True,
        "result": res,
        "status": rain_detector.get_status(),
        "telemetry": serial_manager.get_telemetry(),
    }


@app.get("/api/gardens")
def list_gardens() -> List[Dict[str, Any]]:
    with db_runtime.session_factory() as sess:
        rows = sess.query(Garden).order_by(Garden.id.asc()).all()
    return [
        {
            "id": g.id,
            "owner_id": g.owner_id,
            "code": g.code,
            "name": g.name,
            "crop_type": g.crop_type,
            "device_mcu": g.device_mcu,
            "location": g.location,
            "created_at": g.created_at.isoformat() if g.created_at else None,
        }
        for g in rows
    ]


# ==================== AUTHENTICATION (LƯU THẲNG VÀO DB USERS) ====================

@app.post("/api/auth/register", response_model=AuthResponse)
def auth_register(req: AuthRegisterRequest) -> Dict[str, Any]:
    try:
        return _register_user_in_db(req.username, req.password, req.full_name, req.email)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/auth/login", response_model=AuthResponse)
def auth_login(req: AuthLoginRequest) -> Dict[str, Any]:
    try:
        return _login_user_in_db(req.username, req.password)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=str(exc))


@app.get("/api/auth/me")
def auth_me(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    token = ""
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    payload = verify_access_token(token)
    if not payload:
        raise HTTPException(status_code=401, detail="Phiên đăng nhập không hợp lệ hoặc đã hết hạn")
    with db_runtime.session_factory() as sess:
        user = sess.query(User).filter(User.id == int(payload["uid"])).first()
        if user is None:
            raise HTTPException(status_code=401, detail="Tài khoản không tồn tại")
        return {"ok": True, "user": _user_to_public(user), "database": db_runtime.db_kind}


@app.get("/api/auth/users")
def auth_list_users() -> List[Dict[str, Any]]:
    with db_runtime.session_factory() as sess:
        rows = sess.query(User).order_by(User.id.asc()).all()
        return [_user_to_public(u) for u in rows]


# ==================== GMAIL NOTIFICATIONS (SMTP) ====================

@app.get("/api/gmail/config")
def get_gmail_config() -> Dict[str, Any]:
    with db_runtime.session_factory() as sess:
        rows = sess.query(EmailLog).order_by(desc(EmailLog.id)).limit(20).all()
    logs = [
        {
            "id": r.id,
            "sent_at": r.sent_at.isoformat() if r.sent_at else "",
            "recipient": r.recipient,
            "event_type": r.event_type,
            "subject": r.subject,
            "status": r.status,
            "error_msg": r.error_msg,
        }
        for r in rows
    ]
    return {"config": gmail_notifier.get_public_config(), "logs": logs}


@app.post("/api/gmail/config")
def save_gmail_config(req: GmailConfigRequest) -> Dict[str, Any]:
    cfg = gmail_notifier.update_config(
        enabled=req.enabled,
        sender_email=req.sender_email,
        app_password=req.app_password,
        recipient_email=req.recipient_email,
        recipient_emails=req.recipient_emails,
        notify_ai_disease=req.notify_ai_disease,
        notify_sensor_warn=req.notify_sensor_warn,
        notify_actions=req.notify_actions,
        cooldown_minutes=req.cooldown_minutes,
    )
    if mqtt_bridge is not None:
        mqtt_bridge.publish_status(force=True)
    return {"ok": True, "config": cfg, "message": "Đã lưu cấu hình thông báo Gmail!"}


@app.post("/api/gmail/recipients")
def add_gmail_recipient(req: GmailRecipientRequest) -> Dict[str, Any]:
    try:
        cfg = gmail_notifier.add_recipient(req.email)
        if mqtt_bridge is not None:
            mqtt_bridge.publish_status(force=True)
        return {
            "ok": True,
            "config": cfg,
            "message": f"Đã thêm Gmail nhận thông báo: {req.email.strip().lower()}",
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/api/gmail/recipients")
def remove_gmail_recipient(email: str = Query(..., min_length=3, max_length=160)) -> Dict[str, Any]:
    cfg = gmail_notifier.remove_recipient(email)
    if mqtt_bridge is not None:
        mqtt_bridge.publish_status(force=True)
    return {
        "ok": True,
        "config": cfg,
        "message": f"Đã xóa {email.strip().lower()} khỏi danh sách nhận thông báo.",
    }


@app.post("/api/gmail/test")
async def send_gmail_test(req: Optional[GmailSendRequest] = None) -> Dict[str, Any]:
    tele = json.loads(serial_manager.get_telemetry().model_dump_json())
    ai_latest = ai_brain.get_status().get("latest")
    html = gmail_notifier.build_report_html(
        title="Email kiểm tra kết nối SMTP Gmail",
        badge_text="KẾT NỐI THÀNH CÔNG",
        badge_color="#059669",
        telemetry=tele,
        ai_latest=ai_latest,
        recent_logs=_get_recent_logs_dicts(5),
        highlight_note="Chúc mừng! Hệ thống vườn thông minh AgriSense IoT đã kết nối Gmail SMTP thành công.",
    )
    try:
        return await asyncio.to_thread(
            gmail_notifier.send_email_sync,
            "[AgriSense] Kiểm tra kết nối thông báo Gmail thành công",
            html,
            "TEST",
            req.recipient_email if req else None,
            None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/api/gmail/send-report")
async def send_gmail_report(req: Optional[GmailSendRequest] = None) -> Dict[str, Any]:
    tele = json.loads(serial_manager.get_telemetry().model_dump_json())
    ai_latest = ai_brain.get_status().get("latest")
    html = gmail_notifier.build_report_html(
        title="Báo cáo tổng hợp tình trạng cây & hoạt động hệ thống",
        badge_text=f"CHẾ ĐỘ: {tele.get('mode', 'AUTO')}",
        badge_color="#059669",
        telemetry=tele,
        ai_latest=ai_latest,
        recent_logs=_get_recent_logs_dicts(10),
    )
    try:
        return await asyncio.to_thread(
            gmail_notifier.send_email_sync,
            "[AgriSense] Báo cáo tình trạng vườn rau & hoạt động hệ thống",
            html,
            "REPORT",
            req.recipient_email if req else None,
            None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))
