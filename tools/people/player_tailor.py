"""The tailor of the player: a slimmer build than Humanoit's base, and every garment taken in to lie on it.

Humanoit cuts its clothes for a large man and hangs them on everybody: a T-shirt stood 3 cm off a woman's whole belly, a sweater 4 to 6,
which made a waist of 73 cm one of 92, and its men have forearms of 33 cm. What is here is told in cm by player_fit.py.
"""
from __future__ import annotations

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

#: The build everybody starts from: this much of two of the body's own sliders, and how thick arms and legs are beside Humanoit's:
#: (how far down the limb: 0 the shoulder or hip, 1 the elbow or knee, 2 the wrist or ankle; times its thickness).
BUILD = {"female": {"Weight": -0.20, "Muscle": 0.0, "arm": ((0.15, 1.0), (0.4, 1.13), (0.6, 1.13), (0.85, 1.03), (1.0, 0.94), (1.3, 0.93), (1.9, 0.95), (2.06, 1.0)), "leg": ((0.0, 1.0), (0.2, 0.96), (0.6, 0.97), (1.0, 1.0)), "front": None, "cap": (0.76, 0.90)},
         "male": {"Weight": -0.30, "Muscle": -0.30, "arm": ((0.15, 1.0), (0.4, 1.12), (0.6, 1.12), (0.85, 0.99), (1.0, 0.90), (1.3, 0.90), (1.9, 0.87), (2.08, 1.0)), "leg": ((0.0, 1.0), (0.2, 0.95), (0.6, 0.96), (1.0, 0.98)), "front": (0.955, 1.32, 0.006), "cap": (0.70, 0.88)}}
#  front: Humanoit's man has a belly with nothing on. Between these two heights it is flat, but for so much (m) in the middle.

#: How far off the skin each garment lies (cm): the least, and what its loosest folds come near to.
LIES = {"Tee": (0.6, 1.4), "LongSleeve": (0.5, 0.75), "Sweater": (0.8, 1.8), "Hoodie": (0.8, 2.0), "Jacket": (1.3, 2.4), "Vest": (0.45, 0.8), "Jeans": (0.6, 3.0), "Shorts": (0.6, 3.2)}
#: How much of its own folds a close garment keeps: a long sleeve had a ridge round the upper arm, like a short one over it.
FOLDS = {"Tee": 0.7, "LongSleeve": 0.2, "Sweater": 0.8}
#: A waistband, what goes over it, or into it, and how far down in it that ends (cm). (What is tucked in lies where the skin was before it was
#: taken half a centimeter deeper under clothes: anywhere else it came out through the trousers at every step.)
BAND, OVER, INTO, DEEP = (0.75, 1.0), 0.35, (-0.30, -0.15), 5.0


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def capped(body, p: np.ndarray, down: float, slim: float) -> np.ndarray:
    """The shoulders let down: Humanoit's stand up like balls, as high as the foot of the neck, and a sleeve over one looked padded. ``down``: how
    much of its height over the joint it keeps, ``slim``: how much of its breadth round the arm."""
    d = np.zeros_like(p)
    for side in ("Left", "Right"):
        at, elbow = (body.joints[side + n][:3, 3] for n in ("Arm", "ForeArm"))
        out = np.sign(at[0])
        r = p - at
        high, far = r[:, 1], r[:, 0] * out
        # (From half way to the neck outwards; what lies below the joint stays.)
        d[:, 1] -= (1 - down) * np.maximum(high, 0) * smooth((far + 0.11) / 0.09) * (high < 0.14)
        way = (elbow - at) / np.linalg.norm(elbow - at)
        t = r @ way
        round_ = r - t[:, None] * way
        by = smooth((t + 0.05) / 0.06) * (1 - smooth((t - 0.06) / 0.09)) * smooth((far + 0.01) / 0.05) * (np.linalg.norm(round_, axis=1) < 0.14)
        d -= (1 - slim) * round_ * by[:, None]
    return d


