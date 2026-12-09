"""Random Forest Regression and the regression baselines (FR-10)."""

from __future__ import annotations

import time

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import GradientBoostingRegressor, HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.inspection import permutation_importance
from sklearn.kernel_approximation import Nystroem
from sklearn.linear_model import BayesianRidge, ElasticNet, LinearRegression, LogisticRegression, Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score, roc_auc_score
from sklearn.neighbors import KNeighborsRegressor
from sklearn.neural_network import MLPRegressor
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.svm import LinearSVR, SVR
from sklearn.tree import DecisionTreeRegressor

from smartbus_ml.features import FEATURES, LABEL, TRIP_ID

# key -> (algorithm name written to metadata.json, family)
CATALOG = {
    "random_forest": ("RandomForestRegressor", "random_forest"),
    "linear_regression": ("LinearRegression", "baseline"),
    "ridge": ("Ridge", "baseline"),
    "bayesian_ridge": ("BayesianRidge", "baseline"),
    "elastic_net": ("ElasticNet", "baseline"),
    "decision_tree": ("DecisionTreeRegressor", "baseline"),
    "svr": ("SVR", "baseline"),
    "nystroem_svr": ("NystroemLinearSVR", "baseline"),
    "gradient_boosting": ("GradientBoostingRegressor", "baseline"),
    "hist_gradient_boosting": ("HistGradientBoostingRegressor", "baseline"),
    "knn": ("KNeighborsRegressor", "baseline"),
    "mlp": ("MLPRegressor", "baseline"),
}
SHORT = {
    "random_forest": "rf",
    "linear_regression": "lr",
    "ridge": "ridge",
    "bayesian_ridge": "bayes",
    "elastic_net": "enet",
    "decision_tree": "dt",
    "svr": "svr",
    "nystroem_svr": "nsvr",
    "gradient_boosting": "gbr",
    "hist_gradient_boosting": "hgb",
    "knn": "knn",
    "mlp": "mlp",
}


def _nominal_route_preprocessor() -> ColumnTransformer:
    """Ch.1 / P1-6: One-hot encode nominal route_id (col 0) and standardize numeric features (cols 1..7)."""
    return ColumnTransformer(
        transformers=[
            ("route", OneHotEncoder(handle_unknown="ignore", sparse_output=False), [0]),
            ("num", StandardScaler(), [1, 2, 3, 4, 5, 6, 7]),
        ],
        remainder="drop",
    )


def build(key: str, params: dict, random_state: int):
    if key == "random_forest":
        return RandomForestRegressor(n_estimators=params.get("n_estimators", 60), max_depth=params.get("max_depth"),
                                     min_samples_leaf=params.get("min_samples_leaf", 20),
                                     max_samples=params.get("max_samples"), n_jobs=-1, random_state=random_state)
    if key == "linear_regression":
        return Pipeline([("prep", _nominal_route_preprocessor()), ("lr", LinearRegression())])
    if key == "bayesian_ridge":
        # Bayesian linear regression with Gamma priors on weight and noise precision (same preprocessing as LR)
        return Pipeline([("prep", _nominal_route_preprocessor()), ("bayes", BayesianRidge())])
    if key == "ridge":
        return Pipeline([("prep", _nominal_route_preprocessor()),
                         ("ridge", Ridge(alpha=float(params.get("alpha", 10.0)), random_state=random_state))])
    if key == "elastic_net":
        return Pipeline([("prep", _nominal_route_preprocessor()),
                         ("enet", ElasticNet(alpha=float(params.get("alpha", 0.1)),
                                             l1_ratio=float(params.get("l1_ratio", 0.5)),
                                             random_state=random_state))])
    if key == "decision_tree":
        return DecisionTreeRegressor(max_depth=params.get("max_depth"), min_samples_leaf=params.get("min_samples_leaf", 5),
                                     random_state=random_state)
    if key == "svr":
        return Pipeline([("prep", _nominal_route_preprocessor()),
                         ("svr", SVR(C=params.get("C", 10.0), epsilon=params.get("epsilon", 0.5)))])
    if key == "nystroem_svr":
        # Ch.8: scalable O(N m^2) RBF kernel approximation via Nystroem + LinearSVR
        return Pipeline([
            ("prep", _nominal_route_preprocessor()),
            ("nystroem", Nystroem(kernel="rbf", n_components=int(params.get("n_components", 250)),
                                  random_state=random_state)),
            ("svr", LinearSVR(C=float(params.get("C", 1.0)), epsilon=float(params.get("epsilon", 0.5)),
                              max_iter=2000, random_state=random_state)),
        ])
    if key == "gradient_boosting":
        # Ch.2: ONNX-exportable Gradient Boosting (bias reduction) contrasting bagged Random Forest
        return GradientBoostingRegressor(
            n_estimators=int(params.get("n_estimators", 80)),
            max_depth=int(params.get("max_depth", 5)),
            learning_rate=float(params.get("learning_rate", 0.08)),
            min_samples_leaf=int(params.get("min_samples_leaf", 10)),
            random_state=random_state,
        )
    if key == "hist_gradient_boosting":
        # Ch.2: gradient boosting (bias reduction) contrasting bagged Random Forest (variance reduction)
        return HistGradientBoostingRegressor(
            max_iter=int(params.get("max_iter", 120)),
            max_depth=params.get("max_depth", 8),
            learning_rate=float(params.get("learning_rate", 0.08)),
            min_samples_leaf=int(params.get("min_samples_leaf", 20)),
            random_state=random_state,
        )
    if key == "knn":
        # Ch.6: instance-based k-NN baseline (uniform default exports cleanly to ONNX)
        return Pipeline([
            ("prep", _nominal_route_preprocessor()),
            ("knn", KNeighborsRegressor(n_neighbors=int(params.get("n_neighbors", 15)),
                                        weights=str(params.get("weights", "uniform")))),
        ])
    if key == "mlp":
        # Ch.9: neural network baseline (ReLU MLP trained with Adam)
        hidden = tuple(params.get("hidden_layer_sizes", (64, 32)))
        return Pipeline([
            ("prep", _nominal_route_preprocessor()),
            ("mlp", MLPRegressor(hidden_layer_sizes=hidden, max_iter=int(params.get("max_iter", 80)),
                                 early_stopping=bool(params.get("early_stopping", True)),
                                 random_state=random_state)),
        ])
    raise ValueError(f"unknown model {key}")


