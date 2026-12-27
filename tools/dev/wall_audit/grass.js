// The walker put down on the grass at window.__lonlat = [lon, lat], and the page let run again.
document.getElementById("kb-shot")?.remove(); window.kerbsideHoldFrame(false);
const K = window.kerbside, [x, y] = K.xy(...window.__lonlat); K.goTo({ x, z: -y }, { travel: true }); await kb.sleep(7000);
return [K.avatar.position.x, K.avatar.position.y, K.avatar.position.z].map((q) => +q.toFixed(1));
