// The city's rules and its record of places, read from the files beside this one: nothing of the online
// server's (its addresses and its public key are http.mjs's), so that the helper inside the packed Unreal game
// (tools/unreal/bundle_helper.mjs) carries the city and none of that.
import { readFileSync } from "node:fs";

import { loadRules } from "../../docs/city/core.mjs";
import { setScript } from "../../docs/city/npc-script.mjs";
import { attachBlocks } from "../../docs/city/blocks.mjs";
import { attachNeighbourhoods } from "../../docs/city/neighbourhoods.mjs";
import { attachRealHours } from "../../docs/city/opening-hours.mjs";
import { Canon } from "./canon.mjs";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

export function loadCity() {
  const R = loadRules(json("../../docs/city/rules.json"));
  // (The words the city's people text with, and the replies you may pick: docs/163.)
  setScript(json("../../docs/city/npc-script.json"));
  // (The businesses' real opening hours: the record is read here, never written.)
  attachRealHours(R, json("../../docs/city/opening-hours.json"));
  // (And each census tract's people: the households the server resolves must be the page's.)
  attachNeighbourhoods(R, json("../../docs/city/neighbourhoods.json"));
  attachBlocks(R, json("../../docs/city/blocks.json"));
  const canon=new Canon(json("./canon/marina.json"),R);canon.atms=new Map(json("../../docs/city/atms.json").atms.map((a)=>[a.id,a]));canon.interiorEnvelopes=new Map(Object.entries(json("./canon/interiors.json").buildings));return {R,canon};
}
