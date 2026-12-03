# The film's product captures, recorded on production devnet (https://abhayafi.vercel.app) by headless Chromium with
# the sound off (Tama: nothing audible on this machine), in a throwaway browser profile holding a devnet test wallet
# made for the film (never Tama's browser or wallet). One recording per shot; each shot logs when its action starts,
# so film/capture/cut.sh trims exactly that moment.
#   python3 film/capture/capture.py <profile-dir> <out-dir>
import asyncio, json, os, sys, time
from playwright.async_api import async_playwright

BASE = "https://abhayafi.vercel.app"
profile, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
marks = {}
ARGS = ["--mute-audio"]
VIEW = {"width": 1280, "height": 720}


async def shot(p, name, fn, persistent=True):
    """record one shot: fn(page, mark) does the actions and calls mark() when the part to keep begins"""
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
    try:
        await fn(pg, mark)
    except Exception as e:  # noqa: BLE001
        print(name, "FAILED:", str(e)[:200])
    path = await pg.video.path() if pg.video else None
    await ctx.close()
    marks[name] = {"file": path, **state}
    print(name, json.dumps(marks[name]))


async def signin_panel(pg, mark):
    await pg.goto(BASE + "/trade/sol?loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(2500)
    mark()
    await pg.wait_for_timeout(900)
    await pg.locator("[data-app] header").get_by_role("button", name="Sign in").first.click()
    await pg.wait_for_timeout(4200)
    mark("out")


async def make_wallet(pg, mark):
    # (not part of the film: a test wallet for this profile, and test USDC from the faucet; the relay pays every fee)
    await pg.goto(BASE + "/trade/sol?testwallet=1&loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(2000)
    if await pg.locator("[data-app] header").get_by_role("button", name="Sign in").count():
        await pg.locator("[data-app] header").get_by_role("button", name="Sign in").first.click()
        await pg.wait_for_timeout(800)
        await pg.get_by_role("button", name="Use a test wallet kept in this browser").click()
        await pg.wait_for_timeout(6000)
    print("header:", (await pg.locator("[data-app] header").inner_text()).replace("\n", " | ")[:160])


async def ticket(pg, mark):
    await pg.goto(BASE + "/trade/sol?loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(5000)
    amt = pg.locator("input[inputmode=decimal]").first
    await amt.fill("")
    mark()
    await amt.type("50", delay=180)
    await pg.wait_for_timeout(700)
    await pg.get_by_role("radio", name="10x", exact=True).click()
    await pg.wait_for_timeout(1300)
    # (above 10x a position needs protection: the ticket picks a fairly priced strike, the dip it covers)
    await pg.get_by_role("radio", name="20x", exact=True).click()
    await pg.wait_for_timeout(2800)
    mark("open")
    await pg.get_by_role("button", name="Open long with protection").click()
    for _ in range(40):
        await pg.wait_for_timeout(500)
        if await pg.get_by_text("Position and protection opened").count():
            break
    await pg.wait_for_timeout(2200)
    mark("out")


async def explorer(pg, mark):
    # the transaction the ticket just sent, from the account's History (Portfolio)
    await pg.goto(BASE + "/portfolio?loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(9000)
    href = await pg.locator("ol > li", has_text="With protection").first.locator("a[href*='explorer.solana.com/tx/']").get_attribute("href")
    print("tx:", href)
    marks["tx"] = href
    await pg.goto(href, wait_until="domcontentloaded")
    await pg.wait_for_timeout(9000)
    ins = pg.get_by_text("Instruction", exact=False).first
    mark()
    await pg.mouse.wheel(0, 520)
    await pg.wait_for_timeout(2600)
    await pg.mouse.wheel(0, 420)
    await pg.wait_for_timeout(2600)
    mark("out")


async def header(pg, mark):
    await pg.goto(BASE + "/trade/sol?loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(5000)
    mark()
    await pg.wait_for_timeout(1200)
    await pg.locator("[data-app] header").get_by_role("button", name="Faucet").first.click()
    await pg.wait_for_timeout(5200)
    mark("out")


async def pro(pg, mark):
    await pg.goto(BASE + "/trade/sol?loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(5000)
    mark()
    await pg.wait_for_timeout(1000)
    await pg.get_by_role("radio", name="Pro", exact=True).first.click()
    await pg.wait_for_timeout(4500)
    mark("out")
    await pg.get_by_role("radio", name="Simple", exact=True).first.click()
    await pg.wait_for_timeout(800)


async def renew(pg, mark):
    await pg.goto(BASE + "/portfolio?loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(7000)
    row = pg.get_by_text("Renews by itself, up to", exact=False).first
    await row.scroll_into_view_if_needed()
    await pg.mouse.wheel(0, -160)
    await pg.wait_for_timeout(800)
    mark()
    await pg.wait_for_timeout(4500)
    mark("out")


async def close_it(pg, mark):
    # (not part of the film: close the position again)
    await pg.goto(BASE + "/portfolio?loader=0", wait_until="networkidle")
    await pg.wait_for_timeout(7000)
    await pg.get_by_role("button", name="Close", exact=True).first.click()
    await pg.wait_for_timeout(800)
    await pg.get_by_role("button", name="Close the long").click()
    await pg.wait_for_timeout(9000)
    print("closed:", await pg.get_by_role("status").filter(has_text="closed").count())


SHOTS = {"signin": (signin_panel, False), "wallet": (make_wallet, True), "header": (header, True), "ticket": (ticket, True), "explorer": (explorer, True), "pro": (pro, True), "renew": (renew, True), "close": (close_it, True)}


async def main():
    # (a third argument names the shots to take again, comma-separated; the others keep their marks)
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
