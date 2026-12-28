/* Lapidary Codex charts (LED-35): plain SVG / HTML strings for the ledger's trends, no library. Drawn at the box's
   measured pixel width so text never scales; a box narrower than the bars needs scrolls sideways, the y axis pinned.
   Palette: the dataviz skill's dark categorical steps in their validated order, checked against the page (#0b0b0a):
   8 slots, worst adjacent CVD dE 8.4, normal-vision dE 19.3, all >= 3:1. Profit / loss = the blue <-> red pair. */
(function (root) {
  "use strict";
  const SERIES = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"];
  const POS = "#3987e5", NEG = "#e66767";
  const H = 190, PAD = { l: 46, r: 8, t: 10, b: 22 }, STEP_MIN = 12;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const short = (v) => { const a = Math.abs(v), s = v < 0 ? "−" : ""; return a >= 10000 ? s + (Math.round(a / 100) / 10) + "k" : s + Math.round(a).toLocaleString("en-GB"); };

  // round axis ticks covering lo..hi (always including 0)
  function ticks(lo, hi, n) {
    lo = Math.min(0, lo); hi = Math.max(0, hi);
    if (hi === lo) hi = lo + 1;
    const raw = (hi - lo) / (n || 4), mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
    const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
    const t = [];
    for (let v = Math.floor(lo / step) * step; v <= hi + step * 1e-9; v += step) t.push(Math.round(v * 1e6) / 1e6);
    if (t[t.length - 1] < hi) t.push(t[t.length - 1] + step);
    return t;
  }
  // the plot frame: x step per index, y scale, hairline grid (g) and its tick labels (ya, drawn in the pinned axis strip)
  function frame(n, width, lo, hi) {
    const step = Math.max(STEP_MIN, (width - PAD.l - PAD.r) / Math.max(1, n)), W = Math.max(width, PAD.l + PAD.r + step * n);
    const T = ticks(lo, hi), y0 = T[0], y1 = T[T.length - 1], ph = H - PAD.t - PAD.b;
    const y = (v) => PAD.t + ph - ((v - y0) / (y1 - y0)) * ph;
    let g = "", ya = "";
    for (const t of T) { g += `<line class="cg${t === 0 ? " z" : ""}" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(t)}" y2="${y(t)}"/>`; ya += `<text class="cy" x="${PAD.l - 6}" y="${y(t) + 4}">${short(t)}</text>`; }
    return { step, W, y, g, ya, x: (i) => PAD.l + i * step };
  }
  function xLabels(F, labels) {
    const k = Math.ceil(30 / F.step);
    return labels.map((l, i) => ((labels.length - 1 - i) % k ? "" : `<text class="cx" x="${F.x(i) + F.step / 2}" y="${H - 6}">${esc(l)}</text>`)).join("");
  }
  // a bar from the baseline b to the data end e, 4 px round at the data end only (square on the baseline)
  function bar(x, w, b, e, fill) {
    const h = Math.abs(e - b);
    if (h < 0.5) return "";
    const r = Math.min(4, w / 2, h), up = e < b;
    const d = up ? `M${x},${b}V${e + r}Q${x},${e} ${x + r},${e}H${x + w - r}Q${x + w},${e} ${x + w},${e + r}V${b}Z`
      : `M${x},${b}V${e - r}Q${x},${e} ${x + r},${e}H${x + w - r}Q${x + w},${e} ${x + w},${e - r}V${b}Z`;
    return `<path d="${d}" fill="${fill}"/>`;
  }
  const hits = (F, n) => Array.from({ length: n }, (_, i) => `<rect class="hit" data-i="${i}" x="${F.x(i)}" y="0" width="${F.step}" height="${H}"/>`).join("");
  /* y axis = its own strip, sticky at the scroll box's left edge so the readings stay in view while the plot scrolls
     under it; the plot svg keeps the PAD.l gap and slides back under the strip (margin-left -PAD.l, CSS .cyax) */
  const svg = (F, body, label) => `<svg class="cyax" width="${PAD.l}" height="${H}" viewBox="0 0 ${PAD.l} ${H}" aria-hidden="true">${F.ya}</svg>`
    + `<svg class="cv" width="${F.W}" height="${H}" viewBox="0 0 ${F.W} ${H}" role="img" aria-label="${esc(label || "")}">${F.g}${body}</svg>`;

  /* bars: labels[i]; series [{color, values[]}] stacked (positives up, negatives down, 2 px gap between segments);
     signed = one series coloured by its sign (profit blue, loss red) */
  function bars(o, width) {
    const n = o.labels.length, S = o.series;
    let lo = 0, hi = 0;
    for (let i = 0; i < n; i++) {
      let p = 0, q = 0;
      for (const s of S) { const v = s.values[i] || 0; if (v > 0) p += v; else q += v; }
      hi = Math.max(hi, p); lo = Math.min(lo, q);
    }
    const F = frame(n, width, lo, hi), w = Math.max(2, Math.min(28, F.step - 2));
    let body = "";
    for (let i = 0; i < n; i++) {
      const x = F.x(i) + (F.step - w) / 2;
      for (const sign of [1, -1]) {
        const segs = S.map((s) => ({ s, v: s.values[i] || 0 })).filter((z) => z.v * sign > 0);
        let acc = 0;
        segs.forEach((z, k) => {
          let a = F.y(acc), e = F.y(acc += z.v);
          const last = k === segs.length - 1, fill = o.signed ? (z.v < 0 ? NEG : POS) : z.s.color;
          if (k) a -= sign; // 1 px gap after the segment below ...
          if (!last) e += sign; // ... and 1 px before the next: 2 px of surface between fills
          if (last) body += bar(x, w, a, e, fill);
          else if ((e - a) * -sign > 0.5) body += `<rect x="${x}" y="${Math.min(a, e)}" width="${w}" height="${Math.abs(e - a)}" fill="${fill}"/>`;
        });
      }
    }
    return svg(F, body + xLabels(F, o.labels) + hits(F, n), o.label);
  }

  // line: one series, 2 px, with a crosshair + dot moved by the tooltip handler (data-cx / data-cy on each hit target)
  function line(o, width) {
    const n = o.labels.length, v = o.values;
    const F = frame(n, width, Math.min(...v), Math.max(...v)), cx = (i) => F.x(i) + F.step / 2;
    const pts = v.map((y, i) => `${cx(i)},${F.y(y)}`).join(" ");
    const marks = n <= 1 ? `<circle cx="${cx(0)}" cy="${F.y(v[0])}" r="4" fill="${POS}"/>` : `<polyline points="${pts}" fill="none" stroke="${POS}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    const H2 = Array.from({ length: n }, (_, i) => `<rect class="hit" data-i="${i}" data-cx="${cx(i)}" data-cy="${F.y(v[i])}" x="${F.x(i)}" y="0" width="${F.step}" height="${H}"/>`).join("");
    const xh = `<line class="xh" x1="0" x2="0" y1="${PAD.t}" y2="${H - PAD.b}" visibility="hidden"/><circle class="xd" r="4" fill="${POS}" visibility="hidden"/>`;
    return svg(F, marks + xLabels(F, o.labels) + xh + H2, o.label);
  }

  /* horizontal bars (HTML): rows [{name, sub, value, attr}], each bar = its share of the largest |value| shown; when any
     value is negative the track splits at a centre zero line (loss left, profit right) */
  function hbars(rows, fmt) {
    const max = Math.max(1, ...rows.map((r) => Math.abs(r.value))), split = rows.some((r) => r.value < 0);
    return `<ul class="hb">${rows.map((r) => {
      const pct = (Math.abs(r.value) / max) * (split ? 50 : 100), left = split ? (r.value < 0 ? 50 - pct : 50) : 0;
      return `<li ${r.attr || ""}><div class="hbn"><div class="nm">${r.name}</div>${r.sub ? `<div class="sub">${r.sub}</div>` : ""}</div>`
        + `<div class="hbt${split ? " split" : ""}"><i class="${r.value < 0 ? "n" : ""}" style="left:${left}%;width:${pct}%;background:${r.value < 0 ? NEG : POS}"></i></div>`
        + `<div class="val ${r.value < 0 ? "bad" : r.value > 0 ? "ok" : "dim"}">${fmt(r.value)}</div></li>`;
    }).join("")}</ul>`;
  }

  const api = { SERIES, POS, NEG, ticks, bars, line, hbars };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ALC = api;
})(typeof window !== "undefined" ? window : globalThis);