def metrics(actual: np.ndarray, predicted: np.ndarray) -> dict[str, float]:
    return {
        "mae": float(mean_absolute_error(actual, predicted)),
        "rmse": float(np.sqrt(mean_squared_error(actual, predicted))),
        "r2": float(r2_score(actual, predicted)),
        "samples": int(len(actual)),
    }


def _hour_band(hour: np.ndarray) -> np.ndarray:
    bands = np.full(len(hour), "Tối & đêm (19:00–06:00)", dtype=object)
    bands[(hour >= 6) & (hour < 9)] = "Cao điểm sáng (06:00–09:00)"
    bands[(hour >= 9) & (hour < 16)] = "Giữa ngày (09:00–16:00)"
    bands[(hour >= 16) & (hour < 19)] = "Cao điểm chiều (16:00–19:00)"
    return bands


def _horizon_band(actual: np.ndarray) -> np.ndarray:
    bands = np.full(len(actual), "> 30 phút", dtype=object)
    bands[actual <= 30] = "15–30 phút"
    bands[actual <= 15] = "5–15 phút"
    bands[actual <= 5] = "0–5 phút"
    return bands


def _group_metrics(groups: np.ndarray, actual: np.ndarray, predicted: np.ndarray, limit: int | None = None) -> list[dict]:
    rows = []
    for key in pd.unique(groups):
        mask = groups == key
        count = int(np.sum(mask))
        if count == 0:
            continue
        y_true = actual[mask]
        y_pred = predicted[mask]
        rows.append({
            "group": str(key),
            "samples": count,
            "mean_actual": float(np.mean(y_true)),
            "mean_predicted": float(np.mean(y_pred)),
            "mae": float(mean_absolute_error(y_true, y_pred)),
            "rmse": float(np.sqrt(mean_squared_error(y_true, y_pred))),
        })
    rows.sort(key=lambda r: -r["samples"])
    return rows[:limit] if limit else rows


def breakdown_metrics(frame: pd.DataFrame, predicted: np.ndarray) -> dict[str, list[dict]]:
    if frame.empty:
        return {"by_hour_band": [], "by_route": [], "by_horizon": []}
    actual = frame[LABEL].to_numpy(dtype=np.float64)
    return {
        "by_hour_band": _group_metrics(_hour_band(frame["hour"].to_numpy()), actual, predicted),
        "by_route": _group_metrics(frame["route_id"].astype(int).astype(str).to_numpy(), actual, predicted, limit=15),
        "by_horizon": _group_metrics(_horizon_band(actual), actual, predicted),
    }


