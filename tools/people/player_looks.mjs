// player_looks.mjs: the nine looks a player could have until 1.2.0 (humans.json) as people of the editor's own sliders, for who chose one.
// Writes KerbsideLooks.inl: a name and its player.json each (docs/219-player.md). Needs Humanoit's source beside the work folder.
import { readFileSync, writeFileSync } from "node:fs";
const P = process.env.KERBSIDE_PLAYER || "/Volumes/HP P700 1/Kerbside/playtest-0101/person", here = new URL(".", import.meta.url);
const book = JSON.parse(readFileSync(new URL("player.json", here), "utf8")), humans = JSON.parse(readFileSync(new URL("humans.json", here), "utf8"));
const catalog = readFileSync(`${P}/humanoit/src/src/head/catalog.js`, "utf8");
const faces = Object.fromEntries([...catalog.matchAll(/^ {2}(\w+):\{label:'[^']*',values:(\{[^}]*\})/gm)].map(([, n, v]) => [n, Function(`return ${v}`)()]));
const PIECES = { tourTee: "Tee", longTee: "LongSleeve", knitCrew: "Sweater", hoodie: "Hoodie", cargo: "Jeans", highTops: "HighTops", boots: "Boots", plaidDress: "SummerDress", slipDress: "SummerDress" };
const HAIR = { crop: (h) => (h.lift > 10 ? "Quiff" : "Crop"), curls: () => "Coils", bob: () => "Bob", ponytail: () => "Ponytail", bun: () => "Bun", layers: () => "Layers", waves: () => "Waves", straight: () => "Straight", braid: () => "Braid" };
const rows = [];
for (const name of ["female_01", "female_02", "female_03", "female_04", "female_05", "male_01", "male_02", "male_03", "male_04"]) {
  const who = humans.find((h) => h.name === name), sex = name.split("_")[0], base = book.bases[sex].set, values = {};
  for (const [k, v] of Object.entries(faces[who.face] || {})) values[`face.${k}`] = v;
  Object.assign(values, who.set);
  const shape = {};
  for (const [slider, by] of Object.entries(book.shapes)) {
    if (slider === "Aged") continue;
    const [id, size] = Object.entries(by)[0], v = Math.max(-1, Math.min(1, ((values[id] ?? 0) - (base[id] ?? 0)) / (id.startsWith("face.") ? size * book.reach : size)));
    if (Math.abs(v) >= 0.02) shape[slider] = Number(v.toFixed(2));
  }
  const old = { v: 2, look: name, name: "", sex, skin: who.look.skin, age: who.look.age ? 66 : 30, hair: HAIR[who.hair.family](who.hair), hairColour: who.hair.color, height: who.set["body.0"], shape };
  for (const [piece, colour] of who.wears) {
    const is = PIECES[piece], place = ["HighTops", "Boots"].includes(is) ? "shoes" : is === "Jeans" ? "bottom" : "top";
    old[place] = is; if (colour) old[`${place}Colour`] = colour;
  }
  rows.push(`    { TEXT("${name}"), TEXT("${JSON.stringify(old).replaceAll('"', '\\"')}") },`);
}
writeFileSync(process.env.KERBSIDE_LOOKS || new URL("../../unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Private/KerbsideLooks.inl", here), `// Made by tools/people/player_looks.mjs: the nine looks of 1.2.0 as people of the editor (KerbsidePerson.cpp).\n${rows.join("\n")}\n`);
console.log(rows.length, Object.keys(faces).join(" "));
