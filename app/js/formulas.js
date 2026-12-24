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
    const cls = attr.stackClass || "standard";
    let sum = attr.base || 0, P = 1, excess = 0, prodLow = 1;
    for (const m of mods) {
      if (m.op === "Add" || m.op === "Subtract") {
        const v = m.op === "Add" ? m.value : -m.value;
        if (cls === "chance" && v > 0) P *= Math.max(0, 1 - (adornment ? softCap(v) : v));
        else sum += v;
      } else if (m.op === "Multiply" || m.op === "Divide") {
        let f = m.op === "Multiply" ? Math.max(m.value, 0) : (m.value ? 1 / m.value : 1);
        if (!isFinite(f) || f <= 0) continue;
        if (cls === "reduction" && adornment) {
          const r = 1 - f;
          if (r > 0) f = 1 - softCap(r);
        }
        if (f >= 1) excess += f - 1; else prodLow *= f;
      }
    }
    if (P !== 1) sum = Math.min(1 - (1 - sum) * P, 0.99999994);
    const factor = (1 + excess) * prodLow;
    let value = sum * factor;
    if (attr.max != null) value = Math.min(value, attr.max);
    if (attr.min != null) value = Math.max(value, attr.min);
    return { value, additive: sum, factor };
  }

  // 03_shop.md "Shop attraction and display cabinets": unit attraction = round(12 ln(1 + value/100)) (ln likely)
  function allure(value) { return Math.floor(Math.min(Math.max(12 * Math.log(1 + Math.max(value, 0) / 100), 0), 2147483647) + 0.5); }

  const api = { scaleEffect, scaleAdornment, delta, softCap, stack, allure };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ALF = api;
})(typeof window !== "undefined" ? window : globalThis);
