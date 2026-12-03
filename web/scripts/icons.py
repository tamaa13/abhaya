# The raster icons, drawn from the Wordmark's mark (components/shell/Wordmark.tsx: one candle, a wick 1.5 wide and 18
# tall through a body 8.5 by 9 that sits on the middle half), in ink on the paper ground, on whole pixels so they stay
# sharp. (src/app/icon.svg is the same mark for browsers that take an SVG; it follows the light or dark tab bar.)
#   python3 scripts/icons.py      writes src/app/icon.png (32), src/app/apple-icon.png (180), public/favicon.ico (16, 32)
from PIL import Image, ImageDraw

PAPER = (246, 245, 241, 255)  # --paper
INK = (23, 23, 26, 255)  # --ink


def tile(size, radius, wick, body_w, top, height):
    """the mark centred on a paper tile: the wick `height` tall from `top`, the body on its middle half"""
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if radius:
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=PAPER)
    else:
        d.rectangle([0, 0, size - 1, size - 1], fill=PAPER)
    c = size // 2
    d.rectangle([c - wick // 2, top, c - wick // 2 + wick - 1, top + height - 1], fill=INK)
    d.rectangle([c - body_w // 2, top + height // 4, c - body_w // 2 + body_w - 1, top + height // 4 + height // 2 - 1], fill=INK)
    return im


icon32 = tile(32, 6, 2, 12, 4, 24)
icon16 = tile(16, 3, 2, 8, 2, 12)
apple = tile(180, 0, 10, 52, 36, 108)
icon32.save("src/app/icon.png", optimize=True)
apple.convert("RGB").save("src/app/apple-icon.png", optimize=True)
icon32.save("public/favicon.ico", sizes=[(16, 16), (32, 32)], append_images=[icon16])
print("wrote src/app/icon.png, src/app/apple-icon.png, public/favicon.ico")
