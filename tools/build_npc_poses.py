"""把鄰居的姿勢表（2×3 格、白底）切成房間頁場景用的小圖。

用法：python tools/build_npc_poses.py <id>=<姿勢表.png> [<id>=<姿勢表.png> ...]
格子順序（照生圖交辦 BRIEF）：上排 sit_eat、sit_read、play_back；下排 yukata_stand、soak、walk。
輸出：room/npc/<id>_<姿勢>.png（2 倍圖）與 room/npc/npc_poses.json（寬高、錨點，場景單位）。
錨點：站姿、背影、走路、泡湯＝底部中間；坐姿＝坐點（高度 80% 處）。
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

ORDER = [["sit_eat", "sit_read", "play_back"], ["yukata_stand", "soak", "walk"]]
STAND_H = 78  # 鄰居站姿高度（場景單位，跟 room/npc/<id>.png 一致）
SIT_ANCHOR = 0.8


def clear_white(img):
    """從格子邊緣灌水把白底變透明；角色有深色描邊擋著，不會吃進白衣服。"""
    img = img.copy()
    w, h = img.size
    seeds = [(x, y) for x in range(0, w, max(1, w // 12)) for y in (0, h - 1)]
    seeds += [(x, y) for y in range(0, h, max(1, h // 12)) for x in (0, w - 1)]
    for seed in seeds:
        r, g, b, a = img.getpixel(seed)
        if a and r > 235 and g > 235 and b > 235:
            ImageDraw.floodfill(img, seed, (0, 0, 0, 0), thresh=30)
    return img


def drop_specks(img):
    """只留大塊的圖形：比最大那塊小很多的碎片（隔壁格的呆毛、髮尾）清掉。"""
    mask = img.getchannel("A").point(lambda a: 255 if a > 20 else 0)
    parts = []
    work = mask.copy()
    while True:
        box = work.getbbox()
        if not box:
            break
        x0, y0 = box[0], box[1]
        seed = next((x, y0) for x in range(x0, box[2]) if work.getpixel((x, y0)))
        ImageDraw.floodfill(work, seed, 128)
        part = work.point(lambda v: 255 if v == 128 else 0)
        area = part.histogram()[255]
        parts.append((area, part))
        work = work.point(lambda v: 0 if v == 128 else v)
    if len(parts) <= 1:
        return img
    biggest = max(a for a, _ in parts)
    keep = Image.new("L", img.size, 0)
    for area, part in parts:
        if area >= biggest * 0.05:
            keep.paste(255, mask=part)
    out = img.copy()
    out.putalpha(Image.composite(img.getchannel("A"), Image.new("L", img.size, 0), keep))
    return out


def cut(sheet):
    w, h = sheet.width // 3, sheet.height // 2
    out = {}
    for r, row in enumerate(ORDER):
        for c, name in enumerate(row):
            m = round(min(w, h) * 0.03)  # 邊緣內縮，免得切到隔壁格伸過來的頭髮
            cell = drop_specks(clear_white(sheet.crop((c * w + m, r * h + m, (c + 1) * w - m, (r + 1) * h - m))))
            box = cell.getbbox()
            out[name] = cell.crop(box) if box else cell
    return out


def build(pairs, out_dir):
    meta_path = out_dir / "npc_poses.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    for npc_id, path in pairs:
        cells = cut(Image.open(path).convert("RGBA"))
        k = STAND_H / max(cells["yukata_stand"].height, cells["walk"].height)  # 用站姿高度定縮放，整張同一比例
        for name, im in cells.items():
            w, h = im.width * k, im.height * k
            im.resize((round(w * 2), round(h * 2)), Image.LANCZOS).save(out_dir / f"{npc_id}_{name}.png")
            ay = h * SIT_ANCHOR if name.startswith("sit_") else h
            meta[f"{npc_id}_{name}"] = {"file": f"{npc_id}_{name}.png", "w": round(w, 1), "h": round(h, 1),
                                        "ax": round(w / 2, 1), "ay": round(ay, 1)}
        print(npc_id, {n: (round(c.width * k), round(c.height * k)) for n, c in cells.items()})
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    out = Path(__file__).resolve().parent.parent / "room" / "npc"
    build([arg.split("=", 1) for arg in sys.argv[1:]], out)
