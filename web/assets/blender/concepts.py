"""
Abhaya hero: three concept stills (Blender 5.2, Cycles). Everything is procedural: no downloaded models,
textures or HDRIs. Abstract architecture only: no figures, faces or statues.

  blender -b --factory-startup -P web/assets/blender/concepts.py -- --concept a [--pct 50] [--samples 96]

  a  lattice  a perforated andesite bell (diamond lattice) sheltering one gold sphere
  b  shells   three nested andesite dome shells, their openings turned away from each other, around the sphere
  c  steles   five standing andesite slabs in a shallow arc (the raised palm, as architecture), the sphere at their foot

Writes web/assets/blender/.render/concepts/<concept>.png (transparent; the page supplies the ground).
"""
import argparse
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
W, H = 1600, 1000
GOLD = (0.78, 0.42, 0.07)  # the one accent: a saffron gold, in imagery only


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--concept", default="a", choices=["a", "b", "c"])
    ap.add_argument("--pct", type=int, default=100)
    ap.add_argument("--samples", type=int, default=256)
    ap.add_argument("--out", default=os.path.join(HERE, ".render", "concepts"))
    ap.add_argument("--cpu", action="store_true")
    return ap.parse_args(argv)


# ----------------------------------------------------------------------------- helpers
def link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def mesh_obj(name, bm, mat=None, smooth_deg=None):
    me = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = link(bpy.data.objects.new(name, me))
    if mat:
        me.materials.append(mat)
    if smooth_deg is not None:
        for p in me.polygons:
            p.use_smooth = True
    return ob


def add_mod(ob, typ, **props):
    m = ob.modifiers.new(typ.lower(), typ)
    for k, v in props.items():
        setattr(m, k, v)
    return m


