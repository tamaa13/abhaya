"""
Abhaya hero, third round: the chart as a physical object. The form is the REAL SOL/USD tape of the 10 Oct 2025 crash
(Coinbase 1-minute candles, ab-bots' fixture), 19:40-22:40 UTC. Two horizontal plates cross it: the level where a 10x
long opened before the crash is liquidated without protection (the wick goes through it) and the lower level with
protection (the wick stops short of it). A saffron sphere, the position, rides the line. Staged with the Canary Court
vault film's materials, world, lights and render settings (imported from that repo; vendored before the final render).
No emissive material, no compositing.

  blender -b --factory-startup -P web/assets/blender/concepts3.py -- --concept ribbon|columns|slab [--pct 50]
"""
import argparse
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.expanduser("~/projects/near-redteam-site/site/assets/blender"))
import vault as V  # noqa: E402

FIXTURE = os.path.expanduser("~/Projects/abhaya-bots/bots/fixtures/replay-2025-10-10.coinbase.json")
T0, T1 = 1760125200, 1760136000          # 19:40 -> 22:40 UTC
SAFFRON = (0.40, 0.155, 0.018)
STEEL = (0.56, 0.565, 0.57)
BRASS = (0.80, 0.60, 0.30)
LEN, DEPTH = 2.3, 0.40                    # the chart's length (x) and depth (y)
Z_LO, Z_HI = 0.07, 1.02                   # where the price range sits above the base
P_LO, P_HI = 173.0, 208.0                 # price range mapped onto it
ENTRY_T = 1760126400                      # 20:00 UTC: where the position is opened
LIQ_BARE, LIQ_PROT = 0.0526, 0.145        # distance to liquidation at 10x: without / with protection (lib/engine)


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--concept", default="ribbon", choices=["ribbon", "columns", "slab"])
    ap.add_argument("--pct", type=int, default=100)
    ap.add_argument("--samples", type=int, default=256)
    ap.add_argument("--noise", type=float, default=0.012)
    ap.add_argument("--exposure", type=float, default=None)
    ap.add_argument("--out", default=os.path.join(HERE, ".render", "concepts3"))
    ap.add_argument("--cpu", action="store_true")
    return ap.parse_args(argv)


def load():
    d = json.load(open(FIXTURE))
    col = {k: i for i, k in enumerate(d["columns"])}
    rows = [r for r in d["assets"]["SOL"]["candles"] if T0 <= r[col["t"]] <= T1]
    return [dict(t=r[col["t"]], o=r[col["open"]], h=r[col["high"]], l=r[col["low"]], c=r[col["close"]]) for r in rows]


X = lambda t: -LEN / 2 + LEN * (t - T0) / (T1 - T0)
Z = lambda p: Z_LO + (Z_HI - Z_LO) * (p - P_LO) / (P_HI - P_LO)


def finish(ob, bevel=0.003, deg=30.0):
    for p in ob.data.polygons:
        p.use_smooth = True
    if bevel:
        m = ob.modifiers.new("bevel", "BEVEL")
        m.width, m.segments, m.limit_method, m.angle_limit = bevel, 2, "ANGLE", math.radians(deg)
    return ob


def box(name, lo, hi, mat, bevel=0.003):
    bm = bmesh.new()
    V.bm_box(bm, lo, hi)
    return finish(V.mesh_obj(name, bm, mat), bevel)


def sphere(name, c, r, mat):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=128, v_segments=64, radius=r)
    ob = V.mesh_obj(name, bm, mat)
    for p in ob.data.polygons:
        p.use_smooth = True
    ob.location = c
    return ob


def strip(name, pts, y0, y1, t, mat):
    """A plate following a polyline in XZ, from y0 to y1, `t` thick."""
    bm = bmesh.new()
    a = [bm.verts.new((x, y0, z)) for x, z in pts]
    b = [bm.verts.new((x, y1, z)) for x, z in pts]
    for i in range(len(pts) - 1):
        bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    ob = V.mesh_obj(name, bm, mat)
    m = ob.modifiers.new("solid", "SOLIDIFY")
    m.thickness, m.offset = t, 0.0
    return ob


