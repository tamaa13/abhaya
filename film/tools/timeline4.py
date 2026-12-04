# Writes film/player/timeline.json for v4 (Tama, 4 Dec, on v3: "zoom in zoom out nya gk presisi, pastiin datanya
# bener"). Everything before and after the product is v3's. The product is ONE recording of ONE session on ONE
# account (film/capture/product4.py), cut only where nothing happens (the sign-in and the Faucet, the order
# confirming, page loads), and a camera whose every frame is solved from the DOM boxes logged during the recording:
#   - the target (a whole component) inside, centred, with the same padding on each side (9% of the frame where the
#     neighbours allow it, never under 5%);
#   - no text fragment or control on screen crossing the frame's edge: each is wholly in or wholly out;
#   - no ticket figure in frame that differs from what the order then did (the ticket quotes a second order after
#     the first: those rows stay out of the confirmation's frame);
#   - inside the recording, except below the page's foot for the confirmation (the page's own paper, sampled).
# The camera lands at the logged landing, holds unchanged until the logged end of the target (2 s or more), and moves
# (1.1 s, ease in and out, no overshoot) only between them; the product ends on the full frame, exactly.
#   python3 film/tools/timeline4.py
import json, math, os, random, re, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
FILM = os.path.dirname(HERE)
P = lambda *a: os.path.join(FILM, *a)
cuts = json.load(open(P("tools", "cuts.json")))
R = json.load(open(P("clips", "captures-v4", "product4-marks.json")))
wall_stills = json.load(open(P("player", "media", "wall3.json")))
r2 = lambda x: round(x, 2)
RW, RH = 2560, 1440  # the recording, in its own pixels
FULL = (0.0, 0.0, float(RW))  # a frame: left, top, width (height = width * 9 / 16)
ZMAX = 2.6

# ── v3's film up to the product (unchanged) ────────────────────────────────────────────────────────────────────────
VOICES = [
    ("clip-shin", "unchained1", ["this Black Friday crash", "in which we saw", "$19 billion", "in liquidation occur"], "Laura Shin · Unchained · 12 Oct 2025"),
    ("clip-qureshi", "unchained2", ["Over 1.6 million", "crypto traders", "were liquidated over that time"], "Haseeb Qureshi, Dragonfly · The Chopping Block · 14 Oct 2025"),
    ("clip-turner", "coinbureau", ["This was the largest", "liquidation event", "in crypto history"], "Coin Bureau · 12 Oct 2025"),
    ("clip-bambra", "coindesk-C19tevnK1Rk", ["It was a mechanical failure."], "Satraj Bambra, Round13 Capital · CoinDesk · 17 Oct 2025"),
    ("clip-bloomberg", "bloomberg21", ["Bitcoin is bouncing back,", "extending its recovery"], "Bloomberg Crypto · Bloomberg Television · 21 Oct 2025"),
]
norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower().replace("$", "").replace(" million", "million"))


def phrase_times(cid, words_file, phrases):
    c = cuts[cid]
    toks = json.load(open(P("clips", words_file + ".words.json")))["transcription"]
    chars, at = "", []
    for tk in toks:
        a = tk["offsets"]["from"] / 1000
        if c["from"] - 0.4 <= a <= c["to"] + 0.2:
            n = norm(tk["text"])
            chars += n
            at += [a] * len(n)
    out, pos = [], 0
    for i, ph in enumerate(phrases):
        k = chars.find(norm(ph), pos)
        t = c["dur"] * i / len(phrases) if k < 0 else max(0.0, at[k] - c["from"] - 0.06)
        if k >= 0:
            pos = k + len(norm(ph))
        out.append({"t": r2(0.0 if i == 0 else t), "text": ph})
    return out


scenes, sfx, clips = [], [], []
t = 0.0


