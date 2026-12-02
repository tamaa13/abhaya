"""
Abhaya hero: the wick, shot as a product photograph.

The object is the REAL SOL/USD tape of 10 Oct 2025 (Coinbase 1-minute candles, ab-bots' fixture) machined as an
instrument: the price line dives through a thin dark plate (where a 10x long opened at 20:00 UTC is liquidated without
protection) and stops just above a brass rail (where the same long is liquidated with protection). A standing rule
carries the price scale, the rail carries the time scale. Macro lens, shallow depth of field, studio key/fill/rim.
No emissive material, no glow, no compositing; no plinth, no figure.

Materials, world, light rig and render settings are the Canary Court vault film's (imported from that repo, same
owner; to be vendored before the final sequence).

  blender -b --factory-startup -P web/assets/blender/hero.py -- --variant ribbon --shot hero [--pct 50] [--samples 64]

  --variant ribbon   the line as a strip of machined aluminium
            block    the line milled into the top of a solid block of dark anodised aluminium
  --shot    hero | s1..s6 (the scroll storyboard: calm -> crash -> held)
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
T0, T1 = 1760125800, 1760135400           # 19:50 -> 22:30 UTC
ENTRY_T = 1760126400                      # 20:00 UTC
LIQ_BARE, LIQ_PROT = 0.0526, 0.145        # distance to liquidation at 10x: without / with protection (lib/engine)
SX, SZ = 0.02, 0.03                       # metres per minute, metres per dollar
DEPTH = 0.30                              # the line's depth (y)

ALU = (0.60, 0.605, 0.61)
ANOD = (0.028, 0.029, 0.032)
BRASS = (0.80, 0.60, 0.30)


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--variant", default="ribbon", choices=["ribbon", "block"])
    ap.add_argument("--shot", default="hero")
    ap.add_argument("--pct", type=int, default=100)
    ap.add_argument("--samples", type=int, default=384)
    ap.add_argument("--noise", type=float, default=0.01)
    ap.add_argument("--exposure", type=float, default=None)
    ap.add_argument("--res", default="1600x1000")
    ap.add_argument("--out", default=os.path.join(HERE, ".render", "hero"))
    ap.add_argument("--cpu", action="store_true")
    return ap.parse_args(argv)


def load():
    d = json.load(open(FIXTURE))
    col = {k: i for i, k in enumerate(d["columns"])}
    rows = [r for r in d["assets"]["SOL"]["candles"] if T0 <= r[col["t"]] <= T1]
    return [dict(t=r[col["t"]], o=r[col["open"]], h=r[col["high"]], l=r[col["low"]], c=r[col["close"]]) for r in rows]


# ----------------------------------------------------------------------------- helpers
def chamfer(ob, width=0.002, deg=40.0, segs=2):
    m = ob.modifiers.new("bevel", "BEVEL")
    m.width, m.segments, m.limit_method, m.angle_limit = width, segs, "ANGLE", math.radians(deg)
    m.harden_normals = True
    return ob


def box(name, lo, hi, mat, bevel=0.002):
    bm = bmesh.new()
    V.bm_box(bm, lo, hi)
    ob = V.mesh_obj(name, bm, mat)
    return chamfer(ob, bevel) if bevel else ob


def text(name, body, loc, size, mat, rot=(0, 0, 0), align="LEFT"):
    cu = bpy.data.curves.new(name, "FONT")
    cu.body, cu.size, cu.extrude, cu.align_x = body, size, 0.0004, align
    cu.space_character = 1.12
    ob = V.link(bpy.data.objects.new(name, cu))
    ob.data.materials.append(mat)
    ob.location, ob.rotation_euler = loc, rot
    return ob


def strip(name, pts, y0, y1, t, mat):
    bm = bmesh.new()
    a = [bm.verts.new((x, y0, z)) for x, z in pts]
    b = [bm.verts.new((x, y1, z)) for x, z in pts]
    for i in range(len(pts) - 1):
        bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    ob = V.mesh_obj(name, bm, mat)
    m = ob.modifiers.new("solid", "SOLIDIFY")
    m.thickness, m.offset = t, -1.0
    m.use_even_offset = True
    # only the four long edges are chamfered: the folds between minutes stay crisp
    m = ob.modifiers.new("bevel", "BEVEL")
    m.width, m.segments, m.limit_method, m.angle_limit = 0.003, 2, "ANGLE", math.radians(80)
    return ob


def solid_under(name, pts, y0, y1, zbase, mat):
    bm = bmesh.new()
    outline = [(pts[0][0], zbase)] + list(pts) + [(pts[-1][0], zbase)]
    lo = [bm.verts.new((x, y0, z)) for x, z in outline]
    hi = [bm.verts.new((x, y1, z)) for x, z in outline]
    n = len(outline)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    bm.faces.new(lo[::-1])
    bm.faces.new(hi)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    ob = V.mesh_obj(name, bm, mat)
    m = ob.modifiers.new("bevel", "BEVEL")
    m.width, m.segments, m.limit_method, m.angle_limit = 0.0018, 2, "ANGLE", math.radians(80)
    return ob


# ----------------------------------------------------------------------------- the instrument
def build(variant, bars, M):
    entry = next(b for b in bars if b["t"] >= ENTRY_T)["c"]
    low = min(bars, key=lambda b: b["l"])
    p_bare, p_prot = entry * (1 - LIQ_BARE), entry * (1 - LIQ_PROT)
    X = lambda t: (t - low["t"]) / 60.0 * SX          # the low of the night sits at x = 0
    Z = lambda p: (p - p_prot) * SZ                    # the protected liquidation level is the rail's top, z = 0
    zb = Z(p_bare)
    x0, x1 = X(bars[0]["t"]), X(bars[-1]["t"])
    print(f"[hero] entry {entry} bare {p_bare:.2f} protected {p_prot:.2f} low {low['l']} gap {Z(low['l']) * 1000:.1f} mm", flush=True)

    # the line: one-minute closes, and the night's low itself (the tip of the wick)
    pts = []
    for b in bars:
        if b is low:
            pts.append((X(b["t"]) - SX * 0.5, Z(b["l"])))
        pts.append((X(b["t"]), Z(b["c"])))

    if variant == "ribbon":
        strip("line", pts, -DEPTH / 2, DEPTH / 2, 0.011, M["alu"])
    else:
        solid_under("line", pts, -DEPTH / 2, DEPTH / 2, -0.0, M["anod_block"])

    # ground: a dark satin table that runs out of frame
    box("table", (-12, -8, -0.09), (12, 12, -0.05), M["table"], bevel=0)

    # the rail (liquidation with protection): machined brass, chamfered, with the time scale on its front land
    yr = DEPTH / 2 + 0.10
    box("rail", (x0 - 0.3, -yr, -0.05), (x1 + 0.3, yr, 0.0), M["brass"], bevel=0.004)
    t = (int(bars[0]["t"]) // 300 + 1) * 300
    while t < bars[-1]["t"]:
        x = X(t)
        major = t % 900 == 0
        box(f"tick{t}", (x - 0.0006, -yr + 0.012, -0.0003), (x + 0.0006, -yr + (0.05 if major else 0.03), 0.0004), M["ink"], bevel=0)
        if major:
            hh, mm = (t % 86400) // 3600, (t % 3600) // 60
            text(f"tm{t}", f"{hh:02d}:{mm:02d}", (x + 0.006, -yr + 0.034, 0.0001), 0.017, M["ink"])
        t += 300

    # the plate (liquidation without protection): thin dark anodised aluminium, slotted wherever the line passes below it
    yp = DEPTH / 2 + 0.07
    below = [x for x, z in pts if z < zb]
    spans = []
    for i, (x, z) in enumerate(pts):
        if z < zb:
            if spans and x - spans[-1][1] <= SX * 1.01:
                spans[-1][1] = x
            else:
                spans.append([x, x])
    edges = [x0 - 0.3]
    for a, b in spans:
        edges += [a - SX * 0.75, b + SX * 0.75]
    edges.append(x1 + 0.3)
    if variant == "ribbon":
        for i in range(0, len(edges), 2):
            if edges[i + 1] - edges[i] > 0.004:
                box(f"plate{i}", (edges[i], -yp, zb - 0.005), (edges[i + 1], yp, zb), M["anod"], bevel=0.0012)
        # two rails tie the plate's pieces together, in front of and behind the line
        for s in (-1, 1):
            box(f"plate_rail{s}", (x0 - 0.3, s * yp - (0.03 if s > 0 else 0), zb - 0.005), (x1 + 0.3, s * yp + (0.03 if s < 0 else 0), zb), M["anod"], bevel=0.0012)
    else:
        # around a solid block the plate is a frame: two long rails that the block stands between, bridged in the notches
        for s in (-1, 1):
            box(f"plate_rail{s}", (x0 - 0.3, s * (DEPTH / 2 + 0.002) + (0 if s > 0 else -0.07), zb - 0.005), (x1 + 0.3, s * (DEPTH / 2 + 0.002) + (0.07 if s > 0 else 0), zb), M["anod"], bevel=0.0012)
    # standoffs carry the plate off the rail, behind the line
    for i, x in enumerate([x0 + 0.1 + k * 0.5 for k in range(int((x1 - x0) / 0.5) + 1)]):
        bm = bmesh.new()
        V.bm_lathe(bm, [(0.0, 0.0), (0.0, 0.011), (0.006, 0.011), (0.006, 0.007), (zb - 0.011, 0.007), (zb - 0.011, 0.011), (zb - 0.005, 0.011), (zb - 0.005, 0.0)], "Z", (x, yp - 0.015, 0.0), segs=48)
        ob = V.mesh_obj(f"standoff{i}", bm, M["alu_turned"])
        for p in ob.data.polygons:
            p.use_smooth = True
        chamfer(ob, 0.0008, 30)

    # the rule: a standing bar of aluminium with the price scale, in front of the wick
    xr = 0.07
    yrule = -DEPTH / 2 - 0.045
    top = Z(p_bare + 6)
    box("rule", (xr, yrule - 0.006, 0.0), (xr + 0.04, yrule, top), M["alu_v"], bevel=0.0015)
    p = math.ceil(p_prot)
    while Z(p) < top - 0.01:
        major = p % 5 == 0
        box(f"pt{p}", (xr, yrule - 0.0064, Z(p) - 0.0005), (xr + (0.022 if major else 0.012), yrule - 0.0058, Z(p) + 0.0005), M["ink"], bevel=0)
        if major:
            text(f"pn{p}", str(p), (xr + 0.026, yrule - 0.0062, Z(p) - 0.006), 0.014, M["ink"], rot=(math.radians(90), 0, 0))
        p += 1
    return dict(zb=zb, x0=x0, x1=x1, top=Z(entry), X=X, Z=Z)


# ----------------------------------------------------------------------------- camera
SHOTS = {
    # target (x, y, z), distance, azimuth (deg, + = camera to the right), elevation, lens, f-stop
    "hero": ((-0.34, 0.0, 0.33), 4.5, 26.0, 17.0, 85.0, 5.6),
    "s1": ((-1.25, 0.0, 0.84), 1.5, 8.0, 10.0, 85.0, 4.0),
    "s2": ((-0.95, 0.0, 0.80), 1.6, 14.0, 10.0, 85.0, 4.0),
    "s3": ((-0.55, 0.0, 0.62), 1.9, 20.0, 9.0, 85.0, 4.0),
    "s4": ((-0.22, 0.0, 0.42), 2.2, 26.0, 9.0, 85.0, 4.0),
    "s5": ((-0.05, 0.0, 0.12), 1.3, 30.0, 7.0, 85.0, 4.0),
    "s6": ((-0.20, 0.0, 0.27), 2.75, 32.0, 9.0, 85.0, 4.0),
}


def camera(shot, focus):
    target, dist, az, el, lens, fstop = SHOTS[shot]
    cd = bpy.data.cameras.new("cam")
    cd.lens, cd.sensor_width = lens, 36.0
    cam = V.link(bpy.data.objects.new("cam", cd))
    a, e = math.radians(az), math.radians(el)
    t = Vector(target)
    cam.location = t + dist * Vector((math.cos(e) * math.sin(a), -math.cos(e) * math.cos(a), math.sin(e)))
    cam.rotation_euler = (t - cam.location).to_track_quat("-Z", "Y").to_euler()
    cd.dof.use_dof = True
    cd.dof.focus_distance = (Vector(focus) - cam.location).length
    cd.dof.aperture_fstop = fstop
    cd.dof.aperture_blades = 9
    bpy.context.scene.camera = cam


def main():
    args = parse_args()
    args.set, args.floor = [], "stone"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    V.W, V.H = (int(v) for v in args.res.split("x"))
    M = {
        "alu": V.mat_brushed("alu_x", ALU, 0.26, 0.8, "X", streak=1400.0, bump=0.006),
        "alu_v": V.mat_brushed("alu_z", ALU, 0.28, 0.8, "Z", streak=1400.0, bump=0.006),
        "alu_turned": V.mat_brushed("alu_turned", ALU, 0.22, 0.7, "RZ", streak=1500.0),
        "anod": V.mat_brushed("anodised", ANOD, 0.36, 0.6, "X", streak=900.0, rvar=0.03, bump=0.004),
        "anod_block": V.mat_brushed("anodised_block", (0.05, 0.051, 0.055), 0.34, 0.7, "X", streak=1200.0, rvar=0.04, bump=0.008),
        "brass": V.mat_brushed("brass_x", BRASS, 0.27, 0.65, "X", streak=2600.0, bump=0.006),
        "ink": V.mat_plain("ink", (0.012, 0.012, 0.013), 0.55),
        "table": V.mat_plain("table", (0.010, 0.010, 0.011), 0.8),
    }
    V.WORLD_BLOB = 0.35
    V.LIGHT_KEY, V.LIGHT_FILL, V.LIGHT_RIM = 300.0, 60.0, 260.0
    V.build_world()
    V.build_lights()
    # two long strip lights for the metal to reflect: one low in front (the ribbon's faces), one high behind (its edges)
    V.area_light("strip_front", (-1.6, -3.6, 0.9), (-0.3, 0, 0.4), 4.5, 0.5, 45.0, (1.0, 0.985, 0.96), shadow=False)
    V.area_light("strip_back", (0.8, 3.2, 2.4), (-0.3, 0, 0.3), 4.0, 0.35, 110.0, (0.95, 0.97, 1.0), shadow=False)
    bars = load()
    g = build(args.variant, bars, M)
    camera(args.shot, (0.0, -DEPTH / 2, 0.05) if args.shot in ("hero", "s5", "s6", "s4") else SHOTS[args.shot][0])
    V.setup_render(args)
    sc = bpy.context.scene
    sc.render.film_transparent = False
    os.makedirs(args.out, exist_ok=True)
    sc.render.filepath = os.path.join(args.out, f"{args.variant}-{args.shot}.png")
    bpy.ops.render.render(write_still=True)
    print("[hero] wrote", sc.render.filepath, flush=True)


if __name__ == "__main__":
    main()
