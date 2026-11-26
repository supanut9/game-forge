"""Game Forge fixed camera rig for render-back.

Usage (run by `forge model-review --blend file.blend`):
  blender -b file.blend --python rig.py -- --out DIR [--views front,three_quarter,side,back]
          [--height-px 24] [--res 64] [--facing +X] [--flat]

Renders every visible mesh with orthographic cameras from fixed directions, a fixed light,
transparent background, and the model's pivot (world origin) at the bottom-centre of the frame.
Writes DIR/<view>.png and DIR/stats.json ({"tris": n, "textures": [{"name", "w", "h"}]}).
The same rig must render the reference so both rows of the comparison match.
"""
import json
import math
import os
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    if name in argv:
        i = argv.index(name)
        return argv[i + 1] if i + 1 < len(argv) and not argv[i + 1].startswith("--") else True
    return default


out_dir = os.path.abspath(arg("--out", "review/build"))
views = str(arg("--views", "front,three_quarter,side,back")).split(",")
height_px = int(arg("--height-px", 0) or 0)
facing = str(arg("--facing", "+X"))
flat = bool(arg("--flat", False))
os.makedirs(out_dir, exist_ok=True)

scene = bpy.context.scene
meshes = [o for o in scene.objects if o.type == "MESH" and o.visible_get()]
if not meshes:
    print("rig.py: no visible mesh objects in the scene", file=sys.stderr)
    sys.exit(2)

# ---- bounds + stats ----
deps = bpy.context.evaluated_depsgraph_get()
lo = Vector((math.inf, math.inf, math.inf))
hi = Vector((-math.inf, -math.inf, -math.inf))
tris = 0
for o in meshes:
    ev = o.evaluated_get(deps)
    me = ev.to_mesh()
    me.calc_loop_triangles()
    tris += len(me.loop_triangles)
    for v in me.vertices:
        w = ev.matrix_world @ v.co
        lo = Vector((min(lo.x, w.x), min(lo.y, w.y), min(lo.z, w.z)))
        hi = Vector((max(hi.x, w.x), max(hi.y, w.y), max(hi.z, w.z)))
    ev.to_mesh_clear()

textures = []
for img in bpy.data.images:
    if img.size[0] and img.size[1]:
        textures.append({"name": img.name, "w": int(img.size[0]), "h": int(img.size[1])})

model_h = max(hi.z - lo.z, 1e-6)
reach = max(abs(lo.x), abs(hi.x), abs(lo.y), abs(hi.y), 1e-6)
res = int(arg("--res", 0) or 0)
if not res:
    res = max(32, int(math.ceil((height_px or 64) * 2 / 8.0)) * 8)
margin_px = 2
# world units per pixel: model height maps to height_px when given, else fill ~70% of the frame
upp = model_h / height_px if height_px else max(model_h, 2 * reach) / (res * 0.7)
ortho = upp * res

# ---- render settings ----
r = scene.render
r.resolution_x = res
r.resolution_y = res
r.resolution_percentage = 100
r.film_transparent = True
r.image_settings.file_format = "PNG"
r.image_settings.color_mode = "RGBA"
r.engine = "BLENDER_WORKBENCH"
shading = scene.display.shading
shading.light = "FLAT" if flat else "STUDIO"
shading.color_type = "MATERIAL"
try:
    scene.display.render_aa = "OFF" if flat else "8"
except Exception:
    pass
try:
    scene.view_settings.view_transform = "Standard"
except Exception:
    pass

# ---- camera directions (unit vector from model to camera), relative to the facing axis ----
face = {"+X": 0.0, "+Y": 90.0, "-X": 180.0, "-Y": -90.0}.get(facing, 0.0)
yaw = {"front": 0.0, "three_quarter": 45.0, "side": 90.0, "back": 180.0, "side_left": -90.0}

cam_data = bpy.data.cameras.new("forge_rig_cam")
cam_data.type = "ORTHO"
cam_data.ortho_scale = ortho
cam = bpy.data.objects.new("forge_rig_cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

# fixed key light (used by EEVEE/Cycles if someone switches engines; workbench uses studio light)
light_data = bpy.data.lights.new("forge_rig_sun", "SUN")
light_data.energy = 3.0
light = bpy.data.objects.new("forge_rig_sun", light_data)
light.rotation_euler = (math.radians(50), 0, math.radians(30))
scene.collection.objects.link(light)

# the frame's bottom edge sits margin_px below the model's lowest point; pivot (origin) at centre x
centre_z = lo.z - margin_px * upp + ortho / 2
dist = reach * 4 + model_h * 4 + 10
for v in views:
    if v not in yaw:
        print(f"rig.py: unknown view {v}", file=sys.stderr)
        sys.exit(2)
    a = math.radians(face + yaw[v])
    d = Vector((math.cos(a), math.sin(a), 0.0))
    cam.location = Vector((0.0, 0.0, centre_z)) + d * dist
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    cam_data.clip_end = dist * 2 + model_h
    r.filepath = os.path.join(out_dir, f"{v}.png")
    bpy.ops.render.render(write_still=True)

with open(os.path.join(out_dir, "stats.json"), "w") as f:
    json.dump({"tris": tris, "textures": textures, "res": res, "height_px": height_px, "views": views}, f, indent=2)
print(f"rig.py: rendered {len(views)} views at {res}px to {out_dir} ({tris} tris)")