def build(body, sex: str) -> np.ndarray:
    """What the slimmer build does to each point of the skin; the head and the neck stay, or every face would be another."""
    want = BUILD[sex]
    d = body.moves["Weight"] * want["Weight"] + body.moves["Muscle"] * want["Muscle"]
    d = d * smooth((body.joints["Neck"][1, 3] + 0.03 - body.p[:, 1]) / 0.10)[:, None]
    p = body.p + d
    if want["front"]:
        low, high, out = want["front"]
        trunk = np.zeros(len(p))
        for k in range(body.ids.shape[1]):
            trunk += np.where(body.limb[body.ids[:, k]] == 0, body.weights[:, k], 0)
        core = body.joints["Spine"][2, 3]
        up = np.arange(low - 0.04, high + 0.05, 0.01)
        mid = (np.abs(p[:, 0]) < 0.07) & (trunk > 0.4)
        front = np.array([p[mid & (np.abs(p[:, 1] - y) < 0.012), 2].max(initial=core) for y in up])
        front = np.convolve(np.pad(front, 2, "edge"), np.ones(5) / 5, "valid")
        a, b = np.interp((low, high), up, front)
        t = np.clip((up - low) / (high - low), 0, 1)
        line = np.minimum(front, a + (b - a) * t + out * np.sin(np.pi * t))
        by = np.interp(p[:, 1], up, np.where((up > low) & (up < high), (line - core) / (front - core), 1))
        d[:, 2] += np.minimum((by - 1) * np.maximum(p[:, 2] - core, 0), 0) * trunk
        p = body.p + d
    d += capped(body, body.p + d, *want["cap"])
    for side in ("Left", "Right"):
        for kind, chain in (("arm", ("Arm", "ForeArm", "Hand")), ("leg", ("UpLeg", "Leg", "Foot"))):
            at = [body.joints[side + n][:3, 3] for n in chain]
            far, thick = np.full(len(p), np.inf), np.zeros_like(p)
            down = np.zeros(len(p))
            for k in (0, 1):
                way = at[k + 1] - at[k]
                t = (p - at[k]) @ way / (way @ way)
                t = np.clip(t, None if k == 0 else 0, 1 if k == 0 else None)
                r = p - (at[k] + t[:, None] * way)
                near = np.linalg.norm(r, axis=1)
                mine = near < far
                far[mine], thick[mine], down[mine] = near[mine], r[mine], k + t[mine]
            share = np.zeros(len(p))
            for k in range(body.ids.shape[1]):
                share += np.where(np.isin(body.ids[:, k], [i for i, n in enumerate(body.names) if n.startswith(tuple(side + c for c in chain)) and "Base" not in n]), body.weights[:, k], 0)
            by = np.interp(down, *np.array(want[kind]).T) - 1
            d += thick * (by * share)[:, None]
    return d


def welded(p: np.ndarray, tri: np.ndarray):
    """(which point each really is, who is beside whom) of a garment whose picture has seams."""
    one = np.unique(np.round(p / 0.0002).astype(int), axis=0, return_inverse=True)[1].ravel()
    t, n = one[tri], one.max() + 1
    a, b = np.concatenate([t[:, 0], t[:, 1], t[:, 2]]), np.concatenate([t[:, 1], t[:, 2], t[:, 0]])
    near = coo_matrix((np.ones(2 * len(a)), (np.r_[a, b], np.r_[b, a])), (n, n)).tocsr()
    near.data[:] = 1
    return one, near


