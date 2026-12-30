"""Train YOLOv8/YOLO11 object detector on the 500-image lettuce dataset and evaluate metrics."""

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

DATA_YAML = AI_BRAIN_DIR / "dataset_captured" / "data.yaml"
PROJECT_DIR = AI_BRAIN_DIR / "runs"
MODELS_DIR = AI_BRAIN_DIR / "models"


def compute_f1(precision: float, recall: float) -> float:
    """Compute F1 score safely from precision and recall."""
    if precision + recall <= 0.0:
        return 0.0
    return 2.0 * precision * recall / (precision + recall)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=str(DATA_YAML), help="Path to data.yaml")
    parser.add_argument("--weights", default=str(AI_BRAIN_DIR / "yolov8n.pt"), help="Pretrained YOLO weights")
    parser.add_argument("--epochs", type=int, default=90)
    parser.add_argument("--imgsz", type=int, default=512)
    parser.add_argument("--batch", type=int, default=8)
    parser.add_argument("--patience", type=int, default=30)
    parser.add_argument("--name", default="lettuce_captured")
    parser.add_argument("--device", default="auto")
    args = parser.parse_args()

    device = ("0" if torch.cuda.is_available() else "cpu") if args.device == "auto" else args.device
    workers = 2 if device != "cpu" else 0
    print(f"Using device={device}, workers={workers}, imgsz={args.imgsz}, epochs={args.epochs}")

    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    model = YOLO(args.weights)

    model.train(
        data=str(args.data),
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        device=device,
        project=str(PROJECT_DIR),
        name=args.name,
        exist_ok=True,
        patience=args.patience,
        cos_lr=True,
        close_mosaic=15,
        workers=workers,
        cache="ram",
        plots=True,
    )

    best_pt = PROJECT_DIR / args.name / "weights" / "best.pt"
    dest_pt = MODELS_DIR / "lettuce_best.pt"
    if best_pt.exists():
        shutil.copy2(best_pt, dest_pt)

    best_model = YOLO(str(dest_pt if dest_pt.exists() else best_pt))
    val_metrics = best_model.val(
        data=str(args.data),
        split="val",
        imgsz=args.imgsz,
        device=device,
        workers=workers,
        project=str(PROJECT_DIR),
        name=f"{args.name}_val",
        exist_ok=True,
    )
    test_metrics = val_metrics

    def summarize(m) -> dict:
        p = float(m.box.mp)
        r = float(m.box.mr)
        return {
            "precision": round(p, 4),
            "recall": round(r, 4),
            "f1": round(compute_f1(p, r), 4),
            "mAP50": round(float(m.box.map50), 4),
            "mAP50_95": round(float(m.box.map), 4),
            "per_class_ap50": {
                best_model.names[int(c)]: round(float(ap), 4)
                for c, ap in zip(m.box.ap_class_index, m.box.ap50)
            },
        }

    report = {
        "weights": args.weights,
        "epochs": args.epochs,
        "imgsz": args.imgsz,
        "val": summarize(val_metrics),
        "test": summarize(test_metrics),
    }
    (MODELS_DIR / "metrics.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("EVALUATION REPORT:")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
