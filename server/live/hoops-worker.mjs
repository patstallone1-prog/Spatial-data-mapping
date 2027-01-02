// The basketball in a thread of its own (hoops.mjs starts it): Unreal's packets in, each answered at once
// (hoops-host.mjs). On this machine alone.
import { createSocket } from "node:dgram";
import { readFileSync } from "node:fs";
import { parentPort, workerData } from "node:worker_threads";

import { readMotion } from "../../docs/city/hoops/motion.mjs";
import { HoopsHost, readAsk } from "./hoops-host.mjs";

const at = new URL("../../docs/city/models/hoops/", import.meta.url), bin = readFileSync(new URL("motion.bin", at));
const M = readMotion(JSON.parse(readFileSync(new URL("motion.json", at), "utf8")), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));
const host = new HoopsHost({ M, courts: workerData.courts }), socket = createSocket("udp4");
let said = 0;
socket.on("message", (buf, from) => {
  const A = readAsk(buf); if (!A || from.address !== "127.0.0.1") return;
  try { for (const p of host.frame(A)) socket.send(p, from.port, from.address); } catch (e) { if (Date.now() - said > 5000) { said = Date.now(); parentPort.postMessage({ log: `kerbside basketball: ${e.stack}` }); } }
});
socket.on("error", (e) => parentPort.postMessage({ log: `kerbside basketball: ${e.message}`, port: null }));
socket.bind(workerData.port || 0, "127.0.0.1", () => { try { socket.setSendBufferSize(1 << 19); socket.setRecvBufferSize(1 << 18); } catch { /* (its own sizes do) */ } parentPort.postMessage({ port: socket.address().port }); });
parentPort.on("message", (m) => {
  if (m.clock) { host.clock = m.clock; host.rain = m.rain || 0; if (m.able) host.able = m.able; const ball = host.done(); if (ball) parentPort.postMessage({ ball }); }
  if (m.body) { let r; try { r = host.body(m.body); if (m.body.name === "you") host.k = m.body.k || 1; } catch (e) { r = { ok: false, error: e.message }; } parentPort.postMessage({ answer: m.n, r }); }
  if (m.state) parentPort.postMessage({ answer: m.n, r: host.state() });
});