def facing(p: np.ndarray, tri: np.ndarray, out: np.ndarray):
    """(how much each triangle faces away from the body, whether there is no more cloth outside it)."""
    grid = np.array([(a, b, 3 - a - b) for a in range(4) for b in range(4 - a)]) / 3
    mid, way = p[tri].mean(1), out[tri].mean(1)
    way /= np.maximum(np.linalg.norm(way, axis=1, keepdims=True), 1e-9)
    n = np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    tree, free = cKDTree(np.einsum("gk,tkc->tgc", grid, p[tri]).reshape(-1, 3)), np.ones(len(tri), bool)
    for step in np.arange(0.006, 0.07, 0.006):
        free &= tree.query(mid + way * step)[0] > 0.0045
    return np.einsum("tc,tc->t", n, way), free


def lining_out(p: np.ndarray, tri: np.ndarray, out: np.ndarray) -> np.ndarray:
    """Which points belong to cloth whose inside is what one sees from outside: a hood that is down, a turned collar. There it is no darker."""
    turned_, free = facing(p, tri, out)
    mark = np.zeros(len(p))
    np.add.at(mark, tri[(turned_ < -0.2) & free].ravel(), 1)
    return mark / np.maximum(np.bincount(tri.ravel(), minlength=len(p)), 1)


def sewn_on_wrong(p: np.ndarray, tri: np.ndarray, most: int = 1000) -> np.ndarray:
    """The triangles of small closed parts that are inside out: the studded strap down each thigh was, and the game drew it black, like a slit."""
    one, _ = welded(p, tri)
    t = one[tri]
    n = one.max() + 1
    part = connected_components(coo_matrix((np.ones(2 * len(t)), (np.r_[t[:, 0], t[:, 1]], np.r_[t[:, 1], t[:, 2]])), (n, n)), directed=False)[1][t[:, 0]]
    many = np.maximum(np.bincount(part, minlength=n), 1)
    mid = np.stack([np.bincount(part, p[tri].mean(1)[:, k], minlength=n) for k in range(3)], 1) / many[:, None]
    a, b, c = (p[tri[:, k]] - mid[part] for k in range(3))
    way = np.cross(b - a, c - a) / 2
    area = np.maximum(np.bincount(part, np.linalg.norm(way, axis=1), minlength=n), 1e-12)
    whole = np.linalg.norm(np.stack([np.bincount(part, way[:, k], minlength=n) for k in range(3)], 1), axis=1) / area       # (nought: closed all round)
    holds = np.bincount(part, np.einsum("tc,tc->t", a, way) / 3, minlength=n) / area                                       # (what it holds, less than nothing when inside out)
    return ((whole < 0.15) & (holds < -0.00005) & (many < most))[part]


def outwards(n: np.ndarray, tri: np.ndarray, out: np.ndarray) -> np.ndarray:
    """The normals, with those of these triangles pointing away from the body."""
    at, n = np.unique(tri), n.copy()
    n[at] *= np.where(np.einsum("vc,vc->v", n[at], out[at]) < 0, -1, 1)[:, None]
    return n


def ribbon(tri: np.ndarray, turned: np.ndarray) -> np.ndarray:
    """The triangles of every part (joined in the picture, not only in space) of which a good share is turned."""
    n = tri.max() + 1
    part = connected_components(coo_matrix((np.ones(2 * len(tri)), (np.r_[tri[:, 0], tri[:, 1]], np.r_[tri[:, 1], tri[:, 2]])), (n, n)), directed=False)[1][tri[:, 0]]
    return (np.bincount(part, turned, minlength=n) / np.maximum(np.bincount(part, minlength=n), 1) > 0.2)[part]


def splinters(p: np.ndarray, tri: np.ndarray, which: np.ndarray, most: float = 0.12, wide: float = 0.0008) -> np.ndarray:
    """Of these triangles, those in patches no longer than ``most`` (m) nor larger than ``wide`` (m2): more is no fold, but the wide underarm of a sweater."""
    one, _ = welded(p, tri)
    t = one[tri[which]]
    n = one.max() + 1
    part = connected_components(coo_matrix((np.ones(2 * len(t)), (np.r_[t[:, 0], t[:, 1]], np.r_[t[:, 1], t[:, 2]])), (n, n)), directed=False)[1]
    lo, hi = np.full((n, 3), np.inf), np.full((n, 3), -np.inf)
    np.minimum.at(lo, part[one], p)
    np.maximum.at(hi, part[one], p)
    q = p[tri[which]]
    area = np.bincount(part[t[:, 0]], np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1) / 2, minlength=n)
    out = which.copy()
    out[which] = (np.linalg.norm(hi - lo, axis=1)[part[t[:, 0]]] < most) & (area[part[t[:, 0]]] < wide)
    return out


