/*
 * Abhaya: the film. One clock: the soundtrack's own time while it plays (so picture and sound cannot drift), the
 * scrubber's while paused. Every scene is drawn by a pure function of that time, so playing, scrubbing and seeking
 * all show the same frame for the same second. Scenes and lines: timeline.json (shared with film/audio/score.py);
 * every figure: data.json (film/tools/data.ts, from the engine's evidence for 10 Oct 2025).
 * Review: space play/pause, arrows step 1 s (shift 5 s), C the cue list; on a phone, tap to show the controls.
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
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, u) => a + (b - a) * u;
  const ease = (u) => ((u = clamp(u)) < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
  const ramp = (t, a, b) => clamp((t - a) / (b - a));
  /** 0 before a, 1 inside, 0 after b, with fades of f seconds */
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
  const money = (v) => (v < 0 ? "−$" : "$") + Math.abs(v).toFixed(2);
  const scene = (id) => TL.scenes.find((s) => s.id === id);
  const MARK = '<svg viewBox="0 0 10 18" fill="currentColor"><rect x="4.25" y="0" width="1.5" height="18"/><rect x="0.75" y="4.5" width="8.5" height="9"/></svg>';
  const layers = [];
  /** a layer that exists from a to b; draw(t, element) does the rest */
  const layer = (a, b, draw, cls = "layer") => {
    const e = el("div", cls);
    layers.push({ a, b, e, draw });
    return e;
  };
  /** a scene's lines, one after another, each until the next (or the scene's end) */
  const lines = (s, { top = 120, size = "", center = false, until } = {}) => {
    (s.lines || []).forEach((ln, i) => {
      const next = i + 1 < s.lines.length ? s.lines[i + 1].t : until ?? s.to;
      const e = el("div", `line ${size} ${center ? "center" : ""}`, layer(ln.t, next, (t, l) => (l.style.opacity = inout(t, ln.t, next, 0.3))));
      e.textContent = ln.text;
      e.style.top = top + "px";
    });
  };
  const videos = [];
  /** a video in a slot from a to b, its own time = (t - a) + seek; muted (the sound is in the track) */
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

  // ── the price charts (from the evidence: one-minute candles from 19:55 UTC) ─────────────────────────────────────
  function chart(parent, { m0, m1, lo, hi, x0 = 170, x1 = 1750, y0 = 230, y1 = 930, levels = [] }) {
    const root = svg("svg", { viewBox: "0 0 1920 1080", width: 1920, height: 1080, style: "position:absolute;inset:0" }, parent);
    const X = (m) => x0 + ((m - m0) / (m1 - m0)) * (x1 - x0);
    const Y = (p) => y0 + ((hi - p) / (hi - lo)) * (y1 - y0);
    const w = Math.max(2, ((x1 - x0) / (m1 - m0)) * 0.62);
    const marks = [];
    for (const lv of levels) {
      svg("line", { x1: x0, x2: x1, y1: Y(lv.p), y2: Y(lv.p), stroke: "#17171a", "stroke-width": 2, "stroke-dasharray": lv.dash ? "10 8" : "none" }, root);
      const tx = svg("text", { x: x0, y: Y(lv.p) - 14, "font-family": "ui-monospace, Menlo, monospace", "font-size": 22, "letter-spacing": "1.3", fill: "rgba(23,23,26,.7)" }, root);
      tx.textContent = lv.label;
    }
    const candles = [];
    for (const [m, o, h, l, c] of D.bars) {
      if (m < m0 || m > m1) continue;
      const g = svg("g", { opacity: 0 }, root);
      const down = c < o;
      const col = down ? "#b52b20" : "#066e42";
      svg("line", { x1: X(m), x2: X(m), y1: Y(h), y2: Y(l), stroke: col, "stroke-width": Math.max(1.5, w * 0.18) }, g);
      svg("rect", { x: X(m) - w / 2, y: Y(Math.max(o, c)), width: w, height: Math.max(1.5, Math.abs(Y(o) - Y(c))), fill: down ? col : "#f6f5f1", stroke: col, "stroke-width": 1.5 }, g);
      candles.push({ m, g });
    }
    return { root, X, Y, show: (mt) => candles.forEach((k) => k.g.setAttribute("opacity", k.m <= mt ? 1 : 0)), marks };
  }
  const piecewise = (t, pts) => {
    for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) return lerp(pts[i - 1][1], pts[i][1], ramp(t, pts[i - 1][0], pts[i][0]));
    return pts[pts.length - 1][1];
  };

  // ── 0:00 the hook: one candle, its wick through the line ─────────────────────────────────────────────────────────
  {
    const s = scene("hook");
    const L = layer(0, s.to + 0.3, (t, l) => {
      l.style.opacity = inout(t, -1, s.to + 0.3, 0.3);
      // the minute itself: from its open down through the line to its low (at 1.0 s, the hit), back to its close
      const p = piecewise(t, [[0, w.open], [1.0, w.low], [2.2, w.close]]);
      const hiP = w.open + (t > 2.0 ? 0.0 : 0), loP = Math.min(w.open, piecewise(Math.min(t, 1.0), [[0, w.open], [1.0, w.low]]));
      const top = Math.max(w.open, p), bot = Math.min(w.open, p);
      body.setAttribute("y", Y(top));
      body.setAttribute("height", Math.max(3, Y(bot) - Y(top)));
      wick.setAttribute("y1", Y(Math.max(hiP, top)));
      wick.setAttribute("y2", Y(loP));
      cut.setAttribute("opacity", t >= 1.0 ? 1 : 0);
    });
    const w = D.bare.wick;
    const lo = 191.5, hi = 201.5;
    const Y = (p) => 150 + ((hi - p) / (hi - lo)) * 760;
    const root = svg("svg", { viewBox: "0 0 1920 1080", width: 1920, height: 1080, style: "position:absolute;inset:0" }, L);
    svg("line", { x1: 120, x2: 1800, y1: Y(D.bare.liquidation), y2: Y(D.bare.liquidation), stroke: "#17171a", "stroke-width": 3, "stroke-dasharray": "16 12" }, root);
    const tx = svg("text", { x: 120, y: Y(D.bare.liquidation) - 18, "font-family": "ui-monospace, Menlo, monospace", "font-size": 24, "letter-spacing": "1.4", fill: "rgba(23,23,26,.7)" }, root);
    tx.textContent = `LIQUIDATION PRICE, 10X SOL LONG · $${D.bare.liquidation.toFixed(2)}`;
    const wick = svg("line", { x1: 1380, x2: 1380, stroke: "#b52b20", "stroke-width": 8 }, root);
    const body = svg("rect", { x: 1310, width: 140, fill: "#b52b20" }, root);
    const cut = svg("circle", { cx: 1380, cy: Y(D.bare.liquidation), r: 18, fill: "none", stroke: "#17171a", "stroke-width": 3, opacity: 0 }, root);
    lines(s, { top: 380 });
  }

  // ── 0:06 the news, with their own sound (in the track) and the exact words ────────────────────────────────────
  for (const c of TL.clips) {
    const a = c.at - 0.12, b = c.at + c.dur + 0.15;
    const L = layer(a, b, (t, l) => (l.style.opacity = inout(t, a, b, 0.12)));
    const box = el("div", "clip", L);
    box.style.height = "760px";
    video(box, c.id, c.at, c.at + c.dur);
    const words = el("div", "clip-words", L, `<b>${c.caption}</b><span class="label">${c.who}</span>`);
    words.style.bottom = "70px";
  }

  // ── 0:13 the wall, muted ───────────────────────────────────────────────────────────────────────────────────────
  {
    const s = scene("wall");
    const L = layer(s.from - 0.1, s.to + 0.2, (t, l) => {
      l.style.opacity = inout(t, s.from - 0.1, s.to + 0.2, 0.15);
      cells.forEach((c, i) => (c.style.opacity = ramp(t, s.from + i * 0.18, s.from + i * 0.18 + 0.25)));
    });
    const cells = [];
    const W = 560, H = 315, gx = 40, gy = 60, x0 = (1920 - 3 * W - 2 * gx) / 2, y0 = (1080 - 2 * H - gy) / 2;
    const items = [
      { v: "wall-bloomberg-1" },
      { h: "Crypto’s Black Friday: Inside The $19 Billion Market Meltdown", o: "Forbes · 13 Oct 2025" },
      { v: "wall-cnbc" },
      { h: "The biggest crypto wipeout was led not by bitcoin, but much smaller tokens", o: "CNBC · 22 Oct 2025" },
      { v: "wall-bloomberg-2" },
      { h: "Bitcoin, Ethereum, Dogecoin Down Bad Amid Record $19 Billion in Crypto Liquidations", o: "Decrypt · Oct 2025" },
    ];
    items.forEach((it, i) => {
      const c = el("div", it.v ? "clip" : "card", L);
      Object.assign(c.style, { left: x0 + (i % 3) * (W + gx) + "px", top: y0 + Math.floor(i / 3) * (H + gy) + "px", width: W + "px", height: H + "px", padding: it.v ? "0" : "30px 32px" });
      if (it.v) video(c, it.v, s.from, s.to + 0.2);
      else c.innerHTML = `<b style="font-size:34px">${it.h}</b><span class="label">${it.o}</span>`;
      cells.push(c);
    });
  }

  // ── 0:16 the night: the long, its liquidation, the price coming back ─────────────────────────────────────────────
  {
    const s = scene("night");
    let ch;
    const L = layer(s.from - 0.1, s.to + 0.2, (t, l) => {
      l.style.opacity = inout(t, s.from - 0.1, s.to + 0.2, 0.25);
      const m = piecewise(t, [[s.from, 0], [18.55, D.bare.minute], [21.0, D.back.minute], [24.0, 105]]);
      ch.show(m);
      ch.root.style.opacity = t < 24.0 ? 1 : lerp(1, 0.22, ramp(t, 24.0, 24.6));
      x.style.opacity = t >= 18.55 ? 1 : 0;
    });
    ch = chart(L, { m0: 0, m1: 105, lo: 175, hi: 210, levels: [{ p: D.bare.liquidation, dash: true, label: `LIQUIDATION PRICE, 10X SOL LONG · $${D.bare.liquidation.toFixed(2)}` }] });
    const x = el("div", "label", L, `LIQUIDATED ${D.bare.time} UTC`);
    Object.assign(x.style, { position: "absolute", left: ch.X(D.bare.minute) + 14 + "px", top: ch.Y(D.bare.liquidation) + 16 + "px", color: "#17171a" });
    const day = el("div", "label", L, "SOL/USD · 10 OCT 2025 · ONE-MINUTE CANDLES, UTC");
    Object.assign(day.style, { position: "absolute", left: "170px", top: "960px" });
    lines(s, { top: 80, size: "small" });
  }

  // ── 0:26 the name and the line ───────────────────────────────────────────────────────────────────────────────────
  {
    const s = scene("tagline");
    const L = layer(s.from, s.to + 0.2, (t, l) => {
      l.style.opacity = inout(t, s.from, s.to + 0.2, 0.3);
      name.style.opacity = ramp(t, 26.7, 27.2);
      tag.style.opacity = ramp(t, 28.4, 29.0);
      name.style.transform = `translateY(${lerp(20, 0, ease(ramp(t, 26.7, 27.4)))}px)`;
    });
    const name = el("div", "mark", L, `${MARK}Abhaya.`);
    Object.assign(name.style, { position: "absolute", left: 0, right: 0, top: "330px", justifyContent: "center", width: "100%", fontSize: "170px" });
    const tag = el("div", "line center", L, "Perps that don’t get liquidated by a sudden wick.");
    tag.style.top = "600px";
    tag.style.fontSize = "76px";
  }

  // ── 0:34 one margin account ──────────────────────────────────────────────────────────────────────────────────────
  {
    const s = scene("sp1");
    const L = layer(s.from, s.to + 0.2, (t, l) => {
      l.style.opacity = inout(t, s.from, s.to + 0.2, 0.3);
      prot.style.opacity = ramp(t, 36.0, 36.6);
      const v = t < 43.0 ? D.bare.liquidation : lerp(D.bare.liquidation, D.protection.liquidation, ease(ramp(t, 43.0, 46.0)));
      num.textContent = "$" + v.toFixed(2);
      cost.style.opacity = ramp(t, 46.2, 46.8);
      other.style.opacity = ramp(t, 50.3, 50.9);
    });
    const box = el("div", "box", L);
    Object.assign(box.style, { left: "140px", top: "330px", width: "900px", height: "520px" });
    el("div", "label", box, "ONE MARGIN ACCOUNT").style.cssText = "position:absolute;left:40px;top:30px";
    const perp = el("div", "row", box, `<span class="label">PERP</span>10x SOL long · ${D.order.size} SOL`);
    perp.style.top = "110px";
    const prot = el("div", "row", box, `<span class="label">+ PROTECTION</span>${D.protection.contracts} × “SOL ${D.protection.side} $${D.protection.strike.toFixed(2)}”`);
    prot.style.top = "300px";
    const right = el("div", "", L);
    Object.assign(right.style, { position: "absolute", left: "1140px", top: "360px" });
    el("div", "label", right, "LIQUIDATION PRICE");
    const num = el("div", "num", right);
    num.style.marginTop = "18px";
    const cost = el("div", "row", right, `for $${D.protection.cost.toFixed(2)}`);
    Object.assign(cost.style, { position: "static", marginTop: "22px", left: "auto" });
    const other = el("div", "box", L, `<div class="label" style="position:absolute;left:30px;top:24px">ANOTHER VENUE</div><div class="row" style="top:80px;left:30px">A hedge there · not in this account</div>`);
    Object.assign(other.style, { left: "1140px", top: "720px", width: "640px", height: "170px", borderStyle: "dashed" });
    lines(s, { top: 110, size: "small" });
  }

  // ── product captures, with a caption under each ──────────────────────────────────────────────────────────────────
  for (const id of ["sp2", "sp5"]) {
    const s = scene(id);
    s.shots.forEach((sh, i) => {
      const b = i + 1 < s.shots.length ? s.shots[i + 1].t : s.to;
      const L = layer(sh.t - 0.05, b + 0.05, (t, l) => (l.style.opacity = inout(t, sh.t - 0.05, b + 0.05, 0.18)));
      const f = el("div", "shot", L);
      video(f, sh.src, sh.t, b, sh.seek || 0);
      const c = el("div", "caption", L, sh.caption);
      c.style.top = "925px";
    });
  }

  // ── 1:15 bids can vanish; the liquidation price does not move ────────────────────────────────────────────────────
  {
    const s = scene("sp3");
    const rows = [];
    const L = layer(s.from, s.to + 0.2, (t, l) => {
      l.style.opacity = inout(t, s.from, s.to + 0.2, 0.3);
      rows.forEach((r, i) => (r.style.opacity = r.dataset.side === "bid" ? 1 - ramp(t, 79.0 + i * 0.02, 79.25 + i * 0.02) : 1));
      gone.style.opacity = ramp(t, 79.3, 79.8);
    });
    const book = el("div", "box", L);
    Object.assign(book.style, { left: "140px", top: "250px", width: "760px", height: "620px" });
    el("div", "label", book, `THE PROTECTION’S BOOK · “SOL ${D.protection.side.toUpperCase()} $${D.protection.strike.toFixed(2)}”`).style.cssText = "position:absolute;left:36px;top:28px";
    [...Array(5)].forEach((_, i) => {
      const r = el("div", "", book);
      r.dataset.side = "ask";
      Object.assign(r.style, { position: "absolute", left: "36px", top: 90 + i * 46 + "px", height: "30px", width: 160 + i * 70 + "px", background: "rgba(23,23,26,.14)" });
      rows.push(r);
    });
    [...Array(5)].forEach((_, i) => {
      const r = el("div", "", book);
      r.dataset.side = "bid";
      Object.assign(r.style, { position: "absolute", left: "36px", top: 350 + i * 46 + "px", height: "30px", width: 460 - i * 70 + "px", background: "#17171a" });
      rows.push(r);
    });
    const gone = el("div", "label", book, "BIDS PULLED");
    Object.assign(gone.style, { position: "absolute", left: "36px", top: "460px", color: "#17171a" });
    const right = el("div", "", L);
    Object.assign(right.style, { position: "absolute", left: "1040px", top: "330px", width: "740px" });
    el("div", "label", right, "LIQUIDATION PRICE, WITH PROTECTION");
    el("div", "num", right, "$" + D.protection.liquidation.toFixed(2)).style.marginTop = "18px";
    const ln = el("div", "", right);
    Object.assign(ln.style, { marginTop: "30px", height: "3px", background: "#17171a" });
    lines(s, { top: 900, size: "small" });
  }

  // ── 1:28 the same night, three ways ──────────────────────────────────────────────────────────────────────────────
  {
    const s = scene("sp4");
    const cols = [
      [90.0, `A STOP AT $${D.stop.level.toFixed(2)}`, money(D.stop.result), "locked in at 20:59, before slippage and fees"],
      [94.0, "MORE MARGIN INSTEAD", "$" + D.margin.forSameLiquidation.toFixed(2), `to put its liquidation at $${D.protection.liquidation.toFixed(2)}`],
      [98.0, "PROTECTION", "$" + D.protection.cost.toFixed(2), `${D.protection.contracts} contracts: liquidation $${D.bare.liquidation.toFixed(2)} → $${D.protection.liquidation.toFixed(2)}`],
    ];
    const cells = [];
    const L = layer(s.from, s.to + 0.2, (t, l) => {
      l.style.opacity = inout(t, s.from, s.to + 0.2, 0.3);
      cells.forEach((c, i) => (c.style.opacity = ramp(t, cols[i][0], cols[i][0] + 0.5)));
    });
    cols.forEach(([, k, v, n], i) => {
      const c = el("div", "", L, `<div class="label">${k}</div><div class="num" style="margin-top:22px">${v}</div><div class="row" style="position:static;margin-top:20px;font-size:30px;color:rgba(23,23,26,.7)">${n}</div>`);
      Object.assign(c.style, { position: "absolute", left: 140 + i * 570 + "px", top: "360px", width: "520px" });
      cells.push(c);
    });
    const small = el("div", "label", L, `10x SOL long of ${D.order.size} SOL bought at an average of $${D.order.entry.toFixed(3)}, 10 Oct 2025, 20:00 UTC · Abhaya’s margin engine on that night’s prices`);
    Object.assign(small.style, { position: "absolute", left: "140px", right: "140px", top: "860px", textTransform: "none", letterSpacing: "0.02em" });
    lines(s, { top: 130, size: "small" });
  }

  // ── 2:05 the proof: the same night, with protection, to 23:40 ────────────────────────────────────────────────────
  {
    const s = scene("proof");
    let ch;
    const L = layer(s.from, s.to + 0.2, (t, l) => {
      l.style.opacity = inout(t, s.from, s.to + 0.2, 0.3);
      const m = piecewise(t, [[125.5, 5], [134.6, D.end.minute]]);
      ch.show(m);
      a.style.opacity = m >= D.bare.minute ? 1 : 0;
      b.style.opacity = ramp(t, 134.6, 135.2);
    });
    ch = chart(L, { m0: 0, m1: D.end.minute, lo: 158, hi: 210, x0: 170, x1: 1380, y0: 250, y1: 900, levels: [
      { p: D.bare.liquidation, dash: true, label: `WITHOUT PROTECTION · $${D.bare.liquidation.toFixed(2)}` },
      { p: D.protection.liquidation, dash: false, label: `WITH PROTECTION · $${D.protection.liquidation.toFixed(2)}` },
    ] });
    const card = el("div", "", L);
    Object.assign(card.style, { position: "absolute", left: "1450px", top: "300px", width: "400px" });
    const a = el("div", "", card, `<div class="label">WITHOUT PROTECTION</div><div class="row" style="position:static;margin-top:10px">Liquidated ${D.bare.time}</div>`);
    const b = el("div", "", card, `<div class="label" style="margin-top:50px">WITH PROTECTION, ${D.end.time}</div><div class="row" style="position:static;margin-top:10px">Still open</div><div class="num" style="font-size:96px;margin-top:14px;color:#066e42">+${money(D.held.result)}</div>`);
    lines(s, { top: 100, size: "small" });
  }

  // ── 2:20 three numbers ───────────────────────────────────────────────────────────────────────────────────────────
  {
    const s = scene("stats");
    const st = [
      [141.0, "$" + D.protection.cost.toFixed(2), "the protection that night"],
      [143.0, `${D.bare.liquidation.toFixed(2)} → ${D.protection.liquidation.toFixed(2)}`, "its liquidation price"],
      [145.0, `${D.renewals.rolled} of ${D.renewals.legs}`, "protection legs the keeper renewed by itself in 24 h, devnet"],
    ];
    const cells = [];
    const L = layer(s.from, s.to + 0.2, (t, l) => {
      l.style.opacity = inout(t, s.from, s.to + 0.2, 0.3);
      cells.forEach((c, i) => (c.style.opacity = ramp(t, st[i][0], st[i][0] + 0.5)));
    });
    st.forEach(([, v, k], i) => {
      const c = el("div", "", L, `<div class="num" style="font-size:${i === 1 ? 96 : 120}px">${v}</div><div class="row" style="position:static;margin-top:20px;font-size:30px;color:rgba(23,23,26,.7)">${k}</div>`);
      Object.assign(c.style, { position: "absolute", left: 140 + i * 570 + "px", top: "420px", width: "540px" });
      cells.push(c);
    });
  }

  // ── 2:30 Built on Solana, and the end card ───────────────────────────────────────────────────────────────────────
  {
    const s = scene("end");
    const L = layer(s.from, s.to + 1, (t, l) => {
      l.style.opacity = inout(t, s.from, s.to + 1, 0.4);
      built.style.opacity = inout(t, 150.5, 153.3, 0.4);
      card.style.opacity = ramp(t, 153.5, 154.2);
    });
    const built = el("div", "line center", L, "Built on Solana.");
    built.style.top = "470px";
    const card = el("div", "", L);
    Object.assign(card.style, { position: "absolute", left: 0, right: 0, top: "330px", textAlign: "center" });
    const nm = el("div", "mark", card, `${MARK}Abhaya`);
    nm.style.fontSize = "150px";
    el("div", "line center", card, "Perps that don’t get liquidated by a sudden wick.").style.cssText = "position:static;font-size:64px;margin-top:40px";
    el("div", "label", card, "abhayafi.vercel.app").style.cssText = "margin-top:44px;font-size:28px;color:#17171a";
  }

  // ── the clock ────────────────────────────────────────────────────────────────────────────────────────────────────
  const scrub = document.getElementById("scrub");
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
        if (t < x.a && x.v.currentTime !== x.seek && x.v.readyState > 0) x.v.currentTime = x.seek;
        continue;
      }
      if (paused) {
        if (!x.v.paused) x.v.pause();
        if (Math.abs(x.v.currentTime - want) > 0.04) x.v.currentTime = want;
      } else {
        if (x.v.paused) x.v.play().catch(() => {});
        if (Math.abs(x.v.currentTime - want) > 0.25) x.v.currentTime = want;
      }
    }
    scrub.value = t;
    timeEl.textContent = `${fmt(t)} / ${fmt(DUR)}`;
  }
  function fit() {
    const f = document.getElementById("frame");
    stage.style.transform = `scale(${f.clientWidth / 1920})`;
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
    const f = player;
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else if (f.requestFullscreen || f.webkitRequestFullscreen) {
      try {
        await (f.requestFullscreen || f.webkitRequestFullscreen).call(f);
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
  // for frame captures and checks: ?t=SECONDS shows that frame, paused (the start card is skipped)
  if (qs.has("t")) document.getElementById("start").classList.add("gone");
  window.__film = { render, seek, DUR };
  (function loop() {
    render(now());
    requestAnimationFrame(loop);
  })();
})();
