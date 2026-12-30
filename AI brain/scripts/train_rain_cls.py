"""Huấn luyện mô hình YOLOv8n-cls nhận diện mưa qua camera (tùy chọn nâng cấp độ chính xác).

Cấu trúc dataset cần chuẩn bị:
    AI brain/rain_dataset/
        train/
            clear/   (ảnh khô ráo, nắng, trong nhà đúng góc camera)
            rain/    (ảnh trời mưa, xịt nước tạo mưa giả, màn hình video mưa)
        val/
            clear/
            rain/

Sau khi chạy xong, trọng số sẽ lưu ở:
    AI brain/models/rain_cls_best.pt
Backend `rain_detector.py` sẽ tự động phát hiện file này và chuyển từ OpenCV CV sang YOLOv8-cls!
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
from pathlib import Path

AI_BRAIN_DIR = Path(__file__).resolve().parent.parent
os.environ.setdefault("YOLO_CONFIG_DIR", str(AI_BRAIN_DIR / ".ultralytics"))

import torch
from ultralytics import YOLO

DEFAULT_DATA = AI_BRAIN_DIR / "rain_dataset"
PROJECT_DIR = AI_BRAIN_DIR / "runs"
MODELS_DIR = AI_BRAIN_DIR / "models"


def main() -> None:
    parser = argparse.ArgumentParser(description="Train YOLOv8n-cls rain detector")
    parser.add_argument("--data", default=str(DEFAULT_DATA), help="Đường dẫn thư mục rain_dataset (train/val)")
    parser.add_argument("--weights", default="yolov8n-cls.pt", help="Pretrained YOLOv8 classification weights")
    parser.add_argument("--epochs", type=int, default=20)
    parser.add_argument("--imgsz", type=int, default=224)
    parser.add_argument("--batch", type=int, default=16)
    parser.add_argument("--name", default="rain_cls")
    parser.add_argument("--device", default="auto")
    args = parser.parse_args()

    data_dir = Path(args.data)
    if not (data_dir / "train").exists() or not (data_dir / "val").exists():
        raise SystemExit(
            f"Không tìm thấy thư mục train/val trong {data_dir}. Hãy chuẩn bị rain_dataset/train/{{clear,rain}} và val/{{clear,rain}}."
        )

    device = ("0" if torch.cuda.is_available() else "cpu") if args.device == "auto" else args.device
    workers = 2 if device != "cpu" else 0
    MODELS_DIR.mkdir(parents=True, exist_ok=True)

    model = YOLO(args.weights)
    model.train(
        data=str(data_dir),
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        device=device,
        project=str(PROJECT_DIR),
        name=args.name,
        exist_ok=True,
        workers=workers,
        plots=True,
    )

    best_pt = PROJECT_DIR / args.name / "weights" / "best.pt"
    dest_pt = MODELS_DIR / "rain_cls_best.pt"
    if best_pt.exists():
        shutil.copy2(best_pt, dest_pt)

    val_model = YOLO(str(dest_pt if dest_pt.exists() else best_pt))
    metrics = val_model.val(data=str(data_dir), imgsz=args.imgsz, device=device, workers=workers)
    report = {
        "task": "classify_rain",
        "backbone": args.weights,
        "epochs": args.epochs,
        "imgsz": args.imgsz,
        "classes": {str(k): str(v) for k, v in val_model.names.items()},
        "val": {
            "top1_accuracy": round(float(metrics.top1), 4),
            "top5_accuracy": round(float(metrics.top5), 4),
        },
    }
    (MODELS_DIR / "rain_cls_metrics.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("RAIN CLS REPORT:")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
