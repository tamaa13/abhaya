# The v4 camera check (PM, 4 Dec): at every landing, render the film's frame and assert, from the transform the player
# actually applied, that the target (its DOM box, logged during the recording) sits inside the frame with its padding,
# that no word, number or control logged on screen crosses the frame's edge, that no ticket figure that differs from
# what the order did is in frame, and that the frame holds unchanged until the target's end; and that the product ends
# on the full frame exactly. Writes a contact sheet of the landed frames (one per target) and a report.
#   python3 film/tools/check4.py <sheet.png> <report.json>
import asyncio, json, os, subprocess, sys, time
from PIL import Image, ImageDraw, ImageFont
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
FILM = os.path.dirname(HERE)
sheet_path, report_path = sys.argv[1], sys.argv[2]
TL = json.load(open(os.path.join(FILM, "player", "timeline.json")))
R = json.load(open(os.path.join(FILM, "clips", "captures-v4", "product4-marks.json")))
prod = next(s for s in TL["scenes"] if s["id"] == "product")
final_figs = {f["key"]: f["text"] for f in (R.get("press_figs") or {}).get("figs", [])}


def row_target(key):
    """(as film/tools/timeline4.py) a figure row as its own target: its DOM box, the screen's boxes at that moment"""
    out = {}
    for ph in ("land", "done"):
        src = R["targets"]["figures"][ph]
        row = next(f for f in src["figs"] if f["key"] == key)
        out[ph] = {**src, "rect": row["rect"], "text": row["text"]}
    return out


R["targets"]["liq"], R["targets"]["cost"] = row_target("Liquidation price"), row_target("Protection cost")
DIALOG = [820, 114, 920, 1213]
PORT = 3291
READY = """() => new Promise((done) => { const t0 = performance.now(); (function check() {
  const on = [...document.querySelectorAll('video')].filter((v) => v.closest('.layer').style.display !== 'none');
  if (on.every((v) => !v.seeking && v.readyState >= 2) || performance.now() - t0 > 6000) done(); else setTimeout(check, 40); })(); })"""
CAM = """() => { const sl = [...document.querySelectorAll('.slot')].filter((s) => s.closest('.layer').style.display !== 'none')
  .sort((a, b) => ((+getComputedStyle(b).opacity > 0.99) - (+getComputedStyle(a).opacity > 0.99)) || (+b.style.zIndex - +a.style.zIndex))[0];
  if (!sl) return null; const m = new DOMMatrixReadOnly(getComputedStyle(sl.querySelector('.cam')).transform); return [m.a, m.e, m.f, +getComputedStyle(sl).opacity]; }"""


def frame_of(cam):
    k, tx, ty, _ = cam
    return [-tx / k, -ty / k, 1920 / k, 1080 / k]


def clip(a):
    """the part of a box inside the window: what runs past the window's own edge is the page's cut, not the camera's"""
    x0, y0 = max(0, a[0]), max(0, a[1])
    return [x0, y0, max(0, min(2560, a[0] + a[2]) - x0), max(0, min(1440, a[1] + a[3]) - y0), *a[4:]]


def inside(a, f, tol=0.6):
    a = clip(a)
    return a[0] >= f[0] - tol and a[1] >= f[1] - tol and a[0] + a[2] <= f[0] + f[2] + tol and a[1] + a[3] <= f[1] + f[3] + tol


def outside(a, f, tol=0.6):
    a = clip(a)
    return a[2] <= 0 or a[3] <= 0 or a[0] + a[2] <= f[0] + tol or a[0] >= f[0] + f[2] - tol or a[1] + a[3] <= f[1] + tol or a[1] >= f[1] + f[3] - tol