def profile(name, pts, y0, y1, zbase, mat, bevel=0.003):
    """The area under a polyline, as a solid from y0 to y1 (a milled profile)."""
    bm = bmesh.new()
    outline = [(pts[0][0], zbase)] + list(pts) + [(pts[-1][0], zbase)]
    V.bm_prism(bm, outline, y0, y1)
    ob = V.mesh_obj(name, bm, mat)
    # bm_prism extrudes along Z from an XY outline: stand it up so the outline lies in XZ
    ob.matrix_world = Matrix.Rotation(math.radians(90), 4, "X") @ Matrix.Translation((0, 0, -(y0 + y1)))
    if bevel:
        m = ob.modifiers.new("bevel", "BEVEL")
        m.width, m.segments, m.limit_method, m.angle_limit = bevel, 2, "ANGLE", math.radians(50)
    return ob


def plates(M, entry, slot=None, over=0.07):
    """The two liquidation levels as thin plates over the whole length; `slot` (x0, x1) is cut where the wick passes."""
    zb, zp = Z(entry * (1 - LIQ_BARE)), Z(entry * (1 - LIQ_PROT))
    y = DEPTH / 2 + over
    x0, x1 = -LEN / 2 - 0.06, LEN / 2 + 0.06
    if slot:
        box("plate_bare_a", (x0, -y, zb - 0.004), (slot[0], y, zb + 0.004), M["dark"], bevel=0.0015)
        box("plate_bare_b", (slot[1], -y, zb - 0.004), (x1, y, zb + 0.004), M["dark"], bevel=0.0015)
        for s in (-1, 1):
            box(f"plate_bare_rail{s}", (slot[0], s * y - (0.04 if s > 0 else 0), zb - 0.004), (slot[1], s * y + (0.04 if s < 0 else 0), zb + 0.004), M["dark"], bevel=0.0015)
    else:
        box("plate_bare", (x0, -y, zb - 0.004), (x1, y, zb + 0.004), M["dark"], bevel=0.0015)
    box("plate_prot", (x0, -y, zp - 0.012), (x1, y, zp + 0.012), M["brass"], bevel=0.003)
    # four slim posts carry the plates
    for i, (px, py) in enumerate(((x0 + 0.03, -y + 0.03), (x0 + 0.03, y - 0.03), (x1 - 0.03, -y + 0.03), (x1 - 0.03, y - 0.03))):
        box(f"post{i}", (px - 0.007, py - 0.007, 0), (px + 0.007, py + 0.007, zb + 0.004), M["steel"], bevel=0.0015)
    return zb, zp


def crossing(bars, level):
    """the stretch of x where the lows are under a price level"""
    xs = [X(b["t"]) for b in bars if b["l"] < level]
    return (min(xs) - 0.02, max(xs) + 0.02) if xs else None


def base(M):
    box("base", (-LEN / 2 - 0.2, -DEPTH / 2 - 0.3, -0.16), (LEN / 2 + 0.2, DEPTH / 2 + 0.3, 0.0), M["stone"], bevel=0.006)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=20.0, matrix=Matrix.Translation((0, 0, -0.16)))
    V.mesh_obj("shadow_catcher", bm, V.mat_plain("catcher", (0.5, 0.5, 0.5), 0.9)).is_shadow_catcher = True


def build_ribbon(M, bars):
    entry = next(b for b in bars if b["t"] >= ENTRY_T)["c"]
    # the line: closes, with the low of each bar during the plunge so the wick is the real one
    pts = [(X(b["t"]), Z(b["l"] if b["l"] < entry * (1 - LIQ_BARE) else b["c"])) for b in bars]
    strip("line", pts, -DEPTH / 2, DEPTH / 2, 0.012, M["steel"])
    plates(M, entry, slot=crossing(bars, entry * (1 - LIQ_BARE)))
    low = min(bars, key=lambda b: b["l"])
    sphere("core", (X(low["t"]), 0, Z(low["l"]) + 0.006 + 0.075), 0.075, M["enamel"])


