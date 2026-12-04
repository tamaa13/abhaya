# Writes the v4.1 section of film/CLAIMS.md: every figure and line the film shows, with what it was verified against.
# The product's rows come from the take's verify5.json (film/tools/verify5.ts: the order's transaction, the accounts
# read back from devnet, the margin engine on them, the screen's own arithmetic, the order panel read every 100 ms);
# the times from the film's timeline.
#   python3 film/tools/claims5.py <verify5.json>
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
FILM = os.path.dirname(HERE)
V = json.load(open(sys.argv[1]))
TL = json.load(open(os.path.join(FILM, "player", "timeline.json")))
fmt = lambda x: f"{int(x // 60)}:{int(x % 60):02d}"
prod = next(s for s in TL["scenes"] if s["id"] == "product")
L = {l["target"].rstrip("0123456789") if l["target"][-1].isdigit() else l["target"]: l["t"] for l in prod["landings"]}
segs = {s_["name"]: s_ for s_ in prod["segs"]}
beats = {s["text"]: s["from"] for s in TL["scenes"] if s["kind"] == "beat"}
F = V["figures"]
sig = V["sig"]
esc = lambda s: str(s).replace("|", "·")
rows = []


def row(t, screen, against, status="Verified"):
    rows.append(f"| {fmt(t)} | {esc(screen)} | {esc(against)} | {status} |")


night = next(s for s in TL["scenes"] if s["id"] == "night")
proof = next(s for s in TL["scenes"] if s["id"] == "proof")
built = next(s for s in TL["scenes"] if s["id"] == "built")
end = next(s for s in TL["scenes"] if s["id"] == "end")
row(0, '"Right trade."', "The hook (Tama).", "Hook")
row(beats["Wrong wick."], '"Wrong wick."', "10 Oct 2025, 20:59 UTC: SOL's minute opened at $199.34 and fell to $193.06, under the 10x long's $193.54 liquidation price (docs page \"10 October 2025, priced\", line 134; web/src/lib/evidence/oct10.ts).")
row(TL["clips"][0]["at"], "The five voices' phrases", "Their own words, exact (whisper word timings); sources and seconds in film/CREDITS.md.", "Exact words")
row(beats["And $19 billion was liquidated."], '"And $19 billion was liquidated."', "Said in the first voice: Laura Shin, Unchained, 12 Oct 2025, \"…$19 billion in liquidation…\" (CREDITS #1); Forbes's and Decrypt's headlines on the wall.")
row(night["from"], '"LIQ. 10X LONG 193.54" · "LIQUIDATED · $193.54 · 20:59 UTC" · "BACK ABOVE BY 21:30"', "The evidence (oct10.ts on ab-bots' Coinbase one-minute candles): $500 at 10x, 2.433 SOL at an average of $205.543 at 20:00 UTC; liquidated at 20:59; back above $193.54 at 21:30 (page lines 33-44).")
row(beats["The price came back."], '"The price came back." / "The position didn\'t."', "Page line 44.")
row(beats["So we put protection"], '"So we put protection" / "in the same margin account."', f"The order below: its ProtectedOpened event puts the SOL perp and the protection in one margin account, {V['user'][:4]}…, in the one instruction place_protected; the account read back holds both.")
c = {x["what"]: x for x in V["checks"]}
P = lambda what: c[what]


def chk(t, what, label=None):
    x = P(what)
    row(t, label or f"{what}: {x['screen']}", x["against"], "Verified" if x["ok"] else "FAILED")


