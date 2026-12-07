"""Big Data Ch.4 & Smart System Ch.7 — Truncated SVD & Latent Traffic Anomaly Detection (P3).

Decomposes the Route x Time speed matrix M into low-rank normal diurnal modes U_k Sigma_k V_k^T
plus sparse residual E = M - M_hat. Entries with |E_rt| > z_thresh * sigma isolate citywide
disruptions (e.g., April 2025 Reunification Day parade road closures) without manual date rules.
"""

from __future__ import annotations

import numpy as np
import pandas as pd


def svd_anomaly_detection(route_hourly: pd.DataFrame, rank: int = 3, z_thresh: float = 3.0) -> dict:
    """Runs Truncated SVD on a DataFrame with columns (route_id, time_slot, speed_avg_kmh)."""
    if route_hourly.empty:
        return {"rank": 0, "explained_variance_ratio": [], "anomalies": []}
    time_col = "time_slot" if "time_slot" in route_hourly.columns else "hour"
    pivot = route_hourly.pivot_table(index="route_id", columns=time_col, values="speed_avg_kmh", aggfunc="mean")
    row_means = pivot.mean(axis=1)
    filled = pivot.T.fillna(row_means).T.fillna(float(pivot.stack().mean()))
    mat = filled.to_numpy(dtype=np.float64)
    if mat.shape[0] < 2 or mat.shape[1] < 2:
        return {"rank": 0, "explained_variance_ratio": [], "anomalies": []}

    mean_vec = mat.mean(axis=1, keepdims=True)
    centered = mat - mean_vec
    u, s, vt = np.linalg.svd(centered, full_matrices=False)
    k = max(1, min(int(rank), len(s)))
    recon = mean_vec + (u[:, :k] * s[:k]) @ vt[:k, :]
    residual = mat - recon

    total_var = float(np.sum(s ** 2))
    evr = [round(float((sv ** 2) / total_var), 4) for sv in s[:k]] if total_var > 0 else [0.0] * k
    sigma = float(np.std(residual))
    anomalies = []
    if sigma > 1e-9:
        z_scores = residual / sigma
        for r_idx, route_id in enumerate(filled.index):
            for c_idx, slot in enumerate(filled.columns):
                z = float(z_scores[r_idx, c_idx])
                if abs(z) >= z_thresh:
                    anomalies.append({
                        "route_id": int(route_id),
                        "time_slot": str(slot),
                        "observed_kmh": round(float(mat[r_idx, c_idx]), 2),
                        "expected_kmh": round(float(recon[r_idx, c_idx]), 2),
                        "residual_kmh": round(float(residual[r_idx, c_idx]), 2),
                        "z_score": round(z, 2),
                    })
    anomalies.sort(key=lambda item: -abs(item["z_score"]))
    return {
        "matrix_shape": list(mat.shape),
        "rank": k,
        "explained_variance_ratio": evr,
        "cumulative_variance": round(sum(evr), 4),
        "residual_std_kmh": round(sigma, 3),
        "anomaly_count": len(anomalies),
        "anomalies": anomalies[:25],
    }
