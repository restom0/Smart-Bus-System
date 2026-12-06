"""ETA of every stop ahead of a map-matched position: ArrivalPredictionService.forVehicle in Python.

Stops ahead are the stops more than 15 m beyond the bus, at most 30 of them; the features are the
FeatureCatalog values; the model output counts as a prediction when it is finite and within 0..180 minutes
(BR-06), and ETA = observation time + predicted minutes (BR-03).
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

import numpy as np
import pandas as pd

from smartbus_ml.features import FEATURES, local_clock
from smartbus_ml.labels import AT_STOP_TOLERANCE_M
from smartbus_ml.transit import Network

STOP_COLUMNS = ["vehicle", "plate", "ts", "route_id", "direction", "seq", "station_id", "station_name",
                "stops_remaining", "distance_remaining_m", "hour", "weekday", "minute_of_day", "speed_kmh"]
PREDICTION_COLUMNS = STOP_COLUMNS + ["minutes", "plus_minus_minutes", "eta_ms", "available", "model_code"]


@dataclass(frozen=True)
class ModelSpec:
    """A model as the web app stores it: version code, feature order of the input, ONNX bytes."""
    code: str
    features: tuple[str, ...]
    onnx: bytes
    conformal_q80_offset: float = 0.0


class _RandomForestEnsemble:
    """Lightweight per-tree evaluator for ONNX TreeEnsembleRegressor (Random Forest P10–P90 spread, BR-09)."""

    def __init__(self, trees: list[dict], weight_scale: float):
        self.trees = trees
        self.weight_scale = weight_scale

    @classmethod
    def parse(cls, onnx_bytes: bytes) -> "_RandomForestEnsemble | None":
        if not onnx_bytes:
            return None
        try:
            import onnx
            model = onnx.load_from_string(onnx_bytes)
        except Exception:
            return None
        for node in model.graph.node:
            if node.op_type != "TreeEnsembleRegressor":
                continue
            attrs: dict[str, object] = {}
            for attr in node.attribute:
                if attr.type == onnx.AttributeProto.STRING:
                    attrs[attr.name] = attr.s.decode("utf-8", errors="ignore")
                elif attr.type == onnx.AttributeProto.INTS:
                    attrs[attr.name] = list(attr.ints)
                elif attr.type == onnx.AttributeProto.FLOATS:
                    attrs[attr.name] = list(attr.floats)
                elif attr.type == onnx.AttributeProto.STRINGS:
                    attrs[attr.name] = [s.decode("utf-8", errors="ignore") for s in attr.strings]
            # Exclude GradientBoostingRegressor (uses base_values additive residuals rather than bagged trees)
            if attrs.get("base_values"):
                continue
            required = ("nodes_treeids", "nodes_nodeids", "nodes_featureids", "nodes_values",
                        "nodes_modes", "nodes_truenodeids", "nodes_falsenodeids",
                        "target_treeids", "target_nodeids", "target_weights")
            if any(k not in attrs for k in required):
                continue
            n_treeids = attrs["nodes_treeids"]
            n_nodeids = attrs["nodes_nodeids"]
            n_fids = attrs["nodes_featureids"]
            n_vals = attrs["nodes_values"]
            n_modes = attrs["nodes_modes"]
            n_true = attrs["nodes_truenodeids"]
            n_false = attrs["nodes_falsenodeids"]
            by_tree: dict[int, list[int]] = defaultdict(list)
            for idx, tid in enumerate(n_treeids):
                by_tree[int(tid)].append(idx)
            if len(by_tree) < 2:
                return None
            leaf_weights: dict[int, dict[int, float]] = defaultdict(lambda: defaultdict(float))
            for tid, nid, w in zip(attrs["target_treeids"], attrs["target_nodeids"], attrs["target_weights"]):
                leaf_weights[int(tid)][int(nid)] += float(w)
            trees: list[dict] = []
            for tid in sorted(by_tree):
                indices = by_tree[tid]
                slot_of = {int(n_nodeids[idx]): s for s, idx in enumerate(indices)}
                root = slot_of.get(0, 0)
                fids = [int(n_fids[idx]) for idx in indices]
                thresh = [float(n_vals[idx]) for idx in indices]
                modes = [str(n_modes[idx]).upper() for idx in indices]
                t_slots = [slot_of.get(int(n_true[idx]), -1) for idx in indices]
                f_slots = [slot_of.get(int(n_false[idx]), -1) for idx in indices]
                w_map = leaf_weights[tid]
                weights = [w_map.get(int(n_nodeids[idx]), 0.0) for idx in indices]
                trees.append({
                    "root": root, "fids": fids, "thresh": thresh, "modes": modes,
                    "t_slots": t_slots, "f_slots": f_slots, "weights": weights,
                })
            agg = str(attrs.get("aggregate_function") or "SUM").strip().upper()
            weight_scale = 1.0 if agg == "AVERAGE" else float(len(trees))
            return cls(trees, weight_scale)
        return None

    def p10p90_half_widths(self, rows: np.ndarray) -> np.ndarray:
        if not len(rows):
            return np.empty(0, dtype=np.float64)
        n_rows = len(rows)
        n_trees = len(self.trees)
        preds = np.empty((n_trees, n_rows), dtype=np.float64)
        rows_f32 = rows.astype(np.float32, copy=False)
        for t_idx, tree in enumerate(self.trees):
            root = tree["root"]
            fids = tree["fids"]
            thresh = tree["thresh"]
            modes = tree["modes"]
            t_slots = tree["t_slots"]
            f_slots = tree["f_slots"]
            weights = tree["weights"]
            for r_idx in range(n_rows):
                row = rows_f32[r_idx]
                slot = root
                for _ in range(len(modes)):
                    mode = modes[slot]
                    if mode == "LEAF":
                        break
                    val = float(row[fids[slot]])
                    thr = thresh[slot]
                    if mode == "BRANCH_LEQ":
                        go_true = val <= thr
                    elif mode == "BRANCH_LT":
                        go_true = val < thr
                    elif mode == "BRANCH_GTE":
                        go_true = val >= thr
                    elif mode == "BRANCH_GT":
                        go_true = val > thr
                    elif mode == "BRANCH_EQ":
                        go_true = val == thr
                    elif mode == "BRANCH_NEQ":
                        go_true = val != thr
                    else:
                        break
                    nxt = t_slots[slot] if go_true else f_slots[slot]
                    if nxt < 0:
                        break
                    slot = nxt
                preds[t_idx, r_idx] = weights[slot] * self.weight_scale
        p10 = np.percentile(preds, 10, axis=0)
        p90 = np.percentile(preds, 90, axis=0)
        return np.maximum(0.0, (p90 - p10) * 0.5)


class LoadedModel:
    """ONNX Runtime session with the checks of vn.hcmut.smartbus.prediction.OnnxModel."""

    def __init__(self, spec: ModelSpec):
        import onnxruntime as ort

        unknown = [f for f in spec.features if f not in FEATURES]
        if unknown:
            raise ValueError(f"{spec.code}: features outside the catalogue: {unknown}")
        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        self.session = ort.InferenceSession(spec.onnx, options, providers=["CPUExecutionProvider"])
        inputs = self.session.get_inputs()
        if len(inputs) != 1:
            raise ValueError(f"{spec.code}: the model must have exactly one input")
        shape = inputs[0].shape
        if len(shape) != 2 or (isinstance(shape[1], int) and shape[1] != len(spec.features)):
            raise ValueError(f"{spec.code}: input {shape} does not take {len(spec.features)} features")
        self.spec = spec
        self.input_name = inputs[0].name
        self.tree_ensemble = _RandomForestEnsemble.parse(spec.onnx)

    def predict(self, rows: np.ndarray) -> np.ndarray:
        if not len(rows):
            return np.empty(0)
        output = self.session.run(None, {self.input_name: rows.astype(np.float32)})[0]
        return np.asarray(output, dtype=np.float64).reshape(len(rows), -1)[:, 0]


_sessions: dict[str, LoadedModel] = {}


def loaded(spec: ModelSpec) -> LoadedModel:
    """One ONNX session per process (Spark executor worker), rebuilt when the model version changes."""
    if spec.code not in _sessions:
        _sessions.clear()
        _sessions[spec.code] = LoadedModel(spec)
    return _sessions[spec.code]


def stop_rows(network: Network, positions: pd.DataFrame, max_stops_ahead: int) -> pd.DataFrame:
    """One row per (position, stop ahead) with the feature values the backend would compute."""
    parts = []
    for p in positions.itertuples(index=False):
        shape = network.directions.get((int(p.route_id), int(p.direction)))
        if shape is None:
            continue
        ahead = np.nonzero(shape.stop_distances > p.dist_along + AT_STOP_TOLERANCE_M)[0][:max_stops_ahead]
        if not len(ahead):
            continue
        passed = int(shape.passed_seq(np.array([p.dist_along]))[0])
        seqs = np.array([shape.stops[k].seq for k in ahead], dtype=np.int64)
        hour, weekday, minute_of_day = (int(v) for v in local_clock(int(p.ts)))
        parts.append(pd.DataFrame({
            "vehicle": p.vehicle, "plate": p.plate, "ts": int(p.ts), "route_id": int(p.route_id),
            "direction": int(p.direction), "seq": seqs,
            "station_id": [shape.stops[k].station_id for k in ahead],
            "station_name": [shape.stops[k].name for k in ahead],
            "stops_remaining": np.maximum(1, seqs - passed),
            "distance_remaining_m": shape.stop_distances[ahead] - float(p.dist_along),
            "hour": hour, "weekday": weekday, "minute_of_day": minute_of_day, "speed_kmh": float(p.speed_kmh),
        }))
    if not parts:
        return pd.DataFrame(columns=STOP_COLUMNS)
    return pd.concat(parts, ignore_index=True)


def predict_positions(network: Network, model: LoadedModel, positions: pd.DataFrame, max_stops_ahead: int,
                      max_minutes: float) -> pd.DataFrame:
    rows = stop_rows(network, positions, max_stops_ahead)
    x = rows[list(model.spec.features)].to_numpy(dtype=np.float32) if len(rows) else np.empty((0, len(model.spec.features)), dtype=np.float32)
    minutes = model.predict(x) if len(rows) else np.empty(0)
    with np.errstate(invalid="ignore"):
        available = np.isfinite(minutes) & (minutes >= 0) & (minutes <= max_minutes)
    rows["minutes"] = np.where(available, np.round(minutes, 2), np.nan)
    if len(rows) and model.tree_ensemble is not None:
        raw_half = model.tree_ensemble.p10p90_half_widths(x)
        cal_half = np.maximum(1.0, np.rint(raw_half + float(model.spec.conformal_q80_offset)))
        rows["plus_minus_minutes"] = np.where(available, cal_half, np.nan)
    else:
        rows["plus_minus_minutes"] = np.nan
    eta = rows["ts"].to_numpy(dtype=np.int64) * 1000 + np.round(np.where(available, minutes, 0) * 60_000).astype(np.int64)
    rows["eta_ms"] = pd.Series(eta, index=rows.index, dtype="Int64").where(available)
    rows["available"] = available
    rows["model_code"] = model.spec.code
    return rows[PREDICTION_COLUMNS]