def beat(text, dur, under=None, late=1, gap=0.0, sound=None, units=None):
    global t
    scenes.append({"id": "beat", "kind": "beat", "from": r2(t), "to": r2(t + dur), "text": text, "under": under, "late": late, **({"units": units} if units else {})})
    if sound:
        sfx.append({"t": r2(t + (0.42 if sound in ("hit", "thud") else 0.0)), "k": sound})
    t += dur + gap


beat("Right trade.", 2.45)
beat("Wrong wick.", 2.85, gap=0.25, sound="hit")
sfx.append({"t": r2(t - 0.06), "k": "whoosh"})
v0 = t
for cid, words_file, phrases, who in VOICES:
    d = cuts[cid]["dur"]
    clips.append({"id": cid, "at": r2(t), "dur": d, "phrases": phrase_times(cid, words_file, phrases), "who": who})
    t += d + 0.1
scenes.append({"id": "voices", "kind": "voices", "from": r2(v0), "to": r2(t - 0.1)})
t += 0.03
beat("And $19 billion was liquidated.", 2.6, late=1, gap=0.25, sound="thud")
W0, WD = t, 7.2
rnd = random.Random(19)
headlines = [
    {"h": "Crypto’s Black Friday: Inside The $19 Billion Market Meltdown", "o": "Forbes · 13 Oct 2025"},
    {"h": "Crypto liquidations near $10 billion in historic drawdown following Trump’s 100% tariffs on China", "o": "The Block · 10 Oct 2025"},
    {"h": "The biggest crypto wipeout was led not by bitcoin, but much smaller tokens", "o": "CNBC · 22 Oct 2025"},
    {"h": "Bitcoin, Ethereum, Dogecoin Down Bad Amid Record $19 Billion in Crypto Liquidations", "o": "Decrypt · Oct 2025"},
]
stills = [{"img": s["file"]} for s in wall_stills]
rnd.shuffle(stills)
items = stills[:]
for k, h in enumerate(headlines):
    items.insert(2 + k * 3, h)
N = len(items)
big = [(150, 120, 700), (1020, 90, 760), (90, 560, 640), (760, 380, 620), (1180, 610, 640), (420, 40, 560), (60, 300, 520)]
cells = [(c, r) for r in range(5) for c in range(6)]
rnd.shuffle(cells)
cards = []
for i, it in enumerate(items):
    at = W0 + 0.15 + (WD - 0.9) * math.sqrt(i / (N - 1))
    if i < len(big):
        x, y, w = big[i]
    else:
        c, r = cells[(i - len(big)) % len(cells)]
        w = rnd.randint(380, 440)
        x = c * 320 + rnd.randint(-40, 10) - 20
        y = r * 216 + rnd.randint(-30, 10) - 10
    cards.append({**it, "at": r2(at), "x": x, "y": y, "w": w, "rot": r2(rnd.uniform(-3.2, 3.2))})
    sfx.append({"t": r2(at), "k": "tick"})
t = W0 + WD
scenes.append({"id": "wall", "kind": "wall", "from": r2(W0), "to": r2(t), "cards": cards})
sfx.append({"t": r2(t), "k": "hit"})
scenes.append({"id": "black", "kind": "black", "from": r2(t), "to": r2(t + 1.2)})
t += 1.2
N0, ND = t, 7.8
scenes.append({"id": "night", "kind": "night", "from": r2(N0), "to": r2(N0 + ND), "keys": {"liq": r2(N0 + 2.7), "back": r2(N0 + 5.3)}})
sfx += [{"t": r2(N0 - 0.05), "k": "whoosh"}, {"t": r2(N0 + 2.7), "k": "hit"}, {"t": r2(N0 + 5.3), "k": "tick"}]
t = N0 + ND
sfx.append({"t": r2(t - 0.05), "k": "whoosh"})
beat("The price came back.", 2.9)
beat("The position didn’t.", 3.1, gap=0.4)
HOLD_END = t
beat("So we put protection", 2.5)
beat("in the same margin account.", 3.4, under="same", gap=0.3)
# (Tama: the riser runs through the two answer lines into a hit on the mark, where the launch track starts)
sfx += [{"t": r2(HOLD_END), "k": "riser", "d": r2(t - HOLD_END)}, {"t": r2(t), "k": "hit"}]
scenes.append({"id": "mark", "kind": "mark", "from": r2(t), "to": r2(t + 2.8)})
MARK_AT = t
t += 2.8

