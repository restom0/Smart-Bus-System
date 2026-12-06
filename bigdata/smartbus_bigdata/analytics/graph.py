"""Big Data Ch.6 & Ch.9 — Transit Station Graph Link Analysis (PageRank, HITS) & PPR Conductance Communities (P3)."""

from __future__ import annotations

from collections import defaultdict, deque
from typing import Iterable


def build_station_graph(route_stops: Iterable[tuple[int, int, int, int]]) -> dict[int, dict[int, float]]:
    """Builds a directed weighted station transfer graph from (route_id, direction, seq, station_id) tuples."""
    by_rd: dict[tuple[int, int], list[tuple[int, int]]] = defaultdict(list)
    for route_id, direction, seq, station_id in route_stops:
        by_rd[(int(route_id), int(direction))].append((int(seq), int(station_id)))
    graph: dict[int, dict[int, float]] = defaultdict(lambda: defaultdict(float))
    for seq_stops in by_rd.values():
        seq_stops.sort(key=lambda x: x[0])
        for i in range(len(seq_stops) - 1):
            u, v = seq_stops[i][1], seq_stops[i + 1][1]
            if u != v:
                graph[u][v] += 1.0
                graph.setdefault(v, defaultdict(float))
    return {u: dict(nbrs) for u, nbrs in graph.items()}


def pagerank(graph: dict[int, dict[int, float]], beta: float = 0.85, max_iter: int = 50,
             tol: float = 1e-7) -> dict[int, float]:
    """Weighted PageRank with dead-end teleportation (Ch.6)."""
    nodes = sorted(set(graph.keys()) | {v for nbrs in graph.values() for v in nbrs})
    n = len(nodes)
    if n == 0:
        return {}
    out_weight = {u: sum(graph.get(u, {}).values()) for u in nodes}
    pr = {u: 1.0 / n for u in nodes}
    for _ in range(max_iter):
        next_pr = {u: (1.0 - beta) / n for u in nodes}
        dangling_mass = sum(pr[u] for u in nodes if out_weight[u] <= 0.0)
        dangling_share = beta * dangling_mass / n
        for u in nodes:
            next_pr[u] += dangling_share
        for u in nodes:
            w_tot = out_weight[u]
            if w_tot <= 0.0:
                continue
            for v, w in graph.get(u, {}).items():
                next_pr[v] += beta * pr[u] * (w / w_tot)
        diff = sum(abs(next_pr[u] - pr[u]) for u in nodes)
        pr = next_pr
        if diff < tol:
            break
    return pr


def hits(graph: dict[int, dict[int, float]], max_iter: int = 30) -> tuple[dict[int, float], dict[int, float]]:
    """HITS Hubs & Authorities (Ch.6)."""
    nodes = sorted(set(graph.keys()) | {v for nbrs in graph.values() for v in nbrs})
    if not nodes:
        return {}, {}
    incoming: dict[int, list[tuple[int, float]]] = defaultdict(list)
    for u, nbrs in graph.items():
        for v, w in nbrs.items():
            incoming[v].append((u, w))
    hub = {u: 1.0 for u in nodes}
    auth = {u: 1.0 for u in nodes}
    for _ in range(max_iter):
        new_auth = {v: sum(hub[u] * w for u, w in incoming.get(v, ())) for v in nodes}
        norm_a = sum(x * x for x in new_auth.values()) ** 0.5 or 1.0
        auth = {v: x / norm_a for v, x in new_auth.items()}
        new_hub = {u: sum(auth[v] * w for v, w in graph.get(u, {}).items()) for u in nodes}
        norm_h = sum(x * x for x in new_hub.values()) ** 0.5 or 1.0
        hub = {u: x / norm_h for u, x in new_hub.items()}
    return hub, auth


def ppr_conductance_sweep(graph: dict[int, dict[int, float]], seed_node: int,
                          beta: float = 0.85, max_iter: int = 30,
                          max_community_size: int = 150) -> dict:
    """Ch.9: Personalized PageRank + Conductance Sweep Phi(S) = cut(S, S_bar) / min(vol(S), vol(S_bar))."""
    undirected: dict[int, dict[int, float]] = defaultdict(lambda: defaultdict(float))
    for u, nbrs in graph.items():
        for v, w in nbrs.items():
            undirected[u][v] += w
            undirected[v][u] += w
    if seed_node not in undirected or len(undirected) < 2:
        return {"seed": int(seed_node), "community_size": 0, "conductance": 1.0, "community": []}

    # Restrict PPR and volume to the connected component containing seed_node so disconnected islands
    # cannot yield a trivial cut_s == 0.0 across the whole graph.
    visited: set[int] = {seed_node}
    queue = deque([seed_node])
    while queue:
        curr = queue.popleft()
        for nbr in undirected[curr]:
            if nbr not in visited:
                visited.add(nbr)
                queue.append(nbr)
    comp = sorted(visited)
    if len(comp) < 2:
        return {"seed": int(seed_node), "community_size": len(comp), "conductance": 1.0, "community": comp}

    deg = {u: sum(undirected[u].values()) for u in comp}
    total_vol = sum(deg.values())
    ppr = {u: (1.0 if u == seed_node else 0.0) for u in comp}
    for _ in range(max_iter):
        nxt = {u: (1.0 - beta if u == seed_node else 0.0) for u in comp}
        for u in comp:
            if deg[u] <= 0.0 or ppr[u] <= 0.0:
                continue
            for v, w in undirected[u].items():
                nxt[v] += beta * ppr[u] * (w / deg[u])
        ppr = nxt

    # Degree-normalized sweep ordering over nodes reached by PPR
    ordered = sorted((u for u in comp if ppr[u] > 0.0), key=lambda u: -(ppr[u] / max(deg[u], 1e-9)))
    max_k = min(len(ordered) - 1, max(1, int(max_community_size)))
    in_s: set[int] = set()
    vol_s = 0.0
    cut_s = 0.0
    best_phi = float("inf")
    best_prefix: list[int] | None = None
    fallback_phi = float("inf")
    fallback_prefix: list[int] = [seed_node]
    for idx, u in enumerate(ordered[:max_k], start=1):
        in_s.add(u)
        vol_s += deg[u]
        for v, w in undirected[u].items():
            if v in in_s:
                cut_s -= w
            else:
                cut_s += w
        if vol_s >= total_vol:
            break
        denom = min(vol_s, total_vol - vol_s)
        if denom > 0:
            phi = max(0.0, cut_s) / denom
            if phi < fallback_phi:
                fallback_phi = phi
                fallback_prefix = list(in_s)
            if idx >= 3 and phi < best_phi:
                best_phi = phi
                best_prefix = list(in_s)

    if best_prefix is not None:
        chosen_phi, chosen_prefix = best_phi, best_prefix
    elif fallback_phi < float("inf"):
        chosen_phi, chosen_prefix = fallback_phi, fallback_prefix
    else:
        chosen_phi, chosen_prefix = 1.0, [seed_node]

    return {
        "seed": int(seed_node),
        "community_size": len(chosen_prefix),
        "conductance": round(chosen_phi, 4),
        "community": sorted(chosen_prefix)[:30],
    }
