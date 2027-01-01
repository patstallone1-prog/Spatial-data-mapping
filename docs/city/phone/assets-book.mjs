// What you own, for the phone's Finances: every valuable thing you own with what it is worth now, what you paid,
// what it costs to keep a year (and how much of that is tax), and how its value is moving.
// Pure, from your status (world.mjs cmd_status) and the rules: tests/city_phone_assets.test.mjs.
//
// Only what the city really charges is counted as upkeep: a car's registration and licence fee
// (rules taxes.vehicle) and its fuel at the use rules.json phone.car_km_month assumes; a home's
// property tax (taxes.property) or its rent; a business's wages and rent from its last week.

import { carOf } from "../cars.mjs";
import { fuelPrice, propertyTax, vehicleFees } from "../core.mjs";
import { homePrices, neighbourhoodAt } from "../market.mjs";

const YEAR = 365 * 86_400_000;
const P = (R) => R.phone || {};

//: A car's share of its new price at ``age`` years (rules vehicles.used_share_by_age, between its
//: points in a straight line; past the last, the last).
export function usedShare(R, age) {
  const t = R.vehicles?.used_share_by_age || [[0, 1]];
  if (age <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i += 1) {
    const [a0, s0] = t[i - 1], [a1, s1] = t[i];
    if (age <= a1) return s0 + (s1 - s0) * (age - a0) / (a1 - a0);
  }
  return t[t.length - 1][1];
}

//: Which car it is: its own row of the table where it has a number (``shade``), else its kind's.
const specOf = (R, attrs) => (Number.isFinite(attrs?.shade) ? carOf(R, attrs.model, attrs.shade) : null) || R.vehicles?.models?.[attrs?.model];
//: What a car would sell for now: its model's new price at its age, less for more than the usual
//: kilometres a year (and more for fewer), and less for damage (attrs.condition, 0-100).
export function carValue(R, attrs, year) {
  const spec = specOf(R, attrs);
  if (!spec) return Math.max(0, Math.round(attrs?.value || 0));
  const age = Math.max(0, (year ?? attrs.year ?? 0) - (attrs.year ?? year ?? 0));
  const usual = (P(R).car_km_year ?? 14000) * Math.max(0.5, age);
  const km = attrs.odometer_km ?? usual;
  // (A car barely driven is worth a little more for its age, never more than new.)
  const miles = Math.max(0.75, Math.min(age >= 1 ? 1.05 : 1, 1 - (km - usual) / usual * 0.12));
  const cond = Number.isFinite(attrs.condition) ? Math.max(0.2, Math.min(1, attrs.condition / 100)) : 1;
  return Math.max(0, Math.round(spec.price * usedShare(R, age) * miles * cond));
}

