"""A limb as a round tube along its own middle.

Taking faces away from a branch (fast_simplification) flattens it: at the few dozen faces a limb is
given, most kept a tenth to a half of their volume and stood in the crown as black blades. A limb
here is measured instead -- its middle line and its thickness along it, forks and all -- and drawn
again as tubes of a few sides, which stay round at any number of faces.
"""

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components, dijkstra


def skeleton(V, F, step):
    """[(centre, thickness, parent)] of a welded piece, from its thicker (or lower) end outward."""
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    w = np.linalg.norm(V[e[:, 0]] - V[e[:, 1]], axis=1) + 1e-9
    n = len(V)
    G = coo_matrix((w, (e[:, 0], e[:, 1])), shape=(n, n)).tocsr()
    D = dijkstra(G, directed=False, indices=0)
    D[~np.isfinite(D)] = -1
    a = int(D.argmax())
    D = dijkstra(G, directed=False, indices=a)
    b = int(np.where(np.isfinite(D), D, -1).argmax())
    L = D[b]
    E = dijkstra(G, directed=False, indices=b)
    wide = lambda d: np.linalg.norm(np.std(V[d < max(step, L * 0.06)], axis=0))
    if wide(E) > wide(D):
        D = E
    ok = np.isfinite(D)
    ring = np.where(ok, np.floor(D / step), -1).astype(int)
    same = ring[e[:, 0]] == ring[e[:, 1]]
    _, node = connected_components(coo_matrix((np.ones(same.sum()), (e[same, 0], e[same, 1])), shape=(n, n)), False)
    m = node.max() + 1
    count = np.bincount(node, minlength=m)
    C = np.stack([np.bincount(node, V[:, i], m) / count for i in range(3)], 1)
    R = np.zeros(m, int)
    R[node] = ring
    cross = e[~same]
    lo = np.where(ring[cross[:, 0]] < ring[cross[:, 1]], cross[:, 0], cross[:, 1])
    hi = cross.sum(1) - lo
    parent = np.full(m, -1)
    pair, times = np.unique(np.stack([node[hi], node[lo]], 1), axis=0, return_counts=True)
    for i in np.argsort(times):
        parent[pair[i, 0]] = pair[i, 1]
    # Its thickness: how far the skin lies from the line through the node.
    way = np.zeros((m, 3))
    for i in range(m):
        if parent[i] >= 0:
            way[i] += C[i] - C[parent[i]]
            way[parent[i]] += C[i] - C[parent[i]]
    way /= np.linalg.norm(way, axis=1, keepdims=True) + 1e-12
    d = V - C[node]
    off = np.linalg.norm(d - way[node] * (d * way[node]).sum(1, keepdims=True), axis=1)
    thick = np.bincount(node, off, m) / count
    return C, thick, parent, R, count


def chains(C, thick, parent, R):
    """the runs from the thick end to each tip, the longest first, each side one from where it leaves"""
    m = len(C)
    kids = [[] for _ in range(m)]
    seg = np.zeros(m)
    for i in range(m):
        if parent[i] >= 0:
            kids[parent[i]].append(i)
            seg[i] = np.linalg.norm(C[i] - C[parent[i]])
    reach = np.zeros(m)
    for i in np.argsort(-R):
        reach[i] = max([reach[k] + seg[k] for k in kids[i]], default=0)
    out = []
    todo = [([], i) for i in range(m) if parent[i] < 0 and R[i] >= 0]
    while todo:
        run, i = todo.pop()
        run = [*run, i]
        while kids[i]:
            k = sorted(kids[i], key=lambda k: -(reach[k] + seg[k]))
            todo += [([i], j) for j in k[1:] if reach[j] + seg[j] > 5 * thick[i]]
            i = k[0]
            run.append(i)
        if len(run) > 1:
            out.append(run)
    return sorted(out, key=lambda r: -reach[r[0]] * (thick[r].mean() + 1e-6))