def forest_interval_quality(model: RandomForestRegressor, x: np.ndarray, actual: np.ndarray,
                            conformal_offset: float | None = None) -> dict[str, float]:
    """BR-09 & Ch.2: per-input P10–P90 inter-tree spread + Split Conformal (CQR) calibration to achieve ~80% coverage."""
    if len(actual) == 0 or not hasattr(model, "estimators_"):
        return {}
    tree_preds = np.vstack([est.predict(x) for est in model.estimators_])
    p10 = np.percentile(tree_preds, 10, axis=0)
    p90 = np.percentile(tree_preds, 90, axis=0)
    raw_half = (p90 - p10) / 2.0
    half_width = np.maximum(1.0, np.rint(raw_half))
    mean_pred = np.mean(tree_preds, axis=0)
    covered = np.abs(actual - mean_pred) <= half_width

    # Symmetric Split Conformal nonconformity score: s_i = |y_i - mean_pred_i| - raw_half_i
    if conformal_offset is None:
        scores = np.abs(actual - mean_pred) - raw_half
        q_level = min(1.0, 0.80 * (1.0 + 1.0 / max(len(actual), 1)))
        conformal_q80 = float(max(0.0, np.quantile(scores, q_level)))
    else:
        conformal_q80 = float(max(0.0, conformal_offset))

    cal_half = np.maximum(1.0, np.rint(raw_half + conformal_q80))
    cal_covered = np.abs(actual - mean_pred) <= cal_half
    return {
        "coverage": float(np.mean(covered)),
        "avg_plus_minus_min": float(np.mean(half_width)),
        "conformal_q80_offset": round(conformal_q80, 4),
        "calibrated_coverage": float(np.mean(cal_covered)),
        "calibrated_avg_plus_minus_min": float(np.mean(cal_half)),
        "samples": int(len(actual)),
    }


def feature_importance_report(model: RandomForestRegressor, x_val: np.ndarray, y_val: np.ndarray,
                              random_state: int = 42, max_samples: int = 2000) -> dict:
    """Ch.2: export both MDI (impurity) and unbiased Permutation Importance (neg_mean_absolute_error)."""
    if len(x_val) == 0 or not hasattr(model, "feature_importances_"):
        return {}
    mdi = {name: round(float(val), 5) for name, val in zip(FEATURES, model.feature_importances_)}
    if len(x_val) > max_samples:
        rng = np.random.default_rng(random_state)
        idx = np.sort(rng.choice(len(x_val), size=max_samples, replace=False))
        xs, ys = x_val[idx], y_val[idx]
    else:
        xs, ys = x_val, y_val
    perm = permutation_importance(model, xs, ys, scoring="neg_mean_absolute_error",
                                  n_repeats=5, random_state=random_state, n_jobs=1)
    perm_dict = {
        name: {"mean": round(float(m), 5), "std": round(float(s), 5)}
        for name, m, s in zip(FEATURES, perm.importances_mean, perm.importances_std)
    }
    return {"mdi": mdi, "permutation_mae": perm_dict}


def collinearity_diagnostics(x: np.ndarray) -> dict:
    """Ch.4 & Appendix A: Variance Inflation Factors (VIF) and condition number of standardized numeric features."""
    if len(x) < 10:
        return {}
    xs = np.asarray(x, dtype=np.float64)
    std = np.std(xs, axis=0)
    valid = std > 1e-12
    z = np.zeros_like(xs)
    z[:, valid] = (xs[:, valid] - np.mean(xs[:, valid], axis=0)) / std[valid]
    sv = np.linalg.svd(z[:, valid], compute_uv=False)
    cond = float(sv[0] / max(sv[-1], 1e-12)) if len(sv) else float("inf")
    vifs = {}
    for j, name in enumerate(FEATURES):
        if not valid[j]:
            vifs[name] = None
            continue
        others = [k for k in range(len(FEATURES)) if k != j and valid[k]]
        if not others:
            vifs[name] = 1.0
            continue
        coef, *_ = np.linalg.lstsq(z[:, others], z[:, j], rcond=None)
        pred = z[:, others] @ coef
        ss_res = float(np.sum((z[:, j] - pred) ** 2))
        ss_tot = float(np.sum(z[:, j] ** 2))
        r2 = max(0.0, min(0.999999, 1.0 - ss_res / max(ss_tot, 1e-12)))
        vifs[name] = round(1.0 / (1.0 - r2), 2)
    return {"condition_number": round(cond, 2), "vif": vifs}