//: Every asset of yours: [{id, kind, name, under, details: [[label, text]], value, paid, upkeep,
//: tax, change, changeShare, where}] -- ``upkeep`` and ``tax`` a year, ``change`` the value's
//: movement over the next year (negative: losing value). ``ctx``: {chain, year, laws, now}.
export function assetBook(R, st, { chain = ["city:san-francisco"], year = 2026, laws = {}, now = 0 } = {}) {
  const out = [];
  const fuel = fuelPrice(R, chain, laws);
  for (const a of st.vehicles || []) {
    const spec = specOf(R, a.attrs) || {};
    const value = carValue(R, a.attrs, year), next = carValue(R, { ...a.attrs, year: (a.attrs?.year ?? year) - 1, odometer_km: (a.attrs?.odometer_km ?? 0) + (P(R).car_km_year ?? 14000) }, year);
    const fees = vehicleFees(R, value);
    const km = P(R).car_km_year ?? 14000;
    const energy = spec.fuel === "electric" ? Math.round(km / 100 * (spec.kwh_per_100km || 15) * fuel.electric_per_kwh) : Math.round(km / 100 * (spec.l_per_100km || 7) * fuel.per_litre);
    out.push({ id: a.id, kind: "vehicle", name: spec.name || "Vehicle", under: a.attrs?.plate || "",
      details: [["Plate", a.attrs?.plate || "—"], ["Year", String(a.attrs?.year ?? "—")], ["Driven", `${Math.round(a.attrs?.odometer_km || 0).toLocaleString()} km`], ["Fuel", spec.fuel === "electric" ? "electric" : `${Math.round(a.attrs?.fuel_l ?? 0)} L in the tank`],
        ["Seats", String(spec.seats || "—")], ["Where", a.custody === "impounded" ? "impounded" : a.custody !== "owner" ? `with someone else (${a.custody})` : "yours"]],
      value, paid: Math.round(a.attrs?.paid ?? a.attrs?.value ?? spec.price ?? 0), upkeep: fees.total + energy, tax: fees.license, upkeepParts: [["Registration and licence fee", fees.total], [spec.fuel === "electric" ? "Charging" : "Fuel", energy]],
      change: next - value, changeShare: value ? (next - value) / value : 0, at: Number.isFinite(a.attrs?.x) ? { x: a.attrs.x, z: a.attrs.z } : null });
  }
  for (const a of st.homes || []) {
    const at = a.attrs || {}, paid = Math.round(at.assessed || 0);
    let value = paid;
    if (at.sqft > 0 && Number.isFinite(at.lon) && Number.isFinite(at.lat) && R.housing) {
      const hood = neighbourhoodAt(R, at.lon, at.lat, at.county || null);
      const prices = homePrices(R, { id: String(a.id).replace(/^home:/, ""), sqft: at.sqft, type: at.type || "apartment" }, hood);
      if (prices.sale > 0) value = R.money ? R.money(prices.sale) : prices.sale * 100;
    }
    const growth = P(R).home_growth_year ?? 0.04;
    // Proposition 13: the tax is on the price paid, raised at most 2% a year.
    const tax = propertyTax(R, chain, paid).total;
    out.push({ id: a.id, kind: "home", name: at.label ? `Home ${at.label}` : "Home", under: at.address || "",
      details: [["Address", `${at.address || "—"}${at.label ? ` ${at.label}` : ""}`], ["Size", at.sqft ? `${at.sqft.toLocaleString()} sq ft` : "—"], ["Bedrooms", at.beds ? String(at.beds) : "studio"], ["Kind", at.type === "single_family" ? "a house" : "a flat"],
        ["Assessed (Prop 13)", null]],
      value, paid, upkeep: tax, tax, upkeepParts: [["Property tax", tax]], change: Math.round(value * growth), changeShare: growth,
      at: Number.isFinite(at.x) ? { x: at.x, z: at.z } : null });
    out[out.length - 1].details[4][1] = paid;
  }
  for (const a of st.properties || []) {
    const at = a.attrs || {}, paid = Math.round(at.assessed || at.value || 0), growth = P(R).building_growth_year ?? 0.03;
    const tax = propertyTax(R, chain, paid).total;
    out.push({ id: a.id, kind: "building", name: at.name || "Building", under: at.address || "", details: [["Use", at.use || "—"], ["Floors", String(at.floors || "—")], ["Floor area", at.area ? `${Math.round(at.area)} m²` : "—"]],
      value: Math.round(paid * Math.pow(1 + growth, Math.max(0, (now - (a.attrs?.bought ?? now)) / YEAR))), paid, upkeep: tax, tax, upkeepParts: [["Property tax", tax]], change: Math.round(paid * growth), changeShare: growth, at: null });
  }
  for (const b of st.businesses || []) {
    const wk = b.week || null, cost = wk ? (wk.wages || 0) + (wk.rent || 0) + (wk.fees || 0) : 0;
    const profit = wk ? wk.profit || 0 : 0;
    out.push({ id: b.id, kind: "business", name: b.name, under: R.stores?.kinds?.[b.kind]?.name || b.kind || "",
      details: [["Till", b.balance || 0], ["Staff", String((b.staff || []).length)], ["Reputation", `${Math.round(b.reputation ?? 0)} of 100`], ["Last week", wk ? `sales ${wk.sales || 0}` : "first week not closed yet"]],
      value: Math.max(0, Math.round(b.balance || 0)), paid: Math.round(b.bought?.price || 0), upkeep: Math.round(cost * 52), tax: 0, upkeepParts: wk ? [["Wages", Math.round((wk.wages || 0) * 52)], ["Rent", Math.round((wk.rent || 0) * 52)], ["Fees", Math.round((wk.fees || 0) * 52)]] : [],
      change: Math.round(profit * 52), changeShare: b.balance ? profit * 52 / b.balance : 0, at: b.place ? { x: b.place.x, z: b.place.z } : null });
  }
  // Goods of value in the bag (worth at least rules phone.goods_min): a tool, a watch, a bicycle.
  const min = R.money ? R.money(P(R).goods_min ?? 50) : 5000;
  for (const [id, n] of Object.entries(st.inventory || {})) {
    const it = R.items?.[id];
    if (!it || it.service || it.parcel || !(it.price * n >= min)) continue;
    const life = P(R).goods_life_years ?? 6;
    out.push({ id: `goods:${id}`, kind: "goods", name: `${n > 1 ? `${n} × ` : ""}${it.name}`, under: it.tool ? "a tool" : it.wear ? "worn" : "", sku: id,
      details: [["Weight", `${it.kg ?? "—"} kg`], ["Bought for", it.price * n]], value: Math.round(it.price * n * 0.6), paid: it.price * n, upkeep: 0, tax: 0, upkeepParts: [],
      change: -Math.round(it.price * n * 0.6 / life), changeShare: -1 / life, at: null });
  }
  out.sort((a, b) => b.value - a.value);
  return out;
}
