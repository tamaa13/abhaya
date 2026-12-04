# The film's product move (v3, after Agate's pitch film): the live app on production devnet, recorded at twice the
# pixels (1280 x 720 CSS pixels at device scale 2) through Chrome's own screencast, so the film can move a camera
# 2-2.5x into it and stay sharp. Headless Chromium with the sound off (Tama: nothing audible on this machine), in the
# throwaway profile that holds the film's devnet test wallet (never Tama's browser or wallet). Two recordings:
#   signin  signed out: the app at rest, then "Sign in": the dialog over the dimmed page
#   app     signed in: the amount typed, 10x, Protect switched on, the order placed and confirmed, Pro's order
#           book, Portfolio's auto-renew row, the History line
# Each logs when things happen (seconds into its recording) and the boxes (CSS pixels) the camera moves to, and prints
# what the screen said, for CLAIMS.md. Frames go to <frames-dir>/<shot>, then one H.264 file per shot in <out-dir>.
#   python3 film/capture/product.py <profile-dir> <out-dir> <frames-dir> [signin,app]
import asyncio, base64, json, os, re, subprocess, sys, time
from playwright.async_api import async_playwright

BASE = "https://abhayafi.vercel.app"
VIEW = {"width": 1280, "height": 720}
ARGS = ["--mute-audio"]
profile, out, frames_root = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out, exist_ok=True)


class Rec:
    """Chrome's screencast of one page: every frame it paints, as a JPEG with the time it was painted; marks and boxes
    are kept on the same clock (seconds since the epoch) and made relative to the first frame at the end"""

    def __init__(self, ctx, pg, name):
        self.ctx, self.pg, self.name = ctx, pg, name
        self.dir = os.path.join(frames_root, name)
        os.makedirs(self.dir, exist_ok=True)
        for f in os.listdir(self.dir):
            os.remove(os.path.join(self.dir, f))
        self.ts, self.marks, self.boxes, self.said = [], {}, {}, {}

    async def start(self):
        self.cdp = await self.ctx.new_cdp_session(self.pg)
        self.cdp.on("Page.screencastFrame", self.frame)
        await self.cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 92, "maxWidth": 2560, "maxHeight": 1440, "everyNthFrame": 1})

    def frame(self, ev):
        with open(os.path.join(self.dir, f"{len(self.ts):05d}.jpg"), "wb") as f:
            f.write(base64.b64decode(ev["data"]))
        self.ts.append(ev["metadata"]["timestamp"])
        asyncio.ensure_future(self.cdp.send("Page.screencastFrameAck", {"sessionId": ev["sessionId"]}))

    def mark(self, label):
        self.marks[label] = time.time()

    async def box(self, label, *locators):
        bs = []
        for loc in locators:
            try:
                if await loc.count():
                    b = await loc.first.bounding_box()
                    if b:
                        bs.append(b)
            except Exception:  # noqa: BLE001
                pass
        if bs:
            x0, y0 = min(b["x"] for b in bs), min(b["y"] for b in bs)
            x1, y1 = max(b["x"] + b["width"] for b in bs), max(b["y"] + b["height"] for b in bs)
            self.boxes[label] = [time.time(), round(x0), round(y0), round(x1 - x0), round(y1 - y0)]

    async def stop(self):
        self.end = time.time()
        await self.cdp.send("Page.stopScreencast")
        await asyncio.sleep(0.4)

    def encode(self):
        """one H.264 file at 30 frames a second: each frame held until the next one was painted"""
        t0 = self.ts[0]
        lst = os.path.join(self.dir, "list.ffconcat")
        with open(lst, "w") as f:
            f.write("ffconcat version 1.0\n")
            for i, t in enumerate(self.ts):
                d = (self.ts[i + 1] if i + 1 < len(self.ts) else self.end) - t
                f.write(f"file '{i:05d}.jpg'\nduration {max(d, 0.001):.4f}\n")
            f.write(f"file '{len(self.ts) - 1:05d}.jpg'\n")
        dst = os.path.join(out, f"{self.name}.mp4")
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-fps_mode", "cfr", "-r", "30",
                        "-vf", "scale=2560:1440:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "20",
                        "-movflags", "+faststart", dst], check=True)
        rel = lambda x: round(x - t0, 2)
        return {"file": dst, "frames": len(self.ts), "duration": rel(self.end),
                "marks": {k: rel(v) for k, v in self.marks.items()},
                "boxes": {k: [rel(v[0])] + v[1:] for k, v in self.boxes.items()}, "said": self.said}