def trip_block_bootstrap_ci(test_df: pd.DataFrame, pred_a: np.ndarray, pred_b: np.ndarray,
                            n_boot: int = 200, random_state: int = 42) -> dict[str, float]:
    """Ch.3: 95% trip-block bootstrap confidence interval for delta_MAE = MAE(A) - MAE(B)."""
    if test_df.empty or len(pred_a) != len(test_df) or len(pred_b) != len(test_df):
        return {}
    actual = test_df[LABEL].to_numpy(dtype=np.float64)
    err_a = np.abs(actual - pred_a)
    err_b = np.abs(actual - pred_b)
    trips = test_df[TRIP_ID].to_numpy()
    uniq, inv = np.unique(trips, return_inverse=True)
    n_trips = len(uniq)
    if n_trips < 2:
        return {"delta_mae": float(np.mean(err_a) - np.mean(err_b)), "ci_low": float("nan"), "ci_high": float("nan")}
    # Pre-aggregate sum of errors and count per trip for O(n_boot * n_trips) vectorised resampling
    counts = np.bincount(inv).astype(np.float64)
    sum_a = np.bincount(inv, weights=err_a)
    sum_b = np.bincount(inv, weights=err_b)
    rng = np.random.default_rng(random_state)
    draws = rng.integers(0, n_trips, size=(n_boot, n_trips))
    tot_n = np.sum(counts[draws], axis=1)
    deltas = (np.sum(sum_a[draws], axis=1) - np.sum(sum_b[draws], axis=1)) / np.maximum(tot_n, 1.0)
    return {
        "delta_mae": round(float(np.mean(err_a) - np.mean(err_b)), 4),
        "ci_95_low": round(float(np.percentile(deltas, 2.5)), 4),
        "ci_95_high": round(float(np.percentile(deltas, 97.5)), 4),
        "n_trips": int(n_trips),
        "n_boot": int(n_boot),
    }


def evaluate_delay_risk_classifier(splits: dict[str, pd.DataFrame], random_state: int = 42) -> dict:
    """Ch.5: probabilistic classifier P(y - seasonal_baseline > 5 min | x) for proactive delay badges."""
    train, test = splits["train"], splits["test"]
    if len(train) < 20 or len(test) < 10:
        return {}
    seasonal = SeasonalMedianBaseline().fit(train)
    y_train_bin = (train[LABEL].to_numpy(dtype=np.float64) - seasonal.predict(train) > 5.0).astype(int)
    y_test_bin = (test[LABEL].to_numpy(dtype=np.float64) - seasonal.predict(test) > 5.0).astype(int)
    if len(np.unique(y_train_bin)) < 2 or len(np.unique(y_test_bin)) < 2:
        return {"positive_rate_test": round(float(np.mean(y_test_bin)), 4), "note": "single_class"}
    clf = Pipeline([("prep", _nominal_route_preprocessor()),
                    ("lr", LogisticRegression(max_iter=300, random_state=random_state))])
    clf.fit(train[FEATURES].to_numpy(dtype=np.float32), y_train_bin)
    prob = clf.predict_proba(test[FEATURES].to_numpy(dtype=np.float32))[:, 1]
    brier = float(np.mean((prob - y_test_bin) ** 2))
    return {
        "algorithm": "LogisticRegression(delay>5m)",
        "positive_rate_test": round(float(np.mean(y_test_bin)), 4),
        "roc_auc": round(float(roc_auc_score(y_test_bin, prob)), 4),
        "brier_score": round(brier, 4),
    }


