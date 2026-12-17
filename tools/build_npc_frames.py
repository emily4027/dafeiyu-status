"""把鄰居的逐格動畫表（4×4、白底）切成房間頁場景用的動畫格。

用法：python tools/build_npc_frames.py <id>=<動畫表.png> [...]
格子排法（照生圖交辦 frames/BRIEF.md）：
  第 1 排 walk 1～4；第 2 排 sit_eat 1、2、sit_read 1、2；
  第 3 排 soak 1、2、play_back 1、2；第 4 排 stand 1、2、yukata_stand 1、2。
輸出：room/npc/<id>_<姿勢>_<格>.png（2 倍圖），並更新 room/npc/npc_poses.json 該姿勢的 frames、ms。
同一個姿勢的幾格用同一個裁切框（聯集），角色才不會在格與格之間跳動。
"""
import json
import sys
from pathlib import Path

from PIL import Image

from build_npc_poses import SIT_ANCHOR, STAND_H, clear_white, drop_specks

LAYOUT = [
    [("walk", 0), ("walk", 1), ("walk", 2), ("walk", 3)],
    [("sit_eat", 0), ("sit_eat", 1), ("sit_read", 0), ("sit_read", 1)],
    [("soak", 0), ("soak", 1), ("play_back", 0), ("play_back", 1)],
    [("stand", 0), ("stand", 1), ("yukata_stand", 0), ("yukata_stand", 1)],
]
# 每格毫秒；眨眼類用「長、短」交替（大部分時間睜眼）
MS = {"walk": [180] * 4, "sit_eat": [700, 700], "sit_read": [2600, 900], "soak": [2200, 1400],
      "play_back": [260, 260], "stand": [3200, 160], "yukata_stand": [3200, 160]}


def cut(sheet):
    w, h = sheet.width // 4, sheet.height // 4
    m = round(min(w, h) * 0.03)
    poses = {}
    for r, row in enumerate(LAYOUT):
        for c, (name, i) in enumerate(row):
            cell = drop_specks(clear_white(sheet.crop((c * w + m, r * h + m, (c + 1) * w - m, (r + 1) * h - m))))
            poses.setdefault(name, []).append(cell)
    return poses


def union_box(cells):
    boxes = [c.getbbox() for c in cells if c.getbbox()]
    return (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))


def build(pairs, out_dir):
    meta_path = out_dir / "npc_poses.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    for npc_id, path in pairs:
        poses = cut(Image.open(path).convert("RGBA"))
        sb = union_box(poses["stand"])
        k = STAND_H / (sb[3] - sb[1])  # 用站姿高度定縮放，整張同一比例
        for name, cells in poses.items():
            assert len(MS[name]) == len(cells), f"{name}: MS 長度要等於格數"
            box = union_box(cells)
            files = []
            for i, cell in enumerate(cells):
                part = cell.crop(box)
                fn = f"{npc_id}_{name}_{i}.png"
                part.resize((round(part.width * k * 2), round(part.height * k * 2)), Image.LANCZOS).save(out_dir / fn)
                files.append(fn)
            w, h = (box[2] - box[0]) * k, (box[3] - box[1]) * k
            ay = h * SIT_ANCHOR if name.startswith("sit_") else h
            meta[f"{npc_id}_{name}"] = {"file": files[0], "frames": files, "ms": MS[name], "w": round(w, 1),
                                        "h": round(h, 1), "ax": round(w / 2, 1), "ay": round(ay, 1)}
        print(npc_id, {n: round((union_box(c)[3] - union_box(c)[1]) * k) for n, c in poses.items()})
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    out = Path(__file__).resolve().parent.parent / "room" / "npc"
    build([arg.split("=", 1) for arg in sys.argv[1:]], out)
