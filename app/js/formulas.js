/* Lapidary Codex live math (D-007): the only place the app computes a game rule from player input.
   Every function cites its extract section; fixtures in tests/formulas.test.mjs. */
(function (root) {
  "use strict";

  // 02_jewelry.md "The finished gem item and its worn effect": ScaleModifierEffect(mod, k) (0x1455e9ad0)
  function scaleEffect(op, v, k) {
    if (op === "Add" || op === "Subtract") return v * k;
    if (op === "Multiply") return (v - 1) * k + 1;
    if (op === "Divide") return v ? 1 / ((1 / v - 1) * k + 1) : v;
    return v;
  }

  // change of a modifier; > 0 = raises the attribute
  function delta(op, v) {
    if (op === "Add") return v;
    if (op === "Subtract") return -v;
    if (op === "Multiply") return v - 1;
    if (op === "Divide") return v ? 1 / v - 1 : 0;
    return 0;
  }

  // 04_talents.md "Jewellery scaling: JewelryEffect": TalentTreeLibrary::ScaleAdornmentModifier (FUN_145722a10).
  // Only favourable modifiers are scaled by J; penalties never.
  function scaleAdornment(op, v, J, lowerBetter) {
    if (!isFinite(J) || J === 1) return v;
    const d = delta(op, v);
    const good = lowerBetter ? d < 0 : d > 0;
    if (!good) return v;
    if (op === "Add" || op === "Subtract") return v * J;
    if (op === "Multiply") return (v - 1) * J + 1;
    if (op === "Divide") return 1 / Math.max(J * (1 / v - 1) + 1, 0.0001);
    return v;
  }

  // 04_talents.md "Stack classes": jewellery soft cap r' = 0.8 r / hypot(0.8, r), just below 0.8
  const NEXT_BELOW_08 = 0.79999995;
  function softCap(r) { return Math.min((0.8 * r) / Math.hypot(0.8, r), NEXT_BELOW_08); }

  /* 04_talents.md "Modifier stacking: the evaluation order" (FUN_145530b20) for one stackable group.
     attr = {base, min, max, stackClass: 'standard'|'chance'|'reduction'}; mods = [{op, value}];
     adornment = true when the group is jewellery/gems (soft caps apply). Returns {value, additive, factor}. */
  function stack(attr, mods, adornment) {
    return stackGroups(attr, [{ mods: mods.map((m) => Object.assign({}, m, { stackable: true })), adornment }]);
  }
  /* step 3, the per-group pick, done apart for additive and multiplicative ops: any bStackable -> all count; else
     bSelectMax -> only the largest effect (|v|, |1 - f|); else only the newest (last in the list) */
  function pick(mods) {
    if (!mods.length || mods.some((m) => m.stackable)) return mods;
    const size = (m) => (m.op === "Add" || m.op === "Subtract" ? Math.abs(m.value) : Math.abs(1 - (m.op === "Divide" ? (m.value ? 1 / m.value : 1) : m.value)));
    if (mods.some((m) => m.selectMax)) return [mods.reduce((a, m) => (size(m) >= size(a) - 1e-8 ? m : a))];
    return [mods[mods.length - 1]];
  }
  /* the whole stack over several source groups (Talent, Adornment, Relic...): groups = [{mods: [{op, value, stackable,
     selectMax}], adornment}]. Additive values sum over all groups (chance class folds positive values); each group's
     multiplicative factor = (1 + excess of factors >= 1) x product of factors < 1, and the groups multiply. */
  function stackGroups(attr, groups) {
    const cls = attr.stackClass || "standard";
    let sum = attr.base || 0, P = 1, M = 1;
    for (const g of groups) {
      const add = pick(g.mods.filter((m) => m.op === "Add" || m.op === "Subtract"));
      const mul = pick(g.mods.filter((m) => m.op === "Multiply" || m.op === "Divide"));
      for (const m of add) {
        const v = m.op === "Add" ? m.value : -m.value;
        if (cls === "chance" && v > 0) P *= Math.max(0, 1 - (g.adornment ? softCap(v) : v));
        else sum += v;
      }
      let excess = 0, prodLow = 1;
      for (const m of mul) {
        let f = m.op === "Multiply" ? Math.max(m.value, 0) : (m.value ? 1 / m.value : 1);
        if (!isFinite(f) || f <= 0) continue;
        if (cls === "reduction" && g.adornment) {
          const r = 1 - f;
          if (r > 0) f = 1 - softCap(r);
        }
        if (f >= 1) excess += f - 1; else prodLow *= f;
      }
      M *= (1 + excess) * prodLow;
    }
    if (P !== 1) sum = Math.min(1 - (1 - sum) * P, 0.99999994);
    let value = sum * M;
    if (attr.max != null) value = Math.min(value, attr.max);
    if (attr.min != null) value = Math.max(value, attr.min);
    return { value, additive: sum, factor: M };
  }

  // 03_shop.md "Shop attraction and display cabinets": unit attraction = round(12 ln(1 + value/100)) (ln likely)
  /* relic sold at the counter (07_relics_crusher.md § Selling relics): GetFinalPrice base = DefaultPrice (GetItemIntrinsicPrice
     0476-0721), x OverallSell x RelicSell, Round (ubergraph 40217); the same for every relic buyer */
  function relicSale(price, overallSell, relicSellAttr) { return Math.round(price * overallSell * relicSellAttr); }
  function allure(value) { return Math.floor(Math.min(Math.max(12 * Math.log(1 + Math.max(value, 0) / 100), 0), 2147483647) + 0.5); }

  /* Facet decision (PRC-6). c = AL.calc (constants from BP_ConfigSubsystem / jewelry config). */

  // UE FRichCurve eval for Curve_ScoreToSellPrice keys [{score, mult, interp, arriveTangent, leaveTangent}]; clamped ends
  function curve(keys, x) {
    if (x <= keys[0].score) return keys[0].mult;
    const last = keys[keys.length - 1];
    if (x >= last.score) return last.mult;
    let i = 0;
    while (keys[i + 1].score < x) i++;
    const a = keys[i], b = keys[i + 1], dx = b.score - a.score, t = (x - a.score) / dx;
    if (a.interp === "RCIM_Constant") return a.mult;
    if (a.interp !== "RCIM_Cubic") return a.mult + (b.mult - a.mult) * t;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * a.mult + (t3 - 2 * t2 + t) * dx * a.leaveTangent
      + (-2 * t3 + 3 * t2) * b.mult + (t3 - t2) * dx * b.arriveTangent;
  }
  // 02_jewelry.md ScoreToRank: first row whose maxScore the score stays under; above the last = last rank
  function rank(rows, score) {
    for (const r of rows) if (score < r.maxScore) return r.rank;
    return rows[rows.length - 1].rank;
  }

  /* REV-1 (P8): the one rough-value function; every rough value in the app (Ledger, mineral pages, Buying stones,
     Faceting) is this. 01_ores.md "Ore value (intrinsic value)": CalculateIntrinsicOreValue (FUN_1457ddb40), what the rough
     stone sells for. o = {weight (voxels of the major mineral), price, purity, damage, trade, corrupted, quickened}; an
     expected piece over sampled sizes (stoneOf) passes w13 = E[weight^G] and dF = E[damage factor] instead of weight / damage. */
  function roughValue(c, o) {
    const k = c.ore, wG = o.w13 != null ? o.w13 : Math.pow(Math.max(0, o.weight || 0), k.OreValueGrowthFactor);
    if (!wG) return 0;
    const base = wG * o.price;
    let imp = 1 - (o.purity != null ? o.purity : 1); if (Math.round(imp * 100) === 0) imp = 0;
    let d = o.damage || 0; if (Math.round(d * 100) === 0) d = 0;
    const purityF = base > 0 ? Math.pow(1 - imp, k.OreValuePurityExponent) : 0;
    const damageF = o.dF != null ? o.dF : Math.max(0.3, Math.pow(1 - d, k.OreValueDamageExponent) + 0.2 * Math.pow(Math.max(0, 1 - d * 3.3333), 2));
    const corruptF = Math.max(0.3, Math.pow(1 - (o.corrupted || 0), k.OreValueCorruptedExponent));
    const quickF = 1 + (o.quickened || 0) * k.OreValueAnomalyVariantAddendFactor;
    return base * purityF * damageF * (o.trade != null ? o.trade : 1) * corruptF * quickF;
  }
  /* one mineral piece as the player sees it (REV-1): quality by id (only minerals with quality tiers use it), weight in g,
     damage 0-1, purity 0-1, quickened 0/1 -> roughValue. The Ledger's pieces and the mineral pages' reference piece. */
  function pieceRough(c, m, p) {
    if (!m || !(m.price > 0)) return 0;
    const q = c.qualities.find((x) => x.id === p.quality) || c.qualities.find((x) => x.id === "Common") || { trade: 1 };
    return roughValue(c, { weight: p.weight, price: m.price, purity: p.purity != null ? p.purity : 1, damage: p.damage || 0,
      trade: m.qualityEnabled ? q.trade : 1, quickened: p.quickened || 0 });
  }

  /* 01_ores.md "Quality tiers": chance(tier) = weight / sum of positive weights (FUN_144bfc0a0); the expected trade
     factor of one odds row q (same order as c.qualities) */
  function expTrade(c, q) {
    let s = 0, w = 0;
    q.forEach((p, i) => { if (p > 0) { s += p * c.qualities[i].trade; w += p; } });
    return w ? s / w : 1;
  }

  /* one stone bought from a supply line at one licence (BUY-8, BUY-10, BUY-12; mirror of extract build_codex.py stone_at,
     parity test on soldBy[].atOwn and atTop). Rock sizes are the decoded voxel generator sampled per ore and licence
     level (o.rock[level key], extract build_rocksize.py; 05_voxel_graph.md), not spheres.
     cost (01 "Buying an ore from a merchant (cost)"): total voxels x cost per g x abundance cost scale x [CostFactor
       lower, upper]; lowest = smallest rock, average = mean rock, highest = largest rock x 1.2 when the stone can show an
       exposed quality gem (c:145689c30).
     size and count (01 "Abundance scaling of size and count"): rock layers as sampled at the level; placed gems: target
       bounds RoundToInt(bound x GemSizeScale) (FUN_145683ca0), plus extra one-piece copies at GemCountScale c > 1: per config E x (c - 1), mineral picked by
       pool weight (FUN_145683ca0).
     value (01 "Ore value"): each gem a clean piece chiselled free, expected trade, x DamagedFactor of its starting damage
       (rock layers: vf = E[w^1.3 dF(d)] over sampled rocks; placed pieces, BUY-13: per pool entry E[w^1.3] over its
       uniform integer weight range (FUN_144bfce70) x pdf = E[dF] of a small piece), placed
       pieces x (1 + quickening chance x OreValueAnomalyVariantAddendFactor) (rolled once per placed piece). */
  const valid = (v) => v != null && isFinite(v) && v > 0 && Math.abs(v - 1) > 1e-8;
  // extract build_codex.py level_key: "0" when there is no scale row or every scale is 1, else "rock|count|size" (%g)
  const g6 = (v) => String(Number(v.toPrecision(6)));
  // TargetVoxelRange bound at GemSizeScale s: (int)ROUND(b x 2s + 0.5) >> 1 (FUN_145683ca0 149/153; cvtss2si = half to even)
  const halfEven = (x) => { const f = Math.floor(x), d = x - f; return d > 0.5 || (d === 0.5 && f % 2) ? f + 1 : f; };
  const scaledBound = (b, s) => (valid(s) ? Math.max(1, halfEven(b * (s + s) + 0.5) >> 1) : b);
  // piece weight = uniform integer in [lo, hi] (FUN_144bfce70): exact mean of w and of w^1.3 (extract build_codex.py range_avg)
  function rangeAvg(lo, hi, G) {
    let a = 0, b = 0, n = 0;
    for (let w = lo; w <= Math.max(lo, hi); w++) { a += w; b += Math.pow(w, G); n++; }
    return [a / n, b / n];
  }
  function levelKey(k) {
    if (!k || ["rock", "count", "size"].every((x) => Math.abs((k[x] || 1) - 1) < 1e-9)) return "0";
    return `${g6(k.rock)}|${g6(k.count)}|${g6(k.size)}`;
  }
  /* o = shipped ore row, line = its o.soldBy[] entry (or null), at = {cost, q, k}, MIN = minerals by id.
     Returns cost range, value, and per gem id {pieces, avgPiece, minPiece, maxPiece, value (per stone), perPiece} */
  function stoneOf(c, o, line, at, MIN) {
    const k = at.k || null, t = expTrade(c, at.q), G = c.ore.OreValueGrowthFactor;
    const rk = (o.rock || {})[levelKey(k)] || null;
    const cnt = k && k.count > 1 && valid(k.count) ? k.count : 1, siz = k && valid(k.size) ? k.size : 1;
    const qc = Math.min(Math.max((o.quickeningChance || 0) + ((line && line.quickAdd) || 0), 0), 1);
    const gems = {};
    let value = 0;
    for (const g of o.minerals) {
      const m = MIN[g.id];
      if (!m || !g.avgPiece) continue;
      const tr = m.qualityEnabled ? t : 1;
      let pieces = 0, voxels = 0, v = 0, lo = null, hi = null;
      let pmin = null, pmax = null;
      if (g.placedPieces && rk) for (const [p, blo, bhi, e, sh] of g.cfg || []) {
        const pp = p + (cnt > 1 ? e * sh * (cnt - 1) : 0), a = scaledBound(blo, siz), b = scaledBound(bhi, siz), [aw, aw13] = rangeAvg(a, b, G);
        pieces += pp; voxels += pp * aw; v += pp * roughValue(c, { w13: aw13, dF: rk.pdf, price: m.price, trade: tr, quickened: qc });
        pmin = pmin == null ? a : Math.min(pmin, a); pmax = pmax == null ? b : Math.max(pmax, b);
      }
      const lays = Object.entries(g.layers || {}).filter(([lay]) => rk && rk[lay]);
      for (const [lay, share] of lays) {
        const L = rk[lay];
        pieces += share * L.present; voxels += share * L.present * L.mean; v += share * roughValue(c, { w13: L.vf, dF: 1, price: m.price, trade: tr });
        lo = lo == null ? L.min : Math.min(lo, L.min); hi = hi == null ? L.max : Math.max(hi, L.max);
      }
      if (!pieces) continue;
      if (g.layer === "gem") value += v;
      const onlyPlaced = !lays.length, onlyLayer = !g.placedPieces && lays.length;
      gems[g.id] = { pieces, avgPiece: voxels / pieces, value: v, perPiece: v / pieces,
        minPiece: onlyPlaced ? pmin : onlyLayer ? lo : null,
        maxPiece: onlyPlaced ? pmax : onlyLayer ? hi : null,
        // extra copies can all pick this mineral: each config adds up to ceil(E x (c - 1)) pieces
        maxCount: g.maxCount != null && cnt > 1 ? g.maxCount + (g.extra || []).reduce((s, e) => s + Math.ceil(e[0] * (cnt - 1) - 1e-9), 0) : g.maxCount };
    }
    const cpv = line && line.costPerVoxelOverride != null ? line.costPerVoxelOverride : o.costPerVoxel;
    const cf = (line && line.costFactor) || [], lo = cf[0] != null ? cf[0] : 1, hi = cf[1] != null ? cf[1] : 1;
    const T = rk && cpv ? rk.total : null, kk = T ? cpv * at.cost : null, prem = o.premiumPossible ? 1.2 : 1;
    return { costMin: T ? T.min * kk * lo : null, costAvg: T ? (T.mean * kk * (lo + hi)) / 2 : null, costMax: T ? T.max * kk * hi * prem : null,
      value, trade: t, body: rk ? rk.total.mean : null, bodyMin: rk ? rk.total.min : null, bodyMax: rk ? rk.total.max : null,
      quick: qc, gems, placedScale: { count: cnt, size: siz } };
  }

  /* 03_shop.md "Sale price pipeline" step 6: GetPurchaseCostMultiplier (c:145542310) on a purchase: the difficulty's
     OreBuyCostMultiplier (ore) or ItemBuyCostMultiplier (other), 1.0 when missing, floored at 0; selling is never moved.
     c.difficulty.levels from the ConfigSubsystem constructor (0x145442dd0) via the extract */
  function buyMult(c, diff, isOre) {
    const L = ((c.difficulty || {}).levels || {})[diff];
    const v = L ? (isOre ? L.oreBuy : L.itemBuy) : null;
    return v == null ? 1 : Math.max(v, 0);
  }

  /* 03_shop.md "Buying from merchants": an item seller's unit price = FTrunc(DefaultPrice x factor x difficulty itemBuy),
     at least 1 when the list price is above 0 (GetFinalPrice; no talent moves a purchase price, TAL-5) */
  function itemPrice(c, g, diff) {
    if (!(g.price > 0)) return 0;
    return Math.max(1, Math.trunc(g.price * (g.factor == null ? 1 : g.factor) * buyMult(c, diff, false) + 1e-9));
  }

  /* 02_jewelry.md "Gem weight, price and gem power": FT:GetGemSellPriceAndPower after cutting.
     o = {weight (kept), price, purity, damage, trade, power (quality), addend (cut), quickened, score} */
  function gem(c, o) {
    const k = c.gem, w = Math.max(0, o.weight);
    const purityF = Math.pow(o.purity, k.GemValuePurityExponent);
    const damageF = Math.pow(1 - (o.damage || 0), k.GemValueDamageExponent);
    const quickF = 1 + (o.quickened || 0) * k.GemValueAnomalyVariantAddendFactor;
    const cutF = 1 + o.addend, sc = curve(c.scoreCurve, o.score);
    const base = Math.pow(w, k.GemValueGrowthFactor) * o.price * k.GemValueFactor;
    return {
      price: base * purityF * damageF * cutF * quickF * o.trade * sc,
      power: w * purityF * damageF * o.power * k.GemPowerGlobalFactor * quickF * cutF * sc,
      curve: sc,
    };
  }

  // share of the stone's weight the cut must keep for the gem to match the rough sale (gem price grows as weight^1.3)
  function breakEvenKeep(c, rough, gemAtFullWeight) {
    return gemAtFullWeight > 0 ? Math.pow(rough / gemAtFullWeight, 1 / c.gem.GemValueGrowthFactor) : Infinity;
  }

  /* Talents (TAL-1, TAL-2). 04_talents.md "Talent tree: learning, prerequisites, points": a talent can be lit only when
     every prerequisite is lit (IsDependencyGood, AND); points spent = sum of TalentPointCost of the lit talents.
     tree = [{id, cost, prerequisites}], lit = Set of ids. */
  const canLight = (t, lit) => t.prerequisites.every((p) => lit.has(p));
  const pointsSpent = (tree, lit) => tree.reduce((s, t) => s + (lit.has(t.id) ? t.cost : 0), 0);
  // the game never unlights (no respec); the app does to fix a mistake, and every talent resting on it goes too
  function unlight(tree, lit, id) {
    const out = new Set(lit);
    const drop = (x) => { if (!out.delete(x)) return; for (const t of tree) if (t.prerequisites.includes(x)) drop(t.id); };
    drop(id);
    return out;
  }
  // a saved set read back: keep only talents whose prerequisites are all kept (in tree order until stable)
  function validLit(tree, ids) {
    const want = new Set(ids), out = new Set();
    for (let grew = true; grew;) {
      grew = false;
      for (const t of tree) if (want.has(t.id) && !out.has(t.id) && canLight(t, out)) { out.add(t.id); grew = true; }
    }
    return out;
  }
  /* attribute totals of the lit talents: every talent modifier has Source "Talent" and bStackable, so all of them share
     one stackable group (04 "Modifier stacking"). attrs = shipped attribute rows; returns {id: {value, base, n}} for
     the attributes a lit talent moves */
  function talentTotals(attrs, tree, lit) {
    const mods = {};
    for (const t of tree) if (lit.has(t.id)) for (const e of t.effects) (mods[e.attribute] = mods[e.attribute] || []).push(e);
    const out = {};
    for (const a of attrs) if (mods[a.id]) out[a.id] = { value: stack(a, mods[a.id]).value, base: stack(a, []).value, n: mods[a.id].length };
    return out;
  }

  /* Ledger (LED-4..6, SPEC § 5.11): app-side bookkeeping on the player's own figures, no game rule of its own except the
     dues. Break-even of one stone: paid, returned so far, stock = [{raw, cut}] expected values of its unsold pieces.
     least[i] = what piece i must fetch when every other stock piece fetches its best expected value (floor 0). */
  // D-046: a piece counts at its rough price (the ore buyer always takes it; cut sales are the rarer path)
  function breakEven(paid, returned, stock) {
    const best = stock.map((p) => p.raw || 0), sum = best.reduce((s, v) => s + v, 0);
    const need = paid - returned, least = best.map((b) => Math.max(0, need - (sum - b)));
    const verdict = need < 0 ? "profit" : need === 0 ? "covered" : stock.length && sum >= need ? "short" : "loss";
    return { returned, need, best, sum, least, verdict, amount: verdict === "profit" ? -need : verdict === "loss" ? need - sum : need };
  }
  /* D-046, 03_shop.md "Price factor odds" + "which minerals a commission accepts": the average markup of an ore
     commission for one mineral at one licence = the line means (request_factor_odds.py, exact) of the open Ore lines,
     weighted by the chance a random offer of each line accepts the mineral; null when no open line takes it */
  function commissionMean(customers, mineral, licence, type) {
    let w = 0, m = 0;
    for (const c of customers) for (const l of c.lines) {
      if (l.type !== (type || "Ore") || licence < l.licences[0] || licence > l.licences[1]) continue;
      const a = l.accepts.find((x) => x.id === mineral);
      if (a && a.p > 0) { w += a.p; m += a.p * l.mean; }
    }
    return w > 0 ? m / w : null;
  }
  /* REV-13, 02_jewelry.md "Jewelry value and the functional gem": FL:GetJewelryGemValue over the real gems' prices
     (S = sum, M = max, r = S - M; r <= M/2 -> S, else M + M/4 + 0.5 sqrt((M/2)^2 + 2M(r - M/2))) + Round(metal value)
     (FL:GetJewelryBaseValue); parts, complexity and balance add nothing. metal = c.jewelry.metals id or none */
  function jewelryValue(c, prices, metal) {
    const ps = prices.map((p) => Math.max(p, 0)), S = ps.reduce((a, b) => a + b, 0), M = Math.max(0, ...ps), r = S - M;
    const gv = r <= M / 2 ? S : M + M / 4 + 0.5 * Math.sqrt(Math.pow(M / 2, 2) + 2 * M * (r - M / 2));
    const mt = ((c.jewelry || {}).metals || []).find((x) => x.id === metal);
    return mt ? Math.round(gv + Math.round(mt.value)) : Math.round(gv);
  }
  // DQ-11: a jewellery sale minus its metal, shared among its gems by each gem's own value (equal shares when none has one)
  function jewelShare(price, metalCost, values) {
    const net = price - metalCost, S = values.reduce((s, v) => s + Math.max(v, 0), 0);
    return values.map((v) => (S > 0 ? (net * Math.max(v, 0)) / S : net / values.length));
  }
  /* 03_shop.md "Reputation and licences": GetAssociationFeeForLevel (c:145542070) = RoundToInt(AssociationFees[level] x
     AssociationFeeMultiplier), debited every AssociationFeePeriodDays; licences without a fee pay 0 */
  function dues(c, licence, diff) {
    const base = ((c.fees || {}).base || {})[licence] || 0, L = ((c.difficulty || {}).levels || {})[diff];
    const fee = base ? Math.max(0, halfEven(base * Math.max(L ? L.associationFee : 1, 0) * 2 + 0.5) >> 1) : 0;
    return { fee, period: c.fees.periodDays, perDay: fee / c.fees.periodDays, afloat: Math.ceil(fee / c.fees.periodDays) };
  }
  /* LED-19, 03_shop.md "Currencies and starting money": a new game's Millennium Coin = RoundToInt(InitialFundsMultiplier x
     250) (GetInitialCurrencyAmount c:145542250), per difficulty from the extract; an unknown difficulty takes the default */
  function startMoney(c, diff) {
    const L = (c.startMoney || {}).levels || {};
    return L[diff] != null ? L[diff] : L[(c.difficulty || {}).default] || 0;
  }
  /* dues calendar (LED-15, LED-18; 08_association_dues.md "Dues calendar"): the account opens on day 1 at the licence held then
     (c:145797d70), bills fall on firstDueDay + k x period (c:145795900), each bill = the fee of the period just ended,
     then a queued upgrade fee takes over (RegisterNextLicense c:1457973c0 sets NextPeriodFee; an upgrade on a bill day
     comes after that morning's bill). upgrades = [{day, licence}] -> bills [{day, licence, fee}] up to toDay and, per
     day d, the period it falls in: {licence, fee, bill (its bill day), afloat = ceil(fee / period)} */
  function duesSchedule(c, upgrades, diff, toDay) {
    const P = c.fees.periodDays, first = c.fees.firstDueDay || P + 1, ups = upgrades.slice().sort((a, b) => a.day - b.day);
    let lic = 1, i = 0, pend = null;
    const take = (until) => { for (; i < ups.length && ups[i].day < until; i++) pend = ups[i].licence; };
    const bills = [], day = {};
    for (let D = first, from = 1; from <= toDay; from = D, D += P) {
      take(D);
      const fee = dues(c, lic, diff).fee;
      for (let d = from; d < D && d <= toDay; d++) day[d] = { licence: lic, fee, bill: D, afloat: Math.ceil(fee / P) };
      if (D <= toDay) bills.push({ day: D, licence: lic, fee });
      if (pend != null) { lic = pend; pend = null; }
    }
    return { bills, day };
  }
  /* day net (LED-6, LED-10): moves = [{day, paid?, sold?}] -> rows per day {day, paid, sold, net, short, total (running net)}; the average runs over
     every day from the first to the last logged (dues fall due on quiet days too) */
  function dayNet(moves, perDay) {
    const by = {};
    for (const m of moves) {
      const r = by[m.day] || (by[m.day] = { day: m.day, paid: 0, sold: 0 });
      r.paid += m.paid || 0; r.sold += m.sold || 0;
    }
    const rows = Object.values(by).sort((a, b) => a.day - b.day);
    let run = 0;
    for (const r of rows) { r.net = r.sold - r.paid; r.short = Math.max(0, perDay - r.net); r.total = run += r.net; }
    const span = rows.length ? rows[rows.length - 1].day - rows[0].day + 1 : 0, total = rows.reduce((s, r) => s + r.net, 0);
    return { rows, span, total, avg: span ? total / span : 0, short: span ? Math.max(0, perDay - total / span) : 0 };
  }

  /* reserve fund (LED-24): BP_ReserveCabinet:EvaluateSavings, each threshold segment fills 0..1, the bonus is
     floor(sum) x step Max Awareness, capped (RefreshSavingsBonus); also the next threshold that raises it */
  function reserveBonus(r, balance) {
    const t = r.thresholds;
    let prog = 0;
    for (let i = 0; i + 1 < t.length; i++) prog += Math.min(1, Math.max(0, (balance - t[i]) / (t[i + 1] - t[i])));
    const bonus = Math.min(Math.floor(prog) * r.step, r.cap), k = Math.floor(prog) + 1;
    return { bonus, next: bonus < r.cap && k < t.length ? t[k] : null };
  }

  const api = { breakEven, relicSale, reserveBonus, commissionMean, jewelryValue, jewelShare, dues, duesSchedule, startMoney, dayNet, canLight, pointsSpent, unlight, validLit, talentTotals, scaleEffect, scaleAdornment, delta, softCap, stack, stackGroups, pick, allure, curve, rank, roughValue, pieceRough, expTrade, scaledBound, rangeAvg, levelKey, stoneOf, buyMult, itemPrice, gem, breakEvenKeep };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ALF = api;
})(typeof window !== "undefined" ? window : globalThis);
