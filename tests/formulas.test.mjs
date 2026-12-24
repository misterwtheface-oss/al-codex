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

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
