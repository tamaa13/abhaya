"""
Abhaya hero, second round: three concepts about the product itself (a leveraged position that stays composed through
a sudden shock, because its protection sits in the same account). No cultural or religious reference. Staged exactly
like the Canary Court vault film: this script imports that film's materials, studio world, light rig, plinth and render
settings (near-redteam-site/site/assets/blender/vault.py, same owner). Before the final sequence is rendered those
functions get vendored here so the repo stands alone.

  blender -b --factory-startup -P web/assets/blender/concepts2.py -- --concept gimbal [--pct 50] [--samples 96]

  gimbal   a sphere in nested gimbal rings: the outer rings are thrown askew, the inner ring and the sphere stay level
  bridge   a steel ribbon that plunges into one sharp notch; a brass span carries the sphere across it
  beam     a lever on a fulcrum: a dark block lands on it, a brass counterweight on the same beam keeps it level
"""
import argparse
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REF = os.path.expanduser("~/projects/near-redteam-site/site/assets/blender")
sys.path.insert(0, REF)
import vault as V  # noqa: E402

SAFFRON = (0.40, 0.155, 0.018)  # #C8862A in linear: the one accent, on the sphere only
STEEL = (0.56, 0.565, 0.57)
BRASS = (0.80, 0.60, 0.30)


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--concept", default="gimbal", choices=["gimbal", "bridge", "beam"])
    ap.add_argument("--pct", type=int, default=100)
    ap.add_argument("--samples", type=int, default=256)
    ap.add_argument("--noise", type=float, default=0.012)
    ap.add_argument("--exposure", type=float, default=None)
    ap.add_argument("--out", default=os.path.join(HERE, ".render", "concepts2"))
    ap.add_argument("--cpu", action="store_true")
    return ap.parse_args(argv)


# ----------------------------------------------------------------------------- mesh helpers
def finish(ob, bevel=0.004, deg=30.0):
    for p in ob.data.polygons:
        p.use_smooth = True
    if bevel:
        m = ob.modifiers.new("bevel", "BEVEL")
        m.width, m.segments, m.limit_method, m.angle_limit = bevel, 3, "ANGLE", math.radians(deg)
    m = ob.modifiers.new("wn", "WEIGHTED_NORMAL")
    m.keep_sharp = True
    return ob


def lathe(name, prof, mat, segs=160, bevel=0.004):
    """Solid of revolution about Z from a closed (r, z) profile."""
    bm = bmesh.new()
    V.bm_lathe(bm, [(z, r) for r, z in prof], "Z", (0, 0, 0), segs=segs)
    return finish(V.mesh_obj(name, bm, mat), bevel)


def ring(name, r, w, t, mat):
    """A flat ring in its local XY plane: mean radius r, radial width w, thickness t."""
    return lathe(name, [(r - w / 2, -t / 2), (r + w / 2, -t / 2), (r + w / 2, t / 2), (r - w / 2, t / 2)], mat, bevel=0.003)


def cyl(name, p0, p1, r, mat, segs=48, bevel=0.0015):
    p0, p1 = Vector(p0), Vector(p1)
    ob = lathe(name, [(0, 0), (r, 0), (r, (p1 - p0).length), (0, (p1 - p0).length)], mat, segs=segs, bevel=bevel)
    ob.matrix_world = Matrix.Translation(p0) @ (p1 - p0).to_track_quat("Z", "Y").to_matrix().to_4x4()
    return ob


def box(name, lo, hi, mat, bevel=0.004):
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


def ribbon(name, pts, width, t, mat):
    """A strip of plate following a polyline in the XZ plane, `width` wide in Y."""
    bm = bmesh.new()
    a = [bm.verts.new((x, -width / 2, z)) for x, z in pts]
    b = [bm.verts.new((x, width / 2, z)) for x, z in pts]
    for i in range(len(pts) - 1):
        bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    ob = V.mesh_obj(name, bm, mat)
    m = ob.modifiers.new("solid", "SOLIDIFY")
    m.thickness, m.offset = t, 0.0
    m = ob.modifiers.new("bevel", "BEVEL")
    m.width, m.segments, m.limit_method, m.angle_limit = 0.0025, 2, "ANGLE", math.radians(20)
    return ob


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


