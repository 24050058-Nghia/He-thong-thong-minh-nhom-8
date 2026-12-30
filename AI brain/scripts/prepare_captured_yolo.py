"""Split labeled images in AI brain/captured_dataset into a stratified YOLO train/val dataset."""

from __future__ import annotations

import argparse
from collections import defaultdict
import random
import shutil
from pathlib import Path

AI_BRAIN_DIR = Path(__file__).resolve().parent.parent
CAPTURED_DIR = AI_BRAIN_DIR / "captured_dataset"
OUT_DATASET = AI_BRAIN_DIR / "dataset_captured"
FOLDERS = ["Damaged", "Harvest", "Vegetative", "Unlabeled"]
SEED = 42


def _extract_class_signature(txt_path: Path) -> tuple[int, ...]:
    cls_ids: set[int] = set()
    try:
        for line in txt_path.read_text(encoding="utf-8").splitlines():
            parts = line.strip().split()
            if len(parts) >= 5:
                cls_ids.add(int(float(parts[0])))
    except Exception:
        pass
    return tuple(sorted(cls_ids))


def prepare_yolo_dataset(
    src_root: Path = CAPTURED_DIR,
    out_root: Path = OUT_DATASET,
    val_ratio: float = 0.2,
) -> dict:
    """Stratified split of all labeled images in captured_dataset into train/val."""
    buckets: dict[tuple[int, ...], list[tuple[str, Path, Path]]] = defaultdict(list)
    seen_names: set[str] = set()
    total_pairs = 0

    for folder_name in FOLDERS:
        cls_dir = src_root / folder_name
        if not cls_dir.is_dir():
            continue
        for img_path in sorted(cls_dir.iterdir()):
            if img_path.is_file() and img_path.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}:
                txt_path = img_path.with_suffix(".txt")
                if not txt_path.is_file():
                    continue
                dest_stem = img_path.stem
                if dest_stem in seen_names:
                    dest_stem = f"{folder_name.lower()}_{img_path.stem}"
                seen_names.add(dest_stem)
                sig = _extract_class_signature(txt_path)
                buckets[sig].append((dest_stem, img_path, txt_path))
                total_pairs += 1

    if total_pairs == 0:
        raise RuntimeError(f"Chưa có ảnh nào được gán nhãn (.txt) trong {src_root}")

    rng = random.Random(SEED)
    train_items: list[tuple[str, Path, Path]] = []
    val_items: list[tuple[str, Path, Path]] = []

    if total_pairs == 1:
        only_list = next(iter(buckets.values()))
        train_items = list(only_list)
        val_items = list(only_list)
    else:
        for sig in sorted(buckets.keys()):
            group = list(buckets[sig])
            rng.shuffle(group)
            if len(group) == 1:
                train_items.extend(group)
            else:
                n_val = max(1, int(round(len(group) * val_ratio)))
                val_items.extend(group[:n_val])
                train_items.extend(group[n_val:])

        if not val_items and len(train_items) > 1:
            val_items.append(train_items.pop(0))

    # Remove old split folders and stale Ultralytics .cache files
    labels_parent = out_root / "labels"
    if labels_parent.is_dir():
        for cache_file in labels_parent.glob("*.cache"):
            cache_file.unlink()

    for split in ("train", "val"):
        img_split_dir = out_root / "images" / split
        lbl_split_dir = out_root / "labels" / split
        if img_split_dir.exists():
            shutil.rmtree(img_split_dir)
        if lbl_split_dir.exists():
            shutil.rmtree(lbl_split_dir)
        img_split_dir.mkdir(parents=True, exist_ok=True)
        lbl_split_dir.mkdir(parents=True, exist_ok=True)

    for split, items in (("train", train_items), ("val", val_items)):
        for dest_stem, img_path, txt_path in items:
            shutil.copy2(img_path, out_root / "images" / split / f"{dest_stem}{img_path.suffix.lower()}")
            shutil.copy2(txt_path, out_root / "labels" / split / f"{dest_stem}.txt")

    yaml_lines = [
        f"path: {out_root.as_posix()}",
        "train: images/train",
        "val: images/val",
        "test: images/val",
        "nc: 3",
        "names:",
        "  0: Damaged",
        "  1: Harvest",
        "  2: Vegetative",
    ]
    data_yaml = out_root / "data.yaml"
    data_yaml.write_text("\n".join(yaml_lines) + "\n", encoding="utf-8")
    return {
        "out_dir": str(out_root),
        "data_yaml": str(data_yaml),
        "total_labeled": total_pairs,
        "train_count": len(train_items),
        "val_count": len(val_items),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--captured-dir", default=str(CAPTURED_DIR))
    parser.add_argument("--out-dir", default=str(OUT_DATASET))
    parser.add_argument("--val-ratio", type=float, default=0.2)
    args = parser.parse_args()

    res = prepare_yolo_dataset(Path(args.captured_dir), Path(args.out_dir), args.val_ratio)
    print(
        f"Prepared YOLO dataset at {res['out_dir']}: "
        f"train={res['train_count']}, val={res['val_count']}"
    )
    print(f"Wrote {res['data_yaml']}")


if __name__ == "__main__":
    main()
