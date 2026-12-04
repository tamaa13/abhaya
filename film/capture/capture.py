# The film's product captures, recorded on production devnet (https://abhayafi.vercel.app) by headless Chromium with
# the sound off (Tama: nothing audible on this machine), in a throwaway browser profile holding a devnet test wallet
# made for the film (never Tama's browser or wallet). One recording per shot. Each shot logs when the part to keep
# begins and ends, and the box (page pixels) of what the film zooms onto, so the film reads on a phone.
#   python3 film/capture/capture.py <profile-dir> <out-dir> [shot,shot,...]
import asyncio, json, os, sys, time
from playwright.async_api import async_playwright

BASE = "https://abhayafi.vercel.app"
profile, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
marks = {}
ARGS = ["--mute-audio"]
VIEW = {"width": 1280, "height": 720}


async def shot(p, name, fn, persistent=True):
    vid = os.path.join(out, name)
    os.makedirs(vid, exist_ok=True)
    if persistent:
        ctx = await p.chromium.launch_persistent_context(profile, headless=True, args=ARGS, viewport=VIEW, record_video_dir=vid, record_video_size=VIEW)
    else:
        b = await p.chromium.launch(headless=True, args=ARGS)
        ctx = await b.new_context(viewport=VIEW, record_video_dir=vid, record_video_size=VIEW)
    pg = ctx.pages[0] if ctx.pages else await ctx.new_page()
    t0 = time.monotonic()
    state = {}

    def mark(label="in"):
        state[label] = round(time.monotonic() - t0, 2)

    async def box(label, locator):
        b = await locator.first.bounding_box()
        if b:
            state["box_" + label] = [round(b["x"]), round(b["y"]), round(b["width"]), round(b["height"])]

    try:
        await fn(pg, mark, box)
    except Exception as e:  # noqa: BLE001
        print(name, "FAILED:", str(e)[:200])
    path = await pg.video.path() if pg.video else None
    await ctx.close()
    marks[name] = {"file": path, **state}
    print(name, json.dumps(marks[name]))