chk(L["dialog"], "Network fees paid for the user", '"Nothing to install: we set up a Solana wallet for you and pay the network fees."')
row(segs["ticket"]["a"], '"$1,000.00 in wallet" (header) → later "$' + f"{1000 - F['deposit']:,.2f}" + ' in wallet"', P("Wallet before / after")["against"])
chk(L["ticket"], "Position size", f'"a position of {F["size"]:g} SOL (about $500)"')
chk(L["ticket"], "About $500")
chk(L["moment"], "Liquidation price, without protection (ticket's quote)", f'Protect off: "Liquidation price {F["liqBare"]:.2f}" (a marker under it), then the switch')
chk(L["moment"], "Liquidation price, with protection (ticket's quote)", f'Protect on: "Liquidation price {F["liqWith"]:.2f}" (a marker under it), "{F["liqBare"]:.2f} without protection"')
chk(L["moment"], "Strike", f'"Pays out if SOL is below {F["strike"]:.2f} on … Costs ${F["cost"]:.2f}."')
chk(L["moment"], "Expiry (WIB)")
chk(L["moment"], "Protection cost")
chk(L["moment"], "You pay now")
chk(L["moment"], "Its parts add up")
row(beats["Your liquidation price moves away."], '"Your liquidation price moves away."', f"The ticket: {F['liqBare']:.2f} without protection → {F['liqWith']:.2f} with it (engine on the account read back: {F['liqWith']:.2f} · {F['liqBare']:.2f}).")
chk(L["cost"], "Cost a day", None)
chk(L["cost"], "Share of the position a day")
chk(L["cost"], "Time to expiry")
per_day = next(k for k in beats if k.startswith("For $"))
row(beats[per_day], f'"{per_day}"', P("Cost a day")["against"] + " (the figure on screen at the press: unchanged from the switch on, see below).")
chk(L["button"], "Order panel, read every 100 ms from 10x to the press")
chk(L["button"], "Ticket rows from Protect on to the press: unchanged")
chk(L["button"], "At the press: you pay now")
chk(L["button"], "At the press: protection cost")
chk(L["button"], "At the press: position size")
chk(L["button"], "At the press: liquidation")
chk(L["done"], "The order went through, in one transaction", '"DONE · Position and protection opened."')
row(beats["One signature."], '"One signature." / "Perp and protection, one margin account."', f"One transaction, {sig}: deposit, place_protected, set_auto_roll; events Deposited, Fill (perp), Fill (protection), ProtectedOpened; fee payer the relay; the account read back holds the perp and the {P('Contracts held')['screen']} contracts.")
chk(L["position"], "Positions row: liquidation", f'Portfolio, zoomed: "LIQUIDATION {F["liqWith"]:.2f} · {F["liqBare"]:.2f} without protection"')
chk(L["protblock"], "Renew row", f'Portfolio, zoomed: "ACTIVE · … left · Renews by itself, up to ${F["cap"]:.2f} a renewal"')
t_full = segs["portfolio"]["b"] - 0.7
chk(t_full, "Portfolio unchanged through its piece")
for w in ("Equity (Portfolio)", "Margin used (Portfolio)", "Free (Portfolio)", "Nearest liquidation (Portfolio)", "Portfolio's own sum: margin used + free = equity", "Positions row: size, entry", "Positions row: price", "Positions row: result",
          "History: size", "History: price", "History: fee", "History: contracts and payout", "History: strike and expiry", "History: protection cost", "History and renew row: renewal ceiling", "History: paid in"):
    chk(t_full, w)
row(beats["Same night. Same long. With protection."], '"Same night. Same long. With protection."', "The evidence (oct10.ts): the same 10x long at 20:00 UTC, with the 12-hour protection the ticket picked that evening.")
row(proof["from"], '"LIQ. WITH 12-HOUR PROTECTION 162.39" · "12-HOUR PROTECTION · $1.60" · "Still open at 23:40" · "+$10.95"', "Page lines 39, 41, 42, 134 (at 23:40 SOL $194.13: perp $27.77 down, contracts $40.32, less $1.60); the nearest expiry that evening, 12 hours (PM, 4 Dec).")
row(built["from"], '"Built on Solana." · "Order books on-chain · Pyth prices · one transaction"', f"The program on devnet: the order filled against the books kept in its market accounts (the transaction's Fill events, decoded by verify5); it reads Pyth price accounts (web/src/lib/server/oracle.ts); one transaction: {sig[:8]}….")
row(end["from"], '"Perps that don\'t get liquidated by a sudden wick." · abhayafi.vercel.app', "The site's title (web/src/lib/siteMeta.ts); on the evidence, the protected long was never liquidated that night.", "Tagline")
fails = [x["what"] for x in V["checks"] if not x["ok"]]
head = f"""## v4.1 ({fmt(TL['duration'])}): the zooms on the story points, every frame native (Tama, 4 Dec)

The product is one session on one new devnet account (test wallet {V['owner'][:4]}…{V['owner'][-4:]}), recorded 4 Dec 2026;
the order is {sig}. Every figure on screen was checked by `film/tools/verify5.ts`
({len(V['checks'])} checks, {len(V['checks']) - len(fails)} passed{', FAILED: ' + ', '.join(fails) if fails else ''}) against the transaction, the accounts read
back from public devnet, the margin engine run on them (at the oracle price and protection books snapshotted at that
moment), and the screen's own sums; the order panel was read every 100 ms from 10x to the press. Results: the take's
`verify5.json` (film/clips, not in git).

| Time | On screen | Verified against | Status |
|---|---|---|---|
"""
p = os.path.join(FILM, "CLAIMS.md")
s = open(p).read()
marker = "## v4 (1:59)"
if "## v4.1 (" in s:
    s = s[: s.index("## v4.1 (")] + s[s.index(marker):]
s = s.replace(marker, head + "\n".join(rows) + "\n\n" + marker, 1)
open(p, "w").write(s)
print(len(rows), "rows;", len(fails), "failed")
