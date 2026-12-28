// node tests/formulas.test.mjs — fixtures from the extract's worked examples (D-007)
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const F = require("../app/js/formulas.js");

let fails = 0;
function near(name, got, want, tol = 0.0005) {
  const ok = Math.abs(got - want) <= tol;
  if (!ok) fails++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${got} (want ${want})`);
}

// 02_jewelry.md worked example: Rutile x1.06 at power 3.95 -> x1.237
near("Rutile worn x1.06 @3.95", F.scaleEffect("Multiply", 1.06, 3.95), 1.237);
// 04 stacking: talent group (not jewellery)
const std = { base: 1, min: 0, max: 999999, stackClass: "standard" };
near("Timesaver I-IV", F.stack(std, [0.8, 0.8, 0.85, 0.85].map((value) => ({ op: "Multiply", value }))).value, 0.4624);
near("Ore Merchant I-IV", F.stack(std, [1.05, 1.05, 1.05, 1.1].map((value) => ({ op: "Multiply", value }))).value, 1.25);
near("Taint Resistance I+II", F.stack({ base: 0, min: -1, max: 0.8, stackClass: "chance" },
  [{ op: "Add", value: 0.1 }, { op: "Add", value: 0.15 }]).value, 0.235);
near("Awareness Expansion I-IV", F.stack({ base: 100, min: 0, max: 999999 }, [5, 5, 5, 10].map((value) => ({ op: "Add", value }))).value, 125);
// jewellery soft cap samples (04 Stack classes): r 0.10 -> 0.099, 0.5 -> 0.424, 1.0 -> 0.625
near("soft cap 0.10", F.softCap(0.1), 0.0992, 0.0005);
near("soft cap 0.50", F.softCap(0.5), 0.424);
near("soft cap 1.00", F.softCap(1.0), 0.6247);
// JWL-2 acceptance: six Rutile at 3.95 -> 1 + 6 x 0.237
const r = F.scaleEffect("Multiply", 1.06, 3.95);
near("six Rutile", F.stack(std, Array(6).fill({ op: "Multiply", value: r }), true).value, 1 + 6 * (r - 1));
// Jewellery Resonance: favourable scaled, penalty not
near("J 1.15 favourable", F.scaleAdornment("Multiply", 1.237, 1.15, false), 1.27255);
near("J 1.15 penalty", F.scaleAdornment("Multiply", 0.985, 1.15, false), 0.985);
near("J 1.15 lower-better", F.scaleAdornment("Multiply", 0.9, 1.15, true), 0.885);
// allure: 100 -> 8, 1000 -> 29, 10000 -> 55
near("allure 100", F.allure(100), 8, 0);
near("allure 1000", F.allure(1000), 29, 0);
near("allure 10000", F.allure(10000), 55, 0);
// relic sale: Bronze Bell 300 at base; with Cat Skull on display (RelicSell x1.16) 348; + Transmutation Core (OverallSell x1.15) 400.2 -> 400
near("relic Bronze Bell", F.relicSale(300, 1, 1), 300, 0);
near("relic Bronze Bell + Cat Skull", F.relicSale(300, 1, 1.16), 348, 0);
near("relic Bronze Bell + Cat Skull + Core", F.relicSale(300, 1.15, 1.16), 400, 0);

// PRC-6 facet decision: constants as the extract ships them
const C = {
  ore: { OreValueGrowthFactor: 1.3, OreValuePurityExponent: 3, OreValueDamageExponent: 3, OreValueCorruptedExponent: 0.7, OreValueAnomalyVariantAddendFactor: 1 },
  gem: { GemValueGrowthFactor: 1.3, GemValuePurityExponent: 3, GemValueDamageExponent: 0.7, GemValueFactor: 2, GemValueAnomalyVariantAddendFactor: 1, GemPowerGlobalFactor: 0.04 },
  scoreCurve: [{ score: 0, mult: 0.1, interp: "RCIM_Linear", arriveTangent: 0, leaveTangent: 0 },
    { score: 70, mult: 1, interp: "RCIM_Cubic", arriveTangent: 0.0147631625, leaveTangent: 0.0147631625 },
    { score: 150.1, mult: 2, interp: "RCIM_Linear", arriveTangent: 0.014372076, leaveTangent: 0 }],
};
// 02 score curve samples: 35 -> 0.55, 90 -> 1.27, 100 -> 1.39, 130 -> 1.74
near("curve 35", F.curve(C.scoreCurve, 35), 0.55, 0.005);
near("curve 90", F.curve(C.scoreCurve, 90), 1.268, 0.005);
near("curve 100", F.curve(C.scoreCurve, 100), 1.39, 0.005);
near("curve 130", F.curve(C.scoreCurve, 130), 1.74, 0.005);
near("curve 200 flat", F.curve(C.scoreCurve, 200), 2);
// 01 ore worked example: 1,000 voxels Garnet (2.0) in 1,200, 10 % damage, Fine -> 9,775; undamaged factor 1.2
near("ore Garnet", F.roughValue(C, { weight: 1000, price: 2, purity: 1000 / 1200, damage: 0.1, trade: 1.3 }), 9775, 1);
near("ore undamaged x1.2", F.roughValue(C, { weight: 10, price: 1, purity: 1, damage: 0, trade: 1 }) / Math.pow(10, 1.3), 1.2);
// 02 gem worked example: 60 g Rutile (1.3), 0.98, 5 %, Table Cut +0.3, Fine, score 90 -> ~1,037, power ~3.95
const g = F.gem(C, { weight: 60, price: 1.3, purity: 0.98, damage: 0.05, trade: 1.3, power: 1.1, addend: 0.3, score: 90 });
near("gem Rutile price", g.price, 1037, 3);
near("gem Rutile power", g.power, 3.95, 0.01);
near("break-even keep", F.breakEvenKeep(C, g.price / Math.pow(2, 1.3), g.price), 0.5);

// BUY-8 / D-029 / D-032: expected trade at base odds = 1.20; Citrine Ore R1 at its own licence (sampled rock sizes,
// starting damage): cost 122 (85-178), contents 170
globalThis.window = {};
require("../data/data.js");
const AL = globalThis.window.AL, MINS = Object.fromEntries(AL.minerals.map((m) => [m.id, m]));
near("expTrade base odds", F.expTrade(AL.calc, [0.277778, 0.277778, 0.277778, 0.111111, 0.055556, 0]), 1.2, 0.0001);
const atL = (o, l, L) => { const b = l.byLicence.find((x) => x[0] === L); return b ? { cost: b[1], q: b[2], k: b[3] } : { cost: 1, q: o.quality, k: null }; };
const atOwn = (o, l) => atL(o, l, l.licence);
const TOP = Math.max(...AL.licences.map((x) => x.level));
const cit = AL.ores.find((o) => o.id === "Ore_R1_晶洞"), citS = F.stoneOf(AL.calc, cit, cit.soldBy[0], atOwn(cit, cit.soldBy[0]), MINS);
near("Citrine Ore R1 cost", Math.round(citS.costAvg), 122, 0);
near("Citrine Ore R1 cost min", Math.round(citS.costMin), 85, 0);
near("Citrine Ore R1 cost max (x1.2 exposed quality gem)", Math.round(citS.costMax), 178, 0);
near("Citrine Ore R1 contents", Math.round(citS.value), 170, 0);
// BUY-14 difficulty (03 Sale price pipeline step 6, ctor 0x145442dd0): ore Relaxed 0.8 / Standard 1 / Tight 1.1, items 0.8 / 1 / 1.5
near("difficulty Tight ore", F.buyMult(AL.calc, "Tight", true), 1.1, 1e-6);
near("difficulty Tight item", F.buyMult(AL.calc, "Tight", false), 1.5, 1e-6);
const itemOf = (id) => AL.itemSellers.flatMap((s) => s.goods).find((g) => g.id === id);
near("item price Relic Compass Standard", F.itemPrice(AL.calc, itemOf("Tool_Compass"), "Standard"), 500, 0);
near("item price Relic Compass Tight", F.itemPrice(AL.calc, itemOf("Tool_Compass"), "Tight"), 750, 0);
near("item price Red Cat Ice Milk Tight (truncated)", F.itemPrice(AL.calc, itemOf("Indulgence_RedCatIceMilk"), "Tight"), 67, 0);
near("difficulty Relaxed ore", F.buyMult(AL.calc, "Relaxed", true), 0.8, 1e-6);
near("difficulty Standard / unknown", F.buyMult(AL.calc, "Standard", true) + F.buyMult(AL.calc, "Nope", true), 2, 0);
near("Citrine Ore R1 cost Tight", Math.round(citS.costAvg * F.buyMult(AL.calc, "Tight", true)), 134, 0);
near("LED-6 shipped ladder: L3 Tight 75 per day", F.dues(AL.calc, 3, "Tight").perDay, 75, 0);
near("LED-6 shipped ladder: L9 Standard 900 per day", F.dues(AL.calc, 9, "Standard").perDay, 900, 0);
// DQ-13: the Blueprint fee map is a delta over the constructor's, so Copper / Silver keep 50 / 100 (user: 50, Tight 75)
near("DQ-13 Copper Standard 50", F.dues(AL.calc, 1, "Standard").fee, 50, 0);
near("DQ-13 Copper Tight 75", F.dues(AL.calc, 1, "Tight").fee, 75, 0);
near("DQ-13 Silver Standard 100", F.dues(AL.calc, 2, "Standard").fee, 100, 0);
near("LED-18 Copper Standard 13 a day", F.dues(AL.calc, 1, "Standard").afloat, 13, 0);
near("LED-18 Copper Tight 19 a day", F.dues(AL.calc, 1, "Tight").afloat, 19, 0);
// LED-15 / DQ-14 (03 "Dues calendar"): bills on days 5, 9, 13 ...; an upgrade is billed from the cycle after next
{
  const S = F.duesSchedule(AL.calc, [], "Standard", 13);
  near("LED-15 bill days 5, 9, 13", S.bills.map((b) => b.day).join() === "5,9,13" ? 1 : 0, 1, 0);
  near("LED-15 Copper bill 50", S.bills[0].fee, 50, 0);
  const U = F.duesSchedule(AL.calc, [{ day: 6, licence: 3 }], "Tight", 13);
  near("LED-15 upgrade on day 6: day 9 still Copper 75", U.bills[1].fee, 75, 0);
  near("LED-15 upgrade on day 6: day 13 Gold 300", U.bills[2].fee, 300, 0);
  near("LED-15 upgrade on a bill day waits a cycle", F.duesSchedule(AL.calc, [{ day: 5, licence: 2 }], "Standard", 9).bills[1].fee, 50, 0);
  near("LED-18 day 10 belongs to the Gold period", U.day[10].afloat, 75, 0);
  near("LED-18 day 4 belongs to the first period", U.day[4].bill, 5, 0);
}
near("Citrine Ore R1 cost Relaxed", Math.round(citS.costAvg * F.buyMult(AL.calc, "Relaxed", true)), 97, 0);
// parity with the extract (build_codex.py stone_at -> soldBy[].atOwn / atTop) for every stone and line: within 1 coin
for (const [key, lic] of [["atOwn", (l) => l.licence], ["atTop", (l) => Math.max(l.licence || 1, TOP)]]) {
  let worst = 0, checked = 0;
  for (const o of AL.ores) for (const l of o.soldBy) {
    if (!l[key]) continue;
    const r = F.stoneOf(AL.calc, o, l, atL(o, l, lic(l)), MINS), e = l[key];
    for (const [a, b] of [[r.value, e.valueAvg], [r.costMin, e.costMin], [r.costAvg, e.costAvg], [r.costMax, e.costMax]])
      if (b != null) worst = Math.max(worst, Math.abs(a - b));
    checked++;
  }
  near(`parity ${key} (${checked} lines), worst gap`, worst <= 1 ? 0 : worst, 0, 0);
}
// every sampled level a supply line can reach has a rock row (level key built the same way as the extract)
{
  let miss = 0;
  for (const o of AL.ores) if (o.rock && Object.keys(o.rock).length) for (const l of o.soldBy) for (const b of l.byLicence) if (!o.rock[F.levelKey(b[3])]) miss++;
  near("rock row for every level key", miss, 0, 0);
}
// BUY-10 scaling at Master: Citrine Ore R1 shell grows (x size x count), rock x1.0075
const citT = F.stoneOf(AL.calc, cit, cit.soldBy[0], atL(cit, cit.soldBy[0], TOP), MINS);
near("Citrine Ore R1 @Master contents", Math.round(citT.value), 214, 0);
near("Citrine Ore R1 @Master cost", Math.round(citT.costAvg), 266, 0);
// placed gems: size x GemSizeScale; extra pieces E x (c - 1) x pick share (FUN_145683ca0); damage pdf and quickening
const rut = { minerals: [{ id: "Rutile", layer: "gem", avgPiece: 16, placedPieces: 1, placedVoxels: 16, extra: [[2.5, 0.25]], cfg: [[1, 16, 16, 2.5, 0.25]] }],
  quickeningChance: 0.1, rock: { "1|2|1.5": { pdf: 0.8, total: { min: 100, mean: 100, max: 100 } } } };
const rutS = F.stoneOf(AL.calc, rut, { quickAdd: 0.5, costFactor: [1, 1] }, { cost: 1, q: [0, 1, 0, 0, 0, 0], k: { rock: 1, count: 2, size: 1.5, value: 1 } }, MINS);
near("placed size x GemSizeScale", rutS.gems.Rutile.avgPiece, 24, 1e-9);
near("extra pieces 1 + 2.5 x 0.25 x (2 - 1)", rutS.gems.Rutile.pieces, 1.625, 1e-9);
near("quickening 0.1 + merchant 0.5", rutS.quick, 0.6, 1e-9);
near("placed value = pieces x w^1.3 x price x trade x pdf x (1 + q)", rutS.value,
  1.625 * Math.pow(24, 1.3) * MINS.Rutile.price * (MINS.Rutile.qualityEnabled ? F.expTrade(AL.calc, [0, 1, 0, 0, 0, 0]) : 1) * 0.8 * 1.6, 1e-6);
// BUY-13: placed piece value = E[w^1.3] over the uniform integer range, not (mean w)^1.3; bounds RoundToInt(b x size)
near("rangeAvg 14..38 mean w", F.rangeAvg(14, 38, 1.3)[0], 26, 1e-9);
near("rangeAvg 14..38 E[w^1.3]", F.rangeAvg(14, 38, 1.3)[1], 70.1495, 1e-3);
near("scaledBound 14 / 38 / 9 / 23 @1.0645", [14, 38, 9, 23].map((b) => F.scaledBound(b, 1.0645)).join(",") === "15,40,10,24" ? 1 : 0, 1, 0);
{
  const gz = AL.ores.find((o) => o.id === "Ore_R1_小粒"), ln = gz.soldBy[0];
  const own = F.stoneOf(AL.calc, gz, ln, atL(gz, ln, ln.licence), MINS), top = F.stoneOf(AL.calc, gz, ln, atL(gz, ln, TOP), MINS);
  near("Golden Zircon Ore R1 own: Golden Zircon per piece", own.gems.GoldenZircon.perPiece, 70.1495 * 1.6 * 1.2 * 0.80105, 0.01);
  near("Golden Zircon Ore R1 own contents", own.value, 243.05, 0.01);
  near("Golden Zircon Ore R1 @Master contents", top.value, 296.27, 0.01);
  near("Golden Zircon Ore R1 @Master piece 27.5 g (15..40)", top.gems.GoldenZircon.avgPiece, 27.5, 1e-9);
}
near("levelKey none", F.levelKey(null) === "0" && F.levelKey({ rock: 1, count: 1, size: 1 }) === "0" ? 1 : 0, 1, 0);
near("levelKey %g", F.levelKey({ rock: 1.0038, count: 1.0447, size: 1 }) === "1.0038|1.0447|1" ? 1 : 0, 1, 0);

// TAL-1 / TAL-2 / TAL-5 on the shipped tree (04 "Talent tree", "Modifier stacking")
{
  const T = AL.talents, tree = T.tree, byName = (n) => tree.find((t) => t.name === n);
  near("87 enabled talents shipped", tree.length, 87, 0);
  const chain = (base) => ["I", "II", "III", "IV"].map((r) => byName(`${base} ${r}`)).filter(Boolean);
  const lightAll = (ts) => F.validLit(tree, ts.flatMap(function up(t) { return [t.id, ...t.prerequisites.flatMap((p) => up(tree.find((x) => x.id === p)))]; }));
  const tot = (lit, a) => F.talentTotals(T.attributes, tree, lit)[a].value;
  near("Timesaver I-IV (tree)", tot(lightAll(chain("Timesaver")), "SingleCutTimeProceed"), 0.4624);
  const om = lightAll(chain("Ore Merchant"));
  near("Ore Merchant I-IV (tree)", tot(om, "OreSell"), 1.25);
  near("Taint Resistance I+II (tree)", tot(lightAll(chain("Taint Resistance")), "AwarenessPollutionResist"), 0.235);
  near("Awareness Expansion I-IV (tree)", tot(lightAll(chain("Awareness Expansion")), "MaxAwareness"), 125);
  // PRD figure 212.5 came from the rounded 170; the unrounded contents are 169.58 -> 211.98
  near("Citrine contents with Ore Merchant I-IV", citS.value * tot(om, "OreSell"), 211.98, 0.01);
  const t2 = chain("Timesaver")[1];
  near("prerequisite unlit -> cannot light", F.canLight(t2, new Set()) ? 1 : 0, 0, 0);
  near("saved set without its prerequisite is dropped", F.validLit(tree, [t2.id]).size, 0, 0);
  const all = chain("Timesaver"), lit = lightAll(all);
  near("points spent = sum of costs", F.pointsSpent(tree, lit), [...lit].reduce((s, id) => s + tree.find((t) => t.id === id).cost, 0), 0);
  near("unlight cascades to dependents", F.unlight(tree, lit, all[0].id).size, lit.size - all.length, 0);
}

// Ledger (LED-4..6, SPEC § 5.11)
{
  const b = F.breakEven(134, 90, [{ raw: 60, cut: 75 }]);
  near("LED-4 needs 44 more", b.need, 44, 0);
  near("LED-4 verdict short (can cover)", b.verdict === "short" ? 1 : 0, 1, 0);
  near("LED-4 least the last piece must fetch", b.least[0], 44, 0);
  const two = F.breakEven(134, 0, [{ raw: 60, cut: 75 }, { raw: 50, cut: 0 }]);
  near("LED-4 least with another piece at its best", two.least[0], 84, 0);
  near("LED-4 best-case loss counts rough only (D-046)", F.breakEven(134, 20, [{ raw: 30, cut: 40 }]).amount, 84, 0);
  const cust = [{ lines: [{ type: "Ore", licences: [1, 3], mean: 1.5, accepts: [{ id: "Rutile", p: 0.2 }] },
    { type: "Ore", licences: [2, 9], mean: 1.8, accepts: [{ id: "Rutile", p: 0.6 }] },
    { type: "Gem", licences: [1, 9], mean: 3, accepts: [{ id: "Rutile", p: 1 }] }] }];
  near("D-046 commission mean at L1 (one ore line)", F.commissionMean(cust, "Rutile", 1), 1.5, 1e-9);
  near("D-046 commission mean at L2 weighted by acceptance", F.commissionMean(cust, "Rutile", 2), (0.2 * 1.5 + 0.6 * 1.8) / 0.8, 1e-9);
  near("D-046 no ore line takes it", F.commissionMean(cust, "Spinel", 2) === null ? 1 : 0, 1, 0);
  near("LED-4 profit", F.breakEven(134, 150, []).amount, 16, 0);
  const sh = F.jewelShare(500, 100, [300, 100]);
  near("LED-5 shares by gem value", sh[0], 300, 1e-9);
  near("LED-5 shares sum to the net", sh[0] + sh[1], 400, 1e-9);
  const c = { fees: { base: { 3: 200, 4: 250 }, periodDays: 4 }, difficulty: { levels: { Standard: { associationFee: 1 }, Tight: { associationFee: 1.5 }, Relaxed: { associationFee: 0.5 } } } };
  near("LED-6 L3 Standard dues per day", F.dues(c, 3, "Standard").perDay, 50, 0);
  near("LED-6 L3 Tight dues per day", F.dues(c, 3, "Tight").perDay, 75, 0);
  near("LED-6 L4 Relaxed fee", F.dues(c, 4, "Relaxed").fee, 125, 0);
  near("LED-6 no fee where the ladder has none", F.dues(c, 2, "Tight").perDay, 0, 0);
  const d = F.dayNet([{ day: 5, paid: 100 }, { day: 5, sold: 160 }], 75);
  near("LED-6 day net 60 on Tight is short by 15", d.rows[0].short, 15, 0);
  near("LED-10 running total", F.dayNet([{ day: 1, paid: 134 }, { day: 2, sold: 200 }, { day: 3, sold: 30 }], 0).rows[2].total, 96, 0);
  // LED-19 (03 Currencies and starting money, c:145542250): 250 x 2 / 1 / 0.8 from the shipped data
  near("LED-19 starting money Relaxed", F.startMoney(AL.calc, "Relaxed"), 500, 0);
  near("LED-19 starting money Standard", F.startMoney(AL.calc, "Standard"), 250, 0);
  near("LED-19 starting money Tight", F.startMoney(AL.calc, "Tight"), 200, 0);
  near("LED-19 unknown difficulty takes Standard", F.startMoney(AL.calc, "Nope"), 250, 0);
  near("LED-24 reserve 500 gives no bonus", F.reserveBonus(AL.reserve, 500).bonus, 0, 0);
  near("LED-24 reserve next step at 2000", F.reserveBonus(AL.reserve, 500).next, 2000, 0);
  near("LED-24 reserve 2000 gives +5", F.reserveBonus(AL.reserve, 2000).bonus, 5, 0);
  near("LED-24 reserve 1999 still +0", F.reserveBonus(AL.reserve, 1999).bonus, 0, 0);
  near("LED-24 reserve 8000 gives +10", F.reserveBonus(AL.reserve, 8000).bonus, 10, 0);
  near("LED-24 reserve cap +25", F.reserveBonus(AL.reserve, 600000).bonus, 25, 0);
  near("LED-24 reserve start 500", AL.reserve.start, 500, 0);
  near("LED-6 average spans quiet days", F.dayNet([{ day: 1, sold: 100 }, { day: 4, sold: 100 }], 50).avg, 50, 0);
}

// REV-1 one rough-value function: a mineral page's reference piece and a Ledger piece go through pieceRough, which is
// roughValue on the same numbers; stoneOf's expected pieces call roughValue too (w13 / dF form = weight / damage form)
{
  const MINS0 = Object.fromEntries(AL.minerals.map((m) => [m.id, m])), rut = AL.minerals.find((m) => m.name === "Rutile");
  const fine = AL.calc.qualities.find((q) => q.id === "Fine").trade;
  near("REV-1 Rutile 60 g Fine page = ledger", F.pieceRough(AL.calc, rut, { weight: 60, quality: "Fine", purity: 0.98, damage: 0.05 }),
    F.roughValue(AL.calc, { weight: 60, price: rut.price, purity: 0.98, damage: 0.05, trade: fine }), 1e-9);
  const k = AL.calc.ore, dF = Math.max(0.3, Math.pow(0.95, k.OreValueDamageExponent) + 0.2 * Math.pow(1 - 0.05 * 3.3333, 2));
  near("REV-1 expected-piece form", F.roughValue(AL.calc, { w13: Math.pow(17, k.OreValueGrowthFactor), dF, price: rut.price, trade: 1 }),
    F.pieceRough(AL.calc, Object.assign({}, rut, { qualityEnabled: false }), { weight: 17, damage: 0.05 }), 1e-9);
  void MINS0;
}

// REV-13 jewellery value, 02 worked example: gems 500 + 400 + 300 -> 983; with a Gold base (+300) -> 1,283
near("jewellery 500+400+300", F.jewelryValue(AL.calc, [500, 400, 300]), 983, 0);
near("jewellery + Gold", F.jewelryValue(AL.calc, [500, 400, 300], "JewelryMaterial_Gold"), 1283, 0);
near("jewellery one gem + Iron", F.jewelryValue(AL.calc, [700], "JewelryMaterial_Iron"), 800, 0);
// D-088, 04 "Modifier stacking" step 3: a group with no stackable modifier keeps only its largest (select-max); groups multiply
const relicNS = [{ op: "Multiply", value: 1.07, selectMax: true }, { op: "Multiply", value: 1.03, selectMax: true }];
near("relic select-max keeps x1.07", F.stackGroups(std, [{ mods: relicNS }]).value, 1.07);
near("relic stackable adds excess", F.stackGroups(std, [{ mods: relicNS.map((m) => Object.assign({}, m, { stackable: true })) }]).value, 1.10);
near("talent x1.05 x relic x1.07 groups multiply", F.stackGroups(std, [{ mods: [{ op: "Multiply", value: 1.05, stackable: true }] }, { mods: relicNS }]).value, 1.05 * 1.07);
near("stack = one stackable group", F.stack(std, relicNS).value, F.stackGroups(std, [{ mods: relicNS.map((m) => Object.assign({}, m, { stackable: true })) }]).value);
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