# ── the product: frames solved from the recording's boxes ──────────────────────────────────────────────────────────
M, TG = R["marks"], R["targets"]
final_figs = {f["key"]: f["text"] for f in (R.get("press_figs") or {}).get("figs", [])}
DIALOG = [820, 114, 920, 1213]  # the sign-in dialog (the page behind it is blurred: only the dialog's own atoms count)
HB = 130  # the sticky header's foot, in recording pixels (64 px + its 1 px rule, at device scale 2)


def clip(a):
    """a box as the recording shows it: the part inside the window (what runs past the window's own edge is the page's,
    not the camera's, cut)"""
    x0, y0 = max(0, a[0]), max(0, a[1])
    return [x0, y0, max(0, min(RW, a[0] + a[2]) - x0), max(0, min(RH, a[1] + a[3]) - y0), *a[4:]]


def inside(a, L, T, W, H):
    a = clip(a)
    return a[0] >= L - 0.5 and a[1] >= T - 0.5 and a[0] + a[2] <= L + W + 0.5 and a[1] + a[3] <= T + H + 0.5


def outside(a, L, T, W, H):
    a = clip(a)
    return a[2] <= 0 or a[3] <= 0 or a[0] + a[2] <= L + 0.5 or a[0] >= L + W - 0.5 or a[1] + a[3] <= T + 0.5 or a[1] >= T + H - 0.5


def solve(name, over_bottom=0):
    """the tightest 16:9 frame around the target with even padding that cuts nothing and shows nothing non-final"""
    phases = list(TG[name].values())
    tgt = phases[0]["rect"][:]
    for ph in phases[1:]:  # (the target as it is at its landing and at its end: the frame holds both)
        b = ph["rect"]
        x0, y0 = min(tgt[0], b[0]), min(tgt[1], b[1])
        tgt = [x0, y0, max(tgt[0] + tgt[2], b[0] + b[2]) - x0, max(tgt[1] + tgt[3], b[1] + b[3]) - y0]
    atoms, excl = [], []
    after_press = phases[0]["u"] > M["press"]
    for ph in phases:
        for a in ph["atoms"]:
            # (words, numbers and controls must never be cut; a chart's or an image's drawing may run off the edge, its
            #  own labels are words and numbers and count)
            if a[4] in ("svg", "canvas", "img"):
                continue
            if len(a) > 5 and a[5] == 0:  # (not on screen: covered by the sticky header, or clipped)
                continue
            if name == "dialog" and not inside(a, *DIALOG):
                continue
            if a[1] < HB - 0.5 < HB + 0.5 < a[1] + a[3]:  # (a line half under the sticky header: a cut row, keep it out)
                excl.append(a)
                continue
            atoms.append(a)
        # (after the press the ticket quotes a second order: those rows must not be in the frame. Before it, the rows
        #  follow the inputs as they are entered, on camera)
        if after_press:
            for f in ph.get("figs", []):
                if final_figs.get(f["key"]) not in (None, f["text"]):
                    excl.append(f["rect"])
    best = None
    for pad in (0.09, 0.08, 0.07, 0.06, 0.05):
        W = max(tgt[2] / (1 - 2 * pad), tgt[3] / (1 - 2 * pad) * 16 / 9, RW / ZMAX)
        while W <= RW + 0.1 and best is None:
            H = W * 9 / 16
            cl, ct = tgt[0] + tgt[2] / 2 - W / 2, tgt[1] + tgt[3] / 2 - H / 2
            sx, sy = max(0.0, (W * (1 - 2 * pad) - tgt[2]) / 2), max(0.0, (H * (1 - 2 * pad) - tgt[3]) / 2)
            cand = sorted({(dx, dy) for dx in range(-int(sx), int(sx) + 1, 4) for dy in range(-int(sy), int(sy) + 1, 4)} | {(0, 0)}, key=lambda d: abs(d[0]) + abs(d[1]))
            for dx, dy in cand:
                L, T = cl + dx, ct + dy
                if L < -0.5 or L + W > RW + 0.5 or T < -0.5 or T + H > RH + over_bottom + 0.5:
                    continue
                if any(not inside(a, L, T, W, H) and not outside(a, L, T, W, H) for a in atoms):
                    continue
                if any(not outside(e, L, T, W, H) for e in excl):
                    continue
                best = (round(max(0.0, L), 1), round(max(0.0, T), 1), round(W, 1))
                break
            W += 8
        if best:
            break
    f = best or FULL
    L, T, W = f
    H = W * 9 / 16
    padx = min(tgt[0] - L, L + W - tgt[0] - tgt[2]) / W
    pady = min(tgt[1] - T, T + H - tgt[1] - tgt[3]) / H
    return {"frame": f, "rect": tgt, "zoom": r2(RW / W), "pad": [round(padx * 100, 1), round(pady * 100, 1)], "full": best is None, "excluded": len(excl)}