# ----------------------------------------------------------------------------- concepts
def build_gimbal(M):
    # the frame is thrown over; two gimbal axes take the tilt out again, so the inner ring ends level
    Rf = Matrix.Rotation(math.radians(34), 3, Vector((1.0, -0.55, 0.0)).normalized()) @ Matrix.Rotation(math.radians(20), 3, "Z")
    n = Rf.inverted() @ Vector((0, 0, 1))
    b = math.asin(n.x)
    a = math.atan2(-n.y, n.z)
    R1 = Rf @ Matrix.Rotation(a, 3, "X")
    R2 = R1 @ Matrix.Rotation(b, 3, "Y")
    r0, r1, r2 = 0.54, 0.435, 0.33
    # the frame's lowest point sits on the post, over the middle of the plinth
    nf = Rf @ Vector((0, 0, 1))
    down = (Vector((0, 0, -1)) + nf * nf.z).normalized()
    c = Vector((0, 0, 0.74)) - r0 * Vector((down.x, down.y, 0))
    low = c + r0 * down
    T = Matrix.Translation(c)

    def place(ob, R):
        ob.matrix_world = T @ R.to_4x4() @ ob.matrix_world
        return ob

    place(ring("ring0", r0, 0.05, 0.034, M["steel_r"]), Rf)
    place(ring("ring1", r1, 0.045, 0.030, M["steel_r"]), R1)
    place(ring("ring2", r2, 0.04, 0.028, M["steel_r"]), R2)
    # pivots: ring0-ring1 on the frame's X axis, ring1-ring2 on ring1's Y axis, the sphere's axle on ring2's X axis
    for s in (-1, 1):
        place(cyl(f"pin01{s}", (s * (r1 - 0.01), 0, 0), (s * (r0 + 0.035), 0, 0), 0.011, M["brass"]), Rf)
        place(cyl(f"pin12{s}", (0, s * (r2 - 0.01), 0), (0, s * (r1 + 0.03), 0), 0.010, M["brass"]), R1)
        place(cyl(f"axle{s}", (s * 0.12, 0, 0), (s * (r2 + 0.028), 0, 0), 0.008, M["brass"]), R2)
    sphere("core", c, 0.155, M["enamel"])
    # the stand: a turned steel foot and a post up to a brass clamp on the frame's lowest point
    lathe("foot", [(0, 0), (0.2, 0), (0.2, 0.022), (0.05, 0.05), (0.03, 0.09), (0, 0.09)], M["steel_r"])
    cyl("post", (0, 0, 0.08), (0, 0, low.z - 0.01), 0.018, M["steel_r"])
    lathe("clamp", [(0, low.z - 0.06), (0.034, low.z - 0.06), (0.034, low.z + 0.012), (0, low.z + 0.012)], M["brass"], segs=64, bevel=0.003)
    return (0, 0, 0.44), 6.9, 20, 13


def build_bridge(M):
    z = 0.50
    w = 0.34
    # one folded strip of steel: up from the plinth, level, one violent notch, level again, back down
    path = [(-0.60, 0.0), (-0.60, z), (-0.02, z), (0.07, 0.06), (0.11, 0.06), (0.22, z), (0.60, z), (0.60, 0.0)]
    ribbon("path", path, w, 0.014, M["steel_x"])
    # the span across the notch, on the same strip
    ribbon("span", [(-0.13, z + 0.015), (0.33, z + 0.015)], w * 0.6, 0.016, M["brass"])
    sphere("core", (0.10, 0, z + 0.023 + 0.135), 0.135, M["enamel"])
    return (0, 0, 0.14), 5.9, 30, 15


def build_beam(M):
    zb = 0.42
    # fulcrum: a steel prism
    bm = bmesh.new()
    V.bm_prism(bm, [(-0.12, 0), (0.12, 0), (0.012, zb - 0.02), (-0.012, zb - 0.02)], -0.11, 0.11)
    f = finish(V.mesh_obj("fulcrum", bm, M["steel_x"]), 0.004)
    f.matrix_world = Matrix.Rotation(math.radians(90), 4, "X")
    box("beam", (-0.64, -0.035, zb - 0.02), (0.64, 0.035, zb + 0.02), M["steel_x"], bevel=0.003)
    cyl("pivot", (0, -0.075, zb), (0, 0.075, zb), 0.02, M["brass"])
    # the position: the sphere in a shallow brass cup at the long end
    lathe("cup", [(0, zb + 0.02), (0.07, zb + 0.02), (0.085, zb + 0.045), (0.07, zb + 0.045), (0.05, zb + 0.03), (0, zb + 0.03)], M["brass"]).location = (-0.5, 0, 0)
    sphere("core", (-0.5, 0, zb + 0.03 + 0.148), 0.155, M["enamel"])
    # the protection: a brass rider on the same beam
    box("rider", (0.40, -0.06, zb - 0.045), (0.56, 0.06, zb + 0.045), M["brass"], bevel=0.006)
    # the shock: a dark block caught the instant it lands beside the sphere
    blk = box("shock", (-0.085, -0.085, -0.085), (0.085, 0.085, 0.085), M["dark"], bevel=0.006)
    blk.matrix_world = Matrix.Translation((-0.2, 0.0, zb + 0.02 + 0.118)) @ Matrix.Rotation(math.radians(24), 4, "Y") @ Matrix.Rotation(math.radians(18), 4, "Z")
    return (0, 0, 0.16), 5.9, 22, 12


def main():
    args = parse_args()
    args.set, args.floor = [], "stone"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    M = {
        "steel_x": V.mat_brushed("steel_x", STEEL, 0.24, 0.75, "X", streak=900.0),
        "steel_r": V.mat_brushed("steel_turned", STEEL, 0.22, 0.7, "RZ", streak=1500.0),
        "brass": V.mat_brushed("brass_x", BRASS, 0.24, 0.6, "X", streak=3500.0, bump=0.004),
        "enamel": V.mat_enamel("saffron_enamel", SAFFRON),
        "dark": V.mat_brushed("gunmetal", (0.11, 0.11, 0.115), 0.34, 0.5, "X", streak=700.0, rvar=0.025, bump=0.003),
    }
    V.build_world()
    V.build_lights()
    V.build_plinth(V.mat_stone("stone"), shadow=True)
    target, dist, az, el = {"gimbal": build_gimbal, "bridge": build_bridge, "beam": build_beam}[args.concept](M)
    camera(target, dist, az, el)
    V.setup_render(args)
    os.makedirs(args.out, exist_ok=True)
    bpy.context.scene.render.filepath = os.path.join(args.out, f"{args.concept}.png")
    bpy.ops.render.render(write_still=True)
    print("[concepts2] wrote", bpy.context.scene.render.filepath, flush=True)


if __name__ == "__main__":
    main()
