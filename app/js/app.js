/* Lapidary Codex — phase 1 (D-016): Minerals (COD-1..5), Buying (BUY-1..3), Selling (SEL-1..5), Jewellery (JWL-1..3); Faceting folded into customers as Cut or keep (REV-13).
   Data: window.AL from data/data.js (tools/build_data.py). Live math only in formulas.js (window.ALF). */
(function () {
  "use strict";
  const D = window.AL, F = window.ALF, CH = window.ALC;
  const $ = (q, el) => (el || document).querySelector(q);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const by = (arr, k) => Object.fromEntries(arr.map((x) => [x[k], x]));
  const MIN = by(D.minerals, "id"), ORE = by(D.ores, "id"), FAM = by(D.families, "id"), SELL = by(D.sellers, "id");
  const EFF = by(D.effects, "attribute"), LIC = by(D.licences, "level"), CUST = by(D.selling.customers, "id");
  const REF = D.refGem;
  // url() inside a custom property resolves against the stylesheet that uses it, so pass absolute URLs
  const abs = (p) => new URL(p, location.href).href;
  const root = document.documentElement.style;
  for (const k of ["frame", "button", "deco", "node", "line", "band", "sel", "bullet", "licence", "iconframe"]) root.setProperty(`--ui-${k}`, `url("${abs(D.ui[k])}")`);

  /* ---------------------------------------------------------------- state (BUY-3 licences, loadout) */
  const KEY = "al-codex-v1";
  // saved profile carried from the old github.io address by its forwarding page (D-067): #al-import=<base64url JSON>&to=<route>;
  // a profile already saved here wins
  if (location.hash.startsWith("#al-import=")) {
    const q = new URLSearchParams(location.hash.slice(1));
    try {
      if (!localStorage.getItem(KEY)) {
        const b = atob(q.get("al-import").replace(/-/g, "+").replace(/_/g, "/"));
        const txt = new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0)));
        JSON.parse(txt);
        localStorage.setItem(KEY, txt);
      }
    } catch (e) { /* unreadable carry-over: start fresh */ }
    history.replaceState(null, "", location.pathname + location.search + (q.get("to") || "#/minerals"));
  }
  const blankSlots = () => D.slots.map(() => ({ gem: "", power: REF.power }));
  let st = { order: "codex", kind: "gem", top: 9, basis: "top", diff: "Standard", buyQ: "", sellMode: "customers", sellOre: "", fold: {}, jwMode: "effects", slots: blankSlots(), J: 1, fc: {} };
  try { Object.assign(st, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) { /* fresh */ }
  if (!st.fold || typeof st.fold !== "object") st.fold = {};
  st.cf = Object.assign({ ask: "", rank: 0, weight: 0 }, st.cf);
  // checkboxes -> one licence (D-030); only a saved profile can still hold them (the default once did, which reset the licence on every load)
  if (Array.isArray(st.lic)) { const i = st.lic.lastIndexOf(true); st.top = i >= 0 ? i + 1 : 1; } delete st.lic;
  st.top = Math.min(Math.max(+st.top || D.licences.length, 1), D.licences.length);
  const DIFF = D.calc.difficulty;
  if (!DIFF.levels[st.diff]) st.diff = DIFF.default;
  delete st.buyMode; delete st.buyMineral; // By mineral dropped (REV-6)
  if (!Array.isArray(st.slots) || st.slots.length !== D.slots.length) st.slots = blankSlots();
  st.fc = Object.assign({ mineral: "", weight: 60, damage: 5, quality: "Fine", purity: 100, quick: 0, cut: REF.cut, score: 90, keep: 50 }, st.fc);
  st.sf = Object.assign({ mineral: "", quality: "" }, st.sf); // sale picker filters (LED-56)
  if (!st.led || !Array.isArray(st.led.stones) || !Array.isArray(st.led.jewels)) st.led = { v: 1, stones: [], jewels: [] };
  for (const k of ["income", "costs", "dues", "licences", "reserve"]) if (!Array.isArray(st.led[k])) st.led[k] = [];
  st.led.dues = []; // LED-13 dropped (D-042): dues are predicted from the licence upgrades (LED-15), never logged
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* private mode */ } };

  /* talents (TAL-1, TAL-2, TAL-5): the lit set lives in the profile; every number a lit talent moves reads tv(attribute) */
  const TAL = D.talents, TREE = TAL.tree, TBY = by(TREE, "id"), TATTR = by(TAL.attributes, "id");
  const withPrereqs = (ids) => ids.flatMap(function up(id) { return TBY[id] ? [id, ...TBY[id].prerequisites.flatMap(up)] : []; });
  if (!Array.isArray(st.tal)) {
    // the old Jewellery Attribute Effects drop-down (J) becomes the talents that gave it, in its old name order
    const ids = [];
    let ex = 0;
    for (const t of TREE.filter((x) => x.effects.some((e) => e.attribute === "JewelryEffect")).sort((a, b) => a.name.localeCompare(b.name))) {
      const v = t.effects.find((e) => e.attribute === "JewelryEffect").value - 1;
      if (1 + ex + v > (+st.J || 1) + 1e-6) break;
      ex += v; ids.push(t.id);
    }
    st.tal = withPrereqs(ids);
  }
  delete st.J;
  let lit = F.validLit(TREE, st.tal), talT = F.talentTotals(TAL.attributes, TREE, lit), talUndo = null;
  st.tal = [...lit];
  function setLit(next) { lit = next; st.tal = [...lit]; talT = F.talentTotals(TAL.attributes, TREE, lit); }
  const tv = (a) => (talT[a] ? talT[a].value : TATTR[a] ? F.stack(TATTR[a], []).value : 1);
  // 03 "Sale price pipeline" step 4: selling x OverallSell x (ore OreSell | faceted gem FacetedGemSell)
  const oreSell = () => tv("OverallSell") * tv("OreSell");
  const gemSell = () => tv("OverallSell") * tv("FacetedGemSell");
  // a relic at the counter (D-082, 07_relics_crusher.md § Selling relics): Round(DefaultPrice x OverallSell x RelicSell); null = cannot be sold
  const relicSell = (R) => (R && R.sellable ? F.relicSale(R.price, tv("OverallSell"), tv("RelicSell")) : null);
  const licOn = (l) => l == null || l <= st.top;
  /* an auction lot pool only takes ores whose licence range holds your licence (03 "Auctions" Lots / Special lots) */
  const aucOn = (a) => a.min != null && a.min <= st.top && st.top <= (a.max != null ? a.max : 99);
  const aucTxt = (a) => (a.special ? `special lot${a.startPrice && a.startPrice[aucOn(a) ? st.top : a.min] ? ` · starts ≥ ${n0(a.startPrice[aucOn(a) ? st.top : a.min])}` : ""}` : "");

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
  // the game's licence requirement icon (D-077): WBP_GCMCIcon = T_GFIcon frame around T_Icon_License, both in the
  // licence's DT_ReputationDisplay colour (WBP_DisplayCabinetUnlock 0609-0991, WBP_HouseUpgradeFieldDetail Icon_ReputationLicense)
  const licIcon = (l) => (LIC[l] ? `<i class="licic" style="--lc:${LIC[l].color}" aria-hidden="true"></i>` : "");
  function licBadge(l) {
    if (!l || !LIC[l]) return `<span class="lb dim">not sold</span>`;
    const L = LIC[l];
    return `<span class="lb" style="--lc:${L.color}" title="${esc(L.name)}"><b>${esc(licShort(l))}</b>${licIcon(l)}</span>`;
  }
  // mineral icon colour: pure black is the game's "no colour" (WBP_MineralCatalogRowBase:SetMineral 0226 hides the swatch), so
  // it gets the neutral stone grey; any other colour keeps its hue and is only lifted to a lightness the black page can show
  // (a luminance cut-off greyed out saturated reds and violets such as Ruby and Amethyst)
  function tint(hex) {
    const n = parseInt((hex || "#000000").slice(1), 16);
    if (!n) return "#8d857c";
    const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => v / 255), mx = Math.max(...c), mn = Math.min(...c), l = (mx + mn) / 2;
    if (l >= 0.42) return hex;
    const sat = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1)), k = 0.42, ch = (1 - Math.abs(2 * k - 1)) * sat;
    const hue = mx === mn ? 0 : mx === c[0] ? ((c[1] - c[2]) / (mx - mn) + 6) % 6 : mx === c[1] ? (c[2] - c[0]) / (mx - mn) + 2 : (c[0] - c[1]) / (mx - mn) + 4;
    const x = ch * (1 - Math.abs((hue % 2) - 1)), m = k - ch / 2, i = Math.floor(hue) % 6;
    const rgb = [[ch, x, 0], [x, ch, 0], [0, ch, x], [0, x, ch], [x, 0, ch], [ch, 0, x]][i];
    return "#" + rgb.map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("");
  }
  const gi = (m, cls) => `<i class="gi${cls ? " " + cls : ""}" style="--m:url('${abs(FAM[m.family].icon)}');--c:${tint(m.color)}" aria-hidden="true"></i>`;
  const mname = (id) => (MIN[id] ? MIN[id].name : id);
  /* collapsible block (BUY-7): open state kept per key in st.fold, so a re-render keeps what the user opened */
  // a key starting with "!" opens by default and remembers being closed
  const fold = (key, cls, head, body, open) => `<details class="fold ${cls}" data-fold="${esc(key)}"${open || !st.fold[key] === (key[0] === "!") ? " open" : ""}><summary>${head}<i class="chev" aria-hidden="true"></i></summary><div class="foldb">${body}</div></details>`;
  const gemTag = (id) => (MIN[id] ? `${gi(MIN[id], "in")}${esc(MIN[id].name)}` : esc(id));
  const mlink = (id) => (MIN[id] ? `${gi(MIN[id], "in")}<a class="link" href="#/m/${encodeURIComponent(id)}" data-open="m:${esc(id)}">${esc(MIN[id].name)}</a>` : esc(id));
  const olink = (id) => `<a class="link" href="#/o/${encodeURIComponent(id)}" data-open="o:${esc(id)}">${esc(ORE[id].name)}</a>`;
  /* gem size inside a stone (BUY-4, D-021): typical piece weight and its rough value (Common, clean, unquickened) */
  /* value basis (D-029): every price and value uses the quality odds and cost scale of one licence per supply line:
     the highest licence turned on (default) or the line's own licence; never below the line's own */
  const basisLic = (s) => (st.basis === "own" ? s.licence || 1 : Math.max(s.licence || 1, topLic()));
  const lineAt = (o, s, lic) => { const L = lic ? Math.max(s.licence || 1, lic) : basisLic(s), b = (s.byLicence || []).find((x) => x[0] === L); return b ? { lic: L, cost: b[1], q: b[2], k: b[3] || null } : { lic: L, cost: 1, q: o.quality, k: null }; };
  const oreLine = (o) => o.soldBy.find((s) => licOn(s.licence)) || o.soldBy[0] || null;
  const oreAt = (o) => { const ln = oreLine(o); return ln ? lineAt(o, ln) : { lic: null, cost: 1, q: o.quality, k: null }; };
  /* a stone at the basis licence of a supply line (BUY-10): cost, value, and each mineral's size, count and value with
     the licence's size / count / rock scales (formulas.js stoneOf); x(g) = the mineral row with those numbers */
  function atStone(o, s, lic) {
    const ln = s || oreLine(o), at = ln ? lineAt(o, ln, lic) : oreAt(o), r = F.stoneOf(D.calc, o, ln, at, MIN);
    const k = oreSell(); // talents (TAL-5): what the pieces sell for; the purchase price never moves
    if (k !== 1) { r.value *= k; for (const v of Object.values(r.gems)) { v.value *= k; v.perPiece *= k; } }
    const x = (g) => { const v = r.gems[g.id]; return v ? Object.assign({}, g, { avgPiece: v.avgPiece, perPiece: v.perPiece, minPiece: v.minPiece != null ? v.minPiece : g.minPiece, maxPiece: v.maxPiece != null ? v.maxPiece : g.maxPiece, maxCount: v.maxCount != null ? v.maxCount : g.maxCount }) : g; };
    return { at, r, x, ln };
  }
  const pieceTxt = (x) => (x && x.avgPiece ? `${n0(x.avgPiece)} g` : "–");
  /* ranges (BUY-5): placed gems carry decoded min / max; rock layers stay one estimate */
  const rangeTxt = (x) => (!x || !x.avgPiece ? "–" : x.minPiece == null || x.minPiece === x.maxPiece ? pieceTxt(x)
    : `${n0(x.avgPiece)} g<div class="small dim">${n0(x.minPiece)}–${n0(x.maxPiece)}</div>`);
  const countTxt = (x) => (x.minCount == null || x.sizeEst ? "" : x.minCount === x.maxCount ? `×${x.maxCount}` : `×${x.minCount}–${x.maxCount}`);
  const topLic = () => st.top;
  /* difficulty (BUY-14): what you pay a merchant moves with it, what you sell for never does (formulas.js buyMult) */
  const oreBuy = () => F.buyMult(D.calc, st.diff, true);
  /* Torch (BUY-6): the glow colour and the game's colour name; colourless rocks never glow */
  const swatch = (m) => (m && m.torchVisible ? `<i class="sw" style="background:${m.torchHex};color:${m.torchHex}"></i>` : "");
  const torchTxt = (id) => { const m = MIN[id]; return !m || m.shade == null ? "–" : m.torchVisible ? `${swatch(m)}${esc(m.shade)}` : `<span class="dim">no glow</span>`; };
  const bar = (v, max) => `<div class="bar"><i style="width:${max > 0 ? Math.max(2, (100 * v) / max).toFixed(1) : 0}%"></i></div>`;
  /* rating bands (REV-7): where a hardness / toughness sits on the 1-9 scale. Gems and minerals sold as ore pieces:
     harder is better, 1-2 the worst range (no safe setting below 1), 8 and 9 alike (no host rock rates above 6, so 8 is
     enough to outrank any). Waste rock, decoys and metals are ground away: plain scale, low = good. */
  const gemLike = (m) => m.role === "gem" || m.role === "valuable";
  function band(m, v) {
    const g = gemLike(m), q = g ? (v <= 2 ? 0 : (Math.min(v, 8) - 2) / 6) : 1 - (v - 1) / 8;
    const pos = g ? ((Math.min(v, 8) - 1) / 7) * 100 : ((v - 1) / 8) * 100;
    return `<span class="rb ${q < 0.25 ? "bad" : q < 0.6 ? "warn" : "ok"}"><b>${v}</b><i class="rbar${g ? "" : " inv"}"><i style="left:${pos.toFixed(1)}%"></i></i></span>`;
  }
  const licSummary = () => (LIC[st.top] ? LIC[st.top].name : "Licence") + (st.diff !== DIFF.default ? " · " + st.diff : "");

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
    // a redraw keeps the focused field (a phone keyboard's Next moves focus before the change that redraws fires)
    const fa = keep && document.activeElement, fsel = fa && ovRoot.contains(fa) && fa.matches("input,select,textarea")
      ? fa.tagName.toLowerCase() + [...fa.attributes].filter((a) => /^data-|^id$/.test(a.name) && a.name !== "data-was").map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join("") : "";
    ovRoot.innerHTML = `<div class="ov" role="dialog" aria-modal="true"><div class="ovh">${stack.length > 1 ? `<button class="btn" data-act="back">‹ Back</button>` : ""}<h2>${top.title}</h2><button class="btn" data-act="close" aria-label="Close">✕</button></div><div class="ovb">${top.render()}</div></div>`;
    ovRoot.classList.remove("hidden"); ovRoot.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    document.body.classList.add("ov-open");
    const b = $(".ovb", ovRoot);
    b.scrollTop = prev;
    b.addEventListener("scroll", () => { top.scroll = b.scrollTop; }, { passive: true });
    if (top.bind) top.bind(b);
    const fe = fsel && $(fsel, b);
    if (fe) fe.focus({ preventScroll: true });
  }
  /* a number field (page or overlay) empties when focus enters it, so typing replaces the value; left empty, the old value comes back
     (a change to "" is swallowed and the old value re-announced as input, so the form's state follows) */
  const NUMF = 'input[type="number"]';
  document.addEventListener("focusin", (e) => {
    const t = e.target;
    if (!t.matches(NUMF) || t.dataset.was != null || t.value === "") return;
    t.dataset.was = t.value; t.value = "";
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (!t.matches(NUMF) || t.dataset.was == null || t.value !== "") return;
    t.value = t.dataset.was; delete t.dataset.was; e.stopImmediatePropagation();
    t.dispatchEvent(new Event("input", { bubbles: true }));
  }, true);
  document.addEventListener("focusout", (e) => {
    const t = e.target;
    if (!t.matches(NUMF) || t.dataset.was == null) return;
    if (t.value === "") t.value = t.dataset.was;
    delete t.dataset.was;
  });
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
    setTab(["minerals", "buy", "sell", "jewellery", "talents", "ledger"].includes(a) ? a : a === "cut" ? "sell" : "minerals");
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
    if (st.followLed) st.top = licAt(dayCount()); // LED-17: every tab at the licence the ledger is at
    $("#lic").textContent = licSummary();
    const pts = F.pointsSpent(TREE, lit);
    $('#tabs [data-tab="talents"]').innerHTML = "Talents" + (pts ? ` <b class="tc">${pts}</b>` : "");
    main.innerHTML = (tab === "buy" ? viewBuy() : tab === "sell" ? viewSell() : tab === "jewellery" ? viewJewellery() : tab === "talents" ? viewTalents() : tab === "ledger" ? viewLedger() : viewMinerals())
      + (talNote() ? `<footer class="foot">${talNote()}</footer>` : "");
  }

  /* ---------------------------------------------------------------- Minerals (COD-1) */
  const ORDERS = [["codex", "Codex families"], ["az", "A–Z"], ["value", "Value"], ["rank", "Gem rank"], ["allure", "Allure"], ["hardness", "Hardness"], ["toughness", "Toughness"]];
  const KINDS = [["gem", "Gems"], ["waste", "Waste rock"], ["other", "Metals and other"], ["all", "Everything"]];
  const kindOf = (m) => (m.role === "gem" ? "gem" : m.role === "waste" || m.role === "decoy" ? "waste" : "other");
  // REV-1: a mineral's value = the rough sale of one reference piece (the reference gem's weight, quality, purity and
  // breakage, uncut) through the Ledger's own function; talents (Ore Sell) included
  const REF_PIECE = { weight: REF.weight, quality: REF.quality, purity: REF.purity, damage: REF.damage };
  const refVal = (m) => (m.role === "gem" || m.role === "valuable" ? F.pieceRough(D.calc, m, REF_PIECE) * oreSell() : 0);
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
        : field[0] === "Value" ? (v ? n0(v) : `<span class="dim small">${ROLE[m.role]}</span>`) : st.order === "hardness" || st.order === "toughness" ? band(m, v) : trim(v, 2);
      const sub = [st.order === "codex" ? ROLE[m.role] : FAM[m.family].name, m.effects ? m.effects.map((e) => e.name).join(", ") : ""].filter(Boolean).join(" · ");
      return `<li class="row${licOn(m.firstLicence) ? "" : " off"}" data-open="m:${esc(m.id)}">${gi(m)}<div style="min-width:0"><div class="nm">${esc(m.name)}</div><div class="sub">${esc(sub)}</div></div>`
        + `<div class="val">${valTxt}${field && v && st.order !== "hardness" && st.order !== "toughness" ? bar(v, max) : ""}<div class="small">${licBadge(m.firstLicence)}</div></div></li>`;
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
      + body;
  }

  /* ---------------------------------------------------------------- Mineral card (COD-2..4) */
  const HEAT = { SetToughness: (v) => `toughness becomes ${v}`, SetHardness: (v) => `hardness becomes ${v}`, Disintegrate: (v) => `crumbles (${pct(v)} per step)`,
    SetPhysicalEfficiency: (v) => `chisel efficiency ×${v}`, Transform: (v, t) => `turns into ${gemTag(t)}`, Melt: () => "melts" };
  function mineralCard(id) {
    const m = MIN[id];
    if (!m) return null;
    const f = FAM[m.family];
    const render = () => {
      let h = `<div class="hero">${gi(m)}<div><div class="fam">${esc(f.name)} · ${ROLE[m.role]}</div>${m.description ? `<p class="lead">${esc(m.description)}</p>` : ""}</div></div>`;
      // REV-3: the codex's own rows, labels, icons and order (FunctionLibraryGCMC:CreateMineralDetailItems, basic page:
      // Gem Grade if ranked, Hardness, Toughness, Transmitted Colour unless black, Value per Unit, faceting, Material
      // Multiplier unless 1; then heat; the advanced page = Physical Break Efficiency, Etching Efficiency). COD-4 dropped.
      const CI = D.codexIcons, cr = m.codexRows || {}, row = (ic, label, val) => `<tr><td><img class="ci" src="${esc(CI[ic])}" alt="">${label}</td><td class="n">${val}</td></tr>`;
      h += `<div class="win"><div class="title">Codex</div><table class="kv">`
        + (m.gemRank ? row("gemLevel", "Gem Grade", m.gemRank) : "")
        + row("hardness", "Hardness", band(m, m.hardness)) + row("toughness", "Toughness", band(m, m.toughness))
        + (m.shade ? row("color", "Transmitted Colour", `${m.torchVisible ? swatch(m) : ""}${esc(m.shade)}`) : "")
        + row("price", "Value per Unit", m.price ? trim(m.price, 3) : `<span class="dim">No market value</span>`)
        + `<tr><td colspan="2"><img class="ci" src="${esc(CI.facet)}" alt="">${m.facetable ? "Can Be Faceted" : "Cannot Be Faceted"}</td></tr>`
        + (cr.material != null && cr.material !== 1 ? row("material", "Material Multiplier", pct(cr.material)) : "")
        + `</table>`
        + (m.heat.length ? `<h3>Heat</h3><table class="kv">${m.heat.map((x) => `<tr><td>${x.tempF}°F</td><td>${(HEAT[x.effect] || ((v) => x.effect + " " + v))(x.value, x.target)}</td></tr>`).join("")}</table>` : "")
        + fold("adv:" + m.id, "ln", `<span class="lnn">Advanced</span>`, `<table class="kv">${row("physical", "Physical Break Efficiency", pct(cr.physical != null ? cr.physical : 1))}${row("acid", "Etching Efficiency", pct(cr.acid != null ? cr.acid : 1))}</table>`)
        + `</div>`;
      if (m.effects) {
        h += `<div class="win"><div class="title"><img class="ci" src="${esc(D.codexIcons.ability)}" alt="">Gem Ability</div><table class="kv"><tr><th>Effect</th><th class="n">Base</th><th class="n">Worn</th><th class="n">Rank</th></tr>`
          + m.effects.map((e) => `<tr><td><a class="link" href="#/e/${e.attribute}" data-open="e:${e.attribute}">${esc(e.name)}</a>${e.beneficial ? "" : ` <span class="bad small">drawback</span>`}</td><td class="n">${fmtEff(e.op, e.value)}</td><td class="n">${fmtEff(e.op, e.ref)}</td><td class="n">${e.rank} of ${e.of}</td></tr>`).join("")
          + `</table></div>`;
      }
      if (m.refGem) {
        h += `<div class="win"><div class="title">On display</div><table class="kv"><tr><td>Rough value, ${REF.weight} g ${esc(REF.quality)}</td><td class="n">${n0(refVal(m))}</td></tr>`
          + `<tr><td>Shop Allure on display</td><td class="n">${m.refGem.allure}</td></tr>`
          + `<tr><td>Price rank among gems</td><td class="n">${m.valueRank} of ${D.minerals.filter((x) => x.role === "gem").length}</td></tr></table>`
          + `</div>`;
      }
      if (m.role === "gem" || m.role === "valuable" || m.role === "metal") h += safeBlock(m);
      h += buyBlock(m);
      h += sellToBlock(m);
      h += fragBlock(m);
      return h;
    };
    return { title: esc(m.name), render };
  }
  /* Safe extraction (REV-4, changes COD-3): a tool 2 levels below the gem on either rating does no damage (02 "Workbench
     tools", LevelFactor); every chisel dials its hardness and toughness from 1 (GetCurrentLevelAdjustableArray, Hand Drill
     off-mode = 1), so one highest safe hardness and one highest safe toughness say it all */
  function safeBlock(m) {
    const s = m.safe, x = m.extraction;
    const cell = (v) => (v >= 1 ? `<b class="ok">${v}</b>` : `<span class="bad">none</span>`);
    let h = `<div class="win"><div class="title">Safe extraction</div><table class="kv">`
      + `<tr><td>Highest safe tool hardness</td><td class="n">${cell(s.hardnessMax)}</td></tr>`
      + `<tr><td>Highest safe tool toughness</td><td class="n">${cell(s.toughnessMax)}</td></tr></table>`;
    if (x) {
      // the rocks it can be freed from stay one tap away, so the section itself is two lines (REV-4)
      let w = `<p class="small dim">${x.clean} rocks let it come out clean, ${x.reduced} with some breakage, ${x.cannot} cannot free it.</p>`;
      if (x.best.length) w += `<table class="kv"><tr><th>Best rock</th><th class="n">Rock cut</th></tr>${x.best.map((b) => `<tr><td>${mlink(b.rock)}</td><td class="n">${pct(b.wasteCut)}</td></tr>`).join("")}</table>`;
      const avoid = x.avoid.filter((a) => a.verdict !== "immune");
      if (avoid.length) w += `<table class="kv"><tr><th>Rocks to avoid</th><th></th></tr>${avoid.map((a) => `<tr><td>${mlink(a.rock)}</td><td class="n ${a.verdict === "uncuttable" ? "bad" : "warn"}">${a.verdict === "uncuttable" ? "Cannot free" : "Some breakage"}</td></tr>`).join("")}</table>`;
      h += fold("x:" + m.id, "ln", `<span class="lnn">Waste rock</span><span class="dim small">${x.clean} clean</span>`, w);
    }
    return h + `</div>`;
  }
  function buyBlock(m) {
    if (!m.sources.length) return "";
    const rows = m.sources.slice(0, 6).map((s) => {
      const o = ORE[s.ore];
      return `<tr class="${licOn(o.firstLicence) ? "" : "dim"}"><td>${olink(o.id)}<div class="small dim">${esc(sellersOf(o).join(", "))}</div></td><td class="n">${pct(s.chance)}</td><td class="n">${rangeTxt(s)}</td><td class="n">${licBadge(o.firstLicence)}</td></tr>`;
    }).join("");
    return `<div class="win"><div class="title">Where to buy</div><table class="kv"><tr><th>Stone</th><th class="n">Holds it</th><th class="n">Piece</th><th class="n">From</th></tr>${rows}</table>`
     
      + `<p><a class="link" href="#/buy" data-buy="${esc(m.id)}">Find its sellers in Buying</a></p></div>`;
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
      const SA = atStone(o), oat = SA.at, gv = (g) => g.perPiece || 0;
      const gems = o.minerals.filter((x) => x.layer === "gem").map(SA.x).sort((a, b) => b.chance - a.chance || gv(b) - gv(a));
      const hosts = o.minerals.filter((x) => x.layer === "host").sort((a, b) => b.chance - a.chance);
      const gmax = Math.max(0, ...gems.map((g) => g.chance));
      let h = baitBlock(o);
      const S = o.stone;
      h += `<div class="win"><div class="title">Stone</div><table class="kv">`
        + (SA.r.body ? `<tr><td>Stone body</td><td class="n">${n0(SA.r.body)} g<div class="small dim">${n0(SA.r.bodyMin)}–${n0(SA.r.bodyMax)}</div></td></tr>` : "")
        + (S && S.placedMax ? `<tr><td>Placed gems, all together</td><td class="n">${n0(S.placedAvg * SA.r.placedScale.count * SA.r.placedScale.size)} g<div class="small dim">${n0(S.placedMin * SA.r.placedScale.size)}–${n0(S.placedMax * SA.r.placedScale.size)}</div></td></tr>` : "")
        + `<tr><td>Relic chance, at most</td><td class="n">${pct(Math.min(1, (o.relicChance || 0) + ((SA.ln && SA.ln.relicAdd) || 0)))}</td></tr>`
        + `<tr><td>Quickening chance per placed gem</td><td class="n">${o.minerals.some((g) => g.placedPieces) ? pct(SA.r.quick) : "–"}</td></tr>`
        + (o.corruptionChance ? `<tr><td>Corruption chance</td><td class="n">${pct(o.corruptionChance)}</td></tr>` : "")
        + (o.riskChance != null ? `<tr><td>Chance a gem sits in a rock it cannot leave cleanly</td><td class="n">${pct(o.riskChance)}</td></tr>` : "")
        + `</table></div>`;
      const at = oat, tilted = at.q.some((v, i) => Math.abs(v - o.quality[i]) > 0.0005);
      const qmax = Math.max(...at.q);
      h += `<div class="win"><div class="title">Quality odds</div><table class="kv"><tr><th>Tier</th><th class="n">${tilted ? "At " + esc(licShort(at.lic)) : "Chance"}</th>${tilted ? `<th class="n">Base</th>` : ""}</tr>`
        + D.calc.qualities.map((q, i) => (at.q[i] || o.quality[i] ? `<tr><td>${esc(q.name)}${bar(at.q[i], qmax)}</td><td class="n">${pct(at.q[i])}</td>${tilted ? `<td class="n dim">${pct(o.quality[i])}</td>` : ""}</tr>` : "")).join("")
        + `</table></div>`;
      const vmax = Math.max(0, ...gems.map(gv));
      h += `<div class="win"><div class="title">Gems inside</div><table class="kv"><tr><th>Gem</th><th class="n">Holds it</th><th class="n">Piece</th><th class="n">Rough value</th></tr>${gems.map((g) => `<tr><td>${mlink(g.id)}<div class="small">${torchTxt(g.id)}</div>${bar(g.chance, gmax)}</td><td class="n">${pct(g.chance)}</td><td class="n">${rangeTxt(g)}${countTxt(g) ? `<div class="small dim">${countTxt(g)} pcs</div>` : ""}</td><td class="n">${g.avgPiece ? n0(gv(g)) + bar(gv(g), vmax) : "–"}</td></tr>`).join("") || `<tr><td class="dim">None</td></tr>`}</table>`
       
        + `<h3>Host rock</h3><table class="kv"><tr><th>Rock</th><th class="n">Hardness</th><th class="n">Toughness</th><th class="n">Chance</th></tr>${hosts.map((g) => `<tr><td>${mlink(g.id)}<div class="small">${torchTxt(g.id)}</div></td><td class="n">${MIN[g.id] ? band(MIN[g.id], MIN[g.id].hardness) : "–"}</td><td class="n">${MIN[g.id] ? band(MIN[g.id], MIN[g.id].toughness) : "–"}</td><td class="n">${pct(g.chance)}</td></tr>`).join("")}</table></div>`;
      h += avoidBlock(o, hosts);
      h += `<div class="win"><div class="title">Sold by</div><table class="kv">${o.soldBy.map((s) => `<tr class="${licOn(s.licence) ? "" : "dim"}"><td><a class="link" href="#/s/${encodeURIComponent(s.merchant)}" data-open="s:${esc(s.merchant)}">${esc(s.merchantName)}</a> <span class="dim small">${esc(s.lineName)}</span><div class="small dim">${pct(s.share)} of line</div></td><td class="n">${perG(o, s)}</td><td class="n">${licBadge(s.licence)}</td></tr>`).join("")}`
        + o.auction.map((a) => `<tr class="${aucOn(a) ? "" : "dim"}"><td>Auction <span class="dim small">${esc(a.hall)}</span>${a.special ? `<div class="small dim">${aucTxt(a)}</div>` : ""}</td><td></td><td class="n">${licBadge(a.min)}${a.max != null && a.max !== a.min ? `–${licBadge(a.max)}` : ""}</td></tr>`).join("") + `</table>`
        + `</div>`;
      const tk = stoneTakers(o);
      if (tk) h += `<div class="win"><div class="title">Commissions it can fill</div>${tk}</div>`;
      return h;
    };
    return { title: esc(o.name), render };
  }
  /* bait copies (BUY-17, D-071, extract build_codex BAIT): some sellers also offer a `_伪装` copy of a stone under its game
     name and price per g, holding cullet (decoy glass, worth 0) and sometimes cheaper gems in the gem spot. The extract folds
     the copy into the real stone (o.bait); odds = the copy's share of that name in the line; the Torch tells them apart
     only where a cullet's glow is no real gem's glow */
  const lineOdds = (o, lineId) => (o.bait ? (o.bait.lines.find((x) => x.line === lineId) || {}).odds : null);
  function baitBlock(o) {
    const b = o.bait;
    if (!b) return "";
    const names = (ids) => ids.map(mname).join(", ");
    const gems = names(o.minerals.filter((x) => x.layer === "gem").sort((x, y) => y.chance - x.chance).slice(0, 4).map((x) => x.id));
    const odds = b.lines.map((x) => { const sl = o.soldBy.find((y) => y.line === x.line) || {}; return `<tr><td>${esc(sl.merchantName || x.merchant)} <span class="dim small">${esc(sl.lineName || "")}</span></td><td class="n bad">${pct(x.odds)}</td></tr>`; }).join("");
    const holds = b.minerals.slice().sort((x, y) => (x.layer === y.layer ? y.chance - x.chance : x.layer === "decoy" ? -1 : 1))
      .map((g) => `<tr><td>${mlink(g.id)}<div class="small">${torchTxt(g.id)}</div></td><td class="n${g.layer === "decoy" ? " bad" : ""}">${g.layer === "decoy" ? "0" : "Gem"}</td><td class="n">${pct(g.chance)}</td></tr>`).join("");
    const realGlow = [...new Set(o.minerals.filter((x) => x.layer === "gem" && MIN[x.id] && MIN[x.id].torchVisible).map((x) => MIN[x.id].shade))].join(", ");
    const tells = b.tells.map((x) => `<tr><td>${mlink(x.decoy)}<div class="small">${torchTxt(x.decoy)}</div></td><td class="n ${x.sameShade.length ? "warn" : "bad"}">${x.sameShade.length ? `Can't tell<div class="small dim">${esc(names(x.sameShade))} glow${x.sameShade.length > 1 ? "" : "s"} the same</div>` : `Bait<div class="small dim">real gems glow ${esc(realGlow)}</div>`}</td></tr>`).join("");
    return `<div class="win"><div class="title">Watch for a bait copy</div><p>This seller also sells a bait copy under this stone's name and price per g: its gem spot holds <b>cullet</b> (worth 0) instead of ${esc(gems)}. When cullet comes out, add it as a piece and the stone counts as a bait.</p>`
      + `<table class="kv"><tr><th>Chance a stone of this name is the bait</th><th class="n"></th></tr>${odds}</table>`
      + `<h3>The bait copy holds</h3><table class="kv"><tr><th>Mineral</th><th class="n">Worth</th><th class="n">Chance</th></tr>${holds}</table>`
      + `<h3>Torch check</h3><table class="kv"><tr><th>A glow of</th><th class="n">Means</th></tr>${tells}</table></div>`;
  }
  /* what tells a stone apart at the counter (D-076: names carry no contents): its main gems, the ones no other stone of the
     line holds, and the host rocks it comes in */
  function stoneTells(o, lineOres) {
    const gems = o.minerals.filter((x) => x.layer === "gem").sort((a, b) => b.chance - a.chance);
    const others = new Set(lineOres.filter((x) => x !== o).flatMap((x) => x.minerals.filter((g) => g.layer === "gem").map((g) => g.id)));
    const own = gems.filter((g) => !others.has(g.id)).slice(0, 3).map((g) => g.id);
    const hosts = o.minerals.filter((x) => x.layer === "host" && MIN[x.id]).sort((a, b) => b.chance - a.chance).slice(0, 4).map((x) => x.id);
    const top = gems.slice(0, 4).map((g) => g.id), allOwn = lineOres.length > 1 && top.every((g) => !others.has(g));
    return `<p class="small">Holds ${esc(top.map(mname).join(", "))}${allOwn ? " <b>(no other stone here does)</b>" : lineOres.length > 1 && own.length ? ` · <b>only this one here:</b> ${esc(own.map(mname).join(", "))}` : ""}${hosts.length ? ` · in ${esc(hosts.map(mname).join(", "))}` : ""}</p>`;
  }
  /* gem-in-host combinations to avoid (extract build_extraction.avoid_pair): one row per gem and rating, the rocks it
     should not come in, and the ore's other rocks it frees well from */
  const AVOID = { cannot: "Cannot free it", breaks: "Gem breaks", slow: "Slow to free" };
  function avoidBlock(o, hosts) {
    if (!o.avoid || !o.avoid.length) return "";
    const rows = {};
    for (const a of o.avoid) {
      const k = [a.target, a.level, a.why, a.slow ? 1 : 0].join("|");
      (rows[k] = rows[k] || { a, rocks: [] }).rocks.push(a.waste);
    }
    const tr = Object.values(rows).map(({ a, rocks }) => {
      const bad = new Set(o.avoid.filter((b) => b.target === a.target).map((b) => b.waste));
      const fine = hosts.filter((g) => !bad.has(g.id));
      return `<tr><td>${mlink(a.target)}${fine.length ? `<div class="small dim">Fine in ${fine.map((g) => mlink(g.id)).join(", ")}</div>` : ""}</td>`
        + `<td class="small">${rocks.map(mlink).join(", ")}</td>`
        + `<td class="n ${a.level === "high" ? "bad" : "warn"}">${a.level === "high" ? "High" : "Medium"}<div class="small dim">${AVOID[a.why]}${a.slow ? ", slow" : ""}</div></td></tr>`;
    }).join("");
    return `<div class="win"><div class="title">Combinations to avoid</div><table class="kv"><tr><th>Gem</th><th>In rock</th><th class="n">Avoid</th></tr>${tr}</table></div>`;
  }
  /* merchant price per g (01 § Buying an ore): cost per voxel x abundance scale x the entry's random cost factor */
  function perG(o, s) {
    const cpv = s.costPerVoxelOverride != null ? s.costPerVoxelOverride : o.costPerVoxel;
    if (!cpv) return "";
    const k = cpv * lineAt(o, s).cost * oreBuy(), cf = s.costFactor || [], lo = k * (cf[0] != null ? cf[0] : 1), hi = k * (cf[1] != null ? cf[1] : 1);
    return `${trim(lo, 3)}${hi > lo + 1e-9 ? "–" + trim(hi, 3) : ""}<div class="small dim">per g</div>`;
  }
  /* one stone of a supply line (BUY-8, D-024): cost and average contents at the line's own licence, then its gems with
     the Torch colour in line; "also" names the other minerals of this vendor's line that glow the same */
  function torchTag(id, shades) {
    const m = MIN[id];
    if (!m || m.shade == null) return "";
    if (!m.torchVisible) return `<span class="dim">no glow</span>`;
    const also = (shades[m.shade] || []).filter((x) => x !== id);
    return `${swatch(m)}${esc(m.shade)}${also.length ? ` <span class="dim">· also ${esc(also.map(mname).join(", "))}</span>` : ""}`;
  }
  function stoneBlock(l, x, shades, many) {
    const o = ORE[x.ore], s = o.soldBy.find((y) => y.line === l.id), SA = atStone(o, s), r = SA.r;
    const m = oreBuy(), a = { costMin: r.costMin == null ? null : Math.round(r.costMin * m), costAvg: r.costAvg == null ? null : Math.round(r.costAvg * m), costMax: r.costMax == null ? null : Math.round(r.costMax * m), valueAvg: Math.round(r.value) };
    const gems = o.minerals.filter((g) => g.layer === "gem").map((g) => ({ g: SA.x(g), v: SA.x(g).perPiece || 0 }))
      .sort((p, q) => q.g.chance - p.g.chance || q.v - p.v);
    const glowHosts = o.minerals.filter((g) => g.layer === "host" && MIN[g.id] && MIN[g.id].torchVisible);
    const vmax = Math.max(0, ...gems.map((r) => r.v));
    const cost = a && a.costAvg != null ? `${n0(a.costAvg)} <span class="dim">(${n0(a.costMin)}–${n0(a.costMax)})</span>` : "–";
    const profit = a && a.valueAvg && a.costAvg != null ? a.valueAvg - a.costAvg : null;
    const val = a && a.valueAvg ? `${n0(a.valueAvg)}${profit != null ? ` <span class="${profit < 0 ? "bad" : "dim"}">(${profit < 0 ? "−" : ""}${n0(Math.abs(profit))} / ${profit < 0 ? "−" : ""}${pct(Math.abs(profit) / a.valueAvg)})</span>` : ""}` : "–";
    const bo = lineOdds(o, l.id);
    // bait gems sit in the gem list, red and worth 0: chance = this line's bait odds x the bait copy's chance of that cullet
    const decoys = o.minerals.filter((g) => g.layer === "decoy").map((g) => ({ id: g.id, chance: g.chance }))
      .concat(bo == null ? [] : o.bait.minerals.filter((g) => g.layer === "decoy").map((g) => ({ id: g.id, chance: bo * g.chance })));
    const cat = new Set(l.catalogue || []);   // BUY-18: gems on the seller's Mineral Catalogue are marked
    return `<div class="stone"><div class="stn"><a class="link" href="#/o/${encodeURIComponent(o.id)}" data-open="o:${esc(o.id)}">${esc(o.name)}</a>${many ? ` <span class="dim small">${pct(x.share)} of line</span>` : ""}</div>`
      + `<table class="kv"><tr><td>Purchase price</td><td class="n">${cost}</td></tr><tr><td>Contents value</td><td class="n">${val}</td></tr></table>`
      + `<table class="kv"><tr><th>Gem</th><th class="n">Holds it</th><th class="n">Piece</th><th class="n">Rough value</th></tr>${gems.map(({ g, v }) => `<tr${cat.has(g.id) ? ` class="oncat"` : ""}><td>${mlink(g.id)}<div class="small">${torchTag(g.id, shades)}</div></td><td class="n">${pct(g.chance)}</td><td class="n">${rangeTxt(g)}${countTxt(g) ? `<div class="small dim">${countTxt(g)} pcs</div>` : ""}</td><td class="n">${v ? n0(v) + bar(v, vmax) : "–"}</td></tr>`).join("")}${decoys.map((g) => `<tr class="bait"><td>${mlink(g.id)} <span class="small">bait</span><div class="small">${torchTag(g.id, shades)}</div></td><td class="n">${pct(g.chance)}</td><td class="n"></td><td class="n">0</td></tr>`).join("") || (gems.length ? "" : `<tr><td class="dim">No gems</td></tr>`)}</table>`
      + (glowHosts.length ? `<p class="small">Host rock: ${glowHosts.map((g) => `${mlink(g.id)} ${torchTag(g.id, shades)}`).join("; ")}</p>` : "") + `</div>`;
  }
  function lineBlock(l, open) {
    const ores = l.ores.filter((x) => ORE[x.ore]);
    const shades = {};
    for (const id of new Set(ores.flatMap((x) => ORE[x.ore].minerals.map((g) => g.id)))) {
      const m = MIN[id];
      if (m && m.torchVisible) (shades[m.shade] = shades[m.shade] || []).push(id);
    }
    const head = `<span class="lnn">${esc(l.name)}</span>${licBadge(l.licence)}<span class="dim small">${ores.length} stone${ores.length > 1 ? "s" : ""}</span>`;
    const key = l.catalogue && l.catalogue.length ? `<p class="small catkey"><i class="catm"></i>on this seller's Mineral Catalogue</p>` : "";
    return fold("l:" + l.id, "ln" + (licOn(l.licence) ? "" : " dim"), head, key + ores.map((x) => stoneBlock(l, x, shades, ores.length > 1)).join(""), open);
  }
  function sellerCard(id) {
    const s = SELL[id];
    if (!s) return null;
    return { title: esc(s.name), render: () => `<div class="win"><div class="title">Supply lines</div><table class="kv">`
      + (s.goodsPerDay ? `<tr><td>Stones offered per day</td><td class="n">${s.goodsPerDay}</td></tr>` : "")
      + (s.relicAddend ? `<tr><td>Extra relic chance</td><td class="n">+${pct(s.relicAddend)}</td></tr>` : "")
      + (s.quickeningAddend ? `<tr><td>Extra quickening chance</td><td class="n">+${pct(s.quickeningAddend)}</td></tr>` : "")
      + `</table>${s.lines.map(lineBlock).join("")}</div>` };
  }
  function effectCard(attr) {
    const e = EFF[attr];
    if (!e) return null;
    return { title: esc(e.name), render: () => {
      const gs = byReach(e), gmax = Math.max(0, ...gs.map((g) => Math.max(0, reachGain(e, g))));
      /* a weaker base per gram that still comes in pieces up to the faceting table's cap: its place among the group at the
         largest piece every gem can reach with all licences open (extract reach[last licence]) */
      const L9 = D.licences.length, cap = D.calc.gem.MaxFacetVoxelNum, sgn = e.lowerBetter ? -1 : 1;
      const capNote = (g) => {
        const r9 = reachOf(g, L9), base = 1 + e.gems.filter((x) => sgn * F.delta(e.op, x.value) > sgn * F.delta(e.op, g.value)).length;
        if (!r9 || r9[0] < cap || base === 1) return "";
        const at = 1 + e.gems.filter((x) => reachGain(e, x, L9) > reachGain(e, g, L9)).length;
        return `<div class="small ok">Lower base (#${base}), cuts ${cap} g: #${at} of ${e.gems.length} cuttable</div>`;
      };
      /* reach (D-095): [cuttable g, value, largest g, value as if a compact crystal, form]; kept weight per
         growth form and cut measured on generated stones (D-096, extract build_cutyield.py -> build_codex.py reach_at) */
      const gcell = (v, w, wall) => `${fmtEff(e.op, v)}<div class="small dim">${w} g${wall ? "<br>geode wall" : ""}</div>`;
      return `<div class="win"><div class="title">Gems ranked by cuttable strength</div><table class="kv"><tr><th>Gem</th><th class="n">Base</th><th class="n">Max size</th><th class="n">Cuttable</th><th class="n">From</th></tr>`
        + gs.map((g) => { const r = reachOf(g); return `<tr class="${r ? "" : "dim"}"><td>${mlink(g.id)}${g.beneficial ? "" : ` <span class="bad small">drawback</span>`}${capNote(g)}${bar(Math.max(0, reachGain(e, g)), gmax)}</td><td class="n">${fmtEff(e.op, g.value)}</td><td class="n">${r ? gcell(r[3], r[2]) : "–"}</td><td class="n">${r ? gcell(r[1], r[0], r[4] === "wall") : "–"}</td><td class="n">${licBadge(g.firstLicence)}</td></tr>`; }).join("")
        + `</table></div>`;
    } };
  }


  /* ---------------------------------------------------------------- Buying (BUY-1..3) */
  /* Buying = the sellers only (REV-6, BUY-1 dropped): the search keeps the sellers, lines and stones that can hold a mineral
     whose name matches; matching folds open while a search is on */
  function viewBuy() {
    const q = (st.buyQ || "").trim();
    return (q ? `<p class="small">Stones that can hold <b>${esc(q)}</b> · <a class="link" href="#" data-buyclear>Show all</a></p>` : "")
      + `<div id="buy-list">${buyBySeller()}</div>`;
  }
  const buyHit = () => { const q = (st.buyQ || "").trim().toLowerCase(); return q ? (o) => o.minerals.some((g) => MIN[g.id] && MIN[g.id].name.toLowerCase().includes(q)) : null; };
  /* By seller (BUY-7, BUY-8): one header per seller with the lit half of their guest sprite; supply lines fold under it */
  // Open all / Close all over a list of folds; pinned under the header on Buying (D-085), where the list runs long
  const foldAllBar = (pin) => `<div class="ctl acts${pin ? " foldbar" : ""}"><button class="btn" data-foldall="1">Open all</button><button class="btn" data-foldall="0">Close all</button></div>`;
  function buyBySeller() {
    const hit = buyHit(), keep = (l) => (hit ? Object.assign({}, l, { ores: l.ores.filter((x) => ORE[x.ore] && hit(ORE[x.ore])) }) : l);
    let h = "";
    for (const s of D.sellers) {
      const lines = s.lines.filter((l) => licOn(l.licence)).map(keep).filter((l) => l.ores.length);
      if (!lines.length) continue;
      const head = `${s.portrait ? `<img class="pt" src="${esc(s.portrait)}" alt="" loading="lazy">` : ""}<div class="selt"><div class="nm">${esc(s.name)}</div><div class="sub">${licBadge(lines[0].licence)}${lines.length > 1 ? ` – ${licBadge(lines[lines.length - 1].licence)}` : ""}</div></div>`;
      h += fold("s:" + s.id, "sel win", head, lines.map((l) => lineBlock(l, !!hit)).join("")
        + `<p class="small"><a class="link" href="#/s/${encodeURIComponent(s.id)}" data-open="s:${esc(s.id)}">Open ${esc(s.name)}</a></p>`, !!hit);
    }
    const auc = D.auctions.map((a) => ({ a, ores: D.ores.filter((o) => o.auction.some((x) => x.hall === a.name && aucOn(x)) && (!hit || hit(o))) })).filter((x) => x.ores.length);
    if (auc.length && st.top >= D.auctionLicence) {
      h += fold("s:auctions", "sel win", `<div class="selt"><div class="nm">Auctions</div></div>`, auc.map(({ a, ores }) => fold("l:auc:" + a.name, "ln",
        `<span class="lnn">${esc(a.name)}</span>${licBadge(st.top)}`, `<ul class="rows">${ores.sort((x, y) => !!x.auction.find((q) => q.hall === a.name).special - !!y.auction.find((q) => q.hall === a.name).special || x.name.localeCompare(y.name)).map((o) => {
        const x = o.auction.find((q) => q.hall === a.name && aucOn(q));
        const gems = o.minerals.filter((g) => g.layer === "gem").sort((p, q) => q.chance - p.chance).slice(0, 4).map((g) => gemTag(g.id));
        return `<li class="row" data-open="o:${esc(o.id)}" style="grid-template-columns:1fr auto"><div style="min-width:0"><div class="nm">${esc(o.name)}</div><div class="sub">${gems.join(", ")}</div>${x.special ? `<div class="sub dim">${aucTxt(x)}</div>` : ""}</div><div class="val small">${licBadge(x.min)}</div></li>`;
      }).join("")}</ul>`)).join(""));
    }
    if (!hit) h += itemSellerFolds();
    if (!h && hit) return `<p>No seller at the licences you chose has a stone holding “${esc(st.buyQ.trim())}”.</p>`;
    return h ? foldAllBar(true) + h : `<p>No seller at the licences you chose.</p>`;
  }

  /* item sellers (BUY-15): what each one stocks at the chosen licences and its price at the chosen difficulty,
     folded by kind when a seller stocks more than one */
  const ITEM_KINDS = [["tool", "Tools", "tool"], ["consumable", "Consumables", "consumable"], ["blueprint", "Blueprints", "blueprint"], ["book", "Skill books", "skill book"], ["indulgence", "Indulgences", "indulgence"]];
  function itemSellerFolds() {
    const iRow = (g) => `<li class="row st"><img class="ii" src="${esc(g.icon)}" alt="" loading="lazy"><div style="min-width:0"><div class="nm">${esc(g.name)}</div><div class="sub">${licBadge(g.licence)}${g.points ? ` · ${g.points} skill point${g.points > 1 ? "s" : ""}` : ""}${g.stock > 1 ? ` · ${g.stock} a visit` : ""}</div></div><div class="val">${n0(F.itemPrice(D.calc, g, st.diff))}</div></li>`;
    let h = "";
    for (const s of D.itemSellers) {
      const gs = s.goods.filter((g) => licOn(g.licence));
      if (!gs.length) continue;
      const kinds = ITEM_KINDS.filter(([k]) => gs.some((g) => g.kind === k));
      const head = `${s.portrait ? `<img class="pt" src="${esc(s.portrait)}" alt="" loading="lazy">` : ""}<div class="selt"><div class="nm">${esc(s.name)}</div><div class="sub">${licBadge(gs[0].licence)}</div></div>`;
      h += fold("s:" + s.id, "sel win", head, kinds.length > 1
        ? kinds.map(([k, n]) => fold("l:item:" + s.id + ":" + k, "ln", `<span class="lnn">${n}</span>`, `<ul class="rows">${gs.filter((g) => g.kind === k).map(iRow).join("")}</ul>`)).join("")
        : `<ul class="rows">${gs.map(iRow).join("")}</ul>`);
    }
    return h;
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
      + `</table></div>`;
  }
  function stoneTakers(o) {
    const SA = atStone(o), gems = o.minerals.filter((g) => takersOf(g.id).length).map(SA.x).sort((a, b) => b.chance - a.chance);
    if (!gems.length) return "";
    return `<table class="kv"><tr><th>Mineral</th><th class="n">Holds it</th><th class="n">Piece</th></tr>${gems.map((g) => `<tr><td>${mlink(g.id)}<div class="small">${takersOf(g.id).map((x) => `${custLink(x.c)} <span class="dim">${pct(x.p)}</span>`).join(" · ")}</div></td><td class="n">${pct(g.chance)}</td><td class="n">${pieceTxt(g)}</td></tr>`).join("")}</table>`;
  }
  function sellByStone() {
    const open = D.ores.filter((o) => (o.soldBy.some((x) => licOn(x.licence)) || o.auction.some(aucOn)) && o.minerals.some((g) => takersOf(g.id).length))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!open.length) return `<p>No stone you can buy at these licences holds a mineral a commission takes.</p>`;
    if (!open.some((o) => o.id === st.sellOre)) st.sellOre = open[0].id;
    const o = ORE[st.sellOre];
    return `<div class="ctl"><label>Stone<select data-set="sellOre">${open.map((x) => `<option value="${esc(x.id)}"${x.id === o.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label></div>`
      + `<p class="small"><a class="link" href="#/o/${encodeURIComponent(o.id)}" data-open="o:${esc(o.id)}">Open ${esc(o.name)}</a></p>`
      + `<div class="win"><div class="title">Who takes what it holds</div>${stoneTakers(o)}</div>`;
  }
  function viewSell() {
    const sw = `<div class="ctl"><div class="switch">${[["customers", "Customers"], ["bycust", "By customer"], ["stone", "By stone"]].map(([k, n]) => `<button data-sellmode="${k}" class="${st.sellMode === k ? "on" : ""}">${n}</button>`).join("")}</div></div>`;
    return sw + (st.sellMode === "stone" ? sellByStone() : st.sellMode === "bycust" ? sellByCustomer() : sellCustomers());
  }
  function sellCustomers() {
    const rows = D.selling.customers.map(custSummary).filter(Boolean).sort((a, b) => b.mid.factor - a.mid.factor || b.top.factor - a.top.factor);
    if (!rows.length) return `<p>No customer offers commissions at the licences you chose.</p>`;
    const mmax = Math.max(...rows.map((r) => r.mid.shown)), tmax = Math.max(...rows.map((r) => r.top.shown));
    const types = (r) => [...new Set(r.lines.map((l) => TYPE[l.type]))].join(", ");
    let h = `<div class="win"><div class="title">Who pays the most</div><table class="kv"><tr><th>Customer</th><th class="n">Typical</th><th class="n">Best</th></tr>`
      + rows.map((r) => `<tr><td><a class="link" href="#/c/${encodeURIComponent(r.c.id)}" data-open="c:${esc(r.c.id)}">${esc(r.c.name)}</a><div class="small dim">${esc(types(r))}</div></td>`
        + `<td class="n">${bonus(r.mid)}${bar(r.mid.shown, mmax)}</td><td class="n">${bonus(r.top)}${bar(r.top.shown, tmax)}<div class="small dim">${pct(r.top.p)} of offers</div></td></tr>`).join("")
      + `</table></div>`;
    const conds = new Map();
    for (const r of rows) for (const l of r.lines) for (const c of l.conditions) if (!conds.has(c.label)) conds.set(c.label, c.factor);
    const cl = [...conds].sort((a, b) => b[1] - a[1]);
    h += `<div class="win"><div class="title">What raises the bonus</div><table class="kv">`
      + cl.map(([n, f]) => `<tr><td>${esc(n)}</td><td class="n ${f > 1 ? "" : "warn"}">${f > 1 ? plus(f) : "No bonus"}</td></tr>`).join("")
      + `</table></div>`;
    return h;
  }
  /* By customer (SEL-6): one header per commission customer with their seated counter sprite, as By seller; the card folds under it */
  function sellByCustomer() {
    const rows = D.selling.customers.map(custSummary).filter(Boolean);
    if (!rows.length) return `<p>No customer offers commissions at the licences you chose.</p>`;
    let h = "";
    for (const r of rows) {
      const c = r.c, lo = Math.min(...r.lines.map((l) => l.licences[0])), hi = Math.max(...r.lines.map((l) => l.licences[1]));
      const head = `${c.portrait ? `<img class="pt" src="${esc(c.portrait)}" alt="" loading="lazy">` : ""}<div class="selt"><div class="nm">${esc(c.name)}</div>`
        + `<div class="sub">${esc([...new Set(r.lines.map((l) => TYPE[l.type]))].join(", "))}</div><div class="sub">${licSpan([lo, hi])} · ${bonus(r.mid)} typical, ${bonus(r.top)} best</div></div>`;
      h += fold("c:" + c.id, "sel win", head, custBody(c) + `<p class="small"><a class="link" href="#/c/${encodeURIComponent(c.id)}" data-open="c:${esc(c.id)}">Open ${esc(c.name)}</a></p>`);
    }
    return foldAllBar() + h;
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
      }).join("") + `</table></details>`;
  }
  function customerCard(id) {
    const c = CUST[id];
    if (!c) return null;
    // REV-11: the card opens with the customer's counter render as a banner; no render (Pigment Master, D-048), no banner
    return { title: esc(c.name), render: () => (c.portrait ? `<div class="banner"><img src="${esc(c.portrait)}" alt=""></div>` : "") + finder(c) + cutKeep(c) + custBody(c),
      bind: (b) => b.addEventListener("change", (e) => {
        const k = e.target.dataset.cf, q = e.target.dataset.fc;
        if (k) st.cf[k] = e.target.value; else if (q) st.fc[q] = e.target.value; else return;
        persist(); drawOv(true);
      }) };
  }
  /* commission finder (REV-12): what a commission asks for (a named mineral, a family or a colour pair, with a minimum gem
     grade and weight) -> the stones open at your licence that can hold a fitting gem that large: the mineral's piece range in
     that stone at the line's licence scale (atStone, formulas.js stoneOf) must reach the weight. Choices come from this
     customer's own commissions. */
  function finder(c) {
    const f = st.cf, L = c.lines, named = [...new Set(L.flatMap((l) => l.exact))].filter((id) => MIN[id]).sort((a, b) => mname(a).localeCompare(mname(b)));
    const fams = [...new Set(L.flatMap((l) => l.families))].filter((id) => FAM[id]), cols = new Set(L.flatMap((l) => l.colors));
    const pairs = [...new Set(D.minerals.flatMap((m) => m.colourPairs || []))].filter((p) => p.split(" + ").every((x) => cols.has(x))).sort();
    const opts = [["", "Any mineral"]].concat(named.map((id) => ["m:" + id, mname(id)]), fams.map((id) => ["f:" + id, FAM[id].name + " (family)"]), pairs.map((p) => ["c:" + p, p]));
    if (!opts.some(([k]) => k === f.ask)) f.ask = "";
    const fits = (m) => m.role === "gem" && (!f.ask || (f.ask[0] === "m" ? m.id === f.ask.slice(2) : f.ask[0] === "f" ? m.family === f.ask.slice(2) : (m.colourPairs || []).includes(f.ask.slice(2))))
      && (m.gemRank || 0) >= (+f.rank || 0);
    const w = Math.max(0, +f.weight || 0), out = [];
    for (const o of D.ores) {
      const ln = o.soldBy.find((x) => licOn(x.licence));
      if (!ln) continue;
      const SA = atStone(o, ln), ms = o.minerals.filter((g) => g.layer === "gem" && MIN[g.id] && fits(MIN[g.id])).map((g) => SA.x(g)).filter((g) => (g.maxPiece || g.avgPiece || 0) >= w);
      if (ms.length) out.push({ o, ln, ms });
    }
    out.sort((a, b) => Math.max(...b.ms.map((g) => g.chance)) - Math.max(...a.ms.map((g) => g.chance)));
    const list = !out.length ? `<p class="dim">No stone open at your licence can hold that.</p>`
      : `<table class="kv"><tr><th>Stone</th><th>Fitting gems</th></tr>${out.slice(0, 30).map((r) => `<tr><td>${olink(r.o.id)}<div class="small dim">${esc(sellersOf(r.o).join(", "))}</div></td><td>${r.ms.map((g) => `${gemTag(g.id)} <span class="dim small">${pct(g.chance)} · up to ${n0(g.maxPiece || g.avgPiece)} g</span>`).join("<br>")}</td></tr>`).join("")}</table>`
        + (out.length > 30 ? `<p class="small dim">${out.length - 30} more; narrow the search.</p>` : "");
    return fold("cf:" + c.id, "ln", `<span class="lnn">Find stones for a commission</span>`, `<div class="ctl"><label>Asks for<select data-cf="ask">${opts.map(([k, n]) => `<option value="${esc(k)}"${k === f.ask ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label></div>`
      + `<div class="ctl"><label>Min. gem grade<input type="number" inputmode="numeric" min="0" max="9" step="1" value="${esc(f.rank)}" data-cf="rank"></label><label>Min. weight (g)<input type="number" inputmode="decimal" min="0" step="1" value="${esc(f.weight)}" data-cf="weight"></label></div>` + list);
  }
  function custBody(c) {
    const on = c.lines.filter(lineOn), lines = on.length ? on : c.lines;
    // REV-10: the licence (and story step) from which the customer can come to the counter at all
    let h = `<p class="small">Visits from ${licBadge(c.from)}${c.story ? ` <span class="dim">· ${esc(c.story)}</span>` : ""}</p>`
      + (on.length ? "" : `<p class="dim">No commissions from ${esc(c.name)} at the licences you chose; showing all.</p>`);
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
    return h;
  }

  /* ---------------------------------------------------------------- Jewellery (JWL-1..3) */
  function viewJewellery() {
    const sw = `<div class="ctl"><div class="switch">${[["effects", "Best gems"], ["loadout", "Plan a loadout"]].map(([k, n]) => `<button data-jwmode="${k}" class="${st.jwMode === k ? "on" : ""}">${n}</button>`).join("")}</div></div>`;
    return sw + (st.jwMode === "loadout" ? jwLoadout() : jwEffects());
  }
  /* tiers by achievable strength (REV-8): a gem's worn effect at the largest piece it can come in by your licence, with the
     best open cut (extract reach[licence]); a weak base on a big crystal can outrank a strong base on a small gem */
  const reachOf = (g, L) => (g.reach && g.reach[(L || st.top) - 1]) || null;
  const reachGain = (e, g, L) => { const r = reachOf(g, L); return r ? (e.lowerBetter ? -1 : 1) * F.delta(e.op, r[1]) : -Infinity; };
  const byReach = (e) => e.gems.slice().sort((a, b) => reachGain(e, b) - reachGain(e, a) || Math.abs(F.delta(e.op, b.ref)) - Math.abs(F.delta(e.op, a.ref)));
  function bestOpen(e) { return byReach(e).find((g) => g.beneficial && reachOf(g)); }
  function jwEffects() {
    const good = D.effects.filter((e) => e.gems.some((g) => g.beneficial));
    const bad = D.effects.filter((e) => !e.gems.some((g) => g.beneficial));
    const row = (e) => {
      const b = bestOpen(e), L9 = D.licences.length;
      const top = e.gems.filter((g) => g.beneficial && reachOf(g, L9)).sort((x, y) => reachGain(e, y, L9) - reachGain(e, x, L9))[0];
      const later = top && (!b || (top.id !== b.id && reachGain(e, top, L9) > reachGain(e, b, L9))) && !licOn(top.firstLicence);
      const sub = b ? `Best open: ${gemTag(b.id)} ${fmtEff(e.op, b.value)} · ${reachOf(b)[0]} g${reachOf(b)[4] === "wall" ? " geode wall" : ""}${later ? ` · strongest later: ${gemTag(top.id)} (${esc(licShort(top.firstLicence))})` : ""}`
        : `${e.gems.length} gem${e.gems.length > 1 ? "s" : ""}, none sold at your licences${e.gems.some((g) => !g.firstLicence) ? " (story or quest only)" : ""}`;
      return `<li class="row${b || !e.gems.some((g) => g.beneficial) ? "" : " off"}" data-open="e:${e.attribute}" style="grid-template-columns:1fr auto"><div style="min-width:0"><div class="nm">${esc(e.name)}</div><div class="sub">${sub}</div></div><div class="val">${b ? fmtEff(e.op, reachOf(b)[1]) : "–"}<div class="small dim">cuttable</div></div></li>`;
    };
    return `<div class="win"><div class="title">Effects</div><ul class="rows">${good.map(row).join("")}</ul></div>`
      + (bad.length ? `<div class="win"><div class="title">Drawbacks only</div><ul class="rows">${bad.map(row).join("")}</ul></div>` : "");
  }
  // a worn gem's modifiers: the mineral's effects at its gem power, then Jewellery Attribute Effects on the favourable ones
  function wornEffects(mineral, power) {
    const m = MIN[mineral];
    if (!m || !m.effects) return [];
    const p = Math.max(0, +power || 0);
    return m.effects.map((e) => ({ attribute: e.attribute, name: e.name, op: e.op, value: F.scaleAdornment(e.op, F.scaleEffect(e.op, e.value, p), tv("JewelryEffect"), e.lowerBetter) }));
  }
  const slotEffects = (slot) => wornEffects(slot.gem, slot.power);
  function jwLoadout() {
    const gems = D.minerals.filter((m) => m.role === "gem" && m.effects);
    const opts = (cur) => `<option value="">No gem</option>` + D.effects.filter((e) => e.gems.length).map((e) => `<optgroup label="${esc(e.name)}">${e.gems.filter((g) => MIN[g.id].effects).map((g) => `<option value="${esc(g.id)}"${g.id === cur ? " selected" : ""}${licOn(g.firstLicence) ? "" : ' class="dim"'}>${esc(mname(g.id))} ${fmtEff(e.op, g.value)}${licOn(g.firstLicence) ? "" : " · " + (licShort(g.firstLicence) || "not sold")}</option>`).join("")}</optgroup>`).join("");
    void gems;
    let h = `<div class="win"><div class="title">Loadout</div><p class="small">Jewellery Attribute Effects <b>×${trim(tv("JewelryEffect"), 3)}</b> from your talents · <a class="link" href="#/talents">Set talents</a></p>`;
    D.slots.forEach((s, i) => {
      const sl = st.slots[i];
      const eff = slotEffects(sl);
      h += `<div class="slot"><div class="sn">${esc(s.name)}</div><select data-slot="${i}" aria-label="${esc(s.name)} gem">${opts(sl.gem)}</select>`
        + `<input type="number" inputmode="decimal" step="0.05" min="0" value="${sl.power}" data-power="${i}" aria-label="${esc(s.name)} gem power" title="Gem power">`
        + `<div class="se">${MIN[sl.gem] ? gemTag(sl.gem) + " · " : ""}${eff.length ? eff.map((e) => `${esc(e.name)} ${fmtEff(e.op, e.value)}`).join(" · ") : "Gem power " + trim(+sl.power || 0, 2)}</div></div>`;
    });
    h += `<p><button class="btn" data-act2="clear">Clear the loadout</button></p></div>`;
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
      h += `</table>`;
    }
    return h + `</div>`;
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

  /* Cut or keep (REV-13, moves PRC-6 into the customers that buy cut gems or jewellery): one rough gem in hand, three
     ways to spend it. Keep rough for a later ore commission (that mineral's typical ore-commission bonus at your licence),
     or cut it (cut bonus, score, weight lost) for this customer's gem commission, or set it alone in jewellery with a base
     metal (formulas.js jewelryValue) for their jewellery commission. Commissions pay the piece's value x the offer's bonus
     x Money from Completing Commissions, as the Ledger counts them. */
  function cutKeep(c) {
    const types = new Set(c.lines.filter(lineOn).map((l) => l.type));
    if (!types.has("Gem") && !types.has("Jewelry")) return "";
    const f = st.fc;
    const takes = new Set(c.lines.filter((l) => lineOn(l) && l.type !== "Ore").flatMap((l) => l.accepts.map((a) => a.id)));
    const gems = fcGems.filter((m) => takes.has(m.id));
    if (!gems.length) return "";
    if (!gems.some((m) => m.id === f.mineral)) f.mineral = gems[0].id;
    const num = (k, label, step) => `<label>${label}<input type="number" inputmode="decimal" min="0" step="${step}" value="${esc(f[k])}" data-fc="${k}"></label>`;
    const sel = (k, label, opts) => `<label>${label}<select data-fc="${k}">${opts}</select></label>`;
    const o = (list, cur) => list.map(([k, n]) => `<option value="${esc(k)}"${k === cur ? " selected" : ""}>${esc(n)}</option>`).join("");
    const metals = (C.jewelry || {}).metals || [];
    if (!metals.some((x) => x.id === f.metal)) f.metal = (metals[0] || {}).id || "";
    const x = fcInputs(), k = C.gem, rgm = tv("RequestGainMoney"), ct = CUT[f.cut] || CUT[REF.cut];
    const rough = F.roughValue(C, x.stone), oreF = F.commissionMean(D.selling.customers, x.m.id, st.top, "Ore");
    const g = F.gem(C, Object.assign({}, x.stone, { weight: x.stone.weight * x.keep, addend: ct.addend, score: x.score }));
    const gemF = F.commissionMean([c], x.m.id, st.top, "Gem"), jwF = F.commissionMean([c], x.m.id, st.top, "Jewelry");
    const can = x.stone.weight >= k.MinFacetVoxelNum && x.stone.weight <= k.MaxFacetVoxelNum && 1 - x.stone.purity <= k.MaxFacetImpurityRate;
    const opts = [{ t: oreF ? "Keep it rough for an ore commission" : "Sell it rough (no ore commission takes it)", v: oreF ? rough * oreF * rgm : rough * oreSell(), keep: true }];
    if (gemF && can) opts.push({ t: `Cut it for ${esc(c.name)}`, v: g.price * gemF * rgm });
    if (jwF && can) opts.push({ t: `Set it in jewellery for ${esc(c.name)}`, v: F.jewelryValue(C, [g.price], f.metal) * jwF * rgm, sub: (metals.find((m) => m.id === f.metal) || {}).name });
    const best = opts.reduce((a, b) => (b.v > a.v ? b : a)), max = best.v;
    const warn = can ? "" : `<p class="bad small">The faceting table takes ${k.MinFacetVoxelNum}–${k.MaxFacetVoxelNum} g stones with at most ${pct(k.MaxFacetImpurityRate)} impurity.</p>`;
    const body = `<div class="ctl">${sel("mineral", "Gem", o(gems.map((m) => [m.id, m.name]), f.mineral))}${sel("quality", "Quality", o(C.qualities.map((q) => [q.id, q.name]), f.quality))}</div>`
      + `<div class="ctl">${num("weight", "Weight (g)", 1)}${num("damage", "Breakage %", 0.5)}${num("purity", "Purity %", 0.5)}</div>`
      + `<div class="ctl">${sel("cut", "Cut", o(C.cuts.filter(cutOpen).map((q) => [q.id, `${q.name} +${Math.round(q.addend * 100)}%`]), f.cut))}${num("score", "Cut score", 1)}${num("keep", "Weight kept %", 1)}</div>`
      + (jwF ? `<div class="ctl">${sel("metal", "Jewellery metal", o(metals.map((m) => [m.id, m.name]), f.metal))}</div>` : "") + warn
      + `<table class="kv">${opts.map((r) => `<tr><td>${r.t}${r.sub ? `<div class="small dim">${esc(r.sub)}</div>` : ""}</td><td class="n${r === best ? " ok" : ""}">${n0(r.v)}${bar(r.v, max)}</td></tr>`).join("")}</table>`
      + `<p class="${best.keep ? "warn" : "ok"}"><b>${best.keep ? "Keep it rough" : best.t}</b></p>`;
    return fold("ck:" + c.id, "ln", `<span class="lnn">Cut or keep a gem</span>`, body);
  }

  /* ---------------------------------------------------------------- Talents (TAL-1, TAL-2) */
  // the game's node look (WBP_Talent): frame per FrameStyle, frame warm when the prerequisites are lit, icon copper when lit,
  // the whole node greyed x0.42 while a prerequisite is missing; wires full when the talent is lit, else 48 % (ConnectWire)
  const wideTree = matchMedia("(min-width: 900px)");
  wideTree.addEventListener("change", () => { if (tab === "talents") render(); });
  const tstate = (t) => (lit.has(t.id) ? "lit" : F.canLight(t, lit) ? "open" : "locked");
  function tcanvas(ts) {
    const xs = ts.map((t) => t.x), ys = ts.map((t) => t.y), x0 = Math.min(...xs), y0 = Math.min(...ys);
    const W = Math.max(...xs) - x0 + 1, H = Math.max(...ys) - y0 + 1, ids = new Set(ts.map((t) => t.id));
    const c = (v) => (v + 0.5).toFixed(1), q = (v, n) => ((100 * v) / n).toFixed(3) + "%";
    const wires = ts.flatMap((t) => t.prerequisites.filter((p) => ids.has(p)).map((p) => `<line x1="${c(TBY[p].x - x0)}" y1="${c(TBY[p].y - y0)}" x2="${c(t.x - x0)}" y2="${c(t.y - y0)}"${lit.has(t.id) ? ' class="on"' : ""}/>`)).join("");
    const nodes = ts.map((t) => `<button type="button" class="tn ${tstate(t)}${t.id === st.talSel ? " sel" : ""}" data-tal="${esc(t.id)}" aria-pressed="${lit.has(t.id)}" aria-label="${esc(t.name)}" style="left:${q(t.x - x0, W)};top:${q(t.y - y0, H)};width:${q(1, W)};height:${q(1, H)}">`
      + `<i class="tf" style="--m:url('${abs(TAL.frames[t.style])}')"></i><i class="ti" style="--m:url('${abs(t.icon)}')"></i>${t.cost > 1 ? `<b class="tk">${t.cost}</b>` : ""}</button>`).join("");
    return `<div class="tcv" style="aspect-ratio:${W}/${H};max-width:${W * 64}px"><svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${wires}</svg>${nodes}</div>`;
  }
  function talInfo() {
    const t = TBY[st.talSel];
    if (!t) return "";
    const s = tstate(t), miss = t.prerequisites.filter((p) => !lit.has(p)).map((p) => TBY[p].name);
    return `<div class="tinfo"><div class="tin">${esc(t.name)}<span class="dim small"> · ${t.cost} point${t.cost > 1 ? "s" : ""}</span></div>`
      + `<div class="small">${esc(t.description)}</div>`
      + (t.effects.length ? `<div class="small dim">${t.effects.map((e) => esc(e.display)).join(" · ")}</div>` : "")
      + `<div class="small ${s === "lit" ? "ok" : s === "open" ? "" : "bad"}">${s === "lit" ? "Lit · tap again to unlight" : s === "open" ? "Tap to light" : "Light " + esc(miss.join(" and ")) + " first"}</div>`
      + (talUndo ? `<p><button class="btn" data-talact="undo">Undo</button></p>` : "") + `</div>`;
  }
  function fmtAttr(a, v) {
    if (a.showInPercent) return pct(v);
    if (a.displayStyle === "INT") return a.prefix + n0(v) + a.suffix;
    return a.base === 1 ? "×" + trim(v, 3) : a.prefix + trim(v, 2) + a.suffix;
  }
  // attributes the app's own numbers follow (TAL-5)
  const TAL_USED = { OreSell: "rough and contents values", FacetedGemSell: "cut gem values", JewelryEffect: "worn jewellery effects" };
  function viewTalents() {
    const pts = F.pointsSpent(TREE, lit), sel = TBY[st.talSel];
    let h = `<div class="win"><div class="title">Talent tree</div><div class="ctl tl-head"><span>${lit.size ? `<b>${lit.size}</b> lit · <b>${pts}</b> point${pts > 1 ? "s" : ""} spent` : `<span class="dim">Tap the talents you have lit.</span>`}</span>`
      + (lit.size || talUndo ? `<span>${talUndo && !sel ? `<button class="btn" data-talact="undo">Undo</button> ` : ""}${lit.size ? `<button class="btn" data-talact="clear">Clear talents</button>` : ""}</span>` : "") + `</div>`;
    if (wideTree.matches) h += tcanvas(TREE) + talInfo();
    else for (const f of TAL.fields) h += `<h3>${esc(f.name)}</h3>` + tcanvas(TREE.filter((t) => t.field === f.id)) + (sel && sel.field === f.id ? talInfo() : "");
    h += `</div><div class="win"><div class="title">Attribute totals</div>`;
    const rows = TAL.attributes.filter((a) => talT[a.id]);
    if (!rows.length) return h + `<p class="dim">Light a talent to see what it changes.</p></div>`;
    h += `<table class="kv"><tr><th>Attribute</th><th class="n">Without</th><th class="n">With</th></tr>`;
    for (const a of rows) {
      const r = talT[a.id], better = a.lowerBetter ? r.value < r.base : r.value > r.base;
      h += `<tr><td>${esc(a.name)}${TAL_USED[a.id] ? `<div class="small dim">in the ${TAL_USED[a.id]} here</div>` : ""}</td><td class="n dim">${fmtAttr(a, r.base)}</td><td class="n ${better ? "ok" : "bad"}">${fmtAttr(a, r.value)}</td></tr>`;
    }
    return h + `</table></div>`;
  }
  function talNote() {
    const k = [["Ore Sell", oreSell()], ["Faceted Gem Sell", gemSell()], ["Jewellery Attribute Effects", tv("JewelryEffect")]].filter(([, v]) => Math.abs(v - 1) > 1e-9);
    return k.length ? `Values include your talents: ${k.map(([n, v]) => `${n} ×${trim(v, 3)}`).join(" · ")}.<br>` : "";
  }

  /* ---------------------------------------------------------------- Ledger (LED-1..6, LED-8; D-036, SPEC § 5.11) */
  // the player's own record, kept in the profile store (st.led); expected values come from the same functions as Buying
  // and Faceting at the entry's licence and difficulty with the lit talents (P8)
  const LINE = {};
  for (const s of D.sellers) for (const l of s.lines) LINE[l.id] = { s, l };
  /* the Auction as a purchase seller (D-094): one line per hall, holding every ore that hall lots (house and special lots,
     03_auctions.md); which of them are on is the licence's (aucOn rule at the buy's licence) */
  const AUC = { id: "Auction", name: "Auction", lines: D.auctions.map((a) => ({ id: "AUC:" + a.id, name: a.name, hall: a.name, licence: a.licences[0],
    ores: D.ores.filter((o) => o.auction.some((x) => x.hall === a.name)).map((o) => ({ ore: o.id })) })) };
  SELL[AUC.id] = AUC;
  for (const l of AUC.lines) LINE[l.id] = { s: AUC, l };
  const aucLot = (o, l, lic) => (l.hall ? o.auction.find((x) => x.hall === l.hall && x.min != null && x.min <= lic && lic <= (x.max != null ? x.max : 99)) : null);
  // a line's ores at a licence: a hall lots only what that licence opens (all of them if none is open, so an old buy keeps its stone)
  const lineOres = (l, lic) => { const all = l.ores.filter((x) => ORE[x.ore]); if (!l.hall) return all; const on = all.filter((x) => aucLot(ORE[x.ore], l, lic)); return on.length ? on : all; };
  let seq = 0;
  const uid = () => Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 5);
  const num = (v) => Math.max(0, +v || 0);
  const stoneOfLed = (id) => st.led.stones.find((x) => x.id === id);
  const pieceOf = (s, id) => s.pieces.find((x) => x.id === id);
  const allPieces = () => st.led.stones.flatMap((s) => s.pieces.map((p) => ({ s, p })));
  /* relics (LED-50): found in a stone and kept beside its pieces (s.relics: relic id, in stock / sold / on display in a
     relic cabinet); a sale counts toward its stone. Only the relic buyers take them (D.relics.buyers), Allure 0 */
  const RELIC = Object.fromEntries(D.relics.items.map((r) => [r.id, r]));
  const relicsOf = (s) => s.relics || [];
  const allRelics = () => st.led.stones.flatMap((s) => relicsOf(s).map((r) => ({ s, r })));
  const RELIC_BUYERS = D.relics.buyers.map((b) => [b.id, b.name]);
  const relicBuyerName = (k) => (RELIC_BUYERS.find((b) => b[0] === k) || [k, k === "Other" ? "Other buyer" : k])[1];
  const relicName = (r) => (RELIC[r.relic] ? RELIC[r.relic].name : "Unknown relic");
  const relicTag = (r) => `<i class="gi in" style="--m:url('${abs(D.ui.relic)}');--c:#d9b46a" aria-hidden="true"></i>${esc(relicName(r))}`;
  // the relics a stone can hold: the ore's own list, else its pool (the Archaeologist swaps two pools), with each one's share
  function relicPool(s) {
    const o = !s.start && !s.gift && ORE[s.ore];
    if (!o) return [];
    if (o.relics) return o.relics.map((id) => ({ id, share: 1 / o.relics.length }));
    const sw = LINE[s.line] && LINE[s.line].s.id === D.relics.swap.merchant && D.relics.swap.pools[o.relicPool];
    return D.relics.pools[sw || o.relicPool] || [];
  }
  const lastDay = () => Math.max(1, ...st.led.stones.map((s) => s.day), ...allPieces().filter((x) => x.p.sale).map((x) => x.p.sale.day), ...allRelics().filter((x) => x.r.sale).map((x) => x.r.sale.day), ...st.led.jewels.filter((j) => j.sale).map((j) => j.sale.day),
    ...["jewels", "income", "costs", "licences", "reserve"].flatMap((k) => st.led[k].map((x) => x.day)));
  // the Auction takes cut gems and jewellery only (D-093), so a rough sale leaves it out
  const BUYERS = [...D.selling.customers.map((c) => [c.id, c.name]), ["Auction", "Auction"], ["Ore", "Ore buyer"], ["Other", "Other buyer"]];
  const buyersFor = (form) => (form === "raw" ? BUYERS.filter((b) => b[0] !== "Auction") : BUYERS);
  // default buyer per sale form: rough to the Collector, cut (and jewellery) to the Satin-White Lady; old "Commission" records map onto these
  const custId = (name) => (D.selling.customers.find((c) => c.name === name) || BUYERS[0]).id;
  const DEF_BUYER = { raw: custId("Collector"), cut: custId("Satin-White Lady") };
  const buyerName = (k) => (BUYERS.find((b) => b[0] === k) || [k, k])[1];
  // money entries that are not a stone or a piece sale: income (LED-11) and losses (LED-20); one form for both
  const INCOME = [["auction", "Auction"], ["event", "Scripted event"], ["other", "Other income"]];
  const COSTS = [["tool", "Tool"], ["upgrade", "Tool upgrade"], ["house", "Shop upgrade"], ["book", "Skill book"], ["consumable", "Consumable"], ["repair", "Repair"], ["item", "Item"], ["other", "Other loss"]];
  // item purchases (LED-31): a cost kind -> the item kinds the item sellers stock under it (D.itemSellers, BUY-15)
  const ITEM_SRC = { tool: ["tool", "blueprint"], book: ["book"], consumable: ["consumable", "indulgence"] };
  const ITEM = {};
  for (const s of D.itemSellers) for (const g of s.goods) ITEM[s.id + "|" + g.id] = { s, g };
  // one-time goods (D-073): stock that never restocks (restock "none": tools, skill books, blueprints) is bought once
  const onceItem = (g) => g.restock === "none";
  const boughtItem = (id, but) => st.led.costs.some((x) => x !== but && ITEM_SRC[x.source] && x.item === id);
  const itemsLeft = (src) => D.itemSellers.some((s) => s.goods.some((g) => ITEM_SRC[src].includes(g.kind) && !(onceItem(g) && boughtItem(g.id))));
  /* tool upgrades (LED-37, D.toolUpgrades): the Tool Station sells only the tier after the one a stat is at and drops a maxed
     stat, so a stat's level = the number of its upgrades logged; tier 0 is the tool as bought */
  const TOOLUP = Object.fromEntries(D.toolUpgrades.map((t) => [t.id, t]));
  const ups = (tool, stat, but) => st.led.costs.filter((x) => x.source === "upgrade" && x.tool === tool && x.stat === stat && x !== but);
  const upLevel = (tool, stat, but) => ups(tool, stat, but).reduce((a, x) => Math.max(a, x.level || 0), 0);
  const upStat = (tool, stat) => (TOOLUP[tool] ? TOOLUP[tool].stats.find((x) => x.key === stat) : null);
  const upTier = (x) => { const S = upStat(x.tool, x.stat); return S ? S.tiers[x.level] : null; };
  const upName = (x) => { const S = upStat(x.tool, x.stat), T = upTier(x); return TOOLUP[x.tool] && S ? `${TOOLUP[x.tool].name}: ${S.name} ${T ? T.value : ""}` : "Tool upgrade"; };
  /* shop upgrades (LED-39, D.houseUpgrades): each house-upgrade field sells its levels in order (next level only, from its
     licence, once the fields it needs are bought); display cabinets are one-level fields of their own. A field's level =
     its highest logged level; a free level (the Faceting Table at Silver) counts as owned from its licence */
  const HOUSE = {};
  for (const u of D.houseUpgrades.units) for (const f of u.fields) HOUSE[u.id + "|" + f.key] = { u, f };
  for (const c of D.houseUpgrades.cabinets) HOUSE["cab|" + c.id] = { u: { id: "cab", name: "Display cabinets" }, f: { key: c.id, name: c.name, once: true, tiers: [{ level: 1, cost: c.cost, licence: c.licence, needs: [], materials: [], text: "" }] } };
  const houses = (key, but) => st.led.costs.filter((x) => x.source === "house" && x.house === key && x !== but);
  const houseLevel = (key, but) => houses(key, but).reduce((a, x) => Math.max(a, x.level || 0), 0);
  const houseTier = (x) => (HOUSE[x.house] ? HOUSE[x.house].f.tiers.find((t) => t.level === x.level) : null);
  const houseName = (x) => { const H = HOUSE[x.house]; return !H ? "Shop upgrade" : H.u.id === "cab" ? H.f.name : `${H.u.name}: ${H.f.name}${H.f.once ? "" : " " + x.level}`; };
  const houseOwned = (key, day) => { const H = HOUSE[key]; return houseLevel(key) > 0 || !!(H && !H.f.tiers[0].cost && licAt(day) >= H.f.tiers[0].licence); };
  // an upgrade's day must fall between its previous and next logged level (tool stats and shop upgrades alike)
  const tierOrder = (list, level, day) => {
    const prev = list.filter((x) => x.level < level).reduce((a, x) => Math.max(a, x.day), 0), next = list.filter((x) => x.level > level).reduce((a, x) => Math.min(a, x.day), Infinity);
    return day < prev ? `Level ${level - 1} was logged on day ${prev}; this upgrade comes after it.` : day > next ? `Level ${level + 1} was logged on day ${next}; this upgrade comes before it.` : "";
  };
  // every tool for the repair form: the item sellers' tools and the upgradable ones (starting tools included)
  const TOOLS = (() => { const m = new Map(); for (const s of D.itemSellers) for (const g of s.goods) if (g.kind === "tool") m.set(g.id, g.name); for (const t of D.toolUpgrades) if (!m.has(t.id)) m.set(t.id, t.name); return [...m].sort((a, b) => a[1].localeCompare(b[1])); })();
  // tools held: the ones a new save starts with (D.startTools, BP_CharacterSubsystem AddInitItems) and the ones logged as bought
  const ownTools = () => new Set(D.startTools.concat(st.led.costs.filter((x) => x.source === "tool").map((x) => x.item)));
  const toolName = (id) => (TOOLS.find((t) => t[0] === id) || [id, "Tool"])[1];
  const matTxt = (T) => (T && T.materials.length ? T.materials.map((m) => `${m.name} ${n0(m.num)}`).join(", ") : "");
  const KIND = Object.fromEntries(ITEM_KINDS.map(([k, , one]) => [k, one]));
  const MONEY = { income: { list: INCOME, noun: "income", title: "Income" }, costs: { list: COSTS, noun: "loss", title: "Loss" } };
  const moneyName = (kind, k) => (MONEY[kind].list.find((x) => x[0] === k) || [k, k])[1];
  /* the day actions (LED-21, D-058): income, purchase, reserve, and the next licence's icon: each opens its entry types, a pick swaps in that form */
  // each menu is grouped into windows (D-073): [key, label, group]; a group shows in the order its first item comes
  const COST_GRP = { tool: "Tools", upgrade: "Tools", repair: "Tools", house: "Shop and supplies", book: "Shop and supplies", consumable: "Shop and supplies", other: "Shop and supplies" };
  const LOGS = {
    income: { title: "Log income", items: [["sale", "Sale", "Sales"], ...INCOME.map(([k, n]) => ["income:" + k, n, "Income"])] },
    loss: { title: "Log purchase", items: [["buy", "Stone purchase", "Stones"], ...COSTS.filter(([k]) => k !== "item").map(([k, n]) => ["costs:" + k, n, COST_GRP[k]])] },
    reserve: { title: "Reserve", items: [["res:dep", "Deposit into the fund", "Reserve fund"], ["res:wd", "Withdraw from the fund", "Reserve fund"]] },
  };
  /* scripted gifts (LED-23, D.gifts from the extract): money picks fill the income form; stones log a free stone */
  const GIFT = Object.fromEntries(D.gifts.money.map((g) => [g.id, g]));
  const GSTONE = Object.fromEntries(D.gifts.stones.map((g) => [g.id, g]));
  for (const g of D.gifts.stones) LOGS.income.items.push(["gift:" + g.id, g.name, "Free stones"]);
  /* reserve fund (LED-24): starts at D.reserve.start on any difficulty; deposits and withdrawals move money between
     the wallet and the fund, so they change Money now but are neither earned nor spent */
  const RES = { dep: "Reserve fund deposit", wd: "Reserve fund withdrawal" };
  const resMove = (x) => (x.kind === "dep" ? 1 : -1) * num(x.amount); // + into the fund, - out to the wallet
  const reserveAt = (day) => D.reserve.start + st.led.reserve.filter((x) => x.day <= day).reduce((a, x) => a + resMove(x), 0);
  const opt = (list, cur) => list.map(([k, n]) => `<option value="${esc(k)}"${String(k) === String(cur) ? " selected" : ""}>${esc(n)}</option>`).join("");
  const LIC_OPTS = () => D.licences.map((l) => [l.level, l.name]);
  const signed = (v) => (v < 0 ? "−" : "") + n0(Math.abs(v));

  /* a buy's expectation (LED-1): the Buying card's price range and contents value at the ledger's licence on the buy's
     day and the ledger's difficulty (LED-36: neither is asked per purchase) */
  function buyExpect(b) {
    const o = ORE[b.ore];
    if (!o) return null;
    const ln = o.soldBy.find((x) => x.line === b.line) || null, SA = atStone(o, ln, licAt(+b.day || 1)), r = SA.r, m = F.buyMult(D.calc, gameDiff(), true);
    const rd = (v) => (v == null ? null : Math.round(v * m));
    // an auction lot (D-094): a house lot starts at the ore's cost, a special lot at its special price but never below
    // that cost (ResolveLotStartPrice, 03_auctions.md § Start price); start prices ignore difficulty (03_shop.md
    // "Not moved by difficulty"); the bidding sets what you pay
    const L = LINE[b.line] && LINE[b.line].l, lot = L && L.hall ? aucLot(o, L, licAt(+b.day || 1)) : null;
    if (lot) {
      const sp = lot.special && lot.startPrice ? lot.startPrice[licAt(+b.day || 1)] || 0 : 0, up = (v) => (v == null ? null : Math.max(sp, Math.round(v)));
      return { SA, o, ln, auction: true, min: up(r.costMin), avg: up(r.costAvg), max: up(r.costMax), value: r.value };
    }
    return { SA, o, ln, min: rd(r.costMin), avg: rd(r.costAvg), max: rd(r.costMax), value: r.value };
  }
  /* a piece's expected sale (LED-4): rough = pieceRough (REV-1, the one rough-value function), cut = gem price with the Faceting tab's cut, score and weight kept */
  /* a cut piece (D-088): p.cut = {cut, weight, score, day}, the gem as it came off the faceting table. Its price and gem
     power use the weight kept (FT:GetGemSellPriceAndPower, 02 § Gem weight, price and gem power); c overrides p.cut (cut form) */
  const isCut = (p) => !!(p.cut && CUT[p.cut.cut]);
  function cutGem(p, c) {
    const m = MIN[p.mineral], q = QUAL[p.quality] || QUAL.Common;
    c = c || p.cut;
    if (!m || !c || !CUT[c.cut]) return null;
    return F.gem(C, { weight: num(c.weight), price: m.price, purity: 1, damage: Math.min(1, num(p.dmg) / 100), trade: m.qualityEnabled ? q.trade : 1,
      power: m.qualityEnabled ? q.power : 1, quickened: p.quick ? 1 : 0, addend: CUT[c.cut].addend, score: num(c.score) });
  }
  const canCut = (p) => { const m = MIN[p.mineral], w = num(p.weight); return !!m && m.facetable && m.price > 0 && w >= C.gem.MinFacetVoxelNum && w <= C.gem.MaxFacetVoxelNum; };
  function pieceExp(p) {
    const m = MIN[p.mineral], q = QUAL[p.quality] || QUAL.Common;
    if (!m || p.state === "broken" || p.state === "scrap") return { raw: 0, cut: 0 };
    // once cut there is no rough sale left: the gem's own price stands in for both (projection, jewellery shares)
    if (isCut(p)) { const g = cutGem(p), v = g.price; return { raw: v * gemSell(), rawItem: v, cutItem: v, cutAt: () => v, com: 0, cut: v * gemSell(), power: g.power }; }
    const qe = m.qualityEnabled, w = num(p.weight);
    const stone = { weight: w, price: m.price, purity: 1, damage: Math.min(1, num(p.dmg) / 100), trade: qe ? q.trade : 1, power: qe ? q.power : 1, quickened: p.quick ? 1 : 0 };
    const k = C.gem, ct = CUT[st.fc.cut] || CUT[REF.cut], keep = Math.min(1, num(st.fc.keep) / 100);
    const can = m.facetable && m.price > 0 && w >= k.MinFacetVoxelNum && w <= k.MaxFacetVoxelNum;
    const rawItem = F.pieceRough(C, m, { weight: w, quality: p.quality, damage: stone.damage, quickened: stone.quickened }), raw = rawItem * oreSell(), cm = F.commissionMean(D.selling.customers, p.mineral, licAt(dayCount()));
    const cutAt = (cid) => (can ? F.gem(C, Object.assign({}, stone, { weight: w * keep, addend: (CUT[cid] || ct).addend, score: num(st.fc.score) })).price : 0);
    const cutItem = cutAt(st.fc.cut);
    return { raw, rawItem, cutItem, cutAt, com: cm ? raw * cm * tv("RequestGainMoney") : 0, cut: cutItem * gemSell() };
  }
  /* on display (LED-38): a displayed piece leaves the sellable pool and adds the shop's Allure: round(12 ln(1 + value/100)) of the
     item's own value (rough = ore value, cut = gem price; no sell multipliers), 03_shop.md § Shop attraction and display cabinets */
  function pieceAllure(p) {
    const e = pieceExp(Object.assign({}, p, { state: "stock" })), d = p.disp || {};
    return F.allure((d.form === "cut" && e.cutItem ? e.cutAt(d.cut) : e.rawItem) || 0);
  }
  const shown = () => allPieces().filter((x) => x.p.state === "display");
  /* display cabinet slots (LED-58, D-098): every displayed item sits in one unit of a cabinet the shop owns, and a unit takes
     only its own type (MatchesDisplayType, 03 § Display cabinet slots): rough piece Mineral, cut gem FacetedGem, jewellery
     by type (Crown never), relic Relic; Any units take jewellery only. Slot id = "<cabinet>#<unit index>" in item.disp.slot */
  const DS = D.displaySlots, CAB = by(DS.cabinets, "id");
  const UNIT_N = { Mineral: "ore", FacetedGem: "cut gem", Ring: "ring", Necklace: "necklace", Earring: "earring", Relic: "relic", Any: "any jewellery" };
  const dispType = (x) => (x.relic ? "Relic" : x.gems ? (DS.anyTakes.includes(x.type) ? x.type : null) : isCut(x) ? "FacetedGem" : "Mineral");
  const fitsUnit = (u, t) => !!t && (u === "Any" ? DS.anyTakes.includes(t) : u === t);
  const cabOwned = (c) => (c.cost ? houseLevel("cab|" + c.id) > 0 : licAt(dayCount()) >= c.licence);
  /* access gates (LED-59, D-099): jewellery from the licence the Jewellery Bench opens at (the teaching gem's gift, Gold,
     D-056), rings first; a type needs the bench's Jewellery Type level (D.displaySlots.typeLevel); display from the
     licence the Wall-Shelf opens at (Silver) */
  const JEWEL_LIC = (D.gifts.stones.find((g) => g.id === "jewel_bench") || { licence: 3 }).licence;
  const JTYPE_KEY = Object.keys(HOUSE).find((k) => k.endsWith("|JewelryTypes"));
  const jewelOpen = () => licAt(dayCount()) >= JEWEL_LIC;
  const typeOpen = (t) => jewelOpen() && DS.typeLevel[t] != null && houseLevel(JTYPE_KEY) >= DS.typeLevel[t];
  const DISP_LIC = Math.min(...DS.cabinets.filter((c) => !c.cost && c.units.includes("Mineral")).map((c) => c.licence));
  const dispOpen = () => licAt(dayCount()) >= DISP_LIC;
  const slotIcon = (g, t) => (D.slotIcons[g][t] ? `<img class="ci" src="${esc(D.slotIcons[g][t])}" alt="">` : "");
  /* a cabinet or wear group (user 2026-12-28): its name, then each slot type once as a subheader with the slot icon, the
     entries of that type under it */
  const slotGroup = (name, g, units, label) => `<h3>${esc(name)}</h3>` + [...new Set(units.map((u) => u.t))].map((t) =>
    `<div class="slh">${slotIcon(g, t)}${esc(label(t))}</div><ul class="rows">${units.filter((u) => u.t === t).map((u) => u.html).join("")}</ul>`).join("");
  const unitName = (t) => UNIT_N[t].replace(/^./, (ch) => ch.toUpperCase());
  // every unit of the cabinets owned (relic cabinets or the rest), each with what sits in it (or Empty), one line per entry;
  // items with no valid unit come last
  function cabinetRows(relic) {
    const where = new Map();
    if (!relic) {
      for (const { s, p } of allPieces()) if (p.state === "display") where.set(p, { attr: `data-ledstone="${esc(s.id)}"`, tag: pieceTag(p), sub: `${isCut(p) ? "cut" : "rough"} · from ${esc(stoneName(s))}`, al: pieceAllure(p) });
      for (const j of st.led.jewels) if (j.state === "display") where.set(j, { attr: `data-ledjewel="${esc(j.id)}"`, tag: jewelTag(j), sub: gemsTxt(j), al: jewelAllure(j) });
    } else for (const { s, r } of allRelics()) if (r.state === "display") where.set(r, { attr: `data-ledstone="${esc(s.id)}"`, tag: relicTag(r), sub: `relic · from ${esc(stoneName(s))}`, al: null });
    const bySlot = new Map([...where.keys()].filter(slotOk).map((x) => [x.disp.slot, x]));
    let h = "";
    for (const c of DS.cabinets.filter((c) => cabOwned(c) && c.units.includes("Relic") === !!relic))
      h += slotGroup(c.name, "disp", c.units.map((u, i) => {
        const x = bySlot.get(c.id + "#" + i), w = x && where.get(x);
        return { t: u, html: w ? row(w.attr, w.tag, "", w.al == null ? "" : n0(w.al)) : row("", `<span class="dim">Empty</span>`, "", "") };
      }), unitName);
    const lost = [...where.keys()].filter((x) => !slotOk(x));
    if (lost.length) h += `<h3 class="warn">No cabinet slot</h3><ul class="rows">${lost.map((x) => { const w = where.get(x); return row(w.attr, w.tag, `<div class="sub">${w.sub} · log the cabinet purchase or take it down</div>`, w.al == null ? "" : n0(w.al)); }).join("")}</ul>`;
    return h;
  }
  const dispItems = () => [...allPieces().filter((x) => x.p.state === "display").map((x) => x.p), ...st.led.jewels.filter((j) => j.state === "display"),
    ...allRelics().filter((x) => x.r.state === "display").map((x) => x.r)];
  const slotOf = (id) => { const [cid, i] = String(id || "").split("#"), c = CAB[cid]; return c && c.units[+i] ? { c, u: c.units[+i], i: +i } : null; };
  const slotLabel = (id) => { const s = slotOf(id); if (!s) return "no cabinet slot"; const same = s.c.units.slice(0, s.i + 1).filter((u) => u === s.u).length; return `${s.c.name} · ${UNIT_N[s.u]} ${same}`; };
  // the free units an item fits (its own unit included), exact-type units before Any
  function freeUnits(x) {
    const t = dispType(x), used = new Set(dispItems().filter((y) => y !== x).map((y) => (y.disp || {}).slot));
    return DS.cabinets.filter(cabOwned).flatMap((c) => c.units.map((u, i) => ({ id: c.id + "#" + i, u })))
      .filter((s) => fitsUnit(s.u, t) && !used.has(s.id)).sort((a, b) => (a.u === "Any") - (b.u === "Any"));
  }
  const slotOk = (x) => { const s = slotOf((x.disp || {}).slot); return !!s && cabOwned(s.c) && fitsUnit(s.u, dispType(x)); };
  const putOnShow = (x, day) => { const f = freeUnits(x)[0]; if (!f) return false; x.state = "display"; x.disp = Object.assign({}, x.disp, { day: day || dayCount(), slot: f.id }); return true; };
  const slotSel = (x, attr) => `<label>Slot<select ${attr}>${opt((slotOk(x) ? [] : [["", "No cabinet slot"]]).concat(freeUnits(x).map((s) => [s.id, slotLabel(s.id)])), slotOk(x) ? x.disp.slot : "")}</select></label>`;
  const slotWarn = (x) => (slotOk(x) ? "" : `<div class="small warn">No free ${UNIT_N[dispType(x)] || "display"} slot in a cabinet you own: log the cabinet purchase or take it down.</div>`);
  // displays logged before D-098 get the first free unit that fits; a rough piece can only be shown rough
  function foldDisplay() {
    let changed = false;
    for (const x of dispItems()) {
      if (x.disp && x.disp.form === "cut" && !x.relic && !x.gems && !isCut(x)) { x.disp.form = "raw"; changed = true; }
      if (slotOk(x)) continue;
      const f = freeUnits(x)[0];
      if (f) { x.disp = Object.assign({}, x.disp, { slot: f.id }); changed = true; }
    }
    return changed;
  }
  // displayed jewellery adds its item price's Allure too (RefreshAttractionDetails: non-relic = the item's Price, D-097)
  const shownJ = () => st.led.jewels.filter((j) => j.state === "display");
  const allureAt = (day) => shown().filter((x) => num((x.p.disp || {}).day || 1) <= day).reduce((a, x) => a + pieceAllure(x.p), 0)
    + shownJ().filter((j) => num((j.disp || {}).day || 1) <= day).reduce((a, j) => a + jewelAllure(j), 0);
  const allureLevel = (a) => D.attraction.levels.filter((l) => l.need <= a).pop() || D.attraction.levels[0];
  /* Ore Buyer floor (LED-42): what the held pieces fetch if all go to the Ore Buyer today. He buys rough ore only
     (BP_OreStorage:SellTheOre, no request factor), counts quickening at his ActivationBonus (0.5, not 1.0) and has no
     mineral preference; price = ceil(value x OverallSell x OreSell) per piece. A preference-period bonus only adds, so it is left out. */
  function oreBuyerPrice(p) {
    const m = MIN[p.mineral], w = num(p.weight);
    if (!m || !(w > 0)) return 0;
    const v = F.pieceRough(C, m, { weight: w, quality: p.quality, damage: Math.min(1, num(p.dmg) / 100), quickened: p.quick ? D.selling.oreBuyer.activationBonus : 0 });
    return v > 0 ? Math.ceil(v * oreSell()) : 0;
  }
  function oreBuyerFloor() {
    const r = { stock: 0, nStock: 0, disp: 0, nDisp: 0, cut: 0, jewel: st.led.jewels.filter((j) => j.state === "stock" || j.state === "display").length, whole: st.led.stones.filter((s) => !s.pieces.length && stoneOpen(s)).length };
    for (const { p } of allPieces()) {
      if ((p.state === "display" && (p.disp || {}).form === "cut") || (isCut(p) && p.state === "stock")) r.cut++;
      else if (p.state === "display") { r.disp += oreBuyerPrice(p); r.nDisp++; }
      else if (p.state === "stock") { r.stock += oreBuyerPrice(p); r.nStock++; }
    }
    r.total = r.stock + r.disp;
    return r;
  }
  /* jewellery pieces (LED-57, D-097): rough -> cut -> set in a piece, one way in the game. j = {id, day (made), type
     (E_JewelryTypeC: Necklace | Ring | Earring | Crown), metal (base metal id or ""), gems [pieceId], state: stock | sold |
     display | worn, sale? {day, buyer, price}, disp? {day}, wear? {slot, day}}; a set gem has state "jewel" */
  const JTYPES = [["Necklace", "Necklace"], ["Ring", "Ring"], ["Earring", "Earring"], ["Crown", "Crown"]];
  const METALS = (C.jewelry || {}).metals || [];
  const gemOf = (id) => allPieces().find((x) => x.p.id === id);
  const jewelOf = (pid) => st.led.jewels.find((j) => j.gems.includes(pid));
  // a gem's item price inside a piece: the cut gem's price (a gem set uncut in a sale logged before D-097: its rough value)
  const gemItem = (p) => { const e = pieceExp(Object.assign({}, p, { state: "stock" })); return (isCut(p) ? e.cutItem : e.rawItem) || 0; };
  const gemValues = (j) => j.gems.map((id) => { const x = gemOf(id); return x ? gemItem(x.p) : 0; });
  // the piece's item price (FL:GetJewelryBaseValue): gem values with diminishing returns + Round(base metal value)
  const jewelValue = (j) => F.jewelryValue(C, gemValues(j), j.metal);
  // 03 "Sale price pipeline" step 4 for jewellery: OverallSell x JewelrySell
  const jewelSale = (j) => jewelValue(j) * tv("OverallSell") * tv("JewelrySell");
  // the functional gem (JA:AddComp, MaxFunctionalGem 1): the strongest real gem by gem power gives the worn effect
  function jewelGem(j) {
    let best = null;
    for (const id of j.gems) { const x = gemOf(id), pw = x ? pieceExp(Object.assign({}, x.p, { state: "stock" })).power || 0 : 0; if (x && (!best || pw > best.power)) best = { p: x.p, power: pw }; }
    return best;
  }
  const jewelWorn = (j) => { const g = jewelGem(j); return g ? wornEffects(g.p.mineral, g.power) : []; };
  const jewelName = (j) => [(METALS.find((m) => m.id === j.metal) || {}).name, (JTYPES.find((t) => t[0] === j.type) || [0, "Jewellery"])[1]].filter(Boolean).join(" ");
  const jewelTag = (j) => { const g = jewelGem(j), m = g && MIN[g.p.mineral]; return (m ? gi(m, "in") : "") + esc(jewelName(j)); };
  const gemsTxt = (j) => j.gems.map((id) => { const x = gemOf(id); return x ? esc(gemName(x.p)) : "?"; }).join(" + ");
  const jewelAllure = (j) => F.allure(jewelValue(j));
  // jewellery credit back to each gem's stone (LED-5, DQ-11): the sale shared by each gem's own value; no metal (D-090)
  const jewelShares = (j, price) => F.jewelShare(price, gemValues(j));
  function credits() {
    const c = {};
    for (const j of st.led.jewels) if (j.state === "sold" && j.sale) jewelShares(j, num(j.sale.price)).forEach((v, i) => { c[j.gems[i]] = v; });
    return c;
  }
  /* sales logged before D-097 (one line: gems, buyer, price) become a piece made and sold that day; a cut gem worn on its
     own (D-088) becomes a one-gem piece of its slot's type, worn in that slot */
  function foldJewels() {
    let changed = false;
    for (const j of st.led.jewels) {
      if (j.state) continue;
      j.state = "sold"; j.sale = { day: j.day, buyer: j.buyer || DEF_BUYER.cut, price: num(j.price) };
      j.type = j.type || ""; if (!METALS.some((m) => m.id === j.metal)) j.metal = "";
      delete j.buyer; delete j.price; delete j.metalCost; changed = true;
    }
    for (const { p } of allPieces()) if (p.state === "worn") {
      const w = p.wear || {}, sl = D.slots.find((x) => x.id === w.slot) || D.slots[0], day = Math.max(1, num(w.day) || 1);
      st.led.jewels.push({ id: uid(), day, type: sl.type, metal: "", gems: [p.id], state: "worn", wear: { slot: sl.id, day } });
      p.state = "jewel"; delete p.wear; changed = true;
    }
    return changed;
  }
  function book(s, cr) {
    cr = cr || credits();
    let returned = 0;
    const stockP = [], exp = [];
    for (const p of s.pieces) {
      if (p.state === "sold" && p.sale) returned += num(p.sale.price);
      else if (p.state === "jewel") {
        // set in a piece: its share of the sale once sold; while the piece is in stock, its share of the piece's expected sale
        const j = jewelOf(p.id);
        if (!j || j.state === "sold") returned += cr[p.id] || 0;
        else if (j.state === "stock") { stockP.push(p); exp.push({ raw: jewelShares(j, jewelSale(j))[j.gems.indexOf(p.id)], com: 0 }); }
      } else if (p.state === "stock") { stockP.push(p); exp.push(pieceExp(p)); }
    }
    for (const r of relicsOf(s)) if (r.state === "sold" && r.sale) returned += num(r.sale.price);
    return Object.assign(F.breakEven(num(s.paid), returned, exp), { stockP, exp });
  }
  /* a stone is finished (LED-34, D-063) when nothing in it is left to sell: no piece in stock, and either pieces logged or a
     stone that holds nothing sellable (a cullet-only bait, a metal-only stone; metal stones that can hold gems stay open) */
  // cullet (decoy glass, worth 0) logged as a piece is scrap: never in stock, and it marks the stone as a bait copy (D-071)
  const isCullet = (id) => !!MIN[id] && MIN[id].role === "decoy";
  const isBait = (s) => s.pieces.some((p) => p.state === "scrap");
  // D-083: s.empty = broken down by hand with nothing sellable in it (metal only, no gems); cleared when a piece is added
  const sellableIn = (s) => { if (s.empty && !s.pieces.length) return false; const o = !s.start && !s.gift && ORE[s.ore]; return !o || o.minerals.some((x) => x.layer === "gem" && MIN[x.id] && gemLike(MIN[x.id])); };
  const stoneOpen = (s) => s.pieces.some((p) => p.state === "stock" || (p.state === "jewel" && (jewelOf(p.id) || {}).state === "stock")) || relicsOf(s).some((r) => r.state === "stock") || (!s.pieces.length && sellableIn(s));
  // how a finished stone ended: "sold" only when a piece was sold or set in jewellery; otherwise why nothing was
  function outcomeTxt(s, B) {
    if (stoneOpen(s)) return "net so far";
    const jst = (p) => (p.state === "jewel" ? (jewelOf(p.id) || { state: "sold" }).state : p.state);
    const why = isBait(s) ? "bait" : s.pieces.some((p) => jst(p) === "sold") || relicsOf(s).some((r) => r.state === "sold") ? "sold" : s.pieces.some((p) => jst(p) === "display") ? "on display" : s.pieces.some((p) => jst(p) === "worn") ? "worn" : !sellableIn(s) ? "no gems" : "nothing sold";
    return `${why} – net ${B.need > 0 ? "loss" : "profit"}`;
  }
  function verdictTxt(B) {
    if (B.verdict === "profit") return `<span class="ok">Profit ${n0(B.amount)}</span>`;
    if (B.verdict === "covered") return `<span class="ok">Covered</span>`;
    if (B.verdict === "short") return `<span class="warn">Needs ${n0(B.amount)} more</span>`;
    return `<span class="bad">${B.stockP.length ? "Best case loss" : "Loss"} ${n0(B.amount)}</span>`;
  }
  const stoneName = (s) => (s.start ? START.name : s.gift && GSTONE[s.gift] ? GSTONE[s.gift].name : ORE[s.ore] ? ORE[s.ore].name : "Unknown stone");
  /* weight and host rock at purchase (LED-32, D-059): only there to tell two unbroken stones of one kind apart */
  const hostsOf = (ore) => (ORE[ore] ? ORE[ore].minerals.filter((x) => x.layer === "host" && MIN[x.id]).sort((a, b) => b.chance - a.chance) : []);
  const stoneTag = (s) => [s.host && MIN[s.host] ? MIN[s.host].name : "", num(s.weight) ? n0(num(s.weight)) + " g" : ""].filter(Boolean).join(" · ");
  // a bought stone logged before LED-32 gets a host rock drawn from its stone's host rocks by chance (the rock decides nothing)
  // a stone logged as the old separate bait stone (before D-071) becomes its real stone with a cullet piece; a cullet piece
  // logged as an ordinary piece becomes scrap
  const BAIT_OF = Object.fromEntries(D.ores.filter((o) => o.bait).map((o) => [o.bait.id, o]));
  function foldBait() {
    let changed = false;
    for (const s of st.led.stones) {
      for (const p of s.pieces) if (isCullet(p.mineral) && p.state !== "scrap") { p.state = "scrap"; changed = true; }
      const o = BAIT_OF[s.ore];
      if (!o) continue;
      s.ore = o.id;
      if (!isBait(s)) s.pieces.push({ id: uid(), mineral: o.bait.minerals.find((g) => g.layer === "decoy").id, weight: "", quality: "Common", dmg: 0, state: "scrap" });
      changed = true;
    }
    if (st.led.lastBuy && BAIT_OF[st.led.lastBuy.ore]) { st.led.lastBuy.ore = BAIT_OF[st.led.lastBuy.ore].id; changed = true; }
    return changed;
  }
  function fillHosts() {
    let changed = false;
    for (const s of st.led.stones) {
      if (s.start || s.gift || s.host) continue;
      const H = hostsOf(s.ore), tot = H.reduce((a, x) => a + x.chance, 0);
      if (!H.length) continue;
      let r = Math.random() * tot;
      s.host = (H.find((x) => (r -= x.chance) < 0) || H[0]).id;
      changed = true;
    }
    return changed;
  }
  const sellerTxt = (s) => (LINE[s.line] ? `${LINE[s.line].s.name} · ${LINE[s.line].l.name}` : "");
  const qualTxt = (p) => (MIN[p.mineral] && MIN[p.mineral].qualityEnabled && QUAL[p.quality] ? QUAL[p.quality].name : "");
  // quality leads the name ("Crude Rutile 17 g"); minerals without quality tiers show the mineral alone
  const gemName = (p) => (p.quick ? "Quickened " : "") + (qualTxt(p) && p.state !== "scrap" ? qualTxt(p) + " " : "") + mname(p.mineral);
  // D-086: breakage after the weight tells same-size pieces apart (none shown at 0 %)
  const pieceName = (p) => `${gemName(p)}${isCut(p) ? ` · ${CUT[p.cut.cut].name} ${trim(num(p.cut.weight), 2)} g` : num(p.weight) || p.state !== "scrap" ? ` ${n0(num(p.weight))} g` : ""}${num(p.dmg) && p.state !== "scrap" ? ` · ${trim(Math.min(100, num(p.dmg)), 1)}%` : ""}`;
  const pieceTag = (p) => (MIN[p.mineral] ? gi(MIN[p.mineral], "in") : "") + esc(pieceName(p));

  /* calendar (LED-12): one fold per game day holding everything logged on it; money shown is actual, never projected */
  const licAt = (day) => st.led.licences.filter((x) => x.day <= day).reduce((m, x) => Math.max(m, x.licence), 1);
  const gameDiff = () => (DIFF.levels[st.led.diff] ? st.led.diff : st.diff);
  const dayCount = () => Math.max(+st.led.days || 1, lastDay());
  // dues calendar (LED-15, LED-18): bills on their days from the logged upgrades; .day[d] = the period day d falls in
  const duesCal = () => F.duesSchedule(D.calc, st.led.licences, gameDiff(), dayCount() + D.calc.fees.periodDays);
  // the two free starting stones (BP_EventActor_GameStart251211: Ore_Tutorial_开局小粒 twice, fixed seeds 1381788836 /
  // -767348286); their minerals per the ore asset (SDFGem_R1_小粒 + _惊喜)
  const START = { name: "Small Grain Ore R1", minerals: ["Spinel", "BlueZircon", "Fluorite", "GoldenZircon", "Rutile", "Olivine", "Apatite"].filter((id) => MIN[id]) };
  /* LED-16: every ledger holds both on day 1 (paid 0) with the pieces the extract replays from those seeds (DQ-12,
     D.startStones); a stone the player deletes stays gone, an empty one (logged before the decode) gets its pieces */
  const startPieces = (i) => ((D.startStones && D.startStones.stones[i]) ? D.startStones.stones[i].pieces : [])
    .map((p) => ({ id: uid(), mineral: p.mineral, weight: p.weight, quality: p.quality, dmg: p.dmg || 0, state: "stock" }));
  function seedStart() {
    if (!st.led.seeded) {
      if (!st.led.stones.some((x) => x.start)) for (let i = 0; i < 2; i++) st.led.stones.push({ id: uid(), day: 1, start: true, startIdx: i, ore: "", line: "", seller: "", licence: 1, diff: gameDiff(), paid: 0, pieces: [] });
      st.led.seeded = 1;
    }
    st.led.stones.filter((x) => x.start).forEach((x, i) => { if (x.startIdx == null) x.startIdx = i; if (!x.pieces.length) x.pieces = startPieces(x.startIdx); });
    // once: pieces seeded from the replay's target weights (no breakage) take the in-game readings; edited ones stay
    if (!st.led.startObs) {
      for (const s of st.led.stones.filter((x) => x.start)) for (const p of s.pieces) {
        const t = !num(p.dmg) && startPieces(s.startIdx).find((y) => y.mineral === p.mineral && y.quality === p.quality);
        if (t) { p.weight = t.weight; p.dmg = t.dmg; }
      }
      st.led.startObs = 1;
    }
  }
  // LED-23: Oliver's day-2 money is fixed in the story, so it lands on day 2 by itself once the ledger reaches it
  // LED-28: the free stones land by themselves `after` days past the first day at their licence (D.gifts.stones: Faceting
  // Table on the Silver day, Cinnabar the day after Gold); one deleted stays gone, an auto one follows a moved licence
  // day, and an untouched auto one whose licence is not reached (licence deleted, or seeded under an older rule) goes
  function seedGifts() {
    const L = st.led, g = GIFT.oliver;
    let changed = false;
    if (g && !L.giftSeeded && dayCount() >= g.day) {
      if (!L.income.some((x) => x.gift === g.id)) L.income.push({ id: uid(), day: g.day, source: "event", gift: g.id, note: g.who, amount: g.amount });
      L.giftSeeded = 1; changed = true;
    }
    L.giftStones = L.giftStones || {};
    for (const gs of D.gifts.stones) {
      const day = (gs.licence <= 1 ? 1 : L.licences.filter((x) => x.licence >= gs.licence).reduce((m, x) => Math.min(m, x.day), Infinity)) + (gs.after || 0);
      const s = L.stones.find((x) => x.gift === gs.id);
      if (s && s.auto && day > dayCount() && s.pieces.every((p) => p.state === "stock")) {
        L.stones.splice(L.stones.indexOf(s), 1); delete L.giftStones[gs.id]; changed = true;
      } else if (s) {
        if (s.auto && day <= dayCount() && s.day !== day) { s.day = day; changed = true; }
        if (!L.giftStones[gs.id]) { L.giftStones[gs.id] = 1; changed = true; }
      } else if (!L.giftStones[gs.id] && day <= dayCount()) {
        logGiftStone(gs.id, day).auto = 1; L.giftStones[gs.id] = 1; changed = true;
      }
    }
    return changed;
  }
  function logGiftStone(id, day) {
    const g = GSTONE[id];
    const s = { id: uid(), day, gift: id, ore: "", line: "", seller: "", licence: licAt(day), diff: gameDiff(), paid: 0,
      pieces: g.pieces.map((p) => ({ id: uid(), mineral: p.mineral, weight: p.weight, quality: p.quality, dmg: p.dmg || 0, state: "stock" })) };
    st.led.stones.push(s);
    return s;
  }
  seedStart();
  seedGifts();
  foldJewels();
  foldDisplay();
  persist();
  function dayMoves() {
    const L = st.led;
    return L.stones.map((s) => ({ day: s.day, paid: num(s.paid) }))
      .concat(allPieces().filter((x) => x.p.state === "sold" && x.p.sale).map((x) => ({ day: x.p.sale.day, sold: num(x.p.sale.price) })))
      .concat(allRelics().filter((x) => x.r.state === "sold" && x.r.sale).map((x) => ({ day: x.r.sale.day, sold: num(x.r.sale.price) })))
      .concat(L.jewels.filter((j) => j.state === "sold" && j.sale).map((j) => ({ day: j.sale.day, sold: num(j.sale.price) })))
      .concat(L.income.map((x) => ({ day: x.day, sold: num(x.amount) })))
      .concat(L.costs.map((x) => ({ day: x.day, paid: num(x.amount) })))
      .concat(duesCal().bills.filter((b) => b.day <= dayCount()).map((b) => ({ day: b.day, paid: b.fee, dues: b.fee })));
  }
  // worn jewellery (D-097): one piece per slot, six slots (PDA_CharacterJewelrySlot_C); a slot takes only its own type
  // (BP_CharacterSubsystem 0626: item JewelryType == slot JewelryType)
  const slotName = (id) => (D.slots.find((x) => x.id === id) || { name: "a slot" }).name;
  const freeSlots = (j) => D.slots.filter((sl) => sl.type === j.type && typeOpen(sl.type) && !st.led.jewels.some((x) => x !== j && x.state === "worn" && (x.wear || {}).slot === sl.id));
  const wornOf = (p) => wornEffects(p.mineral, pieceExp(Object.assign({}, p, { state: "stock" })).power || 0);
  const effList = (e) => e.map((x) => `${esc(x.name)} ${fmtEff(x.op, x.value)}`).join(" · ");
  const effTxt = (p) => { const e = wornOf(p); return e.length ? `<div class="small dim">Worn: ${effList(e)}</div>` : ""; };
  /* worn jewellery (D-088, D-097), and what it and the relics in cabinets add on top of the talents: 04 "Modifier stacking", one
     group each for Talent, Adornment (worn, stackable forced, soft caps) and Relic (each relic's own stackable / select-max flags);
     the relics themselves are listed in Shop Relics */
  function bonusFold() {
    const worn = st.led.jewels.filter((j) => j.state === "worn"), rel = allRelics().filter((x) => x.r.state === "display" && RELIC[x.r.relic]);
    const G = {}, put = (a, g, m) => { (G[a] = G[a] || { Talent: [], Adornment: [], Relic: [] })[g].push(m); };
    for (const j of worn) jewelWorn(j).forEach((e) => put(e.attribute, "Adornment", { op: e.op, value: e.value, stackable: true }));
    for (const { r } of rel) (RELIC[r.relic].mods || []).forEach((m) => put(m.attribute, "Relic", m));
    for (const t of TREE) if (lit.has(t.id)) for (const e of t.effects) if (G[e.attribute]) G[e.attribute].Talent.push({ op: e.op, value: e.value, stackable: true });
    let b = "";
    // LED-59: every wear slot open to the shop (its type craftable), grouped by type, with the piece worn in it or Empty
    const wslots = D.slots.filter((sl) => typeOpen(sl.type) || worn.some((j) => (j.wear || {}).slot === sl.id));
    if (wslots.length) b += slotGroup("Wear slots", "wear", wslots.map((sl) => { const j = worn.find((x) => (x.wear || {}).slot === sl.id);
      if (!j) return { t: sl.type, html: row("", `<span class="dim">Empty</span>`, `<div class="sub">${esc(sl.name)}</div>`, "") };
      const e = jewelWorn(j);
      return { t: sl.type, html: row(`data-ledjewel="${esc(j.id)}"`, jewelTag(j), `<div class="sub">${esc(sl.name)}${e.length ? " · " + effList(e) : ""}</div>`, e.length ? fmtEff(e[0].op, e[0].value) : "") }; }),
      (t) => (t === "Crown" ? "Headpiece" : t));
    const keys = Object.keys(G).filter((a) => TATTR[a]);
    if (keys.length) {
      b += `${wslots.length ? "<h3>Bonuses in effect</h3>" : ""}<table class="kv"><tr><th>Attribute</th><th class="n">Talents</th><th class="n">In effect</th></tr>`;
      for (const a of keys) {
        const A = TATTR[a], g = G[a], t = F.stackGroups(A, [{ mods: g.Talent }]).value;
        const v = F.stackGroups(A, [{ mods: g.Talent }, { mods: g.Adornment, adornment: true }, { mods: g.Relic }]).value;
        b += `<tr><td>${esc(A.name)}</td><td class="n dim">${fmtAttr(A, t)}</td><td class="n ${(A.lowerBetter ? v < t : v > t) ? "ok" : v === t ? "" : "bad"}">${fmtAttr(A, v)}</td></tr>`;
      }
      b += `</table>`;
    }
    if (!b) return "";
    // before jewellery opens, only the relics' bonuses show, under their own title
    return fold("!led:worn", "win lw", wslots.length ? `<div class="title">Worn</div><span class="small dim fsum">${worn.length} of ${D.slots.filter((sl) => typeOpen(sl.type)).length} worn</span>` : `<div class="title">Bonuses in effect</div>`, b);
  }
  const row = (attr, name, sub, val, cls) => `<li class="row" ${attr} style="grid-template-columns:1fr auto"><div style="min-width:0"><div class="nm">${name}</div>${sub}</div><div class="val ${cls || ""}">${val}</div></li>`;
  const pieceFate = (p, cr) => (p.state === "sold" && p.sale ? `sold ${n0(num(p.sale.price))}, day ${p.sale.day}` : p.state === "jewel" ? `in ${jewelOf(p.id) ? esc(jewelName(jewelOf(p.id))) + ", " + jewelFate(jewelOf(p.id), cr[p.id]) : `jewellery, ${n0(cr[p.id] || 0)}`}` : p.state === "broken" ? "broken" : p.state === "scrap" ? "cullet, worth 0" : p.state === "display" ? `on display, Allure ${pieceAllure(p)}` : "in stock");
  // where a piece of jewellery is; cr = one gem's credit from its sale (else the whole sale)
  const jewelFate = (j, cr) => (j.state === "sold" && j.sale ? `sold ${n0(cr != null ? cr : num(j.sale.price))}, day ${j.sale.day}` : j.state === "display" ? `on display, Allure ${jewelAllure(j)}` : j.state === "worn" ? `worn, ${slotName((j.wear || {}).slot)}` : "in stock");
  const relicFate = (r) => (r.state === "sold" && r.sale ? `sold ${n0(num(r.sale.price))}, day ${r.sale.day}` : r.state === "display" ? "in a relic cabinet" : "in stock");
  // one stone row (day list and inventory): source, each piece with its fate, the stone's net
  const stoneRow = (s, cr, withDay) => { const B = book(s, cr); return row(`data-ledstone="${esc(s.id)}"`, esc(stoneName(s)), `<div class="sub">${withDay ? `day ${s.day} · ` : ""}${s.start ? "free at the start" : s.gift && GSTONE[s.gift] ? `free · ${esc(GSTONE[s.gift].when)}` : `${esc(LINE[s.line] ? LINE[s.line].s.name : "")} · paid ${n0(num(s.paid))}`}</div>${stoneTag(s) ? `<div class="sub">${esc(stoneTag(s))}</div>` : ""}`
        + (s.pieces.length ? s.pieces.map((p) => `<div class="sub">◇ ${pieceTag(p)} · ${pieceFate(p, cr)}</div>`).join("") : `<div class="sub">◇ ${sellableIn(s) ? "tap to add its pieces" : "nothing in it sells"}</div>`)
        + relicsOf(s).map((r) => `<div class="sub">${relicTag(r)} · ${relicFate(r)}</div>`).join(""),
        `<span class="${B.need > 0 ? "bad" : "ok"}">${signed(-B.need)}</span><div class="small dim">${outcomeTxt(s, B)}</div>`); };
  function dayBody(d, cr, DC) {
    const L = st.led, items = [];
    for (const x of L.licences.filter((y) => y.day === d)) {
      const du = F.dues(D.calc, x.licence, gameDiff()), b = DC.bills.find((y) => y.day > d), b2 = b && DC.bills.find((y) => y.day > b.day);
      items.push(row(`data-ledlic="${esc(x.id)}"`, `Licence ${licBadge(x.licence)}`, `<div class="sub">${du.fee ? `dues ${n0(du.fee)} every ${du.period} days, first on day ${b2 ? b2.day : "–"}` : "no dues"}</div>`, ""));
    }
    for (const b of DC.bills.filter((y) => y.day === d))
      items.push(row("", `Dues ${licBadge(b.licence)}`, `<div class="sub">association fee for days ${Math.max(1, d - D.calc.fees.periodDays)}–${d - 1}</div>`, "−" + n0(b.fee), "bad"));
    for (const s of L.stones.filter((y) => y.day === d)) items.push(stoneRow(s, cr));
    for (const { s, p } of allPieces().filter((x) => x.p.state === "sold" && x.p.sale && x.p.sale.day === d))
      items.push(row(`data-ledsale="${esc(s.id)}|${esc(p.id)}"`, `Sold ${pieceTag(p)}`, `<div class="sub">${p.sale.form === "cut" ? "cut" : "rough"} · ${esc(p.sale.buyer === "Commission" ? "commission" : buyerName(p.sale.buyer))} · from ${esc(stoneName(s))}, day ${s.day}</div>`, n0(num(p.sale.price)), "ok"));
    for (const { s, r } of allRelics().filter((x) => x.r.state === "sold" && x.r.sale && x.r.sale.day === d))
      items.push(row(`data-ledstone="${esc(s.id)}"`, `Sold ${relicTag(r)}`, `<div class="sub">relic · ${esc(relicBuyerName(r.sale.buyer))} · from ${esc(stoneName(s))}, day ${s.day}</div>`, n0(num(r.sale.price)), "ok"));
    for (const j of L.jewels.filter((y) => y.day === d))
      items.push(row(`data-ledjewel="${esc(j.id)}"`, `Made ${jewelTag(j)}`, `<div class="sub">${gemsTxt(j)} · value ${n0(jewelValue(j))} · ${jewelFate(j)}</div>`, ""));
    for (const j of L.jewels.filter((y) => y.state === "sold" && y.sale && y.sale.day === d))
      items.push(row(`data-ledjewel="${esc(j.id)}"`, `Sold ${jewelTag(j)}`, `<div class="sub">${esc(j.sale.buyer === "Commission" ? "commission" : buyerName(j.sale.buyer))} · ${gemsTxt(j)}</div>`, n0(num(j.sale.price)), "ok"));
    for (const x of L.income.filter((y) => y.day === d))
      items.push(row(`data-ledmoney="income|${esc(x.id)}"`, esc(x.note || moneyName("income", x.source)), `<div class="sub">${esc(moneyName("income", x.source))}</div>`, num(x.amount) ? n0(num(x.amount)) : "", "ok"));
    for (const x of L.costs.filter((y) => y.day === d))
      items.push(row(`data-ledmoney="costs|${esc(x.id)}"`, esc(x.note || moneyName("costs", x.source)), `<div class="sub">${esc(moneyName("costs", x.source))}${ITEM[x.seller + "|" + x.item] ? ` · ${esc(ITEM[x.seller + "|" + x.item].s.name)}${x.qty > 1 ? ` · ×${x.qty}` : ""}` : ""}${x.source === "upgrade" && matTxt(upTier(x)) ? ` · + ${esc(matTxt(upTier(x)))}` : ""}${x.source === "house" && matTxt(houseTier(x)) ? ` · + ${esc(matTxt(houseTier(x)))}` : ""}</div>`, num(x.amount) ? "−" + n0(num(x.amount)) : "", "bad"));
    for (const x of L.reserve.filter((y) => y.day === d))
      items.push(row(`data-ledres="${esc(x.id)}"`, RES[x.kind], `<div class="sub">fund after: ${n0(reserveAt(d))}</div>`, (x.kind === "dep" ? "−" : "+") + n0(num(x.amount)), "dim"));
    const acts = [["income", "Earn"], ["loss", "Buy"], ["reserve", "Reserve"]], nl = LIC[licAt(d) + 1];
    // LED-18: what the day must clear (its dues not counted) so the period's dues are covered
    const P = DC.day[d], r = DC.net[d], made = r ? r.net + (r.dues || 0) : 0;
    const afloat = P && P.afloat ? `<p class="small">To stay afloat: ${n0(P.afloat)} a day <span class="dim">(dues ${n0(P.fee)} on day ${P.bill})</span>${r ? (made < P.afloat ? ` · <span class="warn">short by ${n0(P.afloat - made)}</span>` : ` · <span class="ok">cleared</span>`) : ""}</p>` : "";
    const btns = `<div class="ctl acts">${acts.map(([k, n]) => `<button class="btn" data-led="${k}" data-day="${d}">${n}</button>`).join("")}`
      + `${nl ? `<button class="btn licup" data-led="lic" data-day="${d}" title="${esc(nl.name)}" aria-label="${esc(nl.name)}">${licIcon(nl.level)}</button>` : ""}</div>`;
    const list = items.length ? `<ul class="rows">${items.join("")}</ul>` : `<p class="small dim">Nothing logged.</p>`;
    // D-075: a day's actions sit above its entries so they stay in reach on a busy day (today and history alike)
    return afloat + btns + list;
  }
  let ledArm = false, ledAllDays = false;
  const HIST_DAYS = 10;
  function viewLedger() {
    if (seedGifts() | foldBait() | fillHosts() | foldJewels() | foldDisplay()) persist();
    const L = st.led, cr = credits(), days = dayCount(), mv = dayMoves(), N = F.dayNet(mv, 0), byDay = by(N.rows, "day");
    const earned = N.rows.reduce((a, r) => a + r.sold, 0), spent = N.rows.reduce((a, r) => a + r.paid, 0), du = F.dues(D.calc, licAt(days), gameDiff());
    const DC = duesCal(), next = DC.bills.find((b) => b.day > days) || null, start = F.startMoney(D.calc, gameDiff()), moved = (day) => reserveAt(day) - D.reserve.start, cash = start + N.total - moved(days);
    const resNow = reserveAt(days);
    DC.net = byDay;
    for (const m of mv) if (m.dues && byDay[m.day]) byDay[m.day].dues = (byDay[m.day].dues || 0) + m.dues;
    // LED-26: dues are the last thing a pay day does, so on that day Money now is before the fee, with what can be spent and still pay it
    const payNow = DC.bills.find((x) => x.day === days), held = payNow ? cash + payNow.fee : cash;
    // Money now stays pinned under the header while the ledger scrolls; Revenue and Shop Allure fold away
    // D-074: Money now, the pay day's dues to hold back, and the day
    let h = `<div class="moneybar"><span>Money now:</span><b class="${held < 0 ? "bad" : ""}">${n0(held)}</b>`
      + (payNow ? `<span class="small ${cash < 0 ? "bad" : "warn"}">Save ${n0(payNow.fee)} for dues</span>` : "") + `<span class="mday">Day: <b>${days}</b></span></div>`;
    h += fold("!led:rev", "win lw", `<div class="title">Revenue</div><span class="small dim fsum">net ${signed(N.total)}</span>`, `<table class="kv"><tr><td>Reserve fund</td><td class="n">${n0(resNow)}</td></tr>`
      + `<tr><td>Earned</td><td class="n">${n0(earned)}</td></tr><tr><td>Spent</td><td class="n">${n0(spent)}</td></tr>`
      + `<tr><td>Net over ${days} day${days > 1 ? "s" : ""}</td><td class="n ${N.total < 0 ? "bad" : "ok"}">${signed(N.total)}</td></tr>`
      + `<tr><td>Per day</td><td class="n ${N.total < 0 ? "bad" : "ok"}">${signed(N.total / days)}</td></tr>`
      + `<tr><td>Licence now</td><td class="n">${licBadge(licAt(days))}${du.fee ? ` <span class="small dim">dues ${n0(du.fee)}</span>` : ""}</td></tr>`
      + (next ? `<tr><td>Next dues</td><td class="n">${n0(next.fee)} <span class="small dim">day ${next.day}</span></td></tr>` : "") + `</table>`);
    // LED-42: the stock's floor if everything held, on display included, went to the Ore Buyer today
    const OB = oreBuyerFloor(), pcs = (n) => `${n} piece${n === 1 ? "" : "s"}`;
    h += fold("!led:floor", "win lw", `<div class="title">Ore Buyer floor</div><span class="small dim fsum">${n0(OB.total)}</span>`, `<table class="kv"><tr><td>In stock</td><td class="n">${n0(OB.stock)} <span class="small dim">${pcs(OB.nStock)}</span></td></tr>`
      + `<tr><td>On display</td><td class="n">${n0(OB.disp)} <span class="small dim">${pcs(OB.nDisp)}</span></td></tr>`
      + `<tr><td>Total</td><td class="n">${n0(OB.total)}</td></tr><tr><td>Money now + floor</td><td class="n">${n0(held + OB.total)}</td></tr></table>`
      + (OB.cut || OB.jewel || OB.whole ? `<p class="small dim">Not counted: ${[OB.cut ? `${OB.cut} cut gem${OB.cut > 1 ? "s" : ""} (he buys rough ore only)` : "", OB.jewel ? `${OB.jewel} jewellery piece${OB.jewel > 1 ? "s" : ""}` : "", OB.whole ? `${OB.whole} unchiselled stone${OB.whole > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ")}.</p>` : ""));
    // LED-38: Shop Allure from the displayed pieces; its level adds guests and a sale bonus, and licences from 3 ask an Allure to register
    const al = allureAt(days), AL = allureLevel(al), ALn = D.attraction.levels.find((l) => l.need > al), nextLic = LIC[licAt(days) + 1], needLic = nextLic && D.attraction.licence[nextLic.level];
    if (dispOpen() || dispItems().some((x) => !x.relic)) h += fold("!led:allure", "win lw", `<div class="title">Shop Allure</div><span class="small dim fsum">${n0(al)} · level ${AL.level}</span>`, `<table class="kv"><tr><td>On display</td><td class="n">${n0(al)}<div class="small dim">level ${AL.level}${AL.guests ? ` · +${AL.guests} guest${AL.guests > 1 ? "s" : ""} a day` : ""}${AL.sellBonus ? ` · +${pct(AL.sellBonus)} sale price` : ""}</div></td></tr>`
      + (ALn ? `<tr><td>Next level</td><td class="n">${n0(ALn.need)} <span class="small dim">${n0(ALn.need - al)} more</span></td></tr>` : "")
      + (needLic ? `<tr><td>${licBadge(nextLic.level)} asks</td><td class="n ${al < needLic ? "warn" : "ok"}">${n0(needLic)}${al < needLic ? ` <span class="small dim">${n0(needLic - al)} more</span>` : ""}</td></tr>` : "") + `</table>`
      + cabinetRows(false));
    /* Shop Relics: the relic cabinets, apart from Allure (relics add 0). Relic I is free and opens with the first relic found
       (BP_DisplayCabinetCtl_AntiqueA PollRelicTutorial 0519-0670: tutorial history holds ObtainRelic), not at Silver
       (03_shop.md § Display cabinet slots), so the section shows once a relic is logged */
    const relShown = allRelics().filter((x) => x.r.state === "display").length;
    if (allRelics().length) h += fold("!led:relics", "win lw", `<div class="title">Shop Relics</div><span class="small dim fsum">${relShown} on display</span>`, cabinetRows(true));
    h += bonusFold();
    const canMake = jewelOpen() && allPieces().some((x) => x.p.state === "stock" && isCut(x.p));
    h += `<div class="ctl"><button class="btn" data-led="nextday">Start day ${days + 1}</button><button class="btn" data-led="inv">Manage stock</button>`
      + (jewelOpen() ? `<button class="btn" data-led="makejewel"${canMake ? "" : " disabled"}>Make jewellery</button>` : "") + `<button class="btn" data-led="trends">View trends</button></div>`;
    let run = 0;
    const tot = {};
    for (let d = 1; d <= days; d++) { run += byDay[d] ? byDay[d].net : 0; tot[d] = run; }
    // D-074: the current day is its own window; history below holds the last HIST_DAYS days, the rest behind a button
    const dayHead = (d) => { const r = byDay[d], up = L.licences.find((x) => x.day === d); return `<span class="lnn">Day ${d}</span>${up ? licBadge(up.licence) : ""}<span class="small ${r && r.net < 0 ? "bad" : "dim"}">${r && r.net ? signed(r.net) : ""}</span><span class="small dim dtot">money ${n0(start + tot[d] - moved(d))}</span>`; };
    h += `<div class="win day cur"><div class="title">Today · day ${days}</div><div class="curh small">${byDay[days] && byDay[days].net ? `<span class="${byDay[days].net < 0 ? "bad" : "ok"}">net ${signed(byDay[days].net)}</span>` : ""}<span class="dim dtot">money at day end ${n0(start + tot[days] - moved(days))}</span></div>${dayBody(days, cr, DC)}</div>`;
    if (days > 1) {
      const from = ledAllDays ? 1 : Math.max(1, days - HIST_DAYS);
      h += `<div class="grp">History</div>`;
      for (let d = days - 1; d >= from; d--) h += fold("d:" + d, "ln day", dayHead(d), dayBody(d, cr, DC));
      if (days - 1 > HIST_DAYS) h += `<div class="ctl"><button class="btn" data-led="alldays">${ledAllDays ? `Show the last ${HIST_DAYS} days` : `Show ${from - 1} earlier day${from - 1 > 1 ? "s" : ""}`}</button></div>`;
    }
    h += `<div class="win"><div class="title">This game</div><div class="ctl"><label>Difficulty<select data-leddiff>${opt(DIFF.order.map((k) => [k, k]), gameDiff())}</select></label></div>`
      + `<label class="lg"><input type="checkbox" data-ledfollow${st.followLed ? " checked" : ""}> Use the ledger's licence in every tab</label>`
      + `<div class="ctl"><button class="btn" data-led="export"${L.stones.length || L.jewels.length || L.income.length || L.costs.length || L.licences.length || L.reserve.length ? "" : " disabled"}>Export</button><button class="btn" data-led="import">Import</button><button class="btn" data-led="clear">${ledArm ? "Tap to confirm" : "Clear"}</button></div><p class="small dim">Kept in this browser only.</p></div>`;
    return h;
  }

  /* inventory (LED-29): every stone logged (bought, starting, free) and every jewellery piece made, newest first, with
     their fates and value; filtered by status, kind and mineral (kept in the browser); a row opens its card. Jewellery not
     worn or on display lives here (user 2026-12-28), like the pieces of a stone */
  const INV_STATUS = [["open", "Still in stock"], ["done", "Finished"], ["all", "Everything"]];
  const INV_KIND = [["all", "Stones and jewellery"], ["stones", "Every stone"], ["bought", "Bought stones"], ["free", "Free stones"], ["jewel", "Jewellery"]];
  const jewelRow = (j) => row(`data-ledjewel="${esc(j.id)}"`, jewelTag(j), `<div class="sub">made day ${j.day} · ${gemsTxt(j)}</div><div class="sub">${jewelFate(j)}</div>`, n0(jewelValue(j)));
  function invLayer() {
    const f = (st.inv = Object.assign({ status: "open", source: "all", mineral: "" }, st.inv));
    if (!INV_KIND.some((k) => k[0] === f.source)) f.source = "all";
    return { title: "Inventory", render: () => {
      const cr = credits(), L = st.led;
      const jewelMins = (j) => j.gems.map((id) => { const x = gemOf(id); return x && x.p.mineral; });
      const mins = [...new Set(allPieces().map((x) => x.p.mineral))].filter((m) => MIN[m]).sort((a, b) => mname(a).localeCompare(mname(b)));
      if (f.mineral && !mins.includes(f.mineral)) f.mineral = "";
      const okStatus = (open) => f.status === "all" || (f.status === "open") === open;
      const stones = f.source === "jewel" ? [] : L.stones.filter((s) => okStatus(stoneOpen(s))
          && (f.source === "all" || f.source === "stones" || (f.source === "free") === !!(s.start || s.gift))
          && (!f.mineral || s.pieces.some((p) => p.mineral === f.mineral))).map((s) => ({ day: s.day, html: stoneRow(s, cr, true) }));
      const jewels = f.source === "all" || f.source === "jewel" ? L.jewels.filter((j) => okStatus(j.state === "stock") && (!f.mineral || jewelMins(j).includes(f.mineral)))
        .map((j) => ({ day: j.day, html: jewelRow(j) })) : [];
      const list = stones.concat(jewels).sort((a, b) => b.day - a.day);
      return `<div class="ctl"><label>Show<select data-inv="status">${opt(INV_STATUS, f.status)}</select></label><label>Kind<select data-inv="source">${opt(INV_KIND, f.source)}</select></label>`
        + `<label>Mineral<select data-inv="mineral">${opt([["", "Any mineral"]].concat(mins.map((m) => [m, mname(m)])), f.mineral)}</select></label></div>`
        + (list.length ? `<ul class="rows">${list.map((x) => x.html).join("")}</ul>` : `<p class="dim">Nothing matches.</p>`);
    },
    bind: (el) => {
      el.addEventListener("change", (e) => { const k = e.target.dataset.inv; if (k) { f[k] = e.target.value; persist(); drawOv(true); } });
      el.addEventListener("click", (e) => { const b = e.target.closest("[data-ledstone],[data-ledjewel]"); if (b) openOv(b.dataset.ledjewel ? jewelLayer(b.dataset.ledjewel) : stoneLayer(b.dataset.ledstone)); });
    } };
  }

  /* trends (LED-35, D-064): charts over the ledger's own money; actual money unless "with unsold" adds the projection
     the stone card shows (unsold pieces at rough value, an unchiselled stone at its contents value at purchase) */
  const TR_VIEWS = [["money", "Money over time"], ["channels", "Earnings by channel"], ["sellers", "Profit by seller"], ["seller", "One seller over time"]];
  const TR_COUNT = [["money", "Money so far"], ["proj", "With unsold at rough value"]];
  const TR_GROUP = [["1", "Per day"], ["4", "Per 4 days"]];
  // sale channels in the palette's fixed order (a channel keeps its colour when others are empty)
  const CHANNELS = [["comRough", "Commission · rough"], ["comCut", "Commission · cut"], ["ore", "Ore buyer"], ["other", "Other buyer · relics"],
    ["jewel", "Jewellery"], ["auction", "Auction"], ["event", "Scripted event"], ["inc", "Other income"]];
  const saleChannel = (sale) => (sale.buyer === "Ore" ? "ore" : sale.buyer === "Other" ? "other" : sale.buyer === "Auction" ? "auction" : sale.form === "cut" ? "comCut" : "comRough");
  const sellerOf = (s) => (s.start || s.gift ? "free" : s.seller || (LINE[s.line] ? LINE[s.line].s.id : "?"));
  const sellerName = (k) => (k === "free" ? "Free stones" : SELL[k] ? SELL[k].name : "Unknown seller");
  function stoneMoney(s, cr, proj) {
    const B = book(s, cr), E = proj && !s.pieces.length && stoneOpen(s) && !s.start && !s.gift ? buyExpect(s) : null;
    const un = proj ? B.sum + (E && E.value ? E.value : 0) : 0;
    return { paid: num(s.paid), back: B.returned, un, net: B.returned + un - num(s.paid), open: stoneOpen(s) };
  }
  // one chart box: title, then a placeholder the layer's bind fills at its measured width; tips[i] = tooltip html
  const chartBox = (id, title) => `<div class="chart" data-chart="${id}"><div class="ctitle">${title}</div><div class="cscroll"></div><div class="ctip hidden"></div></div>`;
  const tipHtml = (head, rows) => `<b>${esc(head)}</b>` + rows.map(([n, v, c]) => `<div class="tr">${c ? `<i style="background:${c}"></i>` : ""}<span>${esc(n)}</span><span>${v}</span></div>`).join("");
  function trendsLayer() {
    const f = (st.trend = Object.assign({ view: "money", count: "money", group: "1", seller: "" }, st.trend));
    const layer = { title: "Trends" }, charts = {};
    const sel = (k, list) => `<label>${{ view: "Chart", count: "Count", group: "Group", seller: "Seller" }[k]}<select data-tr="${k}">${opt(list, f[k])}</select></label>`;
    layer.render = () => {
      const L = st.led, cr = credits(), days = dayCount(), proj = f.count === "proj";
      for (const k in charts) delete charts[k];
      let h = `<div class="ctl">${sel("view", TR_VIEWS)}`;
      if (f.view === "money") {
        const N = F.dayNet(dayMoves(), 0), byDay = by(N.rows, "day"), start = F.startMoney(D.calc, gameDiff());
        const labels = [], money = [], net = [], tips = [];
        let run = 0;
        for (let d = 1; d <= days; d++) {
          const r = byDay[d] || { sold: 0, paid: 0, net: 0 };
          run += r.net; labels.push(d);
          money.push(start + run - (reserveAt(d) - D.reserve.start)); net.push(r.net);
          tips.push(tipHtml(`Day ${d}`, [["Money at day end", n0(money[d - 1])], ["Earned", n0(r.sold)], ["Spent", n0(r.paid)], ["Net", signed(r.net)]]));
        }
        charts.money = { kind: "line", o: { labels, values: money, label: "Money at the end of each day" }, tips };
        charts.net = { kind: "bars", o: { labels, series: [{ values: net }], signed: true, label: "Net per day" }, tips };
        h += `</div>` + chartBox("money", "Money at the end of each day") + chartBox("net", "Net per day <span class=\"dim\">(earned − spent)</span>");
      } else if (f.view === "channels") {
        const g = +f.group || 1, nb = Math.ceil(days / g), V = Object.fromEntries(CHANNELS.map(([k]) => [k, new Array(nb).fill(0)]));
        const add = (k, day, v) => { if (v && day >= 1 && day <= days) V[k][Math.floor((day - 1) / g)] += v; };
        for (const { p } of allPieces()) if (p.state === "sold" && p.sale) add(saleChannel(p.sale), p.sale.day, num(p.sale.price));
        for (const { r } of allRelics()) if (r.state === "sold" && r.sale) add("other", r.sale.day, num(r.sale.price));
        for (const j of L.jewels) if (j.state === "sold" && j.sale) add("jewel", j.sale.day, num(j.sale.price));
        for (const x of L.income) add(x.source === "auction" ? "auction" : x.source === "event" ? "event" : "inc", x.day, num(x.amount));
        const labels = Array.from({ length: nb }, (_, i) => (g === 1 ? i + 1 : `${i * g + 1}–${Math.min(days, i * g + g)}`));
        const tot = Object.fromEntries(CHANNELS.map(([k]) => [k, V[k].reduce((a, v) => a + v, 0)])), all = Object.values(tot).reduce((a, v) => a + v, 0);
        const shown = CHANNELS.map(([k, n], i) => ({ k, n, color: CH.SERIES[i], values: V[k] })).filter((s) => tot[s.k]);
        const tips = labels.map((l, i) => tipHtml(g === 1 ? `Day ${l}` : `Days ${l}`, shown.filter((s) => s.values[i]).map((s) => [s.n, n0(s.values[i]), s.color])
          .concat([["Total", n0(shown.reduce((a, s) => a + s.values[i], 0))]])));
        h += sel("group", TR_GROUP) + `</div>`;
        if (!all) return h + `<p class="dim">Nothing earned yet. Log a sale or income to see where the money comes from.</p>`;
        charts.ch = { kind: "bars", o: { labels, series: shown, label: "Earnings by channel" }, tips };
        h += chartBox("ch", "Earned by channel") + `<table class="kv"><tr><th>Channel</th><th class="n">Earned</th><th class="n">Share</th></tr>`
          + shown.map((s) => `<tr><td><i class="sw" style="background:${s.color}"></i>${esc(s.n)}</td><td class="n">${n0(tot[s.k])}</td><td class="n">${Math.round((tot[s.k] / all) * 100)}%</td></tr>`).join("")
          + `<tr><td>All channels</td><td class="n">${n0(all)}</td><td class="n"></td></tr></table>`;
      } else {
        const G = {};
        for (const s of L.stones) { const k = sellerOf(s); (G[k] = G[k] || []).push(s); }
        const keys = Object.keys(G).sort((a, b) => (a === "free") - (b === "free") || sellerName(a).localeCompare(sellerName(b)));
        h += sel("count", TR_COUNT);
        if (f.view === "seller") {
          if (!G[f.seller]) f.seller = keys.find((k) => k !== "free") || keys[0] || "";
          h += sel("seller", keys.map((k) => [k, sellerName(k)]));
        }
        h += `</div>`;
        if (!keys.length) return h + `<p class="dim">No stones logged yet.</p>`;
        if (f.view === "sellers") {
          const rows = keys.map((k) => {
            const M = G[k].map((s) => stoneMoney(s, cr, proj)), sum = (q) => M.reduce((a, m) => a + m[q], 0), open = M.filter((m) => m.open).length;
            return { name: esc(sellerName(k)), value: sum("net"), attr: `data-trseller="${esc(k)}"`,
              sub: `${M.length} stone${M.length > 1 ? "s" : ""} · paid ${n0(sum("paid"))} · back ${n0(sum("back"))}${proj && Math.round(sum("un")) ? ` · unsold ~${n0(sum("un"))}` : ""}${open ? ` · ${open} still open` : ""}` };
          }).sort((a, b) => b.value - a.value);
          return h + CH.hbars(rows, signed) + `<p class="small dim">Tap a seller to see each stone over time.</p>`;
        }
        const list = (G[f.seller] || []).slice().sort((a, b) => a.day - b.day), M = list.map((s) => stoneMoney(s, cr, proj));
        const sum = (q) => M.reduce((a, m) => a + m[q], 0);
        charts.st = { kind: "bars", o: { labels: list.map((s) => s.day), series: [{ values: M.map((m) => m.net) }], signed: true, label: "Net per stone" },
          tips: list.map((s, i) => tipHtml(stoneName(s), [["Day", s.day], ...(LINE[s.line] ? [["Line", esc(LINE[s.line].l.name)]] : []), ["Paid", n0(M[i].paid)], ["Back", n0(M[i].back)],
            ...(proj && M[i].un ? [["Unsold ~", n0(M[i].un)]] : []), ["Net", signed(M[i].net)]])) };
        h += chartBox("st", "Net per stone <span class=\"dim\">(by purchase day)</span>")
          + `<table class="kv"><tr><td>Stones</td><td class="n">${list.length}</td></tr><tr><td>Paid</td><td class="n">${n0(sum("paid"))}</td></tr><tr><td>Back</td><td class="n">${n0(sum("back"))}</td></tr>`
          + (proj ? `<tr><td>Unsold ~</td><td class="n">${n0(sum("un"))}</td></tr>` : "")
          + `<tr><td>Net</td><td class="n ${sum("net") < 0 ? "bad" : "ok"}">${signed(sum("net"))}</td></tr><tr><td>Per stone</td><td class="n ${sum("net") < 0 ? "bad" : "ok"}">${signed(sum("net") / list.length)}</td></tr></table>`;
      }
      return h;
    };
    layer.bind = (el) => {
      for (const box of el.querySelectorAll("[data-chart]")) {
        const c = charts[box.dataset.chart], sc = $(".cscroll", box), tip = $(".ctip", box);
        if (!c) continue;
        sc.innerHTML = CH[c.kind](c.o, sc.clientWidth);
        if (!layer.scrolled) sc.scrollLeft = sc.scrollWidth; // newest days in view on first open
        const svgEl = $("svg.cv", sc), xh = $(".xh", sc), xd = $(".xd", sc);
        const show = (e) => {
          const r = e.target.closest && e.target.closest(".hit");
          if (!r) return;
          const i = +r.dataset.i, rb = r.getBoundingClientRect(), bb = box.getBoundingClientRect();
          tip.innerHTML = c.tips[i]; tip.classList.remove("hidden");
          const x = rb.left + rb.width / 2 - bb.left, tw = tip.offsetWidth;
          tip.style.left = Math.max(0, Math.min(bb.width - tw, x > bb.width / 2 ? x - tw - 14 : x + 14)) + "px"; // beside the mark, never over it
          for (const h2 of svgEl.querySelectorAll(".hit.on")) h2.classList.remove("on");
          r.classList.add("on");
          if (xh) {
            for (const a of ["x1", "x2"]) xh.setAttribute(a, r.dataset.cx);
            xd.setAttribute("cx", r.dataset.cx); xd.setAttribute("cy", r.dataset.cy);
            xh.setAttribute("visibility", "visible"); xd.setAttribute("visibility", "visible");
          }
        };
        svgEl.addEventListener("pointermove", show);
        svgEl.addEventListener("pointerdown", show);
        svgEl.addEventListener("click", show);
        svgEl.addEventListener("pointerleave", (e) => {
          if (e.pointerType !== "mouse") return; // a tap keeps its tooltip
          tip.classList.add("hidden");
          if (xh) { xh.setAttribute("visibility", "hidden"); xd.setAttribute("visibility", "hidden"); }
        });
      }
      layer.scrolled = true;
      el.addEventListener("change", (e) => { const k = e.target.dataset.tr; if (k) { f[k] = e.target.value; layer.scrolled = false; persist(); drawOv(true); } });
      el.addEventListener("click", (e) => { const b = e.target.closest("[data-trseller]"); if (b) { f.view = "seller"; f.seller = b.dataset.trseller; layer.scrolled = false; persist(); drawOv(); } });
    };
    return layer;
  }

  /* pick the piece a sale is for (LED-3): jewellery in stock first (LED-57), then every piece in stock, newest stone first.
     LED-56: mineral and quality drop-downs narrow the list; each lists only what is in stock, a quality matches only gems
     with quality tiers */
  function pickSaleLayer(day) {
    const stock = allPieces().filter((x) => x.p.state === "stock").sort((a, b) => b.s.day - a.s.day);
    const f = st.sf, mins = [...new Set(stock.map((x) => x.p.mineral))].sort((a, b) => mname(a).localeCompare(mname(b)));
    // mineral types (families, e.g. Noble Crystal) head the Mineral list as "fam:<id>", codex order
    const fams = [...new Set(mins.map((id) => MIN[id] && MIN[id].family).filter((x) => FAM[x]))].sort((a, b) => FAM[a].order - FAM[b].order);
    const minOk = (id) => !f.mineral || (f.mineral.startsWith("fam:") ? MIN[id] && MIN[id].family === f.mineral.slice(4) : id === f.mineral);
    const quals = C.qualities.filter((q) => stock.some((x) => qualTxt(x.p) && x.p.quality === q.id));
    const jw = st.led.jewels.filter((j) => j.state === "stock").sort((a, b) => b.day - a.day);
    const render = () => {
      if (!stock.length && !jw.length) return `<p class="dim">Nothing in stock.</p>`;
      if (!mins.includes(f.mineral) && !fams.some((x) => "fam:" + x === f.mineral)) f.mineral = "";
      if (!quals.some((q) => q.id === f.quality)) f.quality = "";
      const shown = stock.filter(({ p }) => minOk(p.mineral) && (!f.quality || (qualTxt(p) && p.quality === f.quality)));
      const minSel = opt([["", "All minerals"]], f.mineral)
        + (fams.length > 1 ? `<optgroup label="Types">${opt(fams.map((x) => ["fam:" + x, FAM[x].name]), f.mineral)}</optgroup><optgroup label="Minerals">` : "")
        + opt(mins.map((id) => [id, mname(id)]), f.mineral) + (fams.length > 1 ? `</optgroup>` : "");
      return (jw.length ? `<ul class="rows">${jw.map((j) => row(`data-pick="jw|${esc(j.id)}"`, jewelTag(j), `<div class="sub">${gemsTxt(j)}</div>`, n0(jewelSale(j)))).join("")}</ul>` : "")
        + (mins.length > 1 || quals.length > 1 ? `<div class="ctl">${mins.length > 1 ? `<label>Mineral<select data-sf="mineral">${minSel}</select></label>` : ""}`
          + `${quals.length > 1 ? `<label>Quality<select data-sf="quality">${opt([["", "All qualities"]].concat(quals.map((q) => [q.id, q.name])), f.quality)}</select></label>` : ""}</div>` : "")
        + (shown.length
          ? `<ul class="rows">${shown.map(({ s, p }) => { const e = pieceExp(p); return row(`data-pick="${esc(s.id)}|${esc(p.id)}"`, pieceTag(p), `<div class="sub">${esc(stoneName(s))}, day ${s.day}</div>`, `${n0(e.raw)}<div class="small dim">${e.com ? `commission ~${n0(e.com)}` : "rough"}</div>`); }).join("")}</ul>`
          : stock.length ? `<p class="dim">No piece in stock matches.</p>` : "");
    };
    return { title: `Log a sale · day ${day}`, render,
      bind: (el) => {
        el.addEventListener("change", (e) => { const k = e.target.dataset.sf; if (k) { f[k] = e.target.value; persist(); drawOv(true); } });
        el.addEventListener("click", (e) => {
          const b = e.target.closest("[data-pick]");
          if (!b) return;
          const [sid, pid] = b.dataset.pick.split("|");
          stack[stack.length - 1] = sid === "jw" ? jewelSellLayer(pid, day) : sellLayer(sid, pid, day);
          drawOv();
        });
      } };
  }
  // a licence upgrade (LED-14, LED-15): its fee is billed from the cycle after the next bill
  function licLayer(id, day) {
    const list = st.led.licences, x0 = id && list.find((x) => x.id === id);
    const f = x0 ? Object.assign({}, x0) : { day, licence: Math.min(licAt(day) + 1, D.licences.length) };
    const layer = { title: x0 ? "Licence upgrade" : "Log a licence upgrade" };
    const duesTxt = () => {
      const d = Math.max(1, Math.round(num(f.day)) || 1), du = F.dues(D.calc, +f.licence, gameDiff());
      const S = F.duesSchedule(D.calc, list.filter((x) => x !== x0).concat([{ day: d, licence: +f.licence }]), gameDiff(), d + 3 * du.period);
      const b = S.bills.find((y) => y.day > d), b2 = b && S.bills.find((y) => y.day > b.day);
      return du.fee ? `Dues ${n0(du.fee)} every ${du.period} days (${esc(gameDiff())}). The bill on day ${b ? b.day : "–"} is still at the old licence; the new fee starts on day ${b2 ? b2.day : "–"}.` : "No dues at this licence.";
    };
    layer.render = () => `<div class="ctl"><label>Day<input type="number" inputmode="numeric" min="1" step="1" value="${esc(f.day)}" data-df="day"></label>`
      + `<label>New licence<select data-df="licence">${opt(LIC_OPTS(), f.licence)}</select></label></div>`
      + `<p class="small dim">${duesTxt()}</p>`
      + (D.attraction.licence[f.licence] ? (() => { const need = D.attraction.licence[f.licence], have = allureAt(Math.max(1, Math.round(num(f.day)) || 1)); return `<p class="small">Registering asks ${n0(need)} Shop Allure; on display that day: <span class="${have < need ? "warn" : "ok"}">${n0(have)}</span></p>`; })() : "")
      + `<div class="ctl"><button class="btn" data-dact="save">${x0 ? "Save" : "Log"}</button>${x0 ? `<button class="btn" data-dact="del">${layer.arm ? "Confirm" : "Delete"}</button>` : ""}</div>`;
    layer.bind = (el) => {
      el.addEventListener("input", (e) => { const k = e.target.dataset.df; if (k && e.target.tagName !== "SELECT") f[k] = e.target.value; });
      el.addEventListener("change", (e) => { const k = e.target.dataset.df; if (k) { f[k] = +e.target.value; drawOv(true); } });
      el.addEventListener("click", (e) => {
        const b = e.target.closest("[data-dact]");
        if (!b) return;
        if (b.dataset.dact === "del") {
          if (!layer.arm) { layer.arm = true; drawOv(true); return; }
          list.splice(list.indexOf(x0), 1);
        } else {
          const rec = { day: Math.max(1, Math.round(num(f.day)) || 1), licence: +f.licence };
          if (x0) Object.assign(x0, rec); else list.push(Object.assign({ id: uid() }, rec));
        }
        persist(); closeOv();
      });
    };
    return layer;
  }

  // a deleted stone's gems leave any jewellery sale they were in; a sale left with no gem goes too
  function deleteStone(id) {
    st.led.stones = st.led.stones.filter((s) => s.id !== id);
    const keep = new Set(allPieces().map((x) => x.p.id));
    st.led.jewels.forEach((j) => { j.gems = j.gems.filter((g) => keep.has(g)); });
    st.led.jewels = st.led.jewels.filter((j) => j.gems.length);
  }
  /* purchase form (LED-1): new from "Log a purchase" / "Log this purchase", or editing a stone's purchase */
  function buyLayer(init, editId) {
    const d0 = init.day || dayCount(), last = st.led.lastBuy;
    // LED-36: a new purchase on the same day as the last one starts from that seller, line and stone; a new day starts fresh
    const again = !editId && last && last.day === d0 && LINE[last.line] ? { seller: last.seller, line: last.line, ore: last.ore, linePicked: true } : {};
    const f = Object.assign({ day: d0, seller: "", line: "", ore: "", paid: "", weight: "", host: "" }, again, init);
    const fix = () => {
      f.licence = licAt(Math.max(1, Math.round(num(f.day)) || 1));
      if (f.line && LINE[f.line]) f.seller = LINE[f.line].s.id;
      if (!SELL[f.seller]) f.seller = D.sellers[0].id;
      const lines = SELL[f.seller].lines;
      // default: the highest supply line the form's licence opens (lines run from low to high licence)
      if (!lines.some((l) => l.id === f.line)) f.line = (lines.filter((l) => (l.licence || 1) <= f.licence).pop() || lines[0]).id;
      const ores = lineOres(LINE[f.line].l, f.licence);
      if (!ores.some((x) => x.ore === f.ore)) f.ore = ores[0].ore;
      const H = hostsOf(f.ore);
      if (!H.some((x) => x.id === f.host)) f.host = H.length ? H[0].id : "";
    };
    const exTxt = () => {
      const E = buyExpect(f);
      if (!E) return "";
      const paid = num(f.paid);
      return `<table class="kv"><tr><td>${E.auction ? "Start price" : "Expected price"}</td><td class="n">${E.avg != null ? `${n0(E.avg)} <span class="dim">(${n0(E.min)}–${n0(E.max)})</span>` : "–"}</td></tr>`
        + `<tr><td>Projected contents value</td><td class="n">${n0(E.value)}${paid ? ` <span class="${E.value < paid ? "bad" : "dim"}">(${signed(E.value - paid)})</span>` : ""}</td></tr></table>`;
    };
    const layer = { title: editId ? "Edit the purchase" : "Log a purchase" };
    layer.render = () => {
      fix();
      const S = SELL[f.seller], ores = lineOres(LINE[f.line].l, f.licence);
      // the Auction joins the sellers once the licence opens it (licence 4, AuctionUnlockLicenseLevel)
      const sellers = D.sellers.concat(f.licence >= D.auctionLicence || f.seller === AUC.id ? [AUC] : []);
      return `<div class="ctl"><label>Seller<select data-bf="seller">${opt(sellers.map((s) => [s.id, s.name]), f.seller)}</select></label>`
        + (S.lines.length > 1 ? `<label>${S === AUC ? "Hall" : "Supply line"}<select data-bf="line">${opt(S.lines.map((l) => [l.id, `${l.name} · ${licShort(l.licence)}`]), f.line)}</select></label>` : "") + `</div>`
        + (ores.length > 1 ? `<div class="ctl"><label>Stone<select data-bf="ore">${opt(ores.map((x) => [x.ore, ORE[x.ore].name]), f.ore)}</select></label></div>` : `<p class="small"><b>${esc(ORE[f.ore].name)}</b></p>`)
        + stoneTells(ORE[f.ore], ores.map((x) => ORE[x.ore]))
        // D-073: the stone's card opens on top of the form (Back returns with the form as it was) to check what it holds
        + `<p class="small"><a class="link" href="#/o/${esc(encodeURIComponent(f.ore))}" data-open="o:${esc(f.ore)}">View what this stone holds</a></p>`
        + `<div class="ctl"><label>Day<input type="number" inputmode="numeric" min="1" step="1" value="${esc(f.day)}" data-bf="day"></label><label>Price paid<input type="number" inputmode="numeric" min="0" step="1" value="${esc(f.paid)}" data-bf="paid" id="bf-paid"></label></div>`
        + `<div class="ctl"><label style="flex-basis:140px">Weight (g)<input type="number" inputmode="numeric" min="0" step="1" value="${esc(f.weight)}" data-bf="weight"></label>`
        + (hostsOf(f.ore).length ? `<label>Host rock<select data-bf="host">${opt(hostsOf(f.ore).map((x) => [x.id, MIN[x.id].name]), f.host)}</select></label>` : "") + `</div>`
        + `<div id="bf-ex">${exTxt()}</div>`
        + `<div class="ctl"><button class="btn" data-bact="save">${editId ? "Save" : "Log"}</button>${editId ? `<button class="btn" data-bact="del">${layer.arm ? "Confirm" : "Delete"}</button>` : ""}</div>`;
    };
    layer.bind = (el) => {
      if (!editId && !layer.focused) { layer.focused = true; const p = $("#bf-paid", el); if (p) p.focus(); }
      el.addEventListener("input", (e) => {
        const k = e.target.dataset.bf;
        if (k === "paid" || k === "day" || k === "weight") { f[k] = e.target.value; fix(); $("#bf-ex", el).innerHTML = exTxt(); }
      });
      el.addEventListener("change", (e) => {
        const k = e.target.dataset.bf;
        if (!k || k === "paid" || k === "day" || k === "weight") return;
        f[k] = e.target.value;
        if (k === "line") f.linePicked = true;
        if (k === "seller") { f.line = ""; f.linePicked = false; }
        drawOv(true);
      });
      el.addEventListener("click", (e) => {
        const b = e.target.closest("[data-bact]");
        if (!b) return;
        if (b.dataset.bact === "del") {
          if (!layer.arm) { layer.arm = true; drawOv(true); return; }
          deleteStone(editId); persist(); closeAll(); return;
        }
        const rec = { day: Math.max(1, Math.round(num(f.day)) || 1), seller: f.seller, line: f.line, ore: f.ore, paid: Math.round(num(f.paid)), weight: Math.round(num(f.weight)) || "", host: f.host };
        if (editId) { Object.assign(stoneOfLed(editId), rec); persist(); closeOv(); return; }
        const s = Object.assign({ id: uid() }, rec, { pieces: [] }); // D-047: pieces are added as they come out
        st.led.stones.push(s); st.led.lastBuy = { day: rec.day, seller: rec.seller, line: rec.line, ore: rec.ore }; persist();
        stack[stack.length - 1] = stoneLayer(s.id); drawOv();
      });
    };
    return layer;
  }

  /* stone card (LED-2..4): the buy, its pieces (added as they come out, D-047), the break-even */
  function stoneLayer(id) {
    const layer = { get title() { const s = stoneOfLed(id); return s ? esc(stoneName(s)) : "Stone"; } };
    const mOpts = (s, cur, p) => {
      const inStone = new Set(s.start ? START.minerals : s.gift && GSTONE[s.gift] ? GSTONE[s.gift].pieces.map((p) => p.mineral) : (ORE[s.ore] ? ORE[s.ore].minerals.concat(ORE[s.ore].bait ? ORE[s.ore].bait.minerals : []) : []).map((g) => g.id));
      // pieces are gems and sold-as-ore stones, plus cullet from a bait copy (it marks the stone as the bait); waste rock and
      // metals are never kept (a saved one stays listed)
      const keep = (m) => gemLike(m) || (isCullet(m.id) && inStone.has(m.id)) || m.id === cur;
      const a = D.minerals.filter((m) => inStone.has(m.id) && keep(m)), b = D.minerals.filter((m) => !inStone.has(m.id) && m.price > 0 && keep(m)).sort((x, y) => x.name.localeCompare(y.name));
      const o = (m) => `<option value="${esc(m.id)}"${m.id === cur ? " selected" : ""}>${esc(m.name)}</option>`;
      return `<optgroup label="In this stone">${a.map(o).join("")}</optgroup><optgroup label="Other minerals">${b.map(o).join("")}</optgroup>`;
    };
    /* piece limits (D-073): breakage 0-100 %; a weight above 0 and at most the stone's logged weight. No cap at the
       mineral's rolled target size (D-087): the habit builder keeps the shape closest to the target, which can overshoot
       it. No piece count limit (D-084): a gem cut apart with a fretsaw becomes several separate pieces */
    const maxW = (s) => num(s.weight) || Infinity;
    const clampPiece = (s, p, k) => {
      if (k === "dmg") p.dmg = Math.min(100, Math.max(0, num(p.dmg)));
      if (k === "weight") { const w = num(p.weight), mx = maxW(s, p); p.weight = w <= 0 ? (p.weight === "" ? "" : 1) : Math.min(w, mx); }
    };
    const limTxt = (s, p) => {
      const mx = maxW(s, p);
      return mx < Infinity ? `<span class="dim">up to ${n0(mx)} g</span>` : "";
    };
    const valTxt = (p) => { const e = pieceExp(p); if (isCut(p)) return `Cut ${n0(e.cut)} · gem power ${trim(e.power, 2)} · Allure ${F.allure(e.cutItem)} on display`; return `Rough ${n0(e.raw)}${e.com ? ` · commission ~${n0(e.com)}` : ""}`; };
    // actual money first (LED-4); the projection of the unsold pieces is a guide to how hard the rest is to sell
    const beTxt = (s) => {
      const B = book(s), E = s.start || s.gift ? null : buyExpect(s);
      let h = `<table class="kv"><tr><td>Paid</td><td class="n">${n0(num(s.paid))}</td></tr><tr><td>Earned so far</td><td class="n">${n0(B.returned)}</td></tr>`
        + `<tr><td>${stoneOpen(s) ? "Net so far" : "Net"}</td><td class="n ${B.need > 0 ? "bad" : "ok"}">${signed(-B.need)}</td></tr></table>`;
      if (B.stockP.length) {
        h += `<h3>Projection</h3><table class="kv"><tr><th>Unsold</th><th class="n">Projected</th>${B.need > 0 ? `<th class="n">Must fetch</th>` : ""}</tr>`
          + B.stockP.map((p, i) => { const e = B.exp[i]; return `<tr><td>${pieceTag(p)}</td><td class="n">${e.raw ? `${n0(B.best[i])}${e.com ? `<div class="small dim">commission ~${n0(e.com)}</div>` : ""}` : "–"}</td>${B.need > 0 ? `<td class="n ${B.least[i] > B.best[i] ? "bad" : ""}">${n0(B.least[i])}</td>` : ""}</tr>`; }).join("")
          + `</table><p class="small">${verdictTxt(B)}${B.verdict === "profit" || B.verdict === "covered" ? ` · unsold projected ${n0(B.sum)} more` : ""}</p>`;
      } else if (!stoneOpen(s)) h += `<p class="small">${esc(outcomeTxt(s, B)[0].toUpperCase() + outcomeTxt(s, B).slice(1))}${isBait(s) ? ": cullet came out, so it was the bait copy" : s.pieces.length ? "" : ": nothing in this stone sells"}.</p>`;
      else if (E) h += `<p class="small dim">Projected contents value at purchase ${n0(E.value)}.</p>`;
      return h;
    };
    // LED-50: relics chiselled out of this stone; the list offers its pool first (with each relic's share), then the rest
    const relicOpts = (s, cur) => {
      const pool = relicPool(s).filter((x) => RELIC[x.id]), inP = new Set(pool.map((x) => x.id));
      const o = (r, sh) => `<option value="${esc(r.id)}"${r.id === cur ? " selected" : ""}>${esc(r.name)}${sh != null ? ` (${pct(sh)})` : ""}</option>`;
      const rest = D.relics.items.filter((r) => !inP.has(r.id)).sort((a, b) => a.name.localeCompare(b.name));
      return (pool.length ? `<optgroup label="This stone's relics">${pool.map((x) => o(RELIC[x.id], x.share)).join("")}</optgroup>` : "")
        + `<optgroup label="${pool.length ? "Other relics" : "Relics"}">${rest.map((r) => o(r)).join("")}</optgroup>`;
    };
    const relicInfo = (r) => { const R = RELIC[r.relic], v = relicSell(R); return R ? `<div class="small dim">${v != null ? `Sells for ${n0(v)}` : "Cannot be sold"}${R.effects.length ? ` · on display: ${esc(R.effects.join(", "))}` : ""}</div>` : ""; };
    const relicWin = (s) => {
      const rs = relicsOf(s);
      let h = `<div class="win"><div class="title">Relics</div>`;
      for (const r of rs) {
        const rid = esc(r.id), sale = r.sale || {}, disp = r.disp || {};
        if (r.state === "stock") {
          h += `<div class="stone"><div class="ctl"><label>Relic<select data-rf="relic" data-rid="${rid}">${relicOpts(s, r.relic)}</select></label></div>${relicInfo(r)}`
            + `<div class="ctl acts">${relicSell(RELIC[r.relic]) != null ? `<button class="btn" data-ract="sell" data-rid="${rid}">Sell</button>` : ""}${freeUnits(r).length ? `<button class="btn" data-ract="show" data-rid="${rid}">Display</button>` : ""}<button class="btn" data-ract="del" data-rid="${rid}">${layer.arm === r.id ? "Confirm" : "Delete"}</button></div></div>`;
        } else if (r.state === "display") {
          h += `<div class="stone"><div class="stn">${relicTag(r)}</div><div class="small">In a relic cabinet since day ${disp.day || 1} · Allure 0</div>${relicInfo(r)}${slotWarn(r)}`
            + `<div class="ctl">${slotSel(r, `data-rf="slot" data-rid="${rid}"`)}<label>Since day<input type="number" inputmode="numeric" min="1" step="1" value="${esc(disp.day || 1)}" data-rf="day" data-rid="${rid}"></label></div>`
            + `<div class="ctl acts"><button class="btn" data-ract="unshow" data-rid="${rid}">Take down</button>${relicSell(RELIC[r.relic]) != null ? `<button class="btn" data-ract="sell" data-rid="${rid}">Sell</button>` : ""}</div></div>`;
        } else {
          h += `<div class="stone"><div class="stn">${relicTag(r)}</div><div class="small">Sold for <b>${n0(num(sale.price))}</b> to ${esc(relicBuyerName(sale.buyer))}, day ${sale.day}</div>`
            + `<div class="ctl acts"><button class="btn" data-ract="sell" data-rid="${rid}">Edit sale</button></div></div>`;
        }
      }
      if (!rs.length) h += `<p class="small dim">No relic logged from this stone.</p>`;
      return h + `<div class="ctl acts"><button class="btn" data-ract="add">Add relic</button></div></div>`;
    };
    layer.render = () => {
      const s = stoneOfLed(id);
      if (!s) return `<p class="dim">This stone is no longer in the ledger.</p>`;
      const E = buyExpect(s), cr = credits(), G = s.gift && GSTONE[s.gift];
      let h = G ? `<div class="win"><div class="title">Free stone</div><p class="small">${esc(G.when)}, day ${s.day}. ${esc(G.note)}.</p><p><button class="btn" data-pact="delstone">${layer.arm === "stone" ? "Confirm" : "Delete"}</button></p></div>`
        : s.start ? `<div class="win"><div class="title">Starting stock</div><p class="small">Given free at the start of the game; every game holds the same pieces.</p><p><button class="btn" data-pact="delstone">${layer.arm === "stone" ? "Confirm" : "Delete"}</button></p></div>`
        : `<div class="win"><div class="title">The purchase</div><table class="kv"><tr><td>Day</td><td class="n">${s.day}</td></tr><tr><td>From</td><td class="n">${esc(sellerTxt(s))}</td></tr>`
        + `<tr><td>Licence</td><td class="n">${esc(licShort(licAt(s.day)))} · ${esc(gameDiff())}</td></tr>`
        + (stoneTag(s) ? `<tr><td>Stone</td><td class="n">${esc(stoneTag(s))}</td></tr>` : "")
        + `<tr><td>Paid</td><td class="n">${n0(num(s.paid))}${E && E.avg != null ? `<div class="small dim">expected ${n0(E.avg)} (${n0(E.min)}–${n0(E.max)})</div>` : ""}</td></tr></table>`
        + `<div class="ctl acts"><button class="btn" data-pact="edit">Edit purchase</button>${ORE[s.ore] ? `<button class="btn" data-open="o:${esc(s.ore)}">View ore</button>` : ""}</div></div>`;
      h += `<div class="win"><div class="title">Pieces</div>`;
      for (const p of s.pieces) {
        const m = MIN[p.mineral];
        const pid = esc(p.id);
        if (p.state === "stock" && isCut(p)) {
          h += `<div class="stone"><div class="stn">${pieceTag(p)}</div><div class="small dim">${valTxt(p)}</div>${effTxt(p)}`
            + `<div class="ctl acts"><button class="btn" data-pact="sell" data-pid="${pid}">Sell</button>${freeUnits(p).length ? `<button class="btn" data-pact="show" data-pid="${pid}">Display</button>` : ""}${jewelOpen() ? `<button class="btn" data-pact="setj" data-pid="${pid}">Set in jewellery</button>` : ""}<button class="btn" data-pact="cut" data-pid="${pid}">Edit cut</button><button class="btn" data-pact="del" data-pid="${pid}">${layer.arm === p.id ? "Confirm" : "Delete"}</button></div></div>`;
        } else if (p.state === "stock") {
          h += `<div class="stone"><div class="stn" data-ph="${pid}">${pieceTag(p)}</div><div class="ctl"><label>Mineral<select data-pf="mineral" data-pid="${esc(p.id)}">${mOpts(s, p.mineral, p)}</select></label></div>`
            + `<div class="ctl"><label style="flex-basis:140px">Weight (g)<input type="number" inputmode="decimal" min="0"${maxW(s, p) < Infinity ? ` max="${maxW(s, p)}"` : ""} step="1" value="${esc(p.weight)}" data-pf="weight" data-pid="${esc(p.id)}"></label>`
            + `<label>Breakage %<input type="number" inputmode="decimal" min="0" max="100" step="0.5" value="${esc(p.dmg || 0)}" data-pf="dmg" data-pid="${esc(p.id)}"></label>`
            // breakage sits beside the weight; a gem's quality shares the next row with the Quickened toggle (the game rolls
            // quickening per placed gem and doubles rough and cut value, 01_ores.md § Ore value)
            + (m && gemLike(m) ? `</div><div class="ctl half">` : "")
            + (m && m.qualityEnabled ? `<label>Quality<select data-pf="quality" data-pid="${esc(p.id)}">${opt(C.qualities.map((q) => [q.id, q.name]), p.quality)}</select></label>` : "")
            + (m && gemLike(m) ? `<label class="lg"><input type="checkbox" data-pf="quick" data-pid="${esc(p.id)}"${p.quick ? " checked" : ""}> Quickened</label>` : "") + `</div>`
            + `<div class="small dim" data-pv="${esc(p.id)}">${valTxt(p)}</div>` + (limTxt(s, p) ? `<div class="small">${limTxt(s, p)}</div>` : "")
            + `<div class="ctl acts"><button class="btn" data-pact="sell" data-pid="${esc(p.id)}">Sell</button>${canCut(p) ? `<button class="btn" data-pact="cut" data-pid="${pid}">Cut</button>` : ""}${freeUnits(p).length ? `<button class="btn" data-pact="show" data-pid="${esc(p.id)}">Display</button>` : ""}${canCut(p) ? `</div><div class="ctl acts">` : ""}<button class="btn" data-pact="broken" data-pid="${esc(p.id)}">Mark broken</button><button class="btn" data-pact="del" data-pid="${esc(p.id)}">${layer.arm === p.id ? "Confirm" : "Delete"}</button></div></div>`;
        } else if (p.state === "scrap") {
          h += `<div class="stone"><div class="stn" data-ph="${pid}">${pieceTag(p)}</div><div class="ctl"><label>Mineral<select data-pf="mineral" data-pid="${esc(p.id)}">${mOpts(s, p.mineral, p)}</select></label>`
            + `<label style="flex-basis:140px">Weight (g)<input type="number" inputmode="decimal" min="0" step="1" value="${esc(p.weight)}" data-pf="weight" data-pid="${esc(p.id)}"></label></div>`
            + `<div class="small"><span class="bad">Cullet, worth 0</span> · this stone was the bait copy</div>`
            + `<div class="ctl acts"><button class="btn" data-pact="del" data-pid="${esc(p.id)}">${layer.arm === p.id ? "Confirm" : "Delete"}</button></div></div>`;
        } else if (p.state === "display" && isCut(p)) {
          const d = p.disp || {};
          h += `<div class="stone"><div class="stn">${pieceTag(p)}</div><div class="small">In a jewellery cabinet since day ${d.day || 1} · Allure <b>${pieceAllure(p)}</b></div>${slotWarn(p)}`
            + `<div class="ctl">${slotSel(p, `data-df2="slot" data-pid="${pid}"`)}<label>Since day<input type="number" inputmode="numeric" min="1" step="1" value="${esc(d.day || 1)}" data-df2="day" data-pid="${pid}"></label></div>`
            + `<div class="ctl acts"><button class="btn" data-pact="unshow" data-pid="${pid}">Take down</button><button class="btn" data-pact="sell" data-pid="${pid}">Sell</button><button class="btn" data-pact="cut" data-pid="${pid}">Edit cut</button></div></div>`;
        } else if (p.state === "display") {
          // LED-38, LED-58: a rough piece sits on the wall shelf (a Mineral unit), shown rough; off display puts it back in the sellable pool
          const d = p.disp || {};
          h += `<div class="stone"><div class="stn">${pieceTag(p)}</div><div class="small">On display since day ${d.day || 1} · Allure <b>${pieceAllure(p)}</b></div>${slotWarn(p)}`
            + `<div class="ctl">${slotSel(p, `data-df2="slot" data-pid="${esc(p.id)}"`)}`
            + `<label>Since day<input type="number" inputmode="numeric" min="1" step="1" value="${esc(d.day || 1)}" data-df2="day" data-pid="${esc(p.id)}"></label></div>`
            + `<div class="ctl acts"><button class="btn" data-pact="unshow" data-pid="${esc(p.id)}">Take down</button><button class="btn" data-pact="sell" data-pid="${esc(p.id)}">Sell</button></div></div>`;
        } else {
          const st2 = p.state === "sold" && p.sale ? `Sold ${p.sale.form === "cut" ? `cut${CUT[p.sale.cut] ? " (" + esc(CUT[p.sale.cut].name) + ")" : ""}` : "rough"} for <b>${n0(num(p.sale.price))}</b> ${p.sale.buyer === "Commission" ? "for a commission" : "to " + esc(buyerName(p.sale.buyer))}, day ${p.sale.day}`
            : p.state === "jewel" ? (jewelOf(p.id) ? `Set in ${jewelTag(jewelOf(p.id))} · ${jewelFate(jewelOf(p.id), cr[p.id])}` : `In jewellery · credited <b>${n0(cr[p.id] || 0)}</b>`) : `<span class="bad">Broken or lost</span> · counts 0`;
          const acts = p.state === "sold" ? `<button class="btn" data-pact="sell" data-pid="${esc(p.id)}">Edit sale</button>`
            : p.state === "broken" ? `<button class="btn" data-pact="restore" data-pid="${esc(p.id)}">Restock</button><button class="btn" data-pact="del" data-pid="${esc(p.id)}">${layer.arm === p.id ? "Confirm" : "Delete"}</button>`
            : `<button class="btn" data-pact="jewel" data-pid="${esc(p.id)}">Open piece</button>`;
          h += `<div class="stone${p.state === "broken" ? " dim" : ""}"><div class="stn">${pieceTag(p)}</div><div class="small">${st2}</div><div class="ctl acts">${acts}</div></div>`;
        }
      }
      if (!s.pieces.length && s.empty) h += `<p class="small">No gems: nothing sellable came out of this stone.</p>`;
      h += `<div class="ctl acts"><button class="btn" data-pact="add">Add piece</button>${!s.pieces.length && (s.empty || sellableIn(s)) ? `<button class="btn" data-pact="empty">${s.empty ? "Undo no gems" : "Mark no gems"}</button>` : ""}</div></div>`;
      h += relicWin(s);
      h += `<div class="win"><div class="title">Result</div><div id="be-out">${beTxt(s)}</div></div>`;
      return h;
    };
    layer.bind = (el) => {
      const s = stoneOfLed(id);
      if (!s) return;
      const refresh = (p) => { const v = $(`[data-pv="${CSS.escape(p.id)}"]`, el), hd = $(`[data-ph="${CSS.escape(p.id)}"]`, el); if (v) v.innerHTML = valTxt(p); if (hd) hd.innerHTML = pieceTag(p); $("#be-out", el).innerHTML = beTxt(s); };
      el.addEventListener("input", (e) => {
        const t = e.target, p = t.dataset.pid && pieceOf(s, t.dataset.pid);
        if (!p || t.dataset.df2 || t.tagName === "SELECT" || t.type === "checkbox") return;
        p[t.dataset.pf] = t.value; persist(); refresh(p);
      });
      el.addEventListener("change", (e) => {
        const t = e.target, r = t.dataset.rid && relicsOf(s).find((x) => x.id === t.dataset.rid);
        if (!r) return;
        if (t.dataset.rf === "relic") r.relic = t.value;
        if (t.dataset.rf === "day") r.disp = Object.assign({}, r.disp, { day: Math.max(1, Math.round(num(t.value)) || 1) });
        if (t.dataset.rf === "slot") r.disp = Object.assign({}, r.disp, { slot: t.value });
        persist(); drawOv(true);
      });
      el.addEventListener("click", (e) => {
        const b = e.target.closest("[data-ract]");
        if (!b) return;
        const a = b.dataset.ract, r = b.dataset.rid && relicsOf(s).find((x) => x.id === b.dataset.rid);
        if (a !== "del") layer.arm = null;
        if (a === "sell" && r) { openOv(relicSellLayer(s.id, r.id)); return; }
        if (a === "add") { const top = relicPool(s).filter((x) => RELIC[x.id]).sort((x, y) => y.share - x.share)[0]; s.relics = relicsOf(s).concat({ id: uid(), relic: (top || D.relics.items[0]).id, state: "stock" }); }
        if (a === "show" && r) putOnShow(r);
        if (a === "unshow" && r) { r.state = "stock"; delete r.disp; }
        if (a === "del" && r) {
          if (layer.arm !== r.id) { layer.arm = r.id; drawOv(true); return; }
          s.relics = relicsOf(s).filter((x) => x !== r); layer.arm = null;
        }
        persist(); drawOv(true);
      });
      el.addEventListener("change", (e) => {
        const t = e.target, p = t.dataset.pid && pieceOf(s, t.dataset.pid);
        if (p && t.dataset.df2) { p.disp = Object.assign({}, p.disp, { [t.dataset.df2]: t.dataset.df2 === "day" ? Math.max(1, Math.round(num(t.value)) || 1) : t.value }); persist(); drawOv(true); return; }
        // the clamped value goes back into the field without a redraw: change fires after the keyboard's Next has moved
        // focus on, and a redraw would drop the field it moved to
        if (p && (t.dataset.pf === "weight" || t.dataset.pf === "dmg")) { p[t.dataset.pf] = t.value; clampPiece(s, p, t.dataset.pf); t.value = p[t.dataset.pf]; persist(); refresh(p); return; }
        if (!p || (t.tagName !== "SELECT" && t.type !== "checkbox")) return;
        p[t.dataset.pf] = t.type === "checkbox" ? t.checked : t.value;
        if (t.dataset.pf === "mineral" && (isCullet(t.value) || p.state === "scrap")) p.state = isCullet(t.value) ? "scrap" : "stock";
        if (t.dataset.pf === "mineral") clampPiece(s, p, "weight");
        persist(); drawOv(true);
      });
      el.addEventListener("click", (e) => {
        const b = e.target.closest("[data-pact]");
        if (!b) return;
        const a = b.dataset.pact, p = b.dataset.pid && pieceOf(s, b.dataset.pid);
        if (a === "delstone") {
          if (layer.arm !== "stone") { layer.arm = "stone"; drawOv(true); return; }
          deleteStone(s.id); persist(); closeOv(); return;
        }
        if (a !== "del") layer.arm = null;
        if (a === "edit") { openOv(buyLayer(s, s.id)); return; }
        if (a === "sell" && p) { openOv(sellLayer(s.id, p.id)); return; }
        if (a === "cut" && p) { openOv(cutLayer(s.id, p.id)); return; }
        if (a === "setj" && p) { openOv(jewelLayer(null, dayCount(), p.id)); return; }
        if (a === "jewel" && p) { const j = jewelOf(p.id); if (j) openOv(jewelLayer(j.id)); return; }
        if (a === "add") {
          const last = s.pieces[s.pieces.length - 1], gems = (ORE[s.ore] || { minerals: [] }).minerals.filter((g) => g.layer === "gem");
          const mid = last ? last.mineral : (gems[0] || D.minerals.find(gemLike)).id;
          const p2 = { id: uid(), mineral: mid, weight: last ? last.weight : 10, quality: last ? last.quality : "Common", dmg: 0, state: "stock" };
          clampPiece(s, p2, "weight"); s.pieces.push(p2); delete s.empty;
        }
        if (a === "empty") { if (s.empty) delete s.empty; else s.empty = 1; }
        if (a === "broken" && p) p.state = "broken";
        if (a === "show" && p) { delete p.disp; if (putOnShow(p)) Object.assign(p.disp, isCut(p) ? { form: "cut", cut: p.cut.cut } : { form: "raw" }); }
        if (a === "unshow" && p) { p.state = "stock"; delete p.disp; }
        if (a === "restore" && p) p.state = "stock";
        if (a === "del" && p) {
          if (layer.arm !== p.id) { layer.arm = p.id; drawOv(true); return; }
          s.pieces = s.pieces.filter((x) => x !== p); layer.arm = null;
        }
        persist(); drawOv(true);
      });
    };
    return layer;
  }

  /* sale of one piece (LED-3) */
  function sellLayer(sid, pid, day) {
    const s = stoneOfLed(sid), p = pieceOf(s, pid), e = pieceExp(Object.assign({}, p, { state: "stock" }));
    const f = Object.assign({ day: day || dayCount(), form: "raw", cut: st.fc.cut, price: "" }, p.sale || {});
    if (isCut(p)) { f.form = "cut"; f.cut = p.cut.cut; }
    if (!f.buyer || f.buyer === "Commission") f.buyer = DEF_BUYER[f.form];
    const layer = { title: pieceTag(p) };
    layer.render = () => (isCut(p) ? `<p class="small">Expected: cut ${n0(e.cut)}</p>`
      : `<p class="small">Expected: rough ${n0(e.raw)}${e.com ? ` · commission ~${n0(e.com)}` : ""}${f.form === "cut" && e.cut ? ` · cut ${n0(e.cut)}` : ""}</p>`
      + `<div class="ctl"><label>Sold<select data-sf="form">${opt([["raw", "Rough"], ["cut", "Cut"]], f.form)}</select></label>`
      + (f.form === "cut" ? `<label>Cut<select data-sf="cut">${opt(C.cuts.map((c) => [c.id, c.name]), f.cut)}</select></label>` : "") + `</div>`)
      + `<div class="ctl"><label>Sold to<select data-sf="buyer">${opt(buyersFor(f.form), f.buyer)}</select></label></div>`
      + `<div class="ctl"><label>Day<input type="number" inputmode="numeric" min="1" step="1" value="${esc(f.day)}" data-sf="day"></label><label>Price<input type="number" inputmode="numeric" min="0" step="1" value="${esc(f.price)}" data-sf="price" id="sf-price"></label></div>`
      + `<div class="ctl"><button class="btn" data-sact="save">${p.sale ? "Save" : "Log"}</button>${p.sale ? `<button class="btn" data-sact="undo">Undo</button>` : ""}</div>`;
    layer.bind = (el) => {
      if (!layer.focused) { layer.focused = true; if (!p.sale) $("#sf-price", el).focus(); }
      el.addEventListener("input", (ev) => { const k = ev.target.dataset.sf; if (k && ev.target.tagName !== "SELECT") f[k] = ev.target.value; });
      el.addEventListener("change", (ev) => {
        const k = ev.target.dataset.sf;
        if (!k || ev.target.tagName !== "SELECT") return;
        if (k === "form" && (f.buyer === DEF_BUYER[f.form] || (ev.target.value === "raw" && f.buyer === "Auction"))) f.buyer = DEF_BUYER[ev.target.value];   // the default buyer follows the form until picked by hand
        f[k] = ev.target.value; drawOv(true);
      });
      el.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-sact]");
        if (!b) return;
        if (b.dataset.sact === "undo") { delete p.sale; p.state = "stock"; }
        else { p.sale = { day: Math.max(1, Math.round(num(f.day)) || 1), buyer: f.buyer, form: f.form, price: Math.round(num(f.price)) }; if (f.form === "cut") p.sale.cut = f.cut; p.state = "sold"; delete p.disp; delete p.wear; }
        persist(); closeOv();
      });
    };
    return layer;
  }

  /* cut a piece (D-088): the cut, the weight the finished gem shows and its cut score; its price, gem power, Allure and worn
     effect follow (cutGem). Undo cut turns it back into the rough piece */
  function cutLayer(sid, pid) {
    const s = stoneOfLed(sid), p = pieceOf(s, pid), w0 = num(p.weight);
    const f = Object.assign({ cut: CUT[st.fc.cut] ? st.fc.cut : REF.cut, weight: Math.round(w0 * Math.min(1, num(st.fc.keep) / 100) * 10) / 10, score: num(st.fc.score) || 70 }, p.cut || {});
    const layer = { title: pieceTag(Object.assign({}, p, { cut: null })) };
    const out = () => {
      const g = cutGem(p, f);
      if (!g) return "";
      return `<table class="kv"><tr><td>Cut value</td><td class="n">${n0(g.price * gemSell())}</td></tr><tr><td>Allure on display</td><td class="n">${F.allure(g.price)}</td></tr>`
        + `<tr><td>Gem power</td><td class="n">${trim(g.power, 2)}</td></tr>`
        + wornEffects(p.mineral, g.power).map((e) => `<tr><td>Worn: ${esc(e.name)}</td><td class="n">${fmtEff(e.op, e.value)}</td></tr>`).join("") + `</table>`;
    };
    layer.render = () => `<div class="ctl"><label>Cut<select data-cf="cut">${opt(C.cuts.map((c) => [c.id, c.name]), f.cut)}</select></label></div>`
      + `<div class="ctl"><label>Weight after cutting (g)<input type="number" inputmode="decimal" min="0" max="${w0}" step="0.1" value="${esc(f.weight)}" data-cf="weight"></label>`
      + `<label>Cut score<input type="number" inputmode="decimal" min="0" step="0.1" value="${esc(f.score)}" data-cf="score"></label></div>`
      + `<div id="cf-out">${out()}</div>`
      + `<div class="ctl"><button class="btn" data-cact="save">${p.cut ? "Save" : "Cut"}</button>${p.cut ? `<button class="btn" data-cact="undo">Undo cut</button>` : ""}</div>`;
    layer.bind = (el) => {
      const keep = (ev) => { const k = ev.target.dataset.cf; if (!k) return; f[k] = ev.target.value; $("#cf-out", el).innerHTML = out(); };
      el.addEventListener("input", keep);
      el.addEventListener("change", keep);
      el.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-cact]");
        if (!b) return;
        if (b.dataset.cact === "undo") { delete p.cut; if (p.disp) p.disp.form = "raw"; }
        else {
          p.cut = { cut: f.cut, weight: Math.min(w0, Math.max(0, num(f.weight))), score: Math.max(0, num(f.score)), day: p.cut ? p.cut.day : dayCount() };
          if (p.state === "display") p.disp = Object.assign({}, p.disp, { form: "cut", cut: f.cut });
        }
        persist(); closeOv();
      });
    };
    return layer;
  }

  /* sale of one relic (LED-50, D-082): buyer, day, price; a new sale starts at the counter price */
  function relicSellLayer(sid, rid) {
    const s = stoneOfLed(sid), r = relicsOf(s).find((x) => x.id === rid), v = relicSell(RELIC[r.relic]);
    const f = Object.assign({ day: dayCount(), buyer: RELIC_BUYERS[0][0], price: v != null ? v : "" }, r.sale || {});
    const layer = { title: relicTag(r) };
    layer.render = () => (v != null ? `<p class="small">Sells for ${n0(v)}</p>` : "")
      + `<div class="ctl"><label>Sold to<select data-rs="buyer">${opt(RELIC_BUYERS, f.buyer)}</select></label></div>`
      + `<div class="ctl"><label>Day<input type="number" inputmode="numeric" min="1" step="1" value="${esc(f.day)}" data-rs="day"></label><label>Price<input type="number" inputmode="numeric" min="0" step="1" value="${esc(f.price)}" data-rs="price" id="rs-price"></label></div>`
      + `<div class="ctl"><button class="btn" data-rsact="save">${r.sale ? "Save" : "Log"}</button>${r.sale ? `<button class="btn" data-rsact="undo">Undo</button>` : ""}</div>`;
    layer.bind = (el) => {
      if (!layer.focused) { layer.focused = true; if (!r.sale) $("#rs-price", el).focus(); }
      const keep = (ev) => { const k = ev.target.dataset.rs; if (k) f[k] = ev.target.value; };
      el.addEventListener("input", keep);
      el.addEventListener("change", keep);
      el.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-rsact]");
        if (!b) return;
        if (b.dataset.rsact === "undo") { delete r.sale; r.state = "stock"; }
        else { r.sale = { day: Math.max(1, Math.round(num(f.day)) || 1), buyer: f.buyer, price: Math.round(num(f.price)) }; r.state = "sold"; delete r.disp; }
        persist(); closeOv();
      });
    };
    return layer;
  }

  /* a jewellery piece (LED-57, D-097): made on a day from cut gems in stock (they leave stock, set), a type and a base metal
     (value only, no spend logged: D-090); then sold, put on display or worn in a slot of its type. Take apart returns its
     gems to stock and drops the piece and any sale: for a piece logged by mistake, the game has no such step. gid = the gem a
     new piece starts with */
  function jewelLayer(jid, day, gid) {
    const j0 = jid && st.led.jewels.find((x) => x.id === jid);
    if (jid && !j0) return { title: "Jewellery", render: () => `<p class="dim">This piece is no longer in the ledger.</p>`, bind: () => {} };
    const f = j0 ? { day: j0.day, type: j0.type, metal: j0.metal || "", gems: j0.gems.slice() } : { day: day || dayCount(), type: "Ring", metal: "", gems: gid ? [gid] : [] };
    const layer = { title: j0 ? jewelTag(j0) : "Make jewellery" };
    const pick = () => allPieces().filter((x) => (x.p.state === "stock" && isCut(x.p)) || (j0 && j0.gems.includes(x.p.id)));
    const dirty = () => j0 && (f.type !== j0.type || f.metal !== (j0.metal || "") || num(f.day) !== j0.day || f.gems.join() !== j0.gems.join());
    const valTxt = () => {
      if (!f.gems.length) return `<p class="small dim">Tick the gems it holds.</p>`;
      const d = Object.assign({}, j0 || {}, f), g = jewelGem(d), e = jewelWorn(d);
      return `<table class="kv"><tr><td>Value</td><td class="n">${n0(jewelValue(d))}</td></tr><tr><td>Expected sale</td><td class="n">${n0(jewelSale(d))}</td></tr>`
        + `<tr><td>Allure on display</td><td class="n">${jewelAllure(d)}</td></tr>`
        + (g ? `<tr><td>Worn: gem power</td><td class="n">${trim(g.power, 2)}</td></tr>` : "")
        + e.map((x) => `<tr><td>Worn: ${esc(x.name)}</td><td class="n">${fmtEff(x.op, x.value)}</td></tr>`).join("") + `</table>`;
    };
    const fate = () => {
      if (!j0) return "";
      const s = j0.state;
      let h = `<div class="win"><div class="title">${s === "sold" ? "Sold" : s === "display" ? "On display" : s === "worn" ? "Worn" : "In stock"}</div>`;
      if (s === "sold" && j0.sale) h += `<p class="small">Sold for <b>${n0(num(j0.sale.price))}</b> ${j0.sale.buyer === "Commission" ? "for a commission" : "to " + esc(buyerName(j0.sale.buyer))}, day ${j0.sale.day}</p>`
        + `<div class="ctl acts"><button class="btn" data-jact="sell">Edit sale</button></div>`;
      else if (s === "display") h += `<p class="small">In a jewellery cabinet · Allure <b>${jewelAllure(j0)}</b></p>${slotWarn(j0)}`
        + `<div class="ctl">${slotSel(j0, `data-jw="dslot"`)}<label>Since day<input type="number" inputmode="numeric" min="1" step="1" value="${esc((j0.disp || {}).day || 1)}" data-jw="disp"></label></div>`
        + `<div class="ctl acts"><button class="btn" data-jact="unshow">Take down</button><button class="btn" data-jact="sell">Sell</button></div>`;
      else if (s === "worn") h += `<div class="ctl"><label>Slot<select data-jw="slot">${opt(freeSlots(j0).map((x) => [x.id, x.name]), (j0.wear || {}).slot)}</select></label>`
        + `<label>Since day<input type="number" inputmode="numeric" min="1" step="1" value="${esc((j0.wear || {}).day || 1)}" data-jw="wear"></label></div>`
        + `<div class="ctl acts"><button class="btn" data-jact="unwear">Take off</button></div>`;
      else h += `<div class="ctl acts"><button class="btn" data-jact="sell">Sell</button>${freeUnits(j0).length ? `<button class="btn" data-jact="show">Display</button>` : ""}`
        + `${freeSlots(j0).length ? `<button class="btn" data-jact="wear">Wear</button>` : ""}</div>`
        + (freeSlots(j0).length || !j0.type ? "" : `<p class="small dim">Every ${esc(jewelName({ type: j0.type }).toLowerCase())} slot is taken.</p>`);
      return h + `</div>`;
    };
    layer.render = () => `<div class="win"><div class="title">The piece</div><div class="ctl"><label>Type<select data-jf="type">${opt((f.type ? [] : [["", "Not set"]]).concat(JTYPES.filter((t) => typeOpen(t[0]) || t[0] === (j0 && j0.type))), f.type)}</select></label>`
      + `<label>Base metal<select data-jf="metal">${opt([["", "None"]].concat(METALS.map((m) => [m.id, m.name])), f.metal)}</select></label></div>`
      + `<div class="ctl"><label>Made on day<input type="number" inputmode="numeric" min="1" step="1" value="${esc(f.day)}" data-jf="day"></label></div>`
      + `<h3>Gems</h3>${pick().map(({ s, p }) => `<label class="lg"><input type="checkbox" data-jg="${esc(p.id)}"${f.gems.includes(p.id) ? " checked" : ""}> ${pieceTag(p)} <span class="dim small">${esc(stoneName(s))}, day ${s.day}</span></label>`).join("") || `<p class="dim">No cut gem in stock.</p>`}`
      + `<div id="jf-val">${valTxt()}</div>`
      + `<div class="ctl acts">${!j0 ? `<button class="btn" data-jact="save"${f.gems.length ? "" : " disabled"}>Make</button>` : dirty() ? `<button class="btn" data-jact="save"${f.gems.length ? "" : " disabled"}>Save</button>` : ""}`
      + `${j0 ? `<button class="btn" data-jact="apart">${layer.arm ? "Confirm" : "Take apart"}</button>` : ""}</div></div>` + fate();
    layer.bind = (el) => {
      el.addEventListener("input", (e) => { if (e.target.dataset.jf === "day") { f.day = e.target.value; } });
      el.addEventListener("change", (e) => {
        const t = e.target, day1 = () => Math.max(1, Math.round(num(t.value)) || 1);
        if (t.dataset.jg) f.gems = t.checked ? f.gems.concat(t.dataset.jg) : f.gems.filter((x) => x !== t.dataset.jg);
        else if (t.dataset.jf) f[t.dataset.jf] = t.dataset.jf === "day" ? day1() : t.value;
        else if (t.dataset.jw === "disp") { j0.disp = Object.assign({}, j0.disp, { day: day1() }); persist(); }
        else if (t.dataset.jw === "dslot") { j0.disp = Object.assign({}, j0.disp, { slot: t.value }); persist(); }
        else if (t.dataset.jw === "wear") { j0.wear = Object.assign({}, j0.wear, { day: day1() }); persist(); }
        else if (t.dataset.jw === "slot") { j0.wear = Object.assign({}, j0.wear, { slot: t.value }); persist(); }
        else return;
        drawOv(true);
      });
      el.addEventListener("click", (e) => {
        const b = e.target.closest("[data-jact]");
        if (!b) return;
        const a = b.dataset.jact, setState = (ids, v) => { for (const x of allPieces()) if (ids.includes(x.p.id)) x.p.state = v; };
        if (a !== "apart") layer.arm = false;
        if (a === "sell") { openOv(jewelSellLayer(j0.id)); return; }
        if (a === "apart") {
          if (!layer.arm) { layer.arm = true; drawOv(true); return; }
          setState(j0.gems, "stock"); st.led.jewels = st.led.jewels.filter((x) => x !== j0); persist(); closeOv(); return;
        }
        if (a === "save") {
          const rec = { day: Math.max(1, Math.round(num(f.day)) || 1), type: f.type, metal: f.metal, gems: f.gems.slice() };
          if (j0) {
            setState(j0.gems, "stock");
            // a new type leaves its old slot: off and back in stock
            if (j0.state === "worn" && rec.type !== j0.type) { j0.state = "stock"; delete j0.wear; }
            Object.assign(j0, rec); setState(rec.gems, "jewel"); layer.title = jewelTag(j0);
            persist(); drawOv(true); return;
          }
          const j = Object.assign({ id: uid() }, rec, { state: "stock" });
          st.led.jewels.push(j); setState(rec.gems, "jewel"); persist();
          stack[stack.length - 1] = jewelLayer(j.id); drawOv(); return;
        }
        if (a === "show") putOnShow(j0);
        if (a === "unshow") { j0.state = "stock"; delete j0.disp; }
        if (a === "wear" && freeSlots(j0).length) { j0.state = "worn"; j0.wear = { slot: freeSlots(j0)[0].id, day: dayCount() }; }
        if (a === "unwear") { j0.state = "stock"; delete j0.wear; }
        persist(); drawOv(true);
      });
    };
    return layer;
  }
  /* a jewellery sale (LED-5, LED-57): buyer, day, price; credited back to its gems' stones per DQ-11; Undo puts it back in stock */
  function jewelSellLayer(jid, day) {
    const j = st.led.jewels.find((x) => x.id === jid);
    const f = Object.assign({ day: day || dayCount(), buyer: DEF_BUYER.cut, price: "" }, j.sale || {});
    if (f.buyer === "Commission") f.buyer = DEF_BUYER.cut;
    const layer = { title: jewelTag(j) };
    const shareTxt = () => { const sh = jewelShares(j, num(f.price)); return `<table class="kv"><tr><th>Gem</th><th class="n">Credit to its stone</th></tr>${j.gems.map((id, i) => { const x = gemOf(id); return `<tr><td>${x ? pieceTag(x.p) : "?"}</td><td class="n">${signed(sh[i])}</td></tr>`; }).join("")}</table>`; };
    layer.render = () => `<p class="small">Expected ${n0(jewelSale(j))}</p>`
      + `<div class="ctl"><label>Sold to<select data-js="buyer">${opt(buyersFor("cut"), f.buyer)}</select></label></div>`
      + `<div class="ctl"><label>Day<input type="number" inputmode="numeric" min="1" step="1" value="${esc(f.day)}" data-js="day"></label><label>Price<input type="number" inputmode="numeric" min="0" step="1" value="${esc(f.price)}" data-js="price" id="js-price"></label></div>`
      + `<div id="js-sh">${shareTxt()}</div>`
      + `<div class="ctl"><button class="btn" data-jsact="save">${j.sale ? "Save" : "Log"}</button>${j.sale ? `<button class="btn" data-jsact="undo">Undo</button>` : ""}</div>`;
    layer.bind = (el) => {
      if (!layer.focused) { layer.focused = true; if (!j.sale) $("#js-price", el).focus(); }
      const keep = (ev) => { const k = ev.target.dataset.js; if (!k) return; f[k] = ev.target.value; if (k === "price") $("#js-sh", el).innerHTML = shareTxt(); };
      el.addEventListener("input", keep);
      el.addEventListener("change", keep);
      el.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-jsact]");
        if (!b) return;
        if (b.dataset.jsact === "undo") { delete j.sale; j.state = "stock"; }
        else { j.sale = { day: Math.max(1, Math.round(num(f.day)) || 1), buyer: f.buyer, price: Math.round(num(f.price)) }; j.state = "sold"; delete j.disp; delete j.wear; }
        persist(); closeOv();
      });
    };
    return layer;
  }

  /* income (LED-11: auction, event reward; amount 0 = a note on the day) or a loss (LED-20: repair, tool, item) */
  function moneyLayer(kind, iid, day, source) {
    const M = MONEY[kind], x0 = iid && st.led[kind].find((x) => x.id === iid);
    const f = x0 ? Object.assign({}, x0) : { day: day || dayCount(), source: source || M.list[0][0], note: "", amount: "", qty: 1 };
    // LED-31: a tool / skill book / consumable is bought from an item seller; the form picks the item and fills the price
    const isItem = () => kind === "costs" && !!ITEM_SRC[f.source];
    const isUp = () => kind === "costs" && f.source === "upgrade";
    const isHouse = () => kind === "costs" && f.source === "house";
    const isRepair = () => kind === "costs" && f.source === "repair";
    const noun = () => (isUp() || isHouse() ? "upgrade" : isItem() ? "purchase" : isRepair() ? "repair" : M.noun);
    const layer = { get title() { return x0 ? (isUp() ? "Tool upgrade" : isHouse() ? "Shop upgrade" : isItem() ? "Purchase" : isRepair() ? "Repair" : M.title) : "Log " + (kind === "costs" ? (/^[aeiou]/.test(noun()) ? "an " : "a ") + noun() : "income"); } };
    // LED-37: only the next tier of each stat is on offer; a saved upgrade keeps its tool, stat and level (the order stays logical)
    const fixed = () => !!(x0 && ((x0.source === "upgrade" && TOOLUP[x0.tool]) || (x0.source === "house" && HOUSE[x0.house])));
    const upFill = () => { const T = upTier(f); f.amount = T ? T.cost : ""; f.note = upName(f); };
    const upTools = () => D.toolUpgrades.filter((t) => t.stats.some((S) => upLevel(t.id, S.key, x0) < S.tiers.length - 1));
    const fDay = () => Math.max(1, Math.round(num(f.day)) || 1);
    const upOrder = () => tierOrder(isHouse() ? houses(f.house, x0) : ups(f.tool, f.stat, x0), f.level, fDay());
    const upCtl = () => {
      if (!fixed()) {
        const T = upTools();
        if (!T.length) return `<p class="small dim">Every tool is fully upgraded.</p>`;
        if (!T.some((t) => t.id === f.tool)) { f.tool = T[0].id; f.stat = ""; }
        const open = TOOLUP[f.tool].stats.filter((S) => upLevel(f.tool, S.key) < S.tiers.length - 1);
        if (!open.some((S) => S.key === f.stat)) { f.stat = open[0].key; f.level = 0; }
        const lv = upLevel(f.tool, f.stat) + 1;
        if (f.level !== lv) { f.level = lv; upFill(); }
        const own = ownTools(), grp = (list, name) => (list.length ? `<optgroup label="${name}">${opt(list.map((t) => [t.id, t.name]), f.tool)}</optgroup>` : "");
        return `<div class="ctl"><label>Tool<select data-if="tool">${grp(T.filter((t) => own.has(t.id)), "Owned")}${grp(T.filter((t) => !own.has(t.id)), own.size ? "Other tools" : "Tools")}</select></label></div>`
          + `<div class="ctl"><label>Upgrade<select data-if="stat">${opt(open.map((S) => { const c = upLevel(f.tool, S.key); return [S.key, `${S.name} ${S.tiers[c].value} → ${S.tiers[c + 1].value} · ${n0(S.tiers[c + 1].cost)}`]; }), f.stat)}</select></label></div>`
          + upInfo();
      }
      return `<p>${esc(upName(f))}</p>` + upInfo();
    };
    const upInfo = () => { const S = upStat(f.tool, f.stat), T = upTier(f); return S && T ? `<p class="small dim">Level ${f.level} of ${S.tiers.length - 1} · ${n0(T.cost)}${matTxt(T) ? ` + ${esc(matTxt(T))}` : ""}</p>` : ""; };
    const later = () => fixed() && (x0.source === "house" ? houses(x0.house, x0) : ups(x0.tool, x0.stat, x0)).some((x) => x.level > x0.level);
    // LED-39: the next level of each open shop upgrade, grouped by facility
    const houseCtl = () => {
      const info = () => { const T = houseTier(f); return T && (T.text || T.materials.length) ? `<p class="small dim">${esc(T.text)}${matTxt(T) ? `${T.text ? " · " : ""}+ ${esc(matTxt(T))}` : ""}</p>` : ""; };
      if (fixed()) return `<p>${esc(houseName(f))}</p>` + info();
      const d = fDay(), open = Object.keys(HOUSE).map((k) => ({ k, H: HOUSE[k], t: HOUSE[k].f.tiers.find((t) => t.level > houseLevel(k)) }))
        .filter(({ t }) => t && t.cost && licAt(d) >= t.licence && t.needs.every((n) => houseOwned(n, d)));
      if (!open.length) return `<p class="small dim">No shop upgrade is open at the licence held that day.</p>`;
      open.sort((x, y) => !!x.H.u.hidden - !!y.H.u.hidden);   // the steles the story reveals come last
      let o = open.find((x) => x.k === f.house);
      if (!o) { o = open[0]; f.house = o.k; f.level = 0; }
      if (f.level !== o.t.level) { f.level = o.t.level; f.amount = o.t.cost; f.note = houseName(f); }
      const units = [...new Set(open.map((x) => x.H.u.id))];
      return `<div class="ctl"><label>Upgrade<select data-if="house">${units.map((u) => { const L = open.filter((x) => x.H.u.id === u); return `<optgroup label="${esc(L[0].H.u.name)}">${opt(L.map(({ k, H, t }) => [k, `${H.f.name}${H.f.once ? "" : " " + t.level} · ${n0(t.cost)}`]), f.house)}</optgroup>`; }).join("")}</select></label></div>` + info();
    };
    // a repair names the tool; tools owned (starting or bought in the ledger) come first
    const repairCtl = () => {
      const own = ownTools();
      if (!TOOLS.some((t) => t[0] === f.tool)) f.tool = (TOOLS.find((t) => own.has(t[0])) || TOOLS[0])[0];
      const grp = (list, name) => (list.length ? `<optgroup label="${name}">${opt(list, f.tool)}</optgroup>` : "");
      return `<div class="ctl"><label>Tool<select data-if="tool">${grp(TOOLS.filter((t) => own.has(t[0])), "Owned")}${grp(TOOLS.filter((t) => !own.has(t[0])), own.size ? "Other tools" : "Tools")}</select></label></div>`;
    };
    const once = () => { const x = ITEM[f.seller + "|" + f.item]; return !!(x && onceItem(x.g)); };
    const qty = () => (once() ? 1 : Math.max(1, Math.round(num(f.qty)) || 1));
    const unit = () => { const x = ITEM[f.seller + "|" + f.item]; return x ? F.itemPrice(D.calc, x.g, gameDiff()) : 0; };
    const fill = () => { const x = ITEM[f.seller + "|" + f.item]; if (x) { f.note = x.g.name; f.amount = unit() * qty(); } };
    // goods of the chosen kind open at the licence held on the entry's day; a saved item stays listed
    const goods = () => {
      const L = licAt(Math.max(1, Math.round(num(f.day)) || 1));
      return D.itemSellers.map((s) => ({ s, gs: s.goods.filter((g) => ITEM_SRC[f.source].includes(g.kind) && ((g.licence <= L && !(onceItem(g) && boughtItem(g.id, x0))) || (s.id === f.seller && g.id === f.item))) })).filter((x) => x.gs.length);
    };
    const itemCtl = () => {
      const all = goods();
      if (!all.length) return `<p class="small dim">No item seller stocks one at the licence held that day.</p>`;
      if (!all.some(({ s, gs }) => s.id === f.seller && gs.some((g) => g.id === f.item))) { f.seller = all[0].s.id; f.item = all[0].gs[0].id; fill(); }
      const pick = f.seller + "|" + f.item;
      return `<div class="ctl"><label>Item<select data-if="pick">${all.map(({ s, gs }) => `<optgroup label="${esc(s.name)}">${opt(gs.map((g) => [s.id + "|" + g.id, g.name]), pick)}</optgroup>`).join("")}</select></label></div>`
        + `<p class="small dim">${esc(KIND[ITEM[pick].g.kind])}${ITEM[pick].g.points ? ` · ${ITEM[pick].g.points} skill point${ITEM[pick].g.points > 1 ? "s" : ""}` : ""} · ${n0(unit())} each</p>`;
    };
    const gifts = () => (kind === "income" && f.source === "event" ? `<div class="ctl"><label>Which event<select data-if="gift">${opt([["", "Other event"]].concat(D.gifts.money.map((g) => [g.id, `${g.who}: ${n0(g.amount)}`])), f.gift || "")}</select></label></div>`
      + (GIFT[f.gift] ? `<p class="small dim">${esc(GIFT[f.gift].when)}${GIFT[f.gift].note ? `; ${esc(GIFT[f.gift].note)}` : ""}</p>` : "") : "");
    const dayCtl = `<label>Day<input type="number" inputmode="numeric" min="1" step="1" value="${esc(f.day)}" data-if="day"></label>`;
    layer.render = () => (fixed() ? "" : `<div class="ctl"><label>${kind === "costs" ? "Kind" : "Source"}<select data-if="source">${opt(M.list, f.source)}</select></label></div>`) + gifts()
      + (isUp() || isHouse() ? (isUp() ? upCtl() : houseCtl())
        + `<div class="ctl">${dayCtl}<label>Amount paid<input type="number" inputmode="numeric" min="0" step="1" value="${esc(f.amount)}" data-if="amount"></label></div>`
        + (upOrder() ? `<p class="small warn">${esc(upOrder())}</p>` : "")
      : isRepair() ? repairCtl()
        + `<div class="ctl">${dayCtl}<label>Amount paid<input type="number" inputmode="numeric" min="0" step="1" value="${esc(f.amount)}" data-if="amount"></label></div>`
      : isItem() ? itemCtl()
        + `<div class="ctl">${once() ? "" : `<label>How many<input type="number" inputmode="numeric" min="1" step="1" value="${esc(f.qty || 1)}" data-if="qty"></label>`}${dayCtl}</div>`
        + `<div class="ctl"><label>Amount paid<input type="number" inputmode="numeric" min="0" step="1" value="${esc(f.amount)}" data-if="amount" id="mf-amount"></label></div>`
      : `<div class="ctl"><label>What it was<input type="text" maxlength="80" value="${esc(f.note)}" data-if="note" placeholder="Optional"></label></div>`
        + `<div class="ctl">${dayCtl}<label>Amount, if any<input type="number" inputmode="numeric" min="0" step="1" value="${esc(f.amount)}" data-if="amount"></label></div>`)
      + `<div class="ctl"><button class="btn" data-iact2="save"${(isUp() && (upOrder() || !upTier(f))) || (isHouse() && (upOrder() || !houseTier(f))) ? " disabled" : ""}>${x0 ? "Save" : "Log"}</button>`
      + `${x0 ? `<button class="btn" data-iact2="del"${later() ? " disabled" : ""}>${layer.arm ? "Confirm" : "Delete"}</button>` : ""}</div>`
      + (later() ? `<p class="small dim">Delete the later levels first.</p>` : "");
    layer.bind = (el) => {
      el.addEventListener("input", (e) => {
        const k = e.target.dataset.if;
        if (!k || k === "pick") return;
        f[k] = e.target.value;
        if (k === "qty" && isItem()) { fill(); const a = $("#mf-amount", el); if (a) a.value = f.amount; }
      });
      el.addEventListener("change", (e) => {
        const k = e.target.dataset.if;
        if (!k) return;
        if (k === "pick") { [f.seller, f.item] = e.target.value.split("|"); fill(); drawOv(true); return; }
        if (k === "tool" || k === "stat") { f[k] = e.target.value; if (k === "tool") f.stat = ""; f.level = 0; drawOv(true); return; }
        if (k === "house") { f.house = e.target.value; f.level = 0; drawOv(true); return; }
        f[k] = e.target.value;
        if (k === "gift" && GIFT[f.gift]) { f.amount = GIFT[f.gift].amount; f.note = GIFT[f.gift].who; }
        if (k === "source") { if (ITEM[f.seller + "|" + f.item]) f.note = ""; f.seller = f.item = ""; if (!isItem()) f.amount = ""; }
        if (k === "source" && (isUp() || isRepair())) { f.tool = f.stat = ""; f.level = 0; }
        if (k === "source" && isHouse()) { f.house = ""; f.level = 0; }
        if (k === "gift" || k === "source" || (k === "day" && (isItem() || isUp() || isHouse()))) drawOv(true);
      });
      el.addEventListener("click", (e) => {
        const b = e.target.closest("[data-iact2]");
        if (!b) return;
        if (b.dataset.iact2 === "del") {
          if (later()) return;
          if (!layer.arm) { layer.arm = true; drawOv(true); return; }
          st.led[kind] = st.led[kind].filter((x) => x !== x0);
        } else {
          const rec = { day: Math.max(1, Math.round(num(f.day)) || 1), source: f.source, note: String(f.note || "").slice(0, 80), amount: Math.round(num(f.amount)) };
          if (kind === "income") rec.gift = f.source === "event" && GIFT[f.gift] ? f.gift : "";
          if (kind === "costs") Object.assign(rec, isItem() && ITEM[f.seller + "|" + f.item] ? { seller: f.seller, item: f.item, qty: qty() } : { seller: "", item: "", qty: 0 });
          if (kind === "costs") Object.assign(rec, isUp() && upTier(f) ? { tool: f.tool, stat: f.stat, level: f.level, note: upName(f) } : { tool: "", stat: "", level: 0 });
          if (kind === "costs") Object.assign(rec, isHouse() && houseTier(f) ? { house: f.house, level: f.level, note: houseName(f) } : { house: "" });
          if (isRepair()) Object.assign(rec, { tool: f.tool, note: "Repair: " + toolName(f.tool) });
          if (x0) Object.assign(x0, rec); else st.led[kind].push(Object.assign({ id: uid() }, rec));
        }
        persist(); closeOv();
      });
    };
    return layer;
  }
  // a reserve fund transfer (LED-24): a deposit is capped by the money held that day, a withdrawal by the fund
  function resLayer(id, day, kind) {
    const list = st.led.reserve, x0 = id && list.find((x) => x.id === id);
    const f = x0 ? Object.assign({}, x0) : { day: day || dayCount(), kind: kind || "dep", amount: "" };
    const layer = { title: x0 ? RES[f.kind] : "Log a " + RES[f.kind].toLowerCase() };
    const room = () => {
      const d = Math.max(1, Math.round(num(f.day)) || 1), others = list.filter((x) => x !== x0 && x.day <= d).reduce((a, x) => a + resMove(x), 0);
      const N = F.dayNet(dayMoves().filter((m) => m.day <= d), 0);
      return Math.max(0, f.kind === "dep" ? F.startMoney(D.calc, gameDiff()) + N.total - others : D.reserve.start + others);
    };
    layer.render = () => `<div class="ctl"><label>Day<input type="number" inputmode="numeric" min="1" step="1" value="${esc(f.day)}" data-rf="day"></label><label>Amount<input type="number" inputmode="numeric" min="0" step="1" value="${esc(f.amount)}" data-rf="amount"></label></div>`
      + `<p class="small dim">${f.kind === "dep" ? "Money held" : "In the fund"} that day: ${n0(room())}</p>`
      + `<div class="ctl"><button class="btn" data-ract="save">${x0 ? "Save" : "Log"}</button>${x0 ? `<button class="btn" data-ract="del">${layer.arm ? "Confirm" : "Delete"}</button>` : ""}</div>`;
    layer.bind = (el) => {
      el.addEventListener("input", (e) => { const k = e.target.dataset.rf; if (k) f[k] = e.target.value; });
      el.addEventListener("change", (e) => { if (e.target.dataset.rf === "day") drawOv(true); });
      el.addEventListener("click", (e) => {
        const b = e.target.closest("[data-ract]");
        if (!b) return;
        if (b.dataset.ract === "del") {
          if (!layer.arm) { layer.arm = true; drawOv(true); return; }
          list.splice(list.indexOf(x0), 1);
        } else {
          const rec = { day: Math.max(1, Math.round(num(f.day)) || 1), kind: f.kind, amount: Math.min(Math.round(num(f.amount)), room()) };
          if (x0) Object.assign(x0, rec); else list.push(Object.assign({ id: uid() }, rec));
        }
        persist(); closeOv();
      });
    };
    return layer;
  }
  function logLayer(key, day) {
    const G = LOGS[key];
    const shown = ([k]) => (!/^gift:/.test(k) || !st.led.stones.some((s) => s.gift === k.slice(5))) && !(/^costs:/.test(k) && ITEM_SRC[k.slice(6)] && !itemsLeft(k.slice(6)));
    return { title: `${G.title} · day ${day}`, render: () => { const L = G.items.filter(shown); return [...new Set(L.map((x) => x[2]))].map((g) => `<div class="win"><div class="title">${esc(g)}</div><ul class="rows menu">${L.filter((x) => x[2] === g).map(([k, n]) => `<li class="row" data-logpick="${esc(k)}"><div class="nm">${esc(n)}</div><span class="go">›</span></li>`).join("")}</ul></div>`).join(""); },
      bind: (el) => el.addEventListener("click", (e) => {
        const b = e.target.closest("[data-logpick]");
        if (!b) return;
        const [k, src] = b.dataset.logpick.split(":");
        if (k === "gift") { const s = logGiftStone(src, day); persist(); render(); stack[stack.length - 1] = stoneLayer(s.id); drawOv(); return; }
        stack[stack.length - 1] = k === "sale" ? pickSaleLayer(day) : k === "buy" ? buyLayer({ day }) : k === "lic" ? licLayer(null, day) : k === "res" ? resLayer(null, day, src) : moneyLayer(k, null, day, src);
        drawOv();
      }) };
  }

  /* back up (LED-8): the ledger as a JSON file; import merges new entries by id or replaces the ledger */
  function exportLedger() {
    const blob = new Blob([JSON.stringify(Object.assign({ app: "lapidary-codex-ledger" }, st.led), null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `lapidary-ledger-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function cleanLedger(x) {
    if (!x || !Array.isArray(x.stones)) return null;
    const stones = x.stones.filter((s) => s && s.id && Array.isArray(s.pieces)).map((s) => Object.assign({}, s, { pieces: s.pieces.filter((p) => p && p.id), relics: Array.isArray(s.relics) ? s.relics.filter((r) => r && r.id) : [] }));
    return { v: 1, stones, jewels: Array.isArray(x.jewels) ? x.jewels.filter((j) => j && j.id && Array.isArray(j.gems)) : [],
      income: Array.isArray(x.income) ? x.income.filter((i) => i && i.id) : [], costs: Array.isArray(x.costs) ? x.costs.filter((i) => i && i.id) : [],
      dues: Array.isArray(x.dues) ? x.dues.filter((i) => i && i.id) : [], licences: Array.isArray(x.licences) ? x.licences.filter((i) => i && i.id) : [],
      reserve: Array.isArray(x.reserve) ? x.reserve.filter((i) => i && i.id) : [], days: +x.days || 1, diff: x.diff, giftSeeded: x.giftSeeded, giftStones: x.giftStones };
  }
  function importLayer(data, err) {
    return { title: "Import a ledger", render: () => (err ? `<p class="bad">${esc(err)}</p>`
      : `<p>The file holds ${data.stones.length} stone${data.stones.length === 1 ? "" : "s"} and ${data.jewels.length} jewellery piece${data.jewels.length === 1 ? "" : "s"} and ${data.income.length + data.costs.length} other money entr${data.income.length + data.costs.length === 1 ? "y" : "ies"}.</p>`
        + `<div class="ctl"><button class="btn" data-iact="merge">Merge</button><button class="btn" data-iact="replace">Replace</button></div>`),
    bind: (el) => el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-iact]");
      if (!b) return;
      if (b.dataset.iact === "replace") st.led = data;
      else {
        const has = new Set(st.led.stones.map((s) => s.id)), hasJ = new Set(st.led.jewels.map((j) => j.id));
        st.led.stones.push(...data.stones.filter((s) => !has.has(s.id)));
        st.led.jewels.push(...data.jewels.filter((j) => !hasJ.has(j.id)));
        for (const k of ["income", "costs", "dues", "licences", "reserve"]) { const has2 = new Set(st.led[k].map((i) => i.id)); st.led[k].push(...data[k].filter((i) => !has2.has(i.id))); }
        st.led.days = Math.max(+st.led.days || 1, data.days);
      }
      persist(); closeAll();
    }) };
  }
  const fileIn = document.createElement("input");
  fileIn.type = "file"; fileIn.accept = ".json,application/json"; fileIn.hidden = true;
  document.body.appendChild(fileIn);
  fileIn.addEventListener("change", () => {
    const file = fileIn.files[0];
    fileIn.value = "";
    if (!file) return;
    file.text().then((t) => {
      let data = null;
      try { data = cleanLedger(JSON.parse(t)); } catch (e) { /* not JSON */ }
      openOv(data ? importLayer(data) : importLayer(null, "That file is not a Lapidary Codex ledger."));
    });
  });
  main.addEventListener("click", (e) => {
    const b = e.target.closest("[data-led],[data-ledstone],[data-ledjewel],[data-ledmoney],[data-ledsale],[data-ledlic],[data-ledres]");
    if (!b) return;
    const k = b.dataset.led, day = +b.dataset.day || dayCount();
    if (k !== "clear") ledArm = false;
    if (b.dataset.ledstone) openOv(stoneLayer(b.dataset.ledstone));
    else if (b.dataset.ledjewel) openOv(jewelLayer(b.dataset.ledjewel));
    else if (b.dataset.ledmoney) { const [kind, id] = b.dataset.ledmoney.split("|"); openOv(moneyLayer(kind, id)); }
    else if (b.dataset.ledsale) { const [sid, pid] = b.dataset.ledsale.split("|"); openOv(sellLayer(sid, pid)); }
    else if (b.dataset.ledlic) openOv(licLayer(b.dataset.ledlic));
    else if (b.dataset.ledres) openOv(resLayer(b.dataset.ledres));
    else if (LOGS[k]) openOv(logLayer(k, day));
    else if (k === "lic") openOv(licLayer(null, day));
    else if (k === "nextday") { st.led.days = dayCount() + 1; delete st.fold["d:" + (st.led.days - 1)]; st.fold["d:" + st.led.days] = 1; persist(); render(); }
    else if (k === "clear") { if (!ledArm) { ledArm = true; render(); return; } ledArm = false; st.led = { v: 1, stones: [], jewels: [], income: [], costs: [], dues: [], licences: [], reserve: [], days: 1 }; seedStart(); persist(); render(); }
    else if (k === "alldays") { ledAllDays = !ledAllDays; render(); }
    else if (k === "inv") openOv(invLayer());
    else if (k === "trends") openOv(trendsLayer());
    else if (k === "makejewel") openOv(jewelLayer(null, dayCount()));
    else if (k === "export") exportLedger();
    else if (k === "import") fileIn.click();
  });
  main.addEventListener("change", (e) => {
    if (e.target.dataset.leddiff != null) { st.led.diff = e.target.value; persist(); render(); }
    if (e.target.dataset.ledfollow != null) { st.followLed = e.target.checked; persist(); render(); }
  });


  /* ---------------------------------------------------------------- events */
  main.addEventListener("input", (e) => {
    const t = e.target;
  });

  main.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.set) { st[t.dataset.set] = t.value; persist(); render(); return; }
    if (t.dataset.slot != null) { st.slots[+t.dataset.slot].gem = t.value; persist(); render(); return; }
    if (t.dataset.power != null) { st.slots[+t.dataset.power].power = Math.max(0, +t.value || 0); persist(); render(); }
  });
  main.addEventListener("click", (e) => {
    const b = e.target.closest("[data-sellmode],[data-jwmode],[data-act2]");
    if (!b) return;
    if (b.dataset.sellmode) st.sellMode = b.dataset.sellmode;
    if (b.dataset.jwmode) st.jwMode = b.dataset.jwmode;
    if (b.dataset.act2 === "clear") st.slots = blankSlots();
    persist(); render();
  });
  document.addEventListener("toggle", (e) => {
    const d = e.target;
    if (!d.dataset || !d.dataset.fold) return;
    const k = d.dataset.fold, on = d.open !== (k[0] === "!");
    if (!!st.fold[k] === on) return;
    if (on) st.fold[k] = 1; else delete st.fold[k];
    persist();
  }, true);
  main.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tal],[data-talact]");
    if (!b) return;
    if (b.dataset.tal) {
      const t = TBY[b.dataset.tal];
      st.talSel = t.id; talUndo = null;
      if (lit.has(t.id)) { const n = F.unlight(TREE, lit, t.id); if (lit.size - n.size > 1) talUndo = lit; setLit(n); }
      else if (F.canLight(t, lit)) setLit(new Set(lit).add(t.id));
    } else if (b.dataset.talact === "clear") { talUndo = lit; st.talSel = null; setLit(new Set()); }
    else if (b.dataset.talact === "undo" && talUndo) { setLit(talUndo); talUndo = null; }
    persist(); render();
  });
  main.addEventListener("click", (e) => {
    const a = e.target.closest("[data-foldall]");
    if (!a) return;
    e.preventDefault();
    const on = a.dataset.foldall === "1";
    // Buying: the supply lines (and auction halls) under each seller follow too
    main.querySelectorAll("details.sel, #buy-list details.ln").forEach((d) => { d.open = on; });
  });
  main.addEventListener("click", (e) => {
    if (!e.target.closest("[data-buyclear]")) return;
    e.preventDefault(); st.buyQ = ""; persist(); render();
  });
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-buy]");
    if (!a) return;
    e.preventDefault();
    st.buyQ = mname(a.dataset.buy); persist();
    const go = () => { location.hash = "#/buy"; };
    if (stack.length) { closeAll(); setTimeout(go, 50); } else go();
  });
  addEventListener("hashchange", () => { if (!stack.length) route(); });
  // the ledger's pinned Money now bar sits right under the sticky header, whatever its height
  const topEl = $("#top"), setTop = () => document.documentElement.style.setProperty("--toph", topEl.offsetHeight + "px");
  if (window.ResizeObserver) new ResizeObserver(setTop).observe(topEl); else addEventListener("resize", setTop);
  setTop();

  /* licence tiers (BUY-3) and difficulty (BUY-14) */
  $("#lic").addEventListener("click", () => openOv({
    title: "Licence and difficulty",
    render: () => (st.followLed ? `<p class="small dim">Following the ledger's licence; choosing one here stops that.</p>` : "") + `<div class="ctl"><label>My licence<select data-top>${D.licences.map((l) => `<option value="${l.level}"${l.level === st.top ? " selected" : ""}>${esc(l.name)}</option>`).join("")}</select></label></div>`
      + `<div class="ctl"><label>Prices and quality at<select data-basis>${[["top", "My licence"], ["own", "Each stone's own licence"]].map(([k, n]) => `<option value="${k}"${st.basis === k ? " selected" : ""}>${n}</option>`).join("")}</select></label></div>`
      + `<div class="ctl"><label>Difficulty<select data-diff>${DIFF.order.map((k) => `<option value="${k}"${st.diff === k ? " selected" : ""}>${k}</option>`).join("")}</select></label></div>`,
    bind: (el) => {
      el.addEventListener("change", (e) => {
        if (e.target.dataset.top != null) { st.top = +e.target.value; st.followLed = false; }
        if (e.target.dataset.basis != null) st.basis = e.target.value;
        if (e.target.dataset.diff != null) st.diff = e.target.value;
        persist(); render(); drawOv(true);
      });
    },
  }));

  /* search (COD-5) */
  const q = $("#q");
  function hits(text) {
    const t = text.trim().toLowerCase();
    if (t.length < 2) return [];
    const out = [];
    for (const m of D.minerals) if (m.name.toLowerCase().includes(t)) out.push({ k: "m", id: m.id, n: gemTag(m.id), s: esc(ROLE[m.role] + " · " + FAM[m.family].name) });
    for (const e of D.effects) if (e.name.toLowerCase().includes(t) || e.gems.some((g) => mname(g.id).toLowerCase().includes(t))) out.push({ k: "e", id: e.attribute, n: esc(e.name), s: "Jewellery effect · " + e.gems.slice(0, 3).map((g) => gemTag(g.id)).join(", ") });
    for (const s of D.sellers) if (s.name.toLowerCase().includes(t)) out.push({ k: "s", id: s.id, n: esc(s.name), s: "Seller" });
    for (const c of D.selling.customers) if (c.name.toLowerCase().includes(t)) out.push({ k: "c", id: c.id, n: esc(c.name), s: "Commission customer" });
    for (const o of D.ores) if (o.name.toLowerCase().includes(t)) out.push({ k: "o", id: o.id, n: esc(o.name), s: esc("Stone · " + sellersOf(o).join(", ")) });
    return out.slice(0, 60);
  }
  function hitList(text) {
    const h = hits(text);
    return h.length ? `<ul class="rows">${h.map((x) => `<li class="row" data-open="${x.k}:${esc(x.id)}" style="grid-template-columns:1fr"><div style="min-width:0"><div class="nm">${x.n}</div><div class="sub">${x.s}</div></div></li>`).join("")}</ul>`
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