# the page's paper below its foot (for the confirmation's frame), sampled from the recording at that moment
def paper_at(u):
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-ss", f"{u:.2f}", "-i", R["file"], "-frames:v", "1", "-vf", "crop=200:6:2300:1430,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
    return "#%02x%02x%02x" % tuple(raw[:3]) if len(raw) >= 3 else "#f6f5f1"


# the liquidation row and the protection cost row: their own DOM boxes, from the figures block's rows at its landing
# and end (from Protect on to the press nothing on the ticket changed: verified, so these rows hold still)
def row_target(key):
    out = {}
    for ph in ("land", "done"):
        src = TG["figures"][ph]
        row = next(f for f in src["figs"] if f["key"] == key)
        out[ph] = {**src, "rect": row["rect"], "text": row["text"]}
    return out


TG["liq"], TG["cost"] = row_target("Liquidation price"), row_target("Protection cost")
SOLVED = {n: solve(n, over_bottom=420 if n == "done" else 0) for n in TG if n not in ("figures", "book")}
F = {n: tuple(s["frame"]) for n, s in SOLVED.items()}
land = lambda n: TG[n]["land"]["u"]
ENDS = {"dialog": M["dialog:done"], "button": M["press"] + 0.8}  # (targets logged only on landing: where their hold ends)
done_ = lambda n: ENDS.get(n) or (TG[n].get("done") or TG[n]["land"])["u"]
MOVE = 1.1
k = lambda u, f: [r2(u), *f]


def chain(start_u, start_f, names, end_u, end_full=False):
    """keyframes: from `start_f` at `start_u`, through each target in turn (still until the move starts, arrived at
    the landing, unchanged to the target's end), optionally back to the full frame"""
    out, prev = [k(start_u, start_f)], start_f
    for n in names:
        out += [k(land(n) - MOVE, prev), k(land(n), F[n]), k(done_(n), F[n])]
        prev = F[n]
    if end_full:
        out.append(k(out[-1][0] + MOVE, FULL))
    out.append(k(end_u, FULL if end_full else prev))
    # (keyframes strictly in time, none before the piece starts)
    clean = []
    for kf in out:
        if clean and kf[0] <= clean[-1][0]:
            kf = [r2(clean[-1][0] + 0.01), *kf[1:]]
        clean.append(kf)
    return clean


FL = M["figures:land"]


