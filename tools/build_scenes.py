"""把原版 Cabin World 的場景圖層（baked/*.layers.json）合成成房間頁用的靜態場景圖。

用法：python tools/build_scenes.py <Cabin World 的 game/assets 路徑> [homes=<鄰居家原圖資料夾>]
輸出：room/scenes/<地點代碼>.webp 與 room/scenes/scenes.json（每張圖的場景尺寸）。
鄰居家（home_gpt、home_gemini、home_claude）是另外生的整張室內圖（家具畫在圖裡），
給 homes= 就從該資料夾的 <代碼>.png 重做；沒給就沿用 scenes.json 裡已有的鄰居家。
"""
import json
import sys
from pathlib import Path

from PIL import Image

# 地點代碼（同小鎮 town.js）→ 原版場景名
SCENES = {"park": "qianxia-park", "shop": "qianxia-shop", "arcade": "world-arcade",
          "onsen": "world-onsen", "restaurant": "world-restaurant"}
OUT_SCALE = 1.5  # 輸出像素／場景單位（房間圖是 1:1，960 寬；這裡稍微高一點讓放大清楚）
# 不烤進底圖、另外輸出的圖層：角色要能坐在它們後面（例：坐在餐桌後吃飯，桌子要蓋住她的腿）
FRONT = "all"  # 0.2：所有家具都另外輸出、跟人物一起照深度排，站在家具後面時下半身會被擋住
STAND_H = 76  # 大肥魚站姿高度（場景單位，跟房間 pose_stand_front 一致）


def warp_axis(img, pairs, length, axis):
    """依分段對應（圖片像素→場景座標）把圖沿一個軸拉伸成 length 場景單位（乘 OUT_SCALE）。"""
    size = list(img.size)
    out_len = round(length * OUT_SCALE)
    out = Image.new("RGBA", (out_len, size[1]) if axis == 0 else (size[0], out_len))
    for (a0, s0), (a1, s1) in zip(pairs, pairs[1:]):
        if a1 <= a0 or s1 <= s0:
            continue
        box = (a0, 0, a1, size[1]) if axis == 0 else (0, a0, size[0], a1)
        part = img.crop(box)
        t0, t1 = round(s0 * OUT_SCALE), round(s1 * OUT_SCALE)
        part = part.resize((t1 - t0, size[1]) if axis == 0 else (size[0], t1 - t0), Image.LANCZOS)
        out.paste(part, (t0, 0) if axis == 0 else (0, t0))
    return out


def ground(base, g):
    img = Image.open(base / g["file"]).convert("RGBA")
    reg = g.get("registration") or {}
    xs = reg.get("x") or [[0, 0], [img.width, g["w"]]]
    ys = reg.get("y") or [[0, 0], [img.height, g["h"]]]
    img = warp_axis(img, xs, g["w"], 0)
    img = warp_axis(img, ys, g["h"], 1)
    for p in g.get("patches", []):
        patch = Image.open(base / p["file"]).convert("RGBA")
        (px0, sx0), (px1, sx1) = p["registration"]["x"]
        (py0, sy0), (py1, sy1) = p["registration"]["y"]
        # 補丁的對應：補丁像素 → 場景座標（線性）
        w = round((sx1 - sx0) * OUT_SCALE * patch.width / (px1 - px0))
        h = round((sy1 - sy0) * OUT_SCALE * patch.height / (py1 - py0))
        x = round((sx0 - px0 * (sx1 - sx0) / (px1 - px0)) * OUT_SCALE)
        y = round((sy0 - py0 * (sy1 - sy0) / (py1 - py0)) * OUT_SCALE)
        img.alpha_composite(patch.resize((w, h), Image.LANCZOS), (max(x, 0), max(y, 0)))
    return img


