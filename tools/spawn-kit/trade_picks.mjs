// What is taken from the owner's Spawn town for Kerbside's shops (trades.mjs write; docs/178): name -> where it is in that
// town's rooms. ``from``: [trade, plan, path], a path of the names things are drawn by, ``name#n`` for the nth so named;
// ``over``: the room it is drawn for, for a run of another length; ``not``: parts left out (names); ``keep``: [x0, x1], only what
// is drawn between; ``face``: which way its front is. Three plans are three finishes.
const each = (name, trade, path, more = {}) => Object.fromEntries([0, 1, 2].map((v) => [`${name}-${v}`, { from: [trade, v, path], ...more }]));
export const PICKS = {
  // (A plant in its pot, drawn by the town's own hand on its own.)
  "plant-0": { plant: [0, 1.65] }, "plant-1": { plant: [1, 1.35] }, "plant-2": { plant: [2, 1.9] },
  // Floors: [our surface, its repeat (m), colour, roughness].
  "floor-oak": { floor: ["oak", 1.6, "#a9794a", 0.45] }, "floor-walnut": { floor: ["walnut", 1.5, "#6d452c", 0.4] }, "floor-stone": { floor: ["stone", 1.2, "#e6e0d6", 0.3] }, "floor-slate": { floor: ["stone", 1.6, "#8b8f92", 0.4] }, "floor-rubber": { floor: ["stone", 0.9, "#3b3d40", 0.8] },
  // Hair: a station with its mirror and chair, the basins, the dryer, the desk, what is for sale, where one waits.
  ...each("salon-station", "salon", "~station"), ...each("barber-station", "barber", "~station"),
  ...each("salon-wash", "salon", "b#2/rinse"), "barber-wash-0": { from: ["barber", 0, "b#2/rinse"] }, "barber-wash-1": { from: ["barber", 1, "b#2/rinse"] },
  "salon-towels-0": { from: ["salon", 0, "b#2/b"] }, "salon-towels-1": { from: ["salon", 1, "b#2/b"] },
  "salon-dryer-0": { from: ["salon", 1, "dryrun/dryer"] }, "salon-dryer-1": { from: ["salon", 0, "~dryer"] },
  ...each("salon-desk", "salon", "desk"), ...each("barber-desk", "barber", "desk"), ...each("salon-retail", "salon", "retail"), "barber-retail-0": { from: ["barber", 0, "retail"] },
  ...each("salon-wait", "salon", "seat"), ...each("barber-wait", "barber", "seat"), "barber-pole": { from: ["barber", 0, "plinth"] },
  // Washing: the machines, the folding table and its baskets, the cleaner's rails and counter.
  washer: { appliance: 0 }, "dryer": { appliance: 1 }, ...each("wash-table", "laundry", "table", { over: { width: 11, depth: 13 } }), "wash-cart": { from: ["laundry", 0, "b#1"] }, "wash-vendor-0": { from: ["laundry", 0, "vendor"] }, "wash-vendor-1": { from: ["laundry", 1, "vendor"] },
  "clean-rail-0": { from: ["cleaners", 0, "rail#1"], over: { width: 9.5, depth: 13 } }, "clean-rail-1": { from: ["cleaners", 1, "rail#1"] }, "clean-rail-2": { from: ["cleaners", 2, "rail#0"], over: { width: 12, depth: 14 } },
  ...each("clean-desk", "cleaners", "desk", { over: { width: 11, depth: 13 } }), "clean-press": { from: ["cleaners", 0, "press"] }, "clean-steamer": { from: ["cleaners", 0, "steamer"] }, "clean-stock": { from: ["cleaners", 0, "stock"] },
  // A bank's hall.
  ...each("bank-tellers", "bank", "hall/strongroom/tellers"), ...each("bank-lounge", "bank", "~lounge"), ...each("bank-write", "bank", "~write"),
  // A clinic's front: its desk, chairs, and what an examination room holds.
  ...each("clinic-desk", "clinic", "b#0"), "clinic-chair-0": { from: ["clinic", 0, "sign/for#0"] }, "clinic-chair-1": { from: ["clinic", 1, "sign/for#0"] },
  "clinic-bed": { from: ["clinic", 0, "~bed"] }, "clinic-cart": { from: ["clinic", 0, "~cart"] }, "clinic-cabinet": { from: ["clinic", 0, "for#1/drawer"] }, "clinic-table": { from: ["clinic", 0, "b#1"] },
  // An office, and an hotel's lobby: seen through their glass.
  ...each("office-desk", "office", "reception"), ...each("office-lounge", "office", "lounge"), "office-work": { from: ["office", 1, "~work"] }, "office-copier": { from: ["office", 1, "~copy"] }, "office-kitchen": { from: ["office", 0, "mill"] },
  ...each("hotel-desk", "hotel", "reception"), ...each("hotel-lounge", "hotel", "salon"), "hotel-hearth-0": { from: ["hotel", 0, "hearth"] }, "hotel-piano": { from: ["hotel", 0, "piano"] }, "hotel-lift": { from: ["hotel", 0, "lift"] }, "hotel-lamp": { from: ["hotel", 0, "pole"] },
  ...each("motel-desk", "motel", "reception"), ...each("motel-lounge", "motel", "salon"), "motel-breakfast": { from: ["motel", 0, "breakfast"] },
  // Cars and bicycles.
  "car-stage-0": { from: ["dealer", 0, "for#0"], not: ["auto"] }, "car-stage-1": { from: ["dealer", 1, "for#1"], not: ["auto"] }, "car-lift": { from: ["dealer", 1, "for#0"], not: ["auto"] }, "car-tools": { from: ["dealer", 1, "tools"] },
  ...each("car-booth", "dealer", "booth"), ...each("car-gallery", "dealer", "gallery"), "car-lounge": { from: ["dealer", 0, "lounge"] },
  ...Object.fromEntries([0, 1, 2, 3, 4].map((n) => [`bike-${n}`, { from: ["cycle", 1, `roadster#${n}`] }])), ...each("bike-hire", "cycle", "hire"), ...each("bike-shop", "cycle", "shop"), "bike-kit-0": { from: ["cycle", 1, "outfitter#0"] }, "bike-kit-1": { from: ["cycle", 1, "outfitter#1"] },
  // Exercise.
  "gym-rack-0": { from: ["gym", 0, "~rack"] }, "gym-rack-2": { from: ["gym", 2, "~rack"] }, "gym-bench-0": { from: ["gym", 0, "~bench"] }, "gym-bench-2": { from: ["gym", 2, "~bench"] }, "gym-treadmill": { from: ["gym", 0, "cardio/b#0"] }, "gym-bells-0": { from: ["gym", 0, "bells"], over: { width: 12, depth: 14.5 } }, "gym-bells-2": { from: ["gym", 2, "bells"], over: { width: 12, depth: 14 } },
  "gym-bags": { from: ["gym", 1, "bags"], over: { width: 8, depth: 15.4, plan: 1 } }, "gym-ring": { from: ["gym", 1, "ring"] }, "gym-cables": { from: ["gym", 2, "cables"] }, "gym-boxes": { from: ["gym", 0, "boxes"] },
  ...each("gym-desk", "gym", "~checkin"), ...each("gym-lockers", "gym", "~lockers"), "gym-water": { from: ["gym", 0, "~hydration"] },
  ...each("studio-desk", "studio", "~checkin"), "studio-mat-0": { from: ["studio", 1, "row/mat#1"] }, "studio-mat-1": { from: ["studio", 1, "row#1/mat#0"] }, "studio-mat-2": { from: ["studio", 1, "row/mat#3"] }, "studio-reformer-0": { from: ["studio", 0, "~reformer"] }, "studio-reformer-1": { from: ["studio", 1, "~reformer"] }, "studio-props": { from: ["studio", 1, "props"] }, "studio-mirror": { from: ["studio", 2, "mirror#1"] },
  // A bar: the counter with its back bar at two lengths, a booth, the stools, the table, the stage.
  ...each("bar-counter", "bar", "floor", { over: { width: 10, depth: 14 } }), ...each("bar-counter-short", "bar", "floor", { over: { width: 7.2, depth: 13 } }),
  "bar-pool": { from: ["bar", 0, "for#0"] }, "bar-stage": { from: ["bar", 1, "b#1"] },
};
for (const [v, b] of [[0, "b#0"], [1, "b#0"], [2, "b#1"]]) PICKS[`bar-booth-${v}`] = { from: ["bar", v, b], over: { width: 12, depth: 8.2, ...(v === 2 ? { depth: 7.7 } : {}) } };