def part(key, pred):
    """one text in a figure row, with its own DOM box (for a marker drawn under it)"""
    row = next(f for f in TG["figures"]["land"]["figs"] if f["key"] == key)
    return next(q for q in row["parts"] if pred(q["text"]))


liq_after = part("Liquidation price", lambda x: re.fullmatch(r"[\d.,]+", x) is not None)
liq_before = part("Liquidation price", lambda x: x.endswith("without protection"))
cost_day = part("Protection cost", lambda x: x.endswith("a day"))
PER_DAY = cost_day["text"].replace(" a day", "")
# the product, in order (Tama, on v4: what we sell, in one watch): pieces of the one recording, and between them the
# beats that say it
plan = [
    ("seg", {"name": "signin", "in": max(0.0, M["dialog:land"] - 3.2), "out": M["dialog:done"] + MOVE + 0.12, "targets": ["dialog"], "end_full": True}),
    ("seg", {"name": "ticket", "in": M["amount:land"] - 1.5, "out": FL + 2.9, "targets": ["amount", "leverage", "protect", "liq"],
             "marks": [(liq_before, FL + 0.45), (liq_after, FL + 1.15)]}),
    ("beat", ("Your liquidation price moves away.", 2.6, "moves away.", ["Your", "liquidation", "price", "moves away."])),
    ("seg", {"name": "cost", "in": FL + 0.15, "out": FL + 2.65, "fixed": "cost", "marks": [(cost_day, FL + 0.5)]}),
    ("beat", (f"For {PER_DAY} a day.", 2.2, None, None)),
    ("seg", {"name": "button", "in": M["button:land"] - 0.1, "out": M["press"] + 0.95, "fixed": "button"}),
    ("seg", {"name": "done", "in": M["done:land"] - 0.2, "out": M["done:done"], "fixed": "done", "paper": paper_at(M["done:land"]), "xf": True}),
    ("beat", ("One signature.", 1.8, None, None)),
    ("beat", ("Perp and protection, one margin account.", 2.6, None, None)),
    ("seg", {"name": "portfolio", "in": M["renew:land"] - 0.3, "out": M["renew:land"] + 3.6, "fixed": "renew"}),
    ("beat", ("Same night. Same long. With protection.", 2.6, None, None)),
]
XF = 0.3
P0 = t
segs, marks, prev_seg = [], [], False
for kind, item in plan:
    if kind == "beat":
        text, dur, under, units = item
        scenes.append({"id": "beat", "kind": "beat", "from": r2(t), "to": r2(t + dur), "text": text, "under": under, "late": 1, "inside": "product", **({"units": units} if units else {})})
        t += dur
        prev_seg = False
        continue
    sg = item
    xf = bool(sg.get("xf") and prev_seg)
    if xf:
        t -= XF  # (a crossfade from the piece before it)
    i_in, i_out = r2(sg["in"]), r2(sg["out"])
    cam = [k(i_in, F[sg["fixed"]]), k(i_out, F[sg["fixed"]])] if "fixed" in sg else chain(i_in, FULL, sg["targets"], i_out, end_full=sg.get("end_full", False))
    seg = {"src": "cap4", "name": sg["name"], "in": i_in, "out": i_out, "cam": cam, "a": r2(t), "b": r2(t + i_out - i_in), "player": "AB"[len(segs) % 2],
           "fade": XF if xf else 0.0, "paper": sg.get("paper", "#f6f5f1")}
    for q, at in sg.get("marks", []):
        marks.append({"seg": len(segs), "rect": q["rect"], "text": q["text"], "at": r2(seg["a"] + at - i_in)})
    segs.append(seg)
    t = seg["b"]
    prev_seg = True
