/* Lapidary Codex — phase 1 (D-016): Minerals (COD-1..5), Buying (BUY-1..3), Selling (SEL-1..5), Jewellery (JWL-1..3), Faceting (PRC-6).
   Data: window.AL from data/data.js (tools/build_data.py). Live math only in formulas.js (window.ALF). */
(function () {
  "use strict";
  const D = window.AL, F = window.ALF;
  const $ = (q, el) => (el || document).querySelector(q);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const by = (arr, k) => Object.fromEntries(arr.map((x) => [x[k], x]));
  const MIN = by(D.minerals, "id"), ORE = by(D.ores, "id"), FAM = by(D.families, "id"), SELL = by(D.sellers, "id");
  const EFF = by(D.effects, "attribute"), LIC = by(D.licences, "level"), CUST = by(D.selling.customers, "id");
  const REF = D.refGem;
  // url() inside a custom property resolves against the stylesheet that uses it, so pass absolute URLs
  const abs = (p) => new URL(p, location.href).href;
  const root = document.documentElement.style;
  root.setProperty("--ui-frame", `url("${abs(D.ui.frame)}")`);
  root.setProperty("--ui-button", `url("${abs(D.ui.button)}")`);
  root.setProperty("--ui-deco", `url("${abs(D.ui.deco)}")`);

  /* ---------------------------------------------------------------- state (BUY-3 licences, loadout) */
  const KEY = "al-codex-v1";
  const blankSlots = () => D.slots.map(() => ({ gem: "", power: REF.power }));
  let st = { lic: D.licences.map(() => true), order: "codex", kind: "gem", buyMode: "mineral", buyMineral: "", torchOre: "", sellMode: "customers", sellOre: "", fold: {}, jwMode: "effects", slots: blankSlots(), J: 1, fc: {} };
  try { Object.assign(st, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) { /* fresh */ }
  if (!st.fold || typeof st.fold !== "object") st.fold = {};
  if (!Array.isArray(st.slots) || st.slots.length !== D.slots.length) st.slots = blankSlots();
  st.fc = Object.assign({ mineral: "", weight: 60, damage: 5, quality: "Fine", purity: 100, quick: 0, cut: REF.cut, score: 90, keep: 50 }, st.fc);
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* private mode */ } };
  const licOn = (l) => l == null || !!st.lic[l - 1];

  /* ---------------------------------------------------------------- format helpers */
  const ROLE = { gem: "Gem", waste: "Waste rock", decoy: "Decoy", metal: "Metal", valuable: "Sold as ore" };
  const n0 = (v) => Math.round(v).toLocaleString("en-GB");
  const trim = (v, d) => (+v.toFixed(d)).toString();
  const pct = (v) => (v == null ? "–" : (v * 100 < 1 && v > 0 ? trim(v * 100, 2) : v * 100 < 10 ? trim(v * 100, 1) : trim(v * 100, 0)) + "%");
  function fmtEff(op, v) {
    if (op === "Multiply") return "×" + trim(v, 3);
    if (op === "Divide") return "÷" + trim(v, 3);
    if (op === "Subtract") return "−" + trim(v, 3);
    return (v >= 0 ? "+" : "−") + trim(Math.abs(v), 3);
  }
  const licShort = (l) => (LIC[l] ? LIC[l].name.replace(/ Licen[cs]e$/, "") : "");
  function licBadge(l) {
    if (!l || !LIC[l]) return `<span class="lb dim">not sold</span>`;
    const L = LIC[l];
    return `<span class="lb" style="--lc:${L.color}" title="${esc(L.name)}"><b>◆ ${esc(licShort(l))}</b></span>`;
  }
  function tint(hex) {
    const n = parseInt((hex || "#cccccc").slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return lum < 0.28 ? "#8d857c" : hex;
  }
  const gi = (m, cls) => `<i class="gi${cls ? " " + cls : ""}" style="--m:url('${abs(FAM[m.family].icon)}');--c:${tint(m.color)}" aria-hidden="true"></i>`;
  const mname = (id) => (MIN[id] ? MIN[id].name : id);
  /* collapsible block (BUY-7): open state kept per key in st.fold, so a re-render keeps what the user opened */
  const fold = (key, cls, head, body) => `<details class="fold ${cls}" data-fold="${esc(key)}"${st.fold[key] ? " open" : ""}><summary>${head}<i class="chev" aria-hidden="true"></i></summary><div class="foldb">${body}</div></details>`;
  const gemTag = (id) => (MIN[id] ? `${gi(MIN[id], "in")}${esc(MIN[id].name)}` : esc(id));
  const mlink = (id) => (MIN[id] ? `<a class="link" href="#/m/${encodeURIComponent(id)}" data-open="m:${esc(id)}">${esc(MIN[id].name)}</a>` : esc(id));
  const olink = (id) => `<a class="link" href="#/o/${encodeURIComponent(id)}" data-open="o:${esc(id)}">${esc(ORE[id].name)}</a>`;
  const est = (title) => `<span class="est" title="${esc(title || "Rests on a likely code reading")}">est.</span>`;
  /* gem size inside a stone (BUY-4, D-021): typical piece weight and its rough value (Common, clean, unquickened) */
  const pieceVal = (id, w) => (MIN[id] && w ? F.oreValue(D.calc, { weight: w, price: MIN[id].price, purity: 1, damage: 0, trade: 1, corrupted: 0, quickened: 0 }) : 0);
  const sizeEstMark = (x) => (x && x.sizeEst ? est("Rock layer: volume estimated from the layer's radius; the noise that shapes it is not decoded") : "");
  const pieceTxt = (x) => (x && x.avgPiece ? `${n0(x.avgPiece)} g${sizeEstMark(x)}` : "–");
  /* ranges (BUY-5): placed gems carry decoded min / max; rock layers stay one estimate */
  const rangeTxt = (x) => (!x || !x.avgPiece ? "–" : x.sizeEst || x.minPiece == null || x.minPiece === x.maxPiece ? pieceTxt(x)
    : `${n0(x.avgPiece)} g<div class="small dim">${n0(x.minPiece)}–${n0(x.maxPiece)}</div>`);
  const countTxt = (x) => (x.minCount == null || x.sizeEst ? "" : x.minCount === x.maxCount ? `×${x.maxCount}` : `×${x.minCount}–${x.maxCount}`);
  const topLic = () => { for (let i = st.lic.length; i > 0; i--) if (st.lic[i - 1]) return i; return 1; };
  /* a supply line at your highest licence: abundance cost scale and quality odds (BUY-5) */
  const lineAt = (o, s) => { const b = (s.byLicence || []).find((x) => x[0] === topLic()); return b ? { cost: b[1], q: b[2] } : { cost: 1, q: o.quality }; };
  /* Torch (BUY-6): the glow colour and the game's colour name; colourless rocks never glow */
  const swatch = (m) => (m && m.torchVisible ? `<i class="sw" style="background:${m.torchHex};color:${m.torchHex}"></i>` : "");
  const torchTxt = (id) => { const m = MIN[id]; return !m || m.shade == null ? "–" : m.torchVisible ? `${swatch(m)}${esc(m.shade)}` : `<span class="dim">no glow</span>`; };
  const bar = (v, max) => `<div class="bar"><i style="width:${max > 0 ? Math.max(2, (100 * v) / max).toFixed(1) : 0}%"></i></div>`;
  function evBox(list) {
    const seen = new Set(), items = [];
    for (const e of list.flat().filter(Boolean)) {
      const k = e.doc + e.anchor;
      if (seen.has(k)) continue;
      seen.add(k);
      items.push(`<li>${esc(e.doc)}${e.section ? " § " + esc(e.section) : ""} — <code>${esc(e.anchor)}</code> (${esc(e.conf)})</li>`);
    }
    return items.length ? `<details class="ev"><summary>Show evidence</summary><ul>${items.join("")}</ul></details>` : "";
  }
  function licSummary() {
    const on = st.lic.map((v, i) => (v ? i + 1 : 0)).filter(Boolean);
    if (on.length === st.lic.length) return "All licences";
    if (!on.length) return "No licences";
    const prefix = on.every((l, i) => l === i + 1);
    return prefix ? "Up to " + licShort(on[on.length - 1]) : on.length + " licences on";
  }

  /* ---------------------------------------------------------------- overlay stack with layer-aware Back (UI-1) */
  const ovRoot = $("#overlay-root");
  const stack = [];
  function openOv(layer, url) {
    stack.push(layer);
    history.pushState({ ov: stack.length }, "", url || location.hash);
    drawOv();
  }
  const closeOv = () => { if (stack.length) history.back(); };
  const closeAll = () => { if (stack.length) history.go(-stack.length); };
  addEventListener("popstate", () => {
    const want = (history.state || {}).ov || 0;
    if (stack.length && want !== stack.length) {
      while (stack.length > want) stack.pop();
      drawOv();
      if (!stack.length) render();
      return;
    }
    if (!stack.length) route();
  });
  function drawOv(keep) {
    if (!stack.length) {
      ovRoot.classList.add("hidden"); ovRoot.innerHTML = ""; ovRoot.setAttribute("aria-hidden", "true");
      document.body.style.overflow = "";
      document.body.classList.remove("ov-open");
      return;
    }
    const top = stack[stack.length - 1];
    const prev = keep ? ($(".ovb", ovRoot) || {}).scrollTop || 0 : top.scroll || 0;
    ovRoot.innerHTML = `<div class="ov" role="dialog" aria-modal="true"><div class="ovh">${stack.length > 1 ? `<button class="btn" data-act="back">‹ Back</button>` : ""}<h2>${top.title}</h2><button class="btn" data-act="close" aria-label="Close">✕</button></div><div class="ovb">${top.render()}</div></div>`;
    ovRoot.classList.remove("hidden"); ovRoot.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    document.body.classList.add("ov-open");
    const b = $(".ovb", ovRoot);
    b.scrollTop = prev;
    b.addEventListener("scroll", () => { top.scroll = b.scrollTop; }, { passive: true });
    if (top.bind) top.bind(b);
  }
  ovRoot.addEventListener("click", (e) => {
    if (e.target === ovRoot) { closeAll(); return; }
    const a = e.target.closest("[data-act]");
    if (a && a.dataset.act === "back") closeOv();
    if (a && a.dataset.act === "close") closeAll();
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && stack.length) closeOv(); });
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-open]");
    if (!a) return;
    e.preventDefault();
    const [k, id] = a.dataset.open.split(/:(.*)/s);
    openCard(k, id);
  });
  function openCard(k, id) {
    const make = { m: mineralCard, o: oreCard, s: sellerCard, e: effectCard, c: customerCard }[k];
    if (!make) return;
    const layer = make(id);
    if (layer) openOv(layer, `#/${k}/${encodeURIComponent(id)}`);
  }

  /* ---------------------------------------------------------------- router + tabs (scroll kept per tab, A-no-scroll-reset) */
  const main = $("#main");
  let tab = "minerals";
  const scrollMem = {};
  function route() {
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ""));
    const [a, b] = h.split(/\/(.*)/s);
    if (["m", "o", "s", "e", "c"].includes(a) && b) {
      const base = a === "s" || a === "o" ? "buy" : a === "e" ? "jewellery" : a === "c" ? "sell" : "minerals";
      history.replaceState(null, "", "#/" + base);
      setTab(base);
      openCard(a, b);
      return;
    }
    setTab(["minerals", "buy", "sell", "jewellery", "cut"].includes(a) ? a : "minerals");
  }
  function setTab(t) {
    if (t !== tab) scrollMem[tab] = scrollY;
    const changed = t !== tab;
    tab = t;
    document.querySelectorAll("#tabs a").forEach((x) => x.classList.toggle("on", x.dataset.tab === t));
    render();
    if (changed) scrollTo(0, scrollMem[t] || 0);
  }
  function render() {
    $("#lic").textContent = licSummary();
    main.innerHTML = (tab === "buy" ? viewBuy() : tab === "sell" ? viewSell() : tab === "jewellery" ? viewJewellery() : tab === "cut" ? viewCut() : viewMinerals())
      + `<footer class="foot">Data from game build ${esc(D.gameBuild)} · numbers from the game's own code and tables</footer>`;
  }

  /* ---------------------------------------------------------------- Minerals (COD-1) */
  const ORDERS = [["codex", "Codex families"], ["az", "A–Z"], ["value", "Value"], ["rank", "Gem rank"], ["allure", "Allure"], ["hardness", "Hardness"], ["toughness", "Toughness"]];
  const KINDS = [["gem", "Gems"], ["waste", "Waste rock"], ["other", "Metals and other"], ["all", "Everything"]];
  const kindOf = (m) => (m.role === "gem" ? "gem" : m.role === "waste" || m.role === "decoy" ? "waste" : "other");
  const refVal = (m) => (m.refGem ? m.refGem.value : 0);
  function viewMinerals() {
    const list = D.minerals.filter((m) => st.kind === "all" || kindOf(m) === st.kind);
    const field = { value: ["Value", refVal], rank: ["Gem rank", (m) => m.gemRank || 0], allure: ["Allure", (m) => (m.refGem ? m.refGem.allure : 0)],
      hardness: ["Hardness", (m) => m.hardness], toughness: ["Toughness", (m) => m.toughness] }[st.order] || (st.kind === "gem" ? ["Value", refVal] : null);
    const sorters = {
      codex: (a, b) => FAM[a.family].order - FAM[b.family].order || a.order - b.order,
      az: (a, b) => a.name.localeCompare(b.name),
    };
    const sorted = list.slice().sort(sorters[st.order] || ((a, b) => field[1](b) - field[1](a) || a.name.localeCompare(b.name)));
    const max = field ? Math.max(0, ...sorted.map(field[1])) : 0;
    const row = (m) => {
      const v = field ? field[1](m) : null;
      const valTxt = !field ? `<span class="dim small">${ROLE[m.role]}</span>`
        : field[0] === "Value" ? (v ? n0(v) : `<span class="dim small">${ROLE[m.role]}</span>`) : trim(v, 2);
      const sub = [st.order === "codex" ? ROLE[m.role] : FAM[m.family].name, m.effects ? m.effects.map((e) => e.name).join(", ") : ""].filter(Boolean).join(" · ");
      return `<li class="row${licOn(m.firstLicence) ? "" : " off"}" data-open="m:${esc(m.id)}">${gi(m)}<div style="min-width:0"><div class="nm">${esc(m.name)}</div><div class="sub">${esc(sub)}</div></div>`
        + `<div class="val">${valTxt}${field && v ? bar(v, max) : ""}<div class="small">${licBadge(m.firstLicence)}</div></div></li>`;
    };
    let body = "";
    if (st.order === "codex") {
      for (const f of D.families) {
        const g = sorted.filter((m) => m.family === f.id);
        if (!g.length) continue;
        body += `<div class="grp">${f.icon ? `<img src="${f.icon}" alt="">` : ""}${esc(f.name)}</div><ul class="rows">${g.map(row).join("")}</ul>`;
      }
    } else body = `<ul class="rows">${sorted.map(row).join("")}</ul>`;
    return `<div class="ctl"><label>Order<select data-set="order">${ORDERS.map(([k, n]) => `<option value="${k}"${st.order === k ? " selected" : ""}>${n}</option>`).join("")}</select></label>`
      + `<label>Show<select data-set="kind">${KINDS.map(([k, n]) => `<option value="${k}"${st.kind === k ? " selected" : ""}>${n}</option>`).join("")}</select></label></div>`
      + (field && field[0] === "Value" ? `<p class="dim small" style="margin:0 0 6px">Value = a reference gem: ${REF.weight} g kept, ${REF.quality}, ${esc(REF.cutName)}, score ${REF.score}.</p>` : "")
      + body;
  }

  /* ---------------------------------------------------------------- Mineral card (COD-2..4) */
  const HEAT = { SetToughness: (v) => `toughness becomes ${v}`, SetHardness: (v) => `hardness becomes ${v}`, Disintegrate: (v) => `crumbles (${pct(v)} per step)`,
    SetPhysicalEfficiency: (v) => `chisel efficiency ×${v}`, Transform: (v, t) => `turns into ${mname(t)}`, Melt: () => "melts" };
  function mineralCard(id) {
    const m = MIN[id];
    if (!m) return null;
    const f = FAM[m.family];
    const render = () => {
      let h = `<div class="hero">${gi(m)}<div><div class="fam">${esc(f.name)} · ${ROLE[m.role]}</div>${m.description ? `<p class="lead">${esc(m.description)}</p>` : ""}</div></div>`;
      if (m.notes && m.notes.length) h += `<div class="win"><div class="title">Where it fits</div><ul class="notes">${m.notes.map((n) => `<li class="${n.kind}">${esc(n.text)}</li>`).join("")}</ul></div>`;
      h += `<div class="win"><div class="title">Basics</div><table class="kv">`
        + `<tr><td>Hardness</td><td class="n">${m.hardness}</td></tr><tr><td>Toughness</td><td class="n">${m.toughness}</td></tr>`
        + (m.role === "gem" ? `<tr><td>Gem rank</td><td class="n">${m.gemRank}</td></tr>` : "")
        + `<tr><td>Price factor</td><td class="n">${m.price}</td></tr>`
        + `<tr><td>Torch shows</td><td class="n">${torchTxt(m.id)}</td></tr>`
        + `<tr><td>Quality tiers</td><td class="n">${m.qualityEnabled ? "Yes" : "No"}</td></tr><tr><td>Can be faceted</td><td class="n">${m.facetable ? "Yes" : "No"}</td></tr>`
        + `<tr><td>First sold at</td><td class="n">${licBadge(m.firstLicence)}${m.firstChance ? ` <span class="dim small">${pct(m.firstChance)} of stones</span>` : ""}</td></tr></table>`
        + (m.heat.length ? `<h3>Heat</h3><table class="kv">${m.heat.map((x) => `<tr><td>${x.tempF}°F</td><td>${(HEAT[x.effect] || ((v) => x.effect + " " + v))(x.value, x.target)}</td></tr>`).join("")}</table>` : "")
        + evBox([m.ev]) + `</div>`;
      if (m.effects) {
        h += `<div class="win"><div class="title">Jewellery effect</div><table class="kv"><tr><th>Effect</th><th class="n">Base</th><th class="n">Worn*</th><th class="n">Rank</th></tr>`
          + m.effects.map((e) => `<tr><td><a class="link" href="#/e/${e.attribute}" data-open="e:${e.attribute}">${esc(e.name)}</a>${e.beneficial ? "" : ` <span class="bad small">drawback</span>`}</td><td class="n">${fmtEff(e.op, e.value)}</td><td class="n">${fmtEff(e.op, e.ref)}</td><td class="n">${e.rank} of ${e.of}</td></tr>`).join("")
          + `</table><p class="dim small">*Worn by the reference gem (gem power ${REF.power}). Gem power comes from weight, purity, quality, cut and score, not the mineral; a piece of jewellery takes its effect from its single strongest gem.</p>${evBox([m.effectsEv])}</div>`;
      }
      if (m.refGem) {
        h += `<div class="win"><div class="title">On display</div><table class="kv"><tr><td>Reference gem value</td><td class="n">${n0(m.refGem.value)}</td></tr>`
          + `<tr><td>Shop Allure on display</td><td class="n">${m.refGem.allure}${est("Allure = round(12 × ln(1 + value / 100)); the ln reading is likely")}</td></tr>`
          + `<tr><td>Price rank among gems</td><td class="n">${m.valueRank} of ${D.minerals.filter((x) => x.role === "gem").length}</td></tr></table>`
          + `<p class="dim small">Reference gem: ${REF.weight} g kept, purity ${REF.purity}, ${pct(REF.damage)} broken, ${REF.quality}, ${esc(REF.cutName)}, score ${REF.score}. Value grows with weight^1.3.</p>${evBox([m.refGem.ev])}</div>`;
      }
      if (m.role === "gem" || m.role === "valuable" || m.role === "metal") h += safeBlock(m);
      h += buyBlock(m);
      h += sellToBlock(m);
      h += fragBlock(m);
      return h;
    };
    return { title: esc(m.name), render };
  }
  function safeBlock(m) {
    const s = m.safe, x = m.extraction;
    const hOK = s.hardnessMax >= 1, tOK = s.toughnessMax >= 1;
    const parts = [hOK ? `<b>hardness ≤ ${s.hardnessMax}</b>` : "", tOK ? `<b>toughness ≤ ${s.toughnessMax}</b>` : ""].filter(Boolean);
    const lead = parts.length
      ? `Any setting with ${parts.join(" or ")} leaves it untouched: a tool 2 levels below the gem on either rating does no damage.`
      : `No tool setting leaves it untouched (hardness ${m.hardness}, toughness ${m.toughness}): free it from a rock it outranks and chisel with care.`;
    const seen = new Set();
    const tools = s.byTool.filter((t) => { const k = t.toolName + t.safe + t.hardness + t.toughness; if (seen.has(k)) return false; seen.add(k); return true; });
    let h = `<div class="win"><div class="title">Safe extraction</div><p>${lead}</p><table class="kv"><tr><th>Tool</th><th class="n">Safe settings</th></tr>`
      + tools.map((t) => `<tr><td>${esc(t.toolName)}${t.mode.includes("mode") ? ` <span class="dim small">${esc(t.mode)}</span>` : ""}</td><td class="n">${t.safe === "all" ? `<span class="ok">Any</span>` : t.safe === "none" ? `<span class="bad">None</span>` : `<span class="warn">Up to H${t.hardness} T${t.toughness}</span>`}</td></tr>`).join("")
      + `</table>`;
    if (x) {
      h += `<h3>Best waste rock</h3><p class="small dim">${x.clean} rocks let it come out clean, ${x.reduced} with some breakage, ${x.cannot} cannot free it.</p>`;
      if (x.best.length) h += `<table class="kv"><tr><th>Rock</th><th>Best setting</th><th class="n">Rock cut</th></tr>${x.best.map((b) => `<tr><td>${mlink(b.rock)}</td><td>${esc(b.tool)} H${b.hardness} T${b.toughness}</td><td class="n">${pct(b.wasteCut)}</td></tr>`).join("")}</table>`;
      const avoid = x.avoid.filter((a) => a.verdict !== "immune");
      if (avoid.length) h += `<h3>Rocks to avoid</h3><table class="kv">${avoid.map((a) => `<tr><td>${mlink(a.rock)}</td><td class="n ${a.verdict === "uncuttable" ? "bad" : "warn"}">${a.verdict === "uncuttable" ? "Cannot free" : "Some breakage"}</td></tr>`).join("")}</table>`;
      h += `<p class="dim small">Best = a clean rock with the highest cut rate on the rock, among the rocks it most often sits in.</p>`;
    }
    return h + evBox([s.ev, x && x.ev]) + `</div>`;
  }
  function buyBlock(m) {
    if (!m.sources.length) return "";
    const rows = m.sources.slice(0, 6).map((s) => {
      const o = ORE[s.ore];
      return `<tr class="${licOn(o.firstLicence) ? "" : "dim"}"><td>${olink(o.id)}<div class="small dim">${esc(sellersOf(o).join(", "))}</div></td><td class="n">${pct(s.chance)}</td><td class="n">${rangeTxt(s)}</td><td class="n">${licBadge(o.firstLicence)}</td></tr>`;
    }).join("");
    return `<div class="win"><div class="title">Where to buy</div><table class="kv"><tr><th>Stone</th><th class="n">Holds it</th><th class="n">Piece</th><th class="n">From</th></tr>${rows}</table>`
      + `<p class="dim small">Piece = typical weight of one ${esc(m.name)} in that stone.</p>${evBox([D.ev.size])}`
      + (m.sources.length > 6 || true ? `<p><a class="link" href="#/buy" data-buy="${esc(m.id)}">Show all ${m.sources.length} stones in Buying</a></p>` : "") + `</div>`;
  }
  function sellersOf(o) {
    return [...new Set(o.soldBy.map((s) => s.merchantName || s.merchant))].concat(o.auction.length ? ["Auction"] : []);
  }
  function fragBlock(m) {
    const f = FAM[m.family];
    if (!f.uses.length) return "";
    const kinds = {};
    for (const u of f.uses) (kinds[u.kind] = kinds[u.kind] || []).push(u);
    return `<div class="win"><div class="title">Fragments</div><p>Chiselled or cut-away pieces are collected as <b>${esc(f.fragment || f.name)}</b>${f.fragmentText ? ` — <span class="dim">${esc(f.fragmentText)}</span>` : ""}.</p><table class="kv">`
      + Object.entries(kinds).map(([k, us]) => `<tr><td>${esc(k[0].toUpperCase() + k.slice(1))}</td><td class="small">${us.slice(0, 4).map((u) => esc(u.name) + (u.count ? ` <span class="dim">×${n0(u.count)}</span>` : "")).join(", ")}${us.length > 4 ? ` <span class="dim">and ${us.length - 4} more</span>` : ""}</td></tr>`).join("")
      + `</table></div>`;
  }

  /* ---------------------------------------------------------------- stone / seller / effect cards */
  function oreCard(id) {
    const o = ORE[id];
    if (!o) return null;
    const render = () => {
      const gems = o.minerals.filter((x) => x.layer === "gem").sort((a, b) => b.chance - a.chance);
      const hosts = o.minerals.filter((x) => x.layer === "host").sort((a, b) => b.chance - a.chance);
      const gmax = Math.max(0, ...gems.map((g) => g.chance));
      let h = o.nameBuilt ? `<p class="dim small">The game has no English name for this stone; the name is built from its main gem. Game name: ${esc(o.nameSource)}</p>` : "";
      const S = o.stone;
      h += `<div class="win"><div class="title">Stone</div><table class="kv">`
        + (S && S.rockEst ? `<tr><td>Stone body</td><td class="n">≈ ${n0(S.rockEst)} g${est("Volume of the rock's base radius. The surface noise that gives each stone its shape is not decoded yet, so there is no min / max")}</td></tr>` : "")
        + (S && S.placedMax ? `<tr><td>Placed gems, all together</td><td class="n">${n0(S.placedAvg)} g<div class="small dim">${n0(S.placedMin)}–${n0(S.placedMax)}</div></td></tr>` : "")
        + `<tr><td>Relic chance</td><td class="n">${pct(o.relicChance)}</td></tr><tr><td>Quickening chance</td><td class="n">${pct(o.quickeningChance)}</td></tr>`
        + (o.corruptionChance ? `<tr><td>Corruption chance</td><td class="n">${pct(o.corruptionChance)}</td></tr>` : "")
        + (o.riskChance != null ? `<tr><td>Chance a gem sits in a rock it cannot leave cleanly</td><td class="n">${pct(o.riskChance)}</td></tr>` : "")
        + `</table><p class="dim small">Placed gems: average, then the smallest and largest total the game can place. Cracks already in the stone come from the rock generator, not decoded yet.</p>${evBox([D.ev.stone])}</div>`;
      const ln = o.soldBy.find((s) => licOn(s.licence)), at = ln ? lineAt(o, ln) : { q: o.quality }, tilted = at.q.some((v, i) => Math.abs(v - o.quality[i]) > 0.0005);
      const noQ = o.minerals.filter((g) => g.layer === "gem" && MIN[g.id] && !MIN[g.id].qualityEnabled).map((g) => mname(g.id));
      const qmax = Math.max(...at.q);
      h += `<div class="win"><div class="title">Quality odds</div><table class="kv"><tr><th>Tier</th><th class="n">${tilted ? "At " + esc(licShort(topLic())) : "Chance"}</th>${tilted ? `<th class="n">Base</th>` : ""}</tr>`
        + D.calc.qualities.map((q, i) => (at.q[i] || o.quality[i] ? `<tr><td>${esc(q.name)}${bar(at.q[i], qmax)}</td><td class="n">${pct(at.q[i])}</td>${tilted ? `<td class="n dim">${pct(o.quality[i])}</td>` : ""}</tr>` : "")).join("")
        + `</table><p class="dim small">Each gem and rock layer rolls its own tier.${tilted ? ` Licences above the line's own (${esc(ln.lineName || "")}) shift the odds toward Fine and better.` : ""}${noQ.length ? ` No tiers: ${esc(noQ.join(", "))}.` : ""}</p>${evBox([D.ev.quality])}</div>`;
      const vmax = Math.max(0, ...gems.map((g) => pieceVal(g.id, g.avgPiece)));
      h += `<div class="win"><div class="title">Gems inside</div><table class="kv"><tr><th>Gem</th><th class="n">Holds it</th><th class="n">Piece</th><th class="n">Rough value</th></tr>${gems.map((g) => `<tr><td>${mlink(g.id)}<div class="small">${torchTxt(g.id)}</div>${bar(g.chance, gmax)}</td><td class="n">${pct(g.chance)}</td><td class="n">${rangeTxt(g)}${countTxt(g) ? `<div class="small dim">${countTxt(g)} pcs</div>` : ""}</td><td class="n">${g.avgPiece ? n0(pieceVal(g.id, g.avgPiece)) + bar(pieceVal(g.id, g.avgPiece), vmax) : "–"}</td></tr>`).join("") || `<tr><td class="dim">None</td></tr>`}</table>`
        + `<p class="dim small">Piece = average weight of one gem, then smallest–largest; pcs = how many when the stone has it. Under each name: what the Torch shows. Rough value = one average piece sold uncut (Common, clean).</p>${evBox([D.ev.size, D.ev.torch])}`
        + `<h3>Host rock</h3><table class="kv">${hosts.map((g) => `<tr><td>${mlink(g.id)}<div class="small">${torchTxt(g.id)}</div></td><td class="n">${pct(g.chance)}</td></tr>`).join("")}</table></div>`;
      h += `<div class="win"><div class="title">Sold by</div><table class="kv">${o.soldBy.map((s) => `<tr class="${licOn(s.licence) ? "" : "dim"}"><td><a class="link" href="#/s/${encodeURIComponent(s.merchant)}" data-open="s:${esc(s.merchant)}">${esc(s.merchantName)}</a> <span class="dim small">${esc(s.lineName)}</span><div class="small dim">${pct(s.share)} of line</div></td><td class="n">${perG(o, s)}</td><td class="n">${licBadge(s.licence)}</td></tr>`).join("")}`
        + o.auction.map((a) => `<tr class="${licOn(a.min) ? "" : "dim"}"><td>Auction <span class="dim small">${esc(a.hall)}</span></td><td></td><td class="n">${licBadge(a.min)}</td></tr>`).join("") + `</table>`
        + (o.soldBy.length ? `<p class="dim small">Price per g at ${esc(licShort(topLic()))}, before shop and difficulty modifiers. A stone with a quality gem showing on its surface costs 20% more.</p>` : "") + `${evBox([o.ev, D.ev.cost])}</div>`;
      const tk = stoneTakers(o);
      if (tk) h += `<div class="win"><div class="title">Commissions it can fill</div>${tk}<p class="dim small">Chance after each customer = a random offer from them takes that mineral, as the piece's main mineral.</p></div>`;
      return h;
    };
    return { title: esc(o.name), render };
  }
  /* merchant price per g (01 § Buying an ore): cost per voxel x abundance scale x the entry's random cost factor */
  function perG(o, s) {
    const cpv = s.costPerVoxelOverride != null ? s.costPerVoxelOverride : o.costPerVoxel;
    if (!cpv) return "";
    const k = cpv * lineAt(o, s).cost, cf = s.costFactor || [], lo = k * (cf[0] != null ? cf[0] : 1), hi = k * (cf[1] != null ? cf[1] : 1);
    return `${trim(lo, 3)}${hi > lo + 1e-9 ? "–" + trim(hi, 3) : ""}<div class="small dim">per g</div>`;
  }
  function lineSizes(l) {
    const g = (l.gemSizes || []).filter((x) => MIN[x.id]);
    if (!g.length) return "";
    const vmax = Math.max(0, ...g.map((x) => pieceVal(x.id, x.avgPiece)));
    return `<table class="kv"><tr><th>Gem</th><th class="n">Piece</th><th class="n">Rough value</th></tr>${g.map((x) => `<tr><td>${gi(MIN[x.id], "in")}${mlink(x.id)} <span class="dim small">${pct(x.chance)} of stones</span></td><td class="n">${rangeTxt(x)}</td><td class="n">${n0(pieceVal(x.id, x.avgPiece))}${bar(pieceVal(x.id, x.avgPiece), vmax)}</td></tr>`).join("")}</table>`;
  }
  function lineBlock(l) {
    const smax = Math.max(0, ...l.ores.map((x) => x.share));
    const head = `<span class="lnn">${esc(l.name)}</span>${licBadge(l.licence)}<span class="dim small">${l.ores.length} stone${l.ores.length > 1 ? "s" : ""}</span>`;
    return fold("l:" + l.id, "ln" + (licOn(l.licence) ? "" : " dim"), head, `<ul class="rows">${l.ores.map((x) => {
      const o = ORE[x.ore];
      const gems = o.minerals.filter((g) => g.layer === "gem").sort((a, b) => b.chance - a.chance).slice(0, 4).map((g) => gemTag(g.id));
      return `<li class="row" data-open="o:${esc(o.id)}" style="grid-template-columns:1fr auto"><div style="min-width:0"><div class="nm">${esc(o.name)}</div><div class="sub">${gems.join(", ") || "no gems"}</div></div><div class="val">${pct(x.share)}${bar(x.share, smax)}</div></li>`;
    }).join("")}</ul>${lineSizes(l)}`);
  }
  function sellerCard(id) {
    const s = SELL[id];
    if (!s) return null;
    return { title: esc(s.name), render: () => `<div class="win"><div class="title">Supply lines</div><table class="kv">`
      + (s.goodsPerDay ? `<tr><td>Stones offered per day</td><td class="n">${s.goodsPerDay}</td></tr>` : "")
      + (s.relicAddend ? `<tr><td>Extra relic chance</td><td class="n">+${pct(s.relicAddend)}</td></tr>` : "")
      + (s.quickeningAddend ? `<tr><td>Extra quickening chance</td><td class="n">+${pct(s.quickeningAddend)}</td></tr>` : "")
      + `</table>${s.lines.map(lineBlock).join("")}<p class="dim small">Share = how often a stone of the line is this one.</p></div>` };
  }
  function effectCard(attr) {
    const e = EFF[attr];
    if (!e) return null;
    return { title: esc(e.name), render: () => {
      const gmax = Math.max(0, ...e.gems.map((g) => Math.abs(F.delta(e.op, g.ref))));
      return `<div class="win"><div class="title">Gems ranked</div><table class="kv"><tr><th>Gem</th><th class="n">Base</th><th class="n">Worn*</th><th class="n">From</th></tr>`
        + e.gems.map((g) => `<tr class="${licOn(g.firstLicence) ? "" : "dim"}"><td>${mlink(g.id)}${g.beneficial ? "" : ` <span class="bad small">drawback</span>`}${bar(Math.abs(F.delta(e.op, g.ref)), gmax)}</td><td class="n">${fmtEff(e.op, g.value)}</td><td class="n">${fmtEff(e.op, g.ref)}</td><td class="n">${licBadge(g.firstLicence)}</td></tr>`).join("")
        + `</table><p class="dim small">*Worn by the reference gem (gem power ${REF.power}).${e.lowerBetter ? " Lower is better for this attribute." : ""}${e.stackClass === "reduction" ? " Reductions from jewellery are soft-capped near 80 %." : e.stackClass === "chance" ? " Chance bonuses from jewellery combine with diminishing returns." : ""}</p>${evBox([D.ev.worn, D.ev.stack])}</div>`;
    } };
  }

  /* ---------------------------------------------------------------- Buying (BUY-1..3) */
  function viewBuy() {
    const sw = `<div class="ctl"><div class="switch">${[["mineral", "By mineral"], ["seller", "By seller"], ["torch", "Torch colours"]].map(([k, n]) => `<button data-buymode="${k}" class="${st.buyMode === k ? "on" : ""}">${n}</button>`).join("")}</div></div>`;
    return sw + (st.buyMode === "seller" ? buyBySeller() : st.buyMode === "torch" ? buyTorch() : buyByMineral());
  }
  /* Torch colours (BUY-6): colour name -> the minerals it can be, in one stone or in every stone at your licences */
  function buyTorch() {
    const open = (o) => o.soldBy.some((s) => licOn(s.licence)) || o.auction.some((a) => licOn(a.min));
    if (st.torchOre && !(ORE[st.torchOre] && open(ORE[st.torchOre]))) st.torchOre = "";
    const seen = new Set();
    const groups = D.sellers.map((s) => {
      const ids = [...new Set(s.lines.filter((l) => licOn(l.licence)).flatMap((l) => l.ores.map((x) => x.ore)))].filter((id) => !seen.has(id) && ORE[id]);
      ids.forEach((id) => seen.add(id));
      return ids.length ? `<optgroup label="${esc(s.name)}">${ids.map((id) => `<option value="${esc(id)}"${id === st.torchOre ? " selected" : ""}>${esc(ORE[id].name)}</option>`).join("")}</optgroup>` : "";
    }).join("");
    const auc = D.ores.filter((o) => !seen.has(o.id) && o.auction.some((a) => licOn(a.min)));
    const opts = `<option value="">Any stone at your licences</option>${groups}${auc.length ? `<optgroup label="Auctions">${auc.map((o) => `<option value="${esc(o.id)}"${o.id === st.torchOre ? " selected" : ""}>${esc(o.name)}</option>`).join("")}</optgroup>` : ""}`;
    const o = ORE[st.torchOre];
    const rows = [];
    if (o) for (const g of o.minerals) rows.push({ id: g.id, chance: g.chance, x: g });
    else for (const m of D.minerals) {
      const src = m.sources.filter((s) => open(ORE[s.ore]));
      if (src.length) rows.push({ id: m.id, chance: Math.max(...src.map((s) => s.chance)), n: src.length });
    }
    const glow = rows.filter((r) => MIN[r.id] && MIN[r.id].torchVisible), dark = rows.filter((r) => MIN[r.id] && !MIN[r.id].torchVisible);
    const grp = {};
    for (const r of glow) (grp[MIN[r.id].shade] = grp[MIN[r.id].shade] || []).push(r);
    const band = (sh) => Math.min(...grp[sh].map((r) => MIN[r.id].band));
    const shades = Object.keys(grp).sort((a, b) => band(a) - band(b) || a.localeCompare(b));
    const cmax = Math.max(0, ...glow.map((r) => r.chance));
    const list = shades.map((sh) => `<div class="win"><div class="title">${swatch(MIN[grp[sh][0].id])}${esc(sh)}</div><table class="kv">${grp[sh].sort((a, b) => b.chance - a.chance).map((r) => `<tr><td>${mlink(r.id)} <span class="dim small">${esc(ROLE[MIN[r.id].role])}</span>${bar(r.chance, cmax)}</td><td class="n">${pct(r.chance)}<div class="small dim">${o ? "holds it" : `best of ${r.n} stone${r.n > 1 ? "s" : ""}`}</div></td>${o ? `<td class="n">${rangeTxt(r.x)}</td>` : ""}</tr>`).join("")}</table></div>`).join("");
    return `<div class="ctl"><label>Stone<select data-set="torchOre">${opts}</select></label></div>`
      + (list || `<p>Nothing in ${o ? "this stone" : "these stones"} glows under the Torch.</p>`)
      + (dark.length ? `<p class="small"><b>Never glow:</b> ${dark.map((r) => mlink(r.id)).join(", ")}.</p>` : "")
      + `<p class="dim small">The Torch glows in the colour of the strongest coloured mineral just under the surface where you point it, and names that colour. Once a mineral is in your codex the Torch names the mineral too; until then it says "Unrecorded mineral". A small ring = only a little of it near the beam.</p>${evBox([D.ev.torch])}`;
  }
  function buyByMineral() {
    const sel = D.minerals.filter((m) => m.sources.length);
    if (!MIN[st.buyMineral] || !MIN[st.buyMineral].sources.length) st.buyMineral = (sel.find((m) => m.role === "gem") || sel[0]).id;
    const opts = D.families.map((f) => {
      const g = sel.filter((m) => m.family === f.id).sort((a, b) => a.name.localeCompare(b.name));
      return g.length ? `<optgroup label="${esc(f.name)}">${g.map((m) => `<option value="${esc(m.id)}"${m.id === st.buyMineral ? " selected" : ""}>${esc(m.name)}</option>`).join("")}</optgroup>` : "";
    }).join("");
    const m = MIN[st.buyMineral];
    const rows = [];
    for (const s of m.sources) {
      const o = ORE[s.ore];
      const where = o.soldBy.filter((x) => licOn(x.licence)).map((x) => ({ l: x.licence, t: `${x.merchantName} · ${x.lineName}` }))
        .concat(o.auction.filter((a) => licOn(a.min)).map((a) => ({ l: a.min, t: `Auction · ${a.hall}` })));
      if (where.length) rows.push({ o, s, where, l: Math.min(...where.map((w) => w.l || 99)), v: pieceVal(m.id, s.avgPiece) });
    }
    rows.sort((a, b) => b.s.chance - a.s.chance || a.l - b.l);
    const cmax = Math.max(0, ...rows.map((r) => r.s.chance));
    const list = rows.length
      ? `<ul class="rows">${rows.map((r) => `<li class="row" data-open="o:${esc(r.o.id)}" style="grid-template-columns:1fr auto"><div style="min-width:0"><div class="nm">${esc(r.o.name)}</div>${r.where.map((w) => `<div class="sub">${licBadge(w.l)} ${esc(w.t)}</div>`).join("")}</div><div class="val">${pct(r.s.chance)}${bar(r.s.chance, cmax)}<div class="small dim">holds it</div>${r.s.avgPiece ? `<div class="small">${pieceTxt(r.s)} · ${n0(r.v)}</div>` : ""}</div></li>`).join("")}</ul>`
      : `<p>No stone with ${esc(m.name)} at the licences you chose. First sold at ${licBadge(m.firstLicence)}.</p>`;
    return `<div class="ctl"><label>Mineral<select data-set="buyMineral">${opts}</select></label></div>`
      + `<p class="small"><a class="link" href="#/m/${encodeURIComponent(m.id)}" data-open="m:${esc(m.id)}">Open ${esc(m.name)} in the codex</a></p>` + list
      + `<p class="dim small">"Holds it" = chance a stone of that kind contains ${esc(m.name)} at all. Below: typical weight of one piece · its rough value (Common, clean).</p>${evBox([D.ev.size])}`;
  }
  /* By seller (BUY-7): one header per seller with the lit half of their guest sprite; supply lines fold under it */
  function buyBySeller() {
    let h = "";
    for (const s of D.sellers) {
      const lines = s.lines.filter((l) => licOn(l.licence));
      if (!lines.length) continue;
      const head = `${s.portrait ? `<img class="pt" src="${esc(s.portrait)}" alt="" loading="lazy">` : ""}<div class="selt"><div class="nm">${esc(s.name)}</div><div class="sub">${licBadge(lines[0].licence)}${lines.length > 1 ? ` – ${licBadge(lines[lines.length - 1].licence)}` : ""}</div></div>`;
      h += fold("s:" + s.id, "sel win", head, lines.map(lineBlock).join("")
        + `<p class="small"><a class="link" href="#/s/${encodeURIComponent(s.id)}" data-open="s:${esc(s.id)}">Open ${esc(s.name)}</a></p>`);
    }
    const auc = D.auctions.filter((a) => a.licences.some(licOn));
    if (auc.length) {
      h += fold("s:auctions", "sel win", `<div class="selt"><div class="nm">Auctions</div></div>`, auc.map((a) => fold("l:auc:" + a.name, "ln",
        `<span class="lnn">${esc(a.name)}</span>${a.licences.filter(licOn).map(licBadge).join(" ")}`, `<ul class="rows">${a.ores.filter((id) => ORE[id].auction.some((x) => x.hall === a.name && licOn(x.min))).map((id) => {
        const o = ORE[id];
        const gems = o.minerals.filter((g) => g.layer === "gem").sort((x, y) => y.chance - x.chance).slice(0, 4).map((g) => gemTag(g.id));
        return `<li class="row" data-open="o:${esc(id)}" style="grid-template-columns:1fr auto"><div style="min-width:0"><div class="nm">${esc(o.name)}</div><div class="sub">${gems.join(", ")}</div></div><div class="val small">${licBadge(o.auction.find((x) => x.hall === a.name).min)}</div></li>`;
      }).join("")}</ul>`)).join(""));
    }
    return h ? `<p class="small"><a class="link" href="#" data-foldall="1">Open all</a> · <a class="link" href="#" data-foldall="0">Close all</a></p>${h}` : `<p>No seller at the licences you chose.</p>`;
  }

  /* ---------------------------------------------------------------- Selling: commission customers (SEL-1..3, D-019) */
  const TYPE = { Ore: "Ore", Gem: "Cut gem", Jewelry: "Jewellery" };
  const bonus = (t) => "+" + t.shown + "%";
  const lineOn = (l) => { for (let i = l.licences[0]; i <= l.licences[1]; i++) if (licOn(i)) return true; return false; };
  const licSpan = ([lo, hi]) => licBadge(lo) + (hi >= D.licences.length ? (lo < hi ? ' <span class="dim small">and up</span>' : "") : hi > lo ? " – " + licBadge(hi) : "");
  const plus = (f) => "+" + Math.round((f - 1) * 100) + "%";
  function custSummary(c) {
    // offers from every line open at the chosen licences, each line equally likely
    const lines = c.lines.filter(lineOn);
    if (!lines.length) return null;
    const mix = new Map();
    for (const l of lines) for (const t of l.tiers) {
      const m = mix.get(t.factor) || { factor: t.factor, shown: t.shown, p: 0 };
      m.p += t.p / lines.length;
      mix.set(t.factor, m);
    }
    const all = [...mix.values()].sort((a, b) => b.factor - a.factor);
    let acc = 0;
    const mid = all.slice().reverse().find((t) => (acc += t.p) >= 0.5) || all[0];
    return { c, lines, top: all[0], mid };
  }
  // mineral -> every commission line that accepts it as the delivered piece's major mineral (SEL-4, D-020)
  const ACC = {};
  for (const c of D.selling.customers) for (const l of c.lines) for (const a of l.accepts) (ACC[a.id] = ACC[a.id] || []).push({ c, l, p: a.p, via: a.via });
  function takersOf(id) {
    const best = new Map();
    for (const x of ACC[id] || []) {
      if (!lineOn(x.l)) continue;
      const b = best.get(x.c.id);
      if (!b || x.p > b.p) best.set(x.c.id, x);
    }
    return [...best.values()].sort((a, b) => b.p - a.p);
  }
  const custLink = (c) => `<a class="link" href="#/c/${encodeURIComponent(c.id)}" data-open="c:${esc(c.id)}">${esc(c.name)}</a>`;
  function sellToBlock(m) {
    const t = takersOf(m.id);
    if (!t.length) return "";
    return `<div class="win"><div class="title">Commissions that take it</div><table class="kv"><tr><th>Customer</th><th class="n">Accepted</th><th class="n">Best</th></tr>`
      + t.map((x) => `<tr><td>${custLink(x.c)}<div class="small dim">${esc(TYPE[x.l.type])} · ${x.via.join(", ")}</div></td><td class="n">${pct(x.p)}</td><td class="n">${bonus(x.l.tiers[0])}</td></tr>`).join("")
      + `</table><p class="dim small">Accepted = chance a random offer from that customer's best line at your licences takes ${esc(m.name)}. For ore, ${esc(m.name)} must be the main mineral of the piece you hand over: chisel away rock until it has the most volume.</p></div>`;
  }
  function stoneTakers(o) {
    const gems = o.minerals.filter((g) => takersOf(g.id).length).sort((a, b) => b.chance - a.chance);
    if (!gems.length) return "";
    return `<table class="kv"><tr><th>Mineral</th><th class="n">Holds it</th><th class="n">Piece</th></tr>${gems.map((g) => `<tr><td>${mlink(g.id)}<div class="small">${takersOf(g.id).map((x) => `${custLink(x.c)} <span class="dim">${pct(x.p)}</span>`).join(" · ")}</div></td><td class="n">${pct(g.chance)}</td><td class="n">${pieceTxt(g)}</td></tr>`).join("")}</table>`;
  }
  function sellByStone() {
    const open = D.ores.filter((o) => (o.soldBy.some((x) => licOn(x.licence)) || o.auction.some((a) => licOn(a.min))) && o.minerals.some((g) => takersOf(g.id).length))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!open.length) return `<p>No stone you can buy at these licences holds a mineral a commission takes.</p>`;
    if (!open.some((o) => o.id === st.sellOre)) st.sellOre = open[0].id;
    const o = ORE[st.sellOre];
    return `<div class="ctl"><label>Stone<select data-set="sellOre">${open.map((x) => `<option value="${esc(x.id)}"${x.id === o.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label></div>`
      + `<p class="small"><a class="link" href="#/o/${encodeURIComponent(o.id)}" data-open="o:${esc(o.id)}">Open ${esc(o.name)}</a></p>`
      + `<div class="win"><div class="title">Who takes what it holds</div>${stoneTakers(o)}<p class="dim small">Holds it = chance the stone contains the mineral. After each customer: chance a random offer from them takes it. Hand it over with that mineral as the main mineral of the piece.</p>${evBox([D.selling.ev])}</div>`;
  }
  function viewSell() {
    const sw = `<div class="ctl"><div class="switch">${[["customers", "Customers"], ["stone", "By stone"]].map(([k, n]) => `<button data-sellmode="${k}" class="${st.sellMode === k ? "on" : ""}">${n}</button>`).join("")}</div></div>`;
    return sw + (st.sellMode === "stone" ? sellByStone() : sellCustomers());
  }
  function sellCustomers() {
    const rows = D.selling.customers.map(custSummary).filter(Boolean).sort((a, b) => b.mid.factor - a.mid.factor || b.top.factor - a.top.factor);
    if (!rows.length) return `<p>No customer offers commissions at the licences you chose.</p>`;
    const mmax = Math.max(...rows.map((r) => r.mid.shown)), tmax = Math.max(...rows.map((r) => r.top.shown));
    const types = (r) => [...new Set(r.lines.map((l) => TYPE[l.type]))].join(", ");
    let h = `<div class="win"><div class="title">Who pays the most</div><table class="kv"><tr><th>Customer</th><th class="n">Typical</th><th class="n">Best</th></tr>`
      + rows.map((r) => `<tr><td><a class="link" href="#/c/${encodeURIComponent(r.c.id)}" data-open="c:${esc(r.c.id)}">${esc(r.c.name)}</a><div class="small dim">${esc(types(r))}</div></td>`
        + `<td class="n">${bonus(r.mid)}${bar(r.mid.shown, mmax)}</td><td class="n">${bonus(r.top)}${bar(r.top.shown, tmax)}<div class="small dim">${pct(r.top.p)} of offers</div></td></tr>`).join("")
      + `</table><p class="dim small">Bonus = the commission's price bonus as the game shows it. Typical = the middle offer. Open a customer for every bonus they can offer and how often.</p></div>`;
    const conds = new Map();
    for (const r of rows) for (const l of r.lines) for (const c of l.conditions) if (!conds.has(c.label)) conds.set(c.label, c.factor);
    const cl = [...conds].sort((a, b) => b[1] - a[1]);
    h += `<div class="win"><div class="title">What raises the bonus</div><table class="kv">`
      + cl.map(([n, f]) => `<tr><td>${esc(n)}</td><td class="n ${f > 1 ? "" : "warn"}">${f > 1 ? plus(f) : "No bonus"}</td></tr>`).join("")
      + `</table><p class="dim small">Each commission names one mineral, family or colour pair, then may add more conditions, up to 4 in all. The bonuses multiply, then the total multiplies the item's value. "No bonus" conditions only add work.</p>${evBox([D.selling.ev])}</div>`;
    return h;
  }
  function asks(l) {
    const parts = [], many = Object.keys(l.share).length > 1;
    const sh = (k) => (many ? ` <span class="dim small">${pct(l.share[k])}</span>` : "");
    if (l.share.Mineral_AnyOf != null && l.exact.length) parts.push(`${l.exact.length > 1 ? "One of " : ""}${l.exact.map(mlink).join(", ")}${sh("Mineral_AnyOf")}`);
    if (l.share.Mineral_Type != null && l.families.length) parts.push(`Any ${l.families.map((f) => esc(FAM[f] ? FAM[f].name : f)).join(" or ")}${sh("Mineral_Type")}`);
    if (l.share.Mineral_Color != null && l.colors.length) parts.push(`A colour pair from ${esc(l.colors.join(", "))}${sh("Mineral_Color")}`);
    return parts.map((x) => `<div class="small">${x}</div>`).join("");
  }
  function acceptList(l) {
    const amax = Math.max(...l.accepts.map((a) => a.p));
    return `<details class="acc"><summary class="small">Show the ${l.accepts.length} mineral${l.accepts.length > 1 ? "s" : ""} it can ask for</summary><table class="kv">`
      + l.accepts.map((a) => {
        const m = MIN[a.id];
        return `<tr class="${m && licOn(m.firstLicence) ? "" : "dim"}"><td>${mlink(a.id)} <span class="dim small">${a.via.join(", ")}</span>${bar(a.p, amax)}</td><td class="n">${pct(a.p)}</td><td class="n">${licBadge(m && m.firstLicence)}</td></tr>`;
      }).join("") + `</table><p class="dim small">Chance a random offer from this line takes the mineral; licence = where a stone holding it is first sold.</p></details>`;
  }
  function customerCard(id) {
    const c = CUST[id];
    if (!c) return null;
    const render = () => {
      const on = c.lines.filter(lineOn), lines = on.length ? on : c.lines;
      let h = on.length ? "" : `<p class="dim">No commissions from ${esc(c.name)} at the licences you chose; showing all.</p>`;
      const groups = new Map();
      for (const l of lines) {
        const k = l.type + "|" + l.tiers.map((t) => t.factor + ":" + t.p).join(",");
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(l);
      }
      for (const g of groups.values()) {
        const l0 = g[0], pmax = Math.max(...l0.tiers.map((t) => t.p));
        const pays = l0.conditions.filter((x) => x.factor > 1), free = l0.conditions.filter((x) => x.factor <= 1);
        h += `<div class="win"><div class="title">${esc(TYPE[l0.type])} commissions</div>`
          + g.map((l) => `<div class="cline"><div>${licSpan(l.licences)}</div>${asks(l)}${l.scenario ? `<div class="small dim"><i>“${esc(l.scenario)}”</i></div>` : ""}${acceptList(l)}</div>`).join("")
          + `<table class="kv"><tr><th>Bonus</th><th class="n">Chance</th><th class="n">This or better</th></tr>`
          + l0.tiers.map((t, i) => `<tr><td>${bonus(t)}${i === 0 ? ' <span class="dim small">best</span>' : t.factor === l0.median ? ' <span class="dim small">typical</span>' : ""}</td><td class="n">${pct(t.p)}${bar(t.p, pmax)}</td><td class="n">${pct(t.atLeast)}</td></tr>`).join("")
          + `</table><p class="small">${pays.map((x) => `${esc(x.label)} ${plus(x.factor)}`).join(" · ")}`
          + (free.length ? `<br><span class="warn">No bonus:</span> ${free.map((x) => esc(x.label)).join(", ")}` : "") + `</p>`
          + (l0.multiplier !== 1 ? `<p class="small">${esc(c.name)} raises the bonus part by ×${l0.multiplier}.</p>` : "")
          + `<table class="kv"><tr><td>Time to deliver</td><td class="n">${Array.isArray(l0.days) ? l0.days.join("–") : l0.days} days</td></tr>`
          + (l0.reputation ? `<tr><td>Reputation on delivery</td><td class="n">${l0.reputation}</td></tr>` : "")
          + (l0.deposit ? `<tr><td>Deposit</td><td class="n">${n0(l0.deposit)}</td></tr>` : "")
          + (l0.failPenalty ? `<tr><td>Reputation lost if dropped</td><td class="n">${l0.failPenalty}</td></tr>` : "")
          + `</table></div>`;
      }
      return h + `<p class="dim small">This or better = how often an offer from this line is at least that bonus. Pay = item value × (1 + bonus), then your sell bonuses.</p>${evBox([D.selling.ev])}`;
    };
    return { title: esc(c.name), render };
  }

  /* ---------------------------------------------------------------- Jewellery (JWL-1..3) */
  const jSteps = (() => {
    // Jewellery Attribute Effects from the enabled talents, cumulative in tree order (stackable bonuses add, 04 stacking)
    const src = D.jewelryEffectSources.slice().sort((a, b) => a.talent.localeCompare(b.talent));
    const out = [{ v: 1, n: "None (×1)" }];
    let excess = 0;
    const names = [];
    for (const s of src) for (const e of s.effects) {
      excess += e.value - 1;
      names.push(names.length ? s.talent.replace(/^.* /, "") : s.talent);
      out.push({ v: +(1 + excess).toFixed(4), n: `${names.join(" + ")} (×${trim(1 + excess, 3)})` });
    }
    return out;
  })();
  function viewJewellery() {
    const sw = `<div class="ctl"><div class="switch">${[["effects", "Best gems"], ["loadout", "Plan a loadout"]].map(([k, n]) => `<button data-jwmode="${k}" class="${st.jwMode === k ? "on" : ""}">${n}</button>`).join("")}</div></div>`;
    return sw + jwExplainer() + (st.jwMode === "loadout" ? jwLoadout() : jwEffects());
  }
  function bestOpen(e) { return e.gems.find((g) => g.beneficial && g.firstLicence && licOn(g.firstLicence)); }
  function jwEffects() {
    const good = D.effects.filter((e) => e.gems.some((g) => g.beneficial));
    const bad = D.effects.filter((e) => !e.gems.some((g) => g.beneficial));
    const row = (e) => {
      const b = bestOpen(e), top = e.gems[0];
      const sub = b ? `Best open: ${mname(b.id)} ${fmtEff(e.op, b.value)}${b.id !== top.id ? ` · strongest: ${mname(top.id)} (${licShort(top.firstLicence) || "story or quest"})` : ""}`
        : `${e.gems.length} gem${e.gems.length > 1 ? "s" : ""}, none sold at your licences${e.gems.some((g) => !g.firstLicence) ? " (story or quest only)" : ""}`;
      return `<li class="row${b || !e.gems.some((g) => g.beneficial) ? "" : " off"}" data-open="e:${e.attribute}" style="grid-template-columns:1fr auto"><div style="min-width:0"><div class="nm">${esc(e.name)}</div><div class="sub">${esc(sub)}</div></div><div class="val">${b ? fmtEff(e.op, b.ref) : "–"}<div class="small dim">worn*</div></div></li>`;
    };
    return `<div class="win"><div class="title">Effects</div><ul class="rows">${good.map(row).join("")}</ul><p class="dim small">*Worn by the reference gem (gem power ${REF.power}) for the strongest gem open at your licences.</p></div>`
      + (bad.length ? `<div class="win"><div class="title">Drawbacks only</div><ul class="rows">${bad.map(row).join("")}</ul></div>` : "");
  }
  function slotEffects(slot) {
    const m = MIN[slot.gem];
    if (!m || !m.effects) return [];
    const p = Math.max(0, +slot.power || 0);
    return m.effects.map((e) => ({ attribute: e.attribute, name: e.name, op: e.op, value: F.scaleAdornment(e.op, F.scaleEffect(e.op, e.value, p), st.J, e.lowerBetter) }));
  }
  function jwLoadout() {
    const gems = D.minerals.filter((m) => m.role === "gem" && m.effects);
    const opts = (cur) => `<option value="">No gem</option>` + D.effects.filter((e) => e.gems.length).map((e) => `<optgroup label="${esc(e.name)}">${e.gems.filter((g) => MIN[g.id].effects).map((g) => `<option value="${esc(g.id)}"${g.id === cur ? " selected" : ""}${licOn(g.firstLicence) ? "" : ' class="dim"'}>${esc(mname(g.id))} ${fmtEff(e.op, g.value)}${licOn(g.firstLicence) ? "" : " · " + (licShort(g.firstLicence) || "not sold")}</option>`).join("")}</optgroup>`).join("");
    void gems;
    let h = `<div class="win"><div class="title">Loadout</div><div class="ctl"><label>Jewellery Attribute Effects<select data-set="J">${jSteps.map((s) => `<option value="${s.v}"${+st.J === s.v ? " selected" : ""}>${esc(s.n)}</option>`).join("")}</select></label></div>`;
    D.slots.forEach((s, i) => {
      const sl = st.slots[i];
      const eff = slotEffects(sl);
      h += `<div class="slot"><div class="sn">${esc(s.name)}</div><select data-slot="${i}" aria-label="${esc(s.name)} gem">${opts(sl.gem)}</select>`
        + `<input type="number" inputmode="decimal" step="0.05" min="0" value="${sl.power}" data-power="${i}" aria-label="${esc(s.name)} gem power" title="Gem power">`
        + `<div class="se">${eff.length ? eff.map((e) => `${esc(e.name)} ${fmtEff(e.op, e.value)}`).join(" · ") : "Gem power " + trim(+sl.power || 0, 2)}</div></div>`;
    });
    h += `<p class="dim small">Second box = gem power. The reference gem (${REF.weight} g, ${REF.quality}, ${esc(REF.cutName)}, score ${REF.score}) has ${REF.power}.</p>`
      + `<p><button class="btn" data-act2="clear">Clear the loadout</button></p></div>`;
    // totals (04 stacking: all worn jewellery shares the stackable "Adornment" group)
    const byAttr = {};
    st.slots.forEach((sl) => slotEffects(sl).forEach((e) => (byAttr[e.attribute] = byAttr[e.attribute] || []).push(e)));
    const keys = Object.keys(byAttr);
    h += `<div class="win"><div class="title">Totals</div>`;
    if (!keys.length) h += `<p class="dim">Pick a gem for a slot to see the totals.</p>`;
    else {
      h += `<table class="kv"><tr><th>Attribute</th><th class="n">Without</th><th class="n">With</th></tr>`;
      for (const a of keys) {
        const meta = EFF[a];
        const attr = { base: meta.base, min: meta.min, max: meta.max, stackClass: meta.stackClass };
        const r = F.stack(attr, byAttr[a], true);
        const base = F.stack(attr, [], true).value;
        const show = (v) => (meta.base === 1 && meta.op !== "Add" ? "×" + trim(v, 3) : meta.showInPercent || meta.stackClass === "chance" ? pct(v) : trim(v, 3));
        const better = meta.lowerBetter ? r.value < base : r.value > base;
        h += `<tr><td>${esc(meta.name)}<div class="small dim">${byAttr[a].length} piece${byAttr[a].length > 1 ? "s" : ""}${meta.stackClass === "reduction" ? " · soft cap near 80 %" : meta.stackClass === "chance" ? " · diminishing" : ""}</div></td><td class="n dim">${show(base)}</td><td class="n ${better ? "ok" : "bad"}">${show(r.value)}</td></tr>`;
      }
      h += `</table><p class="dim small">Jewellery only, before talents, relics and other sources. Bonuses ×1 and up add their excess; reductions multiply.</p>${evBox([D.ev.stack, D.ev.worn])}`;
    }
    return h + `</div>`;
  }
  function jwExplainer() {
    return `<details class="ex"><summary>How gem power and jewellery effects work</summary>`
      + `<p><b>Gem power</b> = weight kept × purity³ × (1 − breakage)^0.7 × quality (Coarse 0.9, Common 1, Fine 1.1, Superior 1.25, Perfect 1.5, Peerless 2) × 0.04 × (1 + cut price bonus) × score curve × (1 + quickening). The mineral's price plays no part, so a cheap gem with a strong effect is as good as a rare one of the same size.</p>`
      + `<p><b>Worn value</b>: a ×1.06 effect at power P becomes ×(1 + 0.06 × P); an added effect becomes value × P. Jewellery Attribute Effects scales only the favourable part.</p>`
      + `<p><b>One gem per piece</b>: a piece of jewellery takes its effect from its single strongest real gem (highest gem power); extra gems add value, not effects. Imitation gems never count.</p>`
      + `<p><b>Stacking</b>: all worn pieces add together; bonuses at ×1 or more add their excess, reductions multiply, reductions and chance bonuses from jewellery are soft-capped near 80 %.</p>`
      + evBox([D.ev.refgem, D.ev.worn, D.ev.stack]) + `</details>`;
  }

  /* ---------------------------------------------------------------- Faceting: cut or sell rough (PRC-6) */
  const C = D.calc, QUAL = by(C.qualities, "id"), CUT = by(C.cuts, "id");
  const fcGems = D.minerals.filter((m) => m.facetable && m.price > 0).sort((a, b) => a.name.localeCompare(b.name));
  const cutOpen = (c) => !c.licence || licOn(c.licence);
  function fcInputs() {
    const f = st.fc, m = MIN[f.mineral] || fcGems[0], q = QUAL[f.quality] || QUAL.Fine;
    const stone = { weight: Math.max(0, +f.weight || 0), price: m.price, purity: Math.min(1, Math.max(0, (+f.purity || 0) / 100)),
      damage: Math.min(1, Math.max(0, (+f.damage || 0) / 100)), trade: q.trade, power: q.power, quickened: Math.max(0, (+f.quick || 0) / 100) };
    return { m, q, stone, keep: Math.min(1, Math.max(0, (+f.keep || 0) / 100)), score: Math.max(0, +f.score || 0) };
  }
  function cutRow(x, c) {
    const full = F.gem(C, Object.assign({}, x.stone, { addend: c.addend, score: x.score }));
    const g = F.gem(C, Object.assign({}, x.stone, { weight: x.stone.weight * x.keep, addend: c.addend, score: x.score }));
    return { c, g, be: F.breakEvenKeep(C, x.rough, full.price) };
  }
  function viewCut() {
    const f = st.fc;
    const num = (k, label, step) => `<label>${label}<input type="number" inputmode="decimal" min="0" step="${step}" value="${esc(f[k])}" data-fc="${k}"></label>`;
    const sel = (k, label, opts) => `<label>${label}<select data-fc="${k}">${opts}</select></label>`;
    const mOpts = fcGems.map((m) => `<option value="${esc(m.id)}"${m.id === (f.mineral || fcGems[0].id) ? " selected" : ""}>${esc(m.name)}</option>`).join("");
    const qOpts = C.qualities.map((q) => `<option value="${q.id}"${q.id === f.quality ? " selected" : ""}>${esc(q.name)}</option>`).join("");
    const cOpts = C.cuts.map((c) => `<option value="${esc(c.id)}"${c.id === f.cut ? " selected" : ""}>${esc(c.name)} +${Math.round(c.addend * 100)}%${cutOpen(c) ? "" : " · " + (licShort(c.licence) || "locked")}</option>`).join("");
    return `<div class="win"><div class="title">The stone</div><div class="ctl">${sel("mineral", "Mineral", mOpts)}${sel("quality", "Quality", qOpts)}</div>`
      + `<div class="ctl">${num("weight", "Weight (g)", 1)}${num("damage", "Breakage %", 0.5)}${num("purity", "Purity %", 0.5)}${num("quick", "Quickening %", 1)}</div></div>`
      + `<div class="win"><div class="title">The cut</div><div class="ctl">${sel("cut", "Cut", cOpts)}</div>`
      + `<div class="ctl">${num("score", "Expected cut score", 1)}${num("keep", "Weight kept %", 1)}</div></div>`
      + `<div id="fc-out">${fcOut()}</div>` + fcExplainer();
  }
  function fcOut() {
    const x = fcInputs(), f = st.fc, k = C.gem;
    x.rough = F.oreValue(C, x.stone);
    const pick = cutRow(x, CUT[f.cut] || CUT[REF.cut]);
    const gain = pick.g.price - x.rough, cut = gain > 0;
    const warn = [];
    if (x.stone.weight < k.MinFacetVoxelNum || x.stone.weight > k.MaxFacetVoxelNum) warn.push(`The faceting table takes stones of ${k.MinFacetVoxelNum}–${k.MaxFacetVoxelNum} g.`);
    if (1 - x.stone.purity > k.MaxFacetImpurityRate) warn.push(`Too impure to facet: the table allows at most ${pct(k.MaxFacetImpurityRate)} impurity.`);
    if (!cutOpen(pick.c)) warn.push(`${esc(pick.c.name)} is not open at your licences.`);
    const max = Math.max(x.rough, pick.g.price);
    let h = `<div class="win"><div class="title">Verdict</div>`
      + (warn.length ? `<p class="bad small">${warn.join(" ")}</p>` : "")
      + `<table class="kv"><tr><td>Sell rough</td><td class="n">${n0(x.rough)}${bar(x.rough, max)}</td></tr>`
      + `<tr><td>Cut and sell<div class="small dim">${esc(pick.c.name)}, grade ${F.rank(C.scoreToRank, x.score)}, ${trim(x.keep * x.stone.weight, 1)} g kept, gem power ${trim(pick.g.power, 2)}</div></td><td class="n">${n0(pick.g.price)}${bar(pick.g.price, max)}</td></tr></table>`
      + `<p class="${cut ? "ok" : "bad"}"><b>${cut ? "Facet it" : "Sell it rough"}</b>: ${cut ? "+" : "−"}${n0(Math.abs(gain))}${x.rough > 0 ? ` (×${trim(pick.g.price / x.rough, 2)})` : ""}</p>`
      + `<p class="small">Cutting pays when the cut keeps at least <b>${pick.be > 1 ? "more than the whole stone" : pct(pick.be)}</b> of the weight.</p>`
      + `<p class="dim small">Weight kept depends on the stone's shape; the game only knows it after cutting ${est("Your input, not a game value")}. Before sell bonuses and customer preference; cut-away fragments go back to storage.</p></div>`;
    // cuts differ only by their price bonus here, so one row per bonus (A-lean-selection)
    const groups = {};
    for (const c of C.cuts.filter(cutOpen)) (groups[c.addend] = groups[c.addend] || []).push(c);
    const rows = Object.values(groups).map((cs) => Object.assign(cutRow(x, cs[0]), { cs })).sort((a, b) => b.g.price - a.g.price);
    const top = Math.max(0, ...rows.map((r) => r.g.price));
    h += `<div class="win"><div class="title">Cuts open to you</div><table class="kv"><tr><th>Price bonus</th><th class="n">Price</th><th class="n">Break-even</th></tr>`
      + rows.map((r) => `<tr${r.cs.some((c) => c.id === pick.c.id) ? ' class="on"' : ""}><td>+${Math.round(r.c.addend * 100)}%<div class="small dim">${r.cs.map((c) => esc(c.name.replace(/ Cut$/, ""))).join(", ")}</div></td><td class="n ${r.g.price > x.rough ? "ok" : "bad"}">${n0(r.g.price)}${bar(r.g.price, top)}</td><td class="n">${r.be > 1 ? "never" : pct(r.be)}</td></tr>`).join("")
      + `</table><p class="dim small">Same score and weight kept for every cut. Break-even = least weight kept for the cut to beat the rough sale.</p></div>`;
    return h;
  }
  function fcExplainer() {
    return `<details class="ex"><summary>How rough and cut prices work</summary>`
      + `<p><b>Rough</b> = weight^1.3 × mineral price × purity³ × breakage factor × quality (Crude 0.8, Ordinary 1, Fine 1.3, Superb 1.8, Perfect 2.5, Exquisite 6) × (1 + quickening). The <b>breakage factor</b> is harsh: (1 − b)³ + 0.2 × (1 − 3.33 b)², at least 0.3, so an unbroken stone gets ×1.2 and 20 % breakage only ×0.53.</p>`
      + `<p><b>Cut</b> = weight kept^1.3 × mineral price × 2 × purity³ × (1 − breakage)^0.7 × (1 + cut bonus) × quality × (1 + quickening) × <b>score curve</b> (score 70 → ×1, 90 → ×1.27, 100 → ×1.39, 150+ → ×2; below 70 it falls to ×0.1 at 0).</p>`
      + `<p>Cutting forgives breakage far more than the rough sale does, so broken stones gain most from faceting. Price grows as weight^1.3, so keeping half the weight leaves about 40 % of the base value.</p>`
      + evBox([C.ev]) + `</details>`;
  }

  /* ---------------------------------------------------------------- events */
  main.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.fc == null || t.tagName === "SELECT") return;
    st.fc[t.dataset.fc] = t.value; persist();
    $("#fc-out").innerHTML = fcOut();
  });

  main.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.fc != null) { st.fc[t.dataset.fc] = t.value; persist(); $("#fc-out").innerHTML = fcOut(); return; }
    if (t.dataset.set) { st[t.dataset.set] = t.dataset.set === "J" ? +t.value : t.value; persist(); render(); return; }
    if (t.dataset.slot != null) { st.slots[+t.dataset.slot].gem = t.value; persist(); render(); return; }
    if (t.dataset.power != null) { st.slots[+t.dataset.power].power = Math.max(0, +t.value || 0); persist(); render(); }
  });
  main.addEventListener("click", (e) => {
    const b = e.target.closest("[data-buymode],[data-sellmode],[data-jwmode],[data-act2]");
    if (!b) return;
    if (b.dataset.buymode) st.buyMode = b.dataset.buymode;
    if (b.dataset.sellmode) st.sellMode = b.dataset.sellmode;
    if (b.dataset.jwmode) st.jwMode = b.dataset.jwmode;
    if (b.dataset.act2 === "clear") st.slots = blankSlots();
    persist(); render();
  });
  document.addEventListener("toggle", (e) => {
    const d = e.target;
    if (!d.dataset || !d.dataset.fold || !!st.fold[d.dataset.fold] === d.open) return;
    if (d.open) st.fold[d.dataset.fold] = 1; else delete st.fold[d.dataset.fold];
    persist();
  }, true);
  main.addEventListener("click", (e) => {
    const a = e.target.closest("[data-foldall]");
    if (!a) return;
    e.preventDefault();
    const on = a.dataset.foldall === "1";
    main.querySelectorAll("details.sel").forEach((d) => { d.open = on; });
  });
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-buy]");
    if (!a) return;
    e.preventDefault();
    st.buyMineral = a.dataset.buy; st.buyMode = "mineral"; persist();
    const go = () => { location.hash = "#/buy"; };
    if (stack.length) { closeAll(); setTimeout(go, 50); } else go();
  });
  addEventListener("hashchange", () => { if (!stack.length) route(); });

  /* licence tiers (BUY-3) */
  $("#lic").addEventListener("click", () => openOv({
    title: "Licences",
    render: () => `<p class="dim small">Turn tiers off to see only what your licence opens. Buying and Jewellery hide or dim the rest.</p>`
      + `<div class="ctl"><label>Use everything up to<select data-upto><option value="">Choose a licence</option>${D.licences.map((l) => `<option value="${l.level}">${esc(l.name)}</option>`).join("")}</select></label></div>`
      + `<div class="lic-list">${D.licences.map((l, i) => `<label><input type="checkbox" data-l="${i}"${st.lic[i] ? " checked" : ""}>${l.icon ? `<img src="${l.icon}" alt="">` : "<span></span>"}<span style="color:${l.color}">${esc(l.name)}</span></label>`).join("")}</div>`
      + `<p><button class="btn" data-all>Turn on all licences</button></p>`,
    bind: (el) => {
      el.addEventListener("change", (e) => {
        if (e.target.dataset.l != null) st.lic[+e.target.dataset.l] = e.target.checked;
        if (e.target.dataset.upto != null && e.target.value) st.lic = D.licences.map((l) => l.level <= +e.target.value);
        persist(); render(); drawOv(true);
      });
      el.addEventListener("click", (e) => { if (e.target.closest("[data-all]")) { st.lic = st.lic.map(() => true); persist(); render(); drawOv(true); } });
    },
  }));

  /* search (COD-5) */
  const q = $("#q");
  function hits(text) {
    const t = text.trim().toLowerCase();
    if (t.length < 2) return [];
    const out = [];
    for (const m of D.minerals) if (m.name.toLowerCase().includes(t)) out.push({ k: "m", id: m.id, n: m.name, s: ROLE[m.role] + " · " + FAM[m.family].name });
    for (const e of D.effects) if (e.name.toLowerCase().includes(t) || e.gems.some((g) => mname(g.id).toLowerCase().includes(t))) out.push({ k: "e", id: e.attribute, n: e.name, s: "Jewellery effect · " + e.gems.slice(0, 3).map((g) => mname(g.id)).join(", ") });
    for (const s of D.sellers) if (s.name.toLowerCase().includes(t)) out.push({ k: "s", id: s.id, n: s.name, s: "Seller" });
    for (const c of D.selling.customers) if (c.name.toLowerCase().includes(t)) out.push({ k: "c", id: c.id, n: c.name, s: "Commission customer" });
    for (const o of D.ores) if (o.name.toLowerCase().includes(t)) out.push({ k: "o", id: o.id, n: o.name, s: "Stone · " + sellersOf(o).join(", ") });
    return out.slice(0, 60);
  }
  function hitList(text) {
    const h = hits(text);
    return h.length ? `<ul class="rows">${h.map((x) => `<li class="row" data-open="${x.k}:${esc(x.id)}" style="grid-template-columns:1fr"><div style="min-width:0"><div class="nm">${esc(x.n)}</div><div class="sub">${esc(x.s)}</div></div></li>`).join("")}</ul>`
      : text.trim().length < 2 ? "" : `<p class="dim">Nothing matches “${esc(text)}”.</p>`;
  }
  function openSearch() {
    const layer = { title: "Search", text: q.value };
    layer.render = () => `<div class="search" style="margin-bottom:8px"><input id="sq" type="search" value="${esc(layer.text)}" placeholder="Search minerals, sellers, effects" autocomplete="off" enterkeyhint="search"></div><div id="sh">${hitList(layer.text)}</div>`;
    layer.bind = (el) => {
      const inp = $("#sq", el);
      if (!layer.focused) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); layer.focused = true; }
      inp.addEventListener("input", () => { layer.text = inp.value; $("#sh", el).innerHTML = hitList(inp.value); });
    };
    q.value = "";
    q.blur();
    openOv(layer);
  }
  q.addEventListener("input", () => { if (q.value.trim().length >= 1) openSearch(); });
  q.addEventListener("keydown", (e) => { if (e.key === "Enter") openSearch(); });

  route();
})();
