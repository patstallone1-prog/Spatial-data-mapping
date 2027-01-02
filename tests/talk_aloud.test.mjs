// What you can get somebody talking of is something they can say aloud (docs/232). In the picture tour of 2 January 2027 a woman asked about the
// weekend answered by a caption and not a sound: each subject is recorded in two or three voices, and the choice did not ask whose.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { clipFor, setScript, setVoices, voiceFor } from "../docs/city/npc-script.mjs";
import { Conversation } from "../docs/city/talk-run.mjs";

const file = (n) => JSON.parse(fs.readFileSync(new URL(`../docs/city/${n}`, import.meta.url), "utf8")), v = file("npc-voices.json");
setScript(file("npc-script.json")); setVoices({ ...v, packs: v.packs || v.parts.flatMap((n) => file(n).packs) });

test("whoever it is and whatever you pick of what is offered, the answer has a recording in their own voice, the same one for all they say", () => {
  let turns = 0, subjects = 0, heard = 0; const silent = [];
  for (let i = 0; i < 400; i += 1) {
    const who = { id: `p${i}`, name: "Lee Park", sex: i % 2 ? "male" : "female", age: 22 + (i * 7) % 60, role: "resident", temper: ["joker", "kind", "blunt", "shy"][i % 4] };
    const c = new Conversation({ who, ctx: { weather: ["clear", "fog", "rain"][i % 3], hour: 9 + (i % 12), seed: `s${i}` }, can: () => false }); const own = voiceFor(who).key; let first = i % 2 ? c.begin() : null;
    if (first && !clipFor(first.id, voiceFor(who))) silent.push(`first: ${first.text}`);
    for (let k = 0; k < 6 && !c.over; k += 1) {
      const all = c.options().filter((o) => !["leave", "go", "quiet", "help", "more", "back"].includes(o.id) && !["go", "help", "rob", "attack"].includes(o.does)); if (!all.length) break;
      const o = all.find((q) => q.does === "chat") || all[(i + k) % all.length], r = c.pick(o.id); if (!r) break;
      turns += 1; if (o.does === "chat") subjects += 1;
      // (And it is the one voice that is theirs: the subject goes by the person, never the person's voice by the subject.)
      assert.equal(voiceFor(who, r.line?.part).key, own, who.id); const clip = r.line && clipFor(r.line.id, voiceFor(who, r.line.part)); if (clip) { heard += 1; assert.equal(clip.voice, own, `${who.id} speaks with the voice of ${clip.voice}`); }
      for (const l of [r.line]) if (l && !clip) silent.push(`${o.word}: ${l.text}`);
    }
  }
  assert.ok(heard > 400); assert.ok(turns > 400 && subjects > 50, `${turns} turns, ${subjects} subjects`); assert.ok(silent.length < turns / 100, `${silent.length} of ${turns} answers nobody hears: ${silent.slice(0, 5).join(" | ")}`);
  // (Four answers to an insult are left. The 18 words a talk is closed with, "That's all I've got.", are in nobody's voice yet: script "leave.done".)
});
