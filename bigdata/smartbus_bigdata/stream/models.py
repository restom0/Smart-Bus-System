"""Resolve an Admin activation or a local ONNX package to a model choice that can be replayed."""

from __future__ import annotations

import hashlib
import json
import logging
import time
import zipfile
from dataclasses import dataclass
from pathlib import Path

from smartbus_bigdata.stream.predict import ModelSpec, loaded

log = logging.getLogger(__name__)

ACTIVE_MODEL = """
    select m.id, v.id, v.code from model_activation m join model_version v on v.id = m.new_model_id
    order by m.id desc limit 1"""
MODEL_BY_ID = """
    select v.code, v.features_csv, v.output_unit, a.onnx, v.metadata_json from model_version v
    join model_artifact a on a.model_version_id = v.id where v.id = %s"""


@dataclass(frozen=True)
class ModelChoice:
    status: str
    code: str | None = None
    activation_id: int | None = None
    model_id: int | None = None
    package_digest: str | None = None


VALID_OUTPUT_UNITS = {"minutes", "minute", "min", "phút"}


def read_package(path: Path) -> ModelSpec:
    with zipfile.ZipFile(path) as package:
        metadata = json.loads(package.read("metadata.json"))
        unit = str(metadata.get("output_unit") or "").strip().lower()
        if unit not in VALID_OUTPUT_UNITS:
            raise ValueError(f"{path.name}: output_unit must be minutes")
        onnx = package.read(metadata.get("model_file") or "model.onnx")
        validation = metadata.get("validation") or {}
        conformal = float(validation.get("conformal_q80_offset") or 0.0)
    return ModelSpec(str(metadata["version"]).strip(), tuple(str(f).strip() for f in metadata["features"]), onnx,
                     conformal_q80_offset=conformal)


class PackageModels:
    def __init__(self, path: str | Path):
        self.path = Path(path)
        self._cached: tuple[float, ModelSpec] | None = None

    def _spec(self) -> ModelSpec:
        modified = self.path.stat().st_mtime
        if self._cached is None or self._cached[0] != modified:
            self._cached = (modified, read_package(self.path))
        return self._cached[1]

    @staticmethod
    def digest(spec: ModelSpec) -> str:
        metadata = [spec.code, spec.features]
        if spec.conformal_q80_offset:
            metadata.append(spec.conformal_q80_offset)
        return hashlib.sha256(json.dumps(metadata).encode() + spec.onnx).hexdigest()

    def active(self) -> ModelChoice:
        if not self.path.exists():
            return ModelChoice("no_active_model")
        spec = self._spec()
        return ModelChoice("ready", spec.code, package_digest=self.digest(spec))

    def load(self, choice: ModelChoice) -> ModelSpec:
        spec = self._spec()
        if self.digest(spec) != choice.package_digest:
            raise ValueError("the configured ONNX package changed since this batch selected it")
        return spec


class PostgresModels:
    def __init__(self, dsn: str):
        self.dsn = dsn

    def _query(self, sql: str, params: tuple = ()):
        import psycopg

        with psycopg.connect(self.dsn, connect_timeout=5) as connection, connection.cursor() as cursor:
            cursor.execute(sql, params)
            return cursor.fetchone()

    def active(self) -> ModelChoice:
        row = self._query(ACTIVE_MODEL)
        if row is None:
            return ModelChoice("no_active_model")
        activation_id, model_id, code = row
        return ModelChoice("ready", code, activation_id, model_id)

    def load(self, choice: ModelChoice) -> ModelSpec:
        row = self._query(MODEL_BY_ID, (choice.model_id,))
        if row is None:
            raise LookupError(f"model {choice.code} has no artifact")
        code, features, unit, artifact, metadata = row
        if code != choice.code or str(unit).strip().lower() not in VALID_OUTPUT_UNITS:
            raise ValueError(f"model {choice.code}: invalid code or output unit")
        validation = (json.loads(metadata or "{}").get("validation") or {})
        conformal = float(validation.get("conformal_q80_offset") or 0.0)
        return ModelSpec(code, tuple(f.strip() for f in features.split(",")), bytes(artifact),
                         choice.activation_id, conformal)


class ActiveModel:
    def __init__(self, source, refresh_s: float, clock=time.monotonic):
        self.source = source
        self.refresh_s = refresh_s
        self.clock = clock
        self.choice = ModelChoice("no_active_model")
        self.cached: tuple[ModelChoice, ModelSpec] | None = None
        self.checked_at: float | None = None

    def current(self) -> ModelChoice:
        now = self.clock()
        if self.checked_at is not None and now - self.checked_at < self.refresh_s:
            return self.choice
        self.checked_at = now
        choice = ModelChoice("model_unavailable")
        try:
            choice = self.source.active()
            if choice.status == "ready":
                self.resolve(choice)
        except Exception:
            log.warning("active model unavailable: %s", choice, exc_info=True)
            choice = ModelChoice("model_unavailable", choice.code, choice.activation_id)
        if choice != self.choice:
            log.info("stream model selection: %s", choice)
        self.choice = choice
        return choice

    def resolve(self, choice: ModelChoice) -> ModelSpec:
        """A retry resolves the pinned model, not whichever model is now active."""
        if self.cached is None or self.cached[0] != choice:
            spec = self.source.load(choice)
            loaded(spec)
            self.cached = (choice, spec)
        return self.cached[1]


def model_source(settings):
    """Postgres when postgres.dsn is set, else stream.model_package, else nothing to serve."""
    if settings["postgres"]["dsn"]:
        return PostgresModels(settings["postgres"]["dsn"])
    if settings["stream"]["model_package"]:
        return PackageModels(settings.path(settings["stream"]["model_package"]))
    return None
