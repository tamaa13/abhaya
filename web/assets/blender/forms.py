"""
Form sketches for the hero: the same evening (SOL/USD, 10 Oct 2025, 20:00-22:00 UTC) as four candidate objects,
each shot the way the reference is: one whole object alone on a dark ground, long lens, large soft lights.

  plate     a machined aluminium plate; the price is an engraved groove, liquidation a dark inlay line,
            the protected liquidation level a recessed steel inlay
  relief    the same plate, but the price is the edge of a milled pocket and the liquidation line a bar that
            bridges the pocket where the price fell under it
  candles   twelve 10-minute candles: bars for bodies (aluminium up, graphite down), polished pins for wicks,
            a smoked-glass blade at the liquidation price, a steel base whose top is the protected level
  wick      the two hours as a single candle on one axis: its lower pin goes through the glass blade and ends
            above the steel block; a hairline carries it the rest of the way (the room that was left)

Sketch quality on purpose (low samples, intersecting parts, masks instead of cut engravings). Data and masks come
from forms_data.py. Monochrome, no emission, no compositing.

  python3 forms_data.py data
  blender -b --factory-startup -P forms.py -- --form plate --views top,tilt
  python3 forms_data.py sheet
"""
import argparse
import json
import math
import os
import sys

import bmesh
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.expanduser("~/projects/near-redteam-site/site/assets/blender"))
import vault as V  # noqa: E402  (mesh, bevel and brushed-metal helpers of the Canary Court film; to be vendored)

OUT = os.path.join(HERE, ".render", "forms")
ALU = (0.60, 0.605, 0.61)
GRAPHITE = (0.050, 0.051, 0.054)
STEEL = (0.50, 0.505, 0.515)
COOL = (0.97, 0.985, 1.0)
# view -> (elevation, yaw) in degrees; yaw 0 looks along +Y from the front
VIEWS = {"top": (83.0, -5.0), "tilt": (35.0, -27.0), "front": (11.0, -16.0)}


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--form", default="wick", choices=["plate", "relief", "candles", "wick"])
    ap.add_argument("--views", default="top,tilt")
    ap.add_argument("--res", default="800x500")
    ap.add_argument("--samples", type=int, default=96)
    ap.add_argument("--exposure", type=float, default=0.0)
    ap.add_argument("--fill", type=float, default=0.60, help="share of the frame width the object takes")
    ap.add_argument("--cpu", action="store_true")
    return ap.parse_args(argv)


# ----------------------------------------------------------------------------- geometry
def finish(ob, bevel=0.0, segs=2, deg=30.0):
    V.smooth(ob, deg)
    if bevel:
        V.bevel(ob, bevel, segs, deg)
    return ob


def box(name, lo, hi, mat, bevel=0.0):
    bm = bmesh.new()
    V.bm_box(bm, lo, hi)
    return finish(V.mesh_obj(name, bm, mat), bevel)


def cyl(name, x, y, z0, z1, r, mat, bevel=0.0, segs=64):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r, radius2=r, depth=z1 - z0, matrix=Matrix.Translation((x, y, (z0 + z1) / 2)))
    return finish(V.mesh_obj(name, bm, mat), bevel, deg=40.0)


def rounded(w, h, r, n=12):
    pts = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def prism(name, pts, z0, z1, mat=None):
    bm = bmesh.new()
    V.bm_prism(bm, pts, z0, z1)
    return V.mesh_obj(name, bm, mat)


def cutter(ob):
    ob.hide_render = True
    return ob


# ----------------------------------------------------------------------------- materials
def metal(name, base, rough):
    m, nt, out = V.new_mat(name)
    b = V.principled(nt, base=base, metal=1.0, rough=rough)
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    return m


def mat_smoke(name):
    m, nt, out = V.new_mat(name)
    b = V.principled(nt, base=(0.16, 0.165, 0.175), rough=0.03, spec=0.5, trans=1.0, ior=1.47)
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    return m


