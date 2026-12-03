/*
 * Abhaya: the film (v2). One clock: the soundtrack's own time while it plays, the scrubber's while paused; every scene
 * is a pure function of that time. The look is the app's own (abhayafi.vercel.app): paper and ink, thin candles (up
 * hollow, down filled, red and green only for direction), the dashed liquidation line, mono labels, hairline cards.
 * The order is Canary Court's: the line, the voices, the wall, the problem, "so we put...", the mechanism, "here it
 * is, live", the captures, the proof, three numbers, "Built on...", the end card.
 * Scenes, lines, clips, shots and their zooms: timeline.json (shared with film/audio/score.py). Figures: data.json.
 * Review: space play/pause, arrows step 1 s (shift 5 s), C the cue list; ?t=SECONDS opens paused there.
 */
(async () => {
  const TL = await (await fetch("timeline.json")).json();
  const D = await (await fetch("data.json")).json();
  const DUR = TL.duration;
  const qs = new URLSearchParams(location.search);
  const stage = document.getElementById("stage");
  const audio = document.getElementById("track");
  const player = document.getElementById("player");
  const NS = "http://www.w3.org/2000/svg";
  const INK = "#17171a", UP = "#066e42", DOWN = "#b52b20", PAPER = "#f6f5f1";
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, u) => a + (b - a) * u;
  const ease = (u) => ((u = clamp(u)) < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
  const ramp = (t, a, b) => clamp((t - a) / (b - a));
  const inout = (t, a, b, f = 0.35) => clamp(Math.min((t - a) / f, (b - t) / f));
  const el = (tag, cls, parent, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    (parent || stage).appendChild(e);
    return e;
  };
  const svg = (tag, attrs, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  const place = (e, css) => Object.assign(e.style, { position: "absolute", ...css });
  const money = (v) => (v < 0 ? "−$" : "$") + Math.abs(v).toFixed(2);
  const scene = (id) => TL.scenes.find((s) => s.id === id);
  const MARK = '<svg viewBox="0 0 10 18" fill="currentColor"><rect x="4.25" y="0" width="1.5" height="18"/><rect x="0.75" y="4.5" width="8.5" height="9"/></svg>';
  const layers = [];
  const layer = (a, b, draw) => {
    const e = el("div", "layer");
    layers.push({ a, b, e, draw });
    return e;
  };
  /** narrative lines, one at a time: each fades out before the next fades in (never two on screen) */
  const lines = (s, { top = 470, cls = "line center", until } = {}) => {
    (s.lines || []).forEach((ln, i) => {
      const end = (i + 1 < s.lines.length ? s.lines[i + 1].t : until ?? s.to) - 0.12;
      const L = layer(ln.t, end, (t, l) => (l.style.opacity = inout(t, ln.t, end, 0.28)));
      const e = el("div", cls, L);
      e.textContent = ln.text;
      e.style.top = top + "px";
    });
  };
  const videos = [];
  const video = (parent, src, a, b, seek = 0) => {
    const v = el("video", "", parent);
    v.src = `media/${src}.mp4`;
    v.muted = true;
    v.playsInline = true;
    v.setAttribute("playsinline", "");
    v.preload = "auto";
    videos.push({ v, a, b, seek });
    return v;
  };
  const piecewise = (t, pts) => {
    for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) return lerp(pts[i - 1][1], pts[i][1], ease(ramp(t, pts[i - 1][0], pts[i][0])));
    return pts[pts.length - 1][1];
  };
  const linear = (t, pts) => {
    for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) return lerp(pts[i - 1][1], pts[i][1], ramp(t, pts[i - 1][0], pts[i][0]));
    return pts[pts.length - 1][1];
  };

  // ── the app's chart: thin candles, a faint grid with mono prices on the right, dashed levels with mono labels ──────
  function chart(parent, { m0, m1, lo, hi, x0 = 140, x1 = 1660, y0 = 300, y1 = 900, step = 5, levels = [] }) {
    const root = svg("svg", { viewBox: "0 0 1920 1080", width: 1920, height: 1080, style: "position:absolute;inset:0" }, parent);
    const X = (m) => x0 + ((m - m0) / (m1 - m0)) * (x1 - x0);
    const Y = (p) => y0 + ((hi - p) / (hi - lo)) * (y1 - y0);
    for (let p = Math.ceil(lo / step) * step; p <= hi; p += step) {
      svg("line", { x1: x0, x2: x1, y1: Y(p), y2: Y(p), stroke: "rgba(23,23,26,.08)", "stroke-width": 1 }, root);
      svg("text", { x: x1 + 18, y: Y(p) + 7, "font-family": "ui-monospace, Menlo, monospace", "font-size": 20, fill: "rgba(23,23,26,.55)" }, root).textContent = p.toFixed(2);
    }
    const lv = levels.map((l) => {
      const g = svg("g", {}, root);
      const ln = svg("line", { x1: x0, x2: x1, y1: Y(l.p), y2: Y(l.p), stroke: INK, "stroke-width": 1.6, "stroke-dasharray": l.dash ? "7 6" : "none" }, g);
      const tx = svg("text", { x: x0, y: Y(l.p) - 12, "font-family": "ui-monospace, Menlo, monospace", "font-size": 20, "letter-spacing": "1.2", fill: "rgba(23,23,26,.72)" }, g);
      tx.textContent = l.label;
      return { g, ln, tx, l };
    });
    const w = Math.max(2, ((x1 - x0) / (m1 - m0)) * 0.6);
    const candles = [];
    for (const [m, o, h, l, c] of D.bars) {
      if (m < m0 || m > m1) continue;
      const g = svg("g", { opacity: 0 }, root);
      const down = c < o;
      const col = down ? DOWN : UP;
      svg("line", { x1: X(m), x2: X(m), y1: Y(h), y2: Y(l), stroke: col, "stroke-width": 1.2 }, g);
      svg("rect", { x: X(m) - w / 2, y: Y(Math.max(o, c)), width: w, height: Math.max(1.2, Math.abs(Y(o) - Y(c))), fill: down ? col : PAPER, stroke: col, "stroke-width": 1.2 }, g);
      candles.push({ m, c, g });
    }
    const last = (mt) => candles.filter((k) => k.m <= mt).pop();
    return { root, X, Y, lv, show: (mt) => candles.forEach((k) => k.g.setAttribute("opacity", k.m <= mt ? 1 : 0)), last };
  }
  /** the Trade screen's head: a mono label and the price, large */
  const head = (parent, label, left = 140, top = 120) => {
    const h = el("div", "", parent);
    place(h, { left: left + "px", top: top + "px" });
    el("div", "label", h, label);
    const n = el("div", "num", h);
    n.style.cssText = "font-size:104px;font-weight:700;letter-spacing:-0.05em;margin-top:10px";
    return n;
  };

  // ── 0:00 the line, on paper, over the hero's motif ───────────────────────────────────────────────────────────────
  {
    const s = scene("hook");
    const L = layer(0, s.to + 0.2, (t, l) => {
      l.style.opacity = inout(t, -1, s.to + 0.2, 0.25);
      const p = linear(t, [[0.2, w.open], [1.6, w.low], [2.8, w.close]]);
      const lowSoFar = Math.min(w.open, linear(Math.min(t, 1.6), [[0.2, w.open], [1.6, w.low]]));
      const top = Math.max(w.open, p), bot = Math.min(w.open, p);
      body.setAttribute("y", Y(top));
      body.setAttribute("height", Math.max(1.5, Y(bot) - Y(top)));
      wick.setAttribute("y2", Y(lowSoFar));
    });
    const w = D.bare.wick;
    const lo = 192.4, hi = 200.4;
    const Y = (p) => 620 + ((hi - p) / (hi - lo)) * 300;
    const root = svg("svg", { viewBox: "0 0 1920 1080", width: 1920, height: 1080, style: "position:absolute;inset:0" }, L);
    // the minutes before it, as on the chart, then the one whose wick goes through the line
    const before = D.bars.filter((b) => b[0] >= D.bare.minute - 6 && b[0] < D.bare.minute);
    before.forEach(([, o, h, l, c], i) => {
      const x = 860 + i * 26, down = c < o, col = down ? DOWN : UP;
      svg("line", { x1: x, x2: x, y1: Y(Math.min(h, hi)), y2: Y(Math.max(l, lo)), stroke: col, "stroke-width": 1.3 }, root);
      svg("rect", { x: x - 7, y: Y(Math.min(Math.max(o, c), hi)), width: 14, height: Math.max(1.3, Math.abs(Y(o) - Y(c))), fill: down ? col : PAPER, stroke: col, "stroke-width": 1.3 }, root);
    });
    svg("line", { x1: 560, x2: 1360, y1: Y(D.bare.liquidation), y2: Y(D.bare.liquidation), stroke: INK, "stroke-width": 1.6, "stroke-dasharray": "7 6" }, root);
    svg("text", { x: 560, y: Y(D.bare.liquidation) - 12, "font-family": "ui-monospace, Menlo, monospace", "font-size": 20, "letter-spacing": "1.2", fill: "rgba(23,23,26,.72)" }, root).textContent = `LIQ. 10X LONG ${D.bare.liquidation.toFixed(2)}`;
    const cx = 860 + before.length * 26;
    const wick = svg("line", { x1: cx, x2: cx, y1: Y(w.open), stroke: DOWN, "stroke-width": 1.6 }, root);
    const body = svg("rect", { x: cx - 7, width: 14, fill: DOWN, stroke: DOWN, "stroke-width": 1.3 }, root);
    lines(s, { top: 300 });
  }

  // ── 0:05 the voices: each with its own sound (in the track), the exact words, who said it ────────────────────────
  TL.clips.forEach((c, i) => {
    const a = c.at - 0.12, b = c.at + c.dur + 0.12;
    const L = layer(a, b, (t, l) => (l.style.opacity = inout(t, a, b, 0.1)));
    const box = el("div", "clip", L);
    place(box, { left: "320px", top: "90px", width: "1280px", height: "720px", border: "1px solid rgba(23,23,26,.2)" });
    video(box, c.id, c.at, c.at + c.dur);
    const words = el("div", "", L, `<div class="quote">${c.caption}</div><div class="label" style="margin-top:14px">${c.who}</div>`);
    place(words, { left: "320px", right: "320px", top: "850px" });
  });

  // ── the wall, muted: nine cells ──────────────────────────────────────────────────────────────────────────────────
  {
    const s = scene("wall");
    const cells = [];
    const L = layer(s.from - 0.1, s.to + 0.15, (t, l) => {
      l.style.opacity = inout(t, s.from - 0.1, s.to + 0.15, 0.12);
      cells.forEach((c, i) => (c.style.opacity = ramp(t, s.from + i * 0.12, s.from + i * 0.12 + 0.2)));
    });
    const W = 520, H = 292, gx = 36, gy = 36, x0 = (1920 - 3 * W - 2 * gx) / 2, y0 = (1080 - 3 * H - 2 * gy) / 2;
    TL.wall.forEach((it, i) => {
      const c = el("div", it.v ? "clip" : "card", L);
      place(c, { left: x0 + (i % 3) * (W + gx) + "px", top: y0 + Math.floor(i / 3) * (H + gy) + "px", width: W + "px", height: H + "px", padding: it.v ? "0" : "28px 30px", border: "1px solid rgba(23,23,26,.2)" });
      if (it.v) video(c, it.v, s.from, s.to + 0.2, it.seek || 0);
      else c.innerHTML = `<b style="font-size:31px">${it.h}</b><span class="label">${it.o}</span>`;
      cells.push(c);
    });
  }

  // ── the night, on the app's chart ────────────────────────────────────────────────────────────────────────────────
  {
    const s = scene("night");
    let ch, price;
    const mOf = (t) => linear(t, [[s.from, 0], [s.from + 2.6, D.bare.minute], [s.from + 5.6, D.back.minute], [s.to, 106]]);
    const L = layer(s.from - 0.1, s.to + 3.4, (t, l) => {
      l.style.opacity = inout(t, s.from - 0.1, s.to + 3.4, 0.25);
      const m = mOf(Math.min(t, s.to));
      ch.show(m);
      const k = ch.last(m);
      if (k) price.textContent = k.c.toFixed(2);
      gone.style.opacity = m >= D.bare.minute ? 1 : 0;
      dim.style.opacity = ramp(t, s.to, s.to + 0.4) * 0.86;
    });
    price = head(L, "SOL/USD · 10 OCT 2025 · ONE-MINUTE CANDLES, UTC");
    ch = chart(L, { m0: 0, m1: 106, lo: 174, hi: 210, y0: 330, y1: 940, levels: [{ p: D.bare.liquidation, dash: true, label: `LIQ. 10X LONG, WITHOUT PROTECTION ${D.bare.liquidation.toFixed(2)}` }] });
    const gone = el("div", "label", L, `LIQUIDATED ${D.bare.time} UTC`);
    place(gone, { left: ch.X(D.bare.minute) + 14 + "px", top: ch.Y(D.bare.liquidation) + 14 + "px", color: INK });
    const dim = el("div", "", L);
    place(dim, { inset: 0, background: PAPER, opacity: 0 });
    lines(s, { top: 150, cls: "line right" });
  }

  // ── the problem, then what we did ─────────────────────────────────────────────────────────────────────────────────
  for (const id of ["problem", "answer", "live"]) {
    const s = scene(id);
    if (s) lines(s, { top: 470 });
  }

  // ── the name ─────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    const s = scene("brand");
    const L = layer(s.from, s.to + 0.2, (t, l) => {
      l.style.opacity = inout(t, s.from, s.to + 0.2, 0.3);
      name.style.opacity = ramp(t, s.from + 0.15, s.from + 0.6);
      name.style.transform = `translateY(${lerp(16, 0, ease(ramp(t, s.from + 0.15, s.from + 0.8)))}px)`;
      tag.style.opacity = ramp(t, s.from + 1.6, s.from + 2.2);
    });
    const name = el("div", "mark", L, `${MARK}Abhaya.`);
    place(name, { left: 0, right: 0, top: "330px", justifyContent: "center", width: "100%", fontSize: "170px" });
    const tag = el("div", "line center", L, "Perps that don’t get liquidated by a sudden wick.");
    tag.style.top = "600px";
    tag.style.fontSize = "76px";
  }

  // ── the mechanism: one margin account; the liquidation line moves; another venue can't; bids can vanish ─────────
  {
    const s = scene("mechanism");
    const k = s.keys; // { protect, move, moved, venue, pull }
    let ch;
    const L = layer(s.from, s.to + 0.2, (t, l) => {
      l.style.opacity = inout(t, s.from, s.to + 0.2, 0.3);
      prot.style.opacity = ramp(t, k.protect, k.protect + 0.5);
      const v = t < k.move ? D.bare.liquidation : lerp(D.bare.liquidation, D.protection.liquidation, ease(ramp(t, k.move, k.moved)));
      liq.textContent = v.toFixed(2);
      const ln = ch.lv[0];
      const y = ch.Y(v);
      ln.ln.setAttribute("y1", y);
      ln.ln.setAttribute("y2", y);
      ln.tx.setAttribute("y", y - 12);
      ln.tx.textContent = `LIQ. ${v.toFixed(2)}`;
      cost.style.opacity = ramp(t, k.moved + 0.2, k.moved + 0.7);
      venue.style.opacity = inout(t, k.venue, k.pull - 0.2, 0.4);
      book.style.opacity = ramp(t, k.pull - 0.2, k.pull + 0.3);
      bids.forEach((r, i) => (r.style.opacity = 1 - ramp(t, k.pull + 1.0 + i * 0.03, k.pull + 1.25 + i * 0.03)));
      pulled.style.opacity = ramp(t, k.pull + 1.3, k.pull + 1.7);
    });
    const acct = el("div", "acct", L);
    place(acct, { left: "140px", top: "300px", width: "760px", height: "560px" });
    el("div", "label", acct, "MARGIN ACCOUNT").style.cssText = "position:absolute;left:36px;top:30px";
    const perp = el("div", "row", acct, `<span class="label">PERP</span>SOL long · 10x · ${D.order.size} SOL`);
    perp.style.top = "100px";
    const prot = el("div", "row", acct, `<span class="label">+ PROTECTION</span>${D.protection.contracts} × SOL ${D.protection.side} ${D.protection.strike.toFixed(2)}`);
    prot.style.top = "250px";
    const bottom = el("div", "", acct);
    place(bottom, { left: "36px", bottom: "30px" });
    el("div", "label", bottom, "LIQUIDATION PRICE");
    const liq = el("div", "num", bottom);
    liq.style.cssText = "font-size:84px;font-weight:700;letter-spacing:-0.045em;margin-top:8px";
    const cost = el("div", "label", acct, `FOR $${D.protection.cost.toFixed(2)}`);
    place(cost, { right: "36px", bottom: "44px", color: INK, fontSize: "26px" });
    ch = chart(L, { m0: 0, m1: 106, lo: 158, hi: 210, x0: 1000, x1: 1700, y0: 300, y1: 860, step: 10, levels: [{ p: D.bare.liquidation, dash: true, label: "" }] });
    ch.show(106);
    const venue = el("div", "acct", L, `<div class="label" style="position:absolute;left:30px;top:24px">ANOTHER VENUE</div><div class="row" style="top:76px;left:30px">A hedge there · not in this account</div>`);
    place(venue, { left: "140px", top: "880px", width: "760px", height: "150px", borderStyle: "dashed" });
    const book = el("div", "acct", L);
    place(book, { left: "140px", top: "880px", width: "760px", height: "150px" });
    el("div", "label", book, `ITS BOOK · SOL ${D.protection.side.toUpperCase()} ${D.protection.strike.toFixed(2)} · BIDS`).style.cssText = "position:absolute;left:30px;top:22px";
    const bids = [...Array(6)].map((_, i) => {
      const r = el("div", "", book);
      place(r, { left: 30 + i * 118 + "px", top: "70px", width: "100px", height: "48px", background: UP, opacity: 1 });
      return r;
    });
    const pulled = el("div", "label", book, "BIDS PULLED · THE LINE STAYS");
    place(pulled, { left: "30px", top: "84px", color: INK });
    lines(s, { top: 120, cls: "line small" });
  }

  // ── the captures, zoomed onto what matters, one caption at a time ────────────────────────────────────────────────
  {
    const s = scene("captures");
    s.shots.forEach((sh, i) => {
      const b = i + 1 < s.shots.length ? s.shots[i + 1].t : s.to;
      const L = layer(sh.t - 0.05, b + 0.05, (t, l) => {
        l.style.opacity = inout(t, sh.t - 0.05, b + 0.05, 0.15);
        // the zoom: keyframes [seconds into the shot, x, y, scale] in page pixels (1280 x 720), eased between
        const u = t - sh.t;
        const z = sh.zoom || [[0, 640, 360, 1]];
        let a = z[0], c = z[0], f = 0;
        for (let j = 1; j < z.length; j++) if (u >= z[j - 1][0]) { a = z[j - 1]; c = z[j]; f = ease(ramp(u, a[0], c[0])); }
        const x = lerp(a[1], c[1], f), y = lerp(a[2], c[2], f), sc = lerp(a[3], c[3], f);
        const S = 1.125 * sc;
        const tx = clamp(720 - x * S, 1440 - 1280 * S, 0), ty = clamp(405 - y * S, 810 - 720 * S, 0);
        v.style.transform = `translate(${tx}px, ${ty}px) scale(${S})`;
        cap.style.opacity = inout(t, sh.t + 0.15, b - 0.2, 0.2);
      });
      const f = el("div", "shot", L);
      place(f, { left: "240px", top: "60px", width: "1440px", height: "810px", border: "1px solid rgba(23,23,26,.2)", overflow: "hidden" });
      const v = video(f, sh.src, sh.t, b, sh.seek || 0);
      Object.assign(v.style, { width: "1280px", height: "720px", transformOrigin: "0 0", objectFit: "fill" });
      const cap = el("div", "caption", L, sh.caption);
      cap.style.top = "915px";
    });
  }

  // ── the proof: the same night, with protection, to 23:40 ─────────────────────────────────────────────────────────
  {
    const s = scene("proof");
    let ch, price;
    const L = layer(s.from, s.to + 0.2, (t, l) => {
      l.style.opacity = inout(t, s.from, s.to + 0.2, 0.3);
      const m = linear(t, [[s.from + 0.4, 5], [s.from + 8.5, D.end.minute]]);
      ch.show(m);
      const k = ch.last(m);
      if (k) price.textContent = k.c.toFixed(2);
      a.style.opacity = m >= D.bare.minute ? 1 : 0.25;
      b.style.opacity = ramp(t, s.from + 8.5, s.from + 9.1);
    });
    price = head(L, "SOL/USD · 10 OCT 2025 · 20:00 TO 23:40 UTC");
    ch = chart(L, { m0: 0, m1: D.end.minute, lo: 158, hi: 210, x0: 140, x1: 1280, y0: 330, y1: 940, step: 10, levels: [
      { p: D.bare.liquidation, dash: true, label: `LIQ. WITHOUT PROTECTION ${D.bare.liquidation.toFixed(2)}` },
      { p: D.protection.liquidation, dash: true, label: `LIQ. WITH PROTECTION ${D.protection.liquidation.toFixed(2)}` },
    ] });
    const card = el("div", "acct", L);
    place(card, { left: "1420px", top: "330px", width: "380px", height: "560px" });
    const a = el("div", "", card, `<div class="label">WITHOUT PROTECTION</div><div class="row" style="position:static;margin-top:10px">Liquidated ${D.bare.time}</div>`);
    place(a, { left: "30px", top: "30px" });
    const b = el("div", "", card, `<div class="label">WITH PROTECTION, ${D.end.time}</div><div class="row" style="position:static;margin-top:10px">Still open</div><div class="num" style="font-size:84px;margin-top:16px;color:${UP}">+${money(D.held.result)}</div>`);
    place(b, { left: "30px", top: "220px" });
    lines(s, { top: 150, cls: "line right" });
  }

  // ── the same night, three ways ───────────────────────────────────────────────────────────────────────────────────
  {
    const s = scene("ways");
    const cols = [
      [s.keys[0], `A STOP AT ${D.stop.level.toFixed(2)}`, money(D.stop.result), "locked in at 20:59, before slippage and fees"],
      [s.keys[1], "MORE MARGIN INSTEAD", "$" + D.margin.forSameLiquidation.toFixed(2), `to put its liquidation at ${D.protection.liquidation.toFixed(2)}`],
      [s.keys[2], "PROTECTION", "$" + D.protection.cost.toFixed(2), `${D.protection.contracts} contracts: liquidation ${D.bare.liquidation.toFixed(2)} → ${D.protection.liquidation.toFixed(2)}`],
    ];
    const cells = [];
    const L = layer(s.from, s.to + 0.2, (t, l) => {
      l.style.opacity = inout(t, s.from, s.to + 0.2, 0.3);
      cells.forEach((c, i) => (c.style.opacity = ramp(t, cols[i][0], cols[i][0] + 0.5)));
    });
    cols.forEach(([, k, v, n], i) => {
      const c = el("div", "acct", L, `<div class="label">${k}</div><div class="num" style="margin-top:22px;font-size:96px">${v}</div><div class="note">${n}</div>`);
      place(c, { left: 140 + i * 560 + "px", top: "350px", width: "520px", height: "380px", padding: "34px" });
      cells.push(c);
    });
    const small = el("div", "label", L, `10x SOL long of ${D.order.size} SOL bought at an average of $${D.order.entry.toFixed(3)}, 10 Oct 2025, 20:00 UTC · Abhaya’s margin engine on that night’s prices`);
    place(small, { left: "140px", right: "140px", top: "800px", textTransform: "none", letterSpacing: "0.02em" });
    lines(s, { top: 150, cls: "line small" });
  }

  // ── three numbers ────────────────────────────────────────────────────────────────────────────────────────────────
  {
    const s = scene("stats");
    const st = [
      [s.keys[0], "$" + D.protection.cost.toFixed(2), "the protection that night"],
      [s.keys[1], `${D.bare.liquidation.toFixed(2)} → ${D.protection.liquidation.toFixed(2)}`, "its liquidation price"],
      [s.keys[2], `${D.renewals.rolled} of ${D.renewals.legs}`, "protection legs the keeper renewed by itself in 24 h, devnet"],
    ];
    const cells = [];
    const L = layer(s.from, s.to + 0.2, (t, l) => {
      l.style.opacity = inout(t, s.from, s.to + 0.2, 0.3);
      cells.forEach((c, i) => (c.style.opacity = ramp(t, st[i][0], st[i][0] + 0.5)));
    });
    st.forEach(([, v, k], i) => {
      const c = el("div", "", L, `<div class="num" style="font-size:${i === 1 ? 92 : 120}px;font-weight:700;letter-spacing:-0.05em">${v}</div><div class="note">${k}</div>`);
      place(c, { left: 140 + i * 570 + "px", top: "420px", width: "540px" });
      cells.push(c);
    });
  }

  // ── Built on Solana, and the end card ────────────────────────────────────────────────────────────────────────────
  {
    const s = scene("end");
    const L = layer(s.from, s.to + 1, (t, l) => {
      l.style.opacity = inout(t, s.from, s.to + 1, 0.4);
      built.style.opacity = inout(t, s.from + 0.3, s.keys[0] - 0.2, 0.35);
      card.style.opacity = ramp(t, s.keys[0], s.keys[0] + 0.6);
    });
    const built = el("div", "line center", L, "Built on Solana.");
    built.style.top = "470px";
    const card = el("div", "", L);
    place(card, { left: 0, right: 0, top: "330px", textAlign: "center" });
    el("div", "mark", card, `${MARK}Abhaya`).style.fontSize = "150px";
    el("div", "line center", card, "Perps that don’t get liquidated by a sudden wick.").style.cssText = "position:static;font-size:64px;margin-top:40px";
    el("div", "label", card, "abhayafi.vercel.app").style.cssText = "margin-top:44px;font-size:28px;color:#17171a;text-transform:none";
  }

  // ── the clock ────────────────────────────────────────────────────────────────────────────────────────────────────
  const scrub = document.getElementById("scrub");
  scrub.max = DUR;
  const timeEl = document.getElementById("time");
  const playBtn = document.getElementById("play");
  const fmt = (x) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, "0")}`;
  let paused = true;
  let tHold = Number(qs.get("t") || 0);
  const now = () => (paused ? tHold : audio.currentTime);
  function render(t) {
    for (const L of layers) {
      const on = t >= L.a - 0.05 && t <= L.b + 0.05;
      L.e.style.display = on ? "" : "none";
      if (on) L.draw(t, L.e);
    }
    for (const x of videos) {
      const on = t >= x.a && t < x.b;
      const want = clamp(t - x.a + x.seek, 0, (x.v.duration || 99) - 0.05);
      if (!on) {
        if (!x.v.paused) x.v.pause();
        if (t < x.a && Math.abs(x.v.currentTime - x.seek) > 0.01 && x.v.readyState > 0) x.v.currentTime = x.seek;
        continue;
      }
      if (paused) {
        if (!x.v.paused) x.v.pause();
        if (Math.abs(x.v.currentTime - want) > 0.04) x.v.currentTime = want;
      } else {
        if (x.v.paused && want < (x.v.duration || 99) - 0.06) x.v.play().catch(() => {});
        if (Math.abs(x.v.currentTime - want) > 0.25) x.v.currentTime = want;
      }
    }
    scrub.value = t;
    timeEl.textContent = `${fmt(t)} / ${fmt(DUR)}`;
  }
  function fit() {
    stage.style.transform = `scale(${document.getElementById("frame").clientWidth / 1920})`;
  }
  addEventListener("resize", fit);
  fit();
  const marks = document.getElementById("marks");
  for (const s of TL.scenes) el("i", "", marks).style.left = (s.from / DUR) * 100 + "%";
  function play() {
    if (now() >= DUR - 0.05) tHold = 0;
    audio.currentTime = tHold;
    paused = false;
    playBtn.textContent = "Pause";
    audio.play().catch(() => {});
  }
  function pause() {
    tHold = audio.currentTime;
    paused = true;
    audio.pause();
    playBtn.textContent = "Play";
  }
  function seek(t) {
    t = clamp(t, 0, DUR);
    tHold = t;
    audio.currentTime = t;
    render(t);
  }
  audio.addEventListener("ended", () => { pause(); tHold = DUR; });
  playBtn.onclick = () => (paused ? play() : pause());
  scrub.oninput = () => seek(Number(scrub.value));
  document.getElementById("go").onclick = () => {
    document.getElementById("start").classList.add("gone");
    play();
  };
  document.getElementById("frame").onclick = () => {
    player.classList.add("show");
    clearTimeout(window.__hide);
    window.__hide = setTimeout(() => player.classList.remove("show"), 2500);
  };
  document.getElementById("full").onclick = async () => {
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else if (player.requestFullscreen || player.webkitRequestFullscreen) {
      try {
        await (player.requestFullscreen || player.webkitRequestFullscreen).call(player);
        screen.orientation?.lock?.("landscape").catch(() => {});
      } catch {
        player.classList.toggle("full");
      }
    } else player.classList.toggle("full");
    setTimeout(fit, 200);
  };
  document.addEventListener("fullscreenchange", () => setTimeout(fit, 100));
  addEventListener("keydown", (e) => {
    if (e.key === " ") { e.preventDefault(); paused ? play() : pause(); }
    if (e.key === "ArrowRight") seek(now() + (e.shiftKey ? 5 : 1));
    if (e.key === "ArrowLeft") seek(now() - (e.shiftKey ? 5 : 1));
    if (e.key === "c" || e.key === "C") alert(TL.scenes.map((s) => `${fmt(s.from)}  ${s.id}`).join("\n"));
  });
  if (qs.has("t")) document.getElementById("start").classList.add("gone");
  window.__film = { render, seek, DUR };
  (function loop() {
    render(now());
    requestAnimationFrame(loop);
  })();
})();
