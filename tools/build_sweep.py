"""把掃地動作表（2×2、白底）切成房間頁打工場景用的動畫格（12/17「打掃環境」）。

用法：python tools/build_sweep.py <id>=<動作表.png> [...]（id：fish、gpt、gemini、claude）
格子排法（照生圖交辦 outputs/town_sweep/BRIEF.md）：左上站姿（只拿來對齊大小）、右上掃地 1、左下掃地 2、右下掃地 3。
播放順序 1→2→3→2。輸出 2 倍圖：
  fish → room/actors/her_sweep_<格>.png，更新 room/actors/actors.json 的 sweep；
  鄰居 → room/npc/<id>_sweep_<格>.png，更新 room/npc/npc_poses.json 的 <id>_sweep。
同一個動作的幾格用同一個裁切框（聯集），角色才不會在格與格之間跳動。
"""
import json
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_npc_poses import STAND_H as NPC_STAND_H, clear_white, drop_specks  # noqa: E402

HER_STAND_H = 76  # 大肥魚站姿高度（同 build_scenes.STAND_H）
ORDER = [0, 1, 2, 1]  # 掃地 1→2→3→2
MS = 320
ROOM = Path(__file__).resolve().parent.parent / "room"


def cells(sheet):
    w, h = sheet.width // 2, sheet.height // 2
    m = round(min(w, h) * 0.03)
    return [drop_specks(clear_white(sheet.crop((c * w + m, r * h + m, (c + 1) * w - m, (r + 1) * h - m))))
            for r in range(2) for c in range(2)]


def union_box(parts):
    boxes = [p.getbbox() for p in parts if p.getbbox()]
    return (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))


def build(who, path):
    stand, *sweep = cells(Image.open(path).convert("RGBA"))
    sb = stand.getbbox()
    k = (HER_STAND_H if who == "fish" else NPC_STAND_H) / (sb[3] - sb[1])  # 用站姿高度定縮放
    box = union_box(sweep)
    out = ROOM / ("actors" if who == "fish" else "npc")
    names = []
    for i, part in enumerate(sweep):
        part = part.crop(box)
        fn = f"her_sweep_{i}.png" if who == "fish" else f"{who}_sweep_{i}.png"
        part.resize((round(part.width * k * 2), round(part.height * k * 2)), Image.LANCZOS).save(out / fn)
        names.append(fn)
    frames = [names[i] for i in ORDER]
    w, h = (box[2] - box[0]) * k, (box[3] - box[1]) * k
    # 錨點：腳底＝站姿格的腳底（掃把頭可能比腳低、伸到旁邊，不影響站位）；每格角色位置相同（交辦規格）
    ax = ((sb[0] + sb[2]) / 2 - box[0]) * k
    ay = (sb[3] - box[1]) * k
    if who == "fish":
        meta_path = out / "actors.json"
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        meta["sweep"] = {"frames": frames, "ms": MS, "w": round(w, 1), "h": round(h, 1), "ax": round(ax, 1), "ay": round(ay, 1)}
    else:
        meta_path = out / "npc_poses.json"
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        meta[f"{who}_sweep"] = {"file": frames[0], "frames": frames, "ms": [MS] * len(frames), "w": round(w, 1),
                                "h": round(h, 1), "ax": round(ax, 1), "ay": round(ay, 1)}
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    print(who, "高", round(h), "寬", round(w))


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        build(*arg.split("=", 1))
