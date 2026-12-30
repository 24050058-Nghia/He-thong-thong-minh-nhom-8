from __future__ import annotations

import base64
import os
import threading
import time
from collections import deque
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Deque, Dict, Optional, Tuple

import cv2
import numpy as np

from app.config import BACKEND_DIR, PROJECT_ROOT

AI_BRAIN_DIR = PROJECT_ROOT / "AI brain"
os.environ.setdefault("YOLO_CONFIG_DIR", str(AI_BRAIN_DIR / ".ultralytics"))

SENSITIVITY_PRESETS: Dict[str, Dict[str, float]] = {
    "high": {"rain_threshold": 0.45, "clear_threshold": 0.30},
    "normal": {"rain_threshold": 0.55, "clear_threshold": 0.38},
    "strict": {"rain_threshold": 0.66, "clear_threshold": 0.44},
}


def _clamp01(v: float) -> float:
    return float(max(0.0, min(1.0, v)))


def _build_slanted_kernels(length: int = 15) -> list[np.ndarray]:
    """Tạo 7 kernel đường mảnh theo phương dọc và nghiêng ±8.5°/±17°/±26° để đo độ đồng hướng vệt mưa."""
    kernels: list[np.ndarray] = []
    half = length // 2
    for angle_deg in (-26.0, -17.0, -8.5, 0.0, 8.5, 17.0, 26.0):
        k = np.zeros((length, length), dtype=np.float32)
        rad = np.deg2rad(angle_deg)
        dx = np.sin(rad)
        dy = np.cos(rad)
        for s in range(-half, half + 1):
            x = int(round(half + s * dx))
            y = int(round(half + s * dy))
            if 0 <= x < length and 0 <= y < length:
                k[y, x] = 1.0
        total = float(k.sum())
        if total > 0:
            k /= total
        kernels.append(k)
    return kernels