class SeasonalMedianBaseline:
    """Ch.5: Hierarchical Empirical Bayes shrinkage baseline over
    (route_id, direction, stops_remaining, hour_band, is_weekend) -> (route_id, direction, stops_remaining)
    -> (route_id, stops_remaining) -> global median, eliminating step discontinuities on sparse cells.
    """

    def __init__(self, prior_strength: float = 0.0) -> None:
        self.prior_strength = float(prior_strength)
        self.full_: dict[tuple, float] = {}
        self.route_dir_stops_: dict[tuple, float] = {}
        self.route_stops_: dict[tuple, float] = {}
        self.global_median_: float = 0.0

    @staticmethod
    def _enrich(frame: pd.DataFrame) -> pd.DataFrame:
        return pd.DataFrame({
            "route_id": frame["route_id"].astype(int).to_numpy(),
            "direction": frame["direction"].astype(int).to_numpy(),
            "stops_remaining": frame["stops_remaining"].astype(int).to_numpy(),
            "hour_band": _hour_band(frame["hour"].to_numpy()),
            "is_weekend": (frame["weekday"].to_numpy() >= 5).astype(int),
        })

    def fit(self, frame: pd.DataFrame) -> "SeasonalMedianBaseline":
        if frame.empty:
            return self
        df = self._enrich(frame)
        df[LABEL] = frame[LABEL].to_numpy(dtype=np.float64)
        lam = self.prior_strength
        self.global_median_ = float(np.median(df[LABEL]))

        # Level 2: (route_id, stops_remaining) shrunk toward global_median_
        g2 = df.groupby(["route_id", "stops_remaining"])[LABEL].agg(["median", "count"])
        self.route_stops_ = {
            k: float((row["count"] * row["median"] + lam * self.global_median_) / (row["count"] + lam))
            for k, row in g2.iterrows()
        }
        # Level 3: (route_id, direction, stops_remaining) shrunk toward Level 2
        g3 = df.groupby(["route_id", "direction", "stops_remaining"])[LABEL].agg(["median", "count"])
        self.route_dir_stops_ = {}
        for k, row in g3.iterrows():
            parent = self.route_stops_.get((k[0], k[2]), self.global_median_)
            self.route_dir_stops_[k] = float((row["count"] * row["median"] + lam * parent) / (row["count"] + lam))
        # Level 5: full cell shrunk toward Level 3
        g5 = df.groupby(["route_id", "direction", "stops_remaining", "hour_band", "is_weekend"])[LABEL].agg(["median", "count"])
        self.full_ = {}
        for k, row in g5.iterrows():
            parent = self.route_dir_stops_.get((k[0], k[1], k[2]), self.global_median_)
            self.full_[k] = float((row["count"] * row["median"] + lam * parent) / (row["count"] + lam))
        return self

    def predict(self, frame: pd.DataFrame) -> np.ndarray:
        if frame.empty:
            return np.empty(0, dtype=np.float64)
        df = self._enrich(frame)
        # Vectorised hierarchical backoff using MultiIndex lookups (avoids O(N) Python tuple loops).
        s5 = pd.Series(self.full_) if self.full_ else pd.Series(dtype="float64")
        s3 = pd.Series(self.route_dir_stops_) if self.route_dir_stops_ else pd.Series(dtype="float64")
        s2 = pd.Series(self.route_stops_) if self.route_stops_ else pd.Series(dtype="float64")

        out = pd.Series(np.nan, index=df.index, dtype="float64")
        if not s5.empty:
            idx5 = pd.MultiIndex.from_frame(df[["route_id", "direction", "stops_remaining", "hour_band", "is_weekend"]])
            out = s5.reindex(idx5).to_numpy(dtype="float64")
            out = pd.Series(out, index=df.index, dtype="float64")
        missing = out.isna()
        if missing.any() and not s3.empty:
            idx3 = pd.MultiIndex.from_frame(df.loc[missing, ["route_id", "direction", "stops_remaining"]])
            out.loc[missing] = s3.reindex(idx3).to_numpy(dtype="float64")
        missing = out.isna()
        if missing.any() and not s2.empty:
            idx2 = pd.MultiIndex.from_frame(df.loc[missing, ["route_id", "stops_remaining"]])
            out.loc[missing] = s2.reindex(idx2).to_numpy(dtype="float64")
        return out.fillna(self.global_median_).to_numpy(dtype=np.float64)


def evaluate_seasonal_baseline(splits: dict[str, pd.DataFrame], prior_strength: float = 5.0) -> dict:
    """Fit Hierarchical Empirical Bayes SeasonalMedianBaseline on train only and evaluate on validation & test."""
    t0 = time.perf_counter()
    model = SeasonalMedianBaseline(prior_strength=prior_strength).fit(splits["train"])
    train_seconds = time.perf_counter() - t0
    val_df, test_df = splits["validation"], splits["test"]
    val_metrics = metrics(val_df[LABEL].to_numpy(dtype=np.float64), model.predict(val_df)) if len(val_df) else {}
    t1 = time.perf_counter()
    test_pred = model.predict(test_df) if len(test_df) else np.empty(0, dtype=np.float64)
    infer_ms = (time.perf_counter() - t1) * 1000.0
    test_metrics = metrics(test_df[LABEL].to_numpy(dtype=np.float64), test_pred) if len(test_df) else {}
    return {
        "algorithm": "SeasonalMedianBaseline",
        "family": "seasonal_baseline",
        "train_samples": int(len(splits["train"])),
        "train_seconds": round(train_seconds, 4),
        "infer_ms_per_1k": round(infer_ms / max(len(test_df), 1) * 1000.0, 3) if len(test_df) else 0.0,
        "validation": val_metrics,
        "test": test_metrics,
        "test_breakdown": breakdown_metrics(test_df, test_pred) if len(test_df) else {},
    }