def layer_image(base, layer):
    img = Image.open(base / layer["file"]).convert("RGBA")
    if layer.get("region"):
        x, y, w, h = layer["region"]
        img = img.crop((x, y, x + w, y + h))
    W, H = round(layer["w"] * OUT_SCALE), round(layer["h"] * OUT_SCALE)
    if layer.get("fit_art"):
        k = min(W / img.width, H / img.height)
        art = img.resize((max(1, round(img.width * k)), max(1, round(img.height * k))), Image.LANCZOS)
        box = Image.new("RGBA", (W, H))
        box.alpha_composite(art, ((W - art.width) // 2, H - art.height))  # 置中、貼底
        return box
    return img.resize((W, H), Image.LANCZOS)


# 原版沒有、另外生圖補的家具（tools/cut_prop.py 去背），跟原版圖層一起照深度排
EXTRA_FRONTS = {
    "onsen": [{"file": "onsen_counter.png", "x": 405, "y": 489, "w": 150, "h": 78.9, "depth": 567.9}],  # 12/17 接待櫃台
}
HOMES = ("home_gpt", "home_gemini", "home_claude")
HOME_SIZE = (960, 640)  # 鄰居家的場景單位（同房間）


def build_homes(src, out_dir, meta):
    """鄰居家整張圖 → <代碼>.webp（OUT_SCALE 倍），家具都在圖裡，所以沒有 front 圖層。"""
    for code in HOMES:
        path = Path(src) / f"{code}.png"
        if not path.exists():
            continue
        img = Image.open(path).convert("RGB").resize(
            (round(HOME_SIZE[0] * OUT_SCALE), round(HOME_SIZE[1] * OUT_SCALE)), Image.LANCZOS)
        img.save(out_dir / f"{code}.webp", quality=88)
        meta[code] = {"file": f"{code}.webp", "size": list(HOME_SIZE), "front": [], "objects": {}}
        print(code, img.size)


# 網站自己重畫過的前景圖層（重建時保留，不用原版蓋回）：檔名 → 位置大小（場景單位）
# park_rider：鯨魚搖搖樂加紅座墊（12/17 三方評分 cand_1，原圖 Data/Astrbot/outputs/whale_rider）
REDRAWN = {"park_rider.png": {"x": 275, "y": 442.5, "w": 78, "h": 70}}


def build(assets, out_dir, homes=None):
    baked = assets / "baked"
    old = out_dir / "scenes.json"
    old = json.loads(old.read_text(encoding="utf-8")) if old.exists() else {}
    meta = {code: old[code] for code in HOMES if code in old}  # 沒給 homes= 就保留原本的鄰居家
    if homes:
        build_homes(homes, out_dir, meta)
    for code, name in SCENES.items():
        spec = json.loads((baked / f"{name}.layers.json").read_text(encoding="utf-8"))
        g = spec["ground"]
        img = ground(baked, g)
        fronts = []
        for layer in sorted(spec["layers"], key=lambda l: l["depth"]):
            lid = layer.get("id") or Path(layer["file"]).stem.split(".")[-1]
            im = layer_image(baked, layer)
            if FRONT == "all" or lid.startswith(FRONT.get(code, ())):
                name = f"{code}_{lid}.png"
                if name in REDRAWN:  # 重畫過的圖層：不覆蓋圖檔，用重畫版的位置大小
                    fronts.append({"file": name, **REDRAWN[name], "depth": layer["depth"]})
                    continue
                im.save(out_dir / name)
                fronts.append({"file": name, "x": layer["x"], "y": layer["y"], "w": layer["w"], "h": layer["h"],
                               "depth": layer["depth"]})
                continue
            img.alpha_composite(im, (round(layer["x"] * OUT_SCALE), round(layer["y"] * OUT_SCALE)))
        img.convert("RGB").save(out_dir / f"{code}.webp", quality=88)
        fronts += EXTRA_FRONTS.get(code, [])
        meta[code] = {"file": f"{code}.webp", "size": [g["w"], g["h"]], "front": fronts,
                      "objects": {l.get("id") or Path(l["file"]).stem.split(".")[-1]: [l["x"], l["y"], l["w"], l["h"]]
                                  for l in spec["layers"]}}
        print(code, img.size)
    (out_dir / "scenes.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")


def cells(sheet, cols, rows, picks):
    w, h = sheet.width // cols, sheet.height // rows
    return [sheet.crop((c * w, r * h, (c + 1) * w, (r + 1) * h)) for r, c in picks]


def build_actors(assets, out_dir):
    """大肥魚在場景用的動作格（原版 Cabin World 圖，CC BY 4.0）。
    每個動作存 2 倍圖，actors.json 記：frames、每格毫秒、寬高與錨點（場景單位；錨點＝腳底或坐點）。"""
    walk = Image.open(assets / "actors/xiaojingyu-walk.png").convert("RGBA")
    ract = Image.open(assets / "restaurant/xiaojingyu-actions.png").convert("RGBA")
    yuk = Image.open(assets / "actors/xiaojingyu-yukata.png").convert("RGBA")
    sit = Image.open(assets / "shared-sit/avatars/xiaojingyu-sit-idle.png").convert("RGBA")
    walk_k = STAND_H / (walk.crop((0, 0, walk.width // 4, walk.height // 4)).getbbox()[3]
                        - walk.crop((0, 0, walk.width // 4, walk.height // 4)).getbbox()[1])
    yuk_k = STAND_H / (yuk.crop((0, 0, yuk.width // 4, yuk.height // 6)).getbbox()[3]
                       - yuk.crop((0, 0, yuk.width // 4, yuk.height // 6)).getbbox()[1])
    poses = {  # 名稱: (格子們, 縮放, 錨點（格內像素；None＝底部中間）, 每格毫秒)
        "walk_s": (cells(walk, 4, 4, [(0, i) for i in range(4)]), walk_k, None, 180),
        "back": (cells(walk, 4, 4, [(3, 0)]), walk_k, None, 0),
        "eat_s": (cells(ract, 4, 6, [(4, 0), (5, 0)]), 0.24896, (128, 176.64), 600),
        "sit_s": ([sit.crop((0, 0, 627, 627))], 0.125, (328, 463), 0),
        "soak": (cells(yuk, 4, 6, [(5, i) for i in range(4)]), yuk_k, None, 900),
        "yukata_s": (cells(yuk, 4, 6, [(0, 3)]), yuk_k, None, 0),
    }
    meta = {}
    for name, (frames, k, anchor, ms) in poses.items():
        box = frames[0].getbbox()
        for f in frames[1:]:
            b = f.getbbox(); box = (min(box[0], b[0]), min(box[1], b[1]), max(box[2], b[2]), max(box[3], b[3]))
        ax, ay = anchor if anchor else ((box[0] + box[2]) / 2, box[3])
        files = []
        for i, f in enumerate(frames):
            part = f.crop(box)
            part = part.resize((round(part.width * k * 2), round(part.height * k * 2)), Image.LANCZOS)
            fn = f"her_{name}_{i}.png"; part.save(out_dir / fn); files.append(fn)
        meta[name] = {"frames": files, "ms": ms, "w": round((box[2] - box[0]) * k, 1), "h": round((box[3] - box[1]) * k, 1),
                      "ax": round((ax - box[0]) * k, 1), "ay": round((ay - box[1]) * k, 1)}
    (out_dir / "actors.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    print("actors", {k: (v["w"], v["h"], len(v["frames"])) for k, v in meta.items()})


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent / "room"
    out = root / "scenes"
    out.mkdir(parents=True, exist_ok=True)
    homes = next((arg.split("=", 1)[1] for arg in sys.argv[2:] if arg.startswith("homes=")), None)
    build(Path(sys.argv[1]), out, homes)
    actors = root / "actors"
    actors.mkdir(exist_ok=True)
    build_actors(Path(sys.argv[1]), actors)
