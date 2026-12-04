# Writes film/player/timeline.json for v3 (Tama, 4 Dec: "make it EXACTLY like" Agate's pitch film; only the sound
# differs; our palette and type). Agate's order, with ours in it: text beats on plain ground; five voices full-bleed
# in black and white with short centred captions on the speech; one text beat; the wall on black, then black; the
# night on the app's chart; four text beats; the mark alone; the live app as a card that grows to fill the frame and
# a camera that moves into it; the proof; "Built on Solana."; the end card.
# Inputs: the clips' cuts (tools/cuts.json) and their words (clips/*.words.json, whisper word timings); the wall's
# stills (player/media/wall3.json); the product recordings' marks and boxes (clips/captures-v3/product-marks.json).
#   python3 film/tools/timeline3.py
import json, math, os, random, re

HERE = os.path.dirname(os.path.abspath(__file__))
FILM = os.path.dirname(HERE)
P = lambda *a: os.path.join(FILM, *a)
cuts = json.load(open(P("tools", "cuts.json")))
pm = json.load(open(P("clips", "captures-v3", "product-marks.json")))
wall_stills = json.load(open(P("player", "media", "wall3.json")))
r2 = lambda x: round(x, 2)

# ── the voices: who, what (exact words, as v2), and the phrases the captions show, timed on the speech ───────────────
VOICES = [
    ("clip-shin", "unchained1", ["this Black Friday crash", "in which we saw", "$19 billion", "in liquidation occur"], "Laura Shin · Unchained · 12 Oct 2025"),
    ("clip-qureshi", "unchained2", ["Over 1.6 million", "crypto traders", "were liquidated over that time"], "Haseeb Qureshi, Dragonfly · The Chopping Block · 14 Oct 2025"),
    ("clip-turner", "coinbureau", ["This was the largest", "liquidation event", "in crypto history"], "Coin Bureau · 12 Oct 2025"),
    ("clip-bambra", "coindesk-C19tevnK1Rk", ["It was a mechanical failure."], "Satraj Bambra, Round13 Capital · CoinDesk · 17 Oct 2025"),
    ("clip-bloomberg", "bloomberg21", ["Bitcoin is bouncing back,", "extending its recovery"], "Bloomberg Crypto · Bloomberg Television · 21 Oct 2025"),
]
norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower().replace("$", "").replace(" million", "million"))


def phrase_times(cid, words_file, phrases):
    """each phrase's start, in seconds into the clip: where its first letters begin in the speech's word timings"""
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
        if k < 0:  # (not found as spoken: spread the rest evenly)
            t = c["dur"] * i / len(phrases)
            print(f"  {cid}: '{ph}' not matched in '{chars}', placed at {t:.2f}")
        else:
            t = max(0.0, at[k] - c["from"] - 0.06)
            pos = k + len(norm(ph))
        out.append({"t": r2(0.0 if i == 0 else t), "text": ph})
    return out


# ── the cut, scene by scene (seconds) ─────────────────────────────────────────────────────────────────────────────
scenes, sfx, clips = [], [], []
t = 0.0


def beat(text, dur, under=None, late=1, gap=0.0, sound=None):
    """one line, centred, on paper: its words rise into place, the last `late` of them a beat later"""
    global t
    scenes.append({"id": "beat", "kind": "beat", "from": r2(t), "to": r2(t + dur), "text": text, "under": under, "late": late})
    if sound:
        sfx.append({"t": r2(t + (0.42 if sound in ("hit", "thud") else 0.0)), "k": sound})
    t += dur + gap


beat("Right trade.", 2.45)
beat("Wrong wick.", 2.85, gap=0.25, sound="hit")

# the voices, back to back
sfx.append({"t": r2(t - 0.06), "k": "whoosh"})
v0 = t
for cid, words_file, phrases, who in VOICES:
    d = cuts[cid]["dur"]
    clips.append({"id": cid, "at": r2(t), "dur": d, "phrases": phrase_times(cid, words_file, phrases), "who": who})
    t += d + 0.1
scenes.append({"id": "voices", "kind": "voices", "from": r2(v0), "to": r2(t - 0.1)})
t += 0.03
beat("And $19 billion was liquidated.", 2.6, late=1, gap=0.25, sound="thud")

# the wall: cards drop onto black, faster and faster, into a dense collage; then black
W0, WD = t, 7.6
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
for k, h in enumerate(headlines):  # (the headlines among the first dozen, where they can be read)
    items.insert(2 + k * 3, h)
N = len(items)
# the first few big and scattered (Agate's opening cards), then a 6 x 5 field filled in a scattered order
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