def tune_random_forest(train: pd.DataFrame, validation: pd.DataFrame, param_grid: list[dict],
                       random_state: int) -> dict:
    """Validation-only hyperparameter search for RandomForestRegressor (never reads the test split)."""
    x_train = train[FEATURES].to_numpy(dtype=np.float32)
    y_train = train[LABEL].to_numpy(dtype=np.float64)
    x_val = validation[FEATURES].to_numpy(dtype=np.float32)
    y_val = validation[LABEL].to_numpy(dtype=np.float64)
    trials = []
    for params in param_grid:
        t0 = time.perf_counter()
        model = build("random_forest", params, random_state)
        model.fit(x_train, y_train)
        elapsed = time.perf_counter() - t0
        val_m = metrics(y_val, model.predict(x_val)) if len(x_val) else {}
        trials.append({"params": dict(params), "validation": val_m, "train_seconds": round(elapsed, 4)})
    best = min(trials, key=lambda item: item["validation"].get("mae", float("inf"))) if trials else None
    return {"best_params": best["params"] if best else {}, "best_validation": best["validation"] if best else {},
            "trials": trials}


def train_all(splits: dict[str, pd.DataFrame], model_params: dict, random_state: int) -> dict[str, dict]:
    train, validation = splits["train"], splits["validation"]
    x_train = train[FEATURES].to_numpy(dtype=np.float32)
    y_train = train[LABEL].to_numpy(dtype=np.float64)
    x_val = validation[FEATURES].to_numpy(dtype=np.float32)
    y_val = validation[LABEL].to_numpy(dtype=np.float64)
    test = splits["test"]
    x_test = test[FEATURES].to_numpy(dtype=np.float32)
    y_test = test[LABEL].to_numpy(dtype=np.float64)
    results = {}
    for key, params in model_params.items():
        model = build(key, params or {}, random_state)
        x_fit, y_fit = x_train, y_train
        limit = (params or {}).get("max_samples") if key == "svr" else None
        if limit and len(x_train) > limit:
            rng = np.random.default_rng(random_state)
            pick = np.sort(rng.choice(len(x_train), size=int(limit), replace=False))
            x_fit, y_fit = x_train[pick], y_train[pick]
        t0 = time.perf_counter()
        model.fit(x_fit, y_fit)
        train_seconds = time.perf_counter() - t0
        validation_metrics = metrics(y_val, model.predict(x_val)) if len(x_val) else {}
        conformal_offset = None
        if key == "random_forest" and len(x_val):
            val_interval = forest_interval_quality(model, x_val, y_val)
            if "avg_plus_minus_min" in val_interval:
                conformal_offset = val_interval["conformal_q80_offset"]
                validation_metrics["avg_plus_minus_min"] = round(val_interval["avg_plus_minus_min"], 3)
                validation_metrics["interval_coverage"] = round(val_interval["coverage"], 4)
                validation_metrics["conformal_q80_offset"] = round(conformal_offset, 4)
                validation_metrics["calibrated_coverage"] = round(val_interval["calibrated_coverage"], 4)
        t1 = time.perf_counter()
        test_pred = model.predict(x_test) if len(x_test) else np.array([], dtype=np.float64)
        infer_ms = (time.perf_counter() - t1) * 1000.0
        test_metrics = metrics(y_test, test_pred) if len(x_test) else {}
        entry = {
            "model": model,
            "validation": validation_metrics,
            "test": test_metrics,
            "test_predictions": test_pred,
            "test_breakdown": breakdown_metrics(test, test_pred) if len(x_test) else {},
            "train_samples": int(len(x_fit)),
            "train_seconds": round(train_seconds, 4),
            "infer_ms_per_1k": round(infer_ms / max(len(x_test), 1) * 1000.0, 3) if len(x_test) else 0.0,
        }
        if key == "random_forest" and len(x_test):
            entry["interval_quality"] = forest_interval_quality(model, x_test, y_test,
                                                                conformal_offset=conformal_offset)
        if key == "random_forest" and len(x_val):
            entry["feature_importance"] = feature_importance_report(model, x_val, y_val, random_state=random_state)
        results[key] = entry
    return results
