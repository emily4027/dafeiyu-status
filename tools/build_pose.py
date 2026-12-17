"""單張白底姿勢圖 → 大肥魚在場景用的動作（12/17 騎鯨魚搖搖樂跨坐）。

用法：python tools/build_pose.py <姿勢名> <白底圖.png> <場景高度> <錨點x比例> <錨點y比例>
例：python tools/build_pose.py ride ride_c2.png 64 0.5 0.72
錨點＝坐點（裁邊後的寬、高比例），疊到位置表的 [x, 坐點y, 深度]。
輸出 room/actors/her_<姿勢名>_0.png（2 倍圖），更新 room/actors/actors.json。
"""
import json
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_npc_poses import clear_white, drop_specks  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "room" / "actors"


def build(name, src, height, fx, fy):
    im = drop_specks(clear_white(Image.open(src).convert("RGBA")))
    im = im.crop(im.getbbox())
    k = height / im.height
    w = im.width * k
    fn = f"her_{name}_0.png"
    im.resize((round(w * 2), round(height * 2)), Image.LANCZOS).save(OUT / fn)
    meta_path = OUT / "actors.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    meta[name] = {"frames": [fn], "ms": 0, "w": round(w, 1), "h": round(height, 1),
                  "ax": round(w * fx, 1), "ay": round(height * fy, 1)}
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    print(name, meta[name])


if __name__ == "__main__":
    build(sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5]))
