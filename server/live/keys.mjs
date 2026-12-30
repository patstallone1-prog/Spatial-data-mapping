// The keys of the game in Unreal, by what you are doing: read from the plugin's own list (KerbsideKeys.h, which the
// help card draws), so that the phone and the card can never say two things.
//   KEYS       [{when, key, does, reads: ["W", ...]}]      keyGroups()   [{when, rows: [{key, does}]}]
import { readFileSync } from "node:fs";

const HEADER = new URL("../../unreal/Plugins/KerbsideWorld/Source/KerbsideWorld/Public/KerbsideKeys.h", import.meta.url);
const T = String.raw`TEXT\("([^"]*)"\)`, ROW = new RegExp(String.raw`^\s*\{ ${T}, ${T}, ${T}, ${T} \},$`, "gm");
export const readKeys = (text) => [...text.matchAll(ROW)].map(([, when, key, does, reads]) => ({ when, key, does, reads: reads.split(" ").filter(Boolean) }));
export const KEYS = (() => { try { return readKeys(readFileSync(HEADER, "utf8")); } catch { return []; } })();
export function keyGroups(keys = KEYS) { const out = []; for (const { when, key, does } of keys) { let g = out.find((q) => q.when === when); if (!g) out.push(g = { when, rows: [] }); g.rows.push({ key, does }); } return out; }
