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

  /* 01_ores.md "Ore value (intrinsic value)": CalculateIntrinsicOreValue (FUN_1457ddb40), what the rough stone sells for.
     o = {weight (voxels of the major mineral), price, purity, damage, trade, corrupted, quickened} */
  function oreValue(c, o) {
    const k = c.ore, w = Math.max(0, o.weight);
    if (!w) return 0;
    const base = Math.pow(w, k.OreValueGrowthFactor) * o.price;
    let imp = 1 - o.purity; if (Math.round(imp * 100) === 0) imp = 0;
    let d = o.damage || 0; if (Math.round(d * 100) === 0) d = 0;
    const purityF = base > 0 ? Math.pow(1 - imp, k.OreValuePurityExponent) : 0;
    const damageF = Math.max(0.3, Math.pow(1 - d, k.OreValueDamageExponent) + 0.2 * Math.pow(Math.max(0, 1 - d * 3.3333), 2));
    const corruptF = Math.max(0.3, Math.pow(1 - (o.corrupted || 0), k.OreValueCorruptedExponent));
    const quickF = 1 + (o.quickened || 0) * k.OreValueAnomalyVariantAddendFactor;
    return base * purityF * damageF * o.trade * corruptF * quickF;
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

  const api = { scaleEffect, scaleAdornment, delta, softCap, stack, allure, curve, rank, oreValue, gem, breakEvenKeep };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ALF = api;
})(typeof window !== "undefined" ? window : globalThis);
