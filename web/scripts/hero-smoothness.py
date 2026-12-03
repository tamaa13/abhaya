"""
How smoothly the landing's story plays: the chart left alone, then one slow scripted scroll from the top of the page
to the end of the film, timed frame by frame (requestAnimationFrame) in a real browser.

  python3 scripts/hero-smoothness.py [url] [--seconds 16] [--headed]

Needs Playwright for Python with Chromium (pip install playwright; playwright install chromium). Runs three times:
a 1440x900 desktop, the same with the CPU slowed four times, and a 390x844 phone (touch, three device pixels per
pixel, CPU slowed four times as a phone's is). For each it prints the average frames per second, the share of
frames that took over 20 ms, the worst frame, and the film's own counters (window.__abhayaStory, set by
src/components/landing/HeroStory.tsx):
  waited   frames in which the film was on screen and more than one frame behind the scroll because the frames ahead
           were not decoded yet (it holds; it never skips)
  blank    frames in which the film was on screen with nothing drawn (must be 0)
The pass line used on 3 Dec 2026: 55 fps or more on average, under 3% of frames over 20 ms, worst under 50 ms, 0 blank.

Chromium draws with the GPU here (the script says which renderer it got: a software renderer makes every number
worse and says little about a real screen). --headed opens a window, for watching it.
"""
import argparse
import asyncio
import json
import statistics

from playwright.async_api import async_playwright

ap = argparse.ArgumentParser()
ap.add_argument("url", nargs="?", default="http://localhost:3200/")
ap.add_argument("--seconds", type=float, default=16.0, help="how long the scroll through the story takes")
ap.add_argument("--headed", action="store_true")
args = ap.parse_args()

RECORD = """
() => {
  window.__ft = [];
  let last = 0;
  const loop = (t) => { if (last) window.__ft.push(t - last); last = t; window.__rec = requestAnimationFrame(loop); };
  window.__rec = requestAnimationFrame(loop);
}
"""
STOP = "() => { cancelAnimationFrame(window.__rec); const f = window.__ft; window.__ft = []; return f; }"
SCROLL = """
(seconds) => new Promise((done) => {
  const t = document.querySelector('.story-track');
  const r = t.getBoundingClientRect();
  const top = r.top + window.scrollY, span = r.height - window.innerHeight;
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / (seconds * 1000));
    window.scrollTo(0, top + span * k);
    if (k < 1) requestAnimationFrame(step); else setTimeout(done, 700);
  };
  requestAnimationFrame(step);
})
"""
RENDERER = """
() => { try { const g = document.createElement('canvas').getContext('webgl'); const e = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(e.UNMASKED_RENDERER_WEBGL); } catch (e) { return 'unknown'; } }
"""


def report(name, ft, counters=None):
    if not ft:
        print(f"  {name}: no frames recorded")
        return
    # (the first frame after starting the recorder spans whatever came before it)
    ft = ft[1:]
    avg = statistics.fmean(ft)
    over = sum(1 for x in ft if x > 20.0)
    line = f"  {name}: {len(ft)} frames | avg {1000 / avg:.1f} fps | over 20 ms: {over} ({100 * over / len(ft):.1f}%) | worst {max(ft):.1f} ms"
    if counters is not None:
        line += f" | film: painted {counters.get('painted')}, waited {counters.get('waited')}, blank {counters.get('blank')}"
    print(line)


async def run(browser, name, viewport, scale, mobile, throttle):
    ctx = await browser.new_context(viewport=viewport, device_scale_factor=scale, is_mobile=mobile, has_touch=mobile)
    # (a later visit: the opening is not part of this measurement)
    await ctx.add_init_script("try { sessionStorage.setItem('abhaya-seen', '1') } catch (e) {}")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:200]))
    if throttle > 1:
        cdp = await ctx.new_cdp_session(page)
        await cdp.send("Emulation.setCPUThrottlingRate", {"rate": throttle})
    await page.goto(args.url, wait_until="load")
    print(f"{name} ({viewport['width']}x{viewport['height']} at {scale}x, CPU {'slowed ' + str(throttle) + ' times' if throttle > 1 else 'as it is'}; renderer: {await page.evaluate(RENDERER)})")
    await page.wait_for_timeout(1200)
    # the chart left alone: the evening adds a candle every 1.3 s
    await page.evaluate(RECORD)
    await page.wait_for_timeout(6000)
    report("left alone, 6 s", await page.evaluate(STOP))
    # the scroll through the story
    await page.evaluate("() => { const s = window.__abhayaStory; if (s) { s.painted = 0; s.waited = 0; s.blank = 0; } }")
    await page.evaluate(RECORD)
    await page.evaluate(SCROLL, args.seconds)
    ft = await page.evaluate(STOP)
    counters = json.loads(await page.evaluate("() => JSON.stringify(window.__abhayaStory || {})"))
    report(f"scroll through the story, {args.seconds:.0f} s", ft, counters)
    for e in errors[:3]:
        print("  page error:", e)
    await ctx.close()


async def main():
    async with async_playwright() as p:
        # the full Chromium (not the headless shell), so the page is drawn with the GPU as on a real screen
        browser = await p.chromium.launch(channel="chromium", headless=not args.headed, args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"])
        await run(browser, "desktop", {"width": 1440, "height": 900}, 1, False, 1)
        await run(browser, "desktop, slow CPU", {"width": 1440, "height": 900}, 1, False, 4)
        await run(browser, "phone", {"width": 390, "height": 844}, 3, True, 4)
        await browser.close()


asyncio.run(main())
