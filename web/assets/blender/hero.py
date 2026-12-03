"""
Abhaya hero (variant B, picked by Tama): the wick, shot as a product photograph.

The object is the REAL SOL/USD tape of 10 Oct 2025 (Coinbase 1-minute candles, ab-bots' fixture), milled as a block:
its top edge is the price. The block is assembled from slabs, one per swing of the price. It is strictly monochrome
(Tama, 2 Dec: no hue anywhere): direction is carried by tone, brushed aluminium where the price was rising, graphite
anodised where it was falling. Two neutral levels cross it, read from levels.json (written by
web/scripts/hero-levels.ts from the same evidence the landing quotes, so the picture and the page cannot disagree):
  - a smoked-glass plate at the price where the bare 10x long is liquidated: the crash cuts down through it;
  - a brushed steel rail at the price where the protected long would be: the block stands on it, and the notch of
    the crash stops well above it.
A standing rule carries the price scale; the rail carries the time scale.

Two grounds, the same object:  --ground night  on a near-black table;  --ground paper  with a transparent film and a
shadow catcher, so the page's own paper shows through.
Studio light only (key / fill / rim and one strip), cool-neutral. No emissive material, no glow, no bloom, no
compositing.
Materials, world, light rig and render settings are the Canary Court vault film's (imported from that repo, same
owner; to be vendored before the final sequence).

  blender -b --factory-startup -P web/assets/blender/hero.py -- --ground night|paper [--pct 50] [--samples 64]
"""
import argparse
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.expanduser("~/projects/near-redteam-site/site/assets/blender"))
import vault as V  # noqa: E402

FIXTURE = os.path.normpath(os.path.join(HERE, "..", "..", "..", "bots", "fixtures", "replay-2025-10-10.coinbase.json"))
LEVELS = json.load(open(os.path.join(HERE, "levels.json")))
T0, T1 = 1760125800, 1760135400           # 19:50 -> 22:30 UTC
SX, SZ = 0.02, 0.024                      # metres per minute, metres per dollar
DEPTH = 0.30                              # the block's depth (y)
SWING = 0.025                             # a swing ends when the price turns by this much: one colour per swing
MIN_SWING = 5                             # ...and lasts at least this many minutes, so the crash reads as one descent
GAP = 0.0016                              # the hairline between two slabs

# linear RGB, all neutral: aluminium (the price rising), graphite (falling), steel (the rail)
ALU = (0.60, 0.605, 0.61)
GRAPHITE = (0.050, 0.051, 0.054)
STEEL = (0.50, 0.505, 0.515)


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--shot", default="hero")
    ap.add_argument("--ground", default="night", choices=["night", "paper"])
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


def swings(prices, thr, min_len):
    """Zigzag pivots: indices where the price has turned by at least `thr` from its last extreme."""
    piv = [0]
    direction = 0
    hi = lo = 0
    for i in range(1, len(prices)):
        p = prices[i]
        if p > prices[hi]:
            hi = i
        if p < prices[lo]:
            lo = i
        if direction >= 0 and p <= prices[hi] * (1 - thr):
            if hi != piv[-1]:
                piv.append(hi)
            direction = -1
            hi = lo = i
        elif direction <= 0 and p >= prices[lo] * (1 + thr):
            if lo != piv[-1]:
                piv.append(lo)
            direction = 1
            hi = lo = i
    if piv[-1] != len(prices) - 1:
        piv.append(len(prices) - 1)
    # a turn that lasts under `min_len` bars is noise inside the larger move: drop it (both its pivots)
    while True:
        short = [k for k in range(1, len(piv) - 2) if piv[k + 1] - piv[k] < min_len]
        if not short:
            break
        k = min(short, key=lambda k: piv[k + 1] - piv[k])
        del piv[k:k + 2]
    return piv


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


def text(name, body, loc, size, mat, rot=(0, 0, 0), align="LEFT", spacing=1.12):
    cu = bpy.data.curves.new(name, "FONT")
    cu.body, cu.size, cu.extrude, cu.align_x = body, size, 0.0003, align
    cu.space_character = spacing
    ob = V.link(bpy.data.objects.new(name, cu))
    ob.data.materials.append(mat)
    ob.location, ob.rotation_euler = loc, rot
    return ob