def lathe(name, prof, mat, segs=128):
    """Solid of revolution about Z from a closed (r, z) profile."""
    bm = bmesh.new()
    rings = []
    for r, z in prof:
        rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / segs), r * math.sin(2 * math.pi * i / segs), z))
                      for i in range(segs)])
    n = len(rings)
    for a in range(n):
        b = (a + 1) % n
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((rings[a][i], rings[a][j], rings[b][j], rings[b][i]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    ob = mesh_obj(name, bm, mat, smooth_deg=30)
    add_mod(ob, "BEVEL", width=0.008, segments=3, limit_method="ANGLE", angle_limit=math.radians(35))
    add_mod(ob, "WEIGHTED_NORMAL", keep_sharp=True)
    return ob


def box(name, lo, hi, mat, bevel=0.012):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    lo, hi = Vector(lo), Vector(hi)
    for v in bm.verts:
        v.co = Vector(((v.co.x + 0.5) * (hi.x - lo.x) + lo.x, (v.co.y + 0.5) * (hi.y - lo.y) + lo.y,
                       (v.co.z + 0.5) * (hi.z - lo.z) + lo.z))
    ob = mesh_obj(name, bm, mat)
    add_mod(ob, "BEVEL", width=bevel, segments=3)
    return ob


def sphere(name, c, r, mat):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=96, v_segments=48, radius=r)
    ob = mesh_obj(name, bm, mat, smooth_deg=180)
    ob.location = c
    return ob


# ----------------------------------------------------------------------------- materials
def new_mat(name):
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    return m, nt, nt.nodes.new("ShaderNodeOutputMaterial")


def node(nt, typ, **props):
    n = nt.nodes.new(typ)
    for k, v in props.items():
        setattr(n, k, v)
    return n


def sock(n, *names):
    for nm in names:
        if nm in n.inputs:
            return n.inputs[nm]
    raise KeyError(f"{n.bl_idname}: none of {names}")


def setv(n, names, v):
    s = sock(n, *((names,) if isinstance(names, str) else names))
    if isinstance(v, (tuple, list)) and len(v) == 3 and len(s.default_value) == 4:
        v = (*v, 1.0)
    s.default_value = v


def mat_andesite(name, course=0.115):
    """Weathered andesite: grey with a warm patina, vesicular pits, fine grain, and the dry-stacked courses of the
    masonry as shallow horizontal grooves (every `course` metres of height)."""
    m, nt, out = new_mat(name)
    L = nt.links.new
    tc = node(nt, "ShaderNodeTexCoord")
    big = node(nt, "ShaderNodeTexNoise")
    setv(big, "Scale", 2.6)
    setv(big, "Detail", 7.0)
    setv(big, "Roughness", 0.62)
    L(tc.outputs["Object"], big.inputs["Vector"])
    ramp = node(nt, "ShaderNodeValToRGB")
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.30, (0.030, 0.029, 0.028, 1)
    e[1].position, e[1].color = 0.72, (0.092, 0.087, 0.080, 1)
    L(big.outputs["Fac"], ramp.inputs["Fac"])
    # pits (the stone's vesicles)
    vo = node(nt, "ShaderNodeTexVoronoi")
    setv(vo, "Scale", 44.0)
    L(tc.outputs["Object"], vo.inputs["Vector"])
    pit = node(nt, "ShaderNodeMapRange", interpolation_type="SMOOTHSTEP")
    L(vo.outputs["Distance"], pit.inputs["Value"])
    pit.inputs["From Min"].default_value = 0.0
    pit.inputs["From Max"].default_value = 0.30
    fine = node(nt, "ShaderNodeTexNoise")
    setv(fine, "Scale", 140.0)
    setv(fine, "Detail", 4.0)
    L(tc.outputs["Object"], fine.inputs["Vector"])
    # courses
    sep = node(nt, "ShaderNodeSeparateXYZ")
    L(tc.outputs["Object"], sep.inputs[0])
    mz = node(nt, "ShaderNodeMath", operation="MULTIPLY")
    L(sep.outputs["Z"], mz.inputs[0])
    mz.inputs[1].default_value = 1.0 / course
    fr = node(nt, "ShaderNodeMath", operation="FRACT")
    L(mz.outputs[0], fr.inputs[0])
    pp = node(nt, "ShaderNodeMath", operation="PINGPONG")
    L(fr.outputs[0], pp.inputs[0])
    pp.inputs[1].default_value = 0.5
    gr = node(nt, "ShaderNodeMapRange", interpolation_type="SMOOTHSTEP")
    L(pp.outputs[0], gr.inputs["Value"])
    gr.inputs["From Min"].default_value = 0.0
    gr.inputs["From Max"].default_value = 0.045
    # height = groove * (0.55 pits + 0.45 grain)
    mixh = node(nt, "ShaderNodeMix")
    mixh.inputs[0].default_value = 0.45
    L(pit.outputs["Result"], mixh.inputs[2])
    L(fine.outputs["Fac"], mixh.inputs[3])
    hh = node(nt, "ShaderNodeMath", operation="MULTIPLY")
    L(mixh.outputs[0], hh.inputs[0])
    L(gr.outputs["Result"], hh.inputs[1])
    bp = node(nt, "ShaderNodeBump")
    setv(bp, "Strength", 0.9)
    setv(bp, "Distance", 0.02)
    L(hh.outputs[0], sock(bp, "Height"))
    # colour: darker in pits and grooves
    dk = node(nt, "ShaderNodeMapRange")
    L(hh.outputs[0], dk.inputs["Value"])
    dk.inputs["To Min"].default_value = 0.42
    dk.inputs["To Max"].default_value = 1.0
    col = node(nt, "ShaderNodeVectorMath", operation="SCALE")
    L(ramp.outputs["Color"], col.inputs[0])
    L(dk.outputs["Result"], sock(col, "Scale"))
    b = node(nt, "ShaderNodeBsdfPrincipled")
    setv(b, "Roughness", 0.78)
    setv(b, ("Specular IOR Level", "Specular"), 0.3)
    L(col.outputs["Vector"], sock(b, "Base Color"))
    L(bp.outputs["Normal"], sock(b, "Normal"))
    L(b.outputs[0], out.inputs["Surface"])
    return m


def mat_gold(name):
    m, nt, out = new_mat(name)
    b = node(nt, "ShaderNodeBsdfPrincipled")
    setv(b, "Base Color", GOLD)
    setv(b, "Metallic", 1.0)
    setv(b, "Roughness", 0.22)
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    return m


# ----------------------------------------------------------------------------- scene
def build_world():
    w = bpy.data.worlds.new("studio")
    try:
        w.use_nodes = True
    except Exception:
        pass
    bpy.context.scene.world = w
    nt = w.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    L = nt.links.new
    out = nt.nodes.new("ShaderNodeOutputWorld")
    tc = node(nt, "ShaderNodeTexCoord")
    sp = node(nt, "ShaderNodeSeparateXYZ")
    L(tc.outputs["Generated"], sp.inputs[0])
    mr = node(nt, "ShaderNodeMapRange")
    L(sp.outputs["Z"], mr.inputs["Value"])
    mr.inputs["From Min"].default_value = -0.2
    mr.inputs["From Max"].default_value = 0.95
    ramp = node(nt, "ShaderNodeValToRGB")
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.0, (0.010, 0.010, 0.010, 1)
    e[1].position, e[1].color = 1.0, (0.05, 0.05, 0.054, 1)
    L(mr.outputs["Result"], ramp.inputs["Fac"])
    bg = node(nt, "ShaderNodeBackground")
    L(ramp.outputs["Color"], bg.inputs["Color"])
    L(bg.outputs[0], out.inputs["Surface"])


def area_light(name, pos, target, size, size_y, energy, color=(1, 1, 1), shadow=True):
    ld = bpy.data.lights.new(name, "AREA")
    ld.shape = "RECTANGLE"
    ld.size, ld.size_y = size, size_y
    ld.energy = energy
    ld.color = color
    ob = link(bpy.data.objects.new(name, ld))
    ob.location = pos
    ob.rotation_euler = (Vector(target) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    ob.visible_camera = False
    ld.use_shadow = shadow
    return ob


def build_lights(c):
    # a raking key from the left, almost no fill, and a cool rim that draws the far edge out of the night
    area_light("key", (-5.6, -1.6, 3.4), c, 2.2, 1.6, 2600, (1.0, 0.955, 0.90))
    area_light("fill", (4.2, -3.6, 1.0), c, 3.5, 3.0, 90, (0.90, 0.95, 1.0), shadow=False)
    area_light("rim", (3.4, 4.6, 2.6), c, 3.6, 0.8, 2600, (0.93, 0.97, 1.0), shadow=False)


def camera(target, dist, az_deg, el_deg, lens=70.0, fstop=None):
    cd = bpy.data.cameras.new("cam")
    cd.lens = lens
    cd.sensor_width = 36.0
    cam = link(bpy.data.objects.new("cam", cd))
    az, el = math.radians(az_deg), math.radians(el_deg)
    t = Vector(target)
    cam.location = t + dist * Vector((math.cos(el) * math.sin(az), -math.cos(el) * math.cos(az), math.sin(el)))
    cam.rotation_euler = (t - cam.location).to_track_quat("-Z", "Y").to_euler()
    if fstop:
        cd.dof.use_dof = True
        cd.dof.focus_distance = dist
        cd.dof.aperture_fstop = fstop
    bpy.context.scene.camera = cam
    return cam


def plinth(stone, r=1.75):
    """Two shallow circular terraces."""
    lathe("terrace0", [(0, -0.26), (r, -0.26), (r, -0.13), (0, -0.13)], stone, segs=192)
    lathe("terrace1", [(0, -0.13), (r - 0.3, -0.13), (r - 0.3, 0.0), (0, 0.0)], stone, segs=192)


def core(gold, z=0.30, r=0.2, glow=14.0):
    sphere("core", (0, 0, z), r, gold)
    ld = bpy.data.lights.new("core_glow", "POINT")
    ld.energy = glow
    ld.color = (1.0, 0.72, 0.38)
    ld.shadow_soft_size = r * 0.9
    ob = link(bpy.data.objects.new("core_glow", ld))
    ob.location = (0, 0, z + r + 0.12)
    return ob


# ----------------------------------------------------------------------------- concept A: the lattice bell
def bell_r(z, r0=0.98, h=1.42):
    """Bell profile: near-vertical skirt that closes into a dome."""
    t = max(0.0, min(1.0, z / h))
    return r0 * (1.0 - t ** 2.6) ** 0.5


def build_lattice(stone, gold):
    plinth(stone)
    z0, z1 = 0.20, 1.02            # lattice band
    cols, rows = 24, 5             # diamonds around, diamonds up
    th = 0.085                     # wall thickness
    # base cushion + skirt below the band, dome + harmika + spire above it
    lathe("bell_base", [(bell_r(0) + 0.10, 0.0), (bell_r(0) + 0.10, 0.07), (bell_r(0) + 0.03, 0.10),
                        (bell_r(z0), z0 + 0.004), (bell_r(z0) - th, z0 + 0.004), (bell_r(0) - th, 0.0)], stone)
    top = [(bell_r(z1) - th, z1 - 0.004), (bell_r(z1), z1 - 0.004)]
    n = 18
    for i in range(1, n + 1):
        z = z1 + (1.42 - 0.06 - z1) * i / n
        top.append((bell_r(z), z))
    zt = 1.36
    top += [(0.0, zt), (0.0, zt - th), (bell_r(z1 + 0.2) - th, z1 + 0.2 - th * 0.4)]
    lathe("bell_dome", top, stone)
    lathe("cap", [(0.0, zt - 0.02), (0.26, zt - 0.02), (0.26, zt + 0.07), (0.0, zt + 0.07)], stone, segs=96)

    # the lattice: a band of diamonds, each inset and opened, then given the wall's thickness
    bm = bmesh.new()
    K = 2 * rows
    dth = 2 * math.pi / cols

    def vert(k, i):
        z = z0 + (z1 - z0) * k / K
        a = (i + 0.5 * (k % 2)) * dth
        r = bell_r(z)
        return bm.verts.new((r * math.cos(a), r * math.sin(a), z))

    V = [[vert(k, i) for i in range(cols)] for k in range(K + 1)]
    diamonds = []
    for k in range(1, K):
        for i in range(cols):
            if (k - 1) % 2 == 0:
                lf, rt = V[k][(i - 1) % cols], V[k][i]
            else:
                lf, rt = V[k][i], V[k][(i + 1) % cols]
            diamonds.append(bm.faces.new((V[k - 1][i], rt, V[k + 1][i], lf)))
    for i in range(cols):
        bm.faces.new((V[0][i], V[0][(i + 1) % cols], V[1][i]))
        bm.faces.new((V[K][(i + 1) % cols], V[K][i], V[K - 1][i]))
    res = bmesh.ops.inset_individual(bm, faces=diamonds, thickness=0.036, use_even_offset=True)
    bmesh.ops.delete(bm, geom=diamonds, context="FACES")
    ob = mesh_obj("lattice", bm, stone)
    add_mod(ob, "SOLIDIFY", thickness=th, offset=-1.0)
    add_mod(ob, "BEVEL", width=0.006, segments=2, limit_method="ANGLE", angle_limit=math.radians(40))
    lathe("seat", [(0, 0.0), (0.2, 0.0), (0.16, 0.1), (0, 0.1)], stone, segs=64)
    core(gold, z=0.1 + 0.2, r=0.2, glow=90.0)
    return (0, 0, 0.62), 8.2, 24, 7


# ----------------------------------------------------------------------------- concept B: nested shells
def dome_shell(name, r, th, open_deg, turn_deg, stone, z_axis_tilt=0.0):
    bm = bmesh.new()
    na, npol = 120, 40
    a0 = math.radians(open_deg / 2)
    a1 = 2 * math.pi - a0
    p0 = math.radians(7)
    grid = []
    for j in range(npol + 1):
        p = p0 + (math.pi / 2 - p0) * j / npol
        row = []
        for i in range(na + 1):
            a = a0 + (a1 - a0) * i / na
            row.append(bm.verts.new((r * math.sin(p) * math.cos(a), r * math.sin(p) * math.sin(a), r * math.cos(p))))
        grid.append(row)
    for j in range(npol):
        for i in range(na):
            bm.faces.new((grid[j][i], grid[j + 1][i], grid[j + 1][i + 1], grid[j][i + 1]))
    ob = mesh_obj(name, bm, stone, smooth_deg=30)
    add_mod(ob, "SOLIDIFY", thickness=th, offset=-1.0)
    add_mod(ob, "BEVEL", width=0.01, segments=3, limit_method="ANGLE", angle_limit=math.radians(40))
    add_mod(ob, "WEIGHTED_NORMAL", keep_sharp=True)
    ob.rotation_euler = (0, 0, math.radians(turn_deg))
    return ob


def build_shells(stone, gold):
    plinth(stone)
    dome_shell("shell_in", 0.50, 0.075, 96, -62, stone)
    dome_shell("shell_mid", 0.80, 0.085, 104, -92, stone)
    dome_shell("shell_out", 1.12, 0.095, 112, -116, stone)
    core(gold, z=0.2, r=0.2, glow=60.0)
    return (0, 0, 0.44), 8.2, 22, 16


# ----------------------------------------------------------------------------- concept C: five steles
def build_steles(stone, gold):
    plinth(stone)
    # four fingers and, set apart and lower, the thumb: slabs along a shallow arc, palm side to the camera
    R = 2.6
    spec = [(-0.61, 1.34, 0.30), (-0.20, 1.62, 0.32), (0.21, 1.74, 0.32), (0.62, 1.55, 0.30), (1.16, 0.98, 0.34)]
    for n, (x, h, w) in enumerate(spec):
        x -= 0.22
        a = x / R
        ob = box(f"stele{n}", (-w / 2, -0.12, 0.0), (w / 2, 0.12, h), stone, bevel=0.022)
        ob.location = (R * math.sin(a), 0.38 + R * (1 - math.cos(a)) * -1.0, 0.0)
        ob.rotation_euler = (0, 0, -a * 1.0)
    core(gold, z=0.2, r=0.2, glow=9.0).location = (-0.1, -0.30, 0.62)
    bpy.data.objects["core"].location = (-0.1, -0.42, 0.2)
    return (0, 0, 0.78), 9.0, -24, 8


# ----------------------------------------------------------------------------- render
def setup_render(args):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    cy = sc.cycles
    if not args.cpu:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        try:
            prefs.refresh_devices()
        except Exception:
            prefs.get_devices()
        used = []
        for d in prefs.devices:
            d.use = d.type == "METAL"
            if d.use:
                used.append(d.name)
        cy.device = "GPU" if used else "CPU"
    cy.samples = args.samples
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.012
    cy.use_denoising = True
    cy.denoiser = "OPENIMAGEDENOISE"
    cy.max_bounces = 10
    cy.diffuse_bounces = 4
    cy.glossy_bounces = 6
    cy.caustics_reflective = False
    cy.caustics_refractive = False
    cy.sample_clamp_indirect = 4.0
    cy.seed = 0
    r = sc.render
    r.film_transparent = True
    r.resolution_x, r.resolution_y, r.resolution_percentage = W, H, args.pct
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGBA"
    vs = sc.view_settings
    try:
        vs.view_transform = "Khronos PBR Neutral"
    except TypeError:
        vs.view_transform = "AgX"
    vs.look = "None"


def main():
    args = parse_args()
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    stone, gold = mat_andesite("andesite"), mat_gold("gold")
    build_world()
    target, dist, az, el = {"a": build_lattice, "b": build_shells, "c": build_steles}[args.concept](stone, gold)
    build_lights(target)
    camera(target, dist, az, el, lens=70.0, fstop=11.0)
    setup_render(args)
    os.makedirs(args.out, exist_ok=True)
    bpy.context.scene.render.filepath = os.path.join(args.out, f"{args.concept}.png")
    bpy.ops.render.render(write_still=True)
    print("[concepts] wrote", bpy.context.scene.render.filepath, flush=True)


if __name__ == "__main__":
    main()