def mended(p: np.ndarray, tri: np.ndarray, across: float = 0.03):
    """(where, from which point the rest, triangles) of a garment with its slits closed: where a rib had come loose from the cloth it was sewn
    to one saw into the shirt. Its openings (neck, waist, sleeves) are round, and stay."""
    near = cKDTree(p).query_pairs(5e-5, output_type="ndarray")
    one = connected_components(coo_matrix((np.ones(len(near)), (near[:, 0], near[:, 1])), (len(p),) * 2), directed=False)[1]
    sides = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
    _, back, many = np.unique(np.sort(one[sides], 1), axis=0, return_inverse=True, return_counts=True)
    open_ = sides[many[back.ravel()] == 1]
    ring = connected_components(coo_matrix((np.ones(len(open_)), (one[open_[:, 0]], one[open_[:, 1]])), (one.max() + 1,) * 2), directed=False)[1][one[open_[:, 0]]]
    at, of, more = [], [], []
    for r in np.unique(ring):
        e = open_[ring == r]
        a, b = p[e[:, 0]], p[e[:, 1]]
        mid = a.mean(0)
        round_, wide = np.linalg.norm(a - b, axis=1).sum(), np.linalg.norm(np.cross(a - mid, b - mid).sum(0)) / 2
        if (wide > 0.03 * round_ ** 2 and round_ > 0.06) or round_ > 0.5:
            continue
        corner = np.unique(one[e].ravel(), return_index=True)
        who = e.ravel()[corner[1]]
        for x, y in e:
            v, u = p[who] - p[x], p[who] - p[y]
            long_ = np.linalg.norm(v, axis=1) * np.linalg.norm(u, axis=1)
            cos = np.where((one[who] == one[x]) | (one[who] == one[y]) | (np.linalg.norm(v, axis=1) > across), 2, np.einsum("ij,ij->i", v, u) / np.maximum(long_, 1e-12))
            k = int(cos.argmin())                           # (the corner that sees the edge widest: no other lies inside that triangle)
            if cos[k] < 1:
                more.append((y, x, len(p) + len(at)))
                at.append(p[who[k]])
                of.append(x)
    return np.concatenate([p, np.array(at).reshape(-1, 3)]), np.r_[np.arange(len(p)), np.array(of, int)], np.concatenate([tri, np.array(more, int).reshape(-1, 3)])


class Together:
    """What lies together moves together: a hem's two layers, a pocket and the leg it is sewn on, whether or not they are joined."""
    def __init__(self, p: np.ndarray, limbs: np.ndarray, wide: float):
        d, self.k = cKDTree(p).query(p, 40)
        w = np.exp(-(d / wide) ** 2) * np.einsum("vkg,vg->vk", limbs[self.k], limbs)
        self.w = w / w.sum(1, keepdims=True)

    def __call__(self, v: np.ndarray, times: int = 1) -> np.ndarray:
        for _ in range(times):
            v = np.einsum("vk,vkc->vc", self.w, v[self.k])
        return v


def evened(v: np.ndarray, one: np.ndarray, near, times: int) -> np.ndarray:
    """Evened along the cloth itself."""
    w = np.stack([np.bincount(one, v[:, c]) for c in range(v.shape[1])], 1) / np.bincount(one)[:, None]
    share = np.maximum(np.asarray(near.sum(1)), 1)
    for _ in range(times):
        w = 0.5 * w + 0.5 * (near @ w) / share
    return w[one]


