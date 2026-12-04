# How smoothly the review player plays on a phone (PM, 4 Dec, v4.3: Tama found the text "kurang smooth" on his phone).
# The player in phone emulation (844 x 390 at device scale 3, touch), the CPU slowed 4 times (Chrome's own
# throttling), the film played from the start as a viewer does ("Play with sound", muted here), every animation frame
# timed. Per scene: the frames the screen should have shown at 60 a second, the ones it missed (a frame that took
# longer than 1.5 vsyncs counts the vsyncs it missed), the longest frame; and around each caption phrase change and
# each line's reveal (the first 0.8 s), the same. Also each video's own dropped-frame count.
#   python3 film/tools/smooth.py <out.json> [--player <dir>] [--rate 4] [--query <player query string>]
import asyncio, json, os, subprocess, sys, time
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
FILM = os.path.dirname(HERE)
out_path = sys.argv[1]
query = sys.argv[sys.argv.index("--query") + 1] if "--query" in sys.argv else ""
PLAYER = sys.argv[sys.argv.index("--player") + 1] if "--player" in sys.argv else os.path.join(FILM, "player")
RATE = float(sys.argv[sys.argv.index("--rate") + 1]) if "--rate" in sys.argv else 4.0
TL = json.load(open(os.path.join(PLAYER, "timeline.json")))
VS = 1000 / 60
LOG = """(() => { window.__frames = []; const a = () => document.getElementById('track');
  const loop = (ts) => { const au = a(); window.__frames.push([ts, au ? au.currentTime : -1, au ? au.paused : true]); requestAnimationFrame(loop); };
  requestAnimationFrame(loop); })()"""


def stats(fr, t0, t1):
    """frames whose film time is in [t0, t1): expected vsyncs, missed vsyncs, longest frame (ms)"""
    sel = [(fr[i][0] - fr[i - 1][0]) for i in range(1, len(fr)) if t0 <= fr[i][1] < t1 and not fr[i][2]]
    if not sel:
        return {"frames": 0, "missed": 0, "missed_pct": 0.0, "longest_ms": 0.0}
    missed = sum(max(0, round(d / VS) - 1) for d in sel if d > 1.5 * VS)
    expected = sum(max(1, round(d / VS)) for d in sel)
    return {"frames": len(sel), "missed": missed, "missed_pct": round(100 * missed / max(1, expected), 1), "longest_ms": round(max(sel), 1)}


async def main():
    srv = subprocess.Popen([sys.executable, os.path.join(HERE, "serve.py"), PLAYER, "3296"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.2)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(args=["--mute-audio", "--autoplay-policy=no-user-gesture-required"])
            ctx = await b.new_context(viewport={"width": 844, "height": 390}, device_scale_factor=3, is_mobile=True, has_touch=True)
            pg = await ctx.new_page()
            cdp = await ctx.new_cdp_session(pg)
            await pg.goto(f"http://127.0.0.1:3296/{('?' + query) if query else ''}", wait_until="load")
            await pg.evaluate("document.fonts.ready")
            await pg.wait_for_timeout(3000)
            await cdp.send("Emulation.setCPUThrottlingRate", {"rate": RATE})
            await cdp.send("Performance.enable")
            await pg.evaluate(LOG)
            await pg.locator("#go").tap()
            dur = TL["duration"]
            # (the main thread's own work, sampled every 0.25 s: script, style, layout and paint recording)
            samples, t_end = [], time.time() + dur + 2.5
            while time.time() < t_end:
                m = {x["name"]: x["value"] for x in (await cdp.send("Performance.getMetrics"))["metrics"]}
                ft = await pg.evaluate("document.getElementById('track').currentTime")
                samples.append((time.time(), ft, m.get("TaskDuration", 0.0)))
                await asyncio.sleep(0.25)
            fr = await pg.evaluate("window.__frames")
            vq = await pg.evaluate("""[...document.querySelectorAll('video')].map((v) => { const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
              return { src: v.getAttribute('src'), dropped: q ? q.droppedVideoFrames : null, total: q ? q.totalVideoFrames : null }; })""")
            await b.close()
    finally:
        srv.terminate()
    rows = {"rate": RATE, "player": PLAYER, "scenes": [], "phrase_changes": [], "reveals": [], "videos": [v for v in vq if v["total"]]}

    def busy(t0, t1):
        """the main thread's busy share while the film was in [t0, t1)"""
        w = d = 0.0
        for (wa, fa, ta), (wb, fb, tb) in zip(samples, samples[1:]):
            if t0 <= fa < t1:
                w += wb - wa
                d += tb - ta
        return round(100 * d / w, 1) if w else 0.0

    for s in TL["scenes"]:
        rows["scenes"].append({"id": s["id"], "kind": s["kind"], "from": s["from"], "to": s["to"], **stats(fr, s["from"], s["to"]), "main_thread_busy_pct": busy(s["from"], s["to"])})
    for c in TL["clips"]:
        for ph in c["phrases"]:
            t = c["at"] + ph["t"]
            rows["phrase_changes"].append({"text": ph["text"], "t": round(t, 2), **stats(fr, t - 0.1, t + 0.4)})
    for s in TL["scenes"]:
        if s["kind"] == "beat":
            rows["reveals"].append({"text": s["text"], "t": s["from"], **stats(fr, s["from"], s["from"] + 0.8)})
    whole = stats(fr, 0, TL["duration"])
    rows["whole"] = whole
    json.dump(rows, open(out_path, "w"), indent=1)
    print(f"whole film: {whole['frames']} frames, {whole['missed']} missed vsyncs ({whole['missed_pct']}%), longest {whole['longest_ms']} ms")
    by_kind = {}
    for r in rows["scenes"]:
        k = by_kind.setdefault(r["kind"], [0, 0, 0.0, []])
        k[0] += r["missed"]
        k[1] += r["frames"] + r["missed"]
        k[2] = max(k[2], r["longest_ms"])
        k[3].append(r["main_thread_busy_pct"])
    rows["by_kind"] = {k: {"missed": m, "frames": n, "missed_pct": round(100 * m / max(1, n), 2), "longest_ms": lg, "main_thread_busy_pct": round(sum(b) / len(b), 1)} for k, (m, n, lg, b) in by_kind.items()}
    for k, (m, n, lg, b) in by_kind.items():
        print(f"  {k:8s} missed {m:5d} of {n:6d} ({100 * m / max(1, n):5.1f}%), longest {lg:6.1f} ms, main thread busy {sum(b) / len(b):5.1f}%")
    json.dump(rows, open(out_path, "w"), indent=1)
    pc = rows["phrase_changes"]
    print(f"  caption changes (0.5 s around each): missed {sum(r['missed'] for r in pc)}, worst {max(r['longest_ms'] for r in pc)} ms")
    rv = rows["reveals"]
    print(f"  line reveals (first 0.8 s): missed {sum(r['missed'] for r in rv)}, worst {max(r['longest_ms'] for r in rv)} ms")
    print("  videos:", [(v["src"].split("/")[-1], v["dropped"], v["total"]) for v in rows["videos"]])


asyncio.run(main())
