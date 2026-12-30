from __future__ import annotations

import base64
import json
import threading
import time
import uuid
from typing import Any, Callable, Dict, Optional

import cv2
import numpy as np
import paho.mqtt.client as mqtt

from app.config import Settings


class MqttBridge:
    """Cầu nối MQTT giữa Backend FastAPI (ESP32-S3 + Camera + DB) và App Mobile qua broker.emqx.io."""

    def __init__(
        self,
        settings: Settings,
        on_command: Callable[[Dict[str, Any]], Dict[str, Any]],
        get_status_payload: Callable[[], Dict[str, Any]],
        get_history_payload: Callable[[], Dict[str, Any]],
        get_camera_frame: Callable[[], Optional[Dict[str, Any]]],
    ) -> None:
        self.settings = settings
        self.enabled = bool(settings.mqtt_enabled)
        self.broker = settings.mqtt_broker
        self.port = int(settings.mqtt_port)
        self.prefix = settings.mqtt_topic_prefix.strip("/")
        self._on_command = on_command
        self._get_status_payload = get_status_payload
        self._get_history_payload = get_history_payload
        self._get_camera_frame = get_camera_frame

        self.topic_status = f"{self.prefix}/status"
        self.topic_history = f"{self.prefix}/history"
        self.topic_camera = f"{self.prefix}/camera"
        self.topic_cmd = f"{self.prefix}/cmd"
        self.topic_ack = f"{self.prefix}/ack"
        self.topic_auth = f"{self.prefix}/auth"

        self._client: Optional[mqtt.Client] = None
        self._connected = False
        self._stop_event = threading.Event()
        self._bg_thread: Optional[threading.Thread] = None
        self._last_status_pub = 0.0
        self._last_history_pub = 0.0
        self._last_cam_pub = 0.0
        self._lock = threading.Lock()

    @property
    def connected(self) -> bool:
        return self._connected

    def start(self) -> None:
        if not self.enabled:
            return
        self._stop_event.clear()
        client_id = f"agrisense-be-{uuid.uuid4().hex[:8]}"
        client = mqtt.Client(
            callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
            client_id=client_id,
            protocol=mqtt.MQTTv311,
        )
        client.on_connect = self._handle_connect
        client.on_disconnect = self._handle_disconnect
        client.on_message = self._handle_message
        client.reconnect_delay_set(min_delay=1, max_delay=15)
        self._client = client

        try:
            client.connect_async(self.broker, self.port, keepalive=30)
            client.loop_start()
        except Exception as exc:
            print(f"[MQTT] Lỗi khởi động kết nối {self.broker}:{self.port}: {exc}")

        self._bg_thread = threading.Thread(target=self._heartbeat_loop, daemon=True)
        self._bg_thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._client is not None:
            try:
                self._client.loop_stop()
                self._client.disconnect()
            except Exception:
                pass
            self._client = None
        self._connected = False

    def _handle_connect(self, client: mqtt.Client, _userdata: Any, _flags: Any, reason_code: Any, _props: Any = None) -> None:
        if reason_code == 0:
            self._connected = True
            print(f"[MQTT] Đã kết nối {self.broker}:{self.port} • Prefix: {self.prefix}")
            client.subscribe(self.topic_cmd, qos=0)
            self.publish_status(force=True)
            self.publish_history(force=True)
        else:
            self._connected = False
            print(f"[MQTT] Kết nối bị từ chối (code={reason_code})")

    def _handle_disconnect(self, _client: mqtt.Client, _userdata: Any, _flags: Any, _reason_code: Any, _props: Any = None) -> None:
        self._connected = False

    def _handle_message(self, _client: mqtt.Client, _userdata: Any, msg: mqtt.MQTTMessage) -> None:
        try:
            raw = msg.payload.decode("utf-8", errors="ignore").strip()
            if not raw:
                return
            try:
                payload = json.loads(raw)
                if not isinstance(payload, dict):
                    payload = {"cmd": str(payload)}
            except Exception:
                payload = {"cmd": raw}

            cmd = str(payload.get("cmd", "")).strip()
            if not cmd:
                return

            if cmd == "SYNC":
                self.publish_status(force=True)
                self.publish_history(force=True)
                return

            if cmd == "CAMERA_SNAP":
                self.publish_camera_frame()
                return

            res = self._on_command(payload)
            if cmd.upper() in ("AUTH_LOGIN", "AUTH_REGISTER"):
                self._publish_json(self.topic_auth, res, retain=False)
                return

            self._publish_json(self.topic_ack, res, retain=False)
            self.publish_status(force=True)
            if cmd not in ("PING", "CAMERA_SNAP"):
                self.publish_history(force=True)
        except Exception as exc:
            self._publish_json(
                self.topic_ack,
                {"ok": False, "cmd": "", "message": f"Lỗi xử lý lệnh MQTT: {exc}", "ts": time.time()},
                retain=False,
            )

    def _publish_json(self, topic: str, obj: Dict[str, Any], retain: bool = False) -> None:
        if not self._connected or self._client is None:
            return
        try:
            data = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
            self._client.publish(topic, data, qos=0, retain=retain)
        except Exception:
            pass

    def publish_status(self, force: bool = False) -> None:
        if not self._connected:
            return
        now = time.time()
        with self._lock:
            if not force and (now - self._last_status_pub) < 1.0:
                return
            self._last_status_pub = now
        try:
            payload = self._get_status_payload()
            self._publish_json(self.topic_status, payload, retain=True)
        except Exception:
            pass

    def publish_history(self, force: bool = False) -> None:
        if not self._connected:
            return
        now = time.time()
        with self._lock:
            if not force and (now - self._last_history_pub) < 10.0:
                return
            self._last_history_pub = now
        try:
            payload = self._get_history_payload()
            self._publish_json(self.topic_history, payload, retain=True)
        except Exception:
            pass

    def publish_camera_frame(self) -> None:
        if not self._connected:
            return
        now = time.time()
        with self._lock:
            if (now - self._last_cam_pub) < 0.7:
                return
            self._last_cam_pub = now
        try:
            frame_info = self._get_camera_frame()
            if frame_info:
                self._publish_json(self.topic_camera, frame_info, retain=False)
        except Exception:
            pass

    def _heartbeat_loop(self) -> None:
        while not self._stop_event.wait(3.0):
            if self._connected:
                self.publish_status(force=False)
                self.publish_history(force=False)


def compress_jpeg_for_mqtt(raw_jpeg: bytes, max_width: int = 384, quality: int = 55) -> Optional[str]:
    """Thu nhỏ khung hình xuống ~12-18KB để truyền mượt qua MQTT WebSocket lên điện thoại."""
    try:
        arr = np.frombuffer(raw_jpeg, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if img is None:
            return None
        h, w = img.shape[:2]
        if w > max_width:
            scale = max_width / float(w)
            img = cv2.resize(img, (max_width, max(1, int(h * scale))), interpolation=cv2.INTER_AREA)
        ok, enc = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
        if not ok:
            return None
        b64 = base64.b64encode(enc.tobytes()).decode("ascii")
        return f"data:image/jpeg;base64,{b64}"
    except Exception:
        return None