def slab(name, pts, y0, y1, zbase, mat):
    """The area under a polyline (x, z) as a solid from y0 to y1: one swing of the price, milled."""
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


def mat_frost(name):
    """Engraved lettering filled pale: matte, lit by the room like everything else."""
    return V.mat_plain(name, (0.62, 0.62, 0.60), 0.9)


def lift_world(level):
    """Raise the studio world to an even light grey (the paper ground): add `level` to its background colour."""
    nt = bpy.context.scene.world.node_tree
    bg = next(n for n in nt.nodes if n.bl_idname == "ShaderNodeBackground")
    src = bg.inputs["Color"].links[0].from_socket
    add = nt.nodes.new("ShaderNodeVectorMath")
    add.operation = "ADD"
    add.inputs[1].default_value = (level, level, level * 1.01)
    nt.links.new(src, add.inputs[0])
    nt.links.new(add.outputs["Vector"], bg.inputs["Color"])


def mat_smoke(name):
    """Smoked glass: clear enough to see the block through, dark enough to read as a plate."""
    m, nt, out = V.new_mat(name)
    b = V.principled(nt, base=(0.30, 0.31, 0.33), rough=0.035, spec=0.5, trans=1.0, ior=1.47)
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    return m


# ----------------------------------------------------------------------------- the instrument
def build(bars, M, paper):
    entry = LEVELS["entry"]["price"]
    p_bare, p_prot = LEVELS["bare"], LEVELS["covered"]
    low = min(bars, key=lambda b: b["l"])
    X = lambda t: (t - low["t"]) / 60.0 * SX           # the low of the night sits at x = 0
    Z = lambda p: (p - p_prot) * SZ                     # the protected liquidation level is the rail's top, z = 0
    zb = Z(p_bare)
    x0, x1 = X(bars[0]["t"]), X(bars[-1]["t"])
    print(f"[hero] entry {entry} plate {p_bare:.2f} (z {zb:.3f}) rail {p_prot:.2f} low {low['l']} (z {Z(low['l']):.3f})", flush=True)

    # the line: one-minute closes, and the night's low itself (the bottom of the notch)
    price = [b["l"] if b is low else b["c"] for b in bars]
    line = [(X(b["t"]), Z(p)) for b, p in zip(bars, price)]
    piv = swings(price, SWING, MIN_SWING)
    for k in range(len(piv) - 1):
        a, b = piv[k], piv[k + 1]
        up = price[b] >= price[a]
        pts = [list(p) for p in line[a:b + 1]]
        # a hairline between slabs: each stops just short of the pivot it shares with its neighbour
        if k > 0:
            pts[0][0] += GAP / 2
        if k < len(piv) - 2:
            pts[-1][0] -= GAP / 2
        slab(f"swing{k}", pts, -DEPTH / 2, DEPTH / 2, 0.0, M["up"] if up else M["down"])
    print("[hero] swings:", [(f"{bars[piv[k]]['t'] % 86400 // 3600:02d}:{bars[piv[k]]['t'] % 3600 // 60:02d}", "up" if price[piv[k + 1]] >= price[piv[k]] else "down") for k in range(len(piv) - 1)], flush=True)

    # ground: on night a dark matte table that runs out of frame; on paper only its shadows are kept
    table = box("table", (-12, -8, -0.09), (12, 12, -0.05), M["table"], bevel=0)
    if paper:
        table.is_shadow_catcher = True

    # the rail (liquidation with protection): brushed steel, thin, light and cool, with the time scale on its front land
    yr = DEPTH / 2 + 0.10
    rail = box("rail", (x0 - 0.3, -yr, -0.05), (x1 + 0.3, yr, 0.0), M["rail"], bevel=0.004)
    # (a bright bar mirrors and bounces onto whatever stands on it; that read as a glow, so the rail is left out of
    #  other objects' reflections and bounce light. It is lit and seen directly like everything else.)
    rail.visible_glossy = False
    rail.visible_diffuse = False
    t = (int(bars[0]["t"]) // 300 + 1) * 300
    while t < bars[-1]["t"]:
        x = X(t)
        major = t % 900 == 0
        box(f"tick{t}", (x - 0.0006, -yr + 0.012, -0.0003), (x + 0.0006, -yr + (0.05 if major else 0.03), 0.0004), M["ink"], bevel=0)
        if major:
            text(f"tm{t}", f"{t % 86400 // 3600:02d}:{t % 3600 // 60:02d}", (x + 0.006, -yr + 0.034, 0.0001), 0.017, M["ink"])
        t += 300

    # the plate (liquidation without protection): smoked glass. Wherever the block stands taller than the plate it
    # passes through a window cut for it; where the price fell below the level the plate runs on unbroken, so the
    # notch of the crash is seen going down through it.
    yp = DEPTH / 2 + 0.18
    plate = box("plate", (x0 - 0.3, -yp, zb - 0.012), (x1 + 0.3, yp, zb), M["glass"], bevel=0)
    cutters = []
    start = None
    for i, (x, z) in enumerate(line + [(line[-1][0] + 1.0, -1.0)]):
        above = z > zb
        if above and start is None:
            # where the line crosses the level between the previous point and this one
            if i > 0 and line[i - 1][1] <= zb:
                px, pz = line[i - 1]
                start = px + (x - px) * (zb - pz) / (z - pz)
            else:
                start = x - 0.4
        elif not above and start is not None:
            px, pz = line[i - 1]
            end = px + (x - px) * (zb - pz) / (z - pz) if i < len(line) else px + 0.4
            if end - start > 0.004:
                cutters.append(V.cutter_box(f"window{len(cutters)}", (start - 0.002, -DEPTH / 2 - 0.003, zb - 0.02), (end + 0.002, DEPTH / 2 + 0.003, zb + 0.02)))
            start = None
    V.apply_booleans(plate, cutters)
    chamfer(plate, 0.0012, 35)
    # a dark anodised frame along the plate's two long edges, and a standing tag that names the level
    for sgn in (-1, 1):
        y_in, y_out = sgn * yp, sgn * (yp + 0.014)
        box(f"plate_frame{sgn}", (x0 - 0.3, min(y_in, y_out), zb - 0.016), (x1 + 0.3, max(y_in, y_out), zb + 0.004), M["anod"], bevel=0.0015)
    # (to the right of the crash: on the page the headline sits over the left of the picture)
    tx, tw, th = 0.24, 0.30, 0.075
    box("tag", (tx, -yp - 0.014, zb + 0.004), (tx + tw, -yp - 0.008, zb + 0.004 + th), M["anod"], bevel=0.0015)
    face = -yp - 0.0143
    text("tag_price", f"{p_bare:.2f}", (tx + 0.014, face, zb + 0.004 + 0.030), 0.040, M["frost"], rot=(math.radians(90), 0, 0))
    text("tag_label", "LIQUIDATION", (tx + 0.014, face, zb + 0.004 + 0.011), 0.0125, M["frost"], rot=(math.radians(90), 0, 0), spacing=1.3)
    # slim standoffs carry the plate off the rail, behind the block
    for i, x in enumerate([x0 + 0.1 + k * 0.5 for k in range(int((x1 - x0) / 0.5) + 1)]):
        bm = bmesh.new()
        V.bm_lathe(bm, [(0.0, 0.0), (0.0, 0.010), (0.006, 0.010), (0.006, 0.0065), (zb - 0.016, 0.0065), (zb - 0.016, 0.010), (zb - 0.009, 0.010), (zb - 0.009, 0.0)], "Z", (x, DEPTH / 2 + 0.07, 0.0), segs=48)
        ob = V.mesh_obj(f"standoff{i}", bm, M["alu_turned"])
        for p in ob.data.polygons:
            p.use_smooth = True
        chamfer(ob, 0.0008, 30)

    # the rule: a standing bar of aluminium with the price scale, in front, just after the low
    xr = 0.15
    yrule = -DEPTH / 2 - 0.05
    top = Z(entry + 4)
    box("rule", (xr, yrule - 0.006, 0.0), (xr + 0.032, yrule, top), M["anod"], bevel=0.0015)
    p = math.ceil(p_prot / 5) * 5
    while Z(p) < top - 0.012:
        major = p % 10 == 0
        box(f"pt{p}", (xr, yrule - 0.0064, Z(p) - 0.0005), (xr + (0.014 if major else 0.008), yrule - 0.0058, Z(p) + 0.0005), M["frost"], bevel=0)
        if major:
            text(f"pn{p}", str(p), (xr + 0.0155, yrule - 0.0062, Z(p) - 0.0045), 0.0095, M["frost"], rot=(math.radians(90), 0, 0))
        p += 5
    return dict(zb=zb, x0=x0, x1=x1, top=Z(entry), low_z=Z(low["l"]))


# ----------------------------------------------------------------------------- camera
SHOTS = {
    # target (x, y, z), distance, azimuth (deg, + = camera to the right), elevation, lens, f-stop
    # f/11: the near end of the brass rail stays sharp (out of focus it bled into the block above it and read as a glow)
    "hero": ((-0.40, 0.0, 0.60), 6.0, 27.0, 23.0, 85.0, 11.0),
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
    paper = args.ground == "paper"
    M = {
        "alu_turned": V.mat_brushed("alu_turned", ALU, 0.28, 0.7, "RZ", streak=1500.0),
        # satin, brushed along the tape, rough enough that nothing mirrors in them
        "up": V.mat_brushed("aluminium", ALU, 0.44, 0.65, "X", streak=1100.0, rvar=0.05, bump=0.010),
        "down": V.mat_brushed("graphite", GRAPHITE, 0.50, 0.6, "X", streak=1100.0, rvar=0.05, bump=0.010),
        "rail": V.mat_brushed("steel_x", STEEL, 0.42, 0.6, "X", streak=2600.0, rvar=0.03, bump=0.006),
        "glass": mat_smoke("smoked_glass"),
        "anod": V.mat_brushed("anodised_dark", (0.028, 0.029, 0.032), 0.40, 0.6, "X", streak=900.0, rvar=0.03, bump=0.004),
        "frost": mat_frost("etched"),
        "ink": V.mat_plain("ink", (0.012, 0.012, 0.013), 0.55),
        "table": V.mat_plain("table", (0.010, 0.010, 0.011), 0.85),
    }
    if paper:
        # a bright, even room: the metal has something light to answer to, and the shadows on the paper stay soft
        V.WORLD_BLOB = 0.9
        V.LIGHT_KEY, V.LIGHT_FILL, V.LIGHT_RIM = 330.0, 150.0, 120.0
    else:
        V.WORLD_BLOB = 0.30
        V.LIGHT_KEY, V.LIGHT_FILL, V.LIGHT_RIM = 380.0, 45.0, 130.0
    V.build_world()
    if paper:
        lift_world(0.55)
    V.build_lights()
    # every light cool-neutral: no warm cast anywhere
    for ob in bpy.data.objects:
        if ob.type == "LIGHT":
            ob.data.color = (0.97, 0.985, 1.0)
    # one long strip light, low in front, for the block's faces to answer to. (A second strip high behind mirrored
    # in the glass plate as a white patch, so the top edges are left to the rim light.)
    V.area_light("strip_front", (-1.6, -3.6, 1.1), (-0.3, 0, 0.5), 4.5, 0.6, 60.0 if paper else 46.0, (0.97, 0.985, 1.0), shadow=False)
    bars = load()
    g = build(bars, M, paper)
    camera(args.shot, (0.0, -DEPTH / 2, g["low_z"]))
    V.setup_render(args)
    sc = bpy.context.scene
    # night: an opaque frame on its dark table. paper: a transparent film, so the page's own paper is the ground
    sc.render.film_transparent = paper
    os.makedirs(args.out, exist_ok=True)
    sc.render.filepath = os.path.join(args.out, f"block-{args.ground}.png")
    bpy.ops.render.render(write_still=True)
    print("[hero] wrote", sc.render.filepath, flush=True)


if __name__ == "__main__":
    main()
