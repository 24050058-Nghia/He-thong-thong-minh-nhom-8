"""Run lettuce AI detection on an image/frame and generate Nhom8 HMI/Gmail alert payload."""

from __future__ import annotations

import argparse
import json
import os
from collections import Counter
from pathlib import Path

AI_BRAIN_DIR = Path(__file__).resolve().parent.parent
os.environ.setdefault("YOLO_CONFIG_DIR", str(AI_BRAIN_DIR / ".ultralytics"))

import cv2
from ultralytics import YOLO

DEFAULT_WEIGHTS = AI_BRAIN_DIR / "models" / "lettuce_best.pt"

CLASS_META = {
    "Damaged": {"vi": "Hu hai / Sau benh / Heo ua", "color": (0, 0, 255)},
    "Harvest": {"vi": "Xa lach truong thanh (Khoe manh)", "color": (255, 180, 0)},
    "Vegetative": {"vi": "Xa lach mini dang sinh truong (Khoe manh)", "color": (0, 200, 0)},
}


def analyze_image(image_path: Path, weights_path: Path, out_image: Path | None = None, conf: float = 0.25) -> dict:
    """Detect lettuce health/growth states and return Nhom8 alert JSON."""
    model = YOLO(str(weights_path))
    results = model.predict(source=str(image_path), conf=conf, verbose=False)
    res = results[0]

    img = cv2.imread(str(image_path))
    counts: Counter[str] = Counter()
    detections = []

    for box in res.boxes:
        cls_id = int(box.cls[0])
        name = model.names[cls_id]
        score = float(box.conf[0])
        x1, y1, x2, y2 = [int(v) for v in box.xyxy[0].tolist()]
        counts[name] += 1
        detections.append({
            "class": name,
            "confidence": round(score, 4),
            "bbox_xyxy": [x1, y1, x2, y2],
        })
        if img is not None:
            color = CLASS_META.get(name, {}).get("color", (255, 255, 255))
            cv2.rectangle(img, (x1, y1), (x2, y2), color, 2)
            cv2.putText(img, f"{name} {score:.2f}", (x1, max(20, y1 - 6)), cv2.FONT_HERSHEY_SIMPLEX, 0.6, color, 2)

    if out_image is not None and img is not None:
        out_image.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(out_image), img)

    has_damage = counts["Damaged"] > 0
    payload = {
        "image": str(image_path),
        "annotated_image": str(out_image) if out_image else None,
        "counts": dict(counts),
        "led_status": "RED" if has_damage else ("GREEN" if detections else "YELLOW"),
        "send_gmail_alert": has_damage,
        "summary_vi": (
            f"Canh bao: Phat hien {counts['Damaged']} vung/cay xa lach bi hu hai (sau benh/heo ua/chay la)."
            if has_damage
            else ("Cay xa lach phat trien khoe manh." if detections else "Khong nhan dien duoc cay xa lach ro rang.")
        ),
        "detections": detections,
    }
    return payload


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--image", required=True, help="Path to input lettuce image")
    parser.add_argument("--weights", default=str(DEFAULT_WEIGHTS))
    parser.add_argument("--out", default="", help="Optional path to save annotated image")
    parser.add_argument("--conf", type=float, default=0.25)
    args = parser.parse_args()

    out_path = Path(args.out) if args.out else None
    result = analyze_image(Path(args.image), Path(args.weights), out_path, conf=args.conf)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
