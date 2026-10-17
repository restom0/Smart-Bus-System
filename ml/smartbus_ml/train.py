"""Random Forest Regression and the regression baselines (FR-10)."""

from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVR
from sklearn.tree import DecisionTreeRegressor

from smartbus_ml.features import FEATURES, LABEL

# key -> (algorithm name written to metadata.json, family)
CATALOG = {
    "random_forest": ("RandomForestRegressor", "random_forest"),
    "linear_regression": ("LinearRegression", "baseline"),
    "decision_tree": ("DecisionTreeRegressor", "baseline"),
    "svr": ("SVR", "baseline"),
}
SHORT = {"random_forest": "rf", "linear_regression": "lr", "decision_tree": "dt", "svr": "svr"}


def build(key: str, params: dict, random_state: int):
    if key == "random_forest":
        return RandomForestRegressor(n_estimators=params.get("n_estimators", 60), max_depth=params.get("max_depth"),
                                     min_samples_leaf=params.get("min_samples_leaf", 20),
                                     max_samples=params.get("max_samples"), n_jobs=-1, random_state=random_state)
    if key == "linear_regression":
        return LinearRegression()
    if key == "decision_tree":
        return DecisionTreeRegressor(max_depth=params.get("max_depth"), min_samples_leaf=params.get("min_samples_leaf", 5),
                                     random_state=random_state)
    if key == "svr":
        return Pipeline([("scale", StandardScaler()),
                         ("svr", SVR(C=params.get("C", 10.0), epsilon=params.get("epsilon", 0.5)))])
    raise ValueError(f"unknown model {key}")


def metrics(actual: np.ndarray, predicted: np.ndarray) -> dict[str, float]:
    return {
        "mae": float(mean_absolute_error(actual, predicted)),
        "rmse": float(np.sqrt(mean_squared_error(actual, predicted))),
        "r2": float(r2_score(actual, predicted)),
        "samples": int(len(actual)),
    }


def train_all(splits: dict[str, pd.DataFrame], model_params: dict, random_state: int) -> dict[str, dict]:
    train, validation = splits["train"], splits["validation"]
    x_train = train[FEATURES].to_numpy(dtype=np.float32)
    y_train = train[LABEL].to_numpy(dtype=np.float64)
    x_val = validation[FEATURES].to_numpy(dtype=np.float32)
    y_val = validation[LABEL].to_numpy(dtype=np.float64)
    results = {}
    for key, params in model_params.items():
        model = build(key, params or {}, random_state)
        x_fit, y_fit = x_train, y_train
        limit = (params or {}).get("max_samples") if key == "svr" else None
        if limit and len(x_train) > limit:
            rng = np.random.default_rng(random_state)
            pick = np.sort(rng.choice(len(x_train), size=int(limit), replace=False))
            x_fit, y_fit = x_train[pick], y_train[pick]
        model.fit(x_fit, y_fit)
        validation_metrics = metrics(y_val, model.predict(x_val)) if len(x_val) else {}
        results[key] = {"model": model, "validation": validation_metrics, "train_samples": int(len(x_fit))}
    return results
