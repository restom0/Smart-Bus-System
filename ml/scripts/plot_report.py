"""Draw the three result figures of the Smart System report from a pipeline report.json.

    python scripts/plot_report.py out/report.json <images-dir> [--suffix 2025-03-22]

Writes cleaning_funnel_<suffix>.png, eta_mae_<suffix>.png and eta_horizon_<suffix>.png.
Every number on the figures comes from report.json; nothing is typed in by hand.
"""
import argparse
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

NAVY, GREY, LIGHT, TEXT = "#0f3a7d", "#8c979b", "#6f92bb", "#5b6675"
NAMES = {"random_forest": "Random Forest", "decision_tree": "Decision Tree", "svr": "SVR (8.000 mẫu)",
         "linear_regression": "Linear Regression", "bayesian_ridge": "Bayesian Ridge",
         "seasonal_baseline": "Baseline trung vị theo tuyến"}
HORIZON_ORDER = ["0–5 phút", "5–15 phút", "15–30 phút", "> 30 phút"]


def vn(x: float, digits: int = 0) -> str:
    s = f"{x:,.{digits}f}"
    return s.replace(",", "X").replace(".", ",").replace("X", ".")


def style(ax):
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    ax.tick_params(colors=TEXT, labelsize=12, length=0)
    ax.set_axisbelow(True)


def funnel(r: dict, path: Path):
    d = r["dropped"]
    read = r["received_fixes"]
    dedup = read - d["duplicate"] - d["duplicate_conflict"] - d.get("missing_time_or_position", 0) - d.get("invalid_time", 0)
    city = dedup - d["outside_city"] - d.get("gps_jump", 0) - d.get("speed_out_of_range", 0)
    matched = city - d["off_route"] - d.get("unknown_vehicle_route", 0)
    trips = matched - d["short_trip"]
    stages = [("Đọc vào", read), ("Sau khử trùng", dedup), ("Trong khung TP.HCM", city),
              ("Khớp lộ trình (≤ 150 m)", matched), ("Sau loại chuyến < 8 điểm", trips)]
    fig, ax = plt.subplots(figsize=(10, 4.6), dpi=150)
    labels, values = zip(*stages[::-1])
    colors = [NAVY] + [LIGHT] * (len(values) - 1)
    ax.barh(labels, values, color=colors, height=0.66)
    for y, v in enumerate(values):
        ax.text(v + read * 0.01, y, vn(v), va="center", fontsize=12, color="#1f2937")
    ax.set_xlim(0, read * 1.2)
    ax.xaxis.set_visible(False)
    ax.spines["bottom"].set_visible(False)
    style(ax)
    fig.tight_layout()
    fig.savefig(path, facecolor="white")
    plt.close(fig)
    return trips


def mae_bars(r: dict, path: Path):
    rows = [(NAMES[k], m["test"]["mae"]) for k, m in r["models"].items()]
    rows.append((NAMES["seasonal_baseline"], r["seasonal_baseline"]["test"]["mae"]))
    rows.sort(key=lambda t: t[1], reverse=True)
    fig, ax = plt.subplots(figsize=(7.5, 4.6), dpi=150)
    names, maes = zip(*rows)
    ax.barh(names, maes, color=[NAVY if n == "Random Forest" else GREY for n in names], height=0.62)
    for y, v in enumerate(maes):
        ax.text(v + 0.08, y, vn(v, 2), va="center", fontsize=12)
    ax.set_xlabel("MAE trên test set (phút)", color=TEXT, fontsize=12)
    ax.set_xlim(0, max(maes) * 1.18)
    ax.grid(axis="x", color="#d5d8dc")
    style(ax)
    fig.tight_layout()
    fig.savefig(path, facecolor="white")
    plt.close(fig)


def horizon_bars(r: dict, path: Path):
    def band(m):
        return {g["group"]: g["mae"] for g in m["test_breakdown"]["by_horizon"]}
    rf, base = band(r["models"]["random_forest"]), band(r["seasonal_baseline"])
    order = [h for h in HORIZON_ORDER if h in rf]
    x = range(len(order))
    w = 0.38
    fig, ax = plt.subplots(figsize=(7.5, 4.6), dpi=150)
    for offset, data, color, label in ((-w / 2, base, GREY, NAMES["seasonal_baseline"]),
                                       (w / 2, rf, NAVY, "Random Forest")):
        xs = [i + offset for i in x]
        vals = [data[h] for h in order]
        ax.bar(xs, vals, width=w, color=color, label=label)
        for xi, v in zip(xs, vals):
            ax.text(xi, v + 0.15, vn(v, 1), ha="center", fontsize=11)
    ax.set_xticks(list(x), order)
    ax.set_ylabel("MAE (phút)", color=TEXT, fontsize=12)
    ax.set_xlabel("số phút thật tới trạm", color=TEXT, fontsize=12)
    ax.grid(axis="y", color="#d5d8dc")
    ax.legend(frameon=False, loc="upper left", fontsize=11)
    style(ax)
    fig.tight_layout()
    fig.savefig(path, facecolor="white")
    plt.close(fig)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("report", type=Path)
    ap.add_argument("images", type=Path)
    ap.add_argument("--suffix", default="2025-03-22")
    a = ap.parse_args()
    r = json.loads(a.report.read_text(encoding="utf-8"))
    a.images.mkdir(parents=True, exist_ok=True)
    kept = funnel(r, a.images / f"cleaning_funnel_{a.suffix}.png")
    mae_bars(r, a.images / f"eta_mae_{a.suffix}.png")
    horizon_bars(r, a.images / f"eta_horizon_{a.suffix}.png")
    print("funnel kept", kept)


if __name__ == "__main__":
    main()
