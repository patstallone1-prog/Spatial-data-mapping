// What each frame of the city does, how long each part of it takes, and whose turn it is
// (docs/157-even-frames.md).
//
// Drawing a frame is one long list of jobs: the sky, the shadows, the walker, the city's people,
// what streams in, the picture itself. Two things here, for the page's frame loop (module 27):
//
//   - **A watch on it.** ``mark(name)`` after each job says what it took. When a frame comes late
//     (``stop_ms``), the jobs of the frame before it are kept with the gap, so "it froze" has an
//     answer: which job, or none of them (the browser's own work, or a script outside the loop,
//     which the browser names itself in a long-animation-frame entry). ``kerbsideStops()`` tells.
//   - **Turns.** The jobs done every so many frames (the clock on the map, the photographs to
//     fetch, the hills round the Bay) used to go by the frame's number, so every sixtieth frame
//     had all of them at once. ``due(name, every)`` gives one of them a frame, and holds it back
//     from a frame that has already spent its time, a while at most.
//
// It makes nothing while it runs but when a frame has stopped. Pure but for the clock given it
// (tests/frame_work.test.mjs).

export const FRAME_WORK = Object.freeze({
  stop_ms: 100,       // a gap between frames longer than this is a stop
  budget_ms: 9,       // a turn is held back once a frame's jobs have taken this long
  late_share: 1,      // ... for this many times its own interval, then it goes whatever the frame
  kept: 60,           // stops kept, the latest
  named: 4,           // jobs named for a stop: the longest
});

export function createFrameWork({ now = () => performance.now(), F = FRAME_WORK } = {}) {
  const jobs = new Map();      // name -> {ms this frame, total, worst, times}
  const turns = new Map();     // name -> the frame it last had
  const stops = [];
  let frame = 0, started = 0, at = 0, granted = -1, resting = true;

  function job(name) {
    let j = jobs.get(name);
    if (!j) jobs.set(name, j = { ms: 0, total: 0, worst: 0, times: 0 });
    return j;
  }
  function noteStop(gap) {
    const parts = [];
    let own = 0;
    for (const [name, j] of jobs) { own += j.ms; if (j.ms >= 2) parts.push([name, Math.round(j.ms)]); }
    parts.sort((a, b) => b[1] - a[1]);
    stops.push({ frame, at: started, ms: Math.round(gap), jobs: parts.slice(0, F.named), outside: Math.max(0, Math.round(gap - own)), scripts: null });
    if (stops.length > F.kept) stops.shift();
  }
  return {
    //: A frame begins. ``rested``: the loop held frames back itself (nothing moved, a hidden tab),
    //: so the gap before this one says nothing.
    begin(rested = false) {
      const t = now();
      if (!resting && !rested && t - started > F.stop_ms) noteStop(t - started);
      for (const j of jobs.values()) j.ms = 0;
      frame += 1; started = at = t; resting = rested;
    },
    //: The job just done, by name: the time since the last mark is its.
    mark(name) {
      const t = now(), j = job(name), took = t - at;
      at = t; j.ms += took; j.total += took; j.times += 1;
      if (j.ms > j.worst) j.worst = j.ms;
    },
    //: Whether it is ``name``'s turn, once in ``every`` frames: one turn a frame, and none in a
    //: frame that has used up its time until it is as late again as it is often.
    due(name, every) {
      const last = turns.get(name), since = last === undefined ? Infinity : frame - last;
      if (since < every) return false;
      const late = last !== undefined && since >= every * (1 + F.late_share);
      if (!late && (granted === frame || (last !== undefined && now() - started > F.budget_ms))) return false;
      granted = frame; turns.set(name, frame);
      return true;
    },
    //: The loop is about to rest (a held picture, a hidden tab): the next gap is not a stop.
    rest() { resting = true; },
    //: What the browser itself says ran in a long frame (a PerformanceObserver's entries), put to
    //: the stop it belongs to. ``entries``: [{ startTime, duration, scripts }].
    explain(entries) {
      for (const e of entries) {
        const from = e.startTime, to = e.startTime + e.duration;
        for (let i = stops.length - 1; i >= 0; i -= 1) {
          const s = stops[i];
          if (s.at > to || s.at + s.ms < from) continue;
          s.scripts = (e.scripts || []).filter((c) => c.duration >= 5).sort((a, b) => b.duration - a.duration).slice(0, F.named)
            .map((c) => [`${c.sourceFunctionName || c.invoker || "script"} @${c.sourceCharPosition ?? ""}`, Math.round(c.duration)]);
          break;
        }
      }
    },
    stops: () => stops.slice(),
    //: The jobs by what they take: mean and worst (ms), dearest first.
    jobs: () => [...jobs].map(([name, j]) => ({ name, mean: +(j.total / Math.max(1, j.times)).toFixed(2), worst: +j.worst.toFixed(1), times: j.times })).sort((a, b) => b.mean - a.mean),
    //: The stops told by cause: the job that took most of each, or what was outside the loop.
    summary() {
      const by = {};
      for (const s of stops) {
        const top = s.jobs[0], outside = !top || top[1] < s.outside;
        const what = outside ? (s.scripts?.[0] ? `script: ${s.scripts[0][0]}` : "outside the frame's jobs") : top[0];
        const b = by[what] ||= { stops: 0, ms: 0, worst: 0 };
        b.stops += 1; b.ms += s.ms; b.worst = Math.max(b.worst, s.ms);
      }
      return { frames: frame, stops: stops.length, by };
    },
    get frame() { return frame; },
  };
}