def build_columns(M, bars):
    entry = next(b for b in bars if b["t"] >= ENTRY_T)["c"]
    n = 5
    groups = [bars[i:i + n] for i in range(0, len(bars) - n + 1, n)]
    w = LEN / len(groups)
    for i, g in enumerate(groups):
        o, c, h, l = g[0]["o"], g[-1]["c"], max(b["h"] for b in g), min(b["l"] for b in g)
        x = X(g[0]["t"]) + w / 2
        lo, hi = Z(min(o, c)), Z(max(o, c))
        hi = max(hi, lo + 0.012)
        box(f"body{i}", (x - w * 0.36, -DEPTH / 2, lo), (x + w * 0.36, DEPTH / 2, hi), M["stone_dark"] if c < o else M["stone"], bevel=0.003)
        box(f"wick{i}", (x - 0.005, -0.005, Z(l)), (x + 0.005, 0.005, Z(h)), M["steel"], bevel=0.001)
        box(f"stem{i}", (x - 0.0025, -0.0025, 0), (x + 0.0025, 0.0025, Z(l)), M["dark"], bevel=0.0)
    plates(M, entry, slot=crossing(bars, entry * (1 - LIQ_BARE)))
    g = min(groups, key=lambda g: min(b["l"] for b in g))
    sphere("core", (X(g[0]["t"]) + w / 2, 0, Z(max(g[0]["o"], g[-1]["c"])) + 0.07), 0.07, M["enamel"])


def build_slab(M, bars):
    entry = next(b for b in bars if b["t"] >= ENTRY_T)["c"]
    pts = [(X(b["t"]), Z(b["l"] if b["l"] < entry * (1 - LIQ_BARE) else b["c"])) for b in bars]
    profile("relief", pts, -DEPTH / 2, DEPTH / 2, 0.0, M["stone"], bevel=0.002)
    # the two levels as plates let into the block: they show as inlaid lines on its faces, and bare across the notch
    plates(M, entry, over=0.012)
    low = min(bars, key=lambda b: b["l"])
    sphere("core", (X(low["t"]), 0, Z(low["l"]) + 0.075), 0.075, M["enamel"])


def camera(target, dist, az_deg, el_deg, lens=70.0):
    cd = bpy.data.cameras.new("cam")
    cd.lens, cd.sensor_width = lens, 36.0
    cam = V.link(bpy.data.objects.new("cam", cd))
    az, el = math.radians(az_deg), math.radians(el_deg)
    t = Vector(target)
    cam.location = t + dist * Vector((math.cos(el) * math.sin(az), -math.cos(el) * math.cos(az), math.sin(el)))
    cam.rotation_euler = (t - cam.location).to_track_quat("-Z", "Y").to_euler()
    cd.dof.use_dof, cd.dof.focus_distance, cd.dof.aperture_fstop = True, dist, 11.0
    bpy.context.scene.camera = cam


def main():
    args = parse_args()
    args.set, args.floor = [], "stone"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    M = {
        "steel": V.mat_brushed("steel_x", STEEL, 0.30, 0.75, "X", streak=900.0),
        "brass": V.mat_brushed("brass_x", BRASS, 0.30, 0.6, "X", streak=3500.0, bump=0.004),
        "enamel": V.mat_enamel("saffron_enamel", SAFFRON),
        "dark": V.mat_brushed("gunmetal", (0.11, 0.11, 0.115), 0.38, 0.5, "X", streak=700.0, rvar=0.025, bump=0.003),
        "stone": V.mat_stone("stone"),
        "stone_dark": V.mat_stone("stone_dark", lo=(0.045, 0.043, 0.041), hi=(0.07, 0.067, 0.063), rough=0.8),
    }
    V.build_world()
    V.build_lights()
    bars = load()
    e = next(b for b in bars if b["t"] >= ENTRY_T)["c"]
    lo = min(bars, key=lambda b: b["l"])
    print("[concepts3] entry", e, "liq bare", e * (1 - LIQ_BARE), "liq protected", e * (1 - LIQ_PROT), "low", lo["l"], lo["t"], flush=True)
    base(M)
    {"ribbon": build_ribbon, "columns": build_columns, "slab": build_slab}[args.concept](M, bars)
    camera((0.06, 0, 0.42), 6.3, 27, 10)
    V.setup_render(args)
    os.makedirs(args.out, exist_ok=True)
    bpy.context.scene.render.filepath = os.path.join(args.out, f"{args.concept}.png")
    bpy.ops.render.render(write_still=True)
    print("[concepts3] wrote", bpy.context.scene.render.filepath, flush=True)


if __name__ == "__main__":
    main()