def with_ink(mat, path, sx, sy):
    """Engravings filled dark, read from a mask laid over the object's XY (white = ink)."""
    nt = mat.node_tree
    out = next(n for n in nt.nodes if n.bl_idname == "ShaderNodeOutputMaterial")
    src = out.inputs["Surface"].links[0].from_socket
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Location"].default_value = (0.5, 0.5, 0.0)
    mp.inputs["Scale"].default_value = (1.0 / sx, 1.0 / sy, 1.0)
    img = nt.nodes.new("ShaderNodeTexImage")
    img.image = bpy.data.images.load(path)
    img.image.colorspace_settings.name = "Non-Color"
    img.extension = "CLIP"
    img.interpolation = "Cubic"
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], img.inputs["Vector"])
    ink = V.principled(nt, base=(0.014, 0.014, 0.015), rough=0.55)
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(img.outputs["Color"], mix.inputs[0])
    nt.links.new(src, mix.inputs[1])
    nt.links.new(ink.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    return mat


def materials():
    return {
        "alu": V.mat_brushed("alu", ALU, 0.35, 0.7, "X", streak=1100.0, rvar=0.05, bump=0.008),
        "plate": V.mat_brushed("alu_plate", ALU, 0.35, 0.7, "X", streak=1100.0, rvar=0.05, bump=0.008),
        "graphite": V.mat_brushed("graphite", GRAPHITE, 0.50, 0.6, "X", streak=1100.0, rvar=0.05, bump=0.008),
        "steel": V.mat_brushed("steel", STEEL, 0.20, 0.5, "X", streak=2600.0, rvar=0.03, bump=0.003),
        "pin": metal("pin", (0.62, 0.625, 0.635), 0.14),
        "hair": metal("hairline", (0.09, 0.091, 0.095), 0.38),
        "floor": metal("pocket_floor", (0.060, 0.061, 0.065), 0.58),
        "black": metal("black_oxide", (0.022, 0.022, 0.024), 0.30),
        "glass": mat_smoke("smoked_glass"),
    }


# ----------------------------------------------------------------------------- (a) the plate, two ways
def build_plate(D, M, relief):
    P = D["plate"]
    pw, ph, pt = P["w"], P["h"], 0.12
    fx0, fx1, fy0, fy1 = P["field"]
    yl, yc = P["y_liq"], P["y_cov"]
    pocket = 0.05
    plate = prism("plate", rounded(pw, ph, 0.10), 0.0, pt, with_ink(M["plate"], D["mask_relief" if relief else "mask_groove"], pw, ph))
    cuts = []
    if relief:
        # the pocket: everything in the field above the price line is milled away
        cuts.append(cutter(prism("cut_pocket", [tuple(p) for p in D["curve"]] + [(fx1, fy1), (fx0, fy1)], pt - pocket, pt + 0.05)))
        cuts.append(cutter(box("cut_liq", (fx0, yl - 0.0085, pt - 0.012), (fx1, yl + 0.0085, pt + 0.05), None)))
    cuts.append(cutter(box("cut_steel", (fx0, yc - 0.0125, pt - 0.02), (fx1, yc + 0.0125, pt + 0.05), None)))
    screws = [(sx * (pw / 2 - 0.10), sy * (ph / 2 - 0.10)) for sx in (-1, 1) for sy in (-1, 1)]
    for i, (sx, sy) in enumerate(screws):
        cuts.append(cutter(cyl(f"cut_bore{i}", sx, sy, pt - 0.036, pt + 0.05, 0.054, None)))
    V.apply_booleans(plate, cuts)
    if relief:
        # (the boolean can leave an empty slot behind, so the floor's slot is looked up, not assumed)
        plate.data.materials.append(M["floor"])
        slot = len(plate.data.materials) - 1
        for f in plate.data.polygons:
            if f.normal.z > 0.9 and abs(f.center.z - (pt - pocket)) < 1e-3:
                f.material_index = slot
    finish(plate, 0.009)
    objs = [plate]
    # the protected liquidation level: a polished steel strip let into the face, a little below it
    objs.append(box("steel_inlay", (fx0 + 0.003, yc - 0.011, pt - 0.02), (fx1 - 0.003, yc + 0.011, pt - 0.005), M["pin"], 0.002))
    if relief:
        # the liquidation level: a dark bar flush with the face, bridging the pocket where the price fell under it
        objs.append(box("liq_bar", (fx0 + 0.003, yl - 0.0072, pt - 0.012), (fx1 - 0.003, yl + 0.0072, pt + 0.0012), M["black"], 0.0016))
    for i, (sx, sy) in enumerate(screws):
        head = cyl(f"screw{i}", sx, sy, pt - 0.036, pt - 0.006, 0.047, M["black"])
        hexa = cutter(prism(f"hex{i}", [(sx + 0.024 * math.cos(math.radians(60 * k + 12 * i)), sy + 0.024 * math.sin(math.radians(60 * k + 12 * i))) for k in range(6)], pt - 0.022, pt))
        V.apply_booleans(head, [hexa])
        objs.append(finish(head, 0.004, deg=40.0))
    return objs, 0.0


# ----------------------------------------------------------------------------- (b) candle bars
def build_candles(D, M):
    L = D["levels"]
    k = 0.040                                   # scene units per dollar
    Z = lambda p: (p - L["covered"]) * k        # the base's top is the protected liquidation level
    cs = D["candles10"]
    pitch, half = 0.25, 0.094
    x0 = -(len(cs) - 1) / 2 * pitch
    objs = []
    base = prism("base", rounded(3.72, 0.52, 0.05), -0.12, 0.0, M["steel"])
    objs.append(finish(base, 0.010))
    for i, c in enumerate(cs):
        x = x0 + i * pitch
        b0, b1 = sorted((Z(c["o"]), Z(c["c"])))
        if b1 - b0 < 0.032:
            mid = (b0 + b1) / 2
            b0, b1 = mid - 0.016, mid + 0.016
        objs.append(box(f"body{i}", (x - half, -half, b0), (x + half, half, b1), M["alu"] if c["c"] >= c["o"] else M["graphite"], 0.007))
        objs.append(cyl(f"wick{i}", x, 0.0, Z(c["l"]), Z(c["h"]), 0.017, M["pin"], 0.004, segs=32))
        objs.append(cyl(f"hair{i}", x, 0.0, 0.0, Z(c["l"]), 0.006, M["hair"], segs=16))
    zl = Z(L["bare"])
    objs.append(finish(prism("blade", rounded(3.44, 0.36, 0.02), zl - 0.008, zl + 0.008, M["glass"]), 0.003))
    for sx in (-1, 1):
        objs.append(cyl(f"post{sx}", sx * 1.78, 0.0, 0.0, zl + 0.05, 0.020, M["pin"], 0.004, segs=32))
        objs.append(box(f"clamp{sx}", (sx * 1.78 - 0.07, -0.045, zl - 0.020), (sx * 1.78 + 0.07, 0.045, zl + 0.020), M["black"], 0.004))
    return objs, -0.12


# ----------------------------------------------------------------------------- (c) one wick
def build_wick(D, M):
    L = D["levels"]
    c = D["candle2h"]
    k = 0.050
    Z = lambda p: (p - L["covered"]) * k
    zl = Z(L["bare"])
    objs = []
    objs.append(finish(prism("stop", rounded(0.96, 0.66, 0.04), -0.26, 0.0, M["steel"]), 0.014))
    b0, b1 = sorted((Z(c["o"]), Z(c["c"])))
    objs.append(box("body", (-0.19, -0.19, b0), (0.19, 0.19, b1), M["alu"] if c["c"] >= c["o"] else M["graphite"], 0.012))
    objs.append(cyl("wick_lower", 0, 0, Z(c["l"]), b0, 0.036, M["pin"], 0.006))
    objs.append(cyl("wick_upper", 0, 0, b1, Z(c["h"]), 0.036, M["pin"], 0.006))
    # what is left between the low and the protected level: a hairline that carries the piece
    objs.append(cyl("hairline", 0, 0, 0.0, Z(c["l"]), 0.011, M["hair"], segs=24))
    objs.append(cyl("foot", 0, 0, 0.0, 0.016, 0.05, M["pin"], 0.004))
    objs.append(finish(prism("blade", rounded(1.16, 0.70, 0.03), zl - 0.014, zl + 0.014, M["glass"]), 0.004))
    objs.append(cyl("collar", 0, 0, zl - 0.040, zl - 0.014, 0.066, M["pin"], 0.005))
    return objs, -0.26


# ----------------------------------------------------------------------------- studio
def studio(zmin, cx, cz):
    sc = bpy.context.scene
    w = bpy.data.worlds.new("dark")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.020, 0.020, 0.022, 1.0)
    sc.world = w
    t = (cx, 0.0, cz)
    V.area_light("top", (cx - 2.6, 0.8, cz + 7.5), t, 6.5, 6.5, 330.0, COOL)
    V.area_light("key", (cx - 6.5, -5.0, cz + 4.5), t, 5.0, 5.0, 300.0, COOL)
    V.area_light("back", (cx + 4.6, 8.5, cz + 5.6), t, 7.0, 4.0, 330.0, COOL, shadow=False)
    V.area_light("front", (cx + 3.5, -9.0, cz + 2.4), t, 7.0, 5.0, 150.0, COOL, shadow=False)
    bm = bmesh.new()
    V.bm_box(bm, (-40, -40, zmin - 0.02), (40, 40, zmin))
    g = V.mesh_obj("ground", bm, V.mat_plain("ground", (0.5, 0.5, 0.5), 0.9))
    g.is_shadow_catcher = True


