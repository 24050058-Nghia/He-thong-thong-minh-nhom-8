from __future__ import annotations

import json
import re
import smtplib
import ssl
import threading
import time
from datetime import datetime
from email.mime.image import MIMEImage
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Union

from app.config import BACKEND_DIR, Settings

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _normalize_email_list(raw: Union[str, List[str], None]) -> List[str]:
    if raw is None:
        return []
    tokens: List[str] = []
    if isinstance(raw, str):
        for part in re.split(r"[,;\n]+", raw):
            tokens.append(part)
    elif isinstance(raw, list):
        for item in raw:
            if isinstance(item, str):
                for part in re.split(r"[,;\n]+", item):
                    tokens.append(part)
    out: List[str] = []
    seen = set()
    for tok in tokens:
        em = tok.strip().lower()
        if em and _EMAIL_RE.match(em) and em not in seen:
            seen.add(em)
            out.append(em)
    return out


class GmailNotifier:
    """Dịch vụ gửi thông báo tình trạng cây & hoạt động hệ thống qua Gmail SMTP (không chặn luồng chính)."""

    def __init__(
        self,
        settings: Settings,
        on_log_email: Optional[Callable[[str, str, str, str, str], None]] = None,
    ) -> None:
        self.settings = settings
        self.config_path = Path(BACKEND_DIR) / "gmail_config.json"
        self.captures_dir = Path(BACKEND_DIR) / "captures"
        self._on_log_email = on_log_email
        self._lock = threading.Lock()
        self._last_sent_by_key: Dict[str, float] = {}

        init_recipients = _normalize_email_list(settings.gmail_recipient)
        self._cfg: Dict[str, Any] = {
            "enabled": bool(settings.gmail_enabled),
            "sender_email": (settings.gmail_sender or "").strip(),
            "app_password": (settings.gmail_app_password or "").strip(),
            "recipient_email": ", ".join(init_recipients),
            "recipient_emails": init_recipients,
            "notify_ai_disease": True,
            "notify_sensor_warn": True,
            "notify_actions": False,
            "cooldown_minutes": max(1, int(settings.gmail_cooldown_minutes or 15)),
        }
        self._load_persisted_config()

    def _load_persisted_config(self) -> None:
        if not self.config_path.exists():
            return
        try:
            saved = json.loads(self.config_path.read_text(encoding="utf-8"))
            if isinstance(saved, dict):
                for key in self._cfg:
                    if key in saved and saved[key] is not None:
                        self._cfg[key] = saved[key]
                merged_emails = _normalize_email_list(saved.get("recipient_emails"))
                if not merged_emails and saved.get("recipient_email"):
                    merged_emails = _normalize_email_list(saved.get("recipient_email"))
                self._cfg["recipient_emails"] = merged_emails
                self._cfg["recipient_email"] = ", ".join(merged_emails)
        except Exception:
            pass

    def _save_persisted_config(self) -> None:
        try:
            self.config_path.write_text(
                json.dumps(self._cfg, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
        except Exception:
            pass

    def get_public_config(self) -> Dict[str, Any]:
        with self._lock:
            emails = list(self._cfg.get("recipient_emails") or [])
            return {
                "enabled": bool(self._cfg["enabled"]),
                "sender_email": str(self._cfg["sender_email"] or ""),
                "recipient_email": emails[0] if emails else "",
                "recipient_emails": emails,
                "has_app_password": bool(self._cfg["app_password"]),
                "notify_ai_disease": bool(self._cfg["notify_ai_disease"]),
                "notify_sensor_warn": bool(self._cfg["notify_sensor_warn"]),
                "notify_actions": bool(self._cfg["notify_actions"]),
                "cooldown_minutes": int(self._cfg["cooldown_minutes"]),
                "ready": bool(
                    self._cfg["sender_email"]
                    and self._cfg["app_password"]
                    and len(emails) > 0
                ),
            }

    def update_config(
        self,
        enabled: Optional[bool] = None,
        sender_email: Optional[str] = None,
        app_password: Optional[str] = None,
        recipient_email: Optional[str] = None,
        recipient_emails: Optional[List[str]] = None,
        notify_ai_disease: Optional[bool] = None,
        notify_sensor_warn: Optional[bool] = None,
        notify_actions: Optional[bool] = None,
        cooldown_minutes: Optional[int] = None,
    ) -> Dict[str, Any]:
        with self._lock:
            if enabled is not None:
                self._cfg["enabled"] = bool(enabled)
            if sender_email is not None:
                self._cfg["sender_email"] = sender_email.strip()
            if app_password is not None and app_password.strip() != "":
                # Gmail App Password thường dán có khoảng trắng (xxxx xxxx xxxx xxxx) -> tự xóa khoảng trắng
                self._cfg["app_password"] = app_password.replace(" ", "").strip()
            if recipient_emails is not None:
                cleaned = _normalize_email_list(recipient_emails)
                self._cfg["recipient_emails"] = cleaned
                self._cfg["recipient_email"] = ", ".join(cleaned)
            elif recipient_email is not None:
                cleaned = _normalize_email_list(recipient_email)
                self._cfg["recipient_emails"] = cleaned
                self._cfg["recipient_email"] = ", ".join(cleaned)
            if notify_ai_disease is not None:
                self._cfg["notify_ai_disease"] = bool(notify_ai_disease)
            if notify_sensor_warn is not None:
                self._cfg["notify_sensor_warn"] = bool(notify_sensor_warn)
            if notify_actions is not None:
                self._cfg["notify_actions"] = bool(notify_actions)
            if cooldown_minutes is not None:
                self._cfg["cooldown_minutes"] = max(1, min(180, int(cooldown_minutes)))
            self._save_persisted_config()
        return self.get_public_config()

    def add_recipient(self, email: str) -> Dict[str, Any]:
        em = (email or "").strip().lower()
        if not em or not _EMAIL_RE.match(em):
            raise ValueError("Địa chỉ Gmail chưa hợp lệ (ví dụ: tenban@gmail.com).")
        with self._lock:
            cur = list(self._cfg.get("recipient_emails") or [])
            if em not in cur:
                cur.append(em)
            self._cfg["recipient_emails"] = cur
            self._cfg["recipient_email"] = ", ".join(cur)
            self._cfg["enabled"] = True
            self._save_persisted_config()
        return self.get_public_config()

    def remove_recipient(self, email: str) -> Dict[str, Any]:
        em = (email or "").strip().lower()
        with self._lock:
            cur = [x for x in (self._cfg.get("recipient_emails") or []) if x.lower() != em]
            self._cfg["recipient_emails"] = cur
            self._cfg["recipient_email"] = ", ".join(cur)
            self._save_persisted_config()
        return self.get_public_config()

    def _can_send_cooldown(self, key: str) -> bool:
        with self._lock:
            cooldown_sec = max(60, int(self._cfg["cooldown_minutes"]) * 60)
            last = self._last_sent_by_key.get(key, 0.0)
            now = time.time()
            if (now - last) < cooldown_sec:
                return False
            self._last_sent_by_key[key] = now
            return True

    def send_email_sync(
        self,
        subject: str,
        html_body: str,
        event_type: str = "REPORT",
        recipient_override: Optional[str] = None,
        attachment_path: Optional[Path] = None,
    ) -> Dict[str, Any]:
        with self._lock:
            sender = str(self._cfg["sender_email"] or "").strip()
            pwd = str(self._cfg["app_password"] or "").strip()
            saved_list = list(self._cfg.get("recipient_emails") or [])

        recipients = _normalize_email_list(recipient_override) if (recipient_override and recipient_override.strip()) else saved_list

        if not recipients:
            raise ValueError("Chưa có Gmail nhận thông báo. Hãy thêm ít nhất 1 địa chỉ Gmail người nhận.")
        if not sender or not pwd:
            raise ValueError("Chưa nhập Gmail gửi (SMTP) và Mật khẩu ứng dụng Google (App Password 16 ký tự).")
        if len(pwd) != 16:
            raise ValueError(
                f"Mật khẩu ứng dụng Google phải đúng 16 ký tự (hiện tại {len(pwd)} ký tự). "
                "Vui lòng tạo App Password tại https://myaccount.google.com/apppasswords."
            )

        recipient_joined = ", ".join(recipients)
        msg = MIMEMultipart("related")
        msg["Subject"] = subject
        msg["From"] = f"AgriSense IoT Nhóm 8 <{sender}>"
        msg["To"] = recipient_joined

        msg.attach(MIMEText(html_body, "html", "utf-8"))

        if attachment_path and attachment_path.exists():
            try:
                img_bytes = attachment_path.read_bytes()
                img_part = MIMEImage(img_bytes, name=attachment_path.name)
                img_part.add_header("Content-Disposition", "attachment", filename=attachment_path.name)
                msg.attach(img_part)
            except Exception:
                pass

        try:
            ctx = ssl.create_default_context()
            raw_msg = msg.as_string()
            try:
                with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=12, context=ctx) as server:
                    server.ehlo()
                    try:
                        server.login(sender, pwd)
                    except smtplib.SMTPServerDisconnected:
                        raise smtplib.SMTPAuthenticationError(
                            535, b"5.7.8 Username and Password not accepted (BadCredentials)"
                        )
                    server.sendmail(sender, recipients, raw_msg)
            except (smtplib.SMTPServerDisconnected, OSError, ssl.SSLError):
                # Tự động dự phòng sang cổng 587 (STARTTLS) nếu mạng Wi-Fi / Firewall chặn cổng 465
                with smtplib.SMTP("smtp.gmail.com", 587, timeout=14) as server:
                    server.ehlo()
                    server.starttls(context=ctx)
                    server.ehlo()
                    try:
                        server.login(sender, pwd)
                    except smtplib.SMTPServerDisconnected:
                        raise smtplib.SMTPAuthenticationError(
                            535, b"5.7.8 Username and Password not accepted (BadCredentials)"
                        )
                    server.sendmail(sender, recipients, raw_msg)

            if self._on_log_email:
                self._on_log_email(recipient_joined, event_type, subject, "SENT", "")
            return {
                "ok": True,
                "recipient": recipient_joined,
                "recipients": recipients,
                "subject": subject,
                "message": f"Đã gửi thông báo tới {recipient_joined}",
            }
        except smtplib.SMTPAuthenticationError:
            err = "Sai Gmail gửi hoặc Mật khẩu ứng dụng (Google yêu cầu App Password 16 ký tự, không phải mật khẩu đăng nhập thường)."
            if self._on_log_email:
                self._on_log_email(recipient_joined, event_type, subject, "FAILED", err[:250])
            raise RuntimeError(err)
        except Exception as exc:
            err = f"Lỗi gửi Gmail SMTP (đã thử cả cổng 465 & 587): {exc}"
            if self._on_log_email:
                self._on_log_email(recipient_joined, event_type, subject, "FAILED", err[:250])
            raise RuntimeError(err)

    def send_email_async(
        self,
        subject: str,
        html_body: str,
        event_type: str,
        attachment_path: Optional[Path] = None,
    ) -> None:
        def _worker() -> None:
            try:
                self.send_email_sync(subject, html_body, event_type=event_type, attachment_path=attachment_path)
            except Exception as exc:
                print(f"[GMAIL] Gửi nền thất bại ({event_type}): {exc}")

        threading.Thread(target=_worker, name=f"gmail-{event_type.lower()}", daemon=True).start()

    def build_report_html(
        self,
        title: str,
        badge_text: str,
        badge_color: str,
        telemetry: Dict[str, Any],
        ai_latest: Optional[Dict[str, Any]],
        recent_logs: List[Dict[str, Any]],
        highlight_note: str = "",
    ) -> str:
        now_str = datetime.now().strftime("%H:%M:%S %d/%m/%Y")
        temp = float(telemetry.get("temp", 0))
        hum = float(telemetry.get("hum", 0))
        soil = int(telemetry.get("soil_pct", 0))
        lux = int(telemetry.get("lux", 0))
        pump_txt = f"ĐANG BẬT (PWM {telemetry.get('pump_pwm', 0)})" if telemetry.get("pump") else "ĐANG TẮT"
        spray_txt = "ĐANG PHUN" if telemetry.get("spray") else "ĐANG TẮT"
        shade_txt = "ĐÓNG (0°)" if str(telemetry.get("shade", "OPEN")).upper() == "CLOSE" else "MỞ (65°)"
        mode_txt = str(telemetry.get("mode", "AUTO"))

        ai_block = ""
        if ai_latest:
            dis = ai_latest.get("disease") or {}
            counts = ai_latest.get("counts") or {}
            ai_block = f"""
            <div style="margin-top:16px;padding:14px;border-radius:10px;background:#f7faf8;border:1px solid #e1eae4;">
              <div style="font-weight:800;font-size:14px;color:#0f2419;margin-bottom:6px;">🧠 Chẩn đoán AI Brain (YOLOv8)</div>
              <div style="font-size:13px;color:#0f2419;font-weight:700;">{ai_latest.get('summary_vi', '')}</div>
              <div style="font-size:12.5px;color:#4a6355;margin-top:4px;">Khuyến nghị: {ai_latest.get('advice_vi', '')}</div>
              <div style="font-size:12px;color:#4a6355;margin-top:8px;">
                • Đang lớn (Vegetative): <b>{counts.get('Vegetative', 0)}</b> &nbsp;|&nbsp;
                Trưởng thành (Harvest): <b>{counts.get('Harvest', 0)}</b> &nbsp;|&nbsp;
                Hư hại (Damaged): <b style="color:#dc2626;">{counts.get('Damaged', 0)}</b><br/>
                • Phân loại bệnh lá: <b>{dis.get('label_vi', 'Chưa quét')}</b>
                {f"({round(float(dis.get('confidence', 0))*100, 1)}%)" if dis else ""}
              </div>
            </div>
            """

        logs_rows = ""
        for lg in recent_logs[:8]:
            t_str = str(lg.get("created_at", ""))[-8:]
            logs_rows += f"""
            <tr>
              <td style="padding:6px 8px;border-bottom:1px solid #e1eae4;font-size:12px;">{t_str}</td>
              <td style="padding:6px 8px;border-bottom:1px solid #e1eae4;font-size:12px;font-weight:700;">{lg.get('device', '')}</td>
              <td style="padding:6px 8px;border-bottom:1px solid #e1eae4;font-size:12px;">{lg.get('action', '')}</td>
              <td style="padding:6px 8px;border-bottom:1px solid #e1eae4;font-size:12px;color:#4a6355;">{lg.get('reason', '')}</td>
            </tr>
            """
        if not logs_rows:
            logs_rows = '<tr><td colspan="4" style="padding:10px;text-align:center;color:#718a7c;font-size:12px;">Chưa có hoạt động nào gần đây.</td></tr>'

        note_html = (
            f'<div style="margin-bottom:14px;padding:12px;border-radius:10px;background:#fef3e2;border:1px solid #f59e0b;color:#92400e;font-size:13px;font-weight:700;">{highlight_note}</div>'
            if highlight_note
            else ""
        )

        return f"""
        <div style="font-family:Arial,Helvetica,sans-serif;background:#f3f6f4;padding:20px;">
          <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:14px;border:1px solid #e1eae4;overflow:hidden;">
            <div style="background:#059669;color:#ffffff;padding:18px 20px;">
              <div style="font-size:18px;font-weight:800;">🌱 AgriSense IoT — Vườn Rau Thông Minh Nhóm 8</div>
              <div style="font-size:12px;opacity:0.9;margin-top:4px;">{title} • {now_str}</div>
            </div>
            <div style="padding:18px 20px;">
              <div style="display:inline-block;padding:4px 12px;border-radius:999px;background:{badge_color};color:#ffffff;font-size:12px;font-weight:800;margin-bottom:14px;">
                {badge_text}
              </div>
              {note_html}
              <table style="width:100%;border-collapse:collapse;font-size:13px;">
                <tr>
                  <td style="padding:8px;background:#f7faf8;border:1px solid #e1eae4;"><b>Nhiệt độ không khí</b></td>
                  <td style="padding:8px;border:1px solid #e1eae4;"><b>{temp:.1f} °C</b></td>
                  <td style="padding:8px;background:#f7faf8;border:1px solid #e1eae4;"><b>Độ ẩm không khí</b></td>
                  <td style="padding:8px;border:1px solid #e1eae4;"><b>{hum:.1f} %</b></td>
                </tr>
                <tr>
                  <td style="padding:8px;background:#f7faf8;border:1px solid #e1eae4;"><b>Độ ẩm đất</b></td>
                  <td style="padding:8px;border:1px solid #e1eae4;"><b>{soil} %</b></td>
                  <td style="padding:8px;background:#f7faf8;border:1px solid #e1eae4;"><b>Ánh sáng</b></td>
                  <td style="padding:8px;border:1px solid #e1eae4;"><b>{lux:,} Lux</b></td>
                </tr>
                <tr>
                  <td style="padding:8px;background:#f7faf8;border:1px solid #e1eae4;"><b>Máy bơm tưới</b></td>
                  <td style="padding:8px;border:1px solid #e1eae4;">{pump_txt}</td>
                  <td style="padding:8px;background:#f7faf8;border:1px solid #e1eae4;"><b>Bơm phun thuốc</b></td>
                  <td style="padding:8px;border:1px solid #e1eae4;">{spray_txt}</td>
                </tr>
                <tr>
                  <td style="padding:8px;background:#f7faf8;border:1px solid #e1eae4;"><b>Mái che MG90S</b></td>
                  <td style="padding:8px;border:1px solid #e1eae4;">{shade_txt}</td>
                  <td style="padding:8px;background:#f7faf8;border:1px solid #e1eae4;"><b>Chế độ vận hành</b></td>
                  <td style="padding:8px;border:1px solid #e1eae4;"><b>{mode_txt}</b></td>
                </tr>
              </table>

              {ai_block}

              <div style="margin-top:16px;">
                <div style="font-weight:800;font-size:14px;color:#0f2419;margin-bottom:8px;">📜 Hoạt động hệ thống gần nhất</div>
                <table style="width:100%;border-collapse:collapse;">
                  <thead>
                    <tr style="background:#f7faf8;text-align:left;">
                      <th style="padding:6px 8px;font-size:11.5px;border-bottom:1px solid #c5d8cc;">Giờ</th>
                      <th style="padding:6px 8px;font-size:11.5px;border-bottom:1px solid #c5d8cc;">Thiết bị</th>
                      <th style="padding:6px 8px;font-size:11.5px;border-bottom:1px solid #c5d8cc;">Lệnh</th>
                      <th style="padding:6px 8px;font-size:11.5px;border-bottom:1px solid #c5d8cc;">Chi tiết</th>
                    </tr>
                  </thead>
                  <tbody>{logs_rows}</tbody>
                </table>
              </div>
            </div>
            <div style="padding:12px 20px;background:#f7faf8;border-top:1px solid #e1eae4;font-size:11.5px;color:#718a7c;">
              Email tự động từ hệ thống giám sát vườn thông minh ESP32-S3 + AI Brain (Nhóm 8).
            </div>
          </div>
        </div>
        """

    def maybe_notify_ai_alert(
        self,
        ai_result: Dict[str, Any],
        telemetry: Dict[str, Any],
        recent_logs: List[Dict[str, Any]],
    ) -> None:
        with self._lock:
            if not (self._cfg["enabled"] and self._cfg["notify_ai_disease"]):
                return
            if not (self._cfg["sender_email"] and self._cfg["app_password"] and self._cfg.get("recipient_emails")):
                return
        if ai_result.get("led_status") != "RED":
            return
        if not self._can_send_cooldown("ai_disease"):
            return

        attach: Optional[Path] = None
        ann_url = ai_result.get("annotated_url")
        if ann_url:
            fname = Path(str(ann_url)).name
            cand = self.captures_dir / fname
            if cand.exists():
                attach = cand

        subject = "[AgriSense AI] Cảnh báo sâu bệnh / hư hại trên vườn xà lách!"
        html = self.build_report_html(
            title="Cảnh báo khẩn từ AI Brain YOLOv8",
            badge_text="CẢNH BÁO SÂU BỆNH / HƯ HẠI",
            badge_color="#dc2626",
            telemetry=telemetry,
            ai_latest=ai_result,
            recent_logs=recent_logs,
            highlight_note=ai_result.get("summary_vi", "AI phát hiện vùng lá hư hại trên vườn."),
        )
        self.send_email_async(subject, html, event_type="AI_ALERT", attachment_path=attach)

    def maybe_notify_sensor_warn(
        self,
        telemetry: Dict[str, Any],
        ai_latest: Optional[Dict[str, Any]],
        recent_logs: List[Dict[str, Any]],
    ) -> None:
        with self._lock:
            if not (self._cfg["enabled"] and self._cfg["notify_sensor_warn"]):
                return
            if not (self._cfg["sender_email"] and self._cfg["app_password"] and self._cfg.get("recipient_emails")):
                return

        aht_ok = bool(telemetry.get("aht", 1))
        bh_ok = bool(telemetry.get("bh", 1))
        temp = float(telemetry.get("temp", 0))
        lux = int(telemetry.get("lux", 0))
        soil_raw = telemetry.get("soil_pct")
        soil = int(soil_raw) if soil_raw is not None else 60
        locked = bool(telemetry.get("all_off")) or str(telemetry.get("mode", "")) == "ALL_OFF"

        reasons = []
        key = ""
        if locked:
            reasons.append("Hệ thống đang ở trạng thái DỪNG KHẨN CẤP (ALL_OFF).")
            key = "sensor_alloff"
        elif aht_ok and temp >= 31.0:
            reasons.append(f"Nhiệt độ sân thượng vượt ngưỡng nắng nóng ({temp:.1f}°C >= 31°C) — đóng mái che 0°.")
            key = "sensor_hot"
        elif bh_ok and lux >= 35000:
            reasons.append(f"Ánh sáng nắng gắt ({lux:,} lx >= 35.000 lx) — đóng mái che 0°.")
            key = "sensor_bright"
        elif soil < 55:
            reasons.append(f"Độ ẩm đất dưới ngưỡng tưới ({soil}% < 55%), cần tưới nước.")
            key = "sensor_dry"

        if not reasons or not self._can_send_cooldown(key):
            return

        subject = f"[AgriSense] Cảnh báo môi trường vườn rau ({reasons[0][:48]})"
        html = self.build_report_html(
            title="Cảnh báo thông số môi trường vườn rau",
            badge_text="CẢNH BÁO CẢM BIẾN",
            badge_color="#d97706",
            telemetry=telemetry,
            ai_latest=ai_latest,
            recent_logs=recent_logs,
            highlight_note=" ".join(reasons),
        )
        self.send_email_async(subject, html, event_type="SENSOR_WARN")

    def maybe_notify_action(
        self,
        device: str,
        action: str,
        reason: str,
        telemetry: Dict[str, Any],
        ai_latest: Optional[Dict[str, Any]],
        recent_logs: List[Dict[str, Any]],
    ) -> None:
        with self._lock:
            if not (self._cfg["enabled"] and self._cfg["notify_actions"]):
                return
            if not (self._cfg["sender_email"] and self._cfg["app_password"] and self._cfg.get("recipient_emails")):
                return

        if not self._can_send_cooldown(f"action_{device}_{action}"):
            return

        subject = f"[AgriSense] Hoạt động thiết bị: {device} -> {action}"
        html = self.build_report_html(
            title="Thông báo hoạt động hệ thống",
            badge_text=f"{device} • {action}",
            badge_color="#0284c7",
            telemetry=telemetry,
            ai_latest=ai_latest,
            recent_logs=recent_logs,
            highlight_note=f"Thiết bị {device} vừa thực hiện lệnh {action}: {reason}",
        )
        self.send_email_async(subject, html, event_type="SYSTEM_ACTION")
