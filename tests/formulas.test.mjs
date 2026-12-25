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
near("ore Garnet", F.oreValue(C, { weight: 1000, price: 2, purity: 1000 / 1200, damage: 0.1, trade: 1.3 }), 9775, 1);
near("ore undamaged x1.2", F.oreValue(C, { weight: 10, price: 1, purity: 1, damage: 0, trade: 1 }) / Math.pow(10, 1.3), 1.2);
// 02 gem worked example: 60 g Rutile (1.3), 0.98, 5 %, Table Cut +0.3, Fine, score 90 -> ~1,037, power ~3.95
const g = F.gem(C, { weight: 60, price: 1.3, purity: 0.98, damage: 0.05, trade: 1.3, power: 1.1, addend: 0.3, score: 90 });
near("gem Rutile price", g.price, 1037, 3);
near("gem Rutile power", g.power, 3.95, 0.01);
near("break-even keep", F.breakEvenKeep(C, g.price / Math.pow(2, 1.3), g.price), 0.5);

// BUY-8 / D-029: expected trade at base odds = 1.20; Citrine Ore R1 at its own licence = cost 120 (120-144), value 259
globalThis.window = {};
require("../data/data.js");
const AL = globalThis.window.AL, MINS = Object.fromEntries(AL.minerals.map((m) => [m.id, m]));
near("expTrade base odds", F.expTrade(AL.calc, [0.277778, 0.277778, 0.277778, 0.111111, 0.055556, 0]), 1.2, 0.0001);
const atOwn = (o, l) => { const b = l.byLicence.find((x) => x[0] === l.licence); return b ? { cost: b[1], q: b[2] } : { cost: 1, q: o.quality }; };
const cit = AL.ores.find((o) => o.id === "Ore_R1_晶洞"), citS = F.stoneOf(AL.calc, cit, cit.soldBy[0], atOwn(cit, cit.soldBy[0]), MINS);
near("Citrine Ore R1 cost", Math.round(citS.costAvg), 120, 0);
near("Citrine Ore R1 cost max", Math.round(citS.costMax), 144, 0);
near("Citrine Ore R1 value", Math.round(citS.value), 259, 0);
// parity with the extract (build_codex.py soldBy[].atOwn) for every stone and line: within 1 coin (rounding)
let worst = 0, checked = 0;
for (const o of AL.ores) for (const l of o.soldBy) {
  if (!l.atOwn) continue;
  const r = F.stoneOf(AL.calc, o, l, atOwn(o, l), MINS);
  for (const [a, b] of [[r.value, l.atOwn.valueAvg], [r.costMin, l.atOwn.costMin], [r.costAvg, l.atOwn.costAvg], [r.costMax, l.atOwn.costMax]])
    if (b != null) worst = Math.max(worst, Math.abs(a - b));
  checked++;
}
near(`parity atOwn (${checked} lines), worst gap`, worst <= 1 ? 0 : worst, 0, 0);

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
