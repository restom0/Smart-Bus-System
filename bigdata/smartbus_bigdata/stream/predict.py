"""ETA of every stop ahead of a map-matched position: ArrivalPredictionService.forVehicle in Python.

Stops ahead are the stops more than 15 m beyond the bus. The model output is valid within 0..180 minutes
(BR-06), and ETA = observation time + predicted minutes (BR-03).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from smartbus_ml.features import FEATURES, local_clock
from smartbus_ml.labels import AT_STOP_TOLERANCE_M
from smartbus_ml.transit import Network

STOP_COLUMNS = ["vehicle", "plate", "ts", "route_id", "direction", "seq", "station_id", "station_name",
                "stops_remaining", "distance_remaining_m", "hour", "weekday", "minute_of_day", "speed_kmh"]
PREDICTION_COLUMNS = STOP_COLUMNS + ["minutes", "eta_ms", "available", "model_code", "activation_id"]


@dataclass(frozen=True)
class ModelSpec:
    """A model as the web app stores it: version code, feature order of the input, ONNX bytes."""
    code: str
    features: tuple[str, ...]
    onnx: bytes
    activation_id: int | None = None


class LoadedModel:
    """ONNX Runtime session with the checks of vn.hcmut.smartbus.prediction.OnnxModel."""

    def __init__(self, spec: ModelSpec):
        import onnxruntime as ort

        unknown = [f for f in spec.features if f not in FEATURES]
        if unknown or not spec.features or len(set(spec.features)) != len(spec.features):
            raise ValueError(f"{spec.code}: invalid feature catalogue: {spec.features}")
        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        self.session = ort.InferenceSession(spec.onnx, options, providers=["CPUExecutionProvider"])
        inputs = self.session.get_inputs()
        if len(inputs) != 1:
            raise ValueError(f"{spec.code}: the model must have exactly one input")
        shape = inputs[0].shape
        if len(shape) != 2 or (isinstance(shape[1], int) and shape[1] != len(spec.features)):
            raise ValueError(f"{spec.code}: input {shape} does not take {len(spec.features)} features")
        if inputs[0].type != "tensor(float)" or isinstance(shape[0], int):
            raise ValueError(f"{spec.code}: expected float32 input with a variable batch size")
        outputs = self.session.get_outputs()
        if (len(outputs) != 1 or outputs[0].type not in ("tensor(float)", "tensor(double)")
                or len(outputs[0].shape) not in (1, 2)
                or (len(outputs[0].shape) == 2 and outputs[0].shape[1] != 1)):
            raise ValueError(f"{spec.code}: expected one output shaped [N] or [N,1]")
        self.spec = spec
        self.input_name = inputs[0].name

    def predict(self, rows: np.ndarray) -> np.ndarray:
        if not len(rows):
            return np.empty(0)
        output = self.session.run(None, {self.input_name: rows.astype(np.float32)})[0]
        result = np.asarray(output, dtype=np.float64)
        if result.shape not in ((len(rows),), (len(rows), 1)):
            raise ValueError(f"{self.spec.code}: bad runtime output shape {result.shape}")
        return result.reshape(len(rows))


_sessions: dict[str, LoadedModel] = {}


def loaded(spec: ModelSpec) -> LoadedModel:
    """One ONNX session per process (Spark executor worker), rebuilt when the model version changes."""
    cached = _sessions.get(spec.code)
    if cached is None or cached.spec != spec:
        _sessions.clear()
        _sessions[spec.code] = LoadedModel(spec)
    return _sessions[spec.code]


def stop_rows(network: Network, positions: pd.DataFrame, max_stops_ahead: int | None) -> pd.DataFrame:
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
            "distance_remaining_m": np.round(shape.stop_distances[ahead] - float(p.dist_along), 1),
            "hour": hour, "weekday": weekday, "minute_of_day": minute_of_day,
            "speed_kmh": float(np.round(p.speed_kmh, 2)),
        }))
    if not parts:
        return pd.DataFrame(columns=STOP_COLUMNS)
    return pd.concat(parts, ignore_index=True)


def predict_positions(network: Network, model: LoadedModel, positions: pd.DataFrame, max_stops_ahead: int | None,
                      max_minutes: float) -> pd.DataFrame:
    rows = stop_rows(network, positions, max_stops_ahead)
    minutes = model.predict(rows[list(model.spec.features)].to_numpy(dtype=np.float32)) if len(rows) else np.empty(0)
    with np.errstate(invalid="ignore"):
        available = np.isfinite(minutes) & (minutes >= 0) & (minutes <= max_minutes)
    rows["minutes"] = np.where(available, minutes, np.nan)
    eta = rows["ts"].to_numpy(dtype=np.int64) * 1000 + np.round(np.where(available, minutes, 0) * 60_000).astype(np.int64)
    rows["eta_ms"] = pd.Series(eta, index=rows.index, dtype="Int64").where(available)
    rows["available"] = available
    rows["model_code"] = model.spec.code
    rows["activation_id"] = pd.array([model.spec.activation_id] * len(rows), dtype="Int64")
    return rows[PREDICTION_COLUMNS]