class Skin:
    """The body's skin, limb by limb, for asking how far off it something is."""
    def __init__(self, body):
        grid = np.array([(a, b, 2 - a - b) for a in range(3) for b in range(3 - a)]) / 2
        p = np.einsum("gk,tkc->tgc", grid, body.p[body.tri]).reshape(-1, 3)
        n = np.einsum("gk,tkc->tgc", grid, body.n[body.tri]).reshape(-1, 3)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        main = np.take_along_axis(body.ids, body.weights.argmax(1)[:, None], 1)[:, 0]
        of = np.repeat(body.limb[main][body.tri[:, 0]], len(grid))
        self.of = {}
        for g in range(6):
            k = of == g
            if k.any():
                self.of[g] = cKDTree(p[k]), p[k], n[k]

    def under(self, p: np.ndarray, g: int):
        """(nearest place, which way is out there, how far out ``p`` is) on limb ``g``."""
        tree, q, n = self.of[g]
        d, i = tree.query(p, 6)
        w = 1 / np.maximum(d, 2e-4) ** 2
        w /= w.sum(1, keepdims=True)
        at, out = np.einsum("vk,vkc->vc", w, q[i]), np.einsum("vk,vkc->vc", w, n[i])
        out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-9)
        far = np.linalg.norm(p - at, axis=1)
        return at, out, np.where(np.einsum("vc,vc->v", p - at, out) < 0, -far, far)


    def hips(self, p: np.ndarray):
        """The same, of trunk or legs, whichever is nearer: beside the hips the trunk's own skin is a hand's breadth away."""
        at, out, far = self.under(p, 0)
        for g in (3, 4):
            if g in self.of:
                a, o, f = self.under(p, g)
                k = np.abs(f) < np.abs(far)
                at, out, far = np.where(k[:, None], a, at), np.where(k[:, None], o, out), np.where(k, f, far)
        return at, out, far


def shares(body, names: list[str], ids: np.ndarray, weights: np.ndarray) -> np.ndarray:
    """How much of each point goes with each limb."""
    limb, out = np.array([body.group(n) for n in names]), np.zeros((len(ids), 6))
    for k in range(ids.shape[1]):
        np.add.at(out, (np.arange(len(ids)), limb[ids[:, k]]), weights[:, k])
    return out / np.maximum(out.sum(1, keepdims=True), 1e-9)


def laid(skin: Skin, p: np.ndarray, limbs: np.ndarray, least: np.ndarray, most: np.ndarray, by: np.ndarray | None = None, layers: np.ndarray | float = 1.0) -> np.ndarray:
    """``p`` taken in until what is off the skin lies between ``least`` and ``most`` (m), its folds and layers as they were (``layers``: how much of them)."""
    together = Together(p, limbs, 0.02)
    by = np.ones(len(p)) if by is None else by

    def off(p):
        """Where the skin is under each point, which way is out, how far out it is: all limbs it goes with, by how much it does."""
        at, out, far, sure = np.zeros_like(p), np.zeros_like(p), np.zeros(len(p)), np.zeros(len(p))
        for g in range(5):
            k = np.flatnonzero(limbs[:, g] > 0.12)
            if len(k) and g in skin.of:
                a, o, f = skin.under(p[k], g)
                w = limbs[k, g] ** 2
                at[k] += a * w[:, None]
                out[k] += o * w[:, None]
                far[k] += f * w
                sure[k] += w
        sure = np.maximum(sure, 1e-9)
        return at / sure[:, None], out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-9), far / sure
    for turn in range(4):
        _, out, far = off(p)
        mean = together(far[:, None], 4)[:, 0]                      # (how far off the cloth is here, its folds and layers aside)
        deep = np.maximum(mean, 0)
        want = np.where(deep < least, least, least + (most - least) * (1 - np.exp(-(deep - least) / np.maximum(most - least, 1e-4)))) if turn == 0 else np.minimum(mean, most)
        fold = (far - mean) * (layers if turn == 0 else 1)
        move = np.maximum(want + fold, least * 0.7) - far
        p = p + together(out * (move * by)[:, None], 2 if turn < 3 else 1)
    # (Nothing under the skin, whatever the evening left.)
    _, out, far = off(p)
    return p + out * (np.maximum(least * 0.5 - far, 0) * by)[:, None]


