"""Which model the stream serves: the one the Admin activated in the web app, or a package file.

PostgresModels reads the tables of the backend the way ActiveModelProvider does (latest model_activation row);
PackageModels serves a model .zip (FR-11 package) when no database is configured. ActiveModel asks the source
again every model_refresh_s seconds and only downloads the ONNX bytes when the version changes.
"""

from __future__ import annotations

import json
import logging
import time
import zipfile
from pathlib import Path

from smartbus_bigdata.stream.predict import ModelSpec

log = logging.getLogger(__name__)

ACTIVE_CODE = """
    select v.code from model_activation m join model_version v on v.id = m.new_model_id
    order by m.id desc limit 1"""
MODEL_BY_CODE = """
    select v.code, v.features_csv, a.onnx from model_version v
    join model_artifact a on a.model_version_id = v.id where v.code = %s"""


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
    return ModelSpec(str(metadata["version"]).strip(), tuple(str(f).strip() for f in metadata["features"]), onnx, conformal)


class PackageModels:
    def __init__(self, path: str | Path):
        self.path = Path(path)
        self._cached: tuple[float, ModelSpec] | None = None

    def _spec(self) -> ModelSpec:
        modified = self.path.stat().st_mtime
        if self._cached is None or self._cached[0] != modified:
            self._cached = (modified, read_package(self.path))
        return self._cached[1]

    def active_code(self) -> str | None:
        return self._spec().code if self.path.exists() else None

    def load(self, code: str) -> ModelSpec:
        return self._spec()


class PostgresModels:
    def __init__(self, dsn: str):
        self.dsn = dsn

    def _query(self, sql: str, params: tuple = ()):
        import psycopg

        with psycopg.connect(self.dsn, connect_timeout=5) as connection, connection.cursor() as cursor:
            cursor.execute(sql, params)
            return cursor.fetchone()

    def active_code(self) -> str | None:
        row = self._query(ACTIVE_CODE)
        return None if row is None else row[0]

    def load(self, code: str) -> ModelSpec:
        row = self._query(MODEL_BY_CODE, (code,))
        if row is None:
            raise LookupError(f"model {code} has no artifact")
        return ModelSpec(row[0], tuple(f.strip() for f in row[1].split(",") if f.strip()), bytes(row[2]))


class ActiveModel:
    def __init__(self, source, refresh_s: float, clock=time.monotonic):
        self.source = source
        self.refresh_s = refresh_s
        self.clock = clock
        self.spec: ModelSpec | None = None
        self.checked_at: float | None = None

    def current(self) -> ModelSpec | None:
        now = self.clock()
        if self.checked_at is not None and now - self.checked_at < self.refresh_s:
            return self.spec
        self.checked_at = now
        try:
            code = self.source.active_code()
            if code is None:
                self.spec = None
            elif self.spec is None or self.spec.code != code:
                self.spec = self.source.load(code)
                log.info("serving model %s", code)
        except Exception:  # keep the last model while the database or file is unavailable
            log.warning("could not refresh the active model; keeping %s", self.spec and self.spec.code, exc_info=True)
        return self.spec


def model_source(settings):
    """Postgres when postgres.dsn is set, else stream.model_package, else nothing to serve."""
    if settings["postgres"]["dsn"]:
        return PostgresModels(settings["postgres"]["dsn"])
    if settings["stream"]["model_package"]:
        return PackageModels(settings.path(settings["stream"]["model_package"]))
    return None
