from __future__ import annotations

import base64
import json
import os
import threading
import time
from collections import Counter
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

import cv2
import numpy as np

from app.config import BACKEND_DIR, PROJECT_ROOT, Settings

AI_BRAIN_DIR = PROJECT_ROOT / "AI brain"
os.environ.setdefault("YOLO_CONFIG_DIR", str(AI_BRAIN_DIR / ".ultralytics"))

CLASS_META: Dict[str, Dict[str, Any]] = {
    "Damaged": {"vi": "Hư hại / Sâu bệnh / Héo úa", "color": (38, 38, 220)},
    "Harvest": {"vi": "Xà lách trưởng thành (Khỏe mạnh)", "color": (6, 150, 217)},
    "Vegetative": {"vi": "Xà lách non đang phát triển (Khỏe mạnh)", "color": (105, 150, 5)},
}

DISEASE_META: Dict[str, Dict[str, str]] = {
    "Bacterial": {
        "vi": "Nhiễm khuẩn lá (Bacterial)",
        "advice": "Tách lá nhiễm khuẩn, hạn chế tưới ướt mặt lá và phun chế phẩm sinh học.",
    },
    "fungal": {
        "vi": "Bệnh nấm lá (Fungal)",
        "advice": "Mở thoáng mái che khi nắng dịu, giữ ẩm đất vừa phải và phun phòng nấm sinh học.",
    },
    "healthy": {
        "vi": "Lá khỏe mạnh (Healthy)",
        "advice": "Duy trì độ ẩm đất 65–75% và theo dõi định kỳ qua camera.",
    },
}