#: How often the cloth under the arms is evened out: before it is laid on the body, after it, and how far round. (A man's sweater's wide underarm
#: crossed itself as the arm moved, and one saw in: 32,000 pixels in 288 views, with this 1,700.)
IRONED = {"Tee": (60, 12, 3), "LongSleeve": (0, 12, 3), "Hoodie": (0, 12, 3), "Jacket": (60, 12, 3), "Sweater": (0, 12, 3), "male Sweater": (100, 40, 12)}


def ironed(p: np.ndarray, tri: np.ndarray, limbs: np.ndarray, times: int, wide: int) -> np.ndarray:
    """The armpits evened out: crumpled there with the arms held out, cloth turned inside out as they came down."""
    if not times:
        return p
    one, near = welded(p, tri)
    by = smooth((np.minimum(limbs[:, 0], limbs[:, 1] + limbs[:, 2]) - 0.03) / 0.15)
    if wide > 3:
        by = np.clip(evened(by[:, None], one, near, wide)[:, 0] * 1.5, 0, 1)
    sharp = evened((by * smooth((np.median(p[by > 0.5][:, 1]) + 0.02 - p[:, 1]) / 0.05))[:, None], one, near, 3)      # (below the shoulder only)
    return p + (evened(p, one, near, times) - p) * sharp


def over(skin: Skin, p: np.ndarray, limbs: np.ndarray, under: list[np.ndarray], low: float, high: float, clear: float, behind: float = 0.7, more: np.ndarray | float = 0.0) -> np.ndarray:
    """``p`` pushed out to lie ``clear`` m outside other garments between two heights, all its layers alike: told by how far off the skin each is."""
    at, out, far = skin.hips(p)
    together = Together(p, limbs, 0.02)
    inner = far - 0.002 < np.sort(far[together.k[:, :16]], 1)[:, 1]                         # (its innermost layer)
    clear = clear * (1 + behind * smooth(-out[:, 2] / 0.6)) + more                              # (more behind: there it is drawn tight when one bends down)
    push = np.zeros(len(p))
    for cloth in under:
        cloth = cloth[(cloth[:, 1] > low - 0.05) & (cloth[:, 1] < high + 0.05)]
        there, _, high_ = skin.hips(cloth)
        d, k = cKDTree(there).query(at, 12)
        most = np.where(d < 0.014, high_[k], 0).max(1)
        push = np.maximum(push, np.where(most > 0, most + clear - far, 0))
    push *= smooth((high - p[:, 1]) / 0.03) * (limbs[:, 0] + limbs[:, 3] + limbs[:, 4] > 0.6) * inner
    together = Together(p, limbs, 0.014)
    push = np.where(together.w > 0.004, push[together.k], 0).max(1)
    return p + together(out * push[:, None], 2)


def rim(cloths: list[np.ndarray], p: np.ndarray, band: float) -> np.ndarray:
    """How high the lowest of these waistbands reaches on the side each point is on: they dip in front, and a shirt tucked in at one height left the belly bare."""
    turn, way = np.linspace(-np.pi, np.pi, 49), lambda q: np.arctan2(q[:, 0], q[:, 2])
    high = np.full(49, np.inf)
    for q in cloths:
        q = q[(q[:, 1] > band - 0.12) & (np.abs(q[:, 0]) < 0.25)]
        high = np.minimum(high, [q[np.abs((way(q) - t + np.pi) % (2 * np.pi) - np.pi) < 0.12, 1].max(initial=band - 0.12) for t in turn])
    return np.interp(way(p), turn, high)


