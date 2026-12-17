"""晚上窗外夜景：場景底圖窗格裡除了木頭窗框，全部做成「夜色窗景」覆蓋圖（正片疊底成夜藍）。

網頁晚上把這張圖疊在底圖上（透明度跟著入夜程度），窗框、紙窗、窗簾不動。
用法：python tools/build_night_windows.py（在 dafeiyu-status 根目錄跑）
窗戶範圍寫在 WINDOWS（場景單位，抓玻璃那一塊；紙窗、窗簾不要框進去）。
"""
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
# 代碼 → (底圖, 場景寬高, 輸出檔, 窗戶範圍 [x0, y0, x1, y1])
SCENES = json.loads((ROOT / "room/scenes/scenes.json").read_text(encoding="utf-8"))
WINDOWS = {
    "home": [[160, 32, 312, 84], [588, 26, 772, 100]],  # 小屋：臥室、書房
    "shop": [[40, 38, 230, 58], [405, 38, 522, 58], [238, 358, 407, 400]],  # 小賣部：上方窗、門口玻璃
    "home_gpt": [[145, 27, 330, 104], [690, 27, 848, 104]],
    "home_gemini": [[147, 35, 315, 92], [650, 40, 730, 112], [650, 112, 664, 166], [664, 112, 732, 168, "view"]],  # 拱窗右下有望遠鏡：那塊只染樹葉天空
    "home_claude": [[224, 31, 292, 89], [684, 31, 750, 89], [224, 89, 292, 96], [684, 89, 754, 96], [750, 31, 754, 89]],  # 第一扇右半是紙窗，不算
}
NIGHT = (52, 64, 120)  # 夜色（正片疊底用：白→夜藍）


def frame(r, g, b):
    """木頭窗框（棕色、不太亮）或很暗的線：保留原樣；窗格裡其他東西（天空、雲、樹葉、花、玻璃反光）都換成夜色。"""
    lum = (r * 3 + g * 6 + b) / 10
    return (r > b + 25 and r >= g - 5 and g >= b - 5 and lum < 175) or lum < 60  # g>=b：粉紅花不算木頭


def view(r, g, b):
    """窗外的樹葉或天空（用在前面有東西擋的窗：只染這些，不染擋在前面的東西）。"""
    lum = (r * 3 + g * 6 + b) / 10
    pink = r > 150 and b > g + 10  # 窗外的粉紅花
    return (g > r + 8 and g >= b - 12 and lum > 50) or (b > r + 25 and g > r and lum > 120) or pink


def build(code, src, size, out):
    im = Image.open(src).convert("RGB")
    k = im.width / size[0]
    over = Image.new("RGBA", im.size, (0, 0, 0, 0))
    px, op = im.load(), over.load()
    n = 0
    for x0, y0, x1, y1, *mode in WINDOWS[code]:
        hit = view if mode else (lambda r, g, b: not frame(r, g, b))
        for y in range(int(y0 * k), min(im.height, int(y1 * k))):
            for x in range(int(x0 * k), min(im.width, int(x1 * k))):
                r, g, b = px[x, y]
                if hit(r, g, b):  # 正片疊底：亮的（天空）變夜藍、暗的（樹影）更暗，看得出輪廓
                    op[x, y] = (r * NIGHT[0] // 255, g * NIGHT[1] // 255, b * NIGHT[2] // 255, 255)
                    n += 1
    over.save(out)
    print(code, out.name, n, "px")


def main():
    build("home", ROOT / "room/room_bg.png", (960, 640), ROOT / "room/room_night.png")
    for code in WINDOWS:
        if code == "home":
            continue
        info = SCENES[code]
        build(code, ROOT / "room/scenes" / info["file"], info["size"], ROOT / f"room/scenes/{code}_night.png")


if __name__ == "__main__":
    main()