at_u = lambda sg, u: r2(sg["a"] + u - sg["in"])
by = {s_["name"]: s_ for s_ in segs}
where = {"dialog": "signin", "amount": "ticket", "leverage": "ticket", "protect": "ticket", "liq": "ticket", "cost": "cost", "button": "button", "done": "done", "renew": "portfolio", "history": "portfolio"}
fixed = ("cost", "button", "done", "renew", "history")
landings = []
for n, sname in where.items():
    sg = by[sname]
    u_land = sg["in"] if n in fixed else land(n)
    t_land = max(at_u(sg, u_land), r2(sg["a"] + sg["fade"] + (0.02 if sg["fade"] else 0)))
    u_end = sg["out"] if n in fixed else min(done_(n), sg["out"])
    landings.append({"target": n, "seg": segs.index(sg), "t": t_land, "until": r2(at_u(sg, u_end) - 0.02), **SOLVED[n]})
sfx += [{"t": r2(P0 - 0.05), "k": "whoosh"}, {"t": at_u(by["signin"], M["dialog:land"] - 0.75), "k": "click"}]
tk = by["ticket"]
sfx += [{"t": at_u(tk, M["amount:land"] + 0.6), "k": "click"}, {"t": at_u(tk, M["amount:land"] + 0.62), "k": "tick"}, {"t": at_u(tk, M["amount:land"] + 0.86), "k": "tick"},
        {"t": at_u(tk, M["leverage:click"]), "k": "click"}, {"t": at_u(tk, M["protect:click"]), "k": "click"}, {"t": at_u(by["button"], M["press"]), "k": "click"},
        {"t": by["done"]["a"], "k": "tick"}] + [{"t": m["at"], "k": "tick"} for m in marks]
scenes.append({"id": "product", "kind": "product", "from": r2(P0), "to": r2(t), "segs": segs, "landings": landings, "marks": marks, "rec": [RW, RH]})

# the proof, "Built on Solana.", the end card (v3's, a little shorter)
sfx.append({"t": r2(t - 0.05), "k": "whoosh"})
scenes.append({"id": "proof", "kind": "proof", "from": r2(t), "to": r2(t + 6.8), "keys": {"result": r2(t + 5.0)}})
sfx.append({"t": r2(t + 5.0), "k": "tick"})
LIFT = t
t += 6.8
scenes.append({"id": "built", "kind": "built", "from": r2(t), "to": r2(t + 3.6)})
RESOLVE = t
t += 3.6
scenes.append({"id": "end", "kind": "end", "from": r2(t), "to": r2(t + 5.4), "keys": {"tag": r2(t + 1.4)}})
sfx.append({"t": r2(t), "k": "thud"})
t += 5.4
wall = next(s for s in scenes if s["id"] == "wall")
night = next(s for s in scenes if s["id"] == "night")
cues = {"open": 0, "pulse": wall["from"], "build": night["from"], "hold": night["to"], "warm": r2(HOLD_END), "mark": r2(MARK_AT), "lift": r2(LIFT), "result": r2(LIFT + 5.0), "resolve": r2(RESOLVE), "endcard": r2(RESOLVE + 3.6), "end": r2(t)}
TL = {"note": "v4 (Tama 4 Dec: precise camera, verified figures). Written by film/tools/timeline4.py: edit that, not this.",
      "duration": r2(t), "cues": cues, "scenes": scenes, "clips": clips, "sfx": sorted(sfx, key=lambda e: e["t"])}
json.dump(TL, open(P("player", "timeline.json"), "w"), ensure_ascii=False, indent=1)
print(f"duration {t:.2f} s; product {P0:.2f}–{LIFT:.2f} ({LIFT - P0:.1f} s); per day on screen: {PER_DAY}")
for l in landings:
    print(f"  {l['target']:9s} t={l['t']:6.2f}–{l['until']:6.2f}  zoom {l['zoom']:4.2f}  padding x {l['pad'][0]:4.1f}% y {l['pad'][1]:4.1f}%{'  FULL' if l['full'] else ''}{'  excludes ' + str(l['excluded']) + ' non-final rows' if l['excluded'] else ''}")