def thinned(P, r, n):
    """the n points of a line that keep its bends and its taper best"""
    keep = [0, len(P) - 1]
    Q = np.c_[P, r * 2]
    while len(keep) < min(n, len(P)):
        best = (-1, None)
        for a, b in zip(keep[:-1], keep[1:]):
            if b - a < 2:
                continue
            q = Q[a + 1 : b] - Q[a]
            u = Q[b] - Q[a]
            t = np.clip(q @ u / (u @ u + 1e-12), 0, 1)[:, None]
            d = np.linalg.norm(q - u * t, axis=1) + 0.02 * np.minimum(np.arange(1, b - a), b - a - np.arange(1, b - a)) * np.linalg.norm(u) / (b - a)
            i = int(d.argmax())
            best = max(best, (d[i], a + 1 + i))
        if best[1] is None:
            break
        keep = sorted([*keep, best[1]])
    return keep


def tube(P, r, sides, per_m, sink):
    """rings of ``sides`` corners along P; its picture ``per_m`` repeats to the metre, whole times round"""
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-12
    x = np.cross(T[0], [0.0, 0, 1] if abs(T[0][2]) < 0.9 else [1.0, 0, 0])
    V = []
    ang = np.arange(sides) * 2 * np.pi / sides
    for i in range(len(P)):
        x = x - T[i] * (x @ T[i])
        x /= np.linalg.norm(x) + 1e-12
        y = np.cross(T[i], x)
        V.append(P[i] + (np.cos(ang)[:, None] * x + np.sin(ang)[:, None] * y) * r[i])
    if sink:
        V[0] = V[0] - T[0] * sink
    V = np.concatenate(V)
    round_ = max(1, round(2 * np.pi * float(np.mean(r)) * per_m))
    along = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))] * per_m
    F, U = [], []
    for i in range(len(P) - 1):
        for j in range(sides):
            k = (j + 1) % sides
            a, b, c, d = i * sides + j, i * sides + k, (i + 1) * sides + k, (i + 1) * sides + j
            u0, u1, v0, v1 = j / sides * round_, (j + 1) / sides * round_, along[i], along[i + 1]
            F += [[a, b, c], [a, c, d]]
            U += [[[u0, v0], [u1, v0], [u1, v1]], [[u0, v0], [u1, v1], [u0, v1]]]
    return V, np.array(F), np.array(U)


def limb(V, F, st, n):
    """a piece of bark in about ``n`` faces: (corners, faces, each face's corners' place in the picture), or None"""
    T = V[F]
    area = np.linalg.norm(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]), axis=1).sum() / 2
    a, b = st[:, 1] - st[:, 0], st[:, 2] - st[:, 0]
    flat = np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]).sum() / 2
    per_m = float(np.clip(np.sqrt(flat / (area + 1e-12)), 0.05, 20))
    long = np.linalg.norm(np.ptp(V, 0))
    mean = area / (2 * np.pi * long + 1e-9)
    C, thick, parent, R, count = skeleton(V, F, max(mean * 1.6, long / 60))
    runs = chains(C, thick, parent, R)
    if not runs:
        return None
    # (Twigs' ends and stubs aside, a run is drawn while there are faces left for it.)
    size = lambda q: float(np.linalg.norm(np.diff(C[q], axis=0), axis=1).sum())
    main = size(runs[0])
    runs = [q for q in runs if q is runs[0] or size(q) > 0.12 * main]
    worth = np.array([size(q) * (np.median(thick[q]) + 1e-4) ** 0.5 for q in runs])
    out, at = [], 0
    for q, share in zip(runs, worth / worth.sum() * n):
        first = q is runs[0]
        if not first and share < 8:
            continue
        P, r = C[q].copy(), thick[q].copy()
        for _ in range(2):
            P[1:-1] = (P[:-2] + 2 * P[1:-1] + P[2:]) / 4
            r[1:-1] = (r[:-2] + 2 * r[1:-1] + r[2:]) / 4
        # (A ring of few sides is drawn a little out, to the round one's area; a side limb is no thicker than it grows.)
        if not first:
            r[0] = min(r[0], r[1] * 1.25)
        sides = 3 if share < 18 else 4 if share < 40 else 5 if share < 100 else 6 if share < 240 else 8
        r = r * np.sqrt(2 * np.pi / (sides * np.sin(2 * np.pi / sides)))
        r[-1] *= 0.45
        k = thinned(P, r, max(2, int(share / (2 * sides)) + 1))
        v, f, u = tube(P[k], r[k], sides, per_m, sink=r[0] * 0.6)
        out.append((v, f + at, u))
        at += len(v)
    return tuple(np.concatenate([o[i] for o in out]) for i in range(3))