async def main():
    srv = subprocess.Popen([sys.executable, os.path.join(HERE, "serve.py"), os.path.join(FILM, "player"), str(PORT)])
    time.sleep(1.5)
    rows, shots = [], []
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(args=["--mute-audio"])
            pg = await b.new_page(viewport={"width": 1920, "height": 1172})
            await pg.goto(f"http://127.0.0.1:{PORT}/?t=0.01", wait_until="load")
            await pg.evaluate("document.fonts.ready")
            await pg.wait_for_timeout(1500)

            async def at(t):
                await pg.evaluate(f"window.__film.seek({t})")
                await pg.wait_for_timeout(150)
                await pg.evaluate(READY)
                await pg.wait_for_timeout(150)
                return await pg.evaluate(CAM)

            for L in prod["landings"]:
                n = L["target"]
                cam = await at(L["t"] + 0.05)
                f = frame_of(cam)
                tg = R["targets"][n]
                after_press = list(tg.values())[0]["u"] > R["marks"]["press"]
                rect = L["rect"]
                atoms, excl = [], []
                for ph in tg.values():
                    for a in ph["atoms"]:
                        if a[4] in ("svg", "canvas", "img") or (len(a) > 5 and a[5] == 0) or (n == "dialog" and not inside(a, DIALOG)):
                            continue
                        if a[1] < 129.5 and a[1] + a[3] > 130.5:  # (a line half under the sticky header: must be out of frame)
                            excl.append(a)
                            continue
                        atoms.append(a)
                    if after_press:
                        excl += [x["rect"] for x in ph.get("figs", []) if final_figs.get(x["key"]) not in (None, x["text"])]
                cut = [a for a in atoms if not inside(a, f) and not outside(a, f)]
                shown = [e for e in excl if not outside(e, f)]
                pads = [(rect[0] - f[0]) / f[2], (f[0] + f[2] - rect[0] - rect[2]) / f[2], (rect[1] - f[1]) / f[3], (f[1] + f[3] - rect[1] - rect[3]) / f[3]]
                full = abs(f[2] - 2560) < 1
                ok_pad = min(pads) >= (0.0 if full else 0.05) - 1e-3
                # (held: the same frame through to the target's end)
                held = None
                if L["until"] - L["t"] > 0.3:
                    cam2 = await at(L["until"] - 0.08)
                    held = max(abs(x - y) for x, y in zip(frame_of(cam2), f)) < 0.5
                cam_shot = await at(L["t"] + 0.35)
                path = sheet_path.replace(".png", f".{n}.png")
                await pg.locator("#frame").screenshot(path=path)
                exp = L["frame"]
                ok = inside(rect, f) and ok_pad and not cut and not shown and (held is not False) and max(abs(f[0] - exp[0]), abs(f[1] - exp[1]), abs(f[2] - exp[2])) < 1.0
                rows.append({"target": n, "t": L["t"], "zoom": round(2560 / f[2], 2), "frame": [round(x, 1) for x in f], "expected": exp, "padding_lrtb_pct": [round(x * 100, 1) for x in pads],
                             "words_cut": len(cut), "nonfinal_in_frame": len(shown), "held": held, "full": full, "ok": ok})
                shots.append((path, n, rows[-1]))
                print(f"{'PASS' if ok else 'FAIL'}  {n:9s} t={L['t']:6.2f} zoom {2560 / f[2]:4.2f}  padding L {pads[0]*100:4.1f} R {pads[1]*100:4.1f} T {pads[2]*100:4.1f} B {pads[3]*100:4.1f}  cut {len(cut)}  non-final {len(shown)}  held {held}{'  (1x)' if full else ''}")
            camE = await at(prod["to"] - 0.05)
            fE = frame_of(camE)
            endful = abs(fE[0]) < 0.5 and abs(fE[1]) < 0.5 and abs(fE[2] - 2560) < 0.5
            rows.append({"target": "(end of the product)", "t": prod["to"] - 0.05, "frame": [round(x, 1) for x in fE], "ok": endful})
            print(f"{'PASS' if endful else 'FAIL'}  the product ends on the full frame: {[round(x, 1) for x in fE]}")
            await b.close()
    finally:
        srv.terminate()
    json.dump(rows, open(report_path, "w"), indent=1)
    cols, w, h, cap = 4, 640, 360, 46
    n = len(shots)
    sheet = Image.new("RGB", (cols * w, ((n + cols - 1) // cols) * (h + cap)), (246, 245, 241))
    d = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial.ttf", 17)
    except Exception:  # noqa: BLE001
        font = ImageFont.load_default()
    for i, (path, name, r) in enumerate(shots):
        x, y = (i % cols) * w, (i // cols) * (h + cap)
        sheet.paste(Image.open(path).convert("RGB").resize((w, h)), (x, y))
        pl, pr, pt, pb = r["padding_lrtb_pct"]
        d.text((x + 10, y + h + 6), f"{name}  {'PASS' if r['ok'] else 'FAIL'}  zoom {r['zoom']}", fill=(23, 23, 26), font=font)
        d.text((x + 10, y + h + 25), f"padding L{pl} R{pr} T{pt} B{pb}%  cut {r['words_cut']}  held {r['held']}", fill=(90, 90, 92), font=font)
    sheet.save(sheet_path)
    print("sheet:", sheet_path)


asyncio.run(main())