# the night, on the app's chart: liquidated at 20:59, back above by 21:30
N0, ND = t, 8.2
scenes.append({"id": "night", "kind": "night", "from": r2(N0), "to": r2(N0 + ND), "keys": {"liq": r2(N0 + 2.8), "back": r2(N0 + 5.6)}})
sfx += [{"t": r2(N0 - 0.05), "k": "whoosh"}, {"t": r2(N0 + 2.8), "k": "thud"}, {"t": r2(N0 + 5.6), "k": "tick"}]
t = N0 + ND
sfx.append({"t": r2(t - 0.05), "k": "whoosh"})
beat("The price came back.", 2.9)
beat("The position didn’t.", 3.1, gap=0.4)
HOLD_END = t
beat("So we put protection", 2.5)
beat("in the same margin account.", 3.4, under="same", gap=0.3)
sfx += [{"t": r2(t - 1.6), "k": "riser", "d": 1.6}, {"t": r2(t), "k": "hit"}]
scenes.append({"id": "mark", "kind": "mark", "from": r2(t), "to": r2(t + 3.3)})
t += 3.3

# ── the product: the live app as a card that grows to fill the frame, then a camera into it ─────────────────────────
S, A = pm["signin"], pm["app"]
M, B = A["marks"], {k: v[1:] for k, v in A["boxes"].items()}
SM, SB = S["marks"], {k: v[1:] for k, v in S["boxes"].items()}
FULL = (640, 360, 1.0)


def union(*bs):
    x0 = min(b[0] for b in bs); y0 = min(b[1] for b in bs)
    x1 = max(b[0] + b[2] for b in bs); y1 = max(b[1] + b[3] for b in bs)
    return [x0, y0, x1 - x0, y1 - y0]


def frame(b, pad=1.25, zmax=2.4):
    """the camera onto a box (CSS pixels of the 1280 x 720 page): its centre, as close as fits with some room"""
    z = max(1.0, min(zmax, 1280 / (b[2] * pad), 720 / (b[3] * pad)))
    return (r2(b[0] + b[2] / 2), r2(b[1] + b[3] / 2), r2(z))


dlg = SB["dialog"]
Fd = frame([dlg[0], dlg[1], dlg[2], SB["nothing"][1] + SB["nothing"][3] + 70 - dlg[1]], 1.15, 2.3)
Fa = frame(union(B["amount"], B["lev"]), 1.3, 2.3)
Fp = frame(union(B["protect"], B["liq"]), 1.22, 2.3)
Fl = frame(union(B["liq"], B["cost"], B["button"]), 1.18, 2.3)
Fb = frame(union(B["cost"], B["button"]), 1.2, 2.5)
# the confirmation sits at the foot of the page, under the button; above the button the ticket now quotes a second
# order: the camera frames the button and the confirmation only (the page's last 200-odd pixels)
cy0 = B["confirm"][1] - 26
zc = r2(min(3.6, 720 / (720 - cy0)))
Fdone = (r2(B["confirm"][0] + 160), r2(720 - 720 / zc / 2), zc)
bk = B["book"]
Fbook = frame([bk[0], bk[1], bk[2], min(bk[3], 330)], 1.25, 2.2)
rw, cp = B["renew"], B["cap"]
Fr = frame([cp[0] - 120, rw[1], rw[0] + rw[2] - (cp[0] - 120), rw[3]], 1.2, 2.4)
h = B["history"]
zh = 1.75
Fhl = (r2(h[0] + 1280 / zh / 2), r2(h[1] + h[3] / 2), zh)
Fhr = (r2(h[0] + h[2] - 1280 / zh / 2), r2(h[1] + h[3] / 2), zh)