async def signin(p):
    b = await p.chromium.launch(headless=True, args=ARGS)
    ctx = await b.new_context(viewport=VIEW, device_scale_factor=2)
    pg = await ctx.new_page()
    await pg.goto(BASE + "/trade/sol?loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(5000)
    await pg.mouse.move(1270, 710)
    r = Rec(ctx, pg, "signin")
    await r.start()
    try:
        await pg.wait_for_timeout(4000)
        btn = pg.locator("[data-app] header").get_by_role("button", name="Sign in").first
        await r.box("signin-button", btn)
        r.mark("open")
        await btn.click()
        dlg = pg.get_by_role("dialog")
        await dlg.wait_for(timeout=20000)
        await pg.wait_for_timeout(500)
        r.mark("dialog")
        await r.box("dialog", dlg)
        await r.box("nothing", pg.get_by_text("Nothing to install", exact=False))
        r.said["dialog"] = (await dlg.inner_text()).replace("\n", " | ")[:400]
        await pg.wait_for_timeout(4800)
        r.mark("close")
        await pg.keyboard.press("Escape")
        await pg.wait_for_timeout(1600)
        r.mark("end")
    except Exception as e:  # noqa: BLE001
        print("signin FAILED:", str(e)[:300])
    await r.stop()
    await ctx.close()
    await b.close()
    return r


async def app(p):
    ctx = await p.chromium.launch_persistent_context(profile, headless=True, args=ARGS, viewport=VIEW, device_scale_factor=2)
    pg = ctx.pages[0] if ctx.pages else await ctx.new_page()
    await pg.goto(BASE + "/trade/sol?loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(6000)
    # the ticket as a first-time visitor finds it: Simple, no amount, 5x, Protect off
    simple = pg.get_by_role("radio", name="Simple", exact=True).first
    if await simple.get_attribute("aria-checked") != "true":
        await simple.click()
        await pg.wait_for_timeout(1500)
    amt = pg.locator("input[inputmode=decimal]").first
    await amt.click()
    await pg.keyboard.press("ControlOrMeta+A")
    await pg.keyboard.press("Backspace")
    await pg.get_by_role("radio", name="5x", exact=True).click()
    await pg.wait_for_timeout(900)
    sw = pg.get_by_role("switch", name="Protect").first
    if await sw.get_attribute("aria-checked") == "true":
        await sw.click()
    await amt.evaluate("e => e.blur()")
    await pg.mouse.move(1270, 710)
    await pg.wait_for_timeout(1500)
    r = Rec(ctx, pg, "app")
    await r.start()
    try:
        await pg.wait_for_timeout(1500)
        # (the ticket comes up so the amount, the leverage, Protect, the figures and the button are all in frame)
        for _ in range(4):
            await pg.mouse.wheel(0, 60)
            await pg.wait_for_timeout(70)
        await pg.wait_for_timeout(1000)
        r.mark("amount")
        await r.box("amount", amt)
        await amt.click()
        await pg.wait_for_timeout(400)
        await pg.keyboard.type("50", delay=240)
        await pg.wait_for_timeout(1000)
        r.mark("lev")
        await r.box("lev", pg.get_by_role("radiogroup", name="Leverage"))
        await pg.wait_for_timeout(700)
        await pg.get_by_role("radio", name="10x", exact=True).click()
        r.mark("lev-click")
        await pg.wait_for_timeout(1300)
        r.mark("protect")
        line = pg.get_by_text("Pays out if", exact=False)
        await r.box("protect", sw, pg.get_by_text("Off. It lowers", exact=False))
        await pg.wait_for_timeout(800)
        await sw.click()
        r.mark("protect-click")
        await pg.wait_for_timeout(1500)
        await r.box("protect-on", sw, line)
        r.mark("liq")
        await r.box("liq", pg.get_by_text("Liquidation price", exact=True), pg.get_by_text(re.compile(r"^[0-9.,]+ without protection$")))
        await pg.wait_for_timeout(2600)
        r.mark("cost")
        await r.box("cost", pg.get_by_text("Protection cost", exact=True), pg.get_by_text("of the position a day", exact=False))
        body = await pg.locator("main").inner_text()
        k = body.lower().find("leverage")
        r.said["ticket"] = body[k:k + 760].replace("\n", " | ")
        await pg.wait_for_timeout(2400)
        btn = pg.get_by_role("button", name="Open long with protection")
        r.mark("button")
        await r.box("button", btn)
        await pg.wait_for_timeout(1400)
        r.mark("press")
        await btn.click()
        ok = pg.get_by_text("Position and protection opened", exact=False)
        for _ in range(120):
            if await ok.count():
                break
            await pg.wait_for_timeout(250)
        r.mark("toast")
        await pg.wait_for_timeout(500)
        st = pg.get_by_role("status").filter(has_text="Position and protection opened")
        await r.box("toast", st, ok)
        r.said["toast"] = (await (st if await st.count() else ok).first.inner_text()).replace("\n", " | ")[:300] if await ok.count() else "NO CONFIRMATION"
        # (the ticket quotes again on top of the new position and the confirmation sits under the button, below the
        #  fold: the page comes up to it, which the film reads as the camera following)
        b = await (st if await st.count() else ok).first.bounding_box()
        if b and b["y"] + b["height"] > 660:
            for _ in range(int((b["y"] + b["height"] - 560) / 40) + 1):
                await pg.mouse.wheel(0, 40)
                await pg.wait_for_timeout(45)
        await pg.wait_for_timeout(700)
        r.mark("confirm")
        await r.box("confirm", btn, st, ok)
        await r.box("toast-line", st, ok)
        await pg.wait_for_timeout(3200)
        # back up, then Pro: the order book
        r.mark("top")
        for _ in range(4):
            await pg.mouse.wheel(0, -60)
            await pg.wait_for_timeout(70)
        await pg.wait_for_timeout(1000)
        await r.box("switch", pg.get_by_role("radiogroup", name="How much of the trading screen to show"))
        r.mark("pro")
        await pg.get_by_role("radio", name="Pro", exact=True).first.click()
        await pg.get_by_text("Reduce-only", exact=False).first.wait_for(timeout=20000)
        await pg.wait_for_timeout(1000)
        r.mark("book")
        await r.box("book", pg.locator("section[aria-label='Order book and trades']"))
        await pg.wait_for_timeout(4200)
        # Portfolio: the protection renews by itself, within a ceiling; then the History line
        r.mark("portfolio")
        await pg.locator("[data-app] header").get_by_role("link", name="Portfolio").first.click()
        row = pg.get_by_text("Renews by itself, up to", exact=False).first
        await row.wait_for(timeout=30000)
        await pg.wait_for_timeout(1600)
        r.mark("renew")
        r.said["renew"] = (await row.locator("xpath=ancestor::li[1]").first.inner_text()).replace("\n", " | ")[:300]
        hist = pg.locator("ol > li", has_text="With protection").first
        await hist.wait_for(timeout=30000)
        await pg.wait_for_timeout(1200)
        # one pan down: the protection row (auto-renew and its ceiling) near the top, the History under it
        r.mark("scroll")
        y = (await row.locator("xpath=ancestor::li[1]").first.bounding_box())["y"]
        for _ in range(max(1, int((y - 110) / 60))):
            await pg.mouse.wheel(0, 60)
            await pg.wait_for_timeout(60)
        await pg.wait_for_timeout(1000)
        r.mark("renew-in")
        await r.box("renew", row.locator("xpath=ancestor::li[1]"))
        await r.box("cap", row)
        await pg.wait_for_timeout(3400)
        r.mark("history")
        await r.box("history", hist)
        r.said["history"] = (await hist.inner_text()).replace("\n", " | ")[:400]
        await pg.wait_for_timeout(3800)
        r.mark("end")
    except Exception as e:  # noqa: BLE001
        print("app FAILED:", str(e)[:300])
    await r.stop()
    # (not in the film: the next visit opens in Simple again)
    try:
        await pg.goto(BASE + "/trade/sol?loader=0", wait_until="networkidle")
        await pg.wait_for_timeout(2500)
        s = pg.get_by_role("radio", name="Simple", exact=True).first
        if await s.get_attribute("aria-checked") != "true":
            await s.click()
            await pg.wait_for_timeout(800)
    except Exception:  # noqa: BLE001
        pass
    await ctx.close()
    return r


async def wallet(p):
    """(not recorded) a new devnet test wallet kept in this profile, funded from the app's own Faucet: an account with no
    history, no positions and no contracts, as a first-time visitor has"""
    ctx = await p.chromium.launch_persistent_context(profile, headless=True, args=ARGS, viewport=VIEW)
    pg = ctx.pages[0] if ctx.pages else await ctx.new_page()
    await pg.goto(BASE + "/trade/sol?testwallet=1&loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(2500)
    head = pg.locator("[data-app] header")
    if await head.get_by_role("button", name="Sign in").count():
        await head.get_by_role("button", name="Sign in").first.click()
        await pg.wait_for_timeout(900)
        await pg.get_by_role("button", name="Use a test wallet kept in this browser").click()
        await pg.wait_for_timeout(7000)
    print("header:", (await head.inner_text()).replace("\n", " | ")[:200])
    for _ in range(2):
        if "$0.00 in wallet" not in await head.inner_text():
            break
        await head.get_by_role("button", name="Faucet").click()
        for _ in range(60):
            await pg.wait_for_timeout(500)
            if "$0.00 in wallet" not in await head.inner_text():
                break
    await pg.wait_for_timeout(1500)
    print("funded:", (await head.inner_text()).replace("\n", " | ")[:200])
    await ctx.close()


async def main():
    only = sys.argv[4].split(",") if len(sys.argv) > 4 else ["signin", "app"]
    path = os.path.join(out, "product-marks.json")
    marks = json.load(open(path)) if os.path.exists(path) else {}
    async with async_playwright() as p:
        for name in only:
            if name == "wallet":
                await wallet(p)
                continue
            r = await {"signin": signin, "app": app}[name](p)
            if r.ts:
                marks[name] = r.encode()
                print(name, json.dumps({k: v for k, v in marks[name].items() if k != "said"}))
                for k, v in r.said.items():
                    print(f"  {k}: {v}")
    json.dump(marks, open(path, "w"), indent=1)


asyncio.run(main())
