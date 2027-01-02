# 233. A fault in one part does not stop the city

On 2 January 2027 the city stood still in three picture runs: the clock, the people, the cars. The helper's step threw every time, `/health` said
`ok: true`, and its words went to `/dev/null`, where Unreal sends them. (The cause was a test tree on a second Mac with files of two versions in
it. No release had it. A player would have seen the same with no word why.)

- **Stages** (`server/live/parts.mjs`, `sim.mjs` `step`). Who is about, buses, people, cars, you, nothing in another's place, what you are told,
  home, basketball. One that throws is noted and what it had last stands in, so the clock and the others go on. One `try` around a stage,
  none around a person. Tests that drive `LiveCity` alone have no guard: there a fault is thrown as before.
- **Put out.** Whose fault it was is read from the error: the part it names, or the part's own file nearest the top of its stack. Three times in five
  seconds and that part is put out for the session (`PARTS`: racing, the inventory, bicycles, the police ...). In its place stands one that has
  nothing and answers that it has stopped. The player is told once: "Racing stopped working. Quit and start the game again to bring it back."
- **The log.** `helper.log` beside the save: each different fault once, with six places in the code and no path of the Mac; 256 KB, then it
  becomes `helper.log.before`. A promise nobody waited for no longer ends the helper.
- **`/health`**: `ok` is false when no whole step was done for five seconds; `step_ago_s`, `faults`, `last_error`, `off`.

`tests/live_parts.test.mjs`: a start as the game makes it and a quarter of an hour by the city's clock, in which clock, people and cars must
go; each part out in turn; the city's own fault.
