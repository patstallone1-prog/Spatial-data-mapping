// Floors laid in real materials: the woods as boards, the stones as tiles. The surfaces are the
// owner's own, made in their Spawn world (docs/interior-assets/floors: colour, normal and roughness
// at 512 px each); the laying is done here, in the shader -- each board its own length of the
// grain and a shade of its own, the joints between them dark, staggered from row to row; each
// tile its own part of the stone, with a line of grout round it. (Spawn's floors work the same
// way: one surface, cut into boards per pixel. This is our own shader of that idea.)
//
// Used by the stored houses' rooms (inferred-interiors/renderer.mjs) and the planned rooms
// (page module 26). Every surface is in metres: a mesh's uv is its plan position (x, -z).

//: The sets, with what each is and the colour it reads as overall (to match a room's chosen colour).
export const FLOOR_SETS = {
  oak: { kind: "boards", tone: "#a77a4c", board: [0.14, 1.4], grain: 1.1 },
  walnut: { kind: "boards", tone: "#5e3f2a", board: [0.12, 1.2], grain: 1.0 },
  mahogany: { kind: "boards", tone: "#8a3a1f", board: [0.11, 1.1], grain: 1.0 },
  beamwood: { kind: "boards", tone: "#4a3020", board: [0.16, 1.6], grain: 1.2 },
  // The homes' own (docs/230): calmer, from Poly Haven's CC0 oak. Taken only by a room that asks for just that tone.
  oakPale: { kind: "boards", tone: "#b79f7f", board: [0.18, 1.9], grain: 1.3, asked: true },
  oakHoney: { kind: "boards", tone: "#a58158", board: [0.13, 1.5], grain: 1.2, asked: true },
  oakGrey: { kind: "boards", tone: "#98918a", board: [0.19, 2.0], grain: 1.3, asked: true },
  walnutSoft: { kind: "boards", tone: "#745a46", board: [0.12, 1.4], grain: 1.2, asked: true },
  inlay: { kind: "tiles", tone: "#e9e9e6", tile: 0.6, grout: "#cfcfc9", label: "Carrara marble" },
  salonChip: { kind: "tiles", tone: "#e2d6c2", tile: 1.0, grout: "#b9ad97", label: "terrazzo" },
  hallLime: { kind: "tiles", tone: "#ece3d0", tile: 0.5, grout: "#cdbfa5", label: "limestone" },
  // Two more for the homes' baths, out of the same stones: ``from`` names the surface, ``wash`` colors it.
  marbleSmall: { kind: "tiles", tone: "#e4e5e4", tile: 0.3, grout: "#c4c6c6", label: "small marble", from: "inlay", asked: true },
  slateGrey: { kind: "tiles", tone: "#8d9498", tile: 0.45, grout: "#b4b6b4", label: "gray stone", from: "hallLime", wash: "#8f989e", asked: true },
};
export const WOODS = ["oak", "walnut", "mahogany", "beamwood"];
export const STONES = ["inlay", "salonChip", "hallLime"];