#: Where something still came through cloth on somebody who only stands or walks: (either side, m), how much more room it gets there (cm), how far round (m).
#: The chest in front of the arm, a pocket's edge, the skirt's band over a shirt; "over": a top where it lies on a skirt or on the belt loops of trousers; "tucked": what is tucked in, just over the band.
CHEST = ((0.125, 1.25, 0.10), 0.7, 0.04)
SPOTS = {"female Tee": (CHEST,), "female LongSleeve": (CHEST,), "female Sweater": (CHEST,), "female Hoodie": (CHEST,),
         "male Jeans": (((0.12, 0.93, 0.12), 0.35, 0.03),), "male Shorts": (((0.12, 0.93, 0.12), 0.35, 0.03),), "female Skirt": (((0.10, 0.97, 0.115), 0.25, 0.035),),
         "female Sweater over": (((0.05, 1.015, 0.14), 0.8, 0.05), ((0.11, 1.02, 0.115), 0.4, 0.04)), "female Hoodie over": (((0.11, 0.98, 0.11), 0.5, 0.045),),
         "male Tee over": (((0.055, 1.01, 0.14), 0.45, 0.035),), "male Hoodie over": (((0.115, 1.035, 0.105), 0.4, 0.04),), "male Sweater over": (((0.115, 1.035, 0.105), 0.4, 0.04),),
         "male LongSleeve tucked": (((0.139, 1.075, -0.02), 0.35, 0.03),)}


def room(p: np.ndarray, name: str) -> np.ndarray:
    """More room at the spots of this garment, if it has any (cm)."""
    far = lambda at: np.linalg.norm(np.c_[np.abs(p[:, 0]), p[:, 1:]] - at, axis=1)  # noqa: E731
    return np.max([np.zeros(len(p)), *(more * np.exp(-((far(at) / wide) ** 2)) for at, more, wide in SPOTS.get(name, ()))], axis=0)


def flat(skin: Skin, p: np.ndarray, tri: np.ndarray, band: float) -> np.ndarray:
    """Belt loops lie close on the waistband they are sewn to: as thick as they were made, one came through the hem of a T-shirt over it."""
    one, near = welded(p, tri)
    of = connected_components(near, directed=False)[1][one]
    many = np.bincount(of)
    top = np.zeros(len(many))
    np.maximum.at(top, of, p[:, 1])
    main, loop = of == many.argmax(), (many[of] < 120) & (top[of] > band - 0.12) & (p[:, 1] > band - 0.20)
    at, out, far = skin.hips(p)
    lies = far[main][cKDTree(at[main]).query(at[loop], 6)[1]].max(1)
    want = lies + 0.001 + 0.2 * np.maximum(far[loop] - lies, 0)
    p = p.copy()
    p[loop] += out[loop] * np.minimum(want - far[loop], 0)[:, None]
    return p


def trimmed(p: np.ndarray, tri: np.ndarray, rim: np.ndarray, mine: np.ndarray, deep: float) -> np.ndarray:
    """The faces left of what is tucked in, as deep below the band's own edge all round: it dips in front, and cut at one height the shirt ended there."""
    return tri[~(((p[:, 1] - rim)[tri].max(1) < -deep) & mine[tri].all(1))]


#: How far inside the trousers what is tucked in lies (m).
TUCKED = 0.005