k = lambda u, f: [r2(u), *f]
segs = [
    {"src": "cap3-signin", "in": SM["open"] - 2.0, "out": SM["dialog"] + 2.9, "cam": [
        k(SM["open"] - 2.0, FULL), k(SM["dialog"] - 0.05, FULL), k(SM["dialog"] + 0.75, Fd), k(SM["dialog"] + 2.0, Fd), k(SM["dialog"] + 2.75, FULL)]},
    {"src": "cap3-app", "in": M["amount"] - 1.8, "out": M["protect-click"] + 3.6, "cam": [
        k(M["amount"] - 1.8, FULL), k(M["amount"] - 0.8, FULL), k(M["amount"] + 0.05, Fa), k(M["lev-click"] + 0.4, Fa),
        k(M["protect-click"] - 0.55, Fp), k(M["protect-click"] + 1.5, Fp), k(M["protect-click"] + 2.3, Fl)]},
    {"src": "cap3-app", "in": M["press"] - 2.2, "out": M["press"] + 0.8, "cam": [k(M["press"] - 2.2, Fl), k(M["press"] - 1.0, Fb)]},
    {"src": "cap3-app", "in": M["confirm"] - 0.3, "out": M["confirm"] + 2.9, "cam": [
        k(M["confirm"] - 0.3, Fdone), k(M["confirm"] + 1.9, Fdone), k(M["confirm"] + 2.7, FULL)]},
    {"src": "cap3-app", "in": M["pro"] - 0.3, "out": M["book"] + 2.95, "cam": [
        k(M["pro"] - 0.3, FULL), k(M["book"] - 0.1, FULL), k(M["book"] + 0.7, Fbook), k(M["book"] + 2.2, Fbook), k(M["book"] + 2.9, FULL)]},
    {"src": "cap3-app", "in": M["scroll"] - 0.3, "out": M["renew-in"] + 2.0, "cam": [
        k(M["scroll"] - 0.3, FULL), k(M["renew-in"] - 0.9, FULL), k(M["renew-in"] - 0.1, Fr)]},
    {"src": "cap3-app", "in": M["history"] - 0.2, "out": M["history"] + 4.2, "cam": [
        k(M["history"] - 0.2, Fhl), k(M["history"] + 1.0, Fhl), k(M["history"] + 2.2, Fhr), k(M["history"] + 3.3, Fhr), k(M["history"] + 4.1, FULL)]},
]
XF = 0.3  # the crossfade between two pieces
P0 = t
for i, sg in enumerate(segs):
    sg["in"], sg["out"] = r2(sg["in"]), r2(sg["out"])
    sg["a"] = r2(t)
    sg["b"] = r2(t + sg["out"] - sg["in"])
    t = sg["b"] - (XF if i + 1 < len(segs) else 0)
    sg["player"] = "B" if (i % 2 and sg["src"] == "cap3-app") else "A"
at_u = lambda sg, u: r2(sg["a"] + u - sg["in"])
sfx += [{"t": r2(P0 - 0.05), "k": "whoosh"}, {"t": at_u(segs[0], SM["open"]), "k": "click"}]
s2a, s2b, s2c, s2d = segs[1], segs[2], segs[3], segs[4]
sfx += [{"t": at_u(s2a, M["amount"] + 0.05), "k": "click"}, {"t": at_u(s2a, M["amount"] + 0.47), "k": "tick"}, {"t": at_u(s2a, M["amount"] + 0.71), "k": "tick"},
        {"t": at_u(s2a, M["lev-click"]), "k": "click"}, {"t": at_u(s2a, M["protect-click"]), "k": "click"},
        {"t": at_u(s2b, M["press"]), "k": "click"}, {"t": at_u(s2c, M["confirm"] - 0.3), "k": "tick"}, {"t": at_u(s2d, M["pro"]), "k": "click"}]
scenes.append({"id": "product", "kind": "product", "from": r2(P0), "to": r2(t), "segs": segs})

# the proof, "Built on Solana.", the end card
sfx.append({"t": r2(t - 0.05), "k": "whoosh"})
scenes.append({"id": "proof", "kind": "proof", "from": r2(t), "to": r2(t + 8.0), "keys": {"result": r2(t + 6.0)}})
sfx.append({"t": r2(t + 6.0), "k": "tick"})
LIFT = t
t += 8.0
scenes.append({"id": "built", "kind": "built", "from": r2(t), "to": r2(t + 3.8)})
RESOLVE = t
t += 3.8
scenes.append({"id": "end", "kind": "end", "from": r2(t), "to": r2(t + 5.8), "keys": {"tag": r2(t + 1.5)}})
sfx.append({"t": r2(t), "k": "thud"})
t += 5.8

wall = next(s for s in scenes if s["id"] == "wall")
night = next(s for s in scenes if s["id"] == "night")
cues = {"open": 0, "pulse": wall["from"], "build": night["from"], "hold": night["to"], "warm": r2(HOLD_END), "lift": r2(LIFT), "resolve": r2(RESOLVE), "end": r2(t)}
TL = {"note": "v3 (Tama 4 Dec: like Agate's pitch film). Written by film/tools/timeline3.py: edit that, not this.",
      "duration": r2(t), "cues": cues, "scenes": scenes, "clips": clips, "sfx": sorted(sfx, key=lambda e: e["t"])}
json.dump(TL, open(P("player", "timeline.json"), "w"), ensure_ascii=False, indent=1)
print(f"duration {t:.2f} s; product {segs[0]['a']}–{segs[-1]['b']} ({segs[-1]['b'] - segs[0]['a']:.1f} s); {len(cards)} wall cards; {len(sfx)} sounds")
for c in clips:
    print(" ", c["id"], c["at"], [(p["t"], p["text"]) for p in c["phrases"]])
print("  camera:", {n: f for n, f in (("dialog", Fd), ("amount", Fa), ("protect", Fp), ("figures", Fl), ("button", Fb), ("done", Fdone), ("book", Fbook), ("renew", Fr), ("history", Fhl))})
