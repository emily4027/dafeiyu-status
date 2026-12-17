"""把洋紅底（#FF00FF）的生圖家具去背、裁邊，存成場景前景圖層。

用法：python tools/cut_prop.py <原圖.png> <輸出.png> <場景寬度單位>
輸出圖是 OUT_SCALE（1.5）倍場景單位，印出場景寬高給 build_scenes.py 的 EXTRA_FRONTS 用。
"""
import sys

from PIL import Image

OUT_SCALE = 1.5


def cut(src, dst, width):
    im = Image.open(src).convert("RGBA")
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, _ = px[x, y]
            if r > 180 and b > 180 and g < 110:  # 洋紅底與邊緣的洋紅雜點
                px[x, y] = (0, 0, 0, 0)
    im = im.crop(im.getbbox())
    h = round(width * im.height / im.width, 1)
    im.resize((round(width * OUT_SCALE), round(h * OUT_SCALE)), Image.LANCZOS).save(dst)
    print(dst, "場景尺寸", width, h)


if __name__ == "__main__":
    cut(sys.argv[1], sys.argv[2], float(sys.argv[3]))
