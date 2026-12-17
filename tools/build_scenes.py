"""把原版 Cabin World 的場景圖層（baked/*.layers.json）合成成房間頁用的靜態場景圖。

用法：python tools/build_scenes.py <Cabin World 的 game/assets 路徑>
輸出：room/scenes/<地點代碼>.webp 與 room/scenes/scenes.json（每張圖的場景尺寸）。
"""
import json
import sys
from pathlib import Path

from PIL import Image

# 地點代碼（同小鎮 town.js）→ 原版場景名
SCENES = {"park": "qianxia-park", "shop": "qianxia-shop", "arcade": "world-arcade",
          "onsen": "world-onsen", "restaurant": "world-restaurant"}
OUT_SCALE = 1.5  # 輸出像素／場景單位（房間圖是 1:1，960 寬；這裡稍微高一點讓放大清楚）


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


def build(assets, out_dir):
    baked = assets / "baked"
    meta = {}
    for code, name in SCENES.items():
        spec = json.loads((baked / f"{name}.layers.json").read_text(encoding="utf-8"))
        g = spec["ground"]
        img = ground(baked, g)
        for layer in sorted(spec["layers"], key=lambda l: l["depth"]):
            img.alpha_composite(layer_image(baked, layer), (round(layer["x"] * OUT_SCALE), round(layer["y"] * OUT_SCALE)))
        img.convert("RGB").save(out_dir / f"{code}.webp", quality=88)
        meta[code] = {"file": f"{code}.webp", "size": [g["w"], g["h"]],
                      "objects": {l.get("id") or Path(l["file"]).stem.split(".")[-1]: [l["x"], l["y"], l["w"], l["h"]]
                                  for l in spec["layers"]}}
        print(code, img.size)
    (out_dir / "scenes.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    out = Path(__file__).resolve().parent.parent / "room" / "scenes"
    out.mkdir(parents=True, exist_ok=True)
    build(Path(sys.argv[1]), out)
