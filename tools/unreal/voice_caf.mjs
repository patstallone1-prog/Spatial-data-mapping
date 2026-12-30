// The recorded lines as a Mac can open them with nothing installed (docs/163): a pack's sound is Opus in the page's .webm,
// which only ffmpeg opens; the same Opus, not coded again, in Apple's own box (a .caf) is opened by /usr/bin/afconvert,
// which every Mac has (server/live/voices.mjs). ffmpeg takes it out of the .webm on the Mac where the game is packed, and
// cannot write this box itself.
//
//   packetsOf(ogg)    {packets, priming, frames}: an Ogg Opus file's packets, the samples before the sound begins, and
//                     how many there are of it (at 48,000 a second; ``frames`` null: not said)
//   cafOf(those)      the .caf's bytes
export const RATE = 48_000;

//: A packet's length in samples at 48,000 (RFC 6716, 3.1: the first byte's configuration and count of frames).
export function samplesIn(packet) {
  const c = packet[0] >> 3, one = c < 12 ? [480, 960, 1920, 2880][c & 3] : c < 16 ? [480, 960][c & 1] : [120, 240, 480, 960][c & 3], n = packet[0] & 3;
  return one * (n === 0 ? 1 : n < 3 ? 2 : packet[1] & 63);
}
export function packetsOf(ogg) {
  const packets = []; let o = 0, part = [], last = 0n;
  while (o + 27 <= ogg.length) {
    if (ogg.toString("latin1", o, o + 4) !== "OggS") throw new Error("not an Ogg file");
    const n = ogg[o + 26], sizes = ogg.subarray(o + 27, o + 27 + n), at = ogg.readBigInt64LE(o + 6); let p = o + 27 + n;
    for (const s of sizes) { part.push(ogg.subarray(p, p + s)); p += s; if (s < 255) { packets.push(Buffer.concat(part)); part = []; } }
    if (at >= 0n) last = at; o = p;
  }
  const head = packets.shift(); packets.shift();          // (what it is, and who made it)
  if (head?.toString("latin1", 0, 8) !== "OpusHead") throw new Error("not Opus");
  if (head[9] !== 1) throw new Error(`${head[9]} channels`);
  return { packets, priming: head.readUInt16LE(10), frames: last > 0n ? Number(last) - head.readUInt16LE(10) : null };
}
//: A number as the box's table of packets writes it: seven bits a byte, the last without its high bit.
export function packed(n) { const out = [n & 127]; for (let v = n >>> 7; v; v >>>= 7) out.unshift((v & 127) | 128); return out; }
export function cafOf({ packets, priming, frames = null }) {
  const each = samplesIn(packets[0]), all = each * packets.length;
  if (packets.some((p) => samplesIn(p) !== each)) throw new Error("packets of more than one length");
  const valid = Math.min(frames ?? all, all - priming), chunk = (name, body) => { const h = Buffer.alloc(12); h.write(name, 0, "latin1"); h.writeBigInt64BE(BigInt(body.length), 4); return [h, body]; };
  const desc = Buffer.alloc(32); desc.writeDoubleBE(RATE, 0); desc.write("opus", 8, "latin1"); desc.writeUInt32BE(each, 20); desc.writeUInt32BE(1, 24);
  // (What afconvert writes for its own: 2048, the rate, a packet's samples, any bit rate, one channel.)
  const kuki = Buffer.alloc(28); [2048, RATE, each, -1000, 1, 0, 0].forEach((v, i) => kuki.writeInt32BE(v, i * 4));
  const chan = Buffer.alloc(12); chan.writeUInt32BE((100 << 16) | 1, 0);
  const pakt = Buffer.alloc(24); pakt.writeBigInt64BE(BigInt(packets.length), 0); pakt.writeBigInt64BE(BigInt(valid), 8); pakt.writeInt32BE(priming, 16); pakt.writeInt32BE(all - priming - valid, 20);
  return Buffer.concat([Buffer.from([0x63, 0x61, 0x66, 0x66, 0, 1, 0, 0]), ...chunk("desc", desc), ...chunk("kuki", kuki), ...chunk("chan", chan), ...chunk("pakt", Buffer.concat([pakt, Buffer.from(packets.flatMap((p) => packed(p.length)))])), ...chunk("data", Buffer.concat([Buffer.alloc(4), ...packets]))]);
}