def camera(view, objs, res, fill):
    sc = bpy.context.scene
    cd = bpy.data.cameras.new("cam_" + view)
    cd.lens, cd.sensor_width, cd.clip_start, cd.clip_end = 110.0, 36.0, 0.5, 400.0
    cam = V.link(bpy.data.objects.new("cam_" + view, cd))
    sc.camera = cam
    el, yaw = (math.radians(a) for a in VIEWS[view])
    pts = [ob.matrix_world @ Vector(c) for ob in objs for c in ob.bound_box]
    lo = Vector([min(p[i] for p in pts) for i in range(3)])
    hi = Vector([max(p[i] for p in pts) for i in range(3)])
    c = (lo + hi) / 2
    d = Vector((math.sin(yaw) * math.cos(el), -math.cos(yaw) * math.cos(el), math.sin(el)))

    def place(dist):
        cam.location = c + d * dist
        cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler()
        bpy.context.view_layer.update()
        v = [world_to_camera_view(sc, cam, p) for p in pts]
        xs, ys = [p.x for p in v], [p.y for p in v]
        return max(xs) - min(xs), max(ys) - min(ys), (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2

    a, b = 2.0, 300.0
    for _ in range(40):
        m = (a + b) / 2
        w, h, _, _ = place(m)
        if w > fill or h > 0.72:
            a = m
        else:
            b = m
    _, _, mx, my = place(b)
    cd.shift_x = mx - 0.5
    cd.shift_y = (my - 0.5) * res[1] / res[0]
    return cam


def setup_render(args, res):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    cy = sc.cycles
    cy.device = "CPU"
    if not args.cpu:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        try:
            prefs.refresh_devices()
        except Exception:
            prefs.get_devices()
        for dv in prefs.devices:
            dv.use = dv.type == "METAL"
        if any(dv.use for dv in prefs.devices):
            cy.device = "GPU"
    cy.samples = args.samples
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.02
    cy.use_denoising = True
    cy.denoiser = "OPENIMAGEDENOISE"
    cy.max_bounces, cy.diffuse_bounces, cy.glossy_bounces, cy.transmission_bounces, cy.transparent_max_bounces = 12, 3, 6, 12, 24
    cy.caustics_reflective = cy.caustics_refractive = False
    cy.sample_clamp_indirect = 4.0
    cy.film_transparent_glass = False
    r = sc.render
    r.film_transparent = True
    r.resolution_x, r.resolution_y, r.resolution_percentage = res[0], res[1], 100
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGBA"
    vs = sc.view_settings
    vs.view_transform = "AgX"
    looks = [e.identifier for e in type(vs).bl_rna.properties["look"].enum_items]
    want = next((l for l in looks if "Medium High" in l), None)
    try:
        vs.look = want or "None"
    except TypeError:
        print("[forms] looks available:", looks, flush=True)
    vs.exposure = args.exposure
    vs.gamma = 1.0


def main():
    args = parse_args()
    res = tuple(int(v) for v in args.res.split("x"))
    D = json.load(open(os.path.join(OUT, "data.json")))
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    setup_render(args, res)
    M = materials()
    if args.form in ("plate", "relief"):
        objs, zmin = build_plate(D, M, args.form == "relief")
    elif args.form == "candles":
        objs, zmin = build_candles(D, M)
    else:
        objs, zmin = build_wick(D, M)
    bpy.context.view_layer.update()
    zs = [(ob.matrix_world @ Vector(c)).z for ob in objs for c in ob.bound_box]
    studio(zmin, 0.0, (min(zs) + max(zs)) / 2)
    for view in args.views.split(","):
        camera(view, objs, res, args.fill)
        bpy.context.scene.render.filepath = os.path.join(OUT, f"{args.form}-{view}.png")
        bpy.ops.render.render(write_still=True)
        print("[forms] wrote", bpy.context.scene.render.filepath, flush=True)


main()
