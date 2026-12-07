"""Big Data Ch.7 — Frequent Itemsets & Cascading Delay Association Rules (A-Priori / FP-style, P3).

Treats each (date, hour) time slice as a transaction basket of congested routes
(`speed_avg_kmh < threshold * route_baseline`) and mines high-lift co-occurring delay rules:
    Route A congested AND Route B congested => Route C congested.
"""

from __future__ import annotations

from collections import Counter
from itertools import combinations
from typing import Iterable


def mine_delay_association_rules(
    baskets: Iterable[Iterable[str]],
    min_support: float = 0.05,
    min_confidence: float = 0.60,
    max_itemset_size: int = 3,
) -> dict:
    """Mines frequent congested-route itemsets and association rules with support, confidence, and lift."""
    txs = [frozenset(str(item) for item in b) for b in baskets if b]
    n_tx = len(txs)
    if n_tx == 0:
        return {"transactions": 0, "frequent_itemsets": [], "rules": []}
    min_cnt = max(1, int(round(min_support * n_tx)))

    # L1: frequent singletons
    c1: Counter[str] = Counter()
    for tx in txs:
        for item in tx:
            c1[item] += 1
    freq: dict[frozenset[str], int] = {frozenset([k]): v for k, v in c1.items() if v >= min_cnt}
    current_level = sorted(freq.keys(), key=lambda s: tuple(sorted(s)))

    # A-Priori level-wise candidate generation up to max_itemset_size
    for k in range(2, max_itemset_size + 1):
        if len(current_level) < 2:
            break
        candidates: set[frozenset[str]] = set()
        for i in range(len(current_level)):
            for j in range(i + 1, len(current_level)):
                union = current_level[i] | current_level[j]
                if len(union) == k:
                    # Prune if any (k-1)-subset is infrequent
                    if all(frozenset(sub) in freq for sub in combinations(union, k - 1)):
                        candidates.add(union)
        if not candidates:
            break
        counts: Counter[frozenset[str]] = Counter()
        for tx in txs:
            for cand in candidates:
                if cand.issubset(tx):
                    counts[cand] += 1
        next_level = {cand: cnt for cand, cnt in counts.items() if cnt >= min_cnt}
        if not next_level:
            break
        freq.update(next_level)
        current_level = sorted(next_level.keys(), key=lambda s: tuple(sorted(s)))

    rules = []
    for itemset, cnt in freq.items():
        if len(itemset) < 2:
            continue
        sup_ab = cnt / n_tx
        for r in range(1, len(itemset)):
            for ant_tuple in combinations(sorted(itemset), r):
                ant = frozenset(ant_tuple)
                cons = itemset - ant
                ant_cnt = freq.get(ant, 0)
                cons_cnt = freq.get(cons, 0)
                if ant_cnt == 0 or cons_cnt == 0:
                    continue
                conf = cnt / ant_cnt
                lift = conf / (cons_cnt / n_tx)
                if conf >= min_confidence:
                    rules.append({
                        "antecedent": sorted(ant),
                        "consequent": sorted(cons),
                        "support": round(sup_ab, 4),
                        "confidence": round(conf, 4),
                        "lift": round(lift, 3),
                        "count": int(cnt),
                    })
    rules.sort(key=lambda r: (-r["lift"], -r["confidence"], -r["support"]))
    itemsets_out = [
        {"items": sorted(s), "support": round(c / n_tx, 4), "count": int(c)}
        for s, c in sorted(freq.items(), key=lambda kv: (-kv[1], sorted(kv[0])))
    ]
    return {
        "transactions": n_tx,
        "frequent_itemsets": itemsets_out[:30],
        "rules": rules[:30],
    }
