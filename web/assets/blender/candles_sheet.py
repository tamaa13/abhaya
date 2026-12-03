"""
Sheets for the candle-row hero (system Python with Pillow).

  python3 candles_sheet.py board     the storyboard frames over #0f0f0f, one sheet, with the beat under each
  python3 candles_sheet.py versus    1:1 crops beside the reference frames (pass the folder that holds f120.png / f220.png)
  python3 candles_sheet.py flat      each frame flattened over #0f0f0f as its own PNG

Frames are read from .render/candles (written by candles.py with a transparent film).
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
D = os.path.join(HERE, ".render", "candles")
BG = (15, 15, 15)
BEATS = [
    ("1-calm", "1  CALM", "20:00-20:45 UTC. Three quiet candles hang from the rails."),
    ("2-crash-start", "2  CRASH START", "The 20:45 candle is lowered between the rails."),
    ("3-wick-reaches-glass", "3  THE WICK REACHES THE GLASS", "20:59. Low 193.06, under the bare 10x liquidation price 193.55. It closed at 197.05."),
    ("4-through-glass", "4  THROUGH THE GLASS", "21:00 is through. The 21:15 candle is passing the blade."),
    ("5-held", "5  HELD", "The low, 176.85, hangs above the steel: 162.40, where the protected long is liquidated."),
    ("6-final", "6  FINAL", "The rebound, and the whole row at 35 degrees."),
]


def font(size):
    for p in ("/System/Library/Fonts/SFNSMono.ttf", "/System/Library/Fonts/Menlo.ttc"):
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def flat(name):
    im = Image.open(os.path.join(D, f"{name}.png")).convert("RGBA")
    bg = Image.new("RGBA", im.size, (*BG, 255))
    bg.alpha_composite(im)
    return bg.convert("RGB")


def board(suffix=""):
    tw, th, cap, gap = 1000, 625, 58, 2
    W, H = tw * 2 + gap, 3 * (th + cap) + 2 * gap
    sheet = Image.new("RGB", (W, H), (34, 34, 35))
    dr = ImageDraw.Draw(sheet)
    f1, f2 = font(17), font(14)
    for i, (name, title, line) in enumerate(BEATS):
        x, y = (i % 2) * (tw + gap), (i // 2) * (th + cap + gap)
        sheet.paste(flat(name + suffix).resize((tw, th), Image.LANCZOS), (x, y))
        dr.rectangle([x, y + th, x + tw, y + th + cap], fill=(24, 24, 25))
        dr.text((x + 16, y + th + 9), title, fill=(232, 229, 222), font=f1)
        dr.text((x + 16, y + th + 33), line.replace("hang from the rails", "stand on their pins").replace("lowered between the rails", "lowered onto its pin").replace("hangs above", "stops above") if suffix else line, fill=(150, 148, 143), font=f2)
    out = os.path.join(D, f"storyboard{suffix}.png")
    sheet.save(out)
    print(out)


def versus(ref):
    pairs = [("f120", "3-wick-reaches-glass", (400, 250), (480, 180)), ("f220", "6-final", (560, 280), (470, 230))]
    cw, ch = 800, 500
    sheet = Image.new("RGB", (cw * 2 + 2, len(pairs) * (ch + 2) - 2), (34, 34, 35))
    dr = ImageDraw.Draw(sheet)
    f = font(14)
    for i, (r, ours, ro, oo) in enumerate(pairs):
        a = Image.open(os.path.join(ref, f"{r}.png")).convert("RGBA")
        ab = Image.new("RGBA", a.size, (*BG, 255))
        ab.alpha_composite(a)
        y = i * (ch + 2)
        sheet.paste(ab.convert("RGB").crop((ro[0], ro[1], ro[0] + cw, ro[1] + ch)), (0, y))
        sheet.paste(flat(ours).crop((oo[0], oo[1], oo[0] + cw, oo[1] + ch)), (cw + 2, y))
        dr.text((12, y + 10), f"REFERENCE {r}  1:1", fill=(150, 148, 143), font=f)
        dr.text((cw + 14, y + 10), f"OURS {ours}  1:1", fill=(150, 148, 143), font=f)
    out = os.path.join(D, "versus.png")
    sheet.save(out)
    print(out)


def flats():
    for name, _, _ in BEATS:
        p = os.path.join(D, f"frame-{name}.png")
        flat(name).save(p)
        print(p)
    alt = os.path.join(D, "6-final-alt-standing.png")
    if os.path.exists(alt):
        flat("6-final-alt-standing").save(os.path.join(D, "frame-alt-standing.png"))


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "board"
    if cmd == "board":
        board(sys.argv[2] if len(sys.argv) > 2 else "")
    elif cmd == "versus":
        versus(sys.argv[2])
    else:
        flats()
