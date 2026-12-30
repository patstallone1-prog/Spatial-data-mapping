// Where a long run is, said in its log: every minute the functions it is in and how full its memory is, so that a run which
// dies for want of memory has named the step (an export died once after 36 minutes and named nothing: docs/184).
//
//   import { sayWhere } from "./where.mjs"; sayWhere(60);          // every so many seconds
//
// A thread beside the run asks it, by the inspector and with no port open: a timer of its own would not be heard in one long step.
import { Worker, isMainThread, workerData } from "node:worker_threads";
import { getHeapStatistics } from "node:v8";

export function sayWhere(everyS = 60) {
  const w = new Worker(new URL(import.meta.url), { workerData: { kerbsideWhere: true, everyS, limit: getHeapStatistics().heap_size_limit }, resourceLimits: { maxOldGenerationSizeMb: 64 } });
  w.on("error", (e) => console.warn("where: not said", e?.message)); w.unref();
  return () => w.terminate();
}

if (!isMainThread && workerData?.kerbsideWhere) {
  const { Session } = await import("node:inspector/promises"), { writeSync } = await import("node:fs");
  const s = new Session(), from = Date.now(); s.connectToMainThread();
  const ask = async () => {
    const { usedSize } = await s.post("Runtime.getHeapUsage");
    let frames = [];
    const paused = new Promise((ok) => { s.once("Debugger.paused", ({ params }) => ok(params.callFrames)); });
    await s.post("Debugger.enable");
    try {
      await s.post("Debugger.pause");
      // (Waiting on a file there is nothing to stop at.)
      frames = await Promise.race([paused, new Promise((ok) => setTimeout(ok, 3000, []))]);
    } finally { await s.post("Debugger.disable"); }
    const names = [...new Set(frames.map((f) => f.functionName).filter(Boolean))];
    writeSync(1, `where: ${Math.round((Date.now() - from) / 1000)} s, heap ${Math.round(usedSize / 1048576)} of ${Math.round(workerData.limit / 1048576)} MB, ${(process.memoryUsage.rss() / 1e9).toFixed(1)} GB held, in ${names.length > 6 ? [...names.slice(0, 3), "...", ...names.slice(-3)].join(" < ") : names.join(" < ") || "nothing (waiting)"}\n`);
  };
  let busy = false;
  setInterval(async () => { if (busy) return; busy = true; try { await ask(); } catch (e) { writeSync(1, `where: ${e.message}\n`); } busy = false; }, workerData.everyS * 1000);
}