def inside(skin: Skin, p: np.ndarray, over_: list[np.ndarray], band: np.ndarray, high: np.ndarray | None = None) -> np.ndarray:
    """What is tucked in lies half a centimetre inside the trousers it goes into, from just over their edge down (its points lie up to
    5 cm apart: a corner left where it was carried the cloth out over the band), and hardly under where the skin lies (the trousers hide it there).
    ``high``: how high the highest of them reaches; between the two it lies inside that one, and off the skin, the more so
    the higher over the edge at the hips (round as they are they came through it; in the hollow of the back it stood out over the band).
    (With a quarter of one, begun under the edge, a man's shirt came out between his belt loops in teeth: docs/232-body.md.)"""
    _, out, far = skin.hips(p)
    room = np.full(len(p), 1.0)
    for cloth in over_:
        cloth = cloth[cloth[:, 1] > p[:, 1].min() - 0.06]
        _, k = cKDTree(cloth).query(p, 32)
        to = cloth[k] - p[:, None]
        along = np.einsum("vkc,vc->vk", to, out)
        beside = np.linalg.norm(to - along[:, :, None] * out[:, None], axis=2)
        room = np.minimum(room, np.where((beside < 0.034) & (np.abs(along) < 0.03), along, 1).min(1))
    pull = np.minimum(np.maximum(TUCKED - room, 0), np.maximum(far + np.where(p[:, 1] < band, 0.0035, -0.001 - 0.004 * smooth((p[:, 1] - band - 0.008) / 0.014) * smooth((np.abs(p[:, 0]) - 0.08) / 0.03)), 0))
    # (Higher in the back, where a fold's corners lie far apart.)
    tall = 0.032 + 0.028 * ((p[:, 2] < 0) & (np.abs(p[:, 0]) < 0.10))
    return p - out * (pull * smooth(((band if high is None else high) + tall - p[:, 1]) / (tall - 0.018)))[:, None]


def turned(p: np.ndarray, q: np.ndarray, n: np.ndarray, tri: np.ndarray, normals) -> np.ndarray:
    """A garment's normals after it was taken in from ``p`` to ``q``."""
    one = np.unique(np.round(p / 0.0002).astype(int), axis=0, return_inverse=True)[1].ravel()
    unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)  # noqa: E731
    return unit(n + normals(q, tri, one) - normals(p, tri, one))


def mixed(a, b, by: np.ndarray, many: int):
    """(joints, shares) between two such pairs: ``a`` where ``by`` is 0, ``b`` where it is 1."""
    full = np.zeros((len(by), many))
    for (i, w), of in ((a, 1 - by), (b, by)):
        for k in range(i.shape[1]):
            np.add.at(full, (np.arange(len(by)), i[:, k]), w[:, k] * of)
    best = np.argsort(-full, axis=1)[:, :4]
    w = np.take_along_axis(full, best, 1)
    return best, w / np.maximum(w.sum(1, keepdims=True), 1e-9)


def as_the_skin(body, names: list[str], order: list[str], p: np.ndarray, tri: np.ndarray, ids: np.ndarray, weights: np.ndarray, keep: np.ndarray, times: int = 3):
    """(joints, shares) of a garment: those of the skin it lies on, so that it stays as far off it in every move. ``keep``: how much of its own it keeps."""
    i, w = body.round(p, ids, weights, names, 24)
    full, mine = np.zeros((len(p), len(order))), np.zeros((len(p), len(order)))
    at = np.array([order.index(n) if n in order else 0 for n in body.names])
    for k in range(body.ids.shape[1]):
        for j in range(i.shape[1]):
            np.add.at(full, (np.arange(len(p)), at[body.ids[i[:, j], k]]), w[:, j] * body.weights[i[:, j], k])
    own = np.array([order.index(n) if n in order else 0 for n in names])
    for k in range(ids.shape[1]):
        np.add.at(mine, (np.arange(len(p)), own[ids[:, k]]), weights[:, k])
    mine /= np.maximum(mine.sum(1, keepdims=True), 1e-9)
    one, near = welded(p, tri)
    full = full * (1 - keep)[:, None] + evened(mine, one, near, 24) * keep[:, None]
    full = evened(full, one, near, times)
    best = np.argsort(-full, axis=1)[:, :4]
    return best, np.take_along_axis(full, best, 1)