async def signin(pg, mark, box):
    await pg.goto(BASE + "/trade/sol?loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(2500)
    await pg.locator("[data-app] header").get_by_role("button", name="Sign in").first.click()
    dlg = pg.get_by_role("dialog")
    await dlg.wait_for(timeout=20000)
    await pg.wait_for_timeout(900)
    mark()
    await box("dialog", dlg)
    await box("nothing", pg.get_by_text("Nothing to install", exact=False))
    await pg.wait_for_timeout(9000)
    mark("out")


async def make_wallet(pg, mark, box):
    await pg.goto(BASE + "/trade/sol?testwallet=1&loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(2000)
    if await pg.locator("[data-app] header").get_by_role("button", name="Sign in").count():
        await pg.locator("[data-app] header").get_by_role("button", name="Sign in").first.click()
        await pg.wait_for_timeout(800)
        await pg.get_by_role("button", name="Use a test wallet kept in this browser").click()
        await pg.wait_for_timeout(6000)
    print("header:", (await pg.locator("[data-app] header").inner_text()).replace("\n", " | ")[:160])


async def ticket(pg, mark, box):
    await pg.goto(BASE + "/trade/sol?loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(5000)
    amt = pg.locator("input[inputmode=decimal]").first
    await amt.fill("50")
    await pg.get_by_role("radio", name="10x", exact=True).click()
    await pg.wait_for_timeout(1500)
    mark()
    await pg.wait_for_timeout(700)
    # (above 10x a position needs protection: the ticket picks a fairly priced strike, the dip it covers)
    await pg.get_by_role("radio", name="20x", exact=True).click()
    await pg.get_by_text("Pays out if", exact=False).first.wait_for(timeout=15000)
    await pg.wait_for_timeout(400)
    await box("protect", pg.get_by_text("Pays out if", exact=False).locator("xpath=.."))
    await box("leverage", pg.get_by_role("radiogroup", name="Leverage"))
    await pg.wait_for_timeout(4500)
    mark("open")
    await pg.get_by_role("button", name="Open long with protection").click()
    for _ in range(40):
        await pg.wait_for_timeout(500)
        if await pg.get_by_text("Position and protection opened").count():
            break
    await pg.wait_for_timeout(1500)
    mark("out")


async def history(pg, mark, box):
    await pg.goto(BASE + "/portfolio?loader=0", wait_until="networkidle")
    line = pg.locator("ol > li", has_text="With protection").first
    await line.wait_for(timeout=30000)
    await line.scroll_into_view_if_needed()
    await pg.mouse.wheel(0, 120)
    await pg.wait_for_timeout(1200)
    mark()
    await box("line", line)
    await pg.wait_for_timeout(6500)
    mark("out")


async def renew(pg, mark, box):
    await pg.goto(BASE + "/portfolio?loader=0", wait_until="networkidle")
    row = pg.get_by_text("Renews by itself, up to", exact=False).first
    await row.wait_for(timeout=30000)
    await row.scroll_into_view_if_needed()
    await pg.mouse.wheel(0, -200)
    await pg.wait_for_timeout(1200)
    mark()
    await box("row", row.locator("xpath=ancestor::li[1]"))
    await box("cap", row)
    await pg.wait_for_timeout(6500)
    mark("out")


async def pro(pg, mark, box):
    await pg.goto(BASE + "/trade/sol?loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(5000)
    await box("switch", pg.get_by_role("radiogroup", name="How much of the trading screen to show"))
    mark()
    await pg.wait_for_timeout(1200)
    await pg.get_by_role("radio", name="Pro", exact=True).first.click()
    await pg.get_by_text("Reduce-only", exact=False).first.wait_for(timeout=20000)
    await pg.wait_for_timeout(800)
    mark("pro")
    await pg.wait_for_timeout(7500)
    mark("out")
    await pg.get_by_role("radio", name="Simple", exact=True).first.click()
    await pg.wait_for_timeout(800)


async def pick_pro(pg, mark, box):
    # "Pick the dip you want covered.": BTC at 10x on Pro, Protect on, the strike table with each rung's cost a day;
    # the strike in force is the ticket's own default (fairly priced). Prints what the ticket shows, for CLAIMS.md.
    await pg.goto(BASE + "/trade/btc?loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(4000)
    await pg.get_by_role("radio", name="Pro", exact=True).first.click()
    await pg.get_by_text("Reduce-only", exact=False).first.wait_for(timeout=20000)
    await pg.wait_for_timeout(1200)
    lev = pg.get_by_label("Leverage")
    await lev.focus()
    await pg.keyboard.press("Home")
    for _ in range(18):  # (1x + 18 steps of 0.5 = 10x)
        await pg.keyboard.press("ArrowRight")
    await pg.wait_for_timeout(1500)
    print("leverage:", await lev.input_value())
    mark()
    sw = pg.get_by_role("switch", name="Protect")
    await (sw.first if await sw.count() else pg.get_by_text("Protect", exact=True).last).click()
    grp = pg.get_by_role("radiogroup", name="Protection strike")
    await grp.wait_for(timeout=15000)
    await pg.wait_for_timeout(1800)
    await box("strikes", grp)
    pick = grp.get_by_role("radio").filter(has_text="49,200")
    if await pick.count():
        await pick.first.click()
        await pg.wait_for_timeout(1500)
    on = grp.locator("[aria-checked=true]")
    print("in force:", (await on.first.inner_text()).replace("\n", " | ") if await on.count() else "none")
    body = await pg.locator("main").inner_text()
    k = body.find("Notional")
    print("summary:", body[k:k + 400].replace("\n", " | "))
    await pg.wait_for_timeout(5000)
    mark("out")
    await (sw.first if await sw.count() else pg.get_by_text("Protect", exact=True).last).click()
    await pg.get_by_role("radio", name="Simple", exact=True).first.click()
    await pg.wait_for_timeout(800)


async def pick_sol(pg, mark, box):
    # "Pick the dip you want covered." on the story asset (PM, 4 Dec, after the two weekly expiries): SOL, Simple, 10x,
    # $50; Protect switched off, then on: the line that names the dip it covers, its cost and its cost a day arrive.
    # Prints what the ticket shows, for CLAIMS.md.
    await pg.goto(BASE + "/trade/sol?loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(5000)
    await pg.locator("input[inputmode=decimal]").first.fill("50")
    await pg.get_by_role("radio", name="10x", exact=True).click()
    await pg.get_by_text("Pays out if", exact=False).first.wait_for(timeout=20000)
    sw = pg.get_by_role("switch", name="Protect").first
    if await sw.get_attribute("aria-checked") == "true":
        await sw.click()
    # (the cost a day sits under the fold at 720 px: bring the ticket up)
    await pg.mouse.move(1000, 500)
    await pg.mouse.wheel(0, 240)
    await pg.wait_for_timeout(1800)
    mark()
    await pg.wait_for_timeout(900)
    await sw.click()
    line = pg.get_by_text("Pays out if", exact=False).first
    await line.wait_for(timeout=15000)
    await pg.wait_for_timeout(600)
    await box("protect", line.locator("xpath=.."))
    await box("leverage", pg.get_by_role("radiogroup", name="Leverage"))
    await box("cost", pg.get_by_text("of the position a day", exact=False))
    body = await pg.locator("main").inner_text()
    k = body.lower().find("leverage")
    print("ticket:", body[k:k + 640].replace("\n", " | "))
    await pg.wait_for_timeout(5500)
    mark("out")


async def close_it(pg, mark, box):
    # (not part of the film: close the position again)
    await pg.goto(BASE + "/portfolio?loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(7000)
    await pg.get_by_role("button", name="Close", exact=True).first.click()
    await pg.wait_for_timeout(800)
    await pg.get_by_role("button", name="Close the long").click()
    await pg.wait_for_timeout(9000)
    print("closed:", await pg.get_by_role("status").filter(has_text="closed").count())
    # (the close's own transaction: the newest History entry, once the page has read it back)
    await pg.goto(BASE + "/portfolio?loader=0", wait_until="networkidle")
    for _ in range(30):
        first = pg.locator("ol > li").first
        if await first.count() and "closed" in (await first.inner_text()).lower():
            print("close entry:", (await first.inner_text()).replace("\n", " | "))
            print("close tx:", await first.locator("a[href*='/tx/']").first.get_attribute("href"))
            break
        await pg.wait_for_timeout(2000)
        await pg.reload(wait_until="networkidle")


SHOTS = {"picksol": (pick_sol, True), "pickpro": (pick_pro, True), "signin": (signin, False), "wallet": (make_wallet, True), "ticket": (ticket, True), "history": (history, True), "renew": (renew, True), "pro": (pro, True), "close": (close_it, True)}


async def main():
    only = sys.argv[3].split(",") if len(sys.argv) > 3 else list(SHOTS)
    path = os.path.join(out, "marks.json")
    if os.path.exists(path):
        marks.update(json.load(open(path)))
    async with async_playwright() as p:
        for name in only:
            fn, persistent = SHOTS[name]
            await shot(p, name, fn, persistent)
    json.dump(marks, open(path, "w"), indent=1)


asyncio.run(main())
