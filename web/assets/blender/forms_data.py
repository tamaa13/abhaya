"""
Form sketches for the hero, step 1 and 3 (system Python with Pillow; Blender's Python has no Pillow).

  python3 forms_data.py data    reads the 10 Oct 2025 SOL tape (ab-bots' fixture) and levels.json, and writes
                                .render/forms/data.json (curve, candles, levels in plate coordinates) and the
                                engraving masks the plate's material reads (ticks, numerals, caption, fiducials)
  python3 forms_data.py sheet   puts the rendered tiles on one contact sheet over #0f0f0f

Everything drawn is the real tape: 1-minute closes 20:00-22:00 UTC (the low pinned at its true value), 10-minute
candles, and the two hours as one candle. The curve is lightly smoothed so it can be milled; that is a simplification
and the README says so.
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, ".render", "forms")
FIXTURE = os.path.normpath(os.path.join(HERE, "..", "..", "..", "bots", "fixtures", "replay-2025-10-10.coinbase.json"))
LEVELS = json.load(open(os.path.join(HERE, "levels.json")))
T0, T1 = 1760126400, 1760133600          # 20:00 -> 22:00 UTC

# the plate, in scene units (the scene is built ten times life size, so the studio rig keeps its scale)
PW, PH = 3.0, 1.9
FX0, FX1, FY0, FY1 = -1.20, 1.34, -0.67, 0.79   # the chart field on the plate
P0, P1 = 157.5, 212.5                           # dollars at the field's bottom and top
PX = 1500                                        # mask pixels per scene unit

FONT = next((p for p in ("/System/Library/Fonts/Supplemental/DIN Alternate Bold.ttf", "/System/Library/Fonts/Helvetica.ttc") if os.path.exists(p)), None)


def X(t):
    return FX0 + (t - T0) / (T1 - T0) * (FX1 - FX0)


def Y(p):
    return FY0 + (p - P0) / (P1 - P0) * (FY1 - FY0)


def load():
    d = json.load(open(FIXTURE))
    col = {k: i for i, k in enumerate(d["columns"])}
    rows = [r for r in d["assets"]["SOL"]["candles"] if T0 <= r[col["t"]] <= T1]
    return [dict(t=r[col["t"]], o=r[col["open"]], h=r[col["high"]], l=r[col["low"]], c=r[col["close"]]) for r in rows]


def candles(bars, step):
    out = []
    t = T0
    while t < T1:
        rs = [b for b in bars if t <= b["t"] < t + step]
        if rs:
            out.append(dict(t=t, o=rs[0]["o"], h=max(b["h"] for b in rs), l=min(b["l"] for b in rs), c=rs[-1]["c"]))
        t += step
    return out


def curve(bars):
    """1-minute closes, the low pinned at its true value, smoothed once (binomial) and corner-cut once (Chaikin)."""
    low_t = LEVELS["low"]["t"]
    pts = [(b["t"], LEVELS["low"]["price"] if b["t"] == low_t else b["c"]) for b in bars]
    pin = next(i for i, (t, _) in enumerate(pts) if t == low_t)
    sm = []
    for i, (t, p) in enumerate(pts):
        if i in (0, len(pts) - 1) or i == pin:
            sm.append((t, p))
        else:
            sm.append((t, 0.25 * pts[i - 1][1] + 0.5 * p + 0.25 * pts[i + 1][1]))
    out = [sm[0]]
    for i in range(len(sm) - 1):
        (ta, pa), (tb, pb) = sm[i], sm[i + 1]
        if i + 1 == pin or i == pin:
            # keep the low itself as a vertex
            out.append((0.5 * ta + 0.5 * tb, 0.5 * pa + 0.5 * pb))
            if i + 1 == pin:
                out.append((tb, pb))
            continue
        out.append((0.75 * ta + 0.25 * tb, 0.75 * pa + 0.25 * pb))
        out.append((0.25 * ta + 0.75 * tb, 0.25 * pa + 0.75 * pb))
    out.append(sm[-1])
    return out


def px(x, y):
    return ((x + PW / 2) * PX, (PH / 2 - y) * PX)


def text(dr, s, x, y, h, anchor):
    f = ImageFont.truetype(FONT, int(h * PX * 1.38)) if FONT else ImageFont.load_default()
    dr.text(px(x, y), s, fill=255, font=f, anchor=anchor)


def mask(name, line):
    im = Image.new("L", (int(PW * PX), int(PH * PX)), 0)
    dr = ImageDraw.Draw(im)

    def seg(x0, y0, x1, y1, w):
        dr.line([px(x0, y0), px(x1, y1)], fill=255, width=max(1, int(w * PX)))

    # price scale on the left margin: a tick a dollar, longer every five, numerals every ten
    xr = FX0 - 0.035
    for p in range(158, 213):
        ln = 0.075 if p % 10 == 0 else 0.048 if p % 5 == 0 else 0.022
        seg(xr - ln, Y(p), xr, Y(p), 0.0075 if p % 5 == 0 else 0.005)
        if p % 10 == 0:
            text(dr, str(p), xr - 0.095, Y(p), 0.034, "rm")
    # time scale along the bottom: a tick every five minutes, longer every fifteen, numerals every half hour
    yt = FY0 - 0.035
    for m in range(0, 121, 5):
        t = T0 + m * 60
        ln = 0.075 if m % 30 == 0 else 0.048 if m % 15 == 0 else 0.022
        seg(X(t), yt, X(t), yt - ln, 0.0075 if m % 15 == 0 else 0.005)
        if m % 30 == 0:
            text(dr, f"{20 + m // 60}:{m % 60:02d}", X(t), yt - 0.098, 0.030, "mt")
    text(dr, "SOL/USD  ·  10 OCT 2025  ·  20:00–22:00 UTC", FX0, PH / 2 - 0.085, 0.030, "lm")
    # fiducials on the top margin: a ring and a dot
    for fx in (FX1 - 0.02, FX1 - 0.16):
        cx, cy = px(fx, PH / 2 - 0.085)
        for r, v in ((0.026, 255), (0.016, 0), (0.006, 255)):
            dr.ellipse([cx - r * PX, cy - r * PX, cx + r * PX, cy + r * PX], fill=v)
    if line:
        # the groove version: the price line and the liquidation line are engraved and filled dark
        dr.line([px(x, y) for x, y in line], fill=255, width=int(0.021 * PX), joint="curve")
        seg(FX0, Y(LEVELS["bare"]), FX1, Y(LEVELS["bare"]), 0.013)
    path = os.path.join(OUT, name)
    im.save(path)
    return path


def data():
    os.makedirs(OUT, exist_ok=True)
    bars = load()
    cv = [(X(t), Y(p)) for t, p in curve(bars)]
    c10 = candles(bars, 600)
    two = candles(bars, 7200)[0]
    d = dict(
        plate=dict(w=PW, h=PH, field=[FX0, FX1, FY0, FY1], y_liq=Y(LEVELS["bare"]), y_cov=Y(LEVELS["covered"]), y_low=Y(LEVELS["low"]["price"])),
        curve=cv,
        candles10=c10,
        candle2h=two,
        levels=dict(bare=LEVELS["bare"], covered=LEVELS["covered"], low=LEVELS["low"]["price"], entry=LEVELS["entry"]["price"]),
        mask_groove=mask("mask-groove.png", cv),
        mask_relief=mask("mask-relief.png", None),
    )
    json.dump(d, open(os.path.join(OUT, "data.json"), "w"))
    print("curve points", len(cv), "| 10-min candles", len(c10), "| 2h candle", two)


def sheet():
    rows = [
        ("plate", "(a) Chart plate: price as an engraved groove", ("top", "tilt")),
        ("relief", "(a2) Chart plate: price as the edge of a milled pocket", ("top", "tilt")),
        ("candles", "(b) Candle bars: twelve 10-minute candles", ("front", "tilt")),
        ("wick", "(c) One wick: 20:00-22:00 as a single candle", ("front", "tilt")),
    ]
    rows = [r for r in rows if all(os.path.exists(os.path.join(OUT, f"{r[0]}-{v}.png")) for v in r[2])]
    tw, th, pad, cap = 800, 500, 2, 34
    W = tw * 2 + pad
    H = len(rows) * (th + cap + pad)
    bg = (15, 15, 15)
    im = Image.new("RGB", (W, H), bg)
    dr = ImageDraw.Draw(im)
    f = ImageFont.truetype("/System/Library/Fonts/SFNSMono.ttf", 15) if os.path.exists("/System/Library/Fonts/SFNSMono.ttf") else ImageFont.load_default()
    names = dict(top="near top-down", tilt="35° tilt", front="front")
    for i, (form, label, views) in enumerate(rows):
        y = i * (th + cap + pad)
        dr.rectangle([0, y, W, y + cap], fill=(26, 26, 27))
        dr.text((12, y + 9), label.upper(), fill=(190, 188, 182), font=f)
        for j, v in enumerate(views):
            tile = Image.open(os.path.join(OUT, f"{form}-{v}.png")).convert("RGBA").resize((tw, th), Image.LANCZOS)
            x = j * (tw + pad)
            im.paste(tile, (x, y + cap), tile)
            dr.text((x + tw - 150, y + 9), names[v].upper(), fill=(120, 119, 116), font=f)
    path = os.path.join(OUT, "forms-sheet.png")
    im.save(path)
    print(path)


if __name__ == "__main__":
    {"data": data, "sheet": sheet}[sys.argv[1] if len(sys.argv) > 1 else "data"]()