//: The set of ``kind`` ("boards" or "tiles") nearest in colour to ``colour`` (a CSS hex): a room
//: the plan gave a dark timber gets the walnut, a light one the oak.
export function nearestSet(colour, kind = "boards") {
  const rgb = (h) => { const n = parseInt(String(h).replace("#", "").slice(0, 6), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const c = rgb(colour);
  let best = null, d = Infinity;
  for (const [name, set] of Object.entries(FLOOR_SETS)) {
    if (set.kind !== kind) continue;
    if (set.asked) { if (set.tone === String(colour).toLowerCase()) return name; continue; }
    const t = rgb(set.tone), e = (t[0] - c[0]) ** 2 * 0.3 + (t[1] - c[1]) ** 2 * 0.59 + (t[2] - c[2]) ** 2 * 0.11;
    if (e < d) { d = e; best = name; }
  }
  return best;
}

//: The GLSL that lays the surface: ``kLay(uv)`` -> the uv to read the surface at (xy) and the
//: piece's shade (z) and how near a joint the point is (w, 1 on a joint).
const LAY_GLSL = /* glsl */ `
uniform vec4 kLaySize;   // boards: width, length, grain scale, 0 / tiles: size, size, 1, 1
uniform vec3 kGrout;
float kHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec4 kLay(vec2 uv) {
  if (kLaySize.w < 0.5) {
    // Boards: rows across v, each row's joints shifted along u by its own amount.
    float row = floor(uv.y / kLaySize.x);
    float shift = kHash(vec2(row, 7.0)) * kLaySize.y;
    float along = (uv.x + shift) / kLaySize.y, col = floor(along);
    vec2 id = vec2(row, col);
    float h = kHash(id), g = kHash(id + 17.0);
    vec2 inBoard = vec2(fract(along) * kLaySize.y, fract(uv.y / kLaySize.x) * kLaySize.x);
    vec2 read = (inBoard + vec2(h * 9.7, g * 5.3)) / kLaySize.z;
    float ex = min(inBoard.x, kLaySize.y - inBoard.x), ey = min(inBoard.y, kLaySize.x - inBoard.y);
    float joint = 1.0 - smoothstep(0.0012, 0.0032, min(ex, ey));
    return vec4(read, 0.9 + 0.2 * kHash(id + 3.0), joint);
  }
  // Tiles: a square grid, each tile its own part of the stone.
  vec2 id = floor(uv / kLaySize.x), inTile = fract(uv / kLaySize.x) * kLaySize.x;
  vec2 read = (inTile + vec2(kHash(id), kHash(id + 5.0)) * 3.1) / kLaySize.x * 0.55;
  float e = min(min(inTile.x, kLaySize.x - inTile.x), min(inTile.y, kLaySize.x - inTile.y));
  float joint = 1.0 - smoothstep(0.0015, 0.0035, e);
  return vec4(read, 0.96 + 0.08 * kHash(id + 9.0), joint * 2.0);
}
`;

const textureCache = new Map();
function texture(THREE, loader, url, colour) {
  if (!textureCache.has(url)) {
    const t = loader.load(url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    textureCache.set(url, t);
  }
  return textureCache.get(url);
}

//: Makes ``material`` (a MeshStandardMaterial, drawn on a mesh whose uv is in metres) the floor
//: of set ``name``, read from ``base`` (the URL of interior-assets/floors/). ``tint`` multiplies
//: the surface a little towards a room's colour. Returns the material.
export function layFloor(THREE, material, name, base, { tint = null, loader = null } = {}) {
  const set = FLOOR_SETS[name];
  if (!set) return material;
  const load = loader || new THREE.TextureLoader();
  const at = (map) => new URL(`${set.from || name}/${map}.jpg`, base).href;
  material.map = texture(THREE, load, at("basecolor"), true);
  material.normalMap = texture(THREE, load, at("normal"), false);
  material.roughnessMap = texture(THREE, load, at("roughness"), false);
  material.normalScale = new THREE.Vector2(0.6, 0.6);
  material.roughness = set.kind === "tiles" ? 0.55 : 0.8;
  material.metalness = 0;
  material.color = new THREE.Color(0xffffff);
  if (set.wash) material.color.set(set.wash);
  if (tint) material.color.lerp(new THREE.Color(tint), 0.18);
  const size = set.kind === "boards" ? [set.board[0], set.board[1], set.grain, 0] : [set.tile, set.tile, 1, 1];
  const uniforms = { kLaySize: { value: new THREE.Vector4(...size) }, kGrout: { value: new THREE.Color(set.grout || "#2a1d14") } };
  material.userData.floorSet = name;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${LAY_GLSL}`)
      .replace("void main() {", "void main() {\n  vec4 kL = kLay(vMapUv);")
      .replace("#include <map_fragment>", `
        vec4 sampledDiffuseColor = texture2D(map, kL.xy);
        diffuseColor *= sampledDiffuseColor;
        diffuseColor.rgb *= kL.z;
        if (kLaySize.w < 0.5) diffuseColor.rgb *= 1.0 - 0.55 * kL.w;
        else diffuseColor.rgb = mix(diffuseColor.rgb, kGrout, clamp(kL.w, 0.0, 1.0));`)
      .replace("#include <roughnessmap_fragment>", `
        float roughnessFactor = roughness;
        roughnessFactor *= texture2D(roughnessMap, kL.xy).g;`)
      .replace("vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;", "vec3 mapN = texture2D( normalMap, kL.xy ).xyz * 2.0 - 1.0;");
  };
  material.customProgramCacheKey = () => `kerbside-floor:${set.kind}`;
  material.needsUpdate = true;
  return material;
}
