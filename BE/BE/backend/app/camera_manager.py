from __future__ import annotations

import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

import cv2
import numpy as np

from app.config import BACKEND_DIR, Settings


class CameraManager:
    """Quản lý USB Webcam bằng OpenCV cho các endpoint /api/camera/*."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.camera_index: int = int(settings.camera_index)
        self.captures_dir = Path(BACKEND_DIR) / "captures"
        self.captures_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._cap: Optional[cv2.VideoCapture] = None
        self._available: bool = False
        self._source: str = "unavailable"
        self._last_frame: Optional[np.ndarray] = None
        self._last_frame_ts: float = 0.0
        self._refresh_availability(auto_probe=True)

    def _open_capture(self, index: int) -> Optional[cv2.VideoCapture]:
        preferred = str(self.settings.camera_backend).lower()
        backends: List[int] = []
        if preferred == "dshow":
            backends.append(cv2.CAP_DSHOW)
        elif preferred == "msmf":
            backends.append(cv2.CAP_MSMF)
        for b in (cv2.CAP_DSHOW, cv2.CAP_MSMF, cv2.CAP_ANY):
            if b not in backends:
                backends.append(b)

        for backend in backends:
            cap = cv2.VideoCapture(index, backend)
            if not cap.isOpened():
                cap.release()
                continue
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
            ok, _ = cap.read()
            if ok:
                return cap
            cap.release()
        return None

    def _refresh_availability(self, auto_probe: bool = False) -> None:
        with self._lock:
            if self._cap is not None and self._cap.isOpened():
                self._available = True
                self._source = "webcam"
                return
            candidates = [self.camera_index]
            if auto_probe:
                for idx in (0, 1):
                    if idx not in candidates:
                        candidates.append(idx)
            for idx in candidates:
                cap = self._open_capture(idx)
                if cap is not None:
                    self._cap = cap
                    self.camera_index = idx
                    self._available = True
                    self._source = "webcam"
                    return
            if self.settings.camera_simulate_if_missing:
                self._available = True
                self._source = "simulator"
            else:
                self._available = False
                self._source = "unavailable"

    def select_camera(self, index: int) -> Dict[str, Any]:
        with self._lock:
            if self._cap is not None:
                try:
                    self._cap.release()
                except Exception:
                    pass
                self._cap = None
            self.camera_index = int(index)
            cap = self._open_capture(self.camera_index)
            if cap is not None:
                self._cap = cap
                self._available = True
                self._source = "webcam"
            elif self.settings.camera_simulate_if_missing:
                self._available = True
                self._source = "simulator"
            else:
                self._available = False
                self._source = "unavailable"
        return {
            "available": self._available,
            "source": self._source,
            "camera_index": self.camera_index,
        }

    def close(self) -> None:
        with self._lock:
            if self._cap is not None:
                try:
                    self._cap.release()
                except Exception:
                    pass
                self._cap = None

    def get_status(self) -> Dict[str, Any]:
        if not self._available:
            self._refresh_availability()
        return {
            "available": self._available,
            "source": self._source,
            "camera_index": self.camera_index,
        }

    def list_devices(self, max_index: int = 3) -> List[Dict[str, Any]]:
        devices: List[Dict[str, Any]] = []
        with self._lock:
            for idx in range(max_index + 1):
                if self._cap is not None and self._cap.isOpened() and idx == self.camera_index:
                    w = int(self._cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 640)
                    h = int(self._cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 480)
                    devices.append({"index": idx, "available": True, "width": w, "height": h})
                    continue
                cap = self._open_capture(idx)
                if cap is not None:
                    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 640)
                    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 480)
                    devices.append({"index": idx, "available": True, "width": w, "height": h})
                    cap.release()
        return devices

    def _build_simulated_jpeg(self) -> bytes:
        img = np.zeros((360, 640, 3), dtype=np.uint8)
        img[:] = (22, 42, 28)
        ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        cv2.putText(img, "Smart Terrace Garden - Camera Simulator", (36, 150), cv2.FONT_HERSHEY_SIMPLEX, 0.85, (140, 240, 180), 2)
        cv2.putText(img, f"Time: {ts}", (36, 200), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (220, 245, 230), 2)
        ok, enc = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
        return enc.tobytes() if ok else b""

    def read_bgr_frame(self) -> Optional[np.ndarray]:
        with self._lock:
            if self._cap is not None and self._cap.isOpened():
                ok, frame = self._cap.read()
                if ok and frame is not None:
                    self._available = True
                    self._source = "webcam"
                    self._last_frame = frame
                    self._last_frame_ts = time.time()
                    return frame
                try:
                    self._cap.release()
                except Exception:
                    pass
                self._cap = None
        return None

    def get_latest_bgr(self, max_age_sec: float = 1.0) -> Optional[np.ndarray]:
        if self._last_frame is not None and (time.time() - self._last_frame_ts) <= max_age_sec:
            return self._last_frame.copy()
        frame = self.read_bgr_frame()
        return frame.copy() if frame is not None else None

    def read_jpeg(self, overlay_fn=None) -> Optional[bytes]:
        frame = self.read_bgr_frame()
        if frame is not None:
            if overlay_fn is not None:
                try:
                    frame = overlay_fn(frame)
                except Exception:
                    pass
            enc_ok, enc = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 82])
            if enc_ok:
                return enc.tobytes()

        if self.settings.camera_simulate_if_missing:
            self._available = True
            self._source = "simulator"
            return self._build_simulated_jpeg()

        self._available = False
        self._source = "unavailable"
        return None

    def capture_to_disk(self) -> Optional[Dict[str, Any]]:
        jpeg = self.read_jpeg()
        if not jpeg:
            return None
        now = datetime.now()
        filename = f"garden_{now.strftime('%Y%m%d_%H%M%S_%f')}.jpg"
        target = self.captures_dir / filename
        target.write_bytes(jpeg)
        return {
            "filename": filename,
            "url": f"/captures/{filename}",
            "captured_at": now.isoformat(),
            "source": self._source if self._source in ("webcam", "simulator") else "simulator",
        }

    def mjpeg_stream(self, fps: float = 10.0, overlay_fn=None):
        delay = max(0.03, 1.0 / max(1.0, min(30.0, fps)))
        while True:
            jpeg = self.read_jpeg(overlay_fn=overlay_fn)
            if jpeg is None:
                break
            yield (
                b"--frame\r\n"
                b"Content-Type: image/jpeg\r\n\r\n" + jpeg + b"\r\n"
            )
            time.sleep(delay)