class RainDetector:
    """Nhận diện mưa thuần Camera (hỗ trợ cả ảnh/video mưa & xịt nước tạo mưa giả).

    - Ưu tiên dùng model YOLOv8-cls (`AI brain/models/rain_cls_best.pt`) nếu người dùng đã huấn luyện.
    - Mặc định chạy bằng thuật toán OpenCV đa đặc trưng (vệt mưa, chuyển động/tia xịt, giọt nước/sương mù
      trên ống kính & sắc độ trời mưa) để hoạt động ngay không cần train trước và tốn rất ít CPU (<10ms/frame).
    - Dùng hysteresis nhiều khung hình liên tiếp trước khi đổi trạng thái ĐANG MƯA <-> TẠNH MƯA để tránh đóng/mở giật.
    """

    def __init__(
        self,
        get_camera_frame: Callable[[], Optional[np.ndarray]],
        on_rain_state_change: Optional[Callable[[bool, Dict[str, Any]], None]] = None,
    ) -> None:
        self.weights_path = AI_BRAIN_DIR / "models" / "rain_cls_best.pt"
        self.captures_dir = Path(BACKEND_DIR) / "captures"
        self.captures_dir.mkdir(parents=True, exist_ok=True)

        self._get_camera_frame = get_camera_frame
        self._on_rain_state_change = on_rain_state_change

        self._state_lock = threading.Lock()
        self._cv_lock = threading.Lock()
        self._load_lock = threading.Lock()

        # Cấu hình mặc định
        self._enabled = False
        self._auto_shade = True
        self._min_soil_to_close = 50
        self._overlay_enabled = True
        self._sensitivity = "normal"
        self._rain_threshold = SENSITIVITY_PRESETS["normal"]["rain_threshold"]
        self._clear_threshold = SENSITIVITY_PRESETS["normal"]["clear_threshold"]
        self._confirm_frames = 3
        self._clear_frames = 4
        self._interval_sec = 0.45

        # Trạng thái suy luận & chống nhiễu thời gian (temporal hysteresis)
        self._is_raining = False
        self._rain_streak_cnt = 0
        self._clear_streak_cnt = 0
        self._recent_scores: Deque[float] = deque(maxlen=6)
        self._latest_result: Optional[Dict[str, Any]] = None
        self._latest_ts = 0.0
        self._total_scans = 0
        self._last_transition_at: Optional[str] = None
        self._closed_by_rain = False
        self._skipped_dry_soil = False
        self._shade_action_note = ""

        # Bộ nhớ tạm cho đặc trưng OpenCV theo thời gian (motion / spray / mist)
        self._prev_gray: Optional[np.ndarray] = None
        self._prev_gray_ts = 0.0
        self._baseline_sharpness: Optional[float] = None
        self._dir_kernels = _build_slanted_kernels(15)
        self._h_kernel = np.zeros((15, 15), dtype=np.float32)
        self._h_kernel[7, :] = 1.0 / 15.0

        # Model YOLO phân loại mưa tùy chọn (nếu có file weights)
        self._cls_model: Any = None
        self._torch: Any = None
        self._yolo_attempted = False
        self._yolo_ready = False
        self._yolo_error: Optional[str] = None
        self._device = "cpu"

        self._stop_event = threading.Event()
        self._worker: Optional[threading.Thread] = None

    def start(self) -> None:
        if self._worker and self._worker.is_alive():
            return
        self._stop_event.clear()
        self._worker = threading.Thread(target=self._monitor_loop, name="rain-monitor-worker", daemon=True)
        self._worker.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._worker and self._worker.is_alive():
            self._worker.join(timeout=1.5)

    def mark_shade_outcome(
        self,
        *,
        closed_by_rain: Optional[bool] = None,
        skipped_dry_soil: Optional[bool] = None,
        note: Optional[str] = None,
    ) -> None:
        with self._state_lock:
            if closed_by_rain is not None:
                self._closed_by_rain = bool(closed_by_rain)
            if skipped_dry_soil is not None:
                self._skipped_dry_soil = bool(skipped_dry_soil)
            if note is not None:
                self._shade_action_note = str(note)

    def get_shade_policy(self) -> Dict[str, Any]:
        with self._state_lock:
            return {
                "auto_shade": self._auto_shade,
                "min_soil_to_close": self._min_soil_to_close,
                "closed_by_rain": self._closed_by_rain,
                "skipped_dry_soil": self._skipped_dry_soil,
                "is_raining": self._is_raining,
                "enabled": self._enabled,
            }

    def mark_closed_by_rain(self, closed: bool) -> None:
        self.mark_shade_outcome(closed_by_rain=closed)

    def is_closed_by_rain(self) -> bool:
        with self._state_lock:
            return bool(self._closed_by_rain)

    def _try_load_yolo_cls(self) -> bool:
        if self._yolo_ready:
            return True
        if self._yolo_attempted or not self.weights_path.exists():
            return False
        with self._load_lock:
            if self._yolo_ready:
                return True
            if self._yolo_attempted:
                return False
            self._yolo_attempted = True
            try:
                import torch
                from ultralytics import YOLO

                cpu_cnt = os.cpu_count() or 4
                torch.set_num_threads(min(4, max(1, cpu_cnt // 2)))
                self._torch = torch
                self._device = "0" if torch.cuda.is_available() else "cpu"
                self._cls_model = YOLO(str(self.weights_path))
                self._yolo_ready = True
                self._yolo_error = None
                print(f"[RAIN] Đã nạp model YOLOv8-cls nhận diện mưa: {self.weights_path.name} ({self._device})")
                return True
            except Exception as exc:
                self._yolo_error = str(exc)
                print(f"[RAIN] Không nạp được model mưa YOLOv8-cls, dùng OpenCV CV fallback: {exc}")
                return False

    def get_status(self) -> Dict[str, Any]:
        with self._state_lock:
            avg_score = round(float(sum(self._recent_scores) / len(self._recent_scores)), 4) if self._recent_scores else 0.0
            engine = "yolo_cls" if self._yolo_ready else "opencv_cv"
            return {
                "enabled": self._enabled,
                "is_raining": self._is_raining,
                "closed_by_rain": self._closed_by_rain,
                "skipped_dry_soil": self._skipped_dry_soil,
                "shade_action_note": self._shade_action_note,
                "engine": engine,
                "yolo_weights_present": self.weights_path.exists(),
                "yolo_ready": self._yolo_ready,
                "yolo_error": self._yolo_error,
                "rain_streak_cnt": self._rain_streak_cnt,
                "clear_streak_cnt": self._clear_streak_cnt,
                "avg_score": avg_score,
                "total_scans": self._total_scans,
                "last_transition_at": self._last_transition_at,
                "config": {
                    "enabled": self._enabled,
                    "auto_shade": self._auto_shade,
                    "min_soil_to_close": self._min_soil_to_close,
                    "overlay": self._overlay_enabled,
                    "sensitivity": self._sensitivity,
                    "rain_threshold": round(self._rain_threshold, 2),
                    "clear_threshold": round(self._clear_threshold, 2),
                    "confirm_frames": self._confirm_frames,
                    "clear_frames": self._clear_frames,
                    "interval_sec": self._interval_sec,
                },
                "latest": self._latest_result,
            }

    def update_config(
        self,
        enabled: Optional[bool] = None,
        auto_shade: Optional[bool] = None,
        min_soil_to_close: Optional[int] = None,
        overlay: Optional[bool] = None,
        sensitivity: Optional[str] = None,
        rain_threshold: Optional[float] = None,
        clear_threshold: Optional[float] = None,
        confirm_frames: Optional[int] = None,
        clear_frames: Optional[int] = None,
        interval_sec: Optional[float] = None,
    ) -> Dict[str, Any]:
        with self._state_lock:
            if enabled is not None:
                new_en = bool(enabled)
                if not new_en:
                    self._rain_streak_cnt = 0
                    self._clear_streak_cnt = 0
                    self._recent_scores.clear()
                    self._closed_by_rain = False
                    self._skipped_dry_soil = False
                    self._shade_action_note = ""
                    self._is_raining = False
                self._enabled = new_en
            if auto_shade is not None:
                new_auto = bool(auto_shade)
                if not new_auto:
                    self._closed_by_rain = False
                    self._skipped_dry_soil = False
                    self._shade_action_note = ""
                self._auto_shade = new_auto
            if min_soil_to_close is not None:
                self._min_soil_to_close = int(max(0, min(95, min_soil_to_close)))
            if overlay is not None:
                self._overlay_enabled = bool(overlay)
            if sensitivity is not None:
                key = str(sensitivity).strip().lower()
                if key in SENSITIVITY_PRESETS:
                    self._sensitivity = key
                    self._rain_threshold = SENSITIVITY_PRESETS[key]["rain_threshold"]
                    self._clear_threshold = SENSITIVITY_PRESETS[key]["clear_threshold"]
            if rain_threshold is not None:
                self._rain_threshold = float(max(0.25, min(0.90, rain_threshold)))
                self._sensitivity = "custom"
                if self._clear_threshold >= self._rain_threshold - 0.05:
                    self._clear_threshold = max(0.15, self._rain_threshold - 0.12)
            if clear_threshold is not None:
                self._clear_threshold = float(max(0.10, min(self._rain_threshold - 0.05, clear_threshold)))
                self._sensitivity = "custom"
            if confirm_frames is not None:
                self._confirm_frames = int(max(1, min(12, confirm_frames)))
            if clear_frames is not None:
                self._clear_frames = int(max(1, min(15, clear_frames)))
            if interval_sec is not None:
                self._interval_sec = float(max(0.25, min(5.0, interval_sec)))

        if self._enabled and self.weights_path.exists() and not self._yolo_attempted:
            threading.Thread(target=self._try_load_yolo_cls, name="rain-yolo-warmup", daemon=True).start()
        return self.get_status()

    def _compute_opencv_features(
        self, frame: np.ndarray, update_temporal: bool = True
    ) -> Tuple[float, Dict[str, float], list[Tuple[int, int, int, int]]]:
        """Tính điểm mưa đa đặc trưng bằng OpenCV (tối ưu cho ảnh/video mưa và xịt nước)."""
        h0, w0 = frame.shape[:2]
        target_w = 320
        if w0 > target_w:
            scale = target_w / float(w0)
            small = cv2.resize(frame, (target_w, max(120, int(round(h0 * scale)))), interpolation=cv2.INTER_AREA)
        else:
            small = frame.copy()

        sh, sw = small.shape[:2]
        gray_u8 = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        gray = gray_u8.astype(np.float32)

        # ---- 1. Đặc trưng vệt mưa đồng hướng (Coherent Ridge Streak Score) ----
        # 1) Làm mượt nhẹ 3x3 để khử nhiễu hạt webcam rẻ tiền mà vẫn giữ nét vệt mưa.
        # 2) Ridge đối xứng (offset 1..2 px) loại sạch mép lá/cạnh cửa/bàn ghế (step edge).
        # 3) Đo độ đồng hướng giữa 7 góc (-26°..+26°): cuống lá xà lách & nhiễu phân bố đều ở mọi góc
        #    (coherence thấp ~1.2-1.4), còn vệt mưa thật/ảnh mưa song song nổi bật ở 1 góc chủ đạo!
        g_clean = cv2.GaussianBlur(gray, (3, 3), 0.7)
        pad_x = np.pad(g_clean, ((0, 0), (3, 3)), mode="edge")

        ridge_b = np.maximum(
            0.0,
            np.maximum(
                np.minimum(g_clean - pad_x[:, 2:-4], g_clean - pad_x[:, 4:-2]),
                np.minimum(g_clean - pad_x[:, 1:-5], g_clean - pad_x[:, 5:-1]),
            ),
        )
        ridge_d = np.maximum(
            0.0,
            np.maximum(
                np.minimum(pad_x[:, 2:-4] - g_clean, pad_x[:, 4:-2] - g_clean),
                np.minimum(pad_x[:, 1:-5] - g_clean, pad_x[:, 5:-1] - g_clean),
            ),
        )

        resps_b = np.stack([cv2.filter2D(ridge_b, -1, k) for k in self._dir_kernels], axis=0)
        resps_d = np.stack([cv2.filter2D(ridge_d, -1, k) for k in self._dir_kernels], axis=0)

        ang_sums_b = np.sum((resps_b > 5.0).astype(np.float32), axis=(1, 2))
        ang_sums_d = np.sum((resps_d > 6.0).astype(np.float32), axis=(1, 2))
        best_idx_b = int(np.argmax(ang_sums_b))
        best_idx_d = int(np.argmax(ang_sums_d))

        frame_px = float(max(1, sh * sw))
        ang_max_b = float(ang_sums_b[best_idx_b])
        ang_med_b = float(np.median(ang_sums_b))
        coh_b = ang_max_b / max(15.0, float(np.min(ang_sums_b)))
        prom_b = (ang_max_b - ang_med_b) / frame_px

        ang_max_d = float(ang_sums_d[best_idx_d])
        ang_med_d = float(np.median(ang_sums_d))
        coh_d = ang_max_d / max(15.0, float(np.min(ang_sums_d)))
        prom_d = (ang_max_d - ang_med_d) / frame_px

        # Chọn kênh vệt sáng (trên nền tối/xám) hoặc vệt tối (trên nền trời trắng) nổi trội hơn
        if (prom_b * min(2.5, coh_b)) >= (prom_d * min(2.5, coh_d)):
            coh_best = coh_b
            prom_best = prom_b
        else:
            coh_best = coh_d
            prom_best = prom_d

        # Chỉ giữ pixel có năng lượng vượt trội tại góc chủ đạo so với trung vị các góc (triệt cuống rau & nhiễu)
        dom_b = np.maximum(0.0, resps_b[best_idx_b] - np.median(resps_b, axis=0))
        dom_d = np.maximum(0.0, resps_d[best_idx_d] - np.median(resps_d, axis=0))
        dom_mask = ((dom_b > 2.2) & (resps_b[best_idx_b] > 5.5)) | ((dom_d > 2.6) & (resps_d[best_idx_d] > 6.5))

        streak_u8 = (dom_mask.astype(np.uint8)) * 255
        n_labels, _labels, stats, _ = cv2.connectedComponentsWithStats(streak_u8, connectivity=8)
        thin_streak_count = 0
        streak_pixels_in_valid = 0
        valid_mask = np.zeros_like(streak_u8)
        overlay_boxes: list[Tuple[int, int, int, int]] = []
        for lbl in range(1, n_labels):
            bw = int(stats[lbl, cv2.CC_STAT_WIDTH])
            bh = int(stats[lbl, cv2.CC_STAT_HEIGHT])
            area = int(stats[lbl, cv2.CC_STAT_AREA])
            if 6 <= area <= 220 and bh >= 8 and bh >= max(1.0, bw * 1.8):
                thin_streak_count += 1
                streak_pixels_in_valid += area
                if len(overlay_boxes) < 18:
                    bx = int(stats[lbl, cv2.CC_STAT_LEFT])
                    by = int(stats[lbl, cv2.CC_STAT_TOP])
                    overlay_boxes.append((bx, by, bw, bh))
                valid_mask[_labels == lbl] = 1

        streak_density = float(streak_pixels_in_valid) / frame_px
        grid_hits = 0
        cell_h = max(1, sh // 4)
        cell_w = max(1, sw // 4)
        for gy in range(4):
            for gx in range(4):
                cell = valid_mask[gy * cell_h : (gy + 1) * cell_h, gx * cell_w : (gx + 1) * cell_w]
                if cell.size > 0 and int(np.count_nonzero(cell)) >= 10:
                    grid_hits += 1
        dispersion = grid_hits / 16.0

        prom_factor = _clamp01((prom_best - 0.0036) / 0.0040)
        coh_factor = _clamp01((coh_best - 1.40) / 0.48)
        density_factor = _clamp01((streak_density - 0.007) / 0.022)
        count_factor = _clamp01((thin_streak_count - 20.0) / 50.0)

        streak_score = _clamp01(
            (0.48 * prom_factor + 0.28 * coh_factor + 0.14 * dispersion + 0.10 * count_factor)
            * (0.30 + 0.70 * _clamp01(prom_factor + 0.25 * coh_factor))
        )
        # Nếu quá ít vệt mảnh hoặc độ đồng hướng thấp (ảnh xà lách khô / nhiễu ngẫu nhiên) -> ép về thấp
        if thin_streak_count < 16 or grid_hits < 4 or prom_best < 0.0038 or coh_best < 1.46:
            streak_score *= 0.20

        # ---- 2. Đặc trưng chuyển động / tia xịt nước (Motion & Spray Score) ----
        motion_score = 0.0
        droplet_mist_score = 0.0
        now_t = time.monotonic()

        with self._cv_lock:
            prev = self._prev_gray
            prev_ts = self._prev_gray_ts
            lap_var = float(cv2.Laplacian(gray_u8, cv2.CV_64F).var())

            # Nếu so với khung hình trước cách 0.03s..2.0s thì phân tích chuyển động hạt/tia mưa
            if prev is not None and prev.shape == gray_u8.shape and 0.03 <= (now_t - prev_ts) <= 2.0:
                # 1) Bù rung nhẹ camera bằng phaseCorrelate (sub-pixel shift cancellation):
                #    khi camera xê dịch 0.3-4px, dịch `prev` cho khớp `curr` giúp triệt tiêu cạnh giả của cây xà lách khô!
                prev_f = prev.astype(np.float32)
                (shift_dx, shift_dy), shift_resp = cv2.phaseCorrelate(prev_f, gray)
                shift_mag = float(np.hypot(shift_dx, shift_dy))
                aligned_prev = prev
                if 0.12 <= shift_mag <= 8.0:
                    m_shift = np.array([[1.0, 0.0, float(shift_dx)], [0.0, 1.0, float(shift_dy)]], dtype=np.float32)
                    aligned_prev = cv2.warpAffine(
                        prev, m_shift, (sw, sh), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE
                    )

                diff = cv2.absdiff(gray_u8, aligned_prev)
                # Loại bỏ đổi sáng toàn khung bằng trung vị chuyển động
                global_shift = float(np.median(diff))
                if global_shift < 18.0 and shift_mag < 8.0:
                    eff_diff = np.maximum(0.0, diff.astype(np.float32) - global_shift)
                    # Xét thêm kênh sáng lên (curr > aligned_prev) để bắt giọt nước / vệt mưa mới lấp lánh
                    pos_diff = np.maximum(0.0, gray - aligned_prev.astype(np.float32) - global_shift)
                    dyn_bool = (eff_diff > 16.0)
                    dyn_mask = (dyn_bool.astype(np.uint8)) * 255
                    dyn_ratio = float(np.mean(dyn_bool))

                    # Đếm các hạt/giọt nước/tia mưa nhỏ rời rạc chuyển động (khác với bàn tay/người to!)
                    dn_labels, _, d_stats, _ = cv2.connectedComponentsWithStats(dyn_mask, connectivity=8)
                    small_flecks = 0
                    large_area = 0
                    total_dyn_area = max(1, int(np.count_nonzero(dyn_bool)))
                    motion_cells_mask = dyn_bool
                    m_grid_hits = 0
                    for gy in range(4):
                        for gx in range(4):
                            cell = motion_cells_mask[
                                gy * cell_h : (gy + 1) * cell_h,
                                gx * cell_w : (gx + 1) * cell_w,
                            ]
                            if cell.size > 0 and float(np.mean(cell)) >= 0.004:
                                m_grid_hits += 1

                    for lbl in range(1, dn_labels):
                        area = int(d_stats[lbl, cv2.CC_STAT_AREA])
                        if 3 <= area <= 260:
                            small_flecks += 1
                            if len(overlay_boxes) < 24:
                                bx = int(d_stats[lbl, cv2.CC_STAT_LEFT])
                                by = int(d_stats[lbl, cv2.CC_STAT_TOP])
                                bw = int(d_stats[lbl, cv2.CC_STAT_WIDTH])
                                bh = int(d_stats[lbl, cv2.CC_STAT_HEIGHT])
                                overlay_boxes.append((bx, by, bw, bh))
                        elif area > 1200:
                            large_area += area

                    fleck_score = _clamp01((small_flecks - 14.0) / 55.0)
                    m_disp = m_grid_hits / 16.0
                    # Nếu gần như toàn bộ chuyển động là 1-2 vật thể khổng lồ (vẫy tay / người đi qua) -> hạ điểm mạnh
                    blob_dominance = large_area / float(total_dyn_area)
                    non_blob_factor = 1.0 - max(0.0, (blob_dominance - 0.55) / 0.35)

                    # Phản hồi tia chuyển động mới theo phương dọc/nghiêng (bắt video mưa)
                    diff_dir = np.maximum.reduce([cv2.filter2D(pos_diff, -1, k) for k in self._dir_kernels])
                    diff_h = cv2.filter2D(pos_diff, -1, self._h_kernel)
                    diff_streak_ratio = float(np.mean((diff_dir > 10.0) & (diff_dir > diff_h * 1.4 + 2.0)))
                    diff_streak_score = _clamp01((diff_streak_ratio - 0.004) / 0.032)

                    # Nếu khung hình vừa có shift lớn (>0.25px) hoặc độ tự tin shift thấp (lá rung mạnh),
                    # giảm nhẹ độ nhạy motion để tránh báo giả do xô lệch chậu/webcam
                    if shift_mag >= 0.25 or shift_resp < 0.45:
                        shake_factor = 0.28
                    else:
                        shake_factor = 1.0

                    motion_score = _clamp01(
                        (0.45 * fleck_score + 0.30 * diff_streak_score + 0.25 * m_disp)
                        * max(0.15, non_blob_factor)
                        * shake_factor
                    )
                    if m_grid_hits < 3 and small_flecks < 20:
                        motion_score *= 0.35

                    # Xịt nước sát camera: sương nước làm độ nét giảm đột ngột kèm các hạt sáng động
                    if self._baseline_sharpness and self._baseline_sharpness > 25.0:
                        sharp_drop = (self._baseline_sharpness - lap_var) / self._baseline_sharpness
                        if sharp_drop > 0.25 and shift_mag < 0.35 and (small_flecks >= 10 or dyn_ratio >= 0.015):
                            droplet_mist_score = _clamp01((sharp_drop - 0.18) / 0.42) * 0.65 + 0.35 * fleck_score

            if update_temporal:
                self._prev_gray = gray_u8
                self._prev_gray_ts = now_t
                if self._baseline_sharpness is None:
                    self._baseline_sharpness = lap_var
                elif not self._is_raining and motion_score < 0.25:
                    # Chỉ cập nhật độ nét nền khi khung hình ổn định & chưa báo mưa
                    self._baseline_sharpness = 0.92 * self._baseline_sharpness + 0.08 * lap_var

        # ---- 3. Sắc độ trời mưa / âm u (chỉ làm điểm cộng phụ, tự nó KHÔNG BAO GIỜ báo mưa) ----
        hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
        mean_sat = float(np.mean(hsv[:, :, 1])) / 255.0
        mean_val = float(np.mean(hsv[:, :, 2])) / 255.0
        b_mean, _g_mean, r_mean = [float(x) for x in np.mean(small, axis=(0, 1))]
        low_sat_score = _clamp01((0.42 - mean_sat) / 0.30)
        mid_brightness = 1.0 if 0.16 <= mean_val <= 0.80 else 0.35
        cool_cast = _clamp01((b_mean - r_mean + 8.0) / 36.0)
        atmosphere_score = _clamp01((0.55 * low_sat_score + 0.45 * cool_cast) * mid_brightness)

        # ---- 4. Tổng hợp điểm mưa (0..1) ----
        primary = max(streak_score, motion_score, droplet_mist_score)
        # Cộng hưởng khi vừa có vệt mưa vừa có chuyển động / tia xịt
        synergy = 0.0
        if streak_score >= 0.25 and motion_score >= 0.25:
            synergy = 0.20 * min(streak_score, motion_score) * 2.0
        elif streak_score >= 0.30 and droplet_mist_score >= 0.25:
            synergy = 0.15

        atmo_bonus = (0.18 * atmosphere_score) if primary >= 0.24 else 0.0
        total_score = _clamp01(
            max(
                streak_score * 0.95,
                motion_score * 0.95,
                droplet_mist_score * 0.88,
                0.55 * streak_score + 0.55 * motion_score,
            )
            + synergy
            + atmo_bonus
        )

        # Quy đổi toạ độ overlay_boxes sang tỉ lệ chuẩn 0..1 để vẽ đúng lên mọi kích thước frame
        norm_boxes = [
            (round(x / max(1, sw), 4), round(y / max(1, sh), 4), round(w / max(1, sw), 4), round(h / max(1, sh), 4))
            for (x, y, w, h) in overlay_boxes
        ]

        details = {
            "streak_score": round(streak_score, 3),
            "motion_score": round(motion_score, 3),
            "droplet_mist_score": round(droplet_mist_score, 3),
            "atmosphere_score": round(atmosphere_score, 3),
            "streak_density": round(streak_density, 4),
            "coherence": round(coh_best, 2),
            "prominence": round(prom_best, 4),
            "thin_streak_count": int(thin_streak_count),
            "grid_hits": int(grid_hits),
        }
        return total_score, details, norm_boxes

    def _run_yolo_cls(self, frame: np.ndarray) -> Tuple[float, Dict[str, float]]:
        with self._torch.inference_mode():
            res = self._cls_model.predict(source=frame, imgsz=224, device=self._device, verbose=False)[0]
        if res.probs is None:
            return 0.0, {}
        probs_map: Dict[str, float] = {}
        rain_prob = 0.0
        for i, p in enumerate(res.probs.data.tolist()):
            name = str(self._cls_model.names[i])
            pf = float(p)
            probs_map[name] = round(pf, 4)
            lname = name.lower()
            if any(tok in lname for tok in ("rain", "wet", "storm", "drizzle", "mua")):
                rain_prob = max(rain_prob, pf)
        return _clamp01(rain_prob), probs_map

    def analyze_bgr(
        self,
        frame: np.ndarray,
        *,
        source_label: str = "camera",
        apply_state: bool = True,
        save_annotated: bool = False,
    ) -> Dict[str, Any]:
        if frame is None or frame.size == 0:
            raise ValueError("Khung hình trống hoặc không hợp lệ")

        t0 = time.perf_counter()
        use_yolo = self._try_load_yolo_cls()
        yolo_probs: Dict[str, float] = {}
        norm_boxes: list[Tuple[int, int, int, int]] = []

        if use_yolo:
            score, yolo_probs = self._run_yolo_cls(frame)
            engine = "yolo_cls"
            details: Dict[str, Any] = {"yolo_probs": yolo_probs}
        else:
            score, details, norm_boxes = self._compute_opencv_features(
                frame, update_temporal=apply_state
            )
            engine = "opencv_cv"

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)

        with self._state_lock:
            rain_th = self._rain_threshold
            clear_th = self._clear_threshold
            confirm_n = self._confirm_frames
            clear_n = self._clear_frames
            prev_raining = self._is_raining
            frame_raining = score >= rain_th
            transition: Optional[bool] = None

            if apply_state:
                self._recent_scores.append(score)
                self._total_scans += 1
                if not prev_raining:
                    if score >= rain_th:
                        self._rain_streak_cnt += 1
                        self._clear_streak_cnt = 0
                        if self._rain_streak_cnt >= confirm_n:
                            self._is_raining = True
                            self._rain_streak_cnt = 0
                            self._last_transition_at = datetime.now().isoformat()
                            transition = True
                    else:
                        self._rain_streak_cnt = 0
                else:
                    if score < clear_th:
                        self._clear_streak_cnt += 1
                        self._rain_streak_cnt = 0
                        if self._clear_streak_cnt >= clear_n:
                            self._is_raining = False
                            self._clear_streak_cnt = 0
                            self._last_transition_at = datetime.now().isoformat()
                            transition = False
                    else:
                        self._clear_streak_cnt = 0

            cur_raining = self._is_raining if apply_state else frame_raining
            streak_cnt = self._rain_streak_cnt
            clr_cnt = self._clear_streak_cnt

        annotated_url: Optional[str] = None
        if save_annotated:
            vis = frame.copy()
            vh, vw = vis.shape[:2]
            box_color = (255, 165, 0) if frame_raining else (105, 150, 5)
            for (nx, ny, nw, nh) in norm_boxes[:20]:
                x1, y1 = int(nx * vw), int(ny * vh)
                x2, y2 = int((nx + nw) * vw), int((ny + nh) * vh)
                cv2.rectangle(vis, (x1, y1), (x2, y2), box_color, 1)
            label = f"RAIN {score * 100:.0f}%" if frame_raining else f"DRY {score * 100:.0f}%"
            badge_bg = (210, 95, 20) if frame_raining else (95, 145, 5)
            cv2.rectangle(vis, (10, 10), (190, 40), badge_bg, -1)
            cv2.putText(vis, label, (18, 31), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (255, 255, 255), 2)
            fname = f"rain_{datetime.now().strftime('%Y%m%d_%H%M%S_%f')}.jpg"
            cv2.imwrite(str(self.captures_dir / fname), vis, [int(cv2.IMWRITE_JPEG_QUALITY), 86])
            annotated_url = f"/captures/{fname}"

        if frame_raining:
            summary_vi = f"Phát hiện dấu hiệu mưa ({score * 100:.0f}%)."
        elif score >= clear_th:
            summary_vi = f"Độ nghi ngờ mưa nhẹ ({score * 100:.0f}%), chưa vượt ngưỡng."
        else:
            summary_vi = f"Khô ráo ({score * 100:.0f}%)."

        result: Dict[str, Any] = {
            "analyzed_at": datetime.now().isoformat(),
            "source": source_label,
            "engine": engine,
            "inference_ms": elapsed_ms,
            "rain_score": round(score, 4),
            "rain_pct": round(score * 100.0, 1),
            "frame_is_raining": frame_raining,
            "is_raining": cur_raining,
            "rain_threshold": round(rain_th, 2),
            "clear_threshold": round(clear_th, 2),
            "rain_streak_cnt": streak_cnt,
            "clear_streak_cnt": clr_cnt,
            "confirm_frames": confirm_n,
            "clear_frames": clear_n,
            "details": details,
            "overlay_boxes": norm_boxes[:16],
            "summary_vi": summary_vi,
            "annotated_url": annotated_url,
        }

        if apply_state:
            with self._state_lock:
                self._latest_result = result
                self._latest_ts = time.time()

        if transition is not None and self._on_rain_state_change is not None:
            try:
                self._on_rain_state_change(transition, result)
            except Exception as exc:
                print(f"[RAIN] Lỗi callback đổi trạng thái mưa: {exc}")

        return result

    def analyze_base64_image(
        self,
        data_uri: str,
        *,
        apply_state: bool = False,
        save_annotated: bool = True,
        source_label: str = "upload",
    ) -> Dict[str, Any]:
        raw_b64 = data_uri.split(",", 1)[1] if "," in data_uri else data_uri
        raw_bytes = base64.b64decode(raw_b64)
        arr = np.frombuffer(raw_bytes, dtype=np.uint8)
        frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if frame is None:
            raise ValueError("Không giải mã được file ảnh gửi lên")
        return self.analyze_bgr(
            frame,
            source_label=source_label,
            apply_state=apply_state,
            save_annotated=save_annotated,
        )

    def draw_rain_overlay_fast(self, frame: np.ndarray) -> np.ndarray:
        """Vẽ badge trạng thái mưa nhỏ gọn ở góc phải trên luồng MJPEG (<0.3ms)."""
        with self._state_lock:
            if not self._overlay_enabled or not self._enabled or self._latest_result is None:
                return frame
            if (time.time() - self._latest_ts) > 8.0:
                return frame
            latest = self._latest_result
            is_rain = self._is_raining
            s_cnt = self._rain_streak_cnt
            c_cnt = self._clear_streak_cnt
            conf_n = self._confirm_frames
            clr_n = self._clear_frames

        out = frame.copy()
        h, w = out.shape[:2]
        pct = latest.get("rain_pct", 0.0)
        if is_rain:
            if self._skipped_dry_soil and not self._closed_by_rain:
                text = f"RAIN {pct:.0f}% (DRY SOIL - OPEN)"
                bg = (20, 145, 220)
            else:
                text = f"RAIN {pct:.0f}% (CLOSE)" if c_cnt == 0 else f"RAIN {pct:.0f}% ({c_cnt}/{clr_n})"
                bg = (210, 90, 20)
        elif s_cnt > 0:
            text = f"CHECK RAIN {pct:.0f}% ({s_cnt}/{conf_n})"
            bg = (20, 145, 220)
        else:
            text = f"DRY {pct:.0f}%"
            bg = (95, 145, 5)

        (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, 0.52, 2)
        x2 = w - 10
        x1 = max(10, x2 - tw - 16)
        cv2.rectangle(out, (x1, 10), (x2, 36), bg, -1)
        cv2.putText(out, text, (x1 + 8, 28), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (255, 255, 255), 2)
        return out

    def simulate_state(self, is_raining: bool) -> Dict[str, Any]:
        """Giả lập trạng thái mưa / tạnh mưa để demo & kiểm thử logic đóng/mở mái thật."""
        score = 0.92 if is_raining else 0.05
        now_iso = datetime.now().isoformat()
        with self._state_lock:
            self._is_raining = bool(is_raining)
            self._rain_streak_cnt = 0
            self._clear_streak_cnt = 0
            self._last_transition_at = now_iso
            self._recent_scores.append(score)
            self._total_scans += 1
            result: Dict[str, Any] = {
                "analyzed_at": now_iso,
                "source": "simulate",
                "engine": "simulate",
                "inference_ms": 0.1,
                "rain_score": score,
                "rain_pct": round(score * 100.0, 1),
                "frame_is_raining": bool(is_raining),
                "is_raining": bool(is_raining),
                "rain_threshold": round(self._rain_threshold, 2),
                "clear_threshold": round(self._clear_threshold, 2),
                "rain_streak_cnt": 0,
                "clear_streak_cnt": 0,
                "confirm_frames": self._confirm_frames,
                "clear_frames": self._clear_frames,
                "details": {
                    "streak_score": score,
                    "motion_score": score,
                    "droplet_mist_score": 0.0,
                    "atmosphere_score": 0.8 if is_raining else 0.1,
                },
                "overlay_boxes": [],
                "summary_vi": (
                    "Giả lập MƯA (92%) — đang kiểm tra độ ẩm đất & tự động mái che."
                    if is_raining
                    else "Giả lập TẠNH MƯA (5%) — khôi phục trạng thái khô ráo."
                ),
                "annotated_url": None,
            }
            self._latest_result = result
            self._latest_ts = time.time()

        if self._on_rain_state_change is not None:
            try:
                self._on_rain_state_change(bool(is_raining), result)
            except Exception as exc:
                print(f"[RAIN] Lỗi callback giả lập mưa: {exc}")
        return result

    def _monitor_loop(self) -> None:
        while not self._stop_event.is_set():
            with self._state_lock:
                enabled = self._enabled
                wait_s = self._interval_sec
            if not enabled:
                self._stop_event.wait(0.4)
                continue

            frame = self._get_camera_frame()
            if frame is not None:
                try:
                    self.analyze_bgr(frame, source_label="auto_rain_camera", apply_state=True, save_annotated=False)
                except Exception:
                    pass
            self._stop_event.wait(wait_s)