class AiBrainManager:
    """Bộ não AI YOLOv8 (Detection + Disease Classification) hiệu suất cao, không chặn luồng chính."""

    def __init__(
        self,
        settings: Settings,
        get_camera_frame: Callable[[], Optional[np.ndarray]],
        on_ai_danger: Optional[Callable[[Dict[str, Any]], None]] = None,
    ) -> None:
        self.settings = settings
        self.ai_dir = AI_BRAIN_DIR
        self.det_weights = self.ai_dir / "models" / "lettuce_best.pt"
        self.cls_weights = self.ai_dir / "models" / "lettuce_disease_cls_best.pt"
        self.captures_dir = Path(BACKEND_DIR) / "captures"
        self.captures_dir.mkdir(parents=True, exist_ok=True)

        self._get_camera_frame = get_camera_frame
        self._on_ai_danger = on_ai_danger

        self._load_lock = threading.Lock()
        self._infer_lock = threading.Lock()
        self._state_lock = threading.Lock()

        self._det_model: Any = None
        self._cls_model: Any = None
        self._torch: Any = None
        self._loading = False
        self._loaded = False
        self._load_error: Optional[str] = None
        self._device = "cpu"

        # Cấu hình chạy AI an toàn, không chiếm 100% CPU
        self._auto_scan = False
        self._overlay_enabled = True
        self._auto_spray = False
        self._interval_sec = 3.0
        self._conf = 0.25

        # Cache kết quả mới nhất để vẽ overlay < 0.5ms trên luồng MJPEG
        self._latest_result: Optional[Dict[str, Any]] = None
        self._latest_boxes: List[Dict[str, Any]] = []
        self._latest_frame_shape: tuple[int, int] = (480, 640)
        self._latest_ts: float = 0.0
        self._consecutive_danger = 0
        self._last_auto_spray_ts: float = 0.0
        self._total_scans = 0

        self._stop_event = threading.Event()
        self._worker: Optional[threading.Thread] = None

        self._metrics = self._read_training_metrics()

    def _read_training_metrics(self) -> Dict[str, Any]:
        out: Dict[str, Any] = {"detection": None, "disease_cls": None}
        det_m = self.ai_dir / "models" / "metrics.json"
        cls_m = self.ai_dir / "models" / "disease_cls_metrics.json"
        try:
            if det_m.exists():
                out["detection"] = json.loads(det_m.read_text(encoding="utf-8"))
        except Exception:
            pass
        try:
            if cls_m.exists():
                out["disease_cls"] = json.loads(cls_m.read_text(encoding="utf-8"))
        except Exception:
            pass
        return out

    def start(self) -> None:
        self._stop_event.clear()
        self._worker = threading.Thread(target=self._auto_scan_loop, name="ai-brain-worker", daemon=True)
        self._worker.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._worker and self._worker.is_alive():
            self._worker.join(timeout=1.5)

    def _ensure_models_loaded(self) -> bool:
        if self._loaded:
            return True
        with self._load_lock:
            if self._loaded:
                return True
            self._loading = True
            self._load_error = None
            try:
                import torch
                from ultralytics import YOLO

                # Giới hạn số luồng CPU cho PyTorch để FastAPI / Serial / OpenCV luôn phản hồi tức thì
                cpu_cnt = os.cpu_count() or 4
                torch.set_num_threads(min(4, max(1, cpu_cnt // 2)))
                self._torch = torch
                self._device = "0" if torch.cuda.is_available() else "cpu"

                if not self.det_weights.exists():
                    raise FileNotFoundError(f"Không tìm thấy model detection: {self.det_weights}")
                self._det_model = YOLO(str(self.det_weights))

                if self.cls_weights.exists():
                    self._cls_model = YOLO(str(self.cls_weights))

                self._loaded = True
                print(
                    f"[AI BRAIN] Đã nạp xong YOLOv8 ({self._device}) • "
                    f"Detection={self.det_weights.name}, DiseaseCls={self.cls_weights.name if self._cls_model else 'OFF'}"
                )
                return True
            except Exception as exc:
                self._load_error = str(exc)
                print(f"[AI BRAIN] Không thể nạp model: {exc}")
                return False
            finally:
                self._loading = False

    def warmup_async(self) -> None:
        if self._loaded or self._loading:
            return
        threading.Thread(target=self._ensure_models_loaded, name="ai-brain-warmup", daemon=True).start()

    def get_status(self) -> Dict[str, Any]:
        with self._state_lock:
            return {
                "ready": self._loaded,
                "loading": self._loading,
                "error": self._load_error,
                "device": self._device,
                "weights_present": {
                    "detection": self.det_weights.exists(),
                    "disease_cls": self.cls_weights.exists(),
                },
                "config": {
                    "auto_scan": self._auto_scan,
                    "overlay": self._overlay_enabled,
                    "auto_spray": self._auto_spray,
                    "interval_sec": self._interval_sec,
                    "conf": self._conf,
                },
                "total_scans": self._total_scans,
                "metrics": self._metrics,
                "latest": self._latest_result,
            }

    def update_config(
        self,
        auto_scan: Optional[bool] = None,
        overlay: Optional[bool] = None,
        auto_spray: Optional[bool] = None,
        interval_sec: Optional[float] = None,
        conf: Optional[float] = None,
    ) -> Dict[str, Any]:
        with self._state_lock:
            if auto_scan is not None:
                self._auto_scan = bool(auto_scan)
            if overlay is not None:
                self._overlay_enabled = bool(overlay)
            if auto_spray is not None:
                self._auto_spray = bool(auto_spray)
            if interval_sec is not None:
                self._interval_sec = float(max(1.5, min(30.0, interval_sec)))
            if conf is not None:
                self._conf = float(max(0.1, min(0.9, conf)))
        if self._auto_scan and not self._loaded:
            self.warmup_async()
        return self.get_status()

    def draw_overlay_fast(self, frame: np.ndarray) -> np.ndarray:
        """Vẽ khung AI đã cache lên frame MJPEG (< 0.5ms), KHÔNG chạy suy luận trên luồng video."""
        with self._state_lock:
            if not self._overlay_enabled or not self._latest_boxes:
                return frame
            if (time.time() - self._latest_ts) > max(12.0, self._interval_sec * 3.5):
                return frame
            boxes = list(self._latest_boxes)
            latest = self._latest_result

        out = frame.copy()
        h, w = out.shape[:2]
        for b in boxes:
            nx1, ny1, nx2, ny2 = b["bbox_norm"]
            x1, y1 = int(nx1 * w), int(ny1 * h)
            x2, y2 = int(nx2 * w), int(ny2 * h)
            name = b["class"]
            score = b["confidence"]
            color = CLASS_META.get(name, {}).get("color", (255, 255, 255))
            cv2.rectangle(out, (x1, y1), (x2, y2), color, 2)
            label = f"{name} {score * 100:.0f}%"
            (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.55, 2)
            ty = max(th + 8, y1)
            cv2.rectangle(out, (x1, ty - th - 8), (x1 + tw + 10, ty), color, -1)
            cv2.putText(out, label, (x1 + 5, ty - 4), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 2)

        if latest and latest.get("disease"):
            dis = latest["disease"]
            badge = f"AI: {dis['label']} ({dis['confidence'] * 100:.0f}%)"
            badge_color = (38, 38, 220) if latest.get("led_status") == "RED" else (105, 150, 5)
            cv2.rectangle(out, (10, 10), (265, 36), badge_color, -1)
            cv2.putText(out, badge, (18, 28), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 2)

        return out

    def analyze_bgr(
        self,
        frame: np.ndarray,
        conf: Optional[float] = None,
        save_annotated: bool = False,
        source_label: str = "camera",
    ) -> Dict[str, Any]:
        if frame is None or frame.size == 0:
            raise ValueError("Khung hình trống hoặc không hợp lệ")

        if not self._ensure_models_loaded():
            raise RuntimeError(self._load_error or "Model AI chưa sẵn sàng")

        use_conf = float(conf if conf is not None else self._conf)
        t0 = time.perf_counter()

        with self._infer_lock:
            with self._torch.inference_mode():
                # 1. Object Detection (lettuce_best.pt, imgsz=512)
                det_results = self._det_model.predict(
                    source=frame,
                    imgsz=512,
                    conf=use_conf,
                    device=self._device,
                    verbose=False,
                )
                det_res = det_results[0]

                h, w = frame.shape[:2]
                counts: Counter[str] = Counter()
                detections: List[Dict[str, Any]] = []
                best_crop_box = None
                best_crop_priority = (-1, -1.0)

                if det_res.boxes is not None:
                    for box in det_res.boxes:
                        cls_id = int(box.cls[0])
                        name = str(self._det_model.names[cls_id])
                        score = float(box.conf[0])
                        x1, y1, x2, y2 = [int(v) for v in box.xyxy[0].tolist()]
                        x1, y1 = max(0, x1), max(0, y1)
                        x2, y2 = min(w - 1, x2), min(h - 1, y2)
                        counts[name] += 1
                        det_item = {
                            "class": name,
                            "label_vi": CLASS_META.get(name, {}).get("vi", name),
                            "confidence": round(score, 4),
                            "bbox_xyxy": [x1, y1, x2, y2],
                            "bbox_norm": [
                                round(x1 / max(1, w), 4),
                                round(y1 / max(1, h), 4),
                                round(x2 / max(1, w), 4),
                                round(y2 / max(1, h), 4),
                            ],
                        }
                        detections.append(det_item)
                        # Ưu tiên crop vùng Damaged hoặc cây xà lách tin cậy nhất để phân loại bệnh lá
                        prio = (1 if name == "Damaged" else 0, score)
                        if prio > best_crop_priority and (x2 - x1) >= 24 and (y2 - y1) >= 24:
                            best_crop_priority = prio
                            best_crop_box = (x1, y1, x2, y2)

                # 2. Disease Classification (lettuce_disease_cls_best.pt, imgsz=224)
                disease_info: Optional[Dict[str, Any]] = None
                if self._cls_model is not None:
                    crop = frame
                    if best_crop_box is not None:
                        x1, y1, x2, y2 = best_crop_box
                        crop = frame[y1:y2, x1:x2]
                    cls_results = self._cls_model.predict(
                        source=crop,
                        imgsz=224,
                        device=self._device,
                        verbose=False,
                    )
                    cls_res = cls_results[0]
                    if cls_res.probs is not None:
                        top_idx = int(cls_res.probs.top1)
                        top_conf = float(cls_res.probs.top1conf)
                        top_name = str(self._cls_model.names[top_idx])
                        probs_map = {
                            str(self._cls_model.names[i]): round(float(p), 4)
                            for i, p in enumerate(cls_res.probs.data.tolist())
                        }
                        meta = DISEASE_META.get(top_name, {"vi": top_name, "advice": ""})
                        disease_info = {
                            "label": top_name,
                            "label_vi": meta["vi"],
                            "advice_vi": meta["advice"],
                            "confidence": round(top_conf, 4),
                            "probs": probs_map,
                        }

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)

        has_damage = counts["Damaged"] > 0
        disease_danger = bool(
            disease_info
            and disease_info["label"] in ("Bacterial", "fungal")
            and disease_info["confidence"] >= 0.65
            and (len(detections) > 0 or source_label == "upload")
        )
        is_danger = has_damage or disease_danger
        led_status = "RED" if is_danger else ("GREEN" if detections or (disease_info and disease_info["label"] == "healthy") else "YELLOW")

        if has_damage and disease_danger and disease_info:
            summary_vi = (
                f"Cảnh báo cao: Phát hiện {counts['Damaged']} vùng xà lách hư hại và dấu hiệu "
                f"{disease_info['label_vi']} ({disease_info['confidence'] * 100:.0f}%)."
            )
            advice_vi = disease_info["advice_vi"] or "Kiểm tra luống rau và cân nhắc phun chế phẩm sinh học 5 giây."
        elif has_damage:
            summary_vi = f"Cảnh báo: Phát hiện {counts['Damaged']} vùng/cây xà lách bị hư hại (sâu bệnh/héo úa)."
            advice_vi = "Kiểm tra mặt dưới lá, tỉa lá héo hoặc phun chế phẩm sinh học 5 giây."
        elif disease_danger and disease_info:
            summary_vi = f"Phát hiện nguy cơ {disease_info['label_vi']} ({disease_info['confidence'] * 100:.0f}%)."
            advice_vi = disease_info["advice_vi"]
        elif detections:
            summary_vi = (
                f"Xà lách khỏe mạnh ({counts['Vegetative']} cây đang sinh trưởng, "
                f"{counts['Harvest']} cây trưởng thành)."
            )
            advice_vi = "Cây phát triển tốt. Duy trì độ ẩm đất 65–75% và theo dõi định kỳ."
        else:
            summary_vi = "Chưa nhận diện rõ cây xà lách trong khung hình (đưa camera gần luống rau hơn)."
            advice_vi = "Điều chỉnh góc camera hướng trực tiếp vào tán lá xà lách và đủ ánh sáng."

        annotated_url: Optional[str] = None
        if save_annotated:
            vis = frame.copy()
            for det in detections:
                x1, y1, x2, y2 = det["bbox_xyxy"]
                color = CLASS_META.get(det["class"], {}).get("color", (255, 255, 255))
                cv2.rectangle(vis, (x1, y1), (x2, y2), color, 2)
                cv2.putText(
                    vis,
                    f"{det['class']} {det['confidence'] * 100:.0f}%",
                    (x1, max(20, y1 - 6)),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.58,
                    color,
                    2,
                )
            fname = f"ai_{datetime.now().strftime('%Y%m%d_%H%M%S_%f')}.jpg"
            target = self.captures_dir / fname
            cv2.imwrite(str(target), vis, [int(cv2.IMWRITE_JPEG_QUALITY), 86])
            annotated_url = f"/captures/{fname}"

        result = {
            "analyzed_at": datetime.now().isoformat(),
            "source": source_label,
            "inference_ms": elapsed_ms,
            "image_size": [w, h],
            "counts": {
                "Damaged": int(counts["Damaged"]),
                "Harvest": int(counts["Harvest"]),
                "Vegetative": int(counts["Vegetative"]),
            },
            "total_objects": len(detections),
            "detections": detections,
            "disease": disease_info,
            "has_damage": has_damage,
            "has_disease": disease_danger,
            "led_status": led_status,
            "send_gmail_alert": is_danger,
            "summary_vi": summary_vi,
            "advice_vi": advice_vi,
            "annotated_url": annotated_url,
        }

        with self._state_lock:
            self._latest_result = result
            self._latest_boxes = detections
            self._latest_frame_shape = (h, w)
            self._latest_ts = time.time()
            self._total_scans += 1
            if is_danger:
                self._consecutive_danger += 1
            else:
                self._consecutive_danger = 0
            should_trigger_auto_spray = (
                self._auto_spray
                and is_danger
                and self._consecutive_danger >= 2
                and (time.time() - self._last_auto_spray_ts) >= 120.0
            )
            if should_trigger_auto_spray:
                self._last_auto_spray_ts = time.time()

        if should_trigger_auto_spray and self._on_ai_danger is not None:
            try:
                self._on_ai_danger(result)
            except Exception:
                pass

        return result

    def analyze_image_bytes(self, raw_bytes: bytes, conf: Optional[float] = None, save_annotated: bool = True) -> Dict[str, Any]:
        arr = np.frombuffer(raw_bytes, dtype=np.uint8)
        frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if frame is None:
            raise ValueError("Không giải mã được file ảnh gửi lên")
        return self.analyze_bgr(frame, conf=conf, save_annotated=save_annotated, source_label="upload")

    def analyze_base64_image(self, data_uri: str, conf: Optional[float] = None, save_annotated: bool = False) -> Dict[str, Any]:
        raw_b64 = data_uri.split(",", 1)[1] if "," in data_uri else data_uri
        raw_bytes = base64.b64decode(raw_b64)
        return self.analyze_image_bytes(raw_bytes, conf=conf, save_annotated=save_annotated)

    def _auto_scan_loop(self) -> None:
        while not self._stop_event.is_set():
            with self._state_lock:
                enabled = self._auto_scan
                wait_s = self._interval_sec
            if not enabled:
                self._stop_event.wait(0.6)
                continue

            frame = self._get_camera_frame()
            if frame is not None:
                try:
                    self.analyze_bgr(frame, save_annotated=False, source_label="auto_camera")
                except Exception:
                    pass
            self._stop_event.wait(wait_s)
